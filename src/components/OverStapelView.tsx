import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { exportExcelWorkbook } from '../lib/excelExport';
import { formatDateShort } from '../lib/dateUtils';
import { roundQty } from '../lib/lotUtils';
import { removeOverStapelLog, saveOverStapelLog } from '../services/wmsService';
import {
  KG_PER_ZAK,
  MasterSku,
  OverStapelLog,
  TARIF_PEMBAYARAN_PER_ZAK,
} from '../types/wms';

interface OverStapelViewProps {
  logs: OverStapelLog[];
  skus: MasterSku[];
  canManage: boolean;
  onReload: () => Promise<void>;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export const OverStapelView: React.FC<OverStapelViewProps> = ({
  logs,
  skus,
  canManage,
  onReload,
}) => {
  const [tanggal, setTanggal] = useState(getTodayIso());
  const [namaBarang, setNamaBarang] = useState('');
  const [inputUnit, setInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [jumlahInput, setJumlahInput] = useState<string>('');
  const [catatan, setCatatan] = useState('');

  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modal edit
  const [editing, setEditing] = useState<OverStapelLog | null>(null);
  const [editTanggal, setEditTanggal] = useState('');
  const [editNamaBarang, setEditNamaBarang] = useState('');
  const [editInputUnit, setEditInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [editJumlahInput, setEditJumlahInput] = useState<string>('');
  const [editCatatan, setEditCatatan] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Modal hapus
  const [confirmDelete, setConfirmDelete] = useState<OverStapelLog | null>(null);
  const [deleting, setDeleting] = useState(false);

  const itemSuggestions = useMemo(() => {
    const set = new Set<string>();
    skus.forEach((s) => {
      if (s.namaBarang.trim()) set.add(s.namaBarang.trim());
    });
    logs.forEach((l) => {
      if (l.namaBarang.trim()) set.add(l.namaBarang.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [skus, logs]);

  const parsedJumlahZak = useMemo(() => {
    const num = Number(jumlahInput);
    if (Number.isNaN(num) || num <= 0) return 0;
    return inputUnit === 'KG' ? roundQty(num / KG_PER_ZAK) : roundQty(num);
  }, [jumlahInput, inputUnit]);

  const parsedEditJumlahZak = useMemo(() => {
    const num = Number(editJumlahInput);
    if (Number.isNaN(num) || num <= 0) return 0;
    return editInputUnit === 'KG' ? roundQty(num / KG_PER_ZAK) : roundQty(num);
  }, [editJumlahInput, editInputUnit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (startDate && item.tanggal < startDate) return false;
      if (endDate && item.tanggal > endDate) return false;
      if (!q) return true;
      return (
        item.namaBarang.toLowerCase().includes(q) ||
        (item.catatan || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, startDate, endDate]);

  const summary = useMemo(() => {
    const totalZak = roundQty(filtered.reduce((s, r) => s + r.jumlahZak, 0));
    const totalKg = roundQty(totalZak * KG_PER_ZAK);
    const totalBiaya = Math.round(totalZak * TARIF_PEMBAYARAN_PER_ZAK);
    return {
      count: filtered.length,
      totalZak,
      totalKg,
      totalBiaya,
    };
  }, [filtered]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!tanggal || !namaBarang.trim() || parsedJumlahZak <= 0) {
      setErrorMsg('Tanggal, Nama Barang, dan Jumlah Zak (> 0) wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await saveOverStapelLog({
        tanggal,
        namaBarang: namaBarang.trim(),
        jumlahZak: parsedJumlahZak,
        catatan: catatan.trim(),
      });
      setNamaBarang('');
      setJumlahInput('');
      setCatatan('');
      setSuccessMsg('Data Over Stapel tersimpan dan otomatis masuk ke tagihan Bukit.');
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data Over Stapel.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (item: OverStapelLog) => {
    setEditing(item);
    setEditTanggal(item.tanggal);
    setEditNamaBarang(item.namaBarang);
    setEditInputUnit('ZAK');
    setEditJumlahInput(String(item.jumlahZak));
    setEditCatatan(item.catatan || '');
    setErrorMsg('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setErrorMsg('');
    if (!editTanggal || !editNamaBarang.trim() || parsedEditJumlahZak <= 0) {
      setErrorMsg('Tanggal, Nama Barang, dan Jumlah Zak (> 0) wajib diisi.');
      return;
    }
    setEditSaving(true);
    try {
      await saveOverStapelLog(
        {
          tanggal: editTanggal,
          namaBarang: editNamaBarang.trim(),
          jumlahZak: parsedEditJumlahZak,
          catatan: editCatatan.trim(),
        },
        editing.id,
      );
      setEditing(null);
      setSuccessMsg('Data Over Stapel berhasil diperbarui.');
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui data Over Stapel.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      await removeOverStapelLog(confirmDelete.id);
      setConfirmDelete(null);
      setSuccessMsg('Data Over Stapel berhasil dihapus.');
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus data Over Stapel.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    const rows: Array<Array<string | number>> = filtered.map((r, idx) => [
      idx + 1,
      formatDateShort(r.tanggal),
      r.namaBarang,
      r.jumlahZak,
      roundQty(r.jumlahZak * KG_PER_ZAK),
      'Bukit',
      Math.round(r.jumlahZak * TARIF_PEMBAYARAN_PER_ZAK),
      r.catatan || '-',
    ]);
    await exportExcelWorkbook(`over-stapel-${getTodayIso()}.xlsx`, [
      {
        sheetName: 'Over Stapel',
        title: 'LAPORAN OVER STAPEL GUDANG (TAGIHAN BUKIT)',
        subtitle: `Total Data: ${filtered.length} | Dicetak: ${formatDateShort(getTodayIso())}`,
        tableName: 'TblOverStapel',
        columns: [
          { header: 'No', align: 'center', width: 6 },
          { header: 'Tanggal', align: 'center', width: 14 },
          { header: 'Nama Barang', width: 32 },
          { header: 'Jumlah Zak', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Berat (Kg)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Bagian Tagihan', align: 'center', width: 16 },
          { header: 'Biaya (Rp 130/Zak)', align: 'right', numFmt: '#,##0', width: 20 },
          { header: 'Catatan', width: 30 },
        ],
        rows,
        totalsRow: [
          'TOTAL',
          '',
          `${filtered.length} Entri`,
          summary.totalZak,
          summary.totalKg,
          'Bukit',
          summary.totalBiaya,
          '',
        ],
      },
    ]);
  };

  const fmtNum = (n: number) => roundQty(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });

  return (
    <div className="space-y-4">
      {/* Header & Info Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Over Stapel Barang (Bagian Bukit)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Catat kegiatan over stapel harian (tanggal, nama barang, jumlah zak). Setiap data otomatis masuk ke
              rincian biaya penagihan <span className="font-semibold text-emerald-800">Bagian Bukit</span> (Rp{' '}
              {TARIF_PEMBAYARAN_PER_ZAK}/zak) tanpa mengubah stok FIFO.
            </p>
          </div>
        </div>
      </div>

      {/* Ringkasan KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Entri Over Stapel</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {summary.count.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Sesuai filter tanggal &amp; pencarian</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Jumlah Over Stapel</div>
          <div className="mt-1 text-2xl font-bold text-emerald-900 font-mono tabular-nums">
            {fmtNum(summary.totalZak)} <span className="text-sm font-semibold">zak</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Setara {fmtNum(summary.totalKg)} kg
          </div>
        </div>
        <div className="bg-emerald-900 text-white rounded-xl p-4">
          <div className="text-xs font-medium text-emerald-200">Nilai Tagihan Bukit (Rp {TARIF_PEMBAYARAN_PER_ZAK}/zak)</div>
          <div className="mt-1 text-2xl font-bold text-amber-300 font-mono tabular-nums">
            Rp {summary.totalBiaya.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-emerald-200 mt-0.5">Otomatis digabung di menu Pembayaran</div>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
          {successMsg}
        </div>
      )}

      {/* Form Input Over Stapel */}
      {canManage && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
        >
          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-emerald-700" />
            Tambah Data Over Stapel
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
              <input
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                required
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
              <input
                type="text"
                list="over-stapel-items"
                value={namaBarang}
                onChange={(e) => setNamaBarang(e.target.value)}
                placeholder="Pilih atau ketik nama barang..."
                maxLength={120}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                required
              />
              <datalist id="over-stapel-items">
                {itemSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  Jumlah ({inputUnit === 'ZAK' ? 'Zak' : 'Kg'})
                </label>
                <div className="inline-flex rounded border border-slate-300 overflow-hidden text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (inputUnit === 'KG' && parsedJumlahZak > 0) {
                        setJumlahInput(String(parsedJumlahZak));
                      }
                      setInputUnit('ZAK');
                    }}
                    className={`px-1.5 py-0.5 font-semibold ${
                      inputUnit === 'ZAK' ? 'bg-emerald-700 text-white' : 'bg-slate-50 text-slate-600'
                    }`}
                  >
                    Zak
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (inputUnit === 'ZAK' && parsedJumlahZak > 0) {
                        setJumlahInput(String(roundQty(parsedJumlahZak * KG_PER_ZAK)));
                      }
                      setInputUnit('KG');
                    }}
                    className={`px-1.5 py-0.5 font-semibold ${
                      inputUnit === 'KG' ? 'bg-emerald-700 text-white' : 'bg-slate-50 text-slate-600'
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
                placeholder={inputUnit === 'ZAK' ? 'Contoh: 50' : 'Contoh: 1250'}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                required
              />
              {parsedJumlahZak > 0 && (
                <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                  {inputUnit === 'KG'
                    ? `= ${fmtNum(parsedJumlahZak)} zak`
                    : `= ${fmtNum(parsedJumlahZak * KG_PER_ZAK)} kg`}
                </div>
              )}
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan (Opsional)</label>
              <input
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                maxLength={200}
                placeholder="Keterangan tambahan..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Data Over Stapel'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Daftar Over Stapel */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama barang atau catatan..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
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
            {(search || startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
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
              Belum ada data Over Stapel.
            </div>
          ) : (
            filtered.map((item) => (
              <div key={item.id} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-slate-500">{formatDateShort(item.tanggal)}</div>
                    <div className="text-sm font-semibold text-slate-900">{item.namaBarang}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold font-mono tabular-nums text-emerald-900">
                      {fmtNum(item.jumlahZak)} zak
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Rp {Math.round(item.jumlahZak * TARIF_PEMBAYARAN_PER_ZAK).toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>
                {item.catatan && <div className="text-xs text-slate-600">{item.catatan}</div>}
                {canManage && (
                  <div className="flex items-center justify-end gap-2 pt-1">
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
                <th className="py-2.5 px-3 font-semibold w-12">No</th>
                <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                <th className="py-2.5 px-3 font-semibold">Nama Barang</th>
                <th className="py-2.5 px-3 font-semibold text-right">Jumlah Zak</th>
                <th className="py-2.5 px-3 font-semibold text-right">Berat (Kg)</th>
                <th className="py-2.5 px-3 font-semibold">Masuk Tagihan</th>
                <th className="py-2.5 px-3 font-semibold text-right">Biaya (Rp {TARIF_PEMBAYARAN_PER_ZAK}/zak)</th>
                <th className="py-2.5 px-3 font-semibold">Catatan</th>
                {canManage && <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 9 : 8} className="py-8 text-center text-slate-500">
                    Belum ada data Over Stapel.
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {formatDateShort(item.tanggal)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{item.namaBarang}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-900">
                      {fmtNum(item.jumlahZak)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {fmtNum(item.jumlahZak * KG_PER_ZAK)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold text-[11px]">
                        Bukit
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                      Rp {Math.round(item.jumlahZak * TARIF_PEMBAYARAN_PER_ZAK).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{item.catatan || '-'}</td>
                    {canManage && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-1.5 rounded hover:bg-amber-50 text-amber-700"
                            title="Edit Over Stapel"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(item)}
                            className="p-1.5 rounded hover:bg-red-50 text-red-700"
                            title="Hapus Over Stapel"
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

      {/* Modal Edit */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">Edit Data Over Stapel</div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                <input
                  type="date"
                  value={editTanggal}
                  onChange={(e) => setEditTanggal(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
                <input
                  type="text"
                  list="over-stapel-items"
                  value={editNamaBarang}
                  onChange={(e) => setEditNamaBarang(e.target.value)}
                  maxLength={120}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Jumlah ({editInputUnit === 'ZAK' ? 'Zak' : 'Kg'})
                  </label>
                  <div className="inline-flex rounded border border-slate-300 overflow-hidden text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        if (editInputUnit === 'KG' && parsedEditJumlahZak > 0) {
                          setEditJumlahInput(String(parsedEditJumlahZak));
                        }
                        setEditInputUnit('ZAK');
                      }}
                      className={`px-2 py-0.5 font-semibold ${
                        editInputUnit === 'ZAK' ? 'bg-emerald-700 text-white' : 'bg-slate-50 text-slate-600'
                      }`}
                    >
                      Zak
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editInputUnit === 'ZAK' && parsedEditJumlahZak > 0) {
                          setEditJumlahInput(String(roundQty(parsedEditJumlahZak * KG_PER_ZAK)));
                        }
                        setEditInputUnit('KG');
                      }}
                      className={`px-2 py-0.5 font-semibold ${
                        editInputUnit === 'KG' ? 'bg-emerald-700 text-white' : 'bg-slate-50 text-slate-600'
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
                  value={editJumlahInput}
                  onChange={(e) => setEditJumlahInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  required
                />
                {parsedEditJumlahZak > 0 && (
                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                    {editInputUnit === 'KG'
                      ? `= ${fmtNum(parsedEditJumlahZak)} zak`
                      : `= ${fmtNum(parsedEditJumlahZak * KG_PER_ZAK)} kg`}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  maxLength={200}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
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
            <div className="text-sm font-bold text-slate-900">Hapus Data Over Stapel?</div>
            <p className="text-xs text-slate-600">
              Data <span className="font-semibold">{confirmDelete.namaBarang}</span> ({fmtNum(confirmDelete.jumlahZak)} zak)
              tanggal {formatDateShort(confirmDelete.tanggal)} akan dihapus dan tidak lagi masuk penagihan Bukit.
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
