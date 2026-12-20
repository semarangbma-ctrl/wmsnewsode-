import React, { useMemo, useState } from 'react';
import { Layers, PackageCheck, Plus, Search, Trash2, X } from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { formatLotGabunganSummary, roundQty } from '../lib/lotUtils';
import {
  createUnloadScheduleWithQueue,
  deleteUnloadScheduleWithQueue,
  processUnloadToInbound,
} from '../services/wmsService';
import {
  KG_PER_ZAK,
  MasterLocation,
  MasterSku,
  StockBatch,
  StockJenis,
  UnloadSchedule,
} from '../types/wms';
import {
  buildLotItemsPayload,
  LotEntryMode,
  LotFormRow,
  MultiLotPlacementSection,
} from './MultiLotPlacementSection';

interface UnloadScheduleViewProps {
  uid: string;
  schedules: UnloadSchedule[];
  skus: MasterSku[];
  locations: MasterLocation[];
  batches: StockBatch[];
  onReload: () => Promise<void>;
}

export const UnloadScheduleView: React.FC<UnloadScheduleViewProps> = ({
  uid,
  schedules,
  skus,
  locations,
  batches,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Aktif' | 'Selesai'>('Aktif');
  const [createOpen, setCreateOpen] = useState(false);
  const [processing, setProcessing] = useState<UnloadSchedule | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Form Jadwal Bongkar (SKU & Barang bisa pilih Master SKU atau ketik manual)
  const todayStr = new Date().toISOString().slice(0, 10);
  const [tanggal, setTanggal] = useState(todayStr);
  const [kodeSkuInput, setKodeSkuInput] = useState('');
  const [namaBarangInput, setNamaBarangInput] = useState('');
  const [gradeInput, setGradeInput] = useState('Standard');
  const [pemasokInput, setPemasokInput] = useState('');
  const [inputUnit, setInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [qtyStr, setQtyStr] = useState<string>('100');
  const [noPoSuratJalan, setNoPoSuratJalan] = useState('');
  const [jenis, setJenis] = useState<StockJenis>('Bukit');
  const [transporter, setTransporter] = useState('');
  const [noMobil, setNoMobil] = useState('');
  const [namaSopir, setNamaSopir] = useState('');
  const [catatan, setCatatan] = useState('');

  // Form Proses Barang Masuk (Multi-Lot & Multi-Lokasi, tanggal ikut tanggal bongkar, SKU/Lokasi bisa ketik manual)
  const [tanggalMasuk, setTanggalMasuk] = useState(todayStr);
  const [procKodeSku, setProcKodeSku] = useState('');
  const [procNamaBarang, setProcNamaBarang] = useState('');
  const [procGrade, setProcGrade] = useState('');
  const [procPemasok, setProcPemasok] = useState('');
  const [lotMode, setLotMode] = useState<LotEntryMode>('per_lot');
  const [lotRows, setLotRows] = useState<LotFormRow[]>([]);
  const [checker, setChecker] = useState('');
  const [timbangan, setTimbangan] = useState<number>(2500);
  const [inJenis, setInJenis] = useState<StockJenis>('Bukit');
  const [inCatatan, setInCatatan] = useState('');
  const [jamMulai, setJamMulai] = useState('08:00');
  const [jamSelesai, setJamSelesai] = useState('09:00');
  const [kerani, setKerani] = useState('');

  const usedCapacityMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of batches) {
      if (b.sisaZak > 0 && b.status === 'Tersedia') {
        const key = b.lokasiKode.toUpperCase();
        map.set(key, (map.get(key) ?? 0) + b.sisaZak);
      }
    }
    return map;
  }, [batches]);

  const locationLookupMap = useMemo(() => {
    const map = new Map<string, MasterLocation>();
    for (const l of locations) {
      map.set(l.kodeArea.toUpperCase(), l);
    }
    return map;
  }, [locations]);

  const totalLotZak = useMemo(
    () => roundQty(lotRows.reduce((sum, r) => sum + Math.max(0, roundQty(Number(r.jumlahZak) || 0)), 0)),
    [lotRows],
  );

  const plannedIncomingByLoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of lotRows) {
      const key = r.lokasiKode.trim().toUpperCase();
      if (!key) continue;
      map.set(key, roundQty((map.get(key) ?? 0) + Math.max(0, roundQty(Number(r.jumlahZak) || 0))));
    }
    return map;
  }, [lotRows]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return schedules.filter((s) => {
      if (statusFilter === 'Aktif' && s.status === 'Selesai') return false;
      if (statusFilter === 'Selesai' && s.status !== 'Selesai') return false;
      if (
        q &&
        !s.noPoSuratJalan.toLowerCase().includes(q) &&
        !s.kodeSku.toLowerCase().includes(q) &&
        !s.namaBarang.toLowerCase().includes(q) &&
        !s.asalPemasok.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [schedules, statusFilter, search]);

  const barangOptions = useMemo(() => {
    const list: Array<{ kodeSku: string; namaBarang: string; grade: string; asalPemasok: string }> = [];
    const seen = new Set<string>();
    for (const s of skus) {
      const key = `${s.kodeSku.toLowerCase()}|${s.namaBarang.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({
          kodeSku: s.kodeSku,
          namaBarang: s.namaBarang,
          grade: s.grade,
          asalPemasok: s.asalPemasok,
        });
      }
    }
    for (const b of batches) {
      const key = `${b.kodeSku.toLowerCase()}|${b.namaBarang.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({
          kodeSku: b.kodeSku,
          namaBarang: b.namaBarang,
          grade: b.grade || 'Standard',
          asalPemasok: b.asalPemasok || '-',
        });
      }
    }
    return list;
  }, [skus, batches]);

  const openCreateModal = () => {
    setTanggal(todayStr);
    setKodeSkuInput('');
    setNamaBarangInput('');
    setGradeInput('Standard');
    setPemasokInput('');
    setInputUnit('ZAK');
    setQtyStr('100');
    setNoPoSuratJalan('');
    setJenis('Bukit');
    setTransporter('');
    setNoMobil('');
    setNamaSopir('');
    setCatatan('');
    setErrorMsg('');
    setCreateOpen(true);
  };

  const handleCreateSkuChange = (value: string) => {
    setKodeSkuInput(value);
    const matched = barangOptions.find((s) => s.kodeSku.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      setNamaBarangInput(matched.namaBarang);
      setGradeInput(matched.grade);
      setPemasokInput(matched.asalPemasok);
    }
  };

  const handleCreateNamaChange = (value: string) => {
    setNamaBarangInput(value);
    const matched = barangOptions.find((s) => s.namaBarang.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      if (!kodeSkuInput.trim()) setKodeSkuInput(matched.kodeSku);
      if (!gradeInput.trim() || gradeInput === 'Standard') setGradeInput(matched.grade);
      if (!pemasokInput.trim()) setPemasokInput(matched.asalPemasok);
    }
  };

  const handleProcessSkuChange = (value: string) => {
    setProcKodeSku(value);
    const matched = barangOptions.find((s) => s.kodeSku.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      setProcNamaBarang(matched.namaBarang);
      setProcGrade(matched.grade);
      setProcPemasok(matched.asalPemasok);
    }
  };

  const handleProcessNamaChange = (value: string) => {
    setProcNamaBarang(value);
    const matched = barangOptions.find((s) => s.namaBarang.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      if (!procKodeSku.trim()) setProcKodeSku(matched.kodeSku);
      if (!procGrade.trim() || procGrade === 'Standard') setProcGrade(matched.grade);
      if (!procPemasok.trim()) setProcPemasok(matched.asalPemasok);
    }
  };

  const openProcessModal = (item: UnloadSchedule) => {
    const firstAvailable = locations.find((l) => {
      if (l.area.includes('Perbaikan') || l.area.includes('Karantina')) return false;
      const used = usedCapacityMap.get(l.kodeArea.toUpperCase()) ?? 0;
      return l.kapasitasMaksimalZak - used > 0;
    }) ?? locations.find((l) => !l.area.includes('Perbaikan') && !l.area.includes('Karantina'));
    const defaultLoc = firstAvailable?.kodeArea ?? locations[0]?.kodeArea ?? 'A01';
    const defaultDate = item.tanggal || todayStr;

    setProcessing(item);
    setTanggalMasuk(defaultDate);
    setProcKodeSku(item.kodeSku);
    setProcNamaBarang(item.namaBarang);
    setProcGrade(item.grade);
    setProcPemasok(item.asalPemasok);
    setLotMode('per_lot');
    setLotRows([
      {
        rowKey: `row_${Date.now()}_1`,
        lot: '',
        lotList: [],
        jumlahZak: item.jumlahZak,
        lokasiKode: defaultLoc,
      },
    ]);
    setChecker('');
    setTimbangan(item.jumlahZak * KG_PER_ZAK);
    setInJenis(item.jenis);
    setInCatatan(item.catatan);
    setJamMulai('08:00');
    setJamSelesai('09:00');
    setKerani('');
    setErrorMsg('');
  };

  const syncRowsAndWeight = (nextRows: LotFormRow[]) => {
    setLotRows(nextRows);
    const nextTotal = roundQty(
      nextRows.reduce((sum, r) => sum + Math.max(0, roundQty(Number(r.jumlahZak) || 0)), 0),
    );
    setTimbangan(roundQty(nextTotal * KG_PER_ZAK));
  };

  const handleAddLotRow = () => {
    if (!processing) return;
    const baseLoc = lotRows[0]?.lokasiKode ?? locations[0]?.kodeArea ?? 'A01';
    const remainingPlan = Math.max(0, roundQty(processing.jumlahZak - totalLotZak));

    syncRowsAndWeight([
      ...lotRows,
      {
        rowKey: `row_${Date.now()}_${lotRows.length + 1}`,
        lot: '',
        lotList: lotMode === 'mixed' ? [] : undefined,
        jumlahZak: remainingPlan > 0 ? remainingPlan : 50,
        lokasiKode: baseLoc,
      },
    ]);
  };

  const handleSplitRowTwoLocations = (targetRowKey?: string) => {
    const idx = targetRowKey ? lotRows.findIndex((r) => r.rowKey === targetRowKey) : 0;
    const row = lotRows[idx >= 0 ? idx : 0];
    if (!row) return;
    const qty = roundQty(Number(row.jumlahZak) || 0);
    if (qty <= 0.02) return;

    const currentKey = row.lokasiKode.trim().toUpperCase();
    const loc1 = locationLookupMap.get(currentKey);
    const usedElsewhere1 = lotRows.reduce((s, r) => {
      if (r.rowKey === row.rowKey) return s;
      return r.lokasiKode.trim().toUpperCase() === currentKey
        ? roundQty(s + Math.max(0, roundQty(Number(r.jumlahZak) || 0)))
        : s;
    }, 0);
    const free1 = loc1
      ? Math.max(0, loc1.kapasitasMaksimalZak - (usedCapacityMap.get(currentKey) ?? 0) - usedElsewhere1)
      : qty;

    const firstQty = free1 > 0 && free1 < qty ? roundQty(free1) : roundQty(qty / 2);
    const secondQty = roundQty(qty - firstQty);
    if (secondQty <= 0) return;

    const nextLocCandidate =
      locations.find((l) => {
        if (l.area.includes('Perbaikan') || l.area.includes('Karantina')) return false;
        const k = l.kodeArea.toUpperCase();
        if (k === currentKey) return false;
        const free = l.kapasitasMaksimalZak - (usedCapacityMap.get(k) ?? 0) - (plannedIncomingByLoc.get(k) ?? 0);
        return free >= secondQty;
      }) ??
      locations.find((l) => {
        if (l.area.includes('Perbaikan') || l.area.includes('Karantina')) return false;
        const k = l.kodeArea.toUpperCase();
        if (k === currentKey) return false;
        return l.kapasitasMaksimalZak - (usedCapacityMap.get(k) ?? 0) > 0;
      });

    const secondLoc = nextLocCandidate?.kodeArea ?? `${row.lokasiKode || 'RAK'}-2`;
    const ts = Date.now();
    const replacement: LotFormRow[] = [
      { ...row, jumlahZak: firstQty },
      {
        rowKey: `row_${ts}_split`,
        lot: row.lot,
        lotList: row.lotList ? [...row.lotList] : undefined,
        jumlahZak: secondQty,
        lokasiKode: secondLoc,
      },
    ];
    const nextRows = [
      ...lotRows.slice(0, idx >= 0 ? idx : 0),
      ...replacement,
      ...lotRows.slice((idx >= 0 ? idx : 0) + 1),
    ];
    syncRowsAndWeight(nextRows);
    setErrorMsg('');
  };

  const handleAutoSplitByCapacity = (targetRowKey?: string) => {
    const idx = targetRowKey ? lotRows.findIndex((r) => r.rowKey === targetRowKey) : 0;
    const row = lotRows[idx >= 0 ? idx : 0];
    if (!row) return;
    let remaining = roundQty(Number(row.jumlahZak) || 0);
    if (remaining <= 0) return;

    const tempUsed = new Map<string, number>();
    for (const [k, v] of usedCapacityMap.entries()) tempUsed.set(k, v);
    for (const r of lotRows) {
      if (r.rowKey === row.rowKey) continue;
      const k = r.lokasiKode.trim().toUpperCase();
      tempUsed.set(k, roundQty((tempUsed.get(k) ?? 0) + Math.max(0, roundQty(Number(r.jumlahZak) || 0))));
    }

    const candidates: MasterLocation[] = [];
    const currentLoc = locationLookupMap.get(row.lokasiKode.trim().toUpperCase());
    if (currentLoc) candidates.push(currentLoc);
    for (const loc of locations) {
      if (loc.area.includes('Perbaikan') || loc.area.includes('Karantina')) continue;
      if (currentLoc && loc.kodeArea.toUpperCase() === currentLoc.kodeArea.toUpperCase()) continue;
      candidates.push(loc);
    }

    const allocated: LotFormRow[] = [];
    const ts = Date.now();
    for (const loc of candidates) {
      if (remaining <= 0) break;
      const k = loc.kodeArea.toUpperCase();
      const free = Math.max(0, loc.kapasitasMaksimalZak - (tempUsed.get(k) ?? 0));
      if (free <= 0) continue;
      const take = Math.min(remaining, free);
      allocated.push({
        rowKey: allocated.length === 0 ? row.rowKey : `row_${ts}_${allocated.length}`,
        lot: row.lot,
        lotList: row.lotList ? [...row.lotList] : undefined,
        jumlahZak: take,
        lokasiKode: loc.kodeArea,
      });
      tempUsed.set(k, (tempUsed.get(k) ?? 0) + take);
      remaining -= take;
    }

    if (allocated.length === 0) {
      handleSplitRowTwoLocations(row.rowKey);
      return;
    }
    if (remaining > 0) {
      allocated.push({
        rowKey: `row_${ts}_rem`,
        lot: row.lot,
        lotList: row.lotList ? [...row.lotList] : undefined,
        jumlahZak: remaining,
        lokasiKode: `STAGING`,
      });
    }

    const nextRows = [
      ...lotRows.slice(0, idx >= 0 ? idx : 0),
      ...allocated,
      ...lotRows.slice((idx >= 0 ? idx : 0) + 1),
    ];
    syncRowsAndWeight(nextRows);
    setErrorMsg('');
  };

  const handleEqualizeLocation = () => {
    if (lotRows.length === 0) return;
    const primaryLoc = lotRows[0].lokasiKode;
    syncRowsAndWeight(lotRows.map((r) => ({ ...r, lokasiKode: primaryLoc })));
  };

  const parsedCreateQty = Number(qtyStr.replace(',', '.')) || 0;
  const computedCreateZak = inputUnit === 'KG' ? roundQty(parsedCreateQty / KG_PER_ZAK) : roundQty(parsedCreateQty);
  const computedCreateKg = inputUnit === 'KG' ? roundQty(parsedCreateQty) : roundQty(parsedCreateQty * KG_PER_ZAK);

  const handleSwitchCreateUnit = (nextUnit: 'ZAK' | 'KG') => {
    if (nextUnit === inputUnit) return;
    if (nextUnit === 'KG') {
      setQtyStr(String(roundQty(computedCreateZak * KG_PER_ZAK)));
    } else {
      setQtyStr(String(computedCreateZak));
    }
    setInputUnit(nextUnit);
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNama = namaBarangInput.trim();
    if (!cleanNama) {
      setErrorMsg('Nama Barang wajib diisi (pilih dari daftar atau ketik manual).');
      return;
    }
    if (!noPoSuratJalan.trim() || computedCreateZak <= 0) {
      setErrorMsg('No PO / Surat Jalan dan jumlah (> 0) wajib diisi.');
      return;
    }
    const cleanKodeInput = kodeSkuInput.trim();
    const matchedByKode = cleanKodeInput
      ? barangOptions.find((s) => s.kodeSku.toLowerCase() === cleanKodeInput.toLowerCase())
      : undefined;
    const matchedByNama = barangOptions.find(
      (s) => s.namaBarang.toLowerCase() === cleanNama.toLowerCase(),
    );
    const derivedSlug =
      cleanNama
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 16) || 'BARANG';
    const finalKodeSku = matchedByKode
      ? matchedByKode.kodeSku
      : cleanKodeInput || matchedByNama?.kodeSku || `SKU-${derivedSlug}`;

    setSaving(true);
    setErrorMsg('');
    try {
      await createUnloadScheduleWithQueue(uid, {
        tanggal,
        kodeSku: finalKodeSku,
        namaBarang: cleanNama,
        grade: gradeInput.trim() || matchedByKode?.grade || matchedByNama?.grade || 'Standard',
        asalPemasok: pemasokInput.trim() || matchedByKode?.asalPemasok || matchedByNama?.asalPemasok || '-',
        jumlahZak: computedCreateZak,
        jumlahKg: computedCreateKg,
        noPoSuratJalan: noPoSuratJalan.trim(),
        jenis,
        transporter: transporter.trim(),
        noMobil: noMobil.trim(),
        namaSopir: namaSopir.trim(),
        catatan: catatan.trim(),
      });
      await onReload();
      setCreateOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat jadwal bongkar.');
    } finally {
      setSaving(false);
    }
  };

  const handleProcessInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!processing) return;

    const cleanNama = procNamaBarang.trim();
    if (!cleanNama) {
      setErrorMsg('Nama Barang wajib diisi.');
      return;
    }
    const cleanKode =
      procKodeSku.trim() ||
      barangOptions.find((s) => s.namaBarang.toLowerCase() === cleanNama.toLowerCase())?.kodeSku ||
      processing.kodeSku;

    if (!checker.trim()) {
      setErrorMsg('Nama Checker wajib diisi.');
      return;
    }

    const { isValid, items: validRows } = buildLotItemsPayload(lotRows, lotMode, locationLookupMap);

    if (!isValid) {
      setErrorMsg(
        lotMode === 'mixed'
          ? 'Pastikan setiap lokasi memiliki minimal 1 Nomor Lot, Total Zak (> 0), dan Lokasi Simpan.'
          : 'Pastikan semua baris Lot memiliki Nomor Lot, Jumlah Zak (> 0), dan Lokasi Simpan.',
      );
      return;
    }

    // Validasi kapasitas gabungan per lokasi jika lokasi ada di Master Lokasi
    const incomingPerLoc = new Map<string, number>();
    for (const r of validRows) {
      incomingPerLoc.set(r.lokasiKode, (incomingPerLoc.get(r.lokasiKode) ?? 0) + r.jumlahZak);
    }

    for (const [kodeLoc, zakInLoc] of incomingPerLoc.entries()) {
      const targetLoc = locationLookupMap.get(kodeLoc.toUpperCase());
      if (targetLoc) {
        const used = usedCapacityMap.get(targetLoc.kodeArea.toUpperCase()) ?? 0;
        if (used + zakInLoc > targetLoc.kapasitasMaksimalZak) {
          setErrorMsg(
            `Kapasitas lokasi ${targetLoc.kodeArea} (${targetLoc.kapasitasMaksimalZak} zak) tidak cukup untuk total ${zakInLoc} zak. Gunakan tombol "Bagi ke 2 Lokasi" / "Pecah Otomatis" atau ketik lokasi lain.`,
          );
          return;
        }
      }
    }

    const firstLoc = locationLookupMap.get(validRows[0].lokasiKode.toUpperCase());
    const summaryLotText = formatLotGabunganSummary(validRows);

    setSaving(true);
    setErrorMsg('');
    try {
      await processUnloadToInbound(uid, processing, {
        tanggalMasuk,
        kodeSku: cleanKode,
        namaBarang: cleanNama,
        grade: procGrade.trim() || 'Standard',
        asalPemasok: procPemasok.trim() || '-',
        jumlahZak: totalLotZak,
        lot: summaryLotText,
        lokasiKode: firstLoc?.kodeArea ?? validRows[0].lokasiKode,
        lokasiArea: firstLoc?.area ?? 'Lokasi Manual',
        lotItems: validRows,
        checker: checker.trim(),
        timbangan: Number(timbangan) || totalLotZak * KG_PER_ZAK,
        jenis: inJenis,
        catatan: inCatatan.trim(),
        jamMulai: jamMulai.trim(),
        jamSelesai: jamSelesai.trim(),
        kerani: kerani.trim() || checker.trim(),
      });
      await onReload();
      setProcessing(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses barang masuk.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: UnloadSchedule) => {
    setSaving(true);
    try {
      await deleteUnloadScheduleWithQueue(item);
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-950 flex items-start gap-2.5">
        <Layers className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <span>
          <strong>Dukungan Lot Multi Gabungan:</strong> 1 kedatangan bongkar dapat berisi banyak nomor lot sekaligus.
          Saat menekan <strong>Proses Masuk</strong>, Anda dapat menambahkan beberapa baris Lot (di satu lokasi
          gabungan atau di beberapa rak berbeda).
        </span>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No PO/SJ, SKU, pemasok..."
              className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
            />
          </div>

          <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
            {(['Aktif', 'Selesai', 'Semua'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Buat Jadwal Bongkar
        </button>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            Belum ada jadwal bongkar pada filter ini.
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-slate-500">{formatDateShort(item.tanggal)}</div>
                  <div className="font-mono font-bold text-sm text-slate-900 truncate">
                    {item.noPoSuratJalan}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold shrink-0 ${
                    item.status === 'Selesai'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {item.status}
                </span>
              </div>

              <div className="bg-slate-50 rounded-lg p-2.5 text-xs space-y-1">
                <div className="font-mono font-semibold text-emerald-900">{item.kodeSku}</div>
                <div className="font-medium text-slate-900">
                  {item.namaBarang} · {item.grade}
                </div>
                <div className="text-slate-600">Pemasok: {item.asalPemasok}</div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <div>
                  <span className="text-slate-500">Jenis: </span>
                  <span className="font-semibold text-slate-800">{item.jenis}</span>
                </div>
                <div className="font-mono tabular-nums text-right">
                  <span className="font-bold text-slate-900">{item.jumlahZak.toLocaleString('id-ID')} zak</span>{' '}
                  <span className="text-slate-500">({item.jumlahKg.toLocaleString('id-ID')} kg)</span>
                </div>
              </div>

              {item.status !== 'Selesai' && (
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openProcessModal(item)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    <PackageCheck className="w-4 h-4" />
                    Proses Masuk (Multi-Lot)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    disabled={saving}
                    className="p-2.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    title="Hapus Jadwal"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Table (PC) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal</th>
                <th className="py-3 px-4 font-semibold">No PO / Surat Jalan</th>
                <th className="py-3 px-4 font-semibold">Kode SKU &amp; Barang</th>
                <th className="py-3 px-4 font-semibold">Pemasok</th>
                <th className="py-3 px-4 font-semibold">Jenis</th>
                <th className="py-3 px-4 font-semibold text-right">Rencana Zak / Kg</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Belum ada jadwal bongkar pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{formatDateShort(item.tanggal)}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold text-slate-900">{item.noPoSuratJalan}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold text-emerald-900">{item.kodeSku}</div>
                      <div className="text-slate-700">
                        {item.namaBarang} · {item.grade}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{item.asalPemasok}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-800">{item.jenis}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div className="font-bold text-slate-900">{item.jumlahZak.toLocaleString('id-ID')} zak</div>
                      <div className="text-[11px] text-slate-500">{item.jumlahKg.toLocaleString('id-ID')} kg</div>
                    </td>
                    <td className="py-2.5 px-4 font-semibold">
                      <span className={item.status === 'Selesai' ? 'text-emerald-700' : 'text-amber-700'}>
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {item.status !== 'Selesai' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openProcessModal(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            Proses Masuk
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            disabled={saving}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                            title="Hapus Jadwal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Sudah Masuk Stok</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Buat Jadwal Bongkar */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl max-h-[92vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Buat Jadwal Bongkar Baru</h3>
                <p className="text-[11px] text-emerald-200">Otomatis masuk ke Antrian Bongkar Muat.</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateSchedule(e)} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Jadwal</label>
                  <input
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No PO / Surat Jalan</label>
                  <input
                    type="text"
                    value={noPoSuratJalan}
                    onChange={(e) => setNoPoSuratJalan(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: PO-2026-0412"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Barang (Pilih / Ketik Manual)
                  </label>
                  <input
                    type="text"
                    list="unload-create-nama-list"
                    value={namaBarangInput}
                    onChange={(e) => handleCreateNamaChange(e.target.value)}
                    maxLength={120}
                    placeholder="Ketik manual atau pilih nama barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                  <datalist id="unload-create-nama-list">
                    {barangOptions.map((s) => (
                      <option key={`${s.kodeSku}-${s.namaBarang}`} value={s.namaBarang}>
                        {s.kodeSku} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode SKU (Pilih / Ketik Manual)
                  </label>
                  <input
                    type="text"
                    list="unload-create-sku-list"
                    value={kodeSkuInput}
                    onChange={(e) => handleCreateSkuChange(e.target.value)}
                    maxLength={60}
                    placeholder="Opsional / ketik atau pilih Kode SKU"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                  <datalist id="unload-create-sku-list">
                    {barangOptions.map((s) => (
                      <option key={`${s.kodeSku}-sku`} value={s.kodeSku}>
                        {s.namaBarang} ({s.grade} · {s.asalPemasok})
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Grade</label>
                  <input
                    type="text"
                    value={gradeInput}
                    onChange={(e) => setGradeInput(e.target.value)}
                    maxLength={50}
                    placeholder="Contoh: Prime A / Standard"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Asal Pemasok</label>
                  <input
                    type="text"
                    value={pemasokInput}
                    onChange={(e) => setPemasokInput(e.target.value)}
                    maxLength={100}
                    placeholder="Nama supplier / asal barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Jumlah ({inputUnit === 'KG' ? 'Kg' : 'Zak'})
                    </label>
                    <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => handleSwitchCreateUnit('ZAK')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          inputUnit === 'ZAK' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                        }`}
                      >
                        Zak
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchCreateUnit('KG')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          inputUnit === 'KG' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                        }`}
                      >
                        Kg
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    value={qtyStr}
                    onChange={(e) => setQtyStr(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {inputUnit === 'KG' ? 'Konversi Otomatis (Zak)' : 'Berat Otomatis (Kg)'}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      inputUnit === 'KG'
                        ? `${computedCreateZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak`
                        : `${computedCreateKg.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg`
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 font-mono text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis</label>
                  <select
                    value={jenis}
                    onChange={(e) => setJenis(e.target.value as StockJenis)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Bukit">Bukit</option>
                    <option value="Alokasi">Alokasi</option>
                    <option value="Tokoplas">Tokoplas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Transporter</label>
                  <input
                    type="text"
                    value={transporter}
                    onChange={(e) => setTransporter(e.target.value)}
                    maxLength={100}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No Mobil</label>
                  <input
                    type="text"
                    value={noMobil}
                    onChange={(e) => setNoMobil(e.target.value)}
                    maxLength={30}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Sopir</label>
                  <input
                    type="text"
                    value={namaSopir}
                    onChange={(e) => setNamaSopir(e.target.value)}
                    maxLength={80}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  maxLength={300}
                  placeholder="Catatan tambahan..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Jadwal Bongkar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Proses ke Barang Masuk (Lot Multi Gabungan) */}
      {processing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-2xl max-h-[93vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm font-semibold">Proses Realisasi Barang Masuk (Lot Multi Gabungan)</h3>
                <p className="text-[11px] text-emerald-200 truncate">
                  {processing.kodeSku} · {processing.namaBarang} ({processing.noPoSuratJalan}) · Rencana:{' '}
                  {processing.jumlahZak.toLocaleString('id-ID')} zak
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProcessing(null)}
                className="p-1.5 rounded text-emerald-200 hover:bg-emerald-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleProcessInbound(e)} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Masuk (Sesuai Tanggal Bongkar)
                  </label>
                  <input
                    type="date"
                    value={tanggalMasuk}
                    onChange={(e) => setTanggalMasuk(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Transaksi</label>
                  <select
                    value={inJenis}
                    onChange={(e) => setInJenis(e.target.value as StockJenis)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Bukit">Bukit</option>
                    <option value="Alokasi">Alokasi</option>
                    <option value="Tokoplas">Tokoplas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Barang (Pilih / Ketik Manual)
                  </label>
                  <input
                    type="text"
                    list="unload-proc-nama-list"
                    value={procNamaBarang}
                    onChange={(e) => handleProcessNamaChange(e.target.value)}
                    maxLength={120}
                    placeholder="Ketik manual atau pilih nama barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                  <datalist id="unload-proc-nama-list">
                    {barangOptions.map((s) => (
                      <option key={`${s.kodeSku}-proc-nama`} value={s.namaBarang}>
                        {s.kodeSku} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode SKU (Pilih / Ketik Manual)
                  </label>
                  <input
                    type="text"
                    list="unload-proc-sku-list"
                    value={procKodeSku}
                    onChange={(e) => handleProcessSkuChange(e.target.value)}
                    maxLength={60}
                    placeholder="Ketik atau pilih Kode SKU"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                  <datalist id="unload-proc-sku-list">
                    {barangOptions.map((s) => (
                      <option key={`${s.kodeSku}-proc-sku`} value={s.kodeSku}>
                        {s.namaBarang} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                <strong>Info:</strong> No Transaksi Sage diinput langsung pada menu <strong>Barang Masuk</strong>.
              </div>

              {/* Blok Lot Multi Gabungan & Multi-Lot Campuran */}
              <MultiLotPlacementSection
                lotMode={lotMode}
                onChangeLotMode={setLotMode}
                lotRows={lotRows}
                onChangeRows={syncRowsAndWeight}
                locations={locations}
                usedCapacityMap={usedCapacityMap}
                datalistId="unload-loc-list"
                plannedZak={processing.jumlahZak}
                onAddRow={handleAddLotRow}
                onSplitTwoLocations={handleSplitRowTwoLocations}
                onAutoSplitByCapacity={handleAutoSplitByCapacity}
                onEqualizeLocation={handleEqualizeLocation}
                onClearError={() => setErrorMsg('')}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Timbangan Aktual (Kg)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={timbangan}
                    onChange={(e) => setTimbangan(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
                  <input
                    type="time"
                    value={jamMulai}
                    onChange={(e) => setJamMulai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai</label>
                  <input
                    type="time"
                    value={jamSelesai}
                    onChange={(e) => setJamSelesai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Checker</label>
                  <input
                    type="text"
                    value={checker}
                    onChange={(e) => setChecker(e.target.value)}
                    maxLength={80}
                    placeholder="Petugas checker"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kerani (Rincian)</label>
                  <input
                    type="text"
                    value={kerani}
                    onChange={(e) => setKerani(e.target.value)}
                    maxLength={80}
                    placeholder="Kosong = Checker"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                  <input
                    type="text"
                    value={inCatatan}
                    onChange={(e) => setInCatatan(e.target.value)}
                    maxLength={300}
                    placeholder="Kondisi kemasan, dll"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProcessing(null)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Memproses...' : 'Simpan ke Barang Masuk & Stok FIFO'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
