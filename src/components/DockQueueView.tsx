import React, { useMemo, useState } from 'react';
import { ArrowRight, Clock, Search, ShieldCheck, UserCheck, X } from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { updateDockQueueGate } from '../services/wmsService';
import { DockQueue } from '../types/wms';
import { MenuId } from './Sidebar';

interface DockQueueViewProps {
  queues: DockQueue[];
  allowedMenus?: MenuId[];
  onReload: () => Promise<void>;
  onNavigate: (menu: MenuId) => void;
}

export const DockQueueView: React.FC<DockQueueViewProps> = ({
  queues,
  allowedMenus,
  onReload,
  onNavigate,
}) => {
  const [search, setSearch] = useState('');
  const [tipeFilter, setTipeFilter] = useState<'Semua' | 'Bongkar' | 'Muat'>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Aktif' | 'Selesai' | 'Semua'>('Aktif');
  const [editing, setEditing] = useState<DockQueue | null>(null);

  const [tanggal, setTanggal] = useState('');
  const [noMobil, setNoMobil] = useState('');
  const [namaSopir, setNamaSopir] = useState('');
  const [jamMasuk, setJamMasuk] = useState('');
  const [jamKeluar, setJamKeluar] = useState('');
  const [petugasSatpam, setPetugasSatpam] = useState('');
  const [status, setStatus] = useState<'Menunggu' | 'Proses' | 'Selesai'>('Menunggu');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return queues.filter((item) => {
      if (tipeFilter !== 'Semua' && item.tipe !== tipeFilter) return false;
      if (statusFilter === 'Aktif' && item.status === 'Selesai') return false;
      if (statusFilter === 'Selesai' && item.status !== 'Selesai') return false;
      if (
        q &&
        !item.noDokumen.toLowerCase().includes(q) &&
        !item.namaBarang.toLowerCase().includes(q) &&
        !item.pihakTerkait.toLowerCase().includes(q) &&
        !item.noMobil.toLowerCase().includes(q) &&
        !item.petugasSatpam.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [queues, tipeFilter, statusFilter, search]);

  const openGateModal = (item: DockQueue) => {
    setEditing(item);
    setTanggal(item.tanggal);
    setNoMobil(item.noMobil);
    setNamaSopir(item.namaSopir);
    setJamMasuk(item.jamMasuk);
    setJamKeluar(item.jamKeluar);
    setPetugasSatpam(item.petugasSatpam);
    setStatus(item.status);
  };

  const setNowTime = (setter: (val: string) => void) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setter(`${hh}:${mm}`);
  };

  const handleSaveGate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await updateDockQueueGate(editing, {
        tanggal,
        noMobil,
        namaSopir,
        jamMasuk,
        jamKeluar,
        petugasSatpam,
        status,
      });
      await onReload();
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Explanation */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>
          Antrian Bongkar Muat otomatis terisi dari <strong>Jadwal Bongkar</strong> dan <strong>Jadwal Muat</strong>.
          Pos Satpam mencatat <strong>Tanggal, Jam Masuk, Jam Keluar, Petugas Satpam, No Mobil &amp; Sopir</strong>.
        </span>
        {(!allowedMenus ||
          allowedMenus.includes('jadwal-bongkar') ||
          allowedMenus.includes('jadwal-muatan')) && (
          <div className="flex items-center gap-2 shrink-0">
            {(!allowedMenus || allowedMenus.includes('jadwal-bongkar')) && (
              <button
                type="button"
                onClick={() => onNavigate('jadwal-bongkar')}
                className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline whitespace-nowrap"
              >
                Ke Jadwal Bongkar <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {(!allowedMenus ||
              (allowedMenus.includes('jadwal-bongkar') && allowedMenus.includes('jadwal-muatan'))) && (
              <span className="text-emerald-300">|</span>
            )}
            {(!allowedMenus || allowedMenus.includes('jadwal-muatan')) && (
              <button
                type="button"
                onClick={() => onNavigate('jadwal-muatan')}
                className="inline-flex items-center gap-1 font-semibold text-amber-800 hover:underline whitespace-nowrap"
              >
                Ke Jadwal Muat <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No DO/PO, customer, no mobil..."
              className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 bg-slate-100 rounded-lg">
              {(['Semua', 'Bongkar', 'Muat'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTipeFilter(t)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    tipeFilter === t ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex items-center p-1 bg-slate-100 rounded-lg">
              {(['Aktif', 'Selesai', 'Semua'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === st ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Card List (HP) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            Tidak ada antrian bongkar muat pada filter ini.
          </div>
        ) : (
          filtered.map((q) => (
            <div key={q.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`text-xs font-bold ${
                      q.tipe === 'Bongkar' ? 'text-emerald-800' : 'text-amber-700'
                    }`}
                  >
                    {q.tipe} · {q.jenis}
                  </span>
                  <div className="font-mono text-xs font-semibold text-slate-800 mt-0.5">
                    {q.noDokumen} · {formatDateShort(q.tanggal)}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                    q.status === 'Selesai'
                      ? 'bg-emerald-50 text-emerald-700'
                      : q.status === 'Proses'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {q.status}
                </span>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-900">{q.namaBarang}</div>
                <div className="text-[11px] text-slate-500">{q.pihakTerkait}</div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 rounded-lg px-3 py-2">
                <div>
                  <div className="text-slate-500">Muatan</div>
                  <div className="font-mono font-bold text-slate-900">
                    {q.jumlahZak.toLocaleString('id-ID')} zak ({q.jumlahKg.toLocaleString('id-ID')} kg)
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Jam Masuk / Keluar</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {q.jamMasuk || '--:--'} / {q.jamKeluar || '--:--'}
                  </div>
                </div>
                <div className="col-span-2 pt-1 border-t border-slate-200/70">
                  <span className="text-slate-500">Mobil/Sopir: </span>
                  <span className="font-mono text-slate-800">
                    {q.noMobil || '-'} · {q.namaSopir || '-'}
                  </span>
                  <div className="text-slate-600 mt-0.5">
                    Satpam: <strong className="text-emerald-900">{q.petugasSatpam || 'Belum dicatat'}</strong>
                  </div>
                </div>
              </div>

              {q.status !== 'Selesai' && (
                <button
                  type="button"
                  onClick={() => openGateModal(q)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] transition-colors"
                >
                  <UserCheck className="w-4 h-4" />
                  Catat Gerbang &amp; Jam Satpam
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Queue Table (PC) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal</th>
                <th className="py-3 px-4 font-semibold">Tipe &amp; Dokumen</th>
                <th className="py-3 px-4 font-semibold">Barang &amp; Pihak Terkait</th>
                <th className="py-3 px-4 font-semibold text-right">Muatan</th>
                <th className="py-3 px-4 font-semibold">Transporter / Mobil / Sopir</th>
                <th className="py-3 px-4 font-semibold">Jam Masuk / Keluar</th>
                <th className="py-3 px-4 font-semibold">Petugas Satpam</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi Pos Satpam</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Tidak ada antrian bongkar muat pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateShort(q.tanggal)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div
                        className={`font-semibold ${
                          q.tipe === 'Bongkar' ? 'text-emerald-800' : 'text-amber-700'
                        }`}
                      >
                        {q.tipe} · {q.jenis}
                      </div>
                      <div className="font-mono text-[11px] text-slate-600">{q.noDokumen}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{q.namaBarang}</div>
                      <div className="text-[11px] text-slate-500">{q.pihakTerkait}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div className="font-semibold text-slate-900">{q.jumlahZak.toLocaleString('id-ID')} zak</div>
                      <div className="text-[11px] text-slate-500">{q.jumlahKg.toLocaleString('id-ID')} kg</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-800">{q.transporter || '-'}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {q.noMobil || 'No Mobil blm ada'} · {q.namaSopir || 'Sopir blm ada'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                      <div>Masuk: {q.jamMasuk || '--:--'}</div>
                      <div className="text-[11px] text-slate-500">Keluar: {q.jamKeluar || '--:--'}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-800">
                      {q.petugasSatpam ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-900">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                          {q.petugasSatpam}
                        </span>
                      ) : (
                        <span className="text-slate-400">Belum dicatat</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-semibold">
                      <span
                        className={
                          q.status === 'Selesai'
                            ? 'text-emerald-700'
                            : q.status === 'Proses'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }
                      >
                        {q.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {q.status !== 'Selesai' ? (
                        <button
                          type="button"
                          onClick={() => openGateModal(q)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] transition-colors whitespace-nowrap"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Catat Gerbang
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Selesai</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Pos Satpam */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Pencatatan Pos Satpam &amp; Gerbang</h3>
                <p className="text-[11px] text-emerald-200">
                  {editing.tipe} · {editing.noDokumen} ({editing.pihakTerkait})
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

            <form onSubmit={(e) => void handleSaveGate(e)} className="p-5 space-y-3.5">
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Petugas Satpam</label>
                  <input
                    type="text"
                    value={petugasSatpam}
                    onChange={(e) => setPetugasSatpam(e.target.value)}
                    maxLength={80}
                    placeholder="Nama petugas satpam"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No Polisi / Mobil</label>
                  <input
                    type="text"
                    value={noMobil}
                    onChange={(e) => setNoMobil(e.target.value)}
                    maxLength={30}
                    placeholder="Contoh: B 9124 UYT"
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
                    placeholder="Nama sopir kendaraan"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Masuk</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={jamMasuk}
                      onChange={(e) => setJamMasuk(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setNowTime(setJamMasuk)}
                      className="px-2.5 py-2 text-[11px] font-medium rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      <Clock className="w-3.5 h-3.5 inline mr-1" />
                      Sekarang
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Keluar</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={jamKeluar}
                      onChange={(e) => setJamKeluar(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setNowTime(setJamKeluar)}
                      className="px-2.5 py-2 text-[11px] font-medium rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 whitespace-nowrap"
                    >
                      <Clock className="w-3.5 h-3.5 inline mr-1" />
                      Sekarang
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status Antrian</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'Menunggu' | 'Proses' | 'Selesai')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Menunggu">Menunggu</option>
                  <option value="Proses">Sedang Proses Bongkar/Muat</option>
                  <option value="Selesai">Selesai</option>
                </select>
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
                  {saving ? 'Menyimpan...' : 'Simpan Catatan Satpam'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
