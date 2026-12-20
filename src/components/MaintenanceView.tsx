import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import {
  computeMaintenanceStatuses,
  getTodayLocalIso,
  MaintenanceHealthStatus,
  MaintenanceUnitStatusRow,
} from '../lib/managerUtils';
import {
  removeMaintenanceLog,
  saveMaintenanceLog,
  saveMaintenanceSchedule,
} from '../services/wmsService';
import {
  FuelUsageLog,
  InspectionAsset,
  MAINTENANCE_TYPE_LIST,
  MaintenanceLog,
  MaintenanceSchedule,
  MaintenanceType,
} from '../types/wms';

interface MaintenanceViewProps {
  assets: InspectionAsset[];
  schedules: MaintenanceSchedule[];
  logs: MaintenanceLog[];
  fuelLogs: FuelUsageLog[];
  canManageSchedule: boolean;
  canDeleteLog: boolean;
  onReload: (forceRefresh?: boolean) => Promise<void>;
}

function statusBadgeClass(status: MaintenanceHealthStatus): string {
  switch (status) {
    case 'Jatuh Tempo':
      return 'bg-red-100 text-red-900 border-red-200';
    case 'Segera Servis':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'Aman':
      return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  assets,
  schedules,
  logs,
  fuelLogs,
  canManageSchedule,
  canDeleteLog,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('Semua');
  const [typeFilter, setTypeFilter] = useState<string>('Semua');
  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // Schedule modal
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<MaintenanceUnitStatusRow | null>(null);
  const [schIntervalHm, setSchIntervalHm] = useState('250');
  const [schIntervalHari, setSchIntervalHari] = useState('90');
  const [schHmLast, setSchHmLast] = useState('0');
  const [schDateLast, setSchDateLast] = useState(getTodayLocalIso());
  const [schNote, setSchNote] = useState('');

  // Log modal
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editingLogId, setEditingLogId] = useState<string | undefined>(undefined);
  const [logAssetId, setLogAssetId] = useState('');
  const [logDate, setLogDate] = useState(getTodayLocalIso());
  const [logJenis, setLogJenis] = useState<MaintenanceType>('Servis Berkala');
  const [logHm, setLogHm] = useState('0');
  const [logBiaya, setLogBiaya] = useState('0');
  const [logVendor, setLogVendor] = useState('');
  const [logDeskripsi, setLogDeskripsi] = useState('');
  const [logCatatan, setLogCatatan] = useState('');
  const [logUpdateSchedule, setLogUpdateSchedule] = useState(true);

  const unitStatuses = useMemo(
    () => computeMaintenanceStatuses(assets, schedules, fuelLogs),
    [assets, schedules, fuelLogs],
  );

  const eligibleUnits = useMemo(
    () =>
      assets.filter(
        (a) => a.kategori === 'FORKLIFT' || a.kategori === 'GENSET' || a.kategori === 'MESIN_WRAPP',
      ),
    [assets],
  );

  const summary = useMemo(() => {
    const monthPrefix = getTodayLocalIso().slice(0, 7);
    const overdueCount = unitStatuses.filter((u) => u.status === 'Jatuh Tempo').length;
    const soonCount = unitStatuses.filter((u) => u.status === 'Segera Servis').length;
    const okCount = unitStatuses.filter((u) => u.status === 'Aman').length;
    const monthlyCost = logs
      .filter((l) => l.tanggal.startsWith(monthPrefix))
      .reduce((s, l) => s + (l.biaya || 0), 0);
    return { overdueCount, soonCount, okCount, monthlyCost };
  }, [unitStatuses, logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (unitFilter !== 'Semua' && l.kodeUnit !== unitFilter) return false;
      if (typeFilter !== 'Semua' && l.jenis !== typeFilter) return false;
      if (q) {
        const hay = `${l.kodeUnit} ${l.namaUnit} ${l.jenis} ${l.deskripsi} ${l.vendorTeknisi} ${l.catatan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, unitFilter, typeFilter, search]);

  const openScheduleModal = (row: MaintenanceUnitStatusRow) => {
    setEditingRow(row);
    setSchIntervalHm(String(row.schedule?.intervalHm ?? (row.unitType === 'MESIN_WRAPP' ? 0 : 250)));
    setSchIntervalHari(String(row.schedule?.intervalHari ?? (row.unitType === 'MESIN_WRAPP' ? 30 : 90)));
    setSchHmLast(String(row.schedule?.hmServisTerakhir ?? row.hmSaatIni ?? 0));
    setSchDateLast(row.schedule?.tanggalServisTerakhir || getTodayLocalIso());
    setSchNote(row.schedule?.catatan || '');
    setErrorMsg('');
    setScheduleModalOpen(true);
  };

  const openNewLogModal = (presetAssetId?: string) => {
    const targetAssetId = presetAssetId || eligibleUnits[0]?.id || '';
    const statusRow = unitStatuses.find((u) => u.assetId === targetAssetId);
    setEditingLogId(undefined);
    setLogAssetId(targetAssetId);
    setLogDate(getTodayLocalIso());
    setLogJenis('Servis Berkala');
    setLogHm(String(statusRow?.hmSaatIni ?? 0));
    setLogBiaya('0');
    setLogVendor('');
    setLogDeskripsi('');
    setLogCatatan('');
    setLogUpdateSchedule(true);
    setErrorMsg('');
    setLogModalOpen(true);
  };

  const openEditLogModal = (item: MaintenanceLog) => {
    setEditingLogId(item.id);
    setLogAssetId(item.assetId);
    setLogDate(item.tanggal);
    setLogJenis(item.jenis);
    setLogHm(String(item.hmSaatServis || 0));
    setLogBiaya(String(item.biaya || 0));
    setLogVendor(item.vendorTeknisi || '');
    setLogDeskripsi(item.deskripsi || '');
    setLogCatatan(item.catatan || '');
    setLogUpdateSchedule(item.jenis === 'Servis Berkala');
    setErrorMsg('');
    setLogModalOpen(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setSaving(true);
    setErrorMsg('');
    try {
      await saveMaintenanceSchedule({
        id: editingRow.schedule?.id,
        assetId: editingRow.assetId,
        intervalHm: Number(schIntervalHm) || 0,
        intervalHari: Number(schIntervalHari) || 0,
        hmServisTerakhir: Number(schHmLast) || 0,
        tanggalServisTerakhir: schDateLast,
        catatan: schNote,
      });
      setScheduleModalOpen(false);
      setNotice(`Jadwal servis ${editingRow.kodeUnit} berhasil diperbarui.`);
      await onReload(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan jadwal servis.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    try {
      await saveMaintenanceLog({
        id: editingLogId,
        assetId: logAssetId,
        tanggal: logDate,
        jenis: logJenis,
        hmSaatServis: Number(logHm) || 0,
        biaya: Number(logBiaya) || 0,
        vendorTeknisi: logVendor,
        deskripsi: logDeskripsi,
        catatan: logCatatan,
        perbaruiJadwal: logUpdateSchedule,
      });
      setLogModalOpen(false);
      setNotice('Catatan perawatan / servis unit berhasil disimpan.');
      await onReload(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan catatan perawatan.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLog = async (item: MaintenanceLog) => {
    if (!window.confirm(`Hapus catatan perawatan ${item.kodeUnit} tanggal ${formatDateShort(item.tanggal)}?`)) {
      return;
    }
    try {
      await removeMaintenanceLog(item.id);
      setNotice('Catatan perawatan berhasil dihapus.');
      await onReload(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus catatan perawatan.');
    }
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} className="text-emerald-700 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Ringkasan KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Servis Jatuh Tempo</div>
          <div className="text-xl font-bold font-mono tabular-nums text-red-700 mt-1">
            {summary.overdueCount} unit
          </div>
          <div className="text-[11px] text-slate-500">Perlu tindakan segera</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Segera Servis</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {summary.soonCount} unit
          </div>
          <div className="text-[11px] text-slate-500">Hampir mencapai batas HM/hari</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Unit Sesuai Jadwal</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-800 mt-1">
            {summary.okCount} unit
          </div>
          <div className="text-[11px] text-slate-500">Total {unitStatuses.length} unit terpantau</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Biaya Perawatan Bulan Ini</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            Rp {summary.monthlyCost.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500">Rekap &amp; export di Laporan &amp; Rekap</div>
        </div>
      </div>

      {/* Kartu Status Jadwal Servis per Unit */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 bg-[#0F3D24] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-amber-300" />
              Jadwal Servis Berkala Unit (HM &amp; Kalender)
            </h3>
            <p className="text-[11px] text-emerald-200 mt-0.5">
              HM saat ini otomatis mengikuti angka HM akhir terbaru dari menu Laporan Solar &amp; HM.
            </p>
          </div>
          <button
            type="button"
            disabled={eligibleUnits.length === 0}
            onClick={() => openNewLogModal()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Catat Servis / Perbaikan
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {unitStatuses.map((row) => (
            <div
              key={row.assetId}
              className="border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between gap-3 bg-slate-50/40"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-emerald-900">
                        {row.kodeUnit}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500">
                        {row.unitType.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {row.namaUnit}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shrink-0 ${statusBadgeClass(row.status)}`}
                  >
                    {row.status === 'Jatuh Tempo' && <AlertTriangle className="w-3 h-3" />}
                    {row.status}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] bg-white border border-slate-200 rounded-lg p-2.5">
                  <div>
                    <div className="text-slate-500">HM Saat Ini</div>
                    <div className="font-mono font-bold text-slate-900 tabular-nums">
                      {row.hmSaatIni.toLocaleString('id-ID')} jam
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Target HM Berikut</div>
                    <div className="font-mono font-bold text-slate-900 tabular-nums">
                      {row.hmBerikutnya !== null ? `${row.hmBerikutnya.toLocaleString('id-ID')} jam` : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Servis Terakhir</div>
                    <div className="font-mono text-slate-700">
                      {row.schedule?.tanggalServisTerakhir
                        ? formatDateShort(row.schedule.tanggalServisTerakhir)
                        : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Jatuh Tempo Tgl</div>
                    <div className="font-mono text-slate-700">
                      {row.tanggalBerikutnya ? formatDateShort(row.tanggalBerikutnya) : '-'}
                    </div>
                  </div>
                </div>

                <div
                  className={`text-[11px] font-medium ${
                    row.status === 'Jatuh Tempo'
                      ? 'text-red-700'
                      : row.status === 'Segera Servis'
                        ? 'text-amber-700'
                        : 'text-slate-600'
                  }`}
                >
                  {row.alasanStatus}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => openNewLogModal(row.assetId)}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Catat Servis
                </button>
                {canManageSchedule && (
                  <button
                    type="button"
                    onClick={() => openScheduleModal(row)}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Atur Jadwal
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Filter & Riwayat Perawatan */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <h3 className="text-sm font-bold text-slate-900">Riwayat Servis, Perbaikan &amp; Sparepart</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari unit, bengkel, kerja..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Unit</option>
              {eligibleUnits.map((u) => (
                <option key={u.id} value={u.kodeUnit}>
                  {u.kodeUnit}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Jenis</option>
              {MAINTENANCE_TYPE_LIST.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada riwayat perawatan / servis unit. Klik <strong>Catat Servis / Perbaikan</strong> untuk mulai mencatat.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {filteredLogs.map((l) => (
                <div key={l.id} className="p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {formatDateShort(l.tanggal)} · <span className="font-bold text-emerald-900">{l.kodeUnit}</span>
                      </div>
                      <div className="text-xs font-bold text-slate-900">{l.deskripsi}</div>
                    </div>
                    <div className="text-right font-mono text-xs font-bold text-slate-900 shrink-0">
                      Rp {(l.biaya || 0).toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {l.jenis} · HM: {l.hmSaatServis.toLocaleString('id-ID')} · Vendor: {l.vendorTeknisi || '-'}
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEditLogModal(l)}
                      className="text-xs font-medium text-emerald-800 hover:underline"
                    >
                      Edit
                    </button>
                    {canDeleteLog && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteLog(l)}
                        className="text-xs font-medium text-red-700 hover:underline"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal</th>
                    <th className="py-3 px-4 font-semibold">Unit</th>
                    <th className="py-3 px-4 font-semibold">Jenis</th>
                    <th className="py-3 px-4 font-semibold text-right">HM</th>
                    <th className="py-3 px-4 font-semibold">Pekerjaan &amp; Catatan</th>
                    <th className="py-3 px-4 font-semibold">Teknisi / Vendor</th>
                    <th className="py-3 px-4 font-semibold text-right">Biaya (Rp)</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-emerald-50/30">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatDateShort(l.tanggal)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-emerald-900">{l.kodeUnit}</div>
                        <div className="text-[11px] text-slate-500">{l.namaUnit}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-medium text-slate-800">
                        {l.jenis}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {l.hmSaatServis > 0 ? l.hmSaatServis.toLocaleString('id-ID') : '-'}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{l.deskripsi}</div>
                        {l.catatan && <div className="text-[11px] text-slate-500">{l.catatan}</div>}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{l.vendorTeknisi || '-'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {(l.biaya || 0).toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditLogModal(l)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-emerald-50 hover:text-emerald-800"
                            title="Edit"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteLog && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteLog(l)}
                              className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700"
                              title="Hapus"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modal Atur Jadwal Servis */}
      {scheduleModalOpen && editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3">
          <form
            onSubmit={(e) => void handleSaveSchedule(e)}
            className="bg-white rounded-2xl w-full max-w-md border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <div className="text-sm font-bold">
                Atur Jadwal Servis · {editingRow.kodeUnit}
              </div>
              <button type="button" onClick={() => setScheduleModalOpen(false)} className="text-emerald-200 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Interval HM (Jam)</label>
                  <input
                    type="number"
                    min="0"
                    value={schIntervalHm}
                    onChange={(e) => setSchIntervalHm(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    placeholder="250"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Interval Hari</label>
                  <input
                    type="number"
                    min="0"
                    value={schIntervalHari}
                    onChange={(e) => setSchIntervalHari(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    placeholder="90"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">HM Servis Terakhir</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={schHmLast}
                    onChange={(e) => setSchHmLast(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tgl Servis Terakhir</label>
                  <input
                    type="date"
                    value={schDateLast}
                    onChange={(e) => setSchDateLast(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan Perawatan Rutin</label>
                <textarea
                  rows={2}
                  value={schNote}
                  onChange={(e) => setSchNote(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  placeholder="Contoh: Ganti oli mesin, filter solar, cek rem"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 font-bold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal Catat Servis / Perbaikan */}
      {logModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3">
          <form
            onSubmit={(e) => void handleSaveLog(e)}
            className="bg-white rounded-2xl w-full max-w-lg border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div className="text-sm font-bold">
                {editingLogId ? 'Edit Catatan Perawatan Unit' : 'Catat Servis / Perbaikan Unit'}
              </div>
              <button type="button" onClick={() => setLogModalOpen(false)} className="text-emerald-200 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs overflow-y-auto">
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pilih Unit</label>
                  <select
                    value={logAssetId}
                    onChange={(e) => {
                      setLogAssetId(e.target.value);
                      const r = unitStatuses.find((u) => u.assetId === e.target.value);
                      if (r && !editingLogId) setLogHm(String(r.hmSaatIni || 0));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    required
                  >
                    {eligibleUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.kodeUnit} — {u.namaUnit}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jenis Perawatan</label>
                  <select
                    value={logJenis}
                    onChange={(e) => setLogJenis(e.target.value as MaintenanceType)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {MAINTENANCE_TYPE_LIST.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">HM Saat Servis</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={logHm}
                    onChange={(e) => setLogHm(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Biaya (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    value={logBiaya}
                    onChange={(e) => setLogBiaya(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Pekerjaan / Deskripsi</label>
                <input
                  type="text"
                  value={logDeskripsi}
                  onChange={(e) => setLogDeskripsi(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  placeholder="Contoh: Ganti oli mesin 15W-40 & filter oli"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Teknisi / Bengkel Vendor</label>
                <input
                  type="text"
                  value={logVendor}
                  onChange={(e) => setLogVendor(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  placeholder="Contoh: Teknisi Internal / PT Maju Jaya"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan Tambahan</label>
                <textarea
                  rows={2}
                  value={logCatatan}
                  onChange={(e) => setLogCatatan(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={logUpdateSchedule}
                  onChange={(e) => setLogUpdateSchedule(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>Perbarui tanggal &amp; HM servis terakhir di jadwal unit otomatis</span>
              </label>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLogModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 font-bold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Catatan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
