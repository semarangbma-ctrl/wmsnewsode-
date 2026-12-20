import React, { useMemo, useState } from 'react';
import { Download, Pencil, Search, Trash2, X } from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import {
  exportSingleSheetMultiTableExcel,
  SingleSheetTableBlock,
} from '../lib/excelExport';
import { computeDuration } from '../lib/transactionUtils';
import { removeTransactionDetail, saveTransactionDetail } from '../services/wmsService';
import { MasterSku, StockJenis, TransactionDetail } from '../types/wms';

interface TransactionDetailViewProps {
  transactions: TransactionDetail[];
  skus?: MasterSku[];
  canManage?: boolean;
  onReload: () => Promise<void>;
}

const JENIS_LIST: StockJenis[] = ['Bukit', 'Alokasi', 'Tokoplas'];

const SECTION_STYLES: Record<
  StockJenis,
  { headerClass: string; label: string; excelBg: string; excelText: string }
> = {
  Bukit: {
    headerClass: 'bg-[#0F3D24] text-white',
    label: 'Rincian Transaksi — Bukit',
    excelBg: 'FF0F3D24',
    excelText: 'FFFFFFFF',
  },
  Alokasi: {
    headerClass: 'bg-emerald-800 text-white',
    label: 'Rincian Transaksi — Alokasi',
    excelBg: 'FF065F46',
    excelText: 'FFFFFFFF',
  },
  Tokoplas: {
    headerClass: 'bg-amber-400 text-[#0F3D24]',
    label: 'Rincian Transaksi — Tokoplas',
    excelBg: 'FFFACC15',
    excelText: 'FF0F3D24',
  },
};

export const TransactionDetailView: React.FC<TransactionDetailViewProps> = ({
  transactions,
  skus = [],
  canManage = true,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'Semua' | 'Barang Masuk' | 'Barang Keluar'>('Semua');
  const [jenisTab, setJenisTab] = useState<'Semua' | StockJenis>('Semua');
  const [editing, setEditing] = useState<TransactionDetail | null>(null);
  const [deleting, setDeleting] = useState<TransactionDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [deleteError, setDeleteError] = useState('');

  // Form edit penuh semua data Rincian Transaksi
  const [tanggal, setTanggal] = useState('');
  const [jenis, setJenis] = useState<StockJenis>('Bukit');
  const [noTransaksiSage, setNoTransaksiSage] = useState('');
  const [noDo, setNoDo] = useState('');
  const [kodeSku, setKodeSku] = useState('');
  const [namaBarang, setNamaBarang] = useState('');
  const [jumlahZak, setJumlahZak] = useState<number>(1);
  const [jamMulai, setJamMulai] = useState('08:00');
  const [jamSelesai, setJamSelesai] = useState('09:00');
  const [kerani, setKerani] = useState('');

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return transactions.filter((t) => {
      if (monthFilter && !t.tanggal.startsWith(monthFilter)) return false;
      if (startDate && t.tanggal < startDate) return false;
      if (endDate && t.tanggal > endDate) return false;
      const effectiveSource = t.sumber || 'Barang Masuk';
      if (sourceFilter !== 'Semua' && effectiveSource !== sourceFilter) return false;
      if (
        q &&
        !t.noTransaksiSage.toLowerCase().includes(q) &&
        !t.noDo.toLowerCase().includes(q) &&
        !t.kodeSku.toLowerCase().includes(q) &&
        !t.namaBarang.toLowerCase().includes(q) &&
        !t.kerani.toLowerCase().includes(q) &&
        !effectiveSource.toLowerCase().includes(q) &&
        !formatDateShort(t.tanggal).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [transactions, monthFilter, startDate, endDate, sourceFilter, search]);

  const toLocalYmd = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const applyQuickPreset = (preset: 'today' | '7days' | 'month' | 'reset') => {
    const now = new Date();
    const todayStr = toLocalYmd(now);
    if (preset === 'today') {
      setMonthFilter('');
      setStartDate(todayStr);
      setEndDate(todayStr);
      return;
    }
    if (preset === '7days') {
      const prev = new Date(now);
      prev.setDate(prev.getDate() - 6);
      setMonthFilter('');
      setStartDate(toLocalYmd(prev));
      setEndDate(todayStr);
      return;
    }
    if (preset === 'month') {
      const ym = todayStr.slice(0, 7);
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
    setSourceFilter('Semua');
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

  const groupedByJenis = useMemo(() => {
    const map: Record<StockJenis, TransactionDetail[]> = {
      Bukit: [],
      Alokasi: [],
      Tokoplas: [],
    };
    for (const item of filtered) {
      map[item.jenis].push(item);
    }
    return map;
  }, [filtered]);

  const durationPreview = useMemo(
    () => computeDuration(jamMulai, jamSelesai),
    [jamMulai, jamSelesai],
  );

  const openEditModal = (item: TransactionDetail) => {
    setEditing(item);
    setTanggal(item.tanggal || '');
    setJenis(item.jenis);
    setNoTransaksiSage(item.noTransaksiSage || '');
    setNoDo(item.noDo || '');
    setKodeSku(item.kodeSku || '');
    setNamaBarang(item.namaBarang || '');
    setJumlahZak(Math.max(1, item.jumlahZak || 1));
    setJamMulai(item.jamMulai || '08:00');
    setJamSelesai(item.jamSelesai || '09:00');
    setKerani(item.kerani || '');
    setErrorMsg('');
  };

  const handleSkuInputChange = (val: string) => {
    setKodeSku(val);
    const matched = skus.find((s) => s.kodeSku.toLowerCase() === val.trim().toLowerCase());
    if (matched) {
      setNamaBarang(matched.namaBarang);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!tanggal.trim() || !namaBarang.trim()) {
      setErrorMsg('Tanggal dan Nama Barang wajib diisi.');
      return;
    }
    const cleanZak = Math.round((Number(jumlahZak) || 0) * 100) / 100;
    if (cleanZak <= 0) {
      setErrorMsg('Jumlah Zak harus lebih dari 0.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const isOutboundTrx = editing.sumber === 'Barang Keluar' || editing.sumber === 'Muat';
      await saveTransactionDetail(
        {
          tanggal: tanggal.trim(),
          noTransaksiSage: isOutboundTrx ? '' : noTransaksiSage.trim(),
          noDo: noDo.trim(),
          kodeSku: kodeSku.trim(),
          namaBarang: namaBarang.trim(),
          jumlahZak: cleanZak,
          jamMulai: jamMulai.trim(),
          jamSelesai: jamSelesai.trim(),
          kerani: kerani.trim(),
          jenis,
        },
        editing.id,
      );
      await onReload();
      setEditing(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui rincian transaksi.');
    } finally {
      setSaving(false);
    }
  };

  const openDeleteModal = (item: TransactionDetail) => {
    setDeleting(item);
    setDeleteError('');
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeletingLoading(true);
    setDeleteError('');
    try {
      await removeTransactionDetail(deleting.id);
      await onReload();
      setDeleting(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus rincian transaksi.');
    } finally {
      setDeletingLoading(false);
    }
  };

  const exportExcel = async () => {
    const today = toLocalYmd(new Date());
    const periodLabel =
      startDate && endDate
        ? `${formatDateShort(startDate)} s/d ${formatDateShort(endDate)}`
        : startDate
          ? `Mulai ${formatDateShort(startDate)}`
          : endDate
            ? `Sampai ${formatDateShort(endDate)}`
            : monthFilter || 'Semua Periode';
    const filterLabel = sourceFilter === 'Semua' ? 'Semua Transaksi' : sourceFilter;
    const fileRange =
      startDate || endDate ? `${startDate || 'awal'}_sd_${endDate || 'akhir'}` : monthFilter || today;

    const isOutboundRow = (r: TransactionDetail) =>
      r.sumber === 'Barang Keluar' || r.sumber === 'Muat';

    const tables: SingleSheetTableBlock[] = JENIS_LIST.map((j, idx) => {
      const list = groupedByJenis[j];
      const st = SECTION_STYLES[j];
      const totalZakMasuk = list.reduce((s, r) => s + (!isOutboundRow(r) ? r.jumlahZak : 0), 0);
      const totalZakKeluar = list.reduce((s, r) => s + (isOutboundRow(r) ? r.jumlahZak : 0), 0);

      return {
        sectionTitle: `${idx + 1}. RINCIAN TRANSAKSI — ${j.toUpperCase()}`,
        sectionColorHex: st.excelBg,
        sectionTextHex: st.excelText,
        tableName: `TblRincian${j}`,
        columns: [
          { header: 'Tanggal', align: 'center' as const, width: 14 },
          { header: 'No Transaksi Sage', width: 20 },
          { header: 'No DO', width: 18 },
          { header: 'Nama Barang', width: 30 },
          { header: 'Zak Masuk', align: 'right' as const, numFmt: '#,##0', width: 15 },
          { header: 'Zak Keluar', align: 'right' as const, numFmt: '#,##0', width: 15 },
          { header: 'Jam Mulai', align: 'center' as const, width: 12 },
          { header: 'Jam Selesai', align: 'center' as const, width: 12 },
          { header: 'Lama Waktu', align: 'center' as const, width: 18 },
          { header: 'Kerani', width: 20 },
        ],
        rows: list.map((r) => {
          const outbound = isOutboundRow(r);
          return [
            formatDateShort(r.tanggal),
            r.noTransaksiSage || '-',
            outbound ? r.noDo || '-' : '-',
            r.namaBarang,
            !outbound ? r.jumlahZak : 0,
            outbound ? r.jumlahZak : 0,
            r.jamMulai || '-',
            r.jamSelesai || '-',
            r.lamaWaktu || '-',
            r.kerani || '-',
          ];
        }),
        totalsRow: [
          'TOTAL',
          '',
          '',
          `${list.length} Transaksi`,
          totalZakMasuk,
          totalZakKeluar,
          '',
          '',
          '',
          '',
        ],
      };
    });

    await exportSingleSheetMultiTableExcel(`rincian-transaksi-${fileRange}.xlsx`, {
      sheetName: 'Rincian Transaksi',
      title: 'RINCIAN TRANSAKSI (BUKIT, ALOKASI & TOKOPLAS)',
      subtitle: `Filter: ${filterLabel} | Periode: ${periodLabel} | Dicetak: ${formatDateShort(today)}`,
      tables,
    });
  };

  const visibleJenis = jenisTab === 'Semua' ? JENIS_LIST : [jenisTab];

  return (
    <div className="space-y-5">
      {/* Info Banner */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-950">
        <strong>Sumber Data Otomatis:</strong> Data Rincian Transaksi berasal langsung dari catatan{' '}
        <strong>Barang Masuk</strong> dan <strong>Barang Keluar</strong>, lalu dipisahkan ke masing-masing tabel{' '}
        <strong>Bukit</strong>, <strong>Alokasi</strong>, dan <strong>Tokoplas</strong> (tidak memengaruhi stok FIFO).
      </div>

      {/* Ringkasan 3 Jenis */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {JENIS_LIST.map((j) => {
          const list = groupedByJenis[j];
          const totalZak = list.reduce((s, r) => s + r.jumlahZak, 0);
          return (
            <div key={j} className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Transaksi {j}</span>
                <span className="text-xs font-mono tabular-nums text-emerald-800 font-semibold">
                  {list.length} transaksi
                </span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                {totalZak.toLocaleString('id-ID')} <span className="text-sm font-normal text-slate-500">zak</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No Sage, No DO, SKU, barang, kerani..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'Semua' | 'Barang Masuk' | 'Barang Keluar')}
              className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
            >
              <option value="Semua">Semua Sumber</option>
              <option value="Barang Masuk">Barang Masuk</option>
              <option value="Barang Keluar">Barang Keluar</option>
            </select>

            <div className="flex flex-wrap items-center p-1 bg-slate-100 rounded-lg self-start">
              {(['Semua', ...JENIS_LIST] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setJenisTab(tab)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    jenisTab === tab ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'Semua' ? 'Semua (Terpisah)' : tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>Dari</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setMonthFilter('');
                  setStartDate(e.target.value);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setMonthFilter('');
                  setEndDate(e.target.value);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>Bulan</span>
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => handleMonthChange(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyQuickPreset('today')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('7days')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('month')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
            >
              Bulan Ini
            </button>
            {(startDate || endDate || monthFilter || sourceFilter !== 'Semua' || search) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  applyQuickPreset('reset');
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold border border-amber-200 bg-amber-50 rounded-lg text-amber-900 hover:bg-amber-100"
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabel Terpisah untuk Bukit, Alokasi, Tokoplas */}
      <div className="space-y-5">
        {visibleJenis.map((j) => {
          const rows = groupedByJenis[j];
          const totalZak = rows.reduce((s, r) => s + r.jumlahZak, 0);
          const style = SECTION_STYLES[j];

          return (
            <section key={j} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className={`px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 ${style.headerClass}`}>
                <div className="font-semibold text-sm">{style.label}</div>
                <div className="text-xs font-mono tabular-nums font-bold">
                  {rows.length} data · Total {totalZak.toLocaleString('id-ID')} zak
                </div>
              </div>

              {/* Mobile Cards (HP) */}
              <div className="md:hidden divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                {rows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Belum ada transaksi {j} dari Barang Masuk / Barang Keluar.
                  </div>
                ) : (
                  rows.map((item) => (
                    <div key={item.id} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {formatDateShort(item.tanggal)} ·{' '}
                            <span className={item.sumber === 'Barang Keluar' ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                              {item.sumber || 'Barang Masuk'}
                            </span>
                          </div>
                          <div className="text-xs font-bold text-slate-900 mt-0.5">{item.namaBarang}</div>
                          <div className="text-[11px] font-mono text-slate-600">
                            {item.sumber === 'Barang Keluar' || item.sumber === 'Muat' ? (
                              <>DO: <span className="font-semibold text-slate-800">{item.noDo || '-'}</span></>
                            ) : (
                              <>
                                Sage: <span className="text-amber-800 font-semibold">{item.noTransaksiSage || '-'}</span> · SJ: {item.noDo || '-'}
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="text-xs font-bold text-emerald-900">
                            {item.jumlahZak.toLocaleString('id-ID')} zak
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 rounded-lg px-3 py-2">
                        <div>
                          <div className="font-mono text-slate-700">
                            {item.jamMulai || '--:--'} – {item.jamSelesai || '--:--'} ({item.lamaWaktu || '-'})
                          </div>
                          <div className="text-slate-600">Kerani: {item.kerani || '-'}</div>
                        </div>
                        {canManage && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-semibold"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => openDeleteModal(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-100 text-red-800 font-semibold"
                              title="Hapus Rincian Transaksi"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Table (PC) */}
              <div className="hidden md:block overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-emerald-50 text-emerald-950 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Tanggal</th>
                      <th className="py-3 px-4 font-semibold">Sumber</th>
                      <th className="py-3 px-4 font-semibold">No Transaksi Sage</th>
                      <th className="py-3 px-4 font-semibold">No DO</th>
                      <th className="py-3 px-4 font-semibold">Nama Barang</th>
                      <th className="py-3 px-4 font-semibold text-right">Jumlah Zak</th>
                      <th className="py-3 px-4 font-semibold text-center">Jam Mulai</th>
                      <th className="py-3 px-4 font-semibold text-center">Jam Selesai</th>
                      <th className="py-3 px-4 font-semibold">Lama Waktu</th>
                      <th className="py-3 px-4 font-semibold">Kerani</th>
                      {canManage && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={canManage ? 11 : 10} className="py-8 text-center text-slate-500">
                          Belum ada transaksi {j} dari Barang Masuk / Barang Keluar.
                        </td>
                      </tr>
                    ) : (
                      rows.map((item) => (
                        <tr key={item.id} className="hover:bg-emerald-50/30">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatDateShort(item.tanggal)}
                          </td>
                          <td className="py-2.5 px-4 font-semibold">
                            <span
                              className={
                                item.sumber === 'Barang Keluar' ? 'text-amber-700' : 'text-emerald-700'
                              }
                            >
                              {item.sumber || 'Barang Masuk'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-amber-800">
                            {item.sumber === 'Barang Keluar' || item.sumber === 'Muat'
                              ? '-'
                              : item.noTransaksiSage || '-'}
                          </td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{item.noDo || '-'}</td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-800">{item.namaBarang}</div>
                            {item.kodeSku && <div className="text-[11px] font-mono text-slate-500">{item.kodeSku}</div>}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right font-bold text-slate-900">
                            {item.jumlahZak.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-center text-slate-700">
                            {item.jamMulai || '-'}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-center text-slate-700">
                            {item.jamSelesai || '-'}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-emerald-800">{item.lamaWaktu || '-'}</td>
                          <td className="py-2.5 px-4 text-slate-700">{item.kerani || '-'}</td>
                          {canManage && (
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                                  title="Edit Semua Data Rincian Transaksi"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openDeleteModal(item)}
                                  className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700"
                                  title="Hapus Rincian Transaksi"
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
                  {rows.length > 0 && (
                    <tfoot className="bg-amber-50 border-t border-slate-200 font-semibold text-xs sticky bottom-0 z-10">
                      <tr>
                        <td colSpan={5} className="py-2.5 px-4 text-slate-800">
                          Subtotal {j} ({rows.length} transaksi)
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-900">
                          {totalZak.toLocaleString('id-ID')} zak
                        </td>
                        <td colSpan={canManage ? 5 : 4} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          );
        })}
      </div>

      {/* Modal Edit Penuh Rincian Transaksi (Khusus Kepala Gudang & Admin) */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden shadow-xl max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Edit Data Rincian Transaksi</h3>
                <p className="text-[11px] text-emerald-200">
                  {editing.sumber || 'Transaksi'} · Mengubah data pada tabel ini tidak mengubah stok fisik FIFO.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-3.5 overflow-y-auto">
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Transaksi</label>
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

              {editing.sumber === 'Barang Keluar' || editing.sumber === 'Muat' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No DO</label>
                  <input
                    type="text"
                    value={noDo}
                    onChange={(e) => setNoDo(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: DO-2026-0101"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">No Transaksi Sage</label>
                    <input
                      type="text"
                      value={noTransaksiSage}
                      onChange={(e) => setNoTransaksiSage(e.target.value)}
                      maxLength={80}
                      placeholder="Contoh: SAGE-2026-0101"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">No PO / Surat Jalan</label>
                    <input
                      type="text"
                      value={noDo}
                      onChange={(e) => setNoDo(e.target.value)}
                      maxLength={80}
                      placeholder="Contoh: SJ-2026-0101"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kode SKU</label>
                  <input
                    type="text"
                    list="trx-sku-list"
                    value={kodeSku}
                    onChange={(e) => handleSkuInputChange(e.target.value)}
                    maxLength={60}
                    placeholder="Ketik atau pilih Kode SKU"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                  <datalist id="trx-sku-list">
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
                    value={namaBarang}
                    onChange={(e) => setNamaBarang(e.target.value)}
                    maxLength={120}
                    placeholder="Nama barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jumlah Zak</label>
                  <input
                    type="number"
                    min={1}
                    value={jumlahZak}
                    onChange={(e) => setJumlahZak(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kerani</label>
                  <input
                    type="text"
                    value={kerani}
                    onChange={(e) => setKerani(e.target.value)}
                    maxLength={80}
                    placeholder="Nama petugas kerani"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lama Waktu (Otomatis)</label>
                  <input
                    type="text"
                    readOnly
                    value={durationPreview.lamaWaktu}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 font-medium text-emerald-900"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Rincian Transaksi */}
      {deleting && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">Konfirmasi Hapus Rincian Transaksi</h3>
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
                Anda yakin ingin menghapus rincian transaksi{' '}
                <strong className="text-slate-900">{deleting.namaBarang}</strong> (
                {deleting.noDo || deleting.noTransaksiSage || formatDateShort(deleting.tanggal)},{' '}
                <strong>{deleting.jumlahZak.toLocaleString('id-ID')} zak</strong>)?
              </p>
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                Penghapusan ini akan mengeluarkan baris dari Rincian Transaksi &amp; Pembayaran tanpa mengubah stok FIFO atau catatan Barang Masuk/Keluar aslinya.
              </div>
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
    </div>
  );
};
