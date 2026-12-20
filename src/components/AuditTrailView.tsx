import React, { useMemo, useState } from 'react';
import { History, Search, ShieldCheck, X } from 'lucide-react';
import { AuditAction, AuditLogEntry } from '../types/wms';

interface AuditTrailViewProps {
  logs: AuditLogEntry[];
}

const ACTION_OPTIONS: Array<{ value: AuditAction | 'Semua'; label: string }> = [
  { value: 'Semua', label: 'Semua Aksi' },
  { value: 'TAMBAH', label: 'Tambah' },
  { value: 'UBAH', label: 'Ubah' },
  { value: 'HAPUS', label: 'Hapus' },
  { value: 'PROSES', label: 'Proses Jadwal' },
  { value: 'PENYESUAIAN', label: 'Penyesuaian Opname' },
];

function getActionBadge(aksi: AuditAction): string {
  switch (aksi) {
    case 'TAMBAH':
      return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    case 'UBAH':
      return 'bg-sky-100 text-sky-900 border-sky-200';
    case 'HAPUS':
      return 'bg-red-100 text-red-900 border-red-200';
    case 'PROSES':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'PENYESUAIAN':
      return 'bg-indigo-100 text-indigo-900 border-indigo-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function formatDateTimeId(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({ logs }) => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<AuditAction | 'Semua'>('Semua');
  const [moduleFilter, setModuleFilter] = useState('Semua');
  const [roleFilter, setRoleFilter] = useState('Semua');
  const [dateFilter, setDateFilter] = useState('');

  const modules = useMemo(
    () => Array.from(new Set(logs.map((l) => l.modul))).sort((a, b) => a.localeCompare(b)),
    [logs],
  );
  const roles = useMemo(
    () => Array.from(new Set(logs.map((l) => l.roleLabel))).sort((a, b) => a.localeCompare(b)),
    [logs],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter !== 'Semua' && l.aksi !== actionFilter) return false;
      if (moduleFilter !== 'Semua' && l.modul !== moduleFilter) return false;
      if (roleFilter !== 'Semua' && l.roleLabel !== roleFilter) return false;
      if (dateFilter && !l.timestamp.startsWith(dateFilter)) return false;
      if (q) {
        const hay = `${l.modul} ${l.aksi} ${l.roleLabel} ${l.ringkasan} ${l.detail || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, actionFilter, moduleFilter, roleFilter, dateFilter, search]);

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return {
      total: logs.length,
      todayCount: logs.filter((l) => l.timestamp.startsWith(today)).length,
      deleteCount: logs.filter((l) => l.aksi === 'HAPUS').length,
      opnameCount: logs.filter((l) => l.aksi === 'PENYESUAIAN').length,
    };
  }, [logs]);

  const hasFilter =
    Boolean(search) ||
    actionFilter !== 'Semua' ||
    moduleFilter !== 'Semua' ||
    roleFilter !== 'Semua' ||
    Boolean(dateFilter);

  return (
    <div className="space-y-4">
      {/* Banner Akuntabilitas */}
      <div className="bg-[#0F3D24] text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold">Audit Trail (Permanen &amp; Khusus Pimpinan)</h3>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              Setiap penambahan, perubahan, proses jadwal, penyesuaian stok opname, dan penghapusan data
              dicatat otomatis. Export Excel tersedia di menu <span className="font-semibold text-amber-300">Laporan &amp; Rekap</span>.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono text-amber-300 shrink-0">
          Menyimpan 1.000 aktivitas terbaru
        </span>
      </div>

      {/* Ringkasan Cepat */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Total Aktivitas Tercatat</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {stats.total.toLocaleString('id-ID')}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Aktivitas Hari Ini</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-800 mt-1">
            {stats.todayCount.toLocaleString('id-ID')}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Aksi Hapus Data</div>
          <div className="text-xl font-bold font-mono tabular-nums text-red-700 mt-1">
            {stats.deleteCount.toLocaleString('id-ID')}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Penyesuaian Opname</div>
          <div className="text-xl font-bold font-mono tabular-nums text-indigo-800 mt-1">
            {stats.opnameCount.toLocaleString('id-ID')}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ringkasan, SKU, DO, catatan..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value as AuditAction | 'Semua')}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="Semua">Semua Modul</option>
            {modules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="Semua">Semua Jabatan</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-600">Tanggal:</span>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg font-mono bg-white"
            />
            {hasFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActionFilter('Semua');
                  setModuleFilter('Semua');
                  setRoleFilter('Semua');
                  setDateFilter('');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md"
              >
                <X className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
          <span className="font-mono tabular-nums text-slate-500">
            Menampilkan {filtered.length.toLocaleString('id-ID')} dari {logs.length.toLocaleString('id-ID')} log
          </span>
        </div>
      </div>

      {/* Daftar Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <History className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-700">Belum ada log aktivitas yang cocok</div>
            <p className="text-xs text-slate-500">
              Aktivitas penambahan, perubahan, dan penghapusan data akan muncul otomatis di sini.
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {filtered.map((item) => (
                <div key={item.id} className="p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-bold ${getActionBadge(item.aksi)}`}
                    >
                      {item.aksi}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {formatDateTimeId(item.timestamp)}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900">{item.modul}</div>
                  <div className="text-xs text-slate-700">{item.ringkasan}</div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-semibold text-emerald-900">{item.roleLabel}</span>
                    {item.detail && <span className="font-mono truncate max-w-[180px]">{item.detail}</span>}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">Waktu</th>
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">Jabatan</th>
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">Aksi</th>
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">Modul</th>
                    <th className="py-3 px-4 font-semibold">Ringkasan Aktivitas</th>
                    <th className="py-3 px-4 font-semibold">Detail Teknis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-emerald-50/30">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateTimeId(item.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-emerald-900 whitespace-nowrap">
                        {item.roleLabel}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-bold ${getActionBadge(item.aksi)}`}
                        >
                          {item.aksi}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                        {item.modul}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{item.ringkasan}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate" title={item.detail || ''}>
                        {item.detail || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
