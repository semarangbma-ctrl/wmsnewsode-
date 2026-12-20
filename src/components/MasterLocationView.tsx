import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { createLocationLabel, PrintableLabel } from '../lib/barcodeUtils';
import { removeLocation, saveLocation } from '../services/wmsService';
import { MasterLocation, StockBatch, WAREHOUSE_AREAS } from '../types/wms';
import { LabelPrintModal } from './LabelPrintModal';

interface MasterLocationViewProps {
  uid: string;
  locations: MasterLocation[];
  batches: StockBatch[];
  onReload: () => Promise<void>;
}

export const MasterLocationView: React.FC<MasterLocationViewProps> = ({
  uid,
  locations,
  batches,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Kosong' | 'Terisi' | 'Penuh'>('Semua');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterLocation | null>(null);
  const [kodeArea, setKodeArea] = useState('');
  const [area, setArea] = useState<string>('Gudang A');
  const [kapasitas, setKapasitas] = useState<number>(400);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [printLabels, setPrintLabels] = useState<PrintableLabel[]>([]);
  const [printTitle, setPrintTitle] = useState('Cetak Label Lokasi');
  const [printOpen, setPrintOpen] = useState(false);

  const usedMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of batches) {
      if (b.sisaZak > 0 && b.status === 'Tersedia') {
        map.set(b.lokasiKode, (map.get(b.lokasiKode) ?? 0) + b.sisaZak);
      }
    }
    return map;
  }, [batches]);

  const distinctAreas = useMemo(() => {
    const set = new Set<string>(WAREHOUSE_AREAS);
    locations.forEach((l) => set.add(l.area));
    return Array.from(set);
  }, [locations]);

  const statusSummary = useMemo(() => {
    let kosong = 0;
    let terisi = 0;
    let penuh = 0;
    for (const l of locations) {
      const used = usedMap.get(l.kodeArea) ?? 0;
      if (used === 0) kosong++;
      else if (used >= l.kapasitasMaksimalZak) penuh++;
      else terisi++;
    }
    return { kosong, terisi, penuh };
  }, [locations, usedMap]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return locations.filter((l) => {
      if (areaFilter !== 'Semua' && l.area !== areaFilter) return false;
      const used = usedMap.get(l.kodeArea) ?? 0;
      const isFull = used >= l.kapasitasMaksimalZak && l.kapasitasMaksimalZak > 0;
      const isPartial = used > 0 && !isFull;
      if (statusFilter === 'Kosong' && used !== 0) return false;
      if (statusFilter === 'Terisi' && !isPartial) return false;
      if (statusFilter === 'Penuh' && !isFull) return false;
      if (q && !l.kodeArea.toLowerCase().includes(q) && !l.area.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [locations, areaFilter, statusFilter, search, usedMap]);

  const openCreate = () => {
    setEditing(null);
    setKodeArea('');
    setArea('Gudang A');
    setKapasitas(400);
    setErrorMsg('');
    setModalOpen(true);
  };

  const openEdit = (loc: MasterLocation) => {
    setEditing(loc);
    setKodeArea(loc.kodeArea);
    setArea(loc.area);
    setKapasitas(loc.kapasitasMaksimalZak);
    setErrorMsg('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kodeArea.trim() || !area.trim() || kapasitas <= 0) {
      setErrorMsg('Kode area, area gudang, dan kapasitas maksimal zak (> 0) wajib diisi.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await saveLocation(
        uid,
        {
          kodeArea: kodeArea.trim().toUpperCase(),
          area: area.trim(),
          kapasitasMaksimalZak: Math.floor(Number(kapasitas)),
        },
        editing?.id,
      );
      await onReload();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan lokasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (loc: MasterLocation) => {
    setSaving(true);
    try {
      await removeLocation(loc.id);
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full">
          <div className="relative w-full sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode lokasi (mis. A01, PB01)..."
              className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
            />
          </div>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600 w-full sm:w-auto"
          >
            <option value="Semua">Semua Area ({locations.length})</option>
            {distinctAreas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center p-1 bg-slate-100 rounded-lg self-start">
            {(['Semua', 'Kosong', 'Terisi', 'Penuh'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => {
              setPrintLabels(
                filtered.map((loc) => createLocationLabel(loc, usedMap.get(loc.kodeArea) ?? 0)),
              );
              setPrintTitle(`Cetak Label Lokasi (${filtered.length} slot)`);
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
            Tambah Lokasi Gudang
          </button>
        </div>
      </div>

      {/* Ringkasan Status Warna Lokasi */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3 sm:gap-5 text-xs">
        <span className="inline-flex items-center gap-2 font-medium text-emerald-900">
          <span className="w-3 h-3 rounded bg-emerald-500 border border-emerald-700 inline-block" />
          Kosong (Hijau): <strong className="font-mono tabular-nums">{statusSummary.kosong}</strong>
        </span>
        <span className="inline-flex items-center gap-2 font-medium text-amber-900">
          <span className="w-3 h-3 rounded bg-amber-400 border border-amber-600 inline-block" />
          Terisi Belum Full (Kuning): <strong className="font-mono tabular-nums">{statusSummary.terisi}</strong>
        </span>
        <span className="inline-flex items-center gap-2 font-medium text-red-900">
          <span className="w-3 h-3 rounded bg-red-600 border border-red-800 inline-block" />
          Penuh / Full (Merah): <strong className="font-mono tabular-nums">{statusSummary.penuh}</strong>
        </span>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden grid grid-cols-1 sm:grid-cols-2 gap-3">
        {filtered.length === 0 ? (
          <div className="col-span-full bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            Tidak ada lokasi gudang ditemukan.
          </div>
        ) : (
          filtered.map((loc) => {
            const used = usedMap.get(loc.kodeArea) ?? 0;
            const free = Math.max(0, loc.kapasitasMaksimalZak - used);
            const isFull = used >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0;
            const isPartial = used > 0 && !isFull;
            const pct =
              loc.kapasitasMaksimalZak > 0 ? Math.round((used / loc.kapasitasMaksimalZak) * 100) : 0;
            const cardStyle = isFull
              ? 'bg-red-50 border-red-300'
              : isPartial
                ? 'bg-amber-50 border-amber-300'
                : 'bg-emerald-50/70 border-emerald-200';
            const statusColor = isFull
              ? 'text-red-700'
              : isPartial
                ? 'text-amber-800'
                : 'text-emerald-800';

            return (
              <div key={loc.id} className={`border rounded-xl p-3.5 space-y-2 ${cardStyle}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-sm font-bold text-slate-900">{loc.kodeArea}</div>
                    <div className="text-xs text-slate-700 font-medium">{loc.area}</div>
                  </div>
                  <span className={`font-mono text-xs font-bold ${statusColor}`}>{pct}%</span>
                </div>
                <div className="grid grid-cols-3 gap-1 text-[11px] font-mono bg-white/80 rounded-lg p-2">
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans">Maks</div>
                    <div className="font-semibold text-slate-800">{loc.kapasitasMaksimalZak}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans">Terisi</div>
                    <div className="font-bold text-slate-900">{used}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans">Sisa</div>
                    <div className="font-semibold text-emerald-800">{free}</div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPrintLabels([createLocationLabel(loc, used)]);
                      setPrintTitle(`Label Lokasi ${loc.kodeArea}`);
                      setPrintOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-emerald-800"
                  >
                    <Printer className="w-3 h-3" /> Label
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(loc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-700"
                  >
                    <Pencil className="w-3 h-3" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(loc)}
                    disabled={saving}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-red-700"
                  >
                    <Trash2 className="w-3 h-3" /> Hapus
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (PC) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Kode Area</th>
                <th className="py-3 px-4 font-semibold">Area Gudang</th>
                <th className="py-3 px-4 font-semibold text-right">Kapasitas Maks (Zak)</th>
                <th className="py-3 px-4 font-semibold text-right">Terisi Saat Ini (Zak)</th>
                <th className="py-3 px-4 font-semibold text-right">Sisa Ruang (Zak)</th>
                <th className="py-3 px-4 font-semibold">Status Warna</th>
                <th className="py-3 px-4 font-semibold text-right">Utilisasi</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Tidak ada lokasi gudang ditemukan.
                  </td>
                </tr>
              ) : (
                filtered.map((loc) => {
                  const used = usedMap.get(loc.kodeArea) ?? 0;
                  const free = Math.max(0, loc.kapasitasMaksimalZak - used);
                  const isFull = used >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0;
                  const isPartial = used > 0 && !isFull;
                  const pct =
                    loc.kapasitasMaksimalZak > 0
                      ? Math.round((used / loc.kapasitasMaksimalZak) * 100)
                      : 0;

                  const rowBg = isFull
                    ? 'bg-red-50/60 hover:bg-red-50'
                    : isPartial
                      ? 'bg-amber-50/50 hover:bg-amber-50'
                      : 'bg-emerald-50/30 hover:bg-emerald-50/70';

                  const dotColor = isFull
                    ? 'bg-red-600'
                    : isPartial
                      ? 'bg-amber-500'
                      : 'bg-emerald-600';

                  const statusLabel = isFull ? 'Penuh (Merah)' : isPartial ? 'Terisi (Kuning)' : 'Kosong (Hijau)';
                  const statusColor = isFull
                    ? 'text-red-700 font-bold'
                    : isPartial
                      ? 'text-amber-800 font-semibold'
                      : 'text-emerald-800 font-semibold';

                  return (
                    <tr key={loc.id} className={rowBg}>
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900">{loc.kodeArea}</td>
                      <td className="py-2.5 px-4 text-slate-800 font-medium">{loc.area}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                        {loc.kapasitasMaksimalZak.toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right font-semibold text-slate-900">
                        {used.toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                        {free.toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 ${statusColor}`}>
                          <span className={`w-2.5 h-2.5 rounded-sm ${dotColor} inline-block`} />
                          {statusLabel}
                        </span>
                      </td>
                      <td className={`py-2.5 px-4 font-mono tabular-nums text-right ${statusColor}`}>
                        {pct}%
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPrintLabels([createLocationLabel(loc, used)]);
                              setPrintTitle(`Label Lokasi ${loc.kodeArea}`);
                              setPrintOpen(true);
                            }}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-white hover:text-emerald-800"
                            title="Cetak Label Barcode/QR Lokasi"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(loc)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-white hover:text-amber-700"
                            title="Edit Lokasi"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(loc)}
                            disabled={saving}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-white hover:text-red-700"
                            title="Hapus Lokasi"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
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
                {editing ? 'Edit Lokasi Gudang' : 'Tambah Lokasi Gudang Baru'}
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Area</label>
                <input
                  type="text"
                  value={kodeArea}
                  onChange={(e) => setKodeArea(e.target.value)}
                  maxLength={20}
                  placeholder="Contoh: A17, PB06, KR06"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Area Gudang</label>
                <input
                  type="text"
                  list="area-options"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  maxLength={40}
                  placeholder="Contoh: Gudang A / Perbaikan / Karantina"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                <datalist id="area-options">
                  {distinctAreas.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kapasitas Maksimal (Zak)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={kapasitas}
                  onChange={(e) => setKapasitas(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600 font-mono"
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
                  {saving ? 'Menyimpan...' : 'Simpan Lokasi'}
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
