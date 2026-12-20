import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileSpreadsheet,
  PackageCheck,
  QrCode,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { matchesLotSearch } from '../lib/lotUtils';
import { removeStockOpnameLog, saveStockOpnameBatch } from '../services/wmsService';
import {
  KG_PER_ZAK,
  MasterLocation,
  MasterSku,
  StockBatch,
  StockJenis,
  StockOpnameLog,
  StockOpnameStatus,
} from '../types/wms';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ExcelStockCompareView } from './ExcelStockCompareView';
import { LotBadges } from './LotBadges';

interface StockOpnameViewProps {
  batches: StockBatch[];
  opnameLogs: StockOpnameLog[];
  locations: MasterLocation[];
  skus?: MasterSku[];
  initialSearch?: string;
  initialTab?: 'input' | 'riwayat' | 'excel';
  canManage?: boolean;
  canDelete?: boolean;
  onReload: () => Promise<void>;
}

interface DraftCount {
  selected: boolean;
  fisikStr: string;
  catatan: string;
}

export const StockOpnameView: React.FC<StockOpnameViewProps> = ({
  batches,
  opnameLogs,
  locations,
  skus = [],
  initialSearch = '',
  initialTab = 'input',
  canManage = true,
  canDelete,
  onReload,
}) => {
  const allowDelete = canDelete ?? canManage;
  const [activeTab, setActiveTab] = useState<'input' | 'riwayat' | 'excel'>(initialTab);

  // Header form input opname
  const [tanggalOpname, setTanggalOpname] = useState(() => new Date().toISOString().slice(0, 10));
  const [petugas, setPetugas] = useState('');
  const [sesuaikanStok, setSesuaikanStok] = useState(true);
  const [headerCatatan, setHeaderCatatan] = useState('');

  // Filter input opname
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [areaFilter, setAreaFilter] = useState('Semua');
  const [jenisFilter, setJenisFilter] = useState<'Semua' | StockJenis>('Semua');
  const [showZeroBatches, setShowZeroBatches] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialSearch) {
      setActiveTab('input');
      setSearchInput(initialSearch);
    }
  }, [initialSearch]);

  // Draft input per batchId
  const [drafts, setDrafts] = useState<Record<string, DraftCount>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  // Filter riwayat opname
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<'Semua' | StockOpnameStatus>('Semua');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Delete confirmation modal
  const [deleting, setDeleting] = useState<StockOpnameLog | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const l of locations) {
      if (l.area) set.add(l.area);
    }
    for (const b of batches) {
      if (b.lokasiArea) set.add(b.lokasiArea);
    }
    return ['Semua', ...Array.from(set).sort()];
  }, [locations, batches]);

  const filteredBatches = useMemo(() => {
    const q = searchInput.toLowerCase().trim();
    return [...batches]
      .filter((b) => {
        if (!showZeroBatches && b.sisaZak <= 0) return false;
        if (areaFilter !== 'Semua' && b.lokasiArea !== areaFilter) return false;
        if (jenisFilter !== 'Semua' && b.jenis !== jenisFilter) return false;
        if (
          q &&
          !b.kodeSku.toLowerCase().includes(q) &&
          !b.namaBarang.toLowerCase().includes(q) &&
          !b.lokasiKode.toLowerCase().includes(q) &&
          !matchesLotSearch(q, b.lot, b.lotDetails)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.lokasiKode.localeCompare(b.lokasiKode, undefined, { numeric: true }));
  }, [batches, showZeroBatches, areaFilter, jenisFilter, searchInput]);

  const selectedEntries = useMemo(() => {
    const list: Array<{
      batch: StockBatch;
      stokFisikZak: number;
      selisihZak: number;
      status: StockOpnameStatus;
      catatan: string;
    }> = [];
    for (const b of batches) {
      const d = drafts[b.id];
      if (!d || !d.selected) continue;
      const trimmed = d.fisikStr.trim();
      if (trimmed === '') continue;
      const parsed = Math.max(0, Math.round((Number(trimmed) || 0) * 100) / 100);
      if (Number.isNaN(parsed)) continue;
      const selisihZak = parsed - b.sisaZak;
      const status: StockOpnameStatus =
        selisihZak === 0 ? 'Sesuai' : selisihZak < 0 ? 'Kurang' : 'Lebih';
      list.push({
        batch: b,
        stokFisikZak: parsed,
        selisihZak,
        status,
        catatan: d.catatan.trim(),
      });
    }
    return list;
  }, [batches, drafts]);

  const draftSummary = useMemo(() => {
    const totalSistem = selectedEntries.reduce((s, e) => s + e.batch.sisaZak, 0);
    const totalFisik = selectedEntries.reduce((s, e) => s + e.stokFisikZak, 0);
    const netSelisih = totalFisik - totalSistem;
    const mismatchCount = selectedEntries.filter((e) => e.selisihZak !== 0).length;
    return {
      count: selectedEntries.length,
      totalSistem,
      totalFisik,
      netSelisih,
      mismatchCount,
    };
  }, [selectedEntries]);

  const kpiStats = useMemo(() => {
    const activeBatches = batches.filter((b) => b.sisaZak > 0);
    const totalSystemZak = activeBatches.reduce((s, b) => s + b.sisaZak, 0);
    const totalLogs = opnameLogs.length;
    const mismatchLogs = opnameLogs.filter((l) => l.status !== 'Sesuai').length;
    const adjustedLogs = opnameLogs.filter((l) => l.sesuaikanStok && l.selisihZak !== 0).length;
    return {
      activeBatchCount: activeBatches.length,
      totalSystemZak,
      totalLogs,
      mismatchLogs,
      adjustedLogs,
    };
  }, [batches, opnameLogs]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.toLowerCase().trim();
    return opnameLogs.filter((l) => {
      if (startDate && l.tanggalOpname < startDate) return false;
      if (endDate && l.tanggalOpname > endDate) return false;
      if (historyStatus !== 'Semua' && l.status !== historyStatus) return false;
      if (
        q &&
        !l.kodeSku.toLowerCase().includes(q) &&
        !l.namaBarang.toLowerCase().includes(q) &&
        !l.lokasiKode.toLowerCase().includes(q) &&
        !l.lot.toLowerCase().includes(q) &&
        !l.petugas.toLowerCase().includes(q) &&
        !(l.catatan || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [opnameLogs, startDate, endDate, historyStatus, historySearch]);

  const historyTotals = useMemo(
    () => ({
      sistemZak: filteredHistory.reduce((s, l) => s + l.stokSistemZak, 0),
      fisikZak: filteredHistory.reduce((s, l) => s + l.stokFisikZak, 0),
      selisihZak: filteredHistory.reduce((s, l) => s + l.selisihZak, 0),
    }),
    [filteredHistory],
  );

  const toggleSelectBatch = (batch: StockBatch) => {
    setDrafts((prev) => {
      const cur = prev[batch.id];
      const nextSelected = !(cur?.selected ?? false);
      return {
        ...prev,
        [batch.id]: {
          selected: nextSelected,
          fisikStr:
            nextSelected && (!cur || cur.fisikStr.trim() === '')
              ? String(batch.sisaZak)
              : (cur?.fisikStr ?? ''),
          catatan: cur?.catatan ?? '',
        },
      };
    });
  };

  const updateFisikInput = (batch: StockBatch, value: string) => {
    setSaveError('');
    setSaveSuccess('');
    setDrafts((prev) => {
      const cur = prev[batch.id];
      return {
        ...prev,
        [batch.id]: {
          selected: value.trim() !== '',
          fisikStr: value,
          catatan: cur?.catatan ?? '',
        },
      };
    });
  };

  const updateItemCatatan = (batch: StockBatch, catatan: string) => {
    setDrafts((prev) => {
      const cur = prev[batch.id];
      return {
        ...prev,
        [batch.id]: {
          selected: cur?.selected ?? false,
          fisikStr: cur?.fisikStr ?? '',
          catatan,
        },
      };
    });
  };

  const fillAllVisibleAsSystem = () => {
    setSaveError('');
    setSaveSuccess('');
    setDrafts((prev) => {
      const next = { ...prev };
      for (const b of filteredBatches) {
        const cur = next[b.id];
        next[b.id] = {
          selected: true,
          fisikStr: cur && cur.fisikStr.trim() !== '' ? cur.fisikStr : String(b.sisaZak),
          catatan: cur?.catatan ?? '',
        };
      }
      return next;
    });
  };

  const resetDrafts = () => {
    setDrafts({});
    setSaveError('');
    setSaveSuccess('');
  };

  const handleSaveOpname = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    setSaveSuccess('');

    if (!tanggalOpname.trim() || !petugas.trim()) {
      setSaveError('Tanggal opname dan nama petugas wajib diisi.');
      return;
    }
    if (selectedEntries.length === 0) {
      setSaveError('Isi atau centang minimal 1 batch barang untuk disimpan hasil opnamenya.');
      return;
    }

    setSaving(true);
    try {
      await saveStockOpnameBatch({
        tanggalOpname: tanggalOpname.trim(),
        petugas: petugas.trim(),
        sesuaikanStok,
        catatan: headerCatatan.trim(),
        items: selectedEntries.map((entry) => ({
          batchId: entry.batch.id,
          stokFisikZak: entry.stokFisikZak,
          catatan: entry.catatan,
        })),
      });
      await onReload();
      setDrafts({});
      setHeaderCatatan('');
      setSaveSuccess(
        `Berhasil menyimpan ${selectedEntries.length} catatan stok opname${
          sesuaikanStok ? ' dan memperbarui stok sistem.' : '.'
        }`,
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan hasil stok opname.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeletingLoading(true);
    setDeleteError('');
    try {
      await removeStockOpnameLog(deleting.id);
      await onReload();
      setDeleting(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus riwayat opname.');
    } finally {
      setDeletingLoading(false);
    }
  };

  const exportHistoryExcel = async () => {
    const today = new Date().toISOString().slice(0, 10);
    await exportExcelWorkbook(`stok-opname-${today}.xlsx`, [
      {
        sheetName: 'Riwayat Stok Opname',
        title: 'LAPORAN HASIL STOK OPNAME BARANG GUDANG',
        subtitle: `Filter Status: ${historyStatus} | Jumlah Data: ${filteredHistory.length} | Tanggal Cetak: ${formatDateShort(today)}`,
        tableName: 'TblStokOpname',
        columns: [
          { header: 'Tanggal', align: 'center', width: 14 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Lokasi', align: 'center', width: 12 },
          { header: 'Lot', width: 24 },
          { header: 'Jenis', align: 'center', width: 12 },
          { header: 'Stok Sistem (Zak)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Stok Fisik (Zak)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Selisih (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Selisih (Kg)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Status', align: 'center', width: 12 },
          { header: 'Penyesuaian Stok', align: 'center', width: 18 },
          { header: 'Petugas', width: 18 },
          { header: 'Catatan', width: 28 },
        ],
        rows: filteredHistory.map((l) => [
          formatDateShort(l.tanggalOpname),
          l.kodeSku,
          l.namaBarang,
          l.lokasiKode,
          l.lot,
          l.jenis,
          l.stokSistemZak,
          l.stokFisikZak,
          l.selisihZak,
          l.selisihKg,
          l.status,
          l.sesuaikanStok ? 'Disesuaikan' : 'Audit Saja',
          l.petugas,
          l.catatan || '-',
        ]),
        totalsRow: [
          'TOTAL',
          '',
          `${filteredHistory.length} Catatan`,
          '',
          '',
          '',
          historyTotals.sistemZak,
          historyTotals.fisikZak,
          historyTotals.selisihZak,
          historyTotals.selisihZak * KG_PER_ZAK,
          '',
          '',
          '',
          '',
        ],
      },
    ]);
  };

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Batch Stok Aktif</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {kpiStats.activeBatchCount} batch
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            Total {kpiStats.totalSystemZak.toLocaleString('id-ID')} zak
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Item Dipilih (Draft)</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-800 mt-1">
            {draftSummary.count} batch
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {draftSummary.mismatchCount} selisih terdeteksi
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Riwayat Opname</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {kpiStats.totalLogs} catatan
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {kpiStats.adjustedLogs} kali penyesuaian stok
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Temuan Selisih</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {kpiStats.mismatchLogs} temuan
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Kurang / Lebih dari sistem</div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('input')}
            className={`flex-1 sm:flex-none px-4 py-2 text-xs font-semibold rounded-md transition-colors ${
              activeTab === 'input'
                ? 'bg-[#0F3D24] text-amber-300 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Input Stok Opname
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('riwayat')}
            className={`flex-1 sm:flex-none px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'riwayat'
                ? 'bg-[#0F3D24] text-amber-300 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Riwayat Stok Opname ({opnameLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('excel')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'excel'
                ? 'bg-[#0F3D24] text-amber-300 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Bandingkan Excel</span>
          </button>
        </div>
      </div>

      {/* TAB 1: INPUT STOK OPNAME */}
      {activeTab === 'input' && (
        <form onSubmit={(e) => void handleSaveOpname(e)} className="space-y-4">
          {saveError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {saveError}
            </div>
          )}
          {saveSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
              {saveSuccess}
            </div>
          )}

          {/* Header Metadata Opname */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Opname</label>
                <input
                  type="date"
                  value={tanggalOpname}
                  onChange={(e) => setTanggalOpname(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Petugas Opname</label>
                <input
                  type="text"
                  value={petugas}
                  onChange={(e) => setPetugas(e.target.value)}
                  placeholder="Nama petugas / kerani"
                  maxLength={80}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Umum (Opsional)</label>
                <input
                  type="text"
                  value={headerCatatan}
                  onChange={(e) => setHeaderCatatan(e.target.value)}
                  placeholder="Contoh: Stok opname bulanan gudang A–H"
                  maxLength={150}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sesuaikanStok}
                  onChange={(e) => setSesuaikanStok(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>
                  Sesuaikan sisa stok sistem (FIFO) otomatis sesuai hasil hitung fisik jika ada selisih
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={fillAllVisibleAsSystem}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                >
                  Isi Sesuai Sistem ({filteredBatches.length})
                </button>
                {draftSummary.count > 0 && (
                  <button
                    type="button"
                    onClick={resetDrafts}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    Reset Pilihan
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Filter Batch untuk Opname */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Cari lokasi, SKU, barang, lot..."
                    className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg w-full"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setScanOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#0F3D24] text-amber-300 hover:bg-emerald-900 whitespace-nowrap shrink-0"
                  title="Scan Barcode / QR Lokasi atau Batch"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Scan</span>
                </button>
              </div>
              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {areaOptions.map((a) => (
                  <option key={a} value={a}>
                    {a === 'Semua' ? 'Semua Area Gudang' : a}
                  </option>
                ))}
              </select>
              <select
                value={jenisFilter}
                onChange={(e) => setJenisFilter(e.target.value as 'Semua' | StockJenis)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="Semua">Semua Jenis</option>
                <option value="Bukit">Bukit</option>
                <option value="Alokasi">Alokasi</option>
                <option value="Tokoplas">Tokoplas</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showZeroBatches}
                onChange={(e) => setShowZeroBatches(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              Tampilkan batch habis (0 zak)
            </label>
          </div>

          {/* Mobile Cards Input Opname */}
          <div className="md:hidden space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
            {filteredBatches.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
                Tidak ada batch stok sesuai filter.
              </div>
            ) : (
              filteredBatches.map((b) => {
                const d = drafts[b.id];
                const isSelected = Boolean(d?.selected);
                const hasVal = (d?.fisikStr ?? '').trim() !== '';
                const fisikNum = hasVal ? Math.max(0, Math.round((Number(d!.fisikStr) || 0) * 100) / 100) : b.sisaZak;
                const diff = hasVal ? Math.round((fisikNum - b.sisaZak) * 100) / 100 : 0;
                return (
                  <div
                    key={b.id}
                    className={`bg-white border rounded-xl p-3.5 space-y-2.5 ${
                      isSelected ? 'border-emerald-500 ring-1 ring-emerald-200' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleSelectBatch(b)}
                        className="flex items-center gap-2 text-left"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <div>
                          <div className="font-mono font-bold text-sm text-emerald-800">{b.lokasiKode}</div>
                          <div className="text-[11px] text-slate-500">
                            {b.lokasiArea} · {b.jenis}
                          </div>
                        </div>
                      </button>
                      <div className="text-right font-mono">
                        <div className="text-[11px] text-slate-500">Stok Sistem</div>
                        <div className="text-sm font-bold text-slate-900">
                          {b.sisaZak.toLocaleString('id-ID')} zak
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="font-semibold text-slate-900">
                        <span className="font-mono text-emerald-900">{b.kodeSku}</span> — {b.namaBarang}
                      </div>
                      <LotBadges lot={b.lot} lotDetails={b.lotDetails} compact />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Stok Fisik (Zak)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={d?.fisikStr ?? ''}
                          onChange={(e) => updateFisikInput(b, e.target.value)}
                          placeholder={String(b.sisaZak)}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Selisih</label>
                        <div
                          className={`px-2.5 py-1.5 text-xs rounded-lg border font-mono font-bold ${
                            !hasVal
                              ? 'bg-slate-50 border-slate-200 text-slate-400'
                              : diff === 0
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : diff < 0
                                  ? 'bg-red-50 border-red-200 text-red-700'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}
                        >
                          {!hasVal
                            ? '-'
                            : `${diff > 0 ? `+${diff}` : diff} zak (${
                                diff === 0 ? 'Sesuai' : diff < 0 ? 'Kurang' : 'Lebih'
                              })`}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table Input Opname */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-3 px-3 w-10 text-center">Pilih</th>
                    <th className="py-3 px-3 font-semibold">Lokasi</th>
                    <th className="py-3 px-3 font-semibold">SKU &amp; Nama Barang</th>
                    <th className="py-3 px-3 font-semibold">Lot</th>
                    <th className="py-3 px-3 font-semibold text-right">Stok Sistem</th>
                    <th className="py-3 px-3 font-semibold w-32">Stok Fisik (Zak)</th>
                    <th className="py-3 px-3 font-semibold text-right">Selisih</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBatches.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        Tidak ada batch stok sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredBatches.map((b) => {
                      const d = drafts[b.id];
                      const isSelected = Boolean(d?.selected);
                      const hasVal = (d?.fisikStr ?? '').trim() !== '';
                      const fisikNum = hasVal ? Math.max(0, Math.round((Number(d!.fisikStr) || 0) * 100) / 100) : b.sisaZak;
                      const diff = hasVal ? Math.round((fisikNum - b.sisaZak) * 100) / 100 : 0;
                      const statusLabel: StockOpnameStatus | '-' = !hasVal
                        ? '-'
                        : diff === 0
                          ? 'Sesuai'
                          : diff < 0
                            ? 'Kurang'
                            : 'Lebih';
                      return (
                        <tr
                          key={b.id}
                          className={isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => toggleSelectBatch(b)}
                              className="inline-flex items-center justify-center text-slate-600 hover:text-emerald-800"
                              title="Pilih batch untuk opname"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-emerald-700" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-emerald-800">{b.lokasiKode}</div>
                            <div className="text-[11px] text-slate-500">{b.jenis}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-semibold text-slate-900">{b.kodeSku}</div>
                            <div className="text-slate-700">{b.namaBarang}</div>
                          </td>
                          <td className="py-2.5 px-3 min-w-[160px]">
                            <LotBadges lot={b.lot} lotDetails={b.lotDetails} compact />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-900">{b.sisaZak.toLocaleString('id-ID')} zak</div>
                            <div className="text-[11px] text-slate-500">{b.sisaKg.toLocaleString('id-ID')} kg</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={d?.fisikStr ?? ''}
                              onChange={(e) => updateFisikInput(b, e.target.value)}
                              placeholder={String(b.sisaZak)}
                              disabled={!canManage}
                              className="w-28 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono text-right bg-white"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {!hasVal ? (
                              <span className="text-slate-400">-</span>
                            ) : (
                              <div>
                                <div
                                  className={`font-bold ${
                                    diff === 0
                                      ? 'text-emerald-700'
                                      : diff < 0
                                        ? 'text-red-700'
                                        : 'text-amber-700'
                                  }`}
                                >
                                  {diff > 0 ? `+${diff}` : diff} zak
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {(diff * KG_PER_ZAK).toLocaleString('id-ID')} kg
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-semibold">
                            {statusLabel === '-' ? (
                              <span className="text-slate-400">-</span>
                            ) : (
                              <span
                                className={
                                  statusLabel === 'Sesuai'
                                    ? 'text-emerald-700'
                                    : statusLabel === 'Kurang'
                                      ? 'text-red-700'
                                      : 'text-amber-700'
                                }
                              >
                                {statusLabel}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={d?.catatan ?? ''}
                              onChange={(e) => updateItemCatatan(b, e.target.value)}
                              placeholder="Catatan..."
                              maxLength={120}
                              disabled={!canManage}
                              className="w-36 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sticky Footer Submit Bar */}
          {canManage && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-600 space-y-0.5">
                <div>
                  Dipilih: <strong className="text-slate-900">{draftSummary.count} batch</strong> · Sistem:{' '}
                  <strong className="font-mono">{draftSummary.totalSistem.toLocaleString('id-ID')} zak</strong> ·
                  Fisik: <strong className="font-mono">{draftSummary.totalFisik.toLocaleString('id-ID')} zak</strong>
                </div>
                <div className="font-mono text-[11px]">
                  Selisih Total:{' '}
                  <strong
                    className={
                      draftSummary.netSelisih === 0
                        ? 'text-emerald-700'
                        : draftSummary.netSelisih < 0
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }
                  >
                    {draftSummary.netSelisih > 0 ? `+${draftSummary.netSelisih}` : draftSummary.netSelisih} zak
                  </strong>
                </div>
              </div>
              <button
                type="submit"
                disabled={saving || selectedEntries.length === 0}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 disabled:opacity-50 whitespace-nowrap"
              >
                <PackageCheck className="w-4 h-4" />
                {saving ? 'Menyimpan...' : `Simpan Hasil Opname (${draftSummary.count})`}
              </button>
            </div>
          )}
        </form>
      )}

      {/* TAB 2: RIWAYAT STOK OPNAME */}
      {activeTab === 'riwayat' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari SKU, barang, lot, lokasi, petugas..."
                  className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg w-full"
                />
              </div>
              <select
                value={historyStatus}
                onChange={(e) => setHistoryStatus(e.target.value as 'Semua' | StockOpnameStatus)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="Semua">Semua Status</option>
                <option value="Sesuai">Sesuai</option>
                <option value="Kurang">Kurang</option>
                <option value="Lebih">Lebih</option>
              </select>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              />
              {(historySearch || historyStatus !== 'Semua' || startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setHistorySearch('');
                    setHistoryStatus('Semua');
                    setStartDate('');
                    setEndDate('');
                  }}
                  className="px-2.5 py-2 text-xs font-semibold border border-amber-200 bg-amber-50 rounded-lg text-amber-900 hover:bg-amber-100"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Mobile History */}
          <div className="md:hidden space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
            {filteredHistory.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
                Belum ada riwayat stok opname.
              </div>
            ) : (
              filteredHistory.map((item) => (
                <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatDateShort(item.tanggalOpname)} · {item.lokasiKode} ({item.jenis})
                      </div>
                      <div className="font-semibold text-slate-900">
                        {item.kodeSku} — {item.namaBarang}
                      </div>
                    </div>
                    <span
                      className={`font-semibold ${
                        item.status === 'Sesuai'
                          ? 'text-emerald-700'
                          : item.status === 'Kurang'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2.5 grid grid-cols-3 gap-2 font-mono text-center">
                    <div>
                      <div className="text-[10px] text-slate-500">Sistem</div>
                      <div className="font-bold">{item.stokSistemZak}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Fisik</div>
                      <div className="font-bold">{item.stokFisikZak}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Selisih</div>
                      <div className="font-bold">
                        {item.selisihZak > 0 ? `+${item.selisihZak}` : item.selisihZak}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      Petugas: <strong>{item.petugas}</strong> ·{' '}
                      {item.sesuaikanStok ? 'Stok disesuaikan' : 'Audit saja'}
                    </span>
                    {allowDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleting(item);
                          setDeleteError('');
                        }}
                        className="text-red-700 font-semibold"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop History Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal</th>
                    <th className="py-3 px-3 font-semibold">SKU &amp; Nama Barang</th>
                    <th className="py-3 px-3 font-semibold">Lokasi &amp; Lot</th>
                    <th className="py-3 px-3 font-semibold text-right">Sistem</th>
                    <th className="py-3 px-3 font-semibold text-right">Fisik</th>
                    <th className="py-3 px-3 font-semibold text-right">Selisih</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">Petugas &amp; Catatan</th>
                    {allowDelete && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={allowDelete ? 9 : 8} className="py-10 text-center text-slate-500">
                        Belum ada riwayat stok opname.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                        <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                          <div className="font-medium text-slate-900">{formatDateShort(item.tanggalOpname)}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.sesuaikanStok ? 'Stok disesuaikan' : 'Audit saja'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-semibold text-slate-900">{item.kodeSku}</div>
                          <div className="text-slate-700">{item.namaBarang}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-bold text-emerald-800">
                            {item.lokasiKode} · {item.jenis}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">{item.lot}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {item.stokSistemZak.toLocaleString('id-ID')} zak
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {item.stokFisikZak.toLocaleString('id-ID')} zak
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <div
                            className={`font-bold ${
                              item.selisihZak === 0
                                ? 'text-emerald-700'
                                : item.selisihZak < 0
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {item.selisihZak > 0 ? `+${item.selisihZak}` : item.selisihZak} zak
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.selisihKg.toLocaleString('id-ID')} kg
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                          <span
                            className={
                              item.status === 'Sesuai'
                                ? 'text-emerald-700'
                                : item.status === 'Kurang'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-800">{item.petugas}</div>
                          {item.catatan && <div className="text-[11px] text-slate-500">{item.catatan}</div>}
                        </td>
                        {allowDelete && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setDeleting(item);
                                setDeleteError('');
                              }}
                              className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                              title="Hapus Riwayat Opname"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BANDINGKAN STOK DENGAN EXCEL */}
      {activeTab === 'excel' && (
        <ExcelStockCompareView
          batches={batches}
          skus={skus}
          locations={locations}
        />
      )}

      {/* Modal Hapus Riwayat Opname */}
      {deleting && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">Hapus Riwayat Stok Opname</h3>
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
                Hapus catatan opname <strong className="text-slate-900">{deleting.namaBarang}</strong> di lokasi{' '}
                <strong className="font-mono">{deleting.lokasiKode}</strong> ({formatDateShort(deleting.tanggalOpname)})?
              </p>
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
                  {deletingLoading ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        dataset={{
          locations,
          stockBatches: batches,
          skus: [],
          inspectionAssets: [],
        }}
        mode="pick"
        title="Scan Lokasi / Batch Stok Opname"
        hint="Pindai barcode atau QR untuk langsung memilih batch dan mengisi stok fisik."
        onDetected={(raw, res) => {
          setActiveTab('input');
          if (res.kind === 'batch') {
            setAreaFilter('Semua');
            setJenisFilter('Semua');
            setSearchInput(res.batch.lot || res.batch.kodeSku);
            setDrafts((prev) => ({
              ...prev,
              [res.batch.id]: {
                selected: true,
                fisikStr:
                  prev[res.batch.id]?.fisikStr?.trim()
                    ? prev[res.batch.id].fisikStr
                    : String(res.batch.sisaZak),
                catatan: prev[res.batch.id]?.catatan ?? '',
              },
            }));
          } else if (res.kind === 'location') {
            setAreaFilter('Semua');
            setJenisFilter('Semua');
            setSearchInput(res.location.kodeArea);
            setDrafts((prev) => {
              const next = { ...prev };
              for (const b of res.batches) {
                next[b.id] = {
                  selected: true,
                  fisikStr:
                    prev[b.id]?.fisikStr?.trim() ? prev[b.id].fisikStr : String(b.sisaZak),
                  catatan: prev[b.id]?.catatan ?? '',
                };
              }
              return next;
            });
          } else if (res.kind === 'sku') {
            setSearchInput(res.sku.kodeSku);
          } else {
            setSearchInput(raw);
          }
        }}
      />
    </div>
  );
};
