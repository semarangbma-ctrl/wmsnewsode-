import React, { useMemo, useState } from 'react';
import { Download, Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { createBatchLabel, PrintableLabel } from '../lib/barcodeUtils';
import { formatDateShort, formatMonthShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { formatLotForExcel, matchesLotSearch, parseLotTokens, roundQty } from '../lib/lotUtils';
import { createDirectInboundEntry, removeInboundLog, updateInboundLog, updateInboundLogSage } from '../services/wmsService';
import {
  InboundLog,
  KG_PER_ZAK,
  MasterLocation,
  MasterSku,
  StockBatch,
  StockJenis,
} from '../types/wms';
import { LabelPrintModal } from './LabelPrintModal';
import { LotBadges } from './LotBadges';
import {
  buildLotItemsPayload,
  LotEntryMode,
  LotFormRow,
  MultiLotPlacementSection,
} from './MultiLotPlacementSection';

interface InboundLogsViewProps {
  logs: InboundLog[];
  skus: MasterSku[];
  locations: MasterLocation[];
  batches: StockBatch[];
  canManage?: boolean;
  onReload: () => Promise<void>;
}

export const InboundLogsView: React.FC<InboundLogsViewProps> = ({
  logs,
  skus,
  locations,
  batches,
  canManage = true,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [jenisFilter, setJenisFilter] = useState('Semua');
  const [sageFilter, setSageFilter] = useState<'Semua' | 'BelumSage'>('Semua');
  const [monthFilter, setMonthFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [printLabels, setPrintLabels] = useState<PrintableLabel[]>([]);
  const [printTitle, setPrintTitle] = useState('Cetak Label Batch Masuk');
  const [printOpen, setPrintOpen] = useState(false);

  const openPrintForInbound = (log: InboundLog) => {
    const ids = new Set<string>();
    if (log.batchId) ids.add(log.batchId);
    for (const id of log.batchIds || []) {
      if (id) ids.add(id);
    }
    const linked = batches.filter((b) => ids.has(b.id));
    if (linked.length > 0) {
      setPrintLabels(linked.map((b) => createBatchLabel(b)));
    } else {
      const lotText = (log.lot || '-').slice(0, 28);
      setPrintLabels([
        {
          id: `inb-${log.id}`,
          kind: 'BATCH',
          badgeText: `BATCH · ${log.jenis.toUpperCase()}`,
          title: log.kodeSku,
          subtitle: log.namaBarang,
          qrPayload: log.batchId ? `BAT:${log.batchId}|${log.kodeSku}|${log.lot || '-'}` : `SKU:${log.kodeSku}`,
          barcodeValue: log.batchId ? `BAT:${log.batchId}` : `SKU:${log.kodeSku}`,
          metaLines: [
            `Lot: ${lotText}`,
            `Masuk: ${log.tanggalMasuk} · Lokasi: ${log.lokasi}`,
            `Stok: ${log.jumlahZak.toLocaleString('id-ID')} zak (${log.jumlahKg.toLocaleString('id-ID')} kg)`,
          ],
        },
      ]);
    }
    setPrintTitle(`Label Barang Masuk · ${log.kodeSku}`);
    setPrintOpen(true);
  };

  // Quick Input No Sage
  const [quickSageLog, setQuickSageLog] = useState<InboundLog | null>(null);
  const [quickSageValue, setQuickSageValue] = useState('');
  const [quickSageError, setQuickSageError] = useState('');

  // Edit penuh semua data Barang Masuk yang sudah tersimpan
  const [editing, setEditing] = useState<InboundLog | null>(null);
  const [editTanggal, setEditTanggal] = useState('');
  const [noTransaksiSage, setNoTransaksiSage] = useState('');
  const [editKodeSku, setEditKodeSku] = useState('');
  const [editNamaBarang, setEditNamaBarang] = useState('');
  const [editGrade, setEditGrade] = useState('Standard');
  const [editPemasok, setEditPemasok] = useState('');
  const [editPoSj, setEditPoSj] = useState('');
  const [editJenis, setEditJenis] = useState<StockJenis>('Bukit');
  const [editChecker, setEditChecker] = useState('');
  const [editTimbangan, setEditTimbangan] = useState<number>(0);
  const [catatan, setCatatan] = useState('');
  const [editLotMode, setEditLotMode] = useState<LotEntryMode>('per_lot');
  const [editLotRows, setEditLotRows] = useState<LotFormRow[]>([]);
  const [editPickedZakTotal, setEditPickedZakTotal] = useState<number>(0);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);

  // Hapus data Barang Masuk
  const [deleting, setDeleting] = useState<InboundLog | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Modal Input Barang Masuk langsung (ringkas: wajib di atas, detail tambahan di bawah)
  const todayStr = new Date().toISOString().slice(0, 10);
  const [createOpen, setCreateOpen] = useState(false);
  const [showCreateExtra, setShowCreateExtra] = useState(false);
  const [inTanggal, setInTanggal] = useState(todayStr);
  const [inSageNo, setInSageNo] = useState('');
  const [selectedSkuCode, setSelectedSkuCode] = useState('');
  const [inNamaBarang, setInNamaBarang] = useState('');
  const [inGrade, setInGrade] = useState('Standard');
  const [inPemasok, setInPemasok] = useState('');
  const [inPoSj, setInPoSj] = useState('');
  const [inJenis, setInJenis] = useState<StockJenis>('Bukit');
  const [lotMode, setLotMode] = useState<LotEntryMode>('per_lot');
  const [lotRows, setLotRows] = useState<LotFormRow[]>([]);
  const [inTimbangan, setInTimbangan] = useState<number>(2500);
  const [inJamMulai, setInJamMulai] = useState('08:00');
  const [inJamSelesai, setInJamSelesai] = useState('09:00');
  const [inChecker, setInChecker] = useState('');
  const [inKerani, setInKerani] = useState('');
  const [inCatatan, setInCatatan] = useState('');
  const [createError, setCreateError] = useState('');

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

  const toLocalYmd = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const applyDatePreset = (preset: 'today' | '7days' | 'month' | 'reset') => {
    const now = new Date();
    const today = toLocalYmd(now);
    if (preset === 'today') {
      setMonthFilter('');
      setStartDate(today);
      setEndDate(today);
      return;
    }
    if (preset === '7days') {
      const prev = new Date(now);
      prev.setDate(prev.getDate() - 6);
      setMonthFilter('');
      setStartDate(toLocalYmd(prev));
      setEndDate(today);
      return;
    }
    if (preset === 'month') {
      const ym = today.slice(0, 7);
      const [yStr, mStr] = ym.split('-');
      const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
      setMonthFilter(ym);
      setStartDate(`${ym}-01`);
      setEndDate(`${ym}-${String(lastDay).padStart(2, '0')}`);
      return;
    }
    setMonthFilter('');
    setStartDate('');
    setEndDate('');
  };

  const handleMonthChange = (val: string) => {
    setMonthFilter(val);
    if (!val) {
      setStartDate('');
      setEndDate('');
      return;
    }
    const [yStr, mStr] = val.split('-');
    const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
    setStartDate(`${val}-01`);
    setEndDate(`${val}-${String(lastDay).padStart(2, '0')}`);
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return logs.filter((l) => {
      if (monthFilter && !l.tanggalMasuk.startsWith(monthFilter)) return false;
      if (startDate && l.tanggalMasuk < startDate) return false;
      if (endDate && l.tanggalMasuk > endDate) return false;
      if (jenisFilter !== 'Semua' && l.jenis !== jenisFilter) return false;
      if (sageFilter === 'BelumSage' && (l.noTransaksiSage || '').trim()) return false;
      if (
        q &&
        !(l.noTransaksiSage || '').toLowerCase().includes(q) &&
        !l.kodeSku.toLowerCase().includes(q) &&
        !l.namaBarang.toLowerCase().includes(q) &&
        !l.noPoSuratJalan.toLowerCase().includes(q) &&
        !matchesLotSearch(q, l.lot, l.lotDetails) &&
        !l.lokasi.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, monthFilter, startDate, endDate, jenisFilter, sageFilter, search]);

  const summaryTotals = useMemo(
    () => ({
      zak: filtered.reduce((sum, l) => sum + l.jumlahZak, 0),
      kg: filtered.reduce((sum, l) => sum + l.jumlahKg, 0),
    }),
    [filtered],
  );

  const pendingSageCount = useMemo(
    () => logs.filter((l) => !(l.noTransaksiSage || '').trim()).length,
    [logs],
  );

  const openQuickSageModal = (log: InboundLog) => {
    setQuickSageLog(log);
    setQuickSageValue(log.noTransaksiSage || '');
    setQuickSageError('');
  };

  const handleSaveQuickSage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickSageLog) return;
    const clean = quickSageValue.trim();
    if (!clean) {
      setQuickSageError('Masukkan No Transaksi Sage.');
      return;
    }
    setSaving(true);
    setQuickSageError('');
    try {
      await updateInboundLogSage(quickSageLog.id, { noTransaksiSage: clean });
      await onReload();
      setQuickSageLog(null);
    } catch (err) {
      setQuickSageError(err instanceof Error ? err.message : 'Gagal menyimpan No Sage.');
    } finally {
      setSaving(false);
    }
  };

  const getLinkedStats = (log: InboundLog) => {
    const linkedBatchIds = new Set<string>([
      ...(log.batchId ? [log.batchId] : []),
      ...(Array.isArray(log.batchIds) ? log.batchIds : []),
    ]);
    const linkedBatches = batches.filter((b) => linkedBatchIds.has(b.id));
    const pickedZakTotal = linkedBatches.reduce(
      (sum, b) => sum + Math.max(0, b.jumlahZakAwal - b.sisaZak),
      0,
    );
    return { linkedBatchIds, linkedBatches, pickedZakTotal };
  };

  const editUsedCapacityMap = useMemo(() => {
    if (!editing) return usedCapacityMap;
    const linkedIds = new Set<string>([
      ...(editing.batchId ? [editing.batchId] : []),
      ...(Array.isArray(editing.batchIds) ? editing.batchIds : []),
    ]);
    const map = new Map<string, number>();
    for (const b of batches) {
      if (linkedIds.has(b.id)) continue;
      if (b.sisaZak > 0 && b.status === 'Tersedia') {
        const key = b.lokasiKode.toUpperCase();
        map.set(key, (map.get(key) ?? 0) + b.sisaZak);
      }
    }
    return map;
  }, [batches, editing, usedCapacityMap]);

  const editPlannedByLoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of editLotRows) {
      const key = r.lokasiKode.trim().toUpperCase();
      if (!key) continue;
      map.set(key, roundQty((map.get(key) ?? 0) + Math.max(0, roundQty(Number(r.jumlahZak) || 0))));
    }
    return map;
  }, [editLotRows]);

  const openEditModal = (log: InboundLog) => {
    const { linkedBatches, pickedZakTotal } = getLinkedStats(log);
    const ts = Date.now();
    let initialLots: LotFormRow[] = [];
    let isMixedInitial = false;

    const mapBreakdownRow = (
      d: { lot: string; jumlahZak: number; lokasiKode: string; isMixedLot?: boolean; lotList?: string[] },
      key: string,
      fallbackLoc: string,
    ): LotFormRow => {
      const mixedTokens =
        d.isMixedLot || (Array.isArray(d.lotList) && d.lotList.length > 0)
          ? Array.isArray(d.lotList) && d.lotList.length > 0
            ? d.lotList
            : parseLotTokens(d.lot)
          : undefined;
      if (mixedTokens && mixedTokens.length > 0) {
        isMixedInitial = true;
      }
      return {
        rowKey: key,
        lot: d.lot || log.lot || '',
        lotList: mixedTokens,
        jumlahZak: Math.max(0.01, roundQty(Number(d.jumlahZak) || 0)),
        lokasiKode: (d.lokasiKode || fallbackLoc || '').toUpperCase(),
      };
    };

    if (Array.isArray(log.lotDetails) && log.lotDetails.length > 0) {
      initialLots = log.lotDetails.map((d, idx) => mapBreakdownRow(d, `edit_${ts}_${idx}`, log.lokasi));
    } else if (linkedBatches.length > 0) {
      initialLots = linkedBatches.flatMap((b, idx) =>
        Array.isArray(b.lotDetails) && b.lotDetails.length > 0
          ? b.lotDetails.map((d, subIdx) =>
              mapBreakdownRow(d, `edit_${ts}_${idx}_${subIdx}`, b.lokasiKode),
            )
          : [
              {
                rowKey: `edit_${ts}_${idx}`,
                lot: b.lot,
                jumlahZak: Math.max(0.01, roundQty(Number(b.jumlahZakAwal) || 0)),
                lokasiKode: b.lokasiKode.toUpperCase(),
              },
            ],
      );
    }
    if (initialLots.length === 0) {
      initialLots = [
        {
          rowKey: `edit_${ts}_0`,
          lot: log.lot || '',
          jumlahZak: Math.max(1, log.jumlahZak || 1),
          lokasiKode: (log.lokasi.split(',')[0] || 'A01').trim().toUpperCase(),
        },
      ];
    }

    setEditing(log);
    setEditTanggal(log.tanggalMasuk || '');
    setNoTransaksiSage(log.noTransaksiSage || '');
    setEditKodeSku(log.kodeSku || '');
    setEditNamaBarang(log.namaBarang || '');
    setEditGrade(log.grade || 'Standard');
    setEditPemasok(log.asalPemasok || '');
    setEditPoSj(log.noPoSuratJalan || '');
    setEditJenis(log.jenis);
    setEditChecker(log.checker || '');
    setEditTimbangan(Number(log.timbangan) || 0);
    setCatatan(log.catatan || '');
    setEditLotMode(isMixedInitial ? 'mixed' : 'per_lot');
    setEditLotRows(initialLots);
    setEditPickedZakTotal(pickedZakTotal);
    setEditError('');
  };

  const handleEditSkuChange = (val: string) => {
    setEditKodeSku(val);
    const matched = skus.find((s) => s.kodeSku.toLowerCase() === val.trim().toLowerCase());
    if (matched) {
      setEditNamaBarang(matched.namaBarang);
      setEditGrade(matched.grade);
      setEditPemasok(matched.asalPemasok);
    }
  };

  const syncEditLotsAndWeight = (nextRows: LotFormRow[]) => {
    setEditLotRows(nextRows);
    const nextTotal = roundQty(
      nextRows.reduce((sum, r) => sum + Math.max(0, roundQty(Number(r.jumlahZak) || 0)), 0),
    );
    setEditTimbangan(roundQty(nextTotal * KG_PER_ZAK));
  };

  const handleAddEditLotRow = () => {
    const baseLoc = editLotRows[0]?.lokasiKode ?? locations[0]?.kodeArea ?? 'A01';
    syncEditLotsAndWeight([
      ...editLotRows,
      {
        rowKey: `edit_${Date.now()}_${editLotRows.length + 1}`,
        lot: '',
        lotList: editLotMode === 'mixed' ? [] : undefined,
        jumlahZak: 50,
        lokasiKode: baseLoc,
      },
    ]);
  };

  const handleEditSplitTwoLocations = (targetRowKey?: string) => {
    const idx = targetRowKey ? editLotRows.findIndex((r) => r.rowKey === targetRowKey) : 0;
    const row = editLotRows[idx >= 0 ? idx : 0];
    if (!row) return;
    const qty = roundQty(Number(row.jumlahZak) || 0);
    if (qty <= 0.02) return;

    const currentKey = row.lokasiKode.trim().toUpperCase();
    const loc1 = locationLookupMap.get(currentKey);
    const usedElsewhere1 = editLotRows.reduce((s, r) => {
      if (r.rowKey === row.rowKey) return s;
      return r.lokasiKode.trim().toUpperCase() === currentKey
        ? roundQty(s + Math.max(0, roundQty(Number(r.jumlahZak) || 0)))
        : s;
    }, 0);
    const free1 = loc1
      ? Math.max(0, loc1.kapasitasMaksimalZak - (editUsedCapacityMap.get(currentKey) ?? 0) - usedElsewhere1)
      : qty;

    const firstQty = free1 > 0 && free1 < qty ? roundQty(free1) : roundQty(qty / 2);
    const secondQty = roundQty(qty - firstQty);
    if (secondQty <= 0) return;

    const nextLocCandidate =
      locations.find((l) => {
        if (l.area.includes('Perbaikan') || l.area.includes('Karantina')) return false;
        const k = l.kodeArea.toUpperCase();
        if (k === currentKey) return false;
        const free = l.kapasitasMaksimalZak - (editUsedCapacityMap.get(k) ?? 0) - (editPlannedByLoc.get(k) ?? 0);
        return free >= secondQty;
      }) ??
      locations.find((l) => {
        if (l.area.includes('Perbaikan') || l.area.includes('Karantina')) return false;
        const k = l.kodeArea.toUpperCase();
        if (k === currentKey) return false;
        return l.kapasitasMaksimalZak - (editUsedCapacityMap.get(k) ?? 0) > 0;
      });

    const secondLoc = nextLocCandidate?.kodeArea ?? `${row.lokasiKode || 'RAK'}-2`;
    const ts = Date.now();
    const replacement: LotFormRow[] = [
      { ...row, jumlahZak: firstQty },
      {
        rowKey: `edit_${ts}_split`,
        lot: row.lot,
        lotList: row.lotList ? [...row.lotList] : undefined,
        jumlahZak: secondQty,
        lokasiKode: secondLoc,
      },
    ];
    syncEditLotsAndWeight([
      ...editLotRows.slice(0, idx >= 0 ? idx : 0),
      ...replacement,
      ...editLotRows.slice((idx >= 0 ? idx : 0) + 1),
    ]);
    setEditError('');
  };

  const handleEditAutoSplitByCapacity = (targetRowKey?: string) => {
    const idx = targetRowKey ? editLotRows.findIndex((r) => r.rowKey === targetRowKey) : 0;
    const row = editLotRows[idx >= 0 ? idx : 0];
    if (!row) return;
    let remaining = roundQty(Number(row.jumlahZak) || 0);
    if (remaining <= 0) return;

    const tempUsed = new Map<string, number>();
    for (const [k, v] of editUsedCapacityMap.entries()) tempUsed.set(k, v);
    for (const r of editLotRows) {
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
        rowKey: allocated.length === 0 ? row.rowKey : `edit_${ts}_${allocated.length}`,
        lot: row.lot,
        lotList: row.lotList ? [...row.lotList] : undefined,
        jumlahZak: take,
        lokasiKode: loc.kodeArea,
      });
      tempUsed.set(k, (tempUsed.get(k) ?? 0) + take);
      remaining -= take;
    }

    if (allocated.length === 0) {
      handleEditSplitTwoLocations(row.rowKey);
      return;
    }
    if (remaining > 0) {
      allocated.push({
        rowKey: `edit_${ts}_rem`,
        lot: row.lot,
        lotList: row.lotList ? [...row.lotList] : undefined,
        jumlahZak: remaining,
        lokasiKode: 'STAGING',
      });
    }

    syncEditLotsAndWeight([
      ...editLotRows.slice(0, idx >= 0 ? idx : 0),
      ...allocated,
      ...editLotRows.slice((idx >= 0 ? idx : 0) + 1),
    ]);
    setEditError('');
  };

  const handleEqualizeEditLocation = () => {
    if (editLotRows.length === 0) return;
    const primaryLoc = editLotRows[0].lokasiKode;
    syncEditLotsAndWeight(editLotRows.map((r) => ({ ...r, lokasiKode: primaryLoc })));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const cleanSku = editKodeSku.trim();
    const cleanNama = editNamaBarang.trim();
    const cleanPo = editPoSj.trim();
    const cleanChecker = editChecker.trim();
    if (!editTanggal.trim() || !cleanSku || !cleanNama || !cleanPo || !cleanChecker) {
      setEditError('Tanggal Masuk, Kode SKU, Nama Barang, No PO/SJ, dan Checker wajib diisi.');
      return;
    }

    let lotItemsPayload:
      | Array<{
          lot: string;
          jumlahZak: number;
          lokasiKode: string;
          lokasiArea?: string;
          isMixedLot?: boolean;
          lotList?: string[];
        }>
      | undefined;

    if (editPickedZakTotal === 0) {
      const { isValid, items: validRows } = buildLotItemsPayload(
        editLotRows,
        editLotMode,
        locationLookupMap,
      );

      if (!isValid) {
        setEditError(
          editLotMode === 'mixed'
            ? 'Pastikan setiap lokasi memiliki minimal 1 Nomor Lot, Total Zak (> 0), dan Lokasi Simpan.'
            : 'Pastikan semua baris Lot memiliki Nomor Lot, Jumlah Zak (> 0), dan Lokasi Simpan.',
        );
        return;
      }

      const incomingPerLoc = new Map<string, number>();
      for (const r of validRows) {
        incomingPerLoc.set(r.lokasiKode, (incomingPerLoc.get(r.lokasiKode) ?? 0) + r.jumlahZak);
      }

      for (const [kodeLoc, zakInLoc] of incomingPerLoc.entries()) {
        const targetLoc = locationLookupMap.get(kodeLoc.toUpperCase());
        if (targetLoc) {
          const used = editUsedCapacityMap.get(targetLoc.kodeArea.toUpperCase()) ?? 0;
          if (used + zakInLoc > targetLoc.kapasitasMaksimalZak) {
            const free = Math.max(0, targetLoc.kapasitasMaksimalZak - used);
            setEditError(
              `Kapasitas lokasi ${targetLoc.kodeArea} (${targetLoc.kapasitasMaksimalZak} zak) tidak cukup untuk ${zakInLoc} zak (sisa ruang: ${free} zak).`,
            );
            return;
          }
        }
      }

      lotItemsPayload = validRows;
    }

    setSaving(true);
    setEditError('');
    try {
      await updateInboundLog(editing.id, {
        tanggalMasuk: editTanggal.trim(),
        noTransaksiSage: noTransaksiSage.trim(),
        kodeSku: cleanSku,
        namaBarang: cleanNama,
        grade: editGrade.trim() || 'Standard',
        asalPemasok: editPemasok.trim() || '-',
        noPoSuratJalan: cleanPo,
        checker: cleanChecker,
        timbangan: Math.max(0, Number(editTimbangan) || 0),
        jenis: editJenis,
        catatan: catatan.trim(),
        lotItems: lotItemsPayload,
      });
      await onReload();
      setEditing(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui data barang masuk.');
    } finally {
      setSaving(false);
    }
  };

  const openDeleteModal = (log: InboundLog) => {
    setDeleting(log);
    setDeleteError('');
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeletingLoading(true);
    setDeleteError('');
    try {
      await removeInboundLog(deleting.id);
      await onReload();
      setDeleting(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus data barang masuk.');
    } finally {
      setDeletingLoading(false);
    }
  };

  const openCreateModal = () => {
    const firstSku = skus[0];
    const firstAvailable = locations.find((l) => {
      if (l.area.includes('Perbaikan') || l.area.includes('Karantina')) return false;
      const used = usedCapacityMap.get(l.kodeArea.toUpperCase()) ?? 0;
      return l.kapasitasMaksimalZak - used > 0;
    }) ?? locations.find((l) => !l.area.includes('Perbaikan') && !l.area.includes('Karantina'));
    const defaultLoc = firstAvailable?.kodeArea ?? locations[0]?.kodeArea ?? 'A01';

    setInTanggal(todayStr);
    setInSageNo('');
    setSelectedSkuCode(firstSku?.kodeSku || '');
    setInNamaBarang(firstSku?.namaBarang || '');
    setInGrade(firstSku?.grade || 'Standard');
    setInPemasok(firstSku?.asalPemasok || '');
    setInPoSj('');
    setInJenis('Bukit');
    setLotMode('per_lot');
    setLotRows([
      {
        rowKey: `row_${Date.now()}_1`,
        lot: '',
        lotList: [],
        jumlahZak: 100,
        lokasiKode: defaultLoc,
      },
    ]);
    setInTimbangan(100 * KG_PER_ZAK);
    setInJamMulai('08:00');
    setInJamSelesai('09:00');
    setInChecker('');
    setInKerani('');
    setInCatatan('');
    setShowCreateExtra(false);
    setCreateError('');
    setCreateOpen(true);
  };

  const handleSkuInputChange = (value: string) => {
    setSelectedSkuCode(value);
    const matched = skus.find((s) => s.kodeSku.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      setInNamaBarang(matched.namaBarang);
      setInGrade(matched.grade);
      setInPemasok(matched.asalPemasok);
    }
  };

  const syncRowsAndWeight = (nextRows: LotFormRow[]) => {
    setLotRows(nextRows);
    const nextTotal = roundQty(
      nextRows.reduce((sum, r) => sum + Math.max(0, roundQty(Number(r.jumlahZak) || 0)), 0),
    );
    setInTimbangan(roundQty(nextTotal * KG_PER_ZAK));
  };

  const handleAddLotRow = () => {
    const baseLoc = lotRows[0]?.lokasiKode ?? locations[0]?.kodeArea ?? 'A01';

    syncRowsAndWeight([
      ...lotRows,
      {
        rowKey: `row_${Date.now()}_${lotRows.length + 1}`,
        lot: '',
        lotList: lotMode === 'mixed' ? [] : undefined,
        jumlahZak: 50,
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
    setCreateError('');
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
        lokasiKode: 'STAGING',
      });
    }

    const nextRows = [
      ...lotRows.slice(0, idx >= 0 ? idx : 0),
      ...allocated,
      ...lotRows.slice((idx >= 0 ? idx : 0) + 1),
    ];
    syncRowsAndWeight(nextRows);
    setCreateError('');
  };

  const handleEqualizeLocation = () => {
    if (lotRows.length === 0) return;
    const primaryLoc = lotRows[0].lokasiKode;
    syncRowsAndWeight(lotRows.map((r) => ({ ...r, lokasiKode: primaryLoc })));
  };

  const handleCreateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKodeSku = selectedSkuCode.trim();
    const cleanNamaBarang = inNamaBarang.trim();
    if (!cleanKodeSku || !cleanNamaBarang) {
      setCreateError('Kode SKU dan Nama Barang wajib diisi (pilih daftar atau ketik manual).');
      return;
    }
    if (!inPoSj.trim()) {
      setCreateError('No PO / Surat Jalan wajib diisi.');
      return;
    }
    if (!inChecker.trim()) {
      setCreateError('Nama Checker wajib diisi.');
      return;
    }

    const { isValid, items: validRows } = buildLotItemsPayload(lotRows, lotMode, locationLookupMap);

    if (!isValid) {
      setCreateError(
        lotMode === 'mixed'
          ? 'Pastikan setiap lokasi memiliki minimal 1 Nomor Lot, Total Zak (> 0), dan Lokasi Simpan.'
          : 'Pastikan semua baris Lot memiliki Nomor Lot, Jumlah Zak (> 0), dan Lokasi Simpan.',
      );
      return;
    }

    const incomingPerLoc = new Map<string, number>();
    for (const r of validRows) {
      incomingPerLoc.set(r.lokasiKode, (incomingPerLoc.get(r.lokasiKode) ?? 0) + r.jumlahZak);
    }

    for (const [kodeLoc, zakInLoc] of incomingPerLoc.entries()) {
      const targetLoc = locationLookupMap.get(kodeLoc.toUpperCase());
      if (targetLoc) {
        const used = usedCapacityMap.get(targetLoc.kodeArea.toUpperCase()) ?? 0;
        if (used + zakInLoc > targetLoc.kapasitasMaksimalZak) {
          setCreateError(
            `Kapasitas lokasi ${targetLoc.kodeArea} (${targetLoc.kapasitasMaksimalZak} zak) tidak cukup untuk ${zakInLoc} zak. Gunakan tombol "Bagi ke 2 Lokasi" / "Pecah Otomatis" atau ketik lokasi lain.`,
          );
          return;
        }
      }
    }

    const matchedSku = skus.find((s) => s.kodeSku.toLowerCase() === cleanKodeSku.toLowerCase());
    setSaving(true);
    setCreateError('');
    try {
      await createDirectInboundEntry({
        tanggalMasuk: inTanggal,
        noTransaksiSage: inSageNo.trim(),
        kodeSku: matchedSku ? matchedSku.kodeSku : cleanKodeSku,
        namaBarang: cleanNamaBarang,
        grade: inGrade.trim() || matchedSku?.grade || 'Standard',
        asalPemasok: inPemasok.trim() || matchedSku?.asalPemasok || '-',
        noPoSuratJalan: inPoSj.trim(),
        lotItems: validRows,
        checker: inChecker.trim(),
        timbangan: Number(inTimbangan) || totalLotZak * KG_PER_ZAK,
        jenis: inJenis,
        catatan: inCatatan.trim(),
        jamMulai: inJamMulai.trim(),
        jamSelesai: inJamSelesai.trim(),
        kerani: inKerani.trim() || inChecker.trim(),
      });
      await onReload();
      setCreateOpen(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Gagal menyimpan barang masuk.');
    } finally {
      setSaving(false);
    }
  };

  const exportExcel = async () => {
    const today = toLocalYmd(new Date());
    const totalZak = filtered.reduce((sum, l) => sum + l.jumlahZak, 0);
    const totalKg = filtered.reduce((sum, l) => sum + l.jumlahKg, 0);
    const totalTimbangan = filtered.reduce((sum, l) => sum + l.timbangan, 0);
    const periodLabel =
      startDate && endDate
        ? `${formatDateShort(startDate)} s/d ${formatDateShort(endDate)}`
        : startDate
          ? `Mulai ${formatDateShort(startDate)}`
          : endDate
            ? `Sampai ${formatDateShort(endDate)}`
            : monthFilter
              ? formatMonthShort(monthFilter)
              : 'Semua Tanggal';

    await exportExcelWorkbook(`barang-masuk-${today}.xlsx`, [
      {
        sheetName: 'Barang Masuk',
        title: 'LAPORAN RIWAYAT BARANG MASUK GUDANG',
        subtitle: `Periode: ${periodLabel} | Filter Jenis: ${jenisFilter} | Jumlah Transaksi: ${filtered.length} | Tanggal Cetak: ${formatDateShort(today)}`,
        tableName: 'TblBarangMasuk',
        columns: [
          { header: 'Tanggal Masuk', align: 'center', width: 15 },
          { header: 'No Transaksi Sage', width: 20 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Grade', width: 14 },
          { header: 'Jumlah Zak', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Jumlah Kg', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Lot (Multi Gabungan)', width: 30 },
          { header: 'Asal Pemasok', width: 24 },
          { header: 'No PO/Surat Jalan', width: 20 },
          { header: 'Lokasi', align: 'center', width: 14 },
          { header: 'Checker', width: 18 },
          { header: 'Timbangan (Kg)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Jenis', align: 'center', width: 13 },
          { header: 'Catatan', width: 28 },
        ],
        rows: filtered.map((l) => [
          formatDateShort(l.tanggalMasuk),
          l.noTransaksiSage || '-',
          l.kodeSku,
          l.namaBarang,
          l.grade,
          l.jumlahZak,
          l.jumlahKg,
          formatLotForExcel(l.lot, l.lotDetails),
          l.asalPemasok,
          l.noPoSuratJalan,
          l.lokasi,
          l.checker,
          l.timbangan,
          l.jenis,
          l.catatan || '-',
        ]),
        totalsRow: [
          'TOTAL',
          '',
          '',
          `${filtered.length} Data`,
          '',
          totalZak,
          totalKg,
          '',
          '',
          '',
          '',
          '',
          totalTimbangan,
          '',
          '',
        ],
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No Sage, SKU, barang, lot, PO..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
            </div>
            <select
              value={jenisFilter}
              onChange={(e) => setJenisFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Jenis</option>
              <option value="Bukit">Bukit</option>
              <option value="Alokasi">Alokasi</option>
              <option value="Tokoplas">Tokoplas</option>
            </select>
            <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
              <button
                type="button"
                onClick={() => setSageFilter('Semua')}
                className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sageFilter === 'Semua' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => setSageFilter('BelumSage')}
                className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sageFilter === 'BelumSage'
                    ? 'bg-white text-amber-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Belum No Sage ({pendingSageCount})
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Input Barang Masuk
              </button>
            )}
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-600 font-medium">Tanggal Masuk:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setMonthFilter('');
                setStartDate(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              title="Dari tanggal"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setMonthFilter('');
                setEndDate(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              title="Sampai tanggal"
            />
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              title="Filter per bulan"
            />
            <button
              type="button"
              onClick={() => applyDatePreset('today')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('7days')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('month')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              Bulan Ini
            </button>
            {(monthFilter || startDate || endDate || search || jenisFilter !== 'Semua' || sageFilter !== 'Semua') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setJenisFilter('Semua');
                  setSageFilter('Semua');
                  applyDatePreset('reset');
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold border border-amber-200 bg-amber-50 rounded-lg text-amber-900 hover:bg-amber-100"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 text-xs text-slate-600">
            <span>
              Menampilkan <strong className="text-slate-900">{filtered.length}</strong> transaksi masuk
            </span>
            <span className="font-mono tabular-nums font-semibold text-emerald-900">
              Total: {summaryTotals.zak.toLocaleString('id-ID')} zak · {summaryTotals.kg.toLocaleString('id-ID')} kg
            </span>
          </div>
        </div>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden space-y-3 max-h-[560px] overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            Belum ada data barang masuk pada filter ini.
          </div>
        ) : (
          filtered.map((l) => (
            <div key={l.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-slate-500">
                    {formatDateShort(l.tanggalMasuk)} · {l.noPoSuratJalan}
                  </div>
                  {l.noTransaksiSage ? (
                    <div className="font-mono font-bold text-xs text-amber-800 truncate">
                      Sage: {l.noTransaksiSage}
                    </div>
                  ) : canManage ? (
                    <button
                      type="button"
                      onClick={() => openQuickSageModal(l)}
                      className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300"
                    >
                      <Plus className="w-3 h-3" />
                      Input No Sage
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Belum ada No Sage</span>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-bold text-sm text-emerald-800">{l.lokasi}</div>
                  <div className="text-[11px] font-medium text-slate-600">{l.jenis}</div>
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-2.5 text-xs space-y-1.5">
                <div className="font-medium text-slate-900">
                  <span className="font-mono text-emerald-900 font-semibold">{l.kodeSku}</span> — {l.namaBarang} ({l.grade})
                </div>
                <LotBadges lot={l.lot} lotDetails={l.lotDetails} showLocation compact />
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <div className="text-slate-600">
                  Checker: <span className="font-medium text-slate-800">{l.checker}</span>
                </div>
                <div className="font-mono tabular-nums text-right">
                  <span className="font-bold text-slate-900">{l.jumlahZak.toLocaleString('id-ID')} zak</span>{' '}
                  <span className="text-slate-500">({l.timbangan.toLocaleString('id-ID')} kg)</span>
                </div>
              </div>

              {canManage && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => openPrintForInbound(l)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-emerald-800 hover:bg-emerald-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Label
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(l)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeleteModal(l)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-200 bg-red-50 text-red-800 hover:bg-red-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Table (Ringkas 6 Kolom dengan Scroll) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal &amp; Dokumen</th>
                <th className="py-3 px-4 font-semibold">Barang &amp; Jenis</th>
                <th className="py-3 px-4 font-semibold">Lokasi &amp; Lot</th>
                <th className="py-3 px-4 font-semibold text-right">Jumlah</th>
                <th className="py-3 px-4 font-semibold">Checker &amp; Pemasok</th>
                {canManage && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 6 : 5} className="py-10 text-center text-slate-500">
                    Belum ada data barang masuk pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-emerald-50/40 align-top">
                    <td className="py-3 px-4 whitespace-nowrap space-y-1">
                      <div className="font-mono tabular-nums font-medium text-slate-900">
                        {formatDateShort(l.tanggalMasuk)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{l.noPoSuratJalan}</div>
                      {l.noTransaksiSage ? (
                        <div className="font-mono text-[11px] font-semibold text-amber-800">
                          Sage: {l.noTransaksiSage}
                        </div>
                      ) : canManage ? (
                        <button
                          type="button"
                          onClick={() => openQuickSageModal(l)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
                        >
                          <Plus className="w-3 h-3" />
                          Input No Sage
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Belum No Sage</span>
                      )}
                    </td>
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="font-mono font-semibold text-emerald-900">{l.kodeSku}</div>
                      <div className="font-medium text-slate-900">
                        {l.namaBarang} · {l.grade}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {l.jenis}
                        {l.catatan ? ` · ${l.catatan}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-[200px] space-y-1">
                      <div className="font-mono font-bold text-emerald-800">{l.lokasi}</div>
                      <LotBadges lot={l.lot} lotDetails={l.lotDetails} showLocation compact />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-bold text-slate-900">{l.jumlahZak.toLocaleString('id-ID')} zak</div>
                      <div className="text-[11px] text-slate-500">{l.timbangan.toLocaleString('id-ID')} kg</div>
                    </td>
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="font-medium text-slate-800">{l.checker}</div>
                      <div className="text-[11px] text-slate-500">{l.asalPemasok}</div>
                    </td>
                    {canManage && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openPrintForInbound(l)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-emerald-50 hover:text-emerald-800"
                            title="Cetak Label Batch Barcode/QR"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(l)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                            title="Edit Data Barang Masuk"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDeleteModal(l)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700"
                            title="Hapus Data Barang Masuk"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Cepat Input No Transaksi Sage */}
      {quickSageLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Input No Transaksi Sage</h3>
                <p className="text-[11px] text-emerald-200">
                  {quickSageLog.kodeSku} · {quickSageLog.noPoSuratJalan} ({quickSageLog.jumlahZak} zak)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickSageLog(null)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveQuickSage(e)} className="p-5 space-y-4">
              {quickSageError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {quickSageError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No Transaksi Sage</label>
                <input
                  type="text"
                  value={quickSageValue}
                  onChange={(e) => setQuickSageValue(e.target.value)}
                  maxLength={80}
                  autoFocus
                  placeholder="Contoh: SAGE-2026-0412"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:border-emerald-700"
                  required
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setQuickSageLog(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan No Sage'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Penuh Data Barang Masuk (Khusus Kepala Gudang & Admin) */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-2xl max-h-[93vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Edit Data Barang Masuk</h3>
                <p className="text-[11px] text-emerald-200">
                  Perubahan otomatis disinkronkan ke Stok FIFO &amp; Rincian Transaksi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {editError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Masuk (FIFO)</label>
                  <input
                    type="date"
                    value={editTanggal}
                    onChange={(e) => setEditTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No Transaksi Sage</label>
                  <input
                    type="text"
                    value={noTransaksiSage}
                    onChange={(e) => setNoTransaksiSage(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: SAGE-2026-0412"
                    className="w-full px-3 py-2 text-xs border border-amber-300 bg-amber-50/40 rounded-lg font-mono focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kode SKU</label>
                  <input
                    type="text"
                    list="edit-inbound-sku-list"
                    value={editKodeSku}
                    onChange={(e) => handleEditSkuChange(e.target.value)}
                    maxLength={60}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                  <datalist id="edit-inbound-sku-list">
                    {skus.map((s) => (
                      <option key={s.id} value={s.kodeSku}>
                        {s.namaBarang} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
                  <input
                    type="text"
                    value={editNamaBarang}
                    onChange={(e) => setEditNamaBarang(e.target.value)}
                    maxLength={120}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Grade</label>
                  <input
                    type="text"
                    value={editGrade}
                    onChange={(e) => setEditGrade(e.target.value)}
                    maxLength={50}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Asal Pemasok</label>
                  <input
                    type="text"
                    value={editPemasok}
                    onChange={(e) => setEditPemasok(e.target.value)}
                    maxLength={100}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No PO / Surat Jalan</label>
                  <input
                    type="text"
                    value={editPoSj}
                    onChange={(e) => setEditPoSj(e.target.value)}
                    maxLength={80}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Transaksi</label>
                  <select
                    value={editJenis}
                    onChange={(e) => setEditJenis(e.target.value as StockJenis)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Bukit">Bukit</option>
                    <option value="Alokasi">Alokasi</option>
                    <option value="Tokoplas">Tokoplas</option>
                  </select>
                </div>
              </div>

              {/* Blok Lot & Lokasi (Mendukung Multi-Lot Campuran) */}
              <MultiLotPlacementSection
                lotMode={editLotMode}
                onChangeLotMode={setEditLotMode}
                lotRows={editLotRows}
                onChangeRows={syncEditLotsAndWeight}
                locations={locations}
                usedCapacityMap={editUsedCapacityMap}
                datalistId="edit-inbound-loc-list"
                locked={editPickedZakTotal > 0}
                lockedMessage={
                  editPickedZakTotal > 0
                    ? `Lot, lokasi, dan jumlah zak dikunci karena ${editPickedZakTotal.toLocaleString('id-ID')} zak dari stok ini sudah keluar di Barang Keluar.`
                    : undefined
                }
                onAddRow={handleAddEditLotRow}
                onSplitTwoLocations={handleEditSplitTwoLocations}
                onAutoSplitByCapacity={handleEditAutoSplitByCapacity}
                onEqualizeLocation={handleEqualizeEditLocation}
                onClearError={() => setEditError('')}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Timbangan Aktual (Kg)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={editTimbangan}
                    onChange={(e) => setEditTimbangan(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Checker</label>
                  <input
                    type="text"
                    value={editChecker}
                    onChange={(e) => setEditChecker(e.target.value)}
                    maxLength={80}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                  <input
                    type="text"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    maxLength={300}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Data Barang Masuk */}
      {deleting && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">Konfirmasi Hapus Barang Masuk</h3>
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="p-1 rounded text-red-100 hover:bg-red-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              {deleteError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700">
                  {deleteError}
                </div>
              )}
              <p>
                Anda yakin ingin menghapus data barang masuk{' '}
                <strong className="text-slate-900">{deleting.namaBarang}</strong> ({deleting.noPoSuratJalan},{' '}
                <strong>{deleting.jumlahZak.toLocaleString('id-ID')} zak</strong>)?
              </p>
              {(() => {
                const { pickedZakTotal } = getLinkedStats(deleting);
                return pickedZakTotal > 0 ? (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[11px] font-medium">
                    Peringatan: {pickedZakTotal.toLocaleString('id-ID')} zak dari stok batch ini sudah pernah keluar di
                    Barang Keluar. Menghapus data ini akan tetap menghapus stok batch dan rincian transaksinya.
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                    Stok FIFO pada batch terkait dan Rincian Transaksi otomatis dihapus. Jika berasal dari Jadwal
                    Bongkar, jadwal dikembalikan ke antrian.
                  </div>
                );
              })()}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleting(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingLoading}
                  onClick={() => void handleConfirmDelete()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-700 hover:bg-red-800 text-white disabled:opacity-60"
                >
                  {deletingLoading ? 'Menghapus...' : 'Ya, Hapus Data'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Input Barang Masuk Langsung (Ringkas: Wajib dulu, Opsional dapat dibuka) */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-2xl max-h-[93vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Input Barang Masuk</h3>
                <p className="text-[11px] text-emerald-200">
                  Isi data pokok barang &amp; lokasi rak; stok FIFO dan transaksi langsung terupdate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateInbound(e)} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {createError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Masuk</label>
                  <input
                    type="date"
                    value={inTanggal}
                    onChange={(e) => setInTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No PO / Surat Jalan</label>
                  <input
                    type="text"
                    value={inPoSj}
                    onChange={(e) => setInPoSj(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: PO-2026-0412"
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
                    Kode SKU (Pilih / Ketik Manual)
                  </label>
                  <input
                    type="text"
                    list="inbound-sku-list"
                    value={selectedSkuCode}
                    onChange={(e) => handleSkuInputChange(e.target.value)}
                    maxLength={60}
                    placeholder="Ketik atau pilih Kode SKU"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                  <datalist id="inbound-sku-list">
                    {skus.map((s) => (
                      <option key={s.id} value={s.kodeSku}>
                        {s.namaBarang} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
                  <input
                    type="text"
                    value={inNamaBarang}
                    onChange={(e) => setInNamaBarang(e.target.value)}
                    maxLength={120}
                    placeholder="Ketik nama barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Checker</label>
                  <input
                    type="text"
                    value={inChecker}
                    onChange={(e) => setInChecker(e.target.value)}
                    maxLength={80}
                    placeholder="Petugas checker"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No Transaksi Sage <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={inSageNo}
                    onChange={(e) => setInSageNo(e.target.value)}
                    maxLength={80}
                    placeholder="Bisa diisi menyusul"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              {/* Blok Lot & Lokasi Rak */}
              <MultiLotPlacementSection
                lotMode={lotMode}
                onChangeLotMode={setLotMode}
                lotRows={lotRows}
                onChangeRows={syncRowsAndWeight}
                locations={locations}
                usedCapacityMap={usedCapacityMap}
                datalistId="inbound-loc-list"
                onAddRow={handleAddLotRow}
                onSplitTwoLocations={handleSplitRowTwoLocations}
                onAutoSplitByCapacity={handleAutoSplitByCapacity}
                onEqualizeLocation={handleEqualizeLocation}
                onClearError={() => setCreateError('')}
              />

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowCreateExtra((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 text-left text-xs font-semibold text-slate-700 flex items-center justify-between"
                >
                  <span>Detail Tambahan (Grade, Pemasok, Timbangan, Jam, Catatan)</span>
                  <span className="text-[11px] font-medium text-emerald-800">
                    {showCreateExtra ? 'Sembunyikan' : 'Ubah Opsional'}
                  </span>
                </button>
                {showCreateExtra && (
                  <div className="p-3.5 space-y-3 border-t border-slate-200">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Grade</label>
                        <input
                          type="text"
                          value={inGrade}
                          onChange={(e) => setInGrade(e.target.value)}
                          maxLength={50}
                          placeholder="Standard"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Asal Pemasok</label>
                        <input
                          type="text"
                          value={inPemasok}
                          onChange={(e) => setInPemasok(e.target.value)}
                          maxLength={100}
                          placeholder="Nama supplier"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Timbangan (Kg)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          value={inTimbangan}
                          onChange={(e) => setInTimbangan(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
                        <input
                          type="time"
                          value={inJamMulai}
                          onChange={(e) => setInJamMulai(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai</label>
                        <input
                          type="time"
                          value={inJamSelesai}
                          onChange={(e) => setInJamSelesai(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Kerani</label>
                        <input
                          type="text"
                          value={inKerani}
                          onChange={(e) => setInKerani(e.target.value)}
                          maxLength={80}
                          placeholder="Kosong = Checker"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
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
                )}
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Barang Masuk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <LabelPrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        labels={printLabels}
        title={printTitle}
      />
    </div>
  );
};
