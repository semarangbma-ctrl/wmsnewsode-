import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { roundQty } from '../lib/lotUtils';
import { removeCustomerReturn, saveCustomerReturn } from '../services/wmsService';
import {
  CustomerReturnLog,
  KG_PER_ZAK,
  MasterCustomer,
  MasterSku,
  OutboundLog,
  ReturnReplacementStatus,
} from '../types/wms';

interface CustomerReturnViewProps {
  returns: CustomerReturnLog[];
  skus: MasterSku[];
  customers: MasterCustomer[];
  outboundLogs: OutboundLog[];
  canManage: boolean;
  onReload: () => Promise<void>;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export const CustomerReturnView: React.FC<CustomerReturnViewProps> = ({
  returns,
  skus,
  customers,
  outboundLogs,
  canManage,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | ReturnReplacementStatus>('Semua');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modal Tambah / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CustomerReturnLog | null>(null);
  const [tanggalRetur, setTanggalRetur] = useState(getTodayIso());
  const [namaCustomer, setNamaCustomer] = useState('');
  const [noDo, setNoDo] = useState('');
  const [kodeSku, setKodeSku] = useState('');
  const [namaBarang, setNamaBarang] = useState('');
  const [inputUnit, setInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [jumlahInput, setJumlahInput] = useState('');
  const [alasanRetur, setAlasanRetur] = useState('');
  const [statusPenggantian, setStatusPenggantian] =
    useState<ReturnReplacementStatus>('Belum Diganti');
  const [tanggalDiganti, setTanggalDiganti] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  // Modal Quick Tandai Diganti
  const [markReplacedItem, setMarkReplacedItem] = useState<CustomerReturnLog | null>(null);
  const [replaceDate, setReplaceDate] = useState(getTodayIso());
  const [replaceNote, setReplaceNote] = useState('');
  const [markingReplaced, setMarkingReplaced] = useState(false);

  // Modal Hapus
  const [confirmDelete, setConfirmDelete] = useState<CustomerReturnLog | null>(null);
  const [deleting, setDeleting] = useState(false);

  const customerOptions = useMemo(() => {
    const map = new Map<string, string>();
    customers.forEach((c) => {
      const clean = c.namaCustomer.trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    });
    outboundLogs.forEach((o) => {
      const clean = (o.namaCustomer || '').trim();
      if (clean && clean !== '-' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    });
    returns.forEach((r) => {
      const clean = (r.namaCustomer || '').trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [customers, outboundLogs, returns]);

  const recentOutboundChoices = useMemo(() => {
    const seen = new Set<string>();
    const list: OutboundLog[] = [];
    for (const o of outboundLogs) {
      const key = `${o.noDo}::${o.kodeSku}::${o.namaCustomer}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(o);
      }
      if (list.length >= 60) break;
    }
    return list;
  }, [outboundLogs]);

  const parsedQty = useMemo(() => {
    const num = Number(jumlahInput);
    if (Number.isNaN(num) || num <= 0) return { zak: 0, kg: 0 };
    if (inputUnit === 'KG') {
      const kg = roundQty(num);
      return { zak: roundQty(kg / KG_PER_ZAK), kg };
    }
    const zak = roundQty(num);
    return { zak, kg: roundQty(zak * KG_PER_ZAK) };
  }, [jumlahInput, inputUnit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return returns.filter((r) => {
      if (statusFilter !== 'Semua' && r.statusPenggantian !== statusFilter) return false;
      if (startDate && r.tanggalRetur < startDate) return false;
      if (endDate && r.tanggalRetur > endDate) return false;
      if (!q) return true;
      return (
        r.namaCustomer.toLowerCase().includes(q) ||
        (r.noDo || '').toLowerCase().includes(q) ||
        (r.kodeSku || '').toLowerCase().includes(q) ||
        r.namaBarang.toLowerCase().includes(q) ||
        (r.alasanRetur || '').toLowerCase().includes(q) ||
        (r.catatan || '').toLowerCase().includes(q)
      );
    });
  }, [returns, search, statusFilter, startDate, endDate]);

  const summary = useMemo(() => {
    const belumList = filtered.filter((r) => r.statusPenggantian === 'Belum Diganti');
    const sudahList = filtered.filter((r) => r.statusPenggantian === 'Sudah Diganti');
    return {
      totalCount: filtered.length,
      belumCount: belumList.length,
      belumZak: roundQty(belumList.reduce((s, r) => s + r.jumlahZak, 0)),
      sudahCount: sudahList.length,
      sudahZak: roundQty(sudahList.reduce((s, r) => s + r.jumlahZak, 0)),
      totalZak: roundQty(filtered.reduce((s, r) => s + r.jumlahZak, 0)),
      totalKg: roundQty(filtered.reduce((s, r) => s + r.jumlahKg, 0)),
    };
  }, [filtered]);

  const openCreateModal = () => {
    setEditingItem(null);
    setTanggalRetur(getTodayIso());
    setNamaCustomer('');
    setNoDo('');
    setKodeSku('');
    setNamaBarang('');
    setInputUnit('ZAK');
    setJumlahInput('');
    setAlasanRetur('');
    setStatusPenggantian('Belum Diganti');
    setTanggalDiganti('');
    setCatatan('');
    setErrorMsg('');
    setModalOpen(true);
  };

  const openEditModal = (item: CustomerReturnLog) => {
    setEditingItem(item);
    setTanggalRetur(item.tanggalRetur);
    setNamaCustomer(item.namaCustomer);
    setNoDo(item.noDo || '');
    setKodeSku(item.kodeSku || '');
    setNamaBarang(item.namaBarang);
    setInputUnit('ZAK');
    setJumlahInput(String(item.jumlahZak));
    setAlasanRetur(item.alasanRetur || '');
    setStatusPenggantian(item.statusPenggantian);
    setTanggalDiganti(item.tanggalDiganti || '');
    setCatatan(item.catatan || '');
    setErrorMsg('');
    setModalOpen(true);
  };

  const handleSelectOutboundRef = (outboundId: string) => {
    const found = outboundLogs.find((o) => o.id === outboundId);
    if (!found) return;
    setNoDo(found.noDo || '');
    setNamaCustomer(found.namaCustomer || '');
    setKodeSku(found.kodeSku || '');
    setNamaBarang(found.namaBarang || '');
  };

  const handleSkuSelect = (selectedCode: string) => {
    setKodeSku(selectedCode);
    const matched = skus.find((s) => s.kodeSku === selectedCode);
    if (matched) {
      setNamaBarang(matched.namaBarang);
    }
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!tanggalRetur || !namaCustomer.trim() || !namaBarang.trim() || parsedQty.zak <= 0) {
      setErrorMsg('Tanggal retur, nama customer, nama barang, dan jumlah (> 0) wajib diisi.');
      return;
    }
    if (statusPenggantian === 'Sudah Diganti' && !tanggalDiganti) {
      setErrorMsg('Tanggal diganti wajib diisi apabila status sudah diganti.');
      return;
    }

    setSaving(true);
    try {
      await saveCustomerReturn(
        {
          tanggalRetur,
          namaCustomer: namaCustomer.trim(),
          noDo: noDo.trim(),
          kodeSku: kodeSku.trim(),
          namaBarang: namaBarang.trim(),
          jumlahZak: parsedQty.zak,
          jumlahKg: parsedQty.kg,
          alasanRetur: alasanRetur.trim(),
          statusPenggantian,
          tanggalDiganti: statusPenggantian === 'Sudah Diganti' ? tanggalDiganti : '',
          catatan: catatan.trim(),
        },
        editingItem?.id,
      );
      setModalOpen(false);
      setSuccessMsg(
        editingItem
          ? 'Data retur customer berhasil diperbarui.'
          : 'Data retur customer berhasil dicatat.',
      );
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data retur.');
    } finally {
      setSaving(false);
    }
  };

  const openMarkReplaced = (item: CustomerReturnLog) => {
    setMarkReplacedItem(item);
    setReplaceDate(getTodayIso());
    setReplaceNote(item.catatan || '');
    setErrorMsg('');
  };

  const handleConfirmMarkReplaced = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markReplacedItem) return;
    if (!replaceDate) {
      setErrorMsg('Tanggal penggantian wajib diisi.');
      return;
    }
    setMarkingReplaced(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await saveCustomerReturn(
        {
          tanggalRetur: markReplacedItem.tanggalRetur,
          namaCustomer: markReplacedItem.namaCustomer,
          noDo: markReplacedItem.noDo,
          kodeSku: markReplacedItem.kodeSku,
          namaBarang: markReplacedItem.namaBarang,
          jumlahZak: markReplacedItem.jumlahZak,
          jumlahKg: markReplacedItem.jumlahKg,
          alasanRetur: markReplacedItem.alasanRetur,
          statusPenggantian: 'Sudah Diganti',
          tanggalDiganti: replaceDate,
          catatan: replaceNote.trim(),
        },
        markReplacedItem.id,
      );
      setMarkReplacedItem(null);
      setSuccessMsg('Status retur berhasil diperbarui menjadi Sudah Diganti.');
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status retur.');
    } finally {
      setMarkingReplaced(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      await removeCustomerReturn(confirmDelete.id);
      setConfirmDelete(null);
      setSuccessMsg('Data retur customer berhasil dihapus.');
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus data retur.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    const rows: Array<Array<string | number>> = filtered.map((r, idx) => [
      idx + 1,
      formatDateShort(r.tanggalRetur),
      r.namaCustomer,
      r.noDo || '-',
      r.kodeSku || '-',
      r.namaBarang,
      r.jumlahZak,
      r.jumlahKg,
      r.alasanRetur || '-',
      r.statusPenggantian,
      r.statusPenggantian === 'Sudah Diganti' && r.tanggalDiganti
        ? formatDateShort(r.tanggalDiganti)
        : '-',
      r.catatan || '-',
    ]);

    await exportExcelWorkbook(`retur-customer-${getTodayIso()}.xlsx`, [
      {
        sheetName: 'Retur Customer',
        title: 'LAPORAN RETUR BARANG CUSTOMER',
        subtitle: `Total Retur: ${filtered.length} | Belum Diganti: ${summary.belumCount} | Sudah Diganti: ${summary.sudahCount} | Dicetak: ${formatDateShort(getTodayIso())}`,
        tableName: 'TblReturCustomer',
        columns: [
          { header: 'No', align: 'center', width: 6 },
          { header: 'Tanggal Retur', align: 'center', width: 15 },
          { header: 'Customer', width: 26 },
          { header: 'No DO', width: 18 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 30 },
          { header: 'Jumlah (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Berat (Kg)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Alasan Retur', width: 26 },
          { header: 'Status Penggantian', align: 'center', width: 18 },
          { header: 'Tanggal Diganti', align: 'center', width: 16 },
          { header: 'Catatan', width: 26 },
        ],
        rows,
        totalsRow: [
          'TOTAL',
          '',
          `${filtered.length} Retur`,
          '',
          '',
          '',
          summary.totalZak,
          summary.totalKg,
          '',
          '',
          '',
          '',
        ],
      },
    ]);
  };

  const fmtNum = (n: number) => roundQty(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Retur Barang Customer</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Catat pengembalian barang dari customer beserta status penggantian{' '}
              <span className="font-semibold text-amber-800">Belum Diganti</span> atau{' '}
              <span className="font-semibold text-emerald-800">Sudah Diganti</span> dan tanggal barang retur digantinya.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300"
            >
              <Plus className="w-4 h-4" />
              Catat Retur
            </button>
          )}
        </div>
      </div>

      {/* Ringkasan KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Data Retur</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {summary.totalCount.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Sesuai filter aktif</div>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-amber-800 flex items-center justify-between">
            <span>Belum Diganti</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-900 font-mono tabular-nums">
            {summary.belumCount.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-amber-800 mt-0.5 font-mono tabular-nums">
            {fmtNum(summary.belumZak)} zak menunggu penggantian
          </div>
        </div>

        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-emerald-800 flex items-center justify-between">
            <span>Sudah Diganti</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-900 font-mono tabular-nums">
            {summary.sudahCount.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-emerald-800 mt-0.5 font-mono tabular-nums">
            {fmtNum(summary.sudahZak)} zak selesai diganti
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Volume Retur</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {fmtNum(summary.totalZak)} <span className="text-sm font-semibold">zak</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Setara {fmtNum(summary.totalKg)} kg
          </div>
        </div>
      </div>

      {errorMsg && !modalOpen && !markReplacedItem && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
          {successMsg}
        </div>
      )}

      {/* Filter & Daftar Retur */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row gap-2 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari customer, no DO, SKU, barang, alasan..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs self-start">
              {(['Semua', 'Belum Diganti', 'Sudah Diganti'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-2 font-semibold transition-colors ${
                    statusFilter === st
                      ? 'bg-[#0F3D24] text-amber-300'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-500">Dari:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-500">Sampai:</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
              />
            </div>
            {(search || statusFilter !== 'Semua' || startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('Semua');
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 text-slate-600 hover:bg-slate-50"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Belum ada data retur barang customer.
            </div>
          ) : (
            filtered.map((item) => (
              <div key={item.id} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-slate-500">
                      Retur: {formatDateShort(item.tanggalRetur)}
                    </div>
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {item.namaCustomer}
                    </div>
                    {item.noDo && (
                      <div className="text-[11px] font-mono text-slate-600">DO: {item.noDo}</div>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 border ${
                      item.statusPenggantian === 'Sudah Diganti'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {item.statusPenggantian}
                  </span>
                </div>

                <div className="text-xs text-slate-800 font-medium">
                  {item.kodeSku ? <span className="font-mono text-slate-500 mr-1.5">{item.kodeSku}</span> : null}
                  {item.namaBarang}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-emerald-900">
                    {fmtNum(item.jumlahZak)} zak ({fmtNum(item.jumlahKg)} kg)
                  </span>
                  <span className="text-slate-600 font-mono">
                    Diganti:{' '}
                    {item.statusPenggantian === 'Sudah Diganti' && item.tanggalDiganti
                      ? formatDateShort(item.tanggalDiganti)
                      : 'Belum diganti'}
                  </span>
                </div>

                {(item.alasanRetur || item.catatan) && (
                  <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2">
                    {item.alasanRetur && <div>Alasan: {item.alasanRetur}</div>}
                    {item.catatan && <div className="text-slate-500">Catatan: {item.catatan}</div>}
                  </div>
                )}

                {canManage && (
                  <div className="flex items-center justify-end gap-2 pt-1">
                    {item.statusPenggantian === 'Belum Diganti' && (
                      <button
                        type="button"
                        onClick={() => openMarkReplaced(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-emerald-700 text-white"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Tandai Diganti
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-red-50 text-red-700 border border-red-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Hapus
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block max-h-[540px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
              <tr className="text-left text-slate-600">
                <th className="py-2.5 px-3 font-semibold w-10">No</th>
                <th className="py-2.5 px-3 font-semibold">Tgl Retur</th>
                <th className="py-2.5 px-3 font-semibold">Customer &amp; No DO</th>
                <th className="py-2.5 px-3 font-semibold">Barang / SKU</th>
                <th className="py-2.5 px-3 font-semibold text-right">Jumlah</th>
                <th className="py-2.5 px-3 font-semibold">Alasan &amp; Catatan</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold">Tanggal Diganti</th>
                {canManage && <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 9 : 8} className="py-8 text-center text-slate-500">
                    Belum ada data retur barang customer.
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {formatDateShort(item.tanggalRetur)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{item.namaCustomer}</div>
                      {item.noDo && (
                        <div className="text-[11px] font-mono text-slate-500">DO: {item.noDo}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{item.namaBarang}</div>
                      {item.kodeSku && (
                        <div className="text-[11px] font-mono text-slate-500">{item.kodeSku}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-bold text-emerald-900">{fmtNum(item.jumlahZak)} zak</div>
                      <div className="text-[11px] text-slate-500">{fmtNum(item.jumlahKg)} kg</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-[220px]">
                      <div className="text-slate-800">{item.alasanRetur || '-'}</div>
                      {item.catatan && (
                        <div className="text-[11px] text-slate-500 truncate" title={item.catatan}>
                          {item.catatan}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] border ${
                          item.statusPenggantian === 'Sudah Diganti'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {item.statusPenggantian}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {item.statusPenggantian === 'Sudah Diganti' && item.tanggalDiganti ? (
                        <span className="font-semibold text-emerald-800">
                          {formatDateShort(item.tanggalDiganti)}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    {canManage && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {item.statusPenggantian === 'Belum Diganti' && (
                            <button
                              type="button"
                              onClick={() => openMarkReplaced(item)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
                              title="Tandai Sudah Diganti"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Diganti
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-1.5 rounded hover:bg-amber-50 text-amber-700"
                            title="Edit Retur"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(item)}
                            className="p-1.5 rounded hover:bg-red-50 text-red-700"
                            title="Hapus Retur"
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

      {/* Modal Tambah / Edit Retur */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="text-sm font-bold text-slate-900">
                {editingItem ? 'Edit Data Retur Customer' : 'Catat Retur Barang Customer'}
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="p-4 space-y-3 overflow-y-auto">
              {errorMsg && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                  {errorMsg}
                </div>
              )}

              {!editingItem && recentOutboundChoices.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Ambil Referensi dari Data Barang Keluar (Opsional)
                  </label>
                  <select
                    defaultValue=""
                    onChange={(e) => handleSelectOutboundRef(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- Pilih DO Barang Keluar untuk isi otomatis --</option>
                    {recentOutboundChoices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {formatDateShort(o.tanggalKeluar)} · {o.noDo || '-'} · {o.namaCustomer} ·{' '}
                        {o.namaBarang} ({o.jumlahZak} zak)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Retur
                  </label>
                  <input
                    type="date"
                    value={tanggalRetur}
                    onChange={(e) => setTanggalRetur(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No DO (Opsional)
                  </label>
                  <input
                    type="text"
                    value={noDo}
                    onChange={(e) => setNoDo(e.target.value)}
                    placeholder="Contoh: HBS2603103-06"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Customer
                </label>
                <input
                  type="text"
                  list="retur-customer-list"
                  value={namaCustomer}
                  onChange={(e) => setNamaCustomer(e.target.value)}
                  placeholder="Pilih atau ketik nama customer..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
                <datalist id="retur-customer-list">
                  {customerOptions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode SKU (Pilih / Opsional)
                  </label>
                  <select
                    value={skus.some((s) => s.kodeSku === kodeSku) ? kodeSku : ''}
                    onChange={(e) => handleSkuSelect(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- Pilih dari Master SKU --</option>
                    {skus.map((s) => (
                      <option key={s.id} value={s.kodeSku}>
                        {s.kodeSku} — {s.namaBarang}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Barang
                  </label>
                  <input
                    type="text"
                    value={namaBarang}
                    onChange={(e) => setNamaBarang(e.target.value)}
                    placeholder="Nama barang yang diretur..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Jumlah Retur ({inputUnit === 'ZAK' ? 'Zak' : 'Kg'})
                  </label>
                  <div className="inline-flex rounded border border-slate-300 overflow-hidden text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        if (inputUnit === 'KG' && parsedQty.zak > 0) {
                          setJumlahInput(String(parsedQty.zak));
                        }
                        setInputUnit('ZAK');
                      }}
                      className={`px-2 py-0.5 font-semibold ${
                        inputUnit === 'ZAK'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-50 text-slate-600'
                      }`}
                    >
                      Zak
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (inputUnit === 'ZAK' && parsedQty.kg > 0) {
                          setJumlahInput(String(parsedQty.kg));
                        }
                        setInputUnit('KG');
                      }}
                      className={`px-2 py-0.5 font-semibold ${
                        inputUnit === 'KG'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-50 text-slate-600'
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
                  value={jumlahInput}
                  onChange={(e) => setJumlahInput(e.target.value)}
                  placeholder={inputUnit === 'ZAK' ? 'Contoh: 10' : 'Contoh: 250'}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  required
                />
                {parsedQty.zak > 0 && (
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    {inputUnit === 'KG'
                      ? `= ${fmtNum(parsedQty.zak)} zak`
                      : `= ${fmtNum(parsedQty.kg)} kg`}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Alasan Retur
                </label>
                <input
                  type="text"
                  list="retur-alasan-list"
                  value={alasanRetur}
                  onChange={(e) => setAlasanRetur(e.target.value)}
                  placeholder="Contoh: Kemasan sobek, Salah kirim SKU, Barang rusak..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <datalist id="retur-alasan-list">
                  <option value="Kemasan sobek / bocor" />
                  <option value="Salah kirim SKU / grade" />
                  <option value="Barang basah / terkontaminasi" />
                  <option value="Kualitas tidak sesuai" />
                </datalist>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Penggantian
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStatusPenggantian('Belum Diganti');
                        setTanggalDiganti('');
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        statusPenggantian === 'Belum Diganti'
                          ? 'bg-amber-50 border-amber-400 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Belum Diganti
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusPenggantian('Sudah Diganti');
                        if (!tanggalDiganti) setTanggalDiganti(getTodayIso());
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        statusPenggantian === 'Sudah Diganti'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Sudah Diganti
                    </button>
                  </div>
                </div>

                {statusPenggantian === 'Sudah Diganti' && (
                  <div>
                    <label className="block text-xs font-semibold text-emerald-800 mb-1">
                      Tanggal Barang Retur Diganti
                    </label>
                    <input
                      type="date"
                      value={tanggalDiganti}
                      onChange={(e) => setTanggalDiganti(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-emerald-300 rounded-lg font-mono bg-emerald-50/40"
                      required
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Tambahan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Keterangan penggantian, no mobil pengganti, dll..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Simpan Retur'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tandai Sudah Diganti */}
      {markReplacedItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">Konfirmasi Penggantian Retur</div>
              <button
                type="button"
                onClick={() => setMarkReplacedItem(null)}
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmMarkReplaced} className="p-4 space-y-3">
              {errorMsg && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                  {errorMsg}
                </div>
              )}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="font-bold text-slate-900">{markReplacedItem.namaCustomer}</div>
                <div className="text-slate-700">
                  {markReplacedItem.namaBarang} ·{' '}
                  <span className="font-mono font-semibold">
                    {fmtNum(markReplacedItem.jumlahZak)} zak
                  </span>
                </div>
                <div className="text-slate-500 font-mono">
                  Tanggal Retur: {formatDateShort(markReplacedItem.tanggalRetur)}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kapan Barang Retur Diganti?
                </label>
                <input
                  type="date"
                  value={replaceDate}
                  onChange={(e) => setReplaceDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Penggantian (Opsional)
                </label>
                <input
                  type="text"
                  value={replaceNote}
                  onChange={(e) => setReplaceNote(e.target.value)}
                  placeholder="Contoh: Diganti lewat DO pengiriman hari ini..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMarkReplacedItem(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={markingReplaced}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {markingReplaced ? 'Menyimpan...' : 'Simpan Sudah Diganti'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Hapus */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-sm p-5 space-y-3 shadow-xl">
            <div className="text-sm font-bold text-slate-900">Hapus Data Retur Customer?</div>
            <p className="text-xs text-slate-600">
              Data retur dari <span className="font-semibold">{confirmDelete.namaCustomer}</span> (
              {confirmDelete.namaBarang} · {fmtNum(confirmDelete.jumlahZak)} zak) tanggal{' '}
              {formatDateShort(confirmDelete.tanggalRetur)} akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-60"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
