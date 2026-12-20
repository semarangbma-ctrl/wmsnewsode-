import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  ShieldCheck,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import {
  AGING_BUCKET_META,
  computeExecutiveMonthlyTrends,
  computeMaintenanceStatuses,
  formatMinutesAsDuration,
  summarizeStockAging,
} from '../lib/managerUtils';
import { WmsDataset } from '../services/wmsService';

interface ExecutiveTrendsPanelProps {
  data: WmsDataset;
}

export const ExecutiveTrendsPanel: React.FC<ExecutiveTrendsPanelProps> = ({ data }) => {
  const trends = useMemo(() => computeExecutiveMonthlyTrends(data, 6), [data]);
  const currentMonth = trends[trends.length - 1];
  const aging = useMemo(() => summarizeStockAging(data.stockBatches), [data.stockBatches]);
  const maint = useMemo(
    () =>
      computeMaintenanceStatuses(
        data.inspectionAssets,
        data.maintenanceSchedules || [],
        data.fuelUsageLogs || [],
      ),
    [data.inspectionAssets, data.maintenanceSchedules, data.fuelUsageLogs],
  );

  const overdueMaint = maint.filter((m) => m.status === 'Jatuh Tempo').length;
  const soonMaint = maint.filter((m) => m.status === 'Segera Servis').length;
  const maxVolume = Math.max(
    1,
    ...trends.map((t) => Math.max(t.inboundZak, t.outboundZak)),
  );
  const maxDwell = Math.max(1, ...trends.map((t) => t.avgDwellMinutes));

  return (
    <div className="space-y-4">
      {/* KPI Ringkas Manajer */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="w-3.5 h-3.5 text-emerald-700" />
            <span>SLA Rata-rata Bongkar/Muat</span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMinutesAsDuration(currentMonth?.avgDwellMinutes || 0)}
          </div>
          <div className="text-[11px] text-slate-500">
            {currentMonth?.trxCountWithDuration || 0} transaksi bulan {currentMonth?.shortLabel}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            <span>Akurasi Stok Opname</span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-800 mt-1">
            {currentMonth?.opnameAccuracyPct !== null && currentMonth?.opnameAccuracyPct !== undefined
              ? `${currentMonth.opnameAccuracyPct}%`
              : '-'}
          </div>
          <div className="text-[11px] text-slate-500">
            {currentMonth?.opnameCount || 0} hitung fisik bulan ini
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>Stok Mengendap (&gt;60 hr)</span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {aging.overdue60Zak.toLocaleString('id-ID')} zak
          </div>
          <div className="text-[11px] text-slate-500">
            {aging.overdue60Count} batch ({aging.overdue90Count} batch &gt;90 hr)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Wrench className="w-3.5 h-3.5 text-red-600" />
            <span>Perawatan Unit &amp; Biaya</span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            Rp {(currentMonth?.maintenanceCost || 0).toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500">
            <span className={overdueMaint > 0 ? 'font-bold text-red-700' : ''}>
              {overdueMaint} jatuh tempo
            </span>{' '}
            · {soonMaint} segera servis
          </div>
        </div>
      </div>

      {/* Grafik Tren 6 Bulan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Volume Masuk vs Keluar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-700" />
                Tren Volume Bongkar vs Muat (6 Bulan)
              </h3>
              <p className="text-[11px] text-slate-500">Perbandingan total zak masuk dan keluar</p>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1 text-slate-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0F3D24]" /> Masuk
              </span>
              <span className="inline-flex items-center gap-1 text-slate-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Keluar
              </span>
            </div>
          </div>

          <div className="h-44 flex items-end justify-between gap-2 pt-4 px-1 border-b border-slate-200">
            {trends.map((t) => {
              const inH = Math.max(t.inboundZak > 0 ? 4 : 0, Math.round((t.inboundZak / maxVolume) * 100));
              const outH = Math.max(t.outboundZak > 0 ? 4 : 0, Math.round((t.outboundZak / maxVolume) * 100));
              return (
                <div key={t.month} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="w-full flex items-end justify-center gap-1 h-full">
                    <div
                      className="w-3 sm:w-5 bg-[#0F3D24] rounded-t transition-all"
                      style={{ height: `${inH}%` }}
                      title={`${t.label} Masuk: ${t.inboundZak.toLocaleString('id-ID')} zak`}
                    />
                    <div
                      className="w-3 sm:w-5 bg-amber-500 rounded-t transition-all"
                      style={{ height: `${outH}%` }}
                      title={`${t.label} Keluar: ${t.outboundZak.toLocaleString('id-ID')} zak`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-mono text-slate-600">
            {trends.map((t) => (
              <div key={t.month} className="flex-1 text-center">
                <div className="font-semibold text-slate-800">{t.shortLabel}</div>
                <div className="text-[10px] text-slate-500 truncate">
                  {t.inboundZak}/{t.outboundZak}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Tren SLA Dwell Time */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-sky-700" />
              Rata-rata Waktu Bongkar / Muat (SLA)
            </h3>
            <p className="text-[11px] text-slate-500">Durasi rata-rata per transaksi (menit)</p>
          </div>

          <div className="h-44 flex items-end justify-between gap-2 pt-4 px-1 border-b border-slate-200">
            {trends.map((t) => {
              const h = Math.max(t.avgDwellMinutes > 0 ? 6 : 0, Math.round((t.avgDwellMinutes / maxDwell) * 100));
              return (
                <div key={t.month} className="flex-1 flex flex-col items-center gap-1 justify-end h-full">
                  {t.avgDwellMinutes > 0 && (
                    <span className="text-[10px] font-mono tabular-nums font-bold text-slate-700">
                      {t.avgDwellMinutes}m
                    </span>
                  )}
                  <div
                    className="w-6 sm:w-9 bg-sky-600 rounded-t transition-all"
                    style={{ height: `${h}%` }}
                    title={`${t.label}: rata-rata ${t.avgDwellMinutes} menit`}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-mono text-slate-600">
            {trends.map((t) => (
              <div key={t.month} className="flex-1 text-center font-semibold text-slate-800">
                {t.shortLabel}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tabel Tren Lengkap 6 Bulan */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-[#0F3D24] text-white">
          <h3 className="text-sm font-bold">Perbandingan Performa 6 Bulan Terakhir</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Bulan</th>
                <th className="py-2.5 px-4 font-semibold text-right">Masuk (Zak)</th>
                <th className="py-2.5 px-4 font-semibold text-right">Keluar (Zak)</th>
                <th className="py-2.5 px-4 font-semibold text-right">SLA Bongkar/Muat</th>
                <th className="py-2.5 px-4 font-semibold text-right">Akurasi Opname</th>
                <th className="py-2.5 px-4 font-semibold text-right">Solar (L / L-jam)</th>
                <th className="py-2.5 px-4 font-semibold text-right">Inspeksi Layak</th>
                <th className="py-2.5 px-4 font-semibold text-right">Biaya Servis</th>
                <th className="py-2.5 px-4 font-semibold text-right">Rata-rata KPI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trends.map((t) => (
                <tr key={t.month} className="hover:bg-emerald-50/30">
                  <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">{t.label}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-800 font-semibold">
                    {t.inboundZak.toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800 font-semibold">
                    {t.outboundZak.toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatMinutesAsDuration(t.avgDwellMinutes)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {t.opnameAccuracyPct !== null ? `${t.opnameAccuracyPct}%` : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {t.fuelLiter > 0
                      ? `${t.fuelLiter.toLocaleString('id-ID')} L (${t.fuelAvgPerHour ?? '-'})`
                      : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {t.inspectionLayakPct !== null ? `${t.inspectionLayakPct}%` : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    Rp {t.maintenanceCost.toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-900">
                    {t.kpiAvgScore !== null ? t.kpiAvgScore : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ringkasan Aging Stok & Batch Mengendap */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Distribusi Aging Stok Aktif</h3>
            <span className="text-[11px] font-mono text-slate-600">
              Rata-rata umur: <strong>{aging.avgAgeDays} hari</strong>
            </span>
          </div>
          <div className="space-y-2.5">
            {aging.buckets.map((b) => {
              const pct = aging.totalActiveZak > 0 ? Math.round((b.totalZak / aging.totalActiveZak) * 100) : 0;
              return (
                <div key={b.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{b.label}</span>
                    <span className="font-mono tabular-nums text-slate-900 font-semibold">
                      {b.totalZak.toLocaleString('id-ID')} zak · {b.batchCount} batch ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${AGING_BUCKET_META[b.key].barClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Batch Mengendap (&gt;60 Hari)</h3>
            <span className="text-xs font-mono font-bold text-amber-700">
              {aging.slowMovingBatches.length} batch
            </span>
          </div>
          {aging.slowMovingBatches.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-700 font-medium">
              Tidak ada stok yang mengendap lebih dari 60 hari. Perputaran FIFO sehat.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {aging.slowMovingBatches.slice(0, 12).map((b) => (
                <div key={b.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-emerald-900 truncate">
                      {b.kodeSku} · {b.lokasiKode}
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {b.namaBarang} · Masuk {formatDateShort(b.tanggalMasuk)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold font-mono ${AGING_BUCKET_META[b.bucket].badgeClass}`}
                    >
                      {b.ageDays} hr
                    </span>
                    <div className="font-mono text-[11px] text-slate-700 mt-0.5">
                      {b.sisaZak.toLocaleString('id-ID')} zak
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
