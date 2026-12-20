import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { createSkuLabel, PrintableLabel } from '../lib/barcodeUtils';
import { removeSku, saveSku } from '../services/wmsService';
import { MasterSku } from '../types/wms';
import { LabelPrintModal } from './LabelPrintModal';

interface MasterSkuViewProps {
  uid: string;
  skus: MasterSku[];
  onReload: () => Promise<void>;
}

export const MasterSkuView: React.FC<MasterSkuViewProps> = ({ uid, skus, onReload }) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterSku | null>(null);
  const [kodeSku, setKodeSku] = useState('');
  const [namaBarang, setNamaBarang] = useState('');
  const [grade, setGrade] = useState('');
  const [asalPemasok, setAsalPemasok] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [printLabels, setPrintLabels] = useState<PrintableLabel[]>([]);
  const [printTitle, setPrintTitle] = useState('Cetak Label SKU');
  const [printOpen, setPrintOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return skus;
    return skus.filter(
      (s) =>
        s.kodeSku.toLowerCase().includes(q) ||
        s.namaBarang.toLowerCase().includes(q) ||
        s.grade.toLowerCase().includes(q) ||
        s.asalPemasok.toLowerCase().includes(q),
    );
  }, [skus, search]);

  const openCreate = () => {
    setEditing(null);
    setKodeSku('');
    setNamaBarang('');
    setGrade('');
    setAsalPemasok('');
    setErrorMsg('');
    setModalOpen(true);
  };

  const openEdit = (item: MasterSku) => {
    setEditing(item);
    setKodeSku(item.kodeSku);
    setNamaBarang(item.namaBarang);
    setGrade(item.grade);
    setAsalPemasok(item.asalPemasok);
    setErrorMsg('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kodeSku.trim() || !namaBarang.trim() || !grade.trim() || !asalPemasok.trim()) {
      setErrorMsg('Semua kolom Master SKU wajib diisi.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await saveSku(
        uid,
        {
          kodeSku: kodeSku.trim(),
          namaBarang: namaBarang.trim(),
          grade: grade.trim(),
          asalPemasok: asalPemasok.trim(),
        },
        editing?.id,
      );
      await onReload();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan SKU.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: MasterSku) => {
    setSaving(true);
    try {
      await removeSku(item.id);
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode SKU, nama barang, grade, pemasok..."
            className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
          />
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => {
              setPrintLabels(filtered.map((s) => createSkuLabel(s)));
              setPrintTitle(`Cetak Label SKU (${filtered.length} barang)`);
              setPrintOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-emerald-700 bg-[#0F3D24] text-amber-300 hover:bg-emerald-900 disabled:opacity-45 whitespace-nowrap flex-1 sm:flex-none"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Label</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors whitespace-nowrap flex-1 sm:flex-none"
          >
            <Plus className="w-4 h-4" />
            Tambah Master SKU
          </button>
        </div>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            Belum ada data Master SKU. Klik "Tambah Master SKU" untuk menambahkan.
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-bold text-emerald-900">{item.kodeSku}</div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">{item.namaBarang}</div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[11px] font-medium shrink-0">
                  {item.grade}
                </span>
              </div>
              <div className="text-[11px] text-slate-600">Pemasok: {item.asalPemasok}</div>
              <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setPrintLabels([createSkuLabel(item)]);
                    setPrintTitle(`Label SKU ${item.kodeSku}`);
                    setPrintOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-emerald-800 hover:bg-emerald-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Label
                </button>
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
                  onClick={() => void handleDelete(item)}
                  disabled={saving}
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

      {/* Desktop Table (PC) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">No</th>
                <th className="py-3 px-4 font-semibold">Kode SKU</th>
                <th className="py-3 px-4 font-semibold">Nama Barang</th>
                <th className="py-3 px-4 font-semibold">Grade</th>
                <th className="py-3 px-4 font-semibold">Asal Pemasok</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Belum ada data Master SKU. Klik "Tambah Master SKU" untuk menambahkan.
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-emerald-900">{item.kodeSku}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{item.namaBarang}</td>
                    <td className="py-2.5 px-4 text-slate-700">{item.grade}</td>
                    <td className="py-2.5 px-4 text-slate-700">{item.asalPemasok}</td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPrintLabels([createSkuLabel(item)]);
                            setPrintTitle(`Label SKU ${item.kodeSku}`);
                            setPrintOpen(true);
                          }}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-emerald-50 hover:text-emerald-800 transition-colors"
                          title="Cetak Label Barcode/QR SKU"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700 transition-colors"
                          title="Edit SKU"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          disabled={saving}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700 transition-colors"
                          title="Hapus SKU"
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editing ? 'Edit Master SKU' : 'Tambah Master SKU Baru'}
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode SKU</label>
                <input
                  type="text"
                  value={kodeSku}
                  onChange={(e) => setKodeSku(e.target.value)}
                  maxLength={40}
                  placeholder="Contoh: SKU-PP-HI10"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
                <input
                  type="text"
                  value={namaBarang}
                  onChange={(e) => setNamaBarang(e.target.value)}
                  maxLength={120}
                  placeholder="Contoh: Polipropilena Homopolimer HI10"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Grade</label>
                <input
                  type="text"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  maxLength={40}
                  placeholder="Contoh: Prime A / Standard / Grade B"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Asal Pemasok</label>
                <input
                  type="text"
                  value={asalPemasok}
                  onChange={(e) => setAsalPemasok(e.target.value)}
                  maxLength={120}
                  placeholder="Contoh: PT Chandra Asri"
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
                  {saving ? 'Menyimpan...' : 'Simpan SKU'}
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
