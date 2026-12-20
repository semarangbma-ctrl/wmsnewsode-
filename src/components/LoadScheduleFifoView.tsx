import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  PackageMinus,
  Plus,
  QrCode,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { FifoRecommendResult } from '../lib/fifoEngine';
import { roundQty } from '../lib/lotUtils';
import {
  createLoadScheduleWithQueue,
  deleteLoadScheduleWithQueue,
  fetchFifoRecommendation,
  processLoadWithFifo,
} from '../services/wmsService';
import {
  KG_PER_ZAK,
  LoadSchedule,
  MasterCustomer,
  MasterSku,
  OutboundLog,
  StockBatch,
  StockJenis,
} from '../types/wms';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { LotBadges } from './LotBadges';

interface LoadScheduleFifoViewProps {
  uid: string;
  schedules: LoadSchedule[];
  skus: MasterSku[];
  batches: StockBatch[];
  customers?: MasterCustomer[];
  outboundLogs?: OutboundLog[];
  onReload: () => Promise<void>;
}

export const LoadScheduleFifoView: React.FC<LoadScheduleFifoViewProps> = ({
  uid,
  schedules,
  skus,
  batches,
  customers = [],
  outboundLogs = [],
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Aktif' | 'Selesai'>('Aktif');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Form Jadwal Muat (Nama Barang & Kode SKU bisa pilih atau ketik manual)
  const todayStr = new Date().toISOString().slice(0, 10);
  const [tanggal, setTanggal] = useState(todayStr);
  const [noDo, setNoDo] = useState('');
  const [kodeSkuInput, setKodeSkuInput] = useState('');
  const [namaBarangInput, setNamaBarangInput] = useState('');
  const [namaCustomer, setNamaCustomer] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [inputUnit, setInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [qtyStr, setQtyStr] = useState<string>('300');
  const [jenis, setJenis] = useState<StockJenis>('Bukit');
  const [transporter, setTransporter] = useState('');
  const [noMobil, setNoMobil] = useState('');
  const [namaSopir, setNamaSopir] = useState('');
  const [catatan, setCatatan] = useState('');

  // State Modal Proses FIFO
  const [processing, setProcessing] = useState<LoadSchedule | null>(null);
  const [fifoMode, setFifoMode] = useState<'fifo' | 'manual'>('fifo');
  const [manualInputUnit, setManualInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [manualDrafts, setManualDrafts] = useState<Record<string, string>>({});
  const [includeRestricted, setIncludeRestricted] = useState(false);
  const [manualOverrides, setManualOverrides] = useState<Record<string, number>>({});
  const [recommendation, setRecommendation] = useState<FifoRecommendResult | null>(null);
  const [loadingFifo, setLoadingFifo] = useState(false);
  const [tanggalKeluar, setTanggalKeluar] = useState(todayStr);
  const [kerani, setKerani] = useState('');
  const [fifoScanOpen, setFifoScanOpen] = useState(false);
  const [fifoScanFeedback, setFifoScanFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setFifoScanFeedback(null);
  }, [processing?.id]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return schedules.filter((s) => {
      if (statusFilter === 'Aktif' && s.status === 'Selesai') return false;
      if (statusFilter === 'Selesai' && s.status !== 'Selesai') return false;
      if (
        q &&
        !s.noDo.toLowerCase().includes(q) &&
        !s.kodeSku.toLowerCase().includes(q) &&
        !s.namaBarang.toLowerCase().includes(q) &&
        !s.namaCustomer.toLowerCase().includes(q) &&
        !s.transporter.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [schedules, statusFilter, search]);

  useEffect(() => {
    if (!processing) return;
    let cancelled = false;
    setLoadingFifo(true);

    void fetchFifoRecommendation({
      batches,
      kodeSku: processing.kodeSku,
      requestedZak: processing.jumlahZak,
      mode: fifoMode,
      preferJenis: 'Semua',
      includeRestrictedAreas: includeRestricted,
      manualOverrides,
    }).then((res) => {
      if (!cancelled) {
        setRecommendation(res);
        setLoadingFifo(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [processing, batches, fifoMode, includeRestricted, manualOverrides]);

  const barangOptions = useMemo(() => {
    const list: Array<{ kodeSku: string; namaBarang: string; grade: string }> = [];
    const seen = new Set<string>();
    for (const s of skus) {
      const key = `${s.kodeSku.toLowerCase()}|${s.namaBarang.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ kodeSku: s.kodeSku, namaBarang: s.namaBarang, grade: s.grade });
      }
    }
    for (const b of batches) {
      const key = `${b.kodeSku.toLowerCase()}|${b.namaBarang.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ kodeSku: b.kodeSku, namaBarang: b.namaBarang, grade: b.grade || 'Standard' });
      }
    }
    return list;
  }, [skus, batches]);

  const customerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      const clean = (c.namaCustomer || '').trim();
      if (clean && clean !== '-' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    for (const o of outboundLogs) {
      const clean = (o.namaCustomer || '').trim();
      if (clean && clean !== '-' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    for (const s of schedules) {
      const clean = (s.namaCustomer || '').trim();
      if (clean && clean !== '-' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [customers, outboundLogs, schedules]);

  const filteredCustomerOptions = useMemo(() => {
    const q = namaCustomer.trim().toLowerCase();
    if (!q) return customerOptions;
    return customerOptions.filter((name) => name.toLowerCase().includes(q));
  }, [customerOptions, namaCustomer]);

  const openCreateModal = () => {
    setTanggal(todayStr);
    setNoDo('');
    setKodeSkuInput('');
    setNamaBarangInput('');
    setNamaCustomer('');
    setCustomerDropdownOpen(false);
    setInputUnit('ZAK');
    setQtyStr('300');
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
    }
  };

  const handleCreateNamaChange = (value: string) => {
    setNamaBarangInput(value);
    const matched = barangOptions.find((s) => s.namaBarang.toLowerCase() === value.trim().toLowerCase());
    if (matched && !kodeSkuInput.trim()) {
      setKodeSkuInput(matched.kodeSku);
    }
  };

  const openFifoProcessModal = (item: LoadSchedule) => {
    setProcessing(item);
    setFifoMode('fifo');
    setManualInputUnit('ZAK');
    setManualDrafts({});
    setIncludeRestricted(false);
    setManualOverrides({});
    setTanggalKeluar(todayStr);
    setKerani('');
    setErrorMsg('');
  };

  const switchToManualWithCurrent = () => {
    if (recommendation) {
      const next: Record<string, number> = {};
      for (const a of recommendation.allocations) {
        if (a.ambilZak > 0) next[a.batchId] = a.ambilZak;
      }
      setManualOverrides(next);
    }
    setManualDrafts({});
    setFifoMode('manual');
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

  const handleManualOverrideChange = (batchId: string, maxSisaZak: number, rawText: string) => {
    setManualDrafts((prev) => ({ ...prev, [batchId]: rawText }));
    const parsed = Number(rawText.replace(',', '.'));
    if (!Number.isNaN(parsed) && parsed >= 0) {
      const zakVal = manualInputUnit === 'KG' ? roundQty(parsed / KG_PER_ZAK) : roundQty(parsed);
      const clamped = Math.max(0, Math.min(maxSisaZak, zakVal));
      setManualOverrides((prev) => ({ ...prev, [batchId]: clamped }));
    } else if (rawText.trim() === '') {
      setManualOverrides((prev) => ({ ...prev, [batchId]: 0 }));
    }
  };

  const getManualDisplay = (batchId: string) => {
    if (Object.prototype.hasOwnProperty.call(manualDrafts, batchId)) {
      return manualDrafts[batchId];
    }
    const baseZak = Number(manualOverrides[batchId] ?? 0);
    return String(manualInputUnit === 'KG' ? roundQty(baseZak * KG_PER_ZAK) : roundQty(baseZak));
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNama = namaBarangInput.trim();
    if (!cleanNama) {
      setErrorMsg('Nama Barang wajib diisi (pilih dari daftar atau ketik manual).');
      return;
    }
    if (!noDo.trim() || !namaCustomer.trim() || !transporter.trim() || computedCreateZak <= 0) {
      setErrorMsg('No DO, Nama Customer, Transporter, dan Jumlah (> 0) wajib diisi.');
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
      await createLoadScheduleWithQueue(uid, {
        tanggal,
        noDo: noDo.trim(),
        kodeSku: finalKodeSku,
        namaBarang: cleanNama,
        namaCustomer: namaCustomer.trim(),
        jumlahZak: computedCreateZak,
        jumlahKg: computedCreateKg,
        jenis,
        transporter: transporter.trim(),
        noMobil: noMobil.trim(),
        namaSopir: namaSopir.trim(),
        catatan: catatan.trim(),
      });
      await onReload();
      setCreateOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat jadwal muat.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmFifoOutbound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!processing || !recommendation) return;
    if (recommendation.totalAllocatedZak <= 0) {
      setErrorMsg('Total pengambilan harus lebih dari 0 zak.');
      return;
    }
    if (recommendation.totalAllocatedZak > processing.jumlahZak) {
      setErrorMsg(
        `Total alokasi (${recommendation.totalAllocatedZak} zak) melebihi permintaan DO (${processing.jumlahZak} zak).`,
      );
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      await processLoadWithFifo(uid, processing, recommendation.allocations, {
        tanggalKeluar,
        metodePengambilan: fifoMode === 'fifo' ? 'FIFO Otomatis' : 'Request Lokasi',
        kerani: kerani.trim(),
      });
      await onReload();
      setProcessing(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses barang keluar FIFO.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: LoadSchedule) => {
    setSaving(true);
    try {
      await deleteLoadScheduleWithQueue(item);
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  const activePickSummary = useMemo(
    () => (recommendation ? recommendation.allocations.filter((a) => a.ambilZak > 0) : []),
    [recommendation],
  );

  return (
    <div className="space-y-4">
      <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950">
        <strong>Alur Jadwal Muat:</strong> Jadwal Muat otomatis masuk ke <strong>Antrian Bongkar Muat</strong>.
        Klik tombol <strong>Proses FIFO</strong> pada DO untuk melihat rekomendasi pemecahan lokasi berdasarkan
        tanggal masuk tertua (atau mode Request Lokasi), lalu konfirmasi ke <strong>Barang Keluar</strong>.
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No DO, customer, barang, transporter..."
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
          Buat Jadwal Muat
        </button>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            Tidak ada jadwal muat pada filter ini.
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-slate-500">{formatDateShort(item.tanggal)}</div>
                  <div className="font-mono font-bold text-sm text-slate-900 truncate">{item.noDo}</div>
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
                <div className="font-medium text-slate-900">{item.namaBarang}</div>
                <div className="text-slate-700">Customer: {item.namaCustomer}</div>
                <div className="text-[11px] text-slate-500">
                  {item.transporter} · {item.noMobil || 'Mobil blm diisi'} · {item.namaSopir || 'Sopir blm diisi'}
                </div>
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
                    onClick={() => openFifoProcessModal(item)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-[#0F3D24]"
                  >
                    <PackageMinus className="w-4 h-4" />
                    Proses FIFO
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    disabled={saving}
                    className="p-2.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    title="Hapus Jadwal Muat"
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
                <th className="py-3 px-4 font-semibold">No DO</th>
                <th className="py-3 px-4 font-semibold">Kode SKU &amp; Barang</th>
                <th className="py-3 px-4 font-semibold">Customer</th>
                <th className="py-3 px-4 font-semibold text-right">Permintaan</th>
                <th className="py-3 px-4 font-semibold">Jenis</th>
                <th className="py-3 px-4 font-semibold">Transporter / Mobil / Sopir</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Tidak ada jadwal muat pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{formatDateShort(item.tanggal)}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900">{item.noDo}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold text-emerald-900">{item.kodeSku}</div>
                      <div className="text-slate-800">{item.namaBarang}</div>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800">{item.namaCustomer}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div className="font-bold text-slate-900">{item.jumlahZak.toLocaleString('id-ID')} zak</div>
                      <div className="text-[11px] text-slate-500">{item.jumlahKg.toLocaleString('id-ID')} kg</div>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800">{item.jenis}</td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-800">{item.transporter}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {item.noMobil || 'Mobil blm diketahui'} · {item.namaSopir || 'Sopir blm diketahui'}
                      </div>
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
                            onClick={() => openFifoProcessModal(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] whitespace-nowrap transition-colors"
                          >
                            <PackageMinus className="w-3.5 h-3.5" />
                            Proses FIFO
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            disabled={saving}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                            title="Hapus Jadwal Muat"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Sudah Keluar</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Buat Jadwal Muat */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl max-h-[92vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Buat Jadwal Muat (DO Keluar)</h3>
                <p className="text-[11px] text-emerald-200">
                  No Mobil &amp; Sopir dapat dikosongkan dan diisi nanti di Antrian Bongkar Muat.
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
            <form onSubmit={(e) => void handleCreateSchedule(e)} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor DO</label>
                  <input
                    type="text"
                    value={noDo}
                    onChange={(e) => setNoDo(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: DO-2026-0915"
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
                    list="load-create-nama-list"
                    value={namaBarangInput}
                    onChange={(e) => handleCreateNamaChange(e.target.value)}
                    maxLength={120}
                    placeholder="Ketik manual atau pilih nama barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                  <datalist id="load-create-nama-list">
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
                    list="load-create-sku-list"
                    value={kodeSkuInput}
                    onChange={(e) => handleCreateSkuChange(e.target.value)}
                    maxLength={60}
                    placeholder="Opsional / ketik atau pilih Kode SKU"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                  <datalist id="load-create-sku-list">
                    {barangOptions.map((s) => (
                      <option key={`${s.kodeSku}-load-sku`} value={s.kodeSku}>
                        {s.namaBarang} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Customer (Pilih / Ketik Manual)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={namaCustomer}
                      onFocus={() => setCustomerDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setCustomerDropdownOpen(false), 120)}
                      onChange={(e) => {
                        setNamaCustomer(e.target.value);
                        setCustomerDropdownOpen(true);
                      }}
                      maxLength={120}
                      placeholder={
                        customerOptions.length > 0
                          ? 'Pilih dari Master Customer atau ketik baru...'
                          : 'Contoh: PT Maju Sentosa'
                      }
                      className="w-full pl-3 pr-8 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                      required
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setCustomerDropdownOpen((prev) => !prev)}
                      aria-label="Tampilkan daftar customer"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                  {customerDropdownOpen && (
                    <div className="absolute left-0 right-0 mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-lg max-h-48 overflow-y-auto divide-y divide-slate-100">
                      {filteredCustomerOptions.length > 0 ? (
                        filteredCustomerOptions.map((custName) => (
                          <button
                            key={custName}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setNamaCustomer(custName);
                              setCustomerDropdownOpen(false);
                            }}
                            className={`w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 flex items-center justify-between gap-2 ${
                              namaCustomer.trim().toLowerCase() === custName.toLowerCase()
                                ? 'bg-emerald-50 font-semibold text-emerald-900'
                                : 'text-slate-800'
                            }`}
                          >
                            <span className="truncate">{custName}</span>
                          </button>
                        ))
                      ) : (
                        <div className="px-3 py-2 text-[11px] text-slate-500">
                          {namaCustomer.trim()
                            ? `Customer "${namaCustomer.trim()}" belum ada. Saat disimpan akan otomatis masuk ke Master Customer.`
                            : 'Belum ada data Master Customer.'}
                        </div>
                      )}
                      {namaCustomer.trim() &&
                        !customerOptions.some(
                          (c) => c.toLowerCase() === namaCustomer.trim().toLowerCase(),
                        ) &&
                        filteredCustomerOptions.length > 0 && (
                          <div className="px-3 py-1.5 text-[11px] text-emerald-800 bg-emerald-50/70">
                            Simpan jadwal akan menambahkan "{namaCustomer.trim()}" ke Master Customer.
                          </div>
                        )}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Transporter</label>
                  <input
                    type="text"
                    value={transporter}
                    onChange={(e) => setTransporter(e.target.value)}
                    maxLength={100}
                    placeholder="Contoh: PT Samudera Logistik"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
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
                    {inputUnit === 'KG' ? 'Konversi Otomatis (Zak)' : `Berat (${KG_PER_ZAK} kg/zak)`}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      inputUnit === 'KG'
                        ? `${computedCreateZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak`
                        : `${computedCreateKg.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg`
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 font-mono"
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No Mobil (Opsional)
                  </label>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Sopir (Opsional)
                  </label>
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
                  {saving ? 'Menyimpan...' : 'Simpan Jadwal Muat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cerdas Rekomendasi Pengambilan FIFO */}
      {processing && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl overflow-hidden shadow-2xl max-h-[93vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm sm:text-base font-bold truncate">
                  Rekomendasi FIFO · {processing.noDo}
                </h3>
                <p className="text-[11px] sm:text-xs text-emerald-200 mt-0.5">
                  {processing.kodeSku} — {processing.namaBarang} · Target:{' '}
                  <span className="font-mono font-bold text-amber-300">
                    {processing.jumlahZak.toLocaleString('id-ID')} zak ({processing.jumlahKg.toLocaleString('id-ID')} kg)
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProcessing(null)}
                className="p-1.5 rounded-lg text-emerald-200 hover:bg-emerald-800 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleConfirmFifoOutbound(e)} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {errorMsg}
                </div>
              )}

              {fifoScanFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start justify-between gap-2 ${
                    fifoScanFeedback.ok
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {fifoScanFeedback.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    )}
                    <span className="font-medium">{fifoScanFeedback.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFifoScanFeedback(null)}
                    className="p-0.5 opacity-70 hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Mode Switcher & Filter */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
                  <button
                    type="button"
                    onClick={() => setFifoMode('fifo')}
                    className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      fifoMode === 'fifo'
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    FIFO Otomatis
                  </button>
                  <button
                    type="button"
                    onClick={switchToManualWithCurrent}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      fifoMode === 'manual'
                        ? 'bg-amber-400 text-[#0F3D24] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Request Lokasi
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  {fifoMode === 'manual' && (
                    <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setManualDrafts({});
                          setManualInputUnit('ZAK');
                        }}
                        className={`px-2 py-1 rounded font-semibold ${
                          manualInputUnit === 'ZAK' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                        }`}
                      >
                        Input Zak
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManualDrafts({});
                          setManualInputUnit('KG');
                        }}
                        className={`px-2 py-1 rounded font-semibold ${
                          manualInputUnit === 'KG' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                        }`}
                      >
                        Input Kg
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setFifoScanOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0F3D24] text-amber-300 hover:bg-emerald-900 whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Scan Verifikasi FIFO</span>
                  </button>

                  <span className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                    Jenis: <strong>{processing.jenis}</strong>
                  </span>

                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeRestricted}
                      onChange={(e) => setIncludeRestricted(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    Tampilkan Perbaikan/Karantina
                  </label>
                </div>
              </div>

              {/* Status Audit FIFO & Ringkasan Pemecahan Lokasi */}
              {recommendation && (
                <div
                  className={`p-3.5 rounded-xl border text-xs ${
                    !recommendation.isFifoCompliant || !recommendation.isFulfilled
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {!recommendation.isFifoCompliant || !recommendation.isFulfilled ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1">
                      <div className="font-semibold">{recommendation.fifoAuditMessage}</div>
                      {activePickSummary.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-700">Rincian Lokasi Pengambilan:</span>
                          {activePickSummary.map((item, idx) => (
                            <span
                              key={item.batchId}
                              className="inline-flex items-center gap-1 font-mono bg-white border border-emerald-300 px-2 py-0.5 rounded text-[11px] font-semibold text-emerald-950"
                            >
                              {item.lokasiKode}: {item.ambilZak} zak
                              {idx < activePickSummary.length - 1 && (
                                <ArrowRight className="w-3 h-3 text-slate-400 ml-0.5" />
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Mobile Picker Cards (HP) */}
              <div className="md:hidden space-y-2.5">
                {loadingFifo && !recommendation ? (
                  <div className="p-4 text-center text-xs text-slate-500 border border-slate-200 rounded-xl">
                    Menghitung rekomendasi lokasi FIFO...
                  </div>
                ) : !recommendation || recommendation.allocations.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500 border border-slate-200 rounded-xl">
                    Tidak ada stok tersedia untuk SKU {processing.kodeSku}.
                  </div>
                ) : (
                  recommendation.allocations.map((row) => {
                    const isPicked = row.ambilZak > 0;
                    return (
                      <div
                        key={row.batchId}
                        className={`p-3 rounded-xl border text-xs space-y-2 ${
                          isPicked ? 'border-emerald-400 bg-emerald-50/40' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-amber-700">#{row.urutanFifo}</span>
                            <span className="font-mono text-slate-600">{formatDateShort(row.tanggalMasuk)}</span>
                          </div>
                          <span className="font-mono font-bold text-emerald-900">
                            {row.lokasiKode} · {row.lokasiArea}
                          </span>
                        </div>

                        <LotBadges lot={row.lot} lotDetails={row.lotDetails} compact />

                        <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                          <span className="text-slate-600 font-mono">
                            Stok: <strong>{row.sisaTersediaZak} zak</strong>
                          </span>
                          {fifoMode === 'fifo' ? (
                            <span className={`font-mono font-bold ${isPicked ? 'text-emerald-800' : 'text-slate-400'}`}>
                              Ambil: {row.ambilZak} zak ({row.ambilKg.toLocaleString('id-ID')} kg)
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                max={manualInputUnit === 'KG' ? roundQty(row.sisaTersediaZak * KG_PER_ZAK) : row.sisaTersediaZak}
                                value={getManualDisplay(row.batchId)}
                                onChange={(e) => handleManualOverrideChange(row.batchId, row.sisaTersediaZak, e.target.value)}
                                className="w-20 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const currentOther = Object.entries(manualOverrides).reduce(
                                    (sum, [k, v]) => (k === row.batchId ? sum : roundQty(sum + (Number(v) || 0))),
                                    0,
                                  );
                                  const needed = Math.max(0, roundQty(processing.jumlahZak - currentOther));
                                  const fill = roundQty(Math.min(row.sisaTersediaZak, needed));
                                  setManualDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[row.batchId];
                                    return next;
                                  });
                                  setManualOverrides((prev) => ({
                                    ...prev,
                                    [row.batchId]: fill,
                                  }));
                                }}
                                className="px-2 py-1 text-[11px] font-medium bg-emerald-100 text-emerald-900 rounded"
                              >
                                Maks
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table (PC) */}
              <div className="hidden md:block border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Urutan FIFO</th>
                        <th className="py-2.5 px-3 font-semibold">Tgl Masuk</th>
                        <th className="py-2.5 px-3 font-semibold">Lokasi</th>
                        <th className="py-2.5 px-3 font-semibold">Lot (Multi Gabungan)</th>
                        <th className="py-2.5 px-3 font-semibold">Jenis</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Stok Tersedia</th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Ambil ({fifoMode === 'manual' && manualInputUnit === 'KG' ? 'Kg' : 'Zak'})
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right">Berat (Kg)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Sisa Setelah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {loadingFifo && !recommendation ? (
                        <tr>
                          <td colSpan={9} className="py-6 text-center text-slate-500">
                            Menghitung rekomendasi lokasi FIFO...
                          </td>
                        </tr>
                      ) : !recommendation || recommendation.allocations.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-500">
                            Tidak ada stok tersedia untuk SKU {processing.kodeSku}.
                          </td>
                        </tr>
                      ) : (
                        recommendation.allocations.map((row) => {
                          const isPicked = row.ambilZak > 0;
                          return (
                            <tr
                              key={row.batchId}
                              className={isPicked ? 'bg-emerald-50/50 align-top' : 'hover:bg-slate-50 align-top'}
                            >
                              <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-amber-700">
                                #{row.urutanFifo}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                {formatDateShort(row.tanggalMasuk)}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="font-mono font-bold text-emerald-900">{row.lokasiKode}</span>
                                <span className="text-slate-500"> · {row.lokasiArea}</span>
                              </td>
                              <td className="py-2.5 px-3 min-w-[170px]">
                                <LotBadges lot={row.lot} lotDetails={row.lotDetails} compact />
                              </td>
                              <td className="py-2.5 px-3 text-slate-700">{row.jenis}</td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800">
                                {row.sisaTersediaZak.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {fifoMode === 'fifo' ? (
                                  <span
                                    className={`font-mono tabular-nums font-bold ${
                                      isPicked ? 'text-emerald-800' : 'text-slate-400'
                                    }`}
                                  >
                                    {row.ambilZak.toLocaleString('id-ID')}
                                  </span>
                                ) : (
                                  <div className="inline-flex items-center gap-1 justify-end">
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      max={manualInputUnit === 'KG' ? roundQty(row.sisaTersediaZak * KG_PER_ZAK) : row.sisaTersediaZak}
                                      value={getManualDisplay(row.batchId)}
                                      onChange={(e) => handleManualOverrideChange(row.batchId, row.sisaTersediaZak, e.target.value)}
                                      className="w-20 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded focus:outline-none focus:border-emerald-600"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const currentOther = Object.entries(manualOverrides).reduce(
                                          (sum, [k, v]) => (k === row.batchId ? sum : roundQty(sum + (Number(v) || 0))),
                                          0,
                                        );
                                        const needed = Math.max(0, roundQty(processing.jumlahZak - currentOther));
                                        const fill = roundQty(Math.min(row.sisaTersediaZak, needed));
                                        setManualDrafts((prev) => {
                                          const next = { ...prev };
                                          delete next[row.batchId];
                                          return next;
                                        });
                                        setManualOverrides((prev) => ({
                                          ...prev,
                                          [row.batchId]: fill,
                                        }));
                                      }}
                                      className="px-1.5 py-1 text-[10px] font-medium bg-emerald-100 text-emerald-900 rounded hover:bg-emerald-200"
                                    >
                                      Maks
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                                {row.ambilKg.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                                {row.sisaSetelahAmbilZak.toLocaleString('id-ID')}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Detail Eksekusi Barang Keluar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 sm:p-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Keluar</label>
                  <input
                    type="date"
                    value={tanggalKeluar}
                    onChange={(e) => setTanggalKeluar(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kerani (Opsional - Rincian Transaksi)
                  </label>
                  <input
                    type="text"
                    value={kerani}
                    onChange={(e) => setKerani(e.target.value)}
                    maxLength={80}
                    placeholder="Nama kerani (opsional)"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <div className="space-y-0.5">
                    <span className="text-xs text-slate-600 block">Total Dipilih vs Permintaan DO:</span>
                    <span className="text-[11px] text-slate-500 block">
                      Jam mulai &amp; jam selesai muat diisi di menu Barang Keluar setelah proses.
                    </span>
                  </div>
                  <span className="text-sm font-mono tabular-nums font-bold text-emerald-900">
                    {recommendation?.totalAllocatedZak.toLocaleString('id-ID') ?? 0} /{' '}
                    {processing.jumlahZak.toLocaleString('id-ID')} zak (
                    {recommendation?.totalAllocatedKg.toLocaleString('id-ID') ?? 0} kg)
                  </span>
                </div>
              </div>

              <div className="pt-1 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProcessing(null)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || !recommendation || recommendation.totalAllocatedZak <= 0}
                  className="w-full sm:w-auto px-5 py-2.5 sm:py-2 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Proses & Catat ke Barang Keluar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={fifoScanOpen}
        onClose={() => setFifoScanOpen(false)}
        dataset={{
          locations: [],
          stockBatches: batches,
          skus,
          inspectionAssets: [],
        }}
        mode="pick"
        title="Scan Verifikasi Pengambilan FIFO"
        hint="Pindai label batch atau lokasi rak sebelum barang dimuat."
        onDetected={(raw, res) => {
          if (!processing) return;
          const allocIds = new Set(
            (recommendation?.allocations ?? []).map((a) => a.batchId),
          );
          const allocLocs = new Set(
            (recommendation?.allocations ?? []).map((a) => a.lokasiKode.toUpperCase()),
          );

          if (res.kind === 'batch') {
            if (res.batch.kodeSku.toLowerCase() !== processing.kodeSku.toLowerCase()) {
              setFifoScanFeedback({
                ok: false,
                message: `SKU tidak sesuai! Dipindai ${res.batch.kodeSku}, sedangkan DO meminta ${processing.kodeSku}.`,
              });
            } else if (allocIds.has(res.batch.id)) {
              setFifoScanFeedback({
                ok: true,
                message: `Sesuai rekomendasi FIFO: Batch ${res.batch.kodeSku} · Lot ${res.batch.lot || '-'} di ${res.batch.lokasiKode} siap diambil.`,
              });
            } else if (res.fifo.isOldest) {
              setFifoScanFeedback({
                ok: true,
                message: `Batch tertua terdeteksi: ${res.batch.kodeSku} · Lot ${res.batch.lot || '-'} di ${res.batch.lokasiKode}.`,
              });
            } else {
              setFifoScanFeedback({
                ok: false,
                message: `Peringatan FIFO! Batch ${res.batch.lot || '-'} (${res.batch.lokasiKode}) bukan urutan tertua (#${res.fifo.rank}). Disarankan ambil ${res.fifo.oldestBatch?.lot || '-'} di ${res.fifo.oldestBatch?.lokasiKode || '-'}.`,
              });
            }
          } else if (res.kind === 'location') {
            const locCode = res.location.kodeArea.toUpperCase();
            if (allocLocs.has(locCode)) {
              setFifoScanFeedback({
                ok: true,
                message: `Lokasi ${locCode} sesuai rekomendasi pengambilan FIFO untuk DO ${processing.noDo}.`,
              });
            } else {
              setFifoScanFeedback({
                ok: false,
                message: `Lokasi ${locCode} tidak termasuk dalam daftar rekomendasi FIFO (${Array.from(allocLocs).join(', ') || 'belum ada'}).`,
              });
            }
          } else if (allocLocs.has(raw.trim().toUpperCase())) {
            setFifoScanFeedback({
              ok: true,
              message: `Lokasi ${raw.trim().toUpperCase()} sesuai rekomendasi pengambilan FIFO.`,
            });
          } else {
            setFifoScanFeedback({
              ok: false,
              message: `Kode "${raw}" tidak cocok dengan rekomendasi FIFO DO ${processing.noDo}.`,
            });
          }
        }}
      />
    </div>
  );
};
