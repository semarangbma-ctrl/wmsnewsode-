import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Boxes,
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarOff,
  CheckCircle2,
  Clock,
  Flame,
  Fuel,
  History,
  Layers,
  MapPin,
  Package,
  ReceiptText,
  ShieldCheck,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { formatDateShort, formatMonthShort, getLocalTodayIso } from '../lib/dateUtils';
import { sortBatchesFifo } from '../lib/fifoEngine';
import {
  computeExecutiveMonthlyTrends,
  computeMaintenanceStatuses,
  formatMinutesAsDuration,
  summarizeStockAging,
} from '../lib/managerUtils';
import { summarizeConsumables, summarizeFuelByUnit } from '../lib/operationalUtils';
import { WmsDataset } from '../services/wmsService';
import {
  ConsumableCategory,
  DEFAULT_ANNUAL_LEAVE_QUOTA,
  KG_PER_ZAK,
  KPI_POSITION_META,
  LEAVE_TYPE_META,
  MasterLocation,
  StockBatch,
  WAREHOUSE_AREAS,
} from '../types/wms';
import { LotBadges } from './LotBadges';
import { MenuId } from './Sidebar';

interface DashboardViewProps {
  data: WmsDataset;
  allowedMenus?: MenuId[];
  onNavigate: (menu: MenuId, areaFilter?: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  allowedMenus,
  onNavigate,
}) => {
  const canSeeOperationalMaterials = Boolean(
    allowedMenus?.includes('kartu-stok-operasional'),
  );
  const [activeTab, setActiveTab] = useState<'ringkasan' | 'denah' | 'perlengkapan'>('ringkasan');
  const [skuSearch, setSkuSearch] = useState('');
  const [loadFilter, setLoadFilter] = useState<'Semua' | 'Belum' | 'Selesai'>('Semua');
  const [unloadFilter, setUnloadFilter] = useState<'Semua' | 'Belum' | 'Selesai'>('Semua');
  const [leaveFilter, setLeaveFilter] = useState<'hari_ini' | 'menunggu' | 'bulan_ini'>('hari_ini');
  const [mapFilter, setMapFilter] = useState<'Semua' | 'Kosong' | 'Terisi' | 'Penuh'>('Semua');
  const [selectedLoc, setSelectedLoc] = useState<MasterLocation | null>(null);

  const activeBatches = useMemo(
    () => sortBatchesFifo(data.stockBatches.filter((b) => b.sisaZak > 0 && b.status === 'Tersedia')),
    [data.stockBatches],
  );

  const totalZak = useMemo(() => activeBatches.reduce((sum, b) => sum + b.sisaZak, 0), [activeBatches]);
  const totalKg = useMemo(
    () =>
      activeBatches.reduce(
        (sum, b) => sum + (typeof b.sisaKg === 'number' ? b.sisaKg : b.sisaZak * KG_PER_ZAK),
        0,
      ),
    [activeBatches],
  );

  const skuStockSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        kodeSku: string;
        namaBarang: string;
        grade: string;
        jumlahZak: number;
        jumlahKg: number;
      }
    >();
    const skuMasterMap = new Map<string, { namaBarang: string; grade: string }>();
    for (const s of data.skus) {
      skuMasterMap.set(s.kodeSku.trim().toUpperCase(), {
        namaBarang: s.namaBarang,
        grade: (s.grade || '').trim(),
      });
    }
    for (const b of activeBatches) {
      const skuKey = b.kodeSku.trim().toUpperCase();
      const master = skuMasterMap.get(skuKey);
      const gradeVal = (b.grade || master?.grade || '').trim() || '-';
      const groupKey = `${skuKey}__${gradeVal.toUpperCase()}`;
      const kg = typeof b.sisaKg === 'number' ? b.sisaKg : b.sisaZak * KG_PER_ZAK;
      const existing = map.get(groupKey) ?? {
        kodeSku: b.kodeSku,
        namaBarang: master?.namaBarang ?? b.namaBarang,
        grade: gradeVal,
        jumlahZak: 0,
        jumlahKg: 0,
      };
      existing.jumlahZak += b.sisaZak;
      existing.jumlahKg += kg;
      map.set(groupKey, existing);
    }
    return Array.from(map.values())
      .filter((item) => item.jumlahKg > 0)
      .sort(
        (a, b) =>
          b.jumlahKg - a.jumlahKg ||
          a.kodeSku.localeCompare(b.kodeSku) ||
          a.grade.localeCompare(b.grade),
      );
  }, [activeBatches, data.skus]);

  const filteredSkuSummary = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return skuStockSummary;
    return skuStockSummary.filter(
      (item) =>
        item.kodeSku.toLowerCase().includes(q) ||
        item.namaBarang.toLowerCase().includes(q) ||
        item.grade.toLowerCase().includes(q),
    );
  }, [skuStockSummary, skuSearch]);

  const WAREHOUSE_MAX_CAPACITY_KG = 7_825_000;
  const utilizationPct =
    WAREHOUSE_MAX_CAPACITY_KG > 0 ? (totalKg / WAREHOUSE_MAX_CAPACITY_KG) * 100 : 0;
  const utilizationPctLabel = utilizationPct.toLocaleString('id-ID', {
    maximumFractionDigits: 2,
  });

  const activeQueues = useMemo(
    () => data.dockQueues.filter((q) => q.status !== 'Selesai'),
    [data.dockQueues],
  );

  const pendingSchedules = useMemo(
    () => ({
      bongkar: data.unloadSchedules.filter((u) => u.status !== 'Selesai').length,
      muat: data.loadSchedules.filter((l) => l.status !== 'Selesai').length,
    }),
    [data.unloadSchedules, data.loadSchedules],
  );

  const canSeeInspections = useMemo(
    () =>
      !allowedMenus ||
      allowedMenus.some((m) =>
        ['cek-apar', 'cek-forklift', 'cek-genset', 'cek-mesin-wrapp', 'cek-bangunan', 'cek-kebersihan'].includes(
          m,
        ),
      ),
    [allowedMenus],
  );

  const inspectionStats = useMemo(() => {
    const total = data.inspectionAssets.length;
    const layak = data.inspectionAssets.filter((a) => a.statusKondisi === 'Layak').length;
    const warning = data.inspectionAssets.filter(
      (a) => a.statusKondisi === 'Perlu Perbaikan' || a.statusKondisi === 'Tidak Layak',
    ).length;
    return { total, layak, warning };
  }, [data.inspectionAssets]);

  const managerSnapshot = useMemo(() => {
    const aging = summarizeStockAging(activeBatches);
    const maint = computeMaintenanceStatuses(
      data.inspectionAssets,
      data.maintenanceSchedules || [],
      data.fuelUsageLogs || [],
    );
    const overdueMaint = maint.filter((m) => m.status === 'Jatuh Tempo').length;
    const soonMaint = maint.filter((m) => m.status === 'Segera Servis').length;
    const trends = computeExecutiveMonthlyTrends(data, 1);
    const currentTrend = trends[0];
    return {
      overdue60Count: aging.overdue60Count,
      overdue60Zak: aging.overdue60Zak,
      overdueMaint,
      soonMaint,
      avgDwellLabel: formatMinutesAsDuration(currentTrend?.avgDwellMinutes || 0),
      auditCount: (data.auditLogs || []).length,
    };
  }, [activeBatches, data]);

  const canSeeAudit = Boolean(allowedMenus?.includes('audit-trail'));
  const canSeeMaintenance = Boolean(allowedMenus?.includes('perawatan-unit'));
  const canSeeReports = Boolean(allowedMenus?.includes('laporan-bulanan'));
  const canSeeLeave = Boolean(allowedMenus?.includes('cuti-ijin'));

  const locationUsageMap = useMemo(() => {
    const map = new Map<string, { usedZak: number; batches: StockBatch[] }>();
    for (const b of activeBatches) {
      const entry = map.get(b.lokasiKode) ?? { usedZak: 0, batches: [] };
      entry.usedZak += b.sisaZak;
      entry.batches.push(b);
      map.set(b.lokasiKode, entry);
    }
    return map;
  }, [activeBatches]);

  const occupancyCounts = useMemo(() => {
    let kosong = 0;
    let terisi = 0;
    let penuh = 0;
    for (const loc of data.locations) {
      const used = locationUsageMap.get(loc.kodeArea)?.usedZak ?? 0;
      if (used === 0) kosong++;
      else if (used >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0) penuh++;
      else terisi++;
    }
    return { kosong, terisi, penuh };
  }, [data.locations, locationUsageMap]);

  const groupedLocations = useMemo(() => {
    const areaOrder: string[] = [...WAREHOUSE_AREAS];
    const groups = new Map<string, MasterLocation[]>();
    for (const area of areaOrder) {
      groups.set(area, []);
    }
    for (const loc of data.locations) {
      const used = locationUsageMap.get(loc.kodeArea)?.usedZak ?? 0;
      const isFull = used >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0;
      const isPartial = used > 0 && !isFull;

      if (mapFilter === 'Kosong' && used !== 0) continue;
      if (mapFilter === 'Terisi' && !isPartial) continue;
      if (mapFilter === 'Penuh' && !isFull) continue;

      if (!groups.has(loc.area)) {
        groups.set(loc.area, []);
      }
      groups.get(loc.area)!.push(loc);
    }
    return Array.from(groups.entries()).filter(([, locs]) => locs.length > 0);
  }, [data.locations, locationUsageMap, mapFilter]);

  const jenisBreakdown = useMemo(() => {
    const counts = { Bukit: 0, Alokasi: 0, Tokoplas: 0 };
    for (const b of activeBatches) {
      counts[b.jenis] = (counts[b.jenis] ?? 0) + b.sisaZak;
    }
    return counts;
  }, [activeBatches]);

  const todayIso = getLocalTodayIso();

  const dashboardLoadSchedules = useMemo(
    () =>
      data.loadSchedules.filter(
        (s) => s.status !== 'Selesai' || (s.tanggal || '').slice(0, 10) === todayIso,
      ),
    [data.loadSchedules, todayIso],
  );

  const dashboardUnloadSchedules = useMemo(
    () =>
      data.unloadSchedules.filter(
        (s) => s.status !== 'Selesai' || (s.tanggal || '').slice(0, 10) === todayIso,
      ),
    [data.unloadSchedules, todayIso],
  );

  const loadScheduleStats = useMemo(() => {
    const selesai = dashboardLoadSchedules.filter((s) => s.status === 'Selesai').length;
    const belum = dashboardLoadSchedules.length - selesai;
    return { total: dashboardLoadSchedules.length, selesai, belum };
  }, [dashboardLoadSchedules]);

  const unloadScheduleStats = useMemo(() => {
    const selesai = dashboardUnloadSchedules.filter((s) => s.status === 'Selesai').length;
    const belum = dashboardUnloadSchedules.length - selesai;
    return { total: dashboardUnloadSchedules.length, selesai, belum };
  }, [dashboardUnloadSchedules]);

  const filteredLoadSchedules = useMemo(() => {
    return [...dashboardLoadSchedules]
      .filter((s) => {
        if (loadFilter === 'Belum') return s.status !== 'Selesai';
        if (loadFilter === 'Selesai') return s.status === 'Selesai';
        return true;
      })
      .sort((a, b) => {
        const aDone = a.status === 'Selesai' ? 1 : 0;
        const bDone = b.status === 'Selesai' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return b.tanggal.localeCompare(a.tanggal);
      });
  }, [dashboardLoadSchedules, loadFilter]);

  const filteredUnloadSchedules = useMemo(() => {
    return [...dashboardUnloadSchedules]
      .filter((s) => {
        if (unloadFilter === 'Belum') return s.status !== 'Selesai';
        if (unloadFilter === 'Selesai') return s.status === 'Selesai';
        return true;
      })
      .sort((a, b) => {
        const aDone = a.status === 'Selesai' ? 1 : 0;
        const bDone = b.status === 'Selesai' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return b.tanggal.localeCompare(a.tanggal);
      });
  }, [dashboardUnloadSchedules, unloadFilter]);

  const currentMonth = useMemo(() => todayIso.slice(0, 7), [todayIso]);

  const consumableSummaries = useMemo(() => {
    if (!canSeeOperationalMaterials) return null;
    return summarizeConsumables(data.consumableStockLogs || [], currentMonth);
  }, [canSeeOperationalMaterials, data.consumableStockLogs, currentMonth]);

  const fuelOverview = useMemo(() => {
    if (!canSeeOperationalMaterials) return null;
    const monthFuel = (data.fuelUsageLogs || []).filter((f) => f.tanggal.startsWith(currentMonth));
    const flSummary = summarizeFuelByUnit(monthFuel, data.inspectionAssets || [], 'FORKLIFT');
    const gsSummary = summarizeFuelByUnit(monthFuel, data.inspectionAssets || [], 'GENSET');
    const flSolar = flSummary.reduce((s, u) => s + u.totalSolarLiter, 0);
    const flJam = flSummary.reduce((s, u) => s + u.totalJamJalan, 0);
    const gsSolar = gsSummary.reduce((s, u) => s + u.totalSolarLiter, 0);
    const borosUnits = [...flSummary, ...gsSummary]
      .filter((u) => u.statusEfisiensi === 'Boros')
      .map((u) => u.kodeUnit);
    return { flSolar, flJam, gsSolar, borosUnits };
  }, [canSeeOperationalMaterials, data.fuelUsageLogs, data.inspectionAssets, currentMonth]);

  const leaveOverview = useMemo(() => {
    if (!canSeeLeave) return null;
    const records = data.leaveRecords || [];
    const activeYear = todayIso.slice(0, 4);
    const activeEmployees = (data.kpiEmployees || []).filter((e) => e.aktif);

    const sortByDateDesc = <T extends { tanggalMulai: string; updatedAt: string }>(list: T[]) =>
      [...list].sort(
        (a, b) =>
          b.tanggalMulai.localeCompare(a.tanggalMulai) ||
          b.updatedAt.localeCompare(a.updatedAt),
      );

    const todayRecords = sortByDateDesc(
      records.filter((r) => {
        if (r.status === 'Ditolak') return false;
        const end = r.tanggalSelesai || r.tanggalMulai;
        return r.tanggalMulai <= todayIso && end >= todayIso;
      }),
    );

    const pendingRecords = sortByDateDesc(records.filter((r) => r.status === 'Menunggu'));

    const monthRecords = sortByDateDesc(
      records.filter((r) => r.tanggalMulai.startsWith(currentMonth)),
    );

    const cutiHariBulanIni =
      Math.round(
        monthRecords
          .filter((r) => r.tipe === 'CUTI' && r.status === 'Disetujui')
          .reduce((s, r) => s + (r.jumlahHari || 0), 0) * 10,
      ) / 10;

    const ijinTelatMonth = monthRecords.filter(
      (r) => r.tipe === 'IJIN_TELAT' && r.status !== 'Ditolak',
    );
    const ijinTidakMasukMonth = monthRecords.filter(
      (r) => r.tipe === 'IJIN_TIDAK_MASUK' && r.status !== 'Ditolak',
    );

    const lowQuotaEmployees = activeEmployees.filter((emp) => {
      const kuota =
        typeof emp.kuotaCutiTahunan === 'number'
          ? emp.kuotaCutiTahunan
          : DEFAULT_ANNUAL_LEAVE_QUOTA;
      const used = records
        .filter(
          (r) =>
            r.employeeId === emp.id &&
            r.tipe === 'CUTI' &&
            r.status === 'Disetujui' &&
            r.tanggalMulai.startsWith(`${activeYear}-`),
        )
        .reduce((s, r) => s + (r.jumlahHari || 0), 0);
      return kuota - used <= 3;
    });

    const displayedRecords =
      leaveFilter === 'hari_ini'
        ? todayRecords
        : leaveFilter === 'menunggu'
          ? pendingRecords
          : monthRecords;

    return {
      todayRecords,
      pendingRecords,
      monthRecords,
      cutiHariBulanIni,
      ijinTelatCount: ijinTelatMonth.length,
      ijinTelatMenit: ijinTelatMonth.reduce((s, r) => s + (r.menitTelat || 0), 0),
      ijinTidakMasukCount: ijinTidakMasukMonth.length,
      lowQuotaCount: lowQuotaEmployees.length,
      displayedRecords,
    };
  }, [canSeeLeave, data.leaveRecords, data.kpiEmployees, todayIso, currentMonth, leaveFilter]);

  const formatLeaveDuration = (rec: { tipe: 'CUTI' | 'IJIN_TELAT' | 'IJIN_TIDAK_MASUK'; jumlahHari: number; menitTelat: number }) => {
    if (rec.tipe === 'IJIN_TELAT') return `${rec.menitTelat || 0} menit`;
    const val = (rec.jumlahHari || 0).toLocaleString('id-ID', { maximumFractionDigits: 1 });
    return `${val} hari`;
  };

  const selectedLocUsage = selectedLoc ? locationUsageMap.get(selectedLoc.kodeArea) : undefined;

  const effectiveTab =
    activeTab === 'perlengkapan' && !canSeeOperationalMaterials ? 'ringkasan' : activeTab;

  return (
    <div className="space-y-4">
      {/* 1. Ringkasan Angka Utama (4 KPI) */}
      <section className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="relative overflow-hidden bg-gradient-to-br from-emerald-50/80 via-white to-white border border-emerald-200/80 rounded-xl p-4 sm:p-5 shadow-xs hover:shadow-sm transition-shadow flex flex-col justify-between">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500" />
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-900/80">
            <span>Total Stok Gudang</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {totalZak.toLocaleString('id-ID')}
            </span>
            <span className="text-xs sm:text-sm font-semibold text-emerald-700">Zak</span>
          </div>
          <div className="mt-1.5 text-xs text-emerald-800/80 font-mono tabular-nums">
            {totalKg.toLocaleString('id-ID')} kg
          </div>
        </div>

        <div
          className="relative overflow-hidden bg-gradient-to-br from-amber-50/80 via-white to-white border border-amber-200/80 rounded-xl p-4 sm:p-5 shadow-xs hover:shadow-sm transition-shadow flex flex-col justify-between"
          title={`${totalKg.toLocaleString('id-ID')} kg / ${WAREHOUSE_MAX_CAPACITY_KG.toLocaleString('id-ID')} kg`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 to-orange-500" />
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-900/80">
            <span>Utilisasi Gudang</span>
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 min-w-0">
            <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums shrink-0">
              {utilizationPctLabel}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full bg-amber-100/80 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 via-teal-500 to-amber-500 rounded-full transition-all"
              style={{ width: `${Math.min(100, utilizationPct)}%` }}
            />
          </div>
        </div>

        <div className="relative overflow-hidden bg-gradient-to-br from-sky-50/80 via-white to-white border border-sky-200/80 rounded-xl p-4 sm:p-5 shadow-xs hover:shadow-sm transition-shadow flex flex-col justify-between">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-500 to-blue-600" />
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-sky-900/80">
            <span>Antrian Aktif</span>
            <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {activeQueues.length}
            </span>
            <span className="text-xs sm:text-sm font-semibold text-sky-700">Truk</span>
          </div>
          <div className="mt-1.5 text-xs text-sky-900/75 font-mono tabular-nums">
            {activeQueues.filter((q) => q.tipe === 'Bongkar').length} Bongkar ·{' '}
            {activeQueues.filter((q) => q.tipe === 'Muat').length} Muat
          </div>
        </div>

        {canSeeInspections ? (
          <div
            className={`relative overflow-hidden bg-gradient-to-br ${
              inspectionStats.warning > 0
                ? 'from-rose-50/80 border-rose-200/80'
                : 'from-indigo-50/80 border-indigo-200/80'
            } via-white to-white border rounded-xl p-4 sm:p-5 shadow-xs hover:shadow-sm transition-shadow flex flex-col justify-between`}
          >
            <div
              className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${
                inspectionStats.warning > 0
                  ? 'from-rose-500 to-orange-500'
                  : 'from-indigo-500 to-violet-500'
              }`}
            />
            <div
              className={`flex items-center justify-between gap-2 text-xs font-semibold ${
                inspectionStats.warning > 0 ? 'text-rose-900/80' : 'text-indigo-900/80'
              }`}
            >
              <span>Kondisi Fasilitas</span>
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  inspectionStats.warning > 0
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-indigo-100 text-indigo-700'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {inspectionStats.layak}
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                / {inspectionStats.total} layak
              </span>
            </div>
            <div className="mt-1.5 text-xs">
              {inspectionStats.warning > 0 ? (
                <span className="text-rose-700 font-semibold">{inspectionStats.warning} perlu tindakan</span>
              ) : (
                <span className="text-emerald-700 font-semibold">Semua aset aman</span>
              )}
            </div>
          </div>
        ) : (
          <div className="relative overflow-hidden bg-gradient-to-br from-indigo-50/80 via-white to-white border border-indigo-200/80 rounded-xl p-4 sm:p-5 shadow-xs hover:shadow-sm transition-shadow flex flex-col justify-between">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500 to-violet-500" />
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-900/80">
              <span>Jadwal Pending</span>
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <CalendarArrowUp className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {pendingSchedules.bongkar + pendingSchedules.muat}
              </span>
              <span className="text-xs sm:text-sm font-semibold text-indigo-700">Jadwal</span>
            </div>
            <div className="mt-1.5 text-xs text-indigo-900/75 font-mono tabular-nums">
              {pendingSchedules.bongkar} Bongkar · {pendingSchedules.muat} Muat
            </div>
          </div>
        )}
      </section>

      {/* Ringkasan Cepat Kontrol Manajer */}
      {(canSeeMaintenance || canSeeAudit || canSeeReports) && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('stok-fifo')}
            className="text-left bg-white hover:bg-amber-50/60 border border-amber-200/70 rounded-xl px-4 py-3 shadow-xs hover:shadow-sm flex items-center justify-between gap-2 transition-all"
          >
            <div>
              <div className="text-[11px] font-semibold text-amber-800/80">Aging Stok (&gt;60 Hari)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {managerSnapshot.overdue60Zak.toLocaleString('id-ID')} zak
              </div>
              <div className={`text-[11px] ${managerSnapshot.overdue60Count > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-medium'}`}>
                {managerSnapshot.overdue60Count > 0 ? `${managerSnapshot.overdue60Count} batch mengendap` : 'Semua stok segar'}
              </div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Clock className="w-4.5 h-4.5" />
            </div>
          </button>

          {canSeeMaintenance && (
            <button
              type="button"
              onClick={() => onNavigate('perawatan-unit')}
              className={`text-left bg-white border rounded-xl px-4 py-3 shadow-xs hover:shadow-sm flex items-center justify-between gap-2 transition-all ${
                managerSnapshot.overdueMaint > 0
                  ? 'border-rose-200/80 hover:bg-rose-50/60'
                  : 'border-orange-200/70 hover:bg-orange-50/60'
              }`}
            >
              <div>
                <div className={`text-[11px] font-semibold ${managerSnapshot.overdueMaint > 0 ? 'text-rose-800/80' : 'text-orange-800/80'}`}>Jadwal Servis HM</div>
                <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {managerSnapshot.overdueMaint + managerSnapshot.soonMaint} unit perlu perhatian
                </div>
                <div className={`text-[11px] ${managerSnapshot.overdueMaint > 0 ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-medium'}`}>
                  {managerSnapshot.overdueMaint} jatuh tempo · {managerSnapshot.soonMaint} segera
                </div>
              </div>
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                managerSnapshot.overdueMaint > 0 ? 'bg-rose-100 text-rose-700' : 'bg-orange-100 text-orange-700'
              }`}>
                <Wrench className="w-4.5 h-4.5" />
              </div>
            </button>
          )}

          {canSeeReports && (
            <button
              type="button"
              onClick={() => onNavigate('laporan-bulanan')}
              className="text-left bg-white hover:bg-sky-50/60 border border-sky-200/70 rounded-xl px-4 py-3 shadow-xs hover:shadow-sm flex items-center justify-between gap-2 transition-all"
            >
              <div>
                <div className="text-[11px] font-semibold text-sky-800/80">SLA Bongkar / Muat</div>
                <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {managerSnapshot.avgDwellLabel}
                </div>
                <div className="text-[11px] text-sky-700 font-semibold">Lihat tren 6 bulan →</div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4" />
              </div>
            </button>
          )}

          {canSeeAudit && (
            <button
              type="button"
              onClick={() => onNavigate('audit-trail')}
              className="text-left bg-white hover:bg-indigo-50/60 border border-indigo-200/70 rounded-xl px-4 py-3 shadow-xs hover:shadow-sm flex items-center justify-between gap-2 transition-all"
            >
              <div>
                <div className="text-[11px] font-semibold text-indigo-800/80">Audit Trail Sistem</div>
                <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {managerSnapshot.auditCount.toLocaleString('id-ID')} aktivitas
                </div>
                <div className="text-[11px] text-indigo-700 font-medium">Rekam jejak otomatis</div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <History className="w-4.5 h-4.5" />
              </div>
            </button>
          )}
        </section>
      )}

      {/* 2. Navigasi Tab Dashboard & Aksi Cepat dalam 1 Baris */}
      <section className="bg-white border border-slate-200/90 shadow-xs rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100/90 rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('ringkasan')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              effectiveTab === 'ringkasan'
                ? 'bg-gradient-to-r from-[#0F3D24] to-[#175B37] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ringkasan Stok &amp; Jadwal
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('denah')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              effectiveTab === 'denah'
                ? 'bg-gradient-to-r from-[#0F3D24] to-[#175B37] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Denah Rak ({data.locations.length})
          </button>
          {canSeeOperationalMaterials && (
            <button
              type="button"
              onClick={() => setActiveTab('perlengkapan')}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                effectiveTab === 'perlengkapan'
                  ? 'bg-gradient-to-r from-[#0F3D24] to-[#175B37] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Solar &amp; Perlengkapan
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('jadwal-bongkar')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold shadow-xs transition-all whitespace-nowrap shrink-0"
          >
            <CalendarArrowDown className="w-3.5 h-3.5 text-amber-200 shrink-0" />
            Jadwal Bongkar
          </button>
          <button
            type="button"
            onClick={() => onNavigate('jadwal-muatan')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 text-[#0F3D24] text-xs font-bold shadow-xs transition-all whitespace-nowrap shrink-0"
          >
            <CalendarArrowUp className="w-3.5 h-3.5 shrink-0" />
            Jadwal Muat
          </button>
          <button
            type="button"
            onClick={() => onNavigate('barang-masuk')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 hover:bg-sky-100 text-sky-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Barang Masuk
          </button>
          <button
            type="button"
            onClick={() => onNavigate(canSeeInspections ? 'cek-apar' : 'barang-keluar')}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              canSeeInspections
                ? 'bg-rose-50 border-rose-200 hover:bg-rose-100 text-rose-900'
                : 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100 text-indigo-900'
            }`}
          >
            {canSeeInspections ? (
              <>
                <Flame className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                Inspeksi APAR
              </>
            ) : (
              <>
                <ReceiptText className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                Barang Keluar
              </>
            )}
          </button>
        </div>
      </section>

      {/* 3A. TAB RINGKASAN STOK & JADWAL */}
      {effectiveTab === 'ringkasan' && (
        <div className="space-y-4">
          {/* Baris 1: Total Stok Gudang */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            {/* Total Stok Gudang per SKU */}
            <div className="xl:col-span-12 bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-emerald-50/75 via-white to-white border-b border-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-emerald-950">
                    Total Stok Gudang ({skuStockSummary.length} SKU Aktif)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Stok 0 kg tidak ditampilkan · Bukit {jenisBreakdown.Bukit} · Alokasi {jenisBreakdown.Alokasi} · Tokoplas {jenisBreakdown.Tokoplas} zak
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {skuStockSummary.length > 5 && (
                    <input
                      type="text"
                      value={skuSearch}
                      onChange={(e) => setSkuSearch(e.target.value)}
                      placeholder="Cari SKU / barang..."
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg w-40 focus:outline-none focus:border-emerald-600"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('stok-fifo')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950 whitespace-nowrap shrink-0"
                  >
                    Stok FIFO
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Mobile */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredSkuSummary.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Tidak ada SKU dengan stok di atas 0 kg.
                  </div>
                ) : (
                  filteredSkuSummary.map((item) => (
                    <div
                      key={`${item.kodeSku}__${item.grade}`}
                      className="px-4 py-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-mono font-semibold text-emerald-900">{item.kodeSku}</span>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-600">{item.grade}</span>
                        </div>
                        <div className="text-xs font-medium text-slate-800 truncate">{item.namaBarang}</div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-xs font-bold text-slate-900">
                          {item.jumlahZak.toLocaleString('id-ID')} zak
                        </div>
                        <div className="text-[11px] font-semibold text-emerald-800">
                          {item.jumlahKg.toLocaleString('id-ID')} kg
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop */}
              <div className="hidden md:block overflow-x-auto max-h-[360px] overflow-y-auto flex-1">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Kode SKU</th>
                      <th className="py-2.5 px-3 font-semibold">Nama Barang</th>
                      <th className="py-2.5 px-3 font-semibold">Grade</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Zak</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Kg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSkuSummary.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-500">
                          Tidak ada SKU dengan stok di atas 0 kg.
                        </td>
                      </tr>
                    ) : (
                      filteredSkuSummary.map((item) => (
                        <tr key={`${item.kodeSku}__${item.grade}`} className="hover:bg-emerald-50/40">
                          <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {item.kodeSku}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-800">{item.namaBarang}</td>
                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{item.grade}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                            {item.jumlahZak.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right font-semibold text-emerald-800">
                            {item.jumlahKg.toLocaleString('id-ID')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {skuStockSummary.length > 0 && (
                    <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900 sticky bottom-0">
                      <tr>
                        <td colSpan={3} className="py-2.5 px-4">
                          Total ({skuStockSummary.length} item)
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {totalZak.toLocaleString('id-ID')}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-emerald-900">
                          {totalKg.toLocaleString('id-ID')}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

          </section>

          {/* Baris 2: Daftar Jadwal Muat & Jadwal Bongkar beserta Status Selesai */}
          <section className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            {/* Daftar Jadwal Muat */}
            <div className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-amber-50/80 via-white to-white border-b border-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-amber-950">
                    Daftar Jadwal Muat ({loadScheduleStats.total})
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    Hari ini ({formatDateShort(todayIso)}) &amp; status belum · {loadScheduleStats.belum} belum · {loadScheduleStats.selesai} selesai hari ini
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'Semua', label: 'Semua' },
                        { id: 'Belum', label: 'Belum' },
                        { id: 'Selesai', label: 'Selesai' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setLoadFilter(f.id)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                          loadFilter === f.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('jadwal-muatan')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950 whitespace-nowrap shrink-0"
                  >
                    Kelola
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {filteredLoadSchedules.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Tidak ada jadwal muat hari ini atau yang berstatus belum selesai.
                </div>
              ) : (
                <>
                  {/* Mobile */}
                  <div className="md:hidden divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                    {filteredLoadSchedules.map((s) => {
                      const isDone = s.status === 'Selesai';
                      return (
                        <div key={s.id} className="px-4 py-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-slate-900">
                              {s.noDo || '-'} · {formatDateShort(s.tanggal)}
                            </span>
                            {isDone ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Sudah Selesai Muat
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 whitespace-nowrap">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Belum Selesai ({s.status})
                              </span>
                            )}
                          </div>
                          <div className="font-medium text-slate-800 truncate">
                            {s.namaBarang}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="truncate">{s.namaCustomer || '-'}</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-800 shrink-0">
                              {s.jumlahZak.toLocaleString('id-ID')} zak
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop */}
                  <div className="hidden md:block overflow-x-auto max-h-[340px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Tanggal &amp; DO</th>
                          <th className="py-2.5 px-3 font-semibold">Barang &amp; Customer</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Zak</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Status Muat</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredLoadSchedules.map((s) => {
                          const isDone = s.status === 'Selesai';
                          return (
                            <tr key={s.id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-4 whitespace-nowrap align-top">
                                <div className="font-mono font-semibold text-slate-900">{s.noDo || '-'}</div>
                                <div className="text-[11px] font-mono text-slate-500">{formatDateShort(s.tanggal)}</div>
                              </td>
                              <td className="py-2.5 px-3 align-top">
                                <div className="font-medium text-slate-900">
                                  {s.namaBarang}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {s.namaCustomer || '-'}
                                  {s.noMobil ? ` · ${s.noMobil}` : ''}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap align-top">
                                {s.jumlahZak.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap align-top">
                                {isDone ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    Sudah Selesai Muat
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                    Belum Selesai ({s.status})
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Daftar Jadwal Bongkar */}
            <div className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-sky-50/80 via-white to-white border-b border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-sky-950">
                    Daftar Jadwal Bongkar ({unloadScheduleStats.total})
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    Hari ini ({formatDateShort(todayIso)}) &amp; status belum · {unloadScheduleStats.belum} belum · {unloadScheduleStats.selesai} selesai hari ini
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'Semua', label: 'Semua' },
                        { id: 'Belum', label: 'Belum' },
                        { id: 'Selesai', label: 'Selesai' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setUnloadFilter(f.id)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                          unloadFilter === f.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('jadwal-bongkar')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950 whitespace-nowrap shrink-0"
                  >
                    Kelola
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {filteredUnloadSchedules.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Tidak ada jadwal bongkar hari ini atau yang berstatus belum selesai.
                </div>
              ) : (
                <>
                  {/* Mobile */}
                  <div className="md:hidden divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                    {filteredUnloadSchedules.map((s) => {
                      const isDone = s.status === 'Selesai';
                      return (
                        <div key={s.id} className="px-4 py-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-slate-900">
                              {s.noPoSuratJalan || '-'} · {formatDateShort(s.tanggal)}
                            </span>
                            {isDone ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Sudah Selesai Bongkar
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 whitespace-nowrap">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Belum Selesai ({s.status})
                              </span>
                            )}
                          </div>
                          <div className="font-medium text-slate-800 truncate">
                            {s.namaBarang}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="truncate">{s.noMobil || '-'}</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-800 shrink-0">
                              {s.jumlahZak.toLocaleString('id-ID')} zak
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop */}
                  <div className="hidden md:block overflow-x-auto max-h-[340px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Tanggal &amp; PO/SJ</th>
                          <th className="py-2.5 px-3 font-semibold">Nama Barang</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Zak</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Status Bongkar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredUnloadSchedules.map((s) => {
                          const isDone = s.status === 'Selesai';
                          return (
                            <tr key={s.id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-4 whitespace-nowrap align-top">
                                <div className="font-mono font-semibold text-slate-900">
                                  {s.noPoSuratJalan || '-'}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">{formatDateShort(s.tanggal)}</div>
                              </td>
                              <td className="py-2.5 px-3 align-top">
                                <div className="font-medium text-slate-900">
                                  {s.namaBarang}
                                </div>
                                {s.noMobil ? (
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    {s.noMobil}
                                  </div>
                                ) : null}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap align-top">
                                {s.jumlahZak.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap align-top">
                                {isDone ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    Sudah Selesai Bongkar
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                    Belum Selesai ({s.status})
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Baris 3: Cuti & Ijin Karyawan */}
          {canSeeLeave && leaveOverview && (
            <section className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-violet-50/80 via-white to-white border-b border-violet-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                    <CalendarOff className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-violet-950">
                      Cuti &amp; Ijin Karyawan
                    </h3>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Hari ini: {leaveOverview.todayRecords.length} orang · Menunggu: {leaveOverview.pendingRecords.length} · Bulan ini ({formatMonthShort(currentMonth)}): {leaveOverview.cutiHariBulanIni.toLocaleString('id-ID', { maximumFractionDigits: 1 })} hr cuti · {leaveOverview.ijinTelatCount} telat ({leaveOverview.ijinTelatMenit} mnt) · {leaveOverview.ijinTidakMasukCount} tidak masuk
                      {leaveOverview.lowQuotaCount > 0 ? ` · ${leaveOverview.lowQuotaCount} sisa cuti ≤3 hr` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'hari_ini', label: `Hari Ini (${leaveOverview.todayRecords.length})` },
                        { id: 'menunggu', label: `Menunggu (${leaveOverview.pendingRecords.length})` },
                        { id: 'bulan_ini', label: `Bulan Ini (${leaveOverview.monthRecords.length})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setLeaveFilter(f.id)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                          leaveFilter === f.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('cuti-ijin')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950 whitespace-nowrap shrink-0"
                  >
                    Kelola Cuti &amp; Ijin
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {leaveOverview.displayedRecords.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  {leaveFilter === 'hari_ini'
                    ? 'Tidak ada karyawan yang sedang cuti atau ijin hari ini.'
                    : leaveFilter === 'menunggu'
                      ? 'Tidak ada pengajuan cuti atau ijin yang menunggu persetujuan.'
                      : 'Belum ada catatan cuti atau ijin pada bulan ini.'}
                </div>
              ) : (
                <>
                  {/* Mobile */}
                  <div className="md:hidden divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
                    {leaveOverview.displayedRecords.map((rec) => {
                      const statusClass =
                        rec.status === 'Disetujui'
                          ? 'text-emerald-700'
                          : rec.status === 'Menunggu'
                            ? 'text-amber-700'
                            : 'text-red-700';
                      const typeClass =
                        rec.tipe === 'CUTI'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : rec.tipe === 'IJIN_TELAT'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-red-50 text-red-800 border-red-200';
                      const dateRange =
                        rec.tanggalSelesai && rec.tanggalSelesai !== rec.tanggalMulai
                          ? `${formatDateShort(rec.tanggalMulai)} – ${formatDateShort(rec.tanggalSelesai)}`
                          : formatDateShort(rec.tanggalMulai);
                      return (
                        <div key={rec.id} className="px-4 py-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 truncate">
                              {rec.employeeName}
                            </span>
                            <span className={`font-semibold whitespace-nowrap ${statusClass}`}>
                              {rec.status}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${typeClass}`}>
                                {LEAVE_TYPE_META[rec.tipe].shortLabel}
                              </span>
                              <span className="text-slate-500 truncate">
                                {KPI_POSITION_META[rec.posisi]?.label || rec.posisi}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-slate-800 shrink-0">
                              {formatLeaveDuration(rec)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                            <span className="font-mono">{dateRange}</span>
                            {rec.alasan ? <span className="truncate">{rec.alasan}</span> : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop */}
                  <div className="hidden md:block overflow-x-auto max-h-[300px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Tanggal</th>
                          <th className="py-2.5 px-3 font-semibold">Karyawan &amp; Posisi</th>
                          <th className="py-2.5 px-3 font-semibold">Jenis</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Durasi</th>
                          <th className="py-2.5 px-3 font-semibold">Alasan</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leaveOverview.displayedRecords.map((rec) => {
                          const statusClass =
                            rec.status === 'Disetujui'
                              ? 'text-emerald-700'
                              : rec.status === 'Menunggu'
                                ? 'text-amber-700'
                                : 'text-red-700';
                          const typeClass =
                            rec.tipe === 'CUTI'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : rec.tipe === 'IJIN_TELAT'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-red-50 text-red-800 border-red-200';
                          const dateRange =
                            rec.tanggalSelesai && rec.tanggalSelesai !== rec.tanggalMulai
                              ? `${formatDateShort(rec.tanggalMulai)} – ${formatDateShort(rec.tanggalSelesai)}`
                              : formatDateShort(rec.tanggalMulai);
                          return (
                            <tr key={rec.id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                                {dateRange}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900">{rec.employeeName}</div>
                                <div className="text-[11px] text-slate-500">
                                  {KPI_POSITION_META[rec.posisi]?.label || rec.posisi}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${typeClass}`}>
                                  {LEAVE_TYPE_META[rec.tipe].shortLabel}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                                {formatLeaveDuration(rec)}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 max-w-[240px] truncate">
                                {rec.alasan || '-'}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <span className={`font-semibold ${statusClass}`}>{rec.status}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      )}

      {/* 3B. TAB DENAH RAK GUDANG */}
      {effectiveTab === 'denah' && (
        <section className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-gradient-to-r from-emerald-50/75 via-white to-white border-b border-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-900">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 border border-emerald-700 inline-block" />
                Kosong ({occupancyCounts.kosong})
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-900">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 border border-amber-600 inline-block" />
                Terisi ({occupancyCounts.terisi})
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-red-900">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-600 border border-red-800 inline-block" />
                Penuh ({occupancyCounts.penuh})
              </span>
            </div>

            <div className="flex items-center p-1 bg-slate-100 rounded-lg w-fit">
              {(['Semua', 'Kosong', 'Terisi', 'Penuh'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setMapFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mapFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {groupedLocations.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Tidak ada lokasi yang sesuai dengan filter status saat ini.
            </div>
          ) : (
            <div className="p-5 max-h-[560px] overflow-y-auto divide-y divide-slate-200">
              {groupedLocations.map(([areaName, locs]) => (
                <div key={areaName} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-bold text-slate-900">{areaName}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {locs.length} lokasi
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                    {locs.map((loc) => {
                      const usage = locationUsageMap.get(loc.kodeArea);
                      const used = usage?.usedZak ?? 0;
                      const isFull = used >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0;
                      const isPartial = used > 0 && !isFull;

                      const tileClass = isFull
                        ? 'bg-red-50 border-red-400 text-red-950 hover:bg-red-100'
                        : isPartial
                          ? 'bg-amber-50 border-amber-400 text-amber-950 hover:bg-amber-100'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-950 hover:bg-emerald-100';

                      const itemNames = usage
                        ? Array.from(new Set(usage.batches.map((b) => b.namaBarang)))
                        : [];
                      const itemLabel = itemNames.length > 0 ? itemNames.join(', ') : 'Kosong';

                      return (
                        <button
                          key={loc.id}
                          type="button"
                          onClick={() => setSelectedLoc(loc)}
                          title={`${loc.kodeArea} (${loc.area}) — ${itemLabel} — ${used}/${loc.kapasitasMaksimalZak} zak`}
                          className={`border rounded-lg p-2.5 text-left transition-colors flex flex-col justify-between h-[80px] ${tileClass}`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span className="font-mono font-bold text-xs">{loc.kodeArea}</span>
                            <span className="font-mono tabular-nums text-[11px] font-semibold opacity-80">
                              {used}/{loc.kapasitasMaksimalZak}
                            </span>
                          </div>
                          <div
                            className={`text-[11px] leading-snug line-clamp-2 ${
                              itemNames.length > 0 ? 'font-medium' : 'opacity-70'
                            }`}
                          >
                            {itemLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 3C. TAB SOLAR & PERLENGKAPAN */}
      {effectiveTab === 'perlengkapan' && canSeeOperationalMaterials && consumableSummaries && fuelOverview && (
        <section className="bg-white border border-slate-200/90 shadow-xs rounded-xl overflow-hidden">
          <div className="px-5 py-4 bg-gradient-to-r from-amber-50/80 via-white to-white border-b border-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-amber-950">
                Saldo Solar, Plastik Wrapp &amp; Pallet ({formatMonthShort(currentMonth)})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Forklift: {fuelOverview.flJam} jam ({fuelOverview.flSolar} L) · Genset: {fuelOverview.gsSolar} L
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('pemakaian-solar')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-emerald-900 hover:bg-emerald-50 whitespace-nowrap shrink-0"
              >
                <Fuel className="w-3.5 h-3.5 text-amber-600" />
                Laporan Solar &amp; HM
              </button>
              <button
                type="button"
                onClick={() => onNavigate('kartu-stok-operasional')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" />
                Kartu Stok Operasional
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200">
            {(
              ['SOLAR', 'PLASTIK_WRAPP', 'PALLET_BIL', 'PALLET_EX_IMPORT'] as ConsumableCategory[]
            ).map((cat) => {
              const s = consumableSummaries[cat];
              const Icon = cat === 'SOLAR' ? Fuel : cat === 'PLASTIK_WRAPP' ? Package : Layers;
              const iconBoxClass =
                cat === 'SOLAR'
                  ? 'bg-amber-100 text-amber-700'
                  : cat === 'PLASTIK_WRAPP'
                    ? 'bg-sky-100 text-sky-700'
                    : cat === 'PALLET_BIL'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-indigo-100 text-indigo-700';
              return (
                <div key={cat} className="bg-white hover:bg-slate-50/60 transition-colors p-4 sm:p-5 flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{s.label}</span>
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconBoxClass}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                      {s.saldoSaatIni.toLocaleString('id-ID')}
                    </span>
                    <span className="text-xs font-medium text-slate-600">{s.satuan}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-slate-500">
                      Masuk {s.masukBulanIni} · Keluar {s.keluarBulanIni}
                    </span>
                    <span
                      className={
                        s.isLow
                          ? 'font-sans font-semibold text-red-700'
                          : 'font-sans font-medium text-emerald-700'
                      }
                    >
                      {s.isLow ? 'Menipis' : 'Aman'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {fuelOverview.borosUnits.length > 0 && (
            <div className="px-5 py-3 bg-red-50 border-t border-red-200 text-xs font-medium text-red-800">
              Peringatan konsumsi solar boros: {fuelOverview.borosUnits.join(', ')}
            </div>
          )}
        </section>
      )}

      {/* Modal Detail Lokasi Ketika Petak Denah Diklik */}
      {selectedLoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">
                  Detail Lokasi {selectedLoc.kodeArea} · {selectedLoc.area}
                </h3>
                <p className="text-[11px] text-emerald-200 font-mono tabular-nums">
                  Terisi {selectedLocUsage?.usedZak ?? 0} / {selectedLoc.kapasitasMaksimalZak} zak (
                  {((selectedLocUsage?.usedZak ?? 0) * KG_PER_ZAK).toLocaleString('id-ID')} kg)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLoc(null)}
                className="p-1.5 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              {!selectedLocUsage || selectedLocUsage.batches.length === 0 ? (
                <div className="py-6 text-center text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                  Lokasi {selectedLoc.kodeArea} saat ini <strong>Kosong</strong> (kapasitas tersedia{' '}
                  {selectedLoc.kapasitasMaksimalZak} zak).
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {selectedLocUsage.batches.map((b) => (
                    <div key={b.id} className="p-3 bg-white text-xs space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-mono font-bold text-emerald-900">{b.kodeSku}</div>
                          <div className="text-slate-800 font-medium">{b.namaBarang}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            Masuk: {formatDateShort(b.tanggalMasuk)} · {b.jenis}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="font-bold text-slate-900">{b.sisaZak} zak</div>
                          <div className="text-[11px] text-slate-500">{b.sisaKg.toLocaleString('id-ID')} kg</div>
                        </div>
                      </div>
                      <LotBadges lot={b.lot} lotDetails={b.lotDetails} compact />
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedLoc(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const area = selectedLoc.area;
                    setSelectedLoc(null);
                    onNavigate('stok-fifo', area);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  Lihat di Stok FIFO
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
