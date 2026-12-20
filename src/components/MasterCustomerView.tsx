import React, { useMemo, useState } from 'react';
import {
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { roundQty } from '../lib/lotUtils';
import {
  removeCustomer,
  saveCustomer,
  syncCustomersFromOutbound,
} from '../services/wmsService';
import { MasterCustomer, OutboundLog } from '../types/wms';

interface MasterCustomerViewProps {
  uid: string;
  customers: MasterCustomer[];
  outboundLogs: OutboundLog[];
  onReload: () => Promise<void>;
}

interface CustomerRow extends MasterCustomer {
  totalDo: number;
  totalZak: number;
  lastTanggal: string;
}

export const MasterCustomerView: React.FC<MasterCustomerViewProps> = ({
  uid,
  customers,
  outboundLogs,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterCustomer | null>(null);
  const [namaCustomer, setNamaCustomer] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<MasterCustomer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const outboundStats = useMemo(() => {
    const map = new Map<
      string,
      { displayName: string; doKeys: Set<string>; totalZak: number; lastTanggal: string }
    >();
    for (const log of outboundLogs) {
      const clean = (log.namaCustomer || '').trim();
      if (!clean || clean === '-') continue;
      const key = clean.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          displayName: clean,
          doKeys: new Set<string>(),
          totalZak: 0,
          lastTanggal: log.tanggalKeluar || '',
        };
        map.set(key, entry);
      }
      entry.doKeys.add(log.loadScheduleId || `${log.noDo}::${log.tanggalKeluar}`);
      entry.totalZak = roundQty(entry.totalZak + (Number(log.jumlahZak) || 0));
      if (log.tanggalKeluar && log.tanggalKeluar > entry.lastTanggal) {
        entry.lastTanggal = log.tanggalKeluar;
      }
    }
    return map;
  }, [outboundLogs]);

  const unlinkedOutboundCount = useMemo(() => {
    const existingKeys = new Set(
      customers.map((c) => c.namaCustomer.trim().toLowerCase()),
    );
    let count = 0;
    for (const key of outboundStats.keys()) {
      if (!existingKeys.has(key)) count++;
    }
    return count;
  }, [customers, outboundStats]);

  const rows = useMemo<CustomerRow[]>(() => {
    return customers
      .map((c) => {
        const stat = outboundStats.get(c.namaCustomer.trim().toLowerCase());
        return {
          ...c,
          totalDo: stat ? stat.doKeys.size : 0,
          totalZak: stat ? stat.totalZak : 0,
          lastTanggal: stat ? stat.lastTanggal : '',
        };
      })
      .sort((a, b) => a.namaCustomer.localeCompare(b.namaCustomer));
  }, [customers, outboundStats]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return rows;
    return rows.filter(
      (c) =>
        c.namaCustomer.toLowerCase().includes(q) ||
        (c.catatan || '').toLowerCase().includes(q) ||
        (c.sumber || '').toLowerCase().includes(q),
    );
  }, [rows, search]);

  const metrics = useMemo(() => {
    const fromOutbound = rows.filter((r) => r.sumber === 'Barang Keluar' || r.totalDo > 0).length;
    const manualOnly = Math.max(0, rows.length - fromOutbound);
    return {
      total: rows.length,
      fromOutbound,
      manualOnly,
    };
  }, [rows]);

  const openCreate = () => {
    setEditing(null);
    setNamaCustomer('');
    setCatatan('');
    setErrorMsg('');
    setSuccessMsg('');
    setModalOpen(true);
  };

  const openEdit = (item: MasterCustomer) => {
    setEditing(item);
    setNamaCustomer(item.namaCustomer);
    setCatatan(item.catatan || '');
    setErrorMsg('');
    setSuccessMsg('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = namaCustomer.trim();
    if (!clean) {
      setErrorMsg('Nama customer wajib diisi.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await saveCustomer(
        uid,
        {
          namaCustomer: clean,
          catatan: catatan.trim(),
        },
        editing?.id,
      );
      await onReload();
      setModalOpen(false);
      setSuccessMsg(
        editing
          ? `Nama customer "${clean}" berhasil diperbarui.`
          : `Customer "${clean}" berhasil ditambahkan ke Master Customer.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await removeCustomer(confirmDelete.id);
      const removedName = confirmDelete.namaCustomer;
      setConfirmDelete(null);
      await onReload();
      setSuccessMsg(`Customer "${removedName}" dihapus dari Master Customer.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus customer.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSyncOutbound = async () => {
    setSyncing(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await syncCustomersFromOutbound();
      await onReload();
      setSuccessMsg('Data nama customer berhasil ditarik dan disinkronkan dari Barang Keluar.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menarik data customer dari Barang Keluar.');
    } finally {
      setSyncing(false);
    }
  };

  const exportExcel = async () => {
    const today = new Date().toISOString().slice(0, 10);
    await exportExcelWorkbook(`master-customer-${today}.xlsx`, [
      {
        sheetName: 'Master Customer',
        title: 'MASTER DATA NAMA CUSTOMER',
        subtitle: `Sumber Barang Keluar & Input Manual | Dicetak: ${formatDateShort(today)}`,
        tableName: 'TblMasterCustomer',
        columns: [
          { header: 'No', align: 'center', width: 8 },
          { header: 'Nama Customer', width: 34 },
          { header: 'Sumber Data', align: 'center', width: 16 },
          { header: 'Total DO Keluar', align: 'right', numFmt: '#,##0', width: 16 },
          { header: 'Total Kirim (Zak)', align: 'right', numFmt: '#,##0.##', width: 18 },
          { header: 'Kirim Terakhir', align: 'center', width: 15 },
          { header: 'Catatan', width: 30 },
        ],
        rows: filtered.map((r, idx) => [
          idx + 1,
          r.namaCustomer,
          r.sumber || (r.totalDo > 0 ? 'Barang Keluar' : 'Manual'),
          r.totalDo,
          r.totalZak,
          r.lastTanggal ? formatDateShort(r.lastTanggal) : '-',
          r.catatan || '-',
        ]),
        totalsRow: [
          'TOTAL',
          `${filtered.length} Customer`,
          '',
          filtered.reduce((s, r) => s + r.totalDo, 0),
          roundQty(filtered.reduce((s, r) => s + r.totalZak, 0)),
          '',
          '',
        ],
      },
    ]);
  };

  return (
    <div className="space-y-4">
      {/* Ringkasan */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Master Customer</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.total.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Tersedia otomatis saat buat Jadwal Muat</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Dari Data Barang Keluar</div>
          <div className="mt-1 text-2xl font-bold text-emerald-800 font-mono tabular-nums">
            {metrics.fromOutbound.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Customer aktif dengan riwayat pengiriman</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Input Manual</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.manualOnly.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Ditambahkan manual oleh Admin / Pimpinan</div>
        </div>
      </div>

      {/* Alert Banner */}
      {errorMsg && !modalOpen && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Toolbar Pencarian & Aksi */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama customer atau catatan..."
            className="pl-9 pr-8 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSyncOutbound()}
            disabled={syncing}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${syncing ? 'animate-spin' : ''}`} />
            Tarik dari Barang Keluar
            {unlinkedOutboundCount > 0 && (
              <span className="font-mono tabular-nums text-emerald-800">({unlinkedOutboundCount})</span>
            )}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Tambah Customer
          </button>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            {rows.length === 0
              ? 'Belum ada data Master Customer. Klik "Tarik dari Barang Keluar" atau "Tambah Customer".'
              : 'Tidak ada nama customer yang cocok dengan pencarian.'}
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900">{item.namaCustomer}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {item.sumber || (item.totalDo > 0 ? 'Barang Keluar' : 'Manual')} ·{' '}
                    <span className="font-mono tabular-nums">{item.totalDo} DO</span> ·{' '}
                    <span className="font-mono tabular-nums">
                      {item.totalZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak
                    </span>
                  </div>
                </div>
              </div>
              {item.catatan && <div className="text-xs text-slate-600">{item.catatan}</div>}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => openEdit(item)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-700"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(item)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200 sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4 font-semibold w-14">No</th>
                <th className="py-3 px-4 font-semibold">Nama Customer</th>
                <th className="py-3 px-4 font-semibold">Sumber</th>
                <th className="py-3 px-4 font-semibold text-right">Total DO</th>
                <th className="py-3 px-4 font-semibold text-right">Total Keluar (Zak)</th>
                <th className="py-3 px-4 font-semibold">Kirim Terakhir</th>
                <th className="py-3 px-4 font-semibold">Catatan</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    {rows.length === 0
                      ? 'Belum ada data Master Customer. Klik "Tarik dari Barang Keluar" atau "Tambah Customer".'
                      : 'Tidak ada nama customer yang cocok dengan pencarian.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{item.namaCustomer}</td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {item.sumber || (item.totalDo > 0 ? 'Barang Keluar' : 'Manual')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {item.totalDo.toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-900">
                      {item.totalZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.lastTanggal ? formatDateShort(item.lastTanggal) : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">
                      {item.catatan || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700 transition-colors"
                          title="Edit Customer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(item)}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700 transition-colors"
                          title="Hapus Customer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Edit Customer Manual */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editing ? 'Edit Master Customer' : 'Tambah Customer Manual'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Customer</label>
                <input
                  type="text"
                  value={namaCustomer}
                  onChange={(e) => setNamaCustomer(e.target.value)}
                  maxLength={120}
                  placeholder="Contoh: PT Maju Sentosa"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan / Alamat (Opsional)
                </label>
                <input
                  type="text"
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  maxLength={200}
                  placeholder="Contoh: Kawasan Industri Semarang / PIC pembelian"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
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
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">Hapus Customer</h3>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="p-1 rounded text-red-100 hover:bg-red-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                Hapus <span className="font-bold text-slate-900">{confirmDelete.namaCustomer}</span> dari
                daftar Master Customer? Data transaksi Barang Keluar yang sudah ada tidak akan terhapus.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  disabled={deleting}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-700 hover:bg-red-800 text-white disabled:opacity-60"
                >
                  {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
