import { WmsDataset } from '../services/wmsService';
import {
  FuelUsageLog,
  InspectionAsset,
  MaintenanceSchedule,
  MaintenanceUnitType,
  StockBatch,
} from '../types/wms';
import { formatMonthShort } from './dateUtils';

export type AgingBucketKey = '0-30' | '31-60' | '61-90' | '>90';

export interface AgingBucketSummary {
  key: AgingBucketKey;
  label: string;
  batchCount: number;
  totalZak: number;
  totalKg: number;
}

export function getTodayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeAgeDays(dateStr: string, refDateStr?: string): number {
  const ref = refDateStr || getTodayLocalIso();
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return 0;
  const [y1, m1, d1] = dateStr.slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = ref.slice(0, 10).split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(0, Math.floor((t2 - t1) / 86400000));
}

export function getAgingBucket(ageDays: number): AgingBucketKey {
  if (ageDays <= 30) return '0-30';
  if (ageDays <= 60) return '31-60';
  if (ageDays <= 90) return '61-90';
  return '>90';
}

export const AGING_BUCKET_META: Record<
  AgingBucketKey,
  { label: string; shortLabel: string; badgeClass: string; barClass: string }
> = {
  '0-30': {
    label: '0–30 Hari (Baru / Lancar)',
    shortLabel: '0–30 hr',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    barClass: 'bg-emerald-600',
  },
  '31-60': {
    label: '31–60 Hari (Normal)',
    shortLabel: '31–60 hr',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-200',
    barClass: 'bg-sky-500',
  },
  '61-90': {
    label: '61–90 Hari (Perlu Dipantau)',
    shortLabel: '61–90 hr',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
    barClass: 'bg-amber-500',
  },
  '>90': {
    label: '> 90 Hari (Mengendap)',
    shortLabel: '>90 hr',
    badgeClass: 'bg-red-100 text-red-900 border-red-200',
    barClass: 'bg-red-600',
  },
};

export function summarizeStockAging(batches: StockBatch[], refDateStr?: string): {
  buckets: AgingBucketSummary[];
  slowMovingBatches: Array<StockBatch & { ageDays: number; bucket: AgingBucketKey }>;
  totalActiveZak: number;
  overdue60Zak: number;
  overdue60Count: number;
  overdue90Zak: number;
  overdue90Count: number;
  avgAgeDays: number;
} {
  const ref = refDateStr || getTodayLocalIso();
  const map: Record<AgingBucketKey, AgingBucketSummary> = {
    '0-30': { key: '0-30', label: AGING_BUCKET_META['0-30'].label, batchCount: 0, totalZak: 0, totalKg: 0 },
    '31-60': { key: '31-60', label: AGING_BUCKET_META['31-60'].label, batchCount: 0, totalZak: 0, totalKg: 0 },
    '61-90': { key: '61-90', label: AGING_BUCKET_META['61-90'].label, batchCount: 0, totalZak: 0, totalKg: 0 },
    '>90': { key: '>90', label: AGING_BUCKET_META['>90'].label, batchCount: 0, totalZak: 0, totalKg: 0 },
  };

  let totalActiveZak = 0;
  let weightedDays = 0;
  let overdue60Zak = 0;
  let overdue60Count = 0;
  let overdue90Zak = 0;
  let overdue90Count = 0;

  const slowMovingBatches: Array<StockBatch & { ageDays: number; bucket: AgingBucketKey }> = [];

  for (const b of batches) {
    if (b.sisaZak <= 0 || b.status === 'Habis') continue;
    const ageDays = computeAgeDays(b.tanggalMasuk, ref);
    const bucket = getAgingBucket(ageDays);
    map[bucket].batchCount += 1;
    map[bucket].totalZak += b.sisaZak;
    map[bucket].totalKg += b.sisaKg;

    totalActiveZak += b.sisaZak;
    weightedDays += ageDays * b.sisaZak;

    if (ageDays > 60) {
      overdue60Zak += b.sisaZak;
      overdue60Count += 1;
      slowMovingBatches.push({ ...b, ageDays, bucket });
    }
    if (ageDays > 90) {
      overdue90Zak += b.sisaZak;
      overdue90Count += 1;
    }
  }

  slowMovingBatches.sort((a, b) => b.ageDays - a.ageDays);

  return {
    buckets: [map['0-30'], map['31-60'], map['61-90'], map['>90']],
    slowMovingBatches,
    totalActiveZak: Math.round(totalActiveZak * 100) / 100,
    overdue60Zak: Math.round(overdue60Zak * 100) / 100,
    overdue60Count,
    overdue90Zak: Math.round(overdue90Zak * 100) / 100,
    overdue90Count,
    avgAgeDays: totalActiveZak > 0 ? Math.round(weightedDays / totalActiveZak) : 0,
  };
}

export type MaintenanceHealthStatus = 'Aman' | 'Segera Servis' | 'Jatuh Tempo' | 'Belum Diatur';

export interface MaintenanceUnitStatusRow {
  assetId: string;
  kodeUnit: string;
  namaUnit: string;
  unitType: MaintenanceUnitType;
  lokasi: string;
  schedule: MaintenanceSchedule | null;
  hmSaatIni: number;
  hmBerikutnya: number | null;
  sisaHm: number | null;
  tanggalBerikutnya: string | null;
  sisaHari: number | null;
  status: MaintenanceHealthStatus;
  alasanStatus: string;
}

function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function computeMaintenanceStatuses(
  assets: InspectionAsset[],
  schedules: MaintenanceSchedule[],
  fuelLogs: FuelUsageLog[],
  refDateStr?: string,
): MaintenanceUnitStatusRow[] {
  const today = refDateStr || getTodayLocalIso();
  const units = assets.filter(
    (a) => a.kategori === 'FORKLIFT' || a.kategori === 'GENSET' || a.kategori === 'MESIN_WRAPP',
  );

  return units
    .map((asset) => {
      const schedule = schedules.find((s) => s.assetId === asset.id) || null;
      const unitFuelLogs = fuelLogs.filter(
        (f) => f.assetId === asset.id || f.kodeUnit === asset.kodeUnit,
      );
      const maxFuelHm = unitFuelLogs.reduce((mx, f) => Math.max(mx, f.hmAkhir || 0), 0);
      const hmSaatIni = Math.max(maxFuelHm, schedule?.hmServisTerakhir || 0);

      if (!schedule || (schedule.intervalHm <= 0 && schedule.intervalHari <= 0)) {
        return {
          assetId: asset.id,
          kodeUnit: asset.kodeUnit,
          namaUnit: asset.namaUnit,
          unitType: asset.kategori as MaintenanceUnitType,
          lokasi: asset.lokasi,
          schedule: null,
          hmSaatIni,
          hmBerikutnya: null,
          sisaHm: null,
          tanggalBerikutnya: null,
          sisaHari: null,
          status: 'Belum Diatur' as const,
          alasanStatus: 'Atur interval servis HM atau hari',
        };
      }

      const hmBerikutnya =
        schedule.intervalHm > 0 ? Math.round((schedule.hmServisTerakhir + schedule.intervalHm) * 100) / 100 : null;
      const sisaHm = hmBerikutnya !== null ? Math.round((hmBerikutnya - hmSaatIni) * 100) / 100 : null;

      const tanggalBerikutnya =
        schedule.intervalHari > 0 && schedule.tanggalServisTerakhir
          ? addDaysIso(schedule.tanggalServisTerakhir, schedule.intervalHari)
          : null;
      let sisaHari: number | null = null;
      if (tanggalBerikutnya) {
        const [y1, m1, d1] = today.split('-').map(Number);
        const [y2, m2, d2] = tanggalBerikutnya.split('-').map(Number);
        sisaHari = Math.floor((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
      }

      let status: MaintenanceHealthStatus = 'Aman';
      const reasons: string[] = [];

      const hmOverdue = sisaHm !== null && sisaHm <= 0;
      const hmSoon = sisaHm !== null && sisaHm > 0 && sisaHm <= Math.max(20, schedule.intervalHm * 0.15);
      const dateOverdue = sisaHari !== null && sisaHari <= 0;
      const dateSoon = sisaHari !== null && sisaHari > 0 && sisaHari <= 14;

      if (hmOverdue && sisaHm !== null) reasons.push(`HM lewat ${Math.abs(sisaHm)} jam`);
      if (dateOverdue && sisaHari !== null) reasons.push(`Lewat ${Math.abs(sisaHari)} hari`);

      if (hmOverdue || dateOverdue) {
        status = 'Jatuh Tempo';
      } else {
        if (hmSoon) reasons.push(`Sisa ${sisaHm} jam`);
        if (dateSoon) reasons.push(`Sisa ${sisaHari} hari`);
        if (hmSoon || dateSoon) {
          status = 'Segera Servis';
        }
      }

      return {
        assetId: asset.id,
        kodeUnit: asset.kodeUnit,
        namaUnit: asset.namaUnit,
        unitType: asset.kategori as MaintenanceUnitType,
        lokasi: asset.lokasi,
        schedule,
        hmSaatIni,
        hmBerikutnya,
        sisaHm,
        tanggalBerikutnya,
        sisaHari,
        status,
        alasanStatus: reasons.join(' · ') || 'Sesuai jadwal',
      };
    })
    .sort((a, b) => {
      const rank: Record<MaintenanceHealthStatus, number> = {
        'Jatuh Tempo': 0,
        'Segera Servis': 1,
        'Belum Diatur': 2,
        Aman: 3,
      };
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      return a.kodeUnit.localeCompare(b.kodeUnit, undefined, { numeric: true });
    });
}

export interface ExecutiveMonthlyTrendPoint {
  month: string; // YYYY-MM
  label: string; // Des 2026
  shortLabel: string; // Des
  inboundZak: number;
  outboundZak: number;
  avgDwellMinutes: number;
  trxCountWithDuration: number;
  opnameCount: number;
  opnameAccuracyPct: number | null;
  fuelLiter: number;
  fuelAvgPerHour: number | null;
  inspectionCount: number;
  inspectionLayakPct: number | null;
  maintenanceCost: number;
  kpiAvgScore: number | null;
}

function getLastNMonths(n: number, refDateStr?: string): string[] {
  const ref = refDateStr || getTodayLocalIso();
  const [y, m] = ref.slice(0, 7).split('-').map(Number);
  const result: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    result.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return result;
}

export function computeExecutiveMonthlyTrends(
  data: WmsDataset,
  monthsCount = 6,
): ExecutiveMonthlyTrendPoint[] {
  const months = getLastNMonths(monthsCount);
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  return months.map((month) => {
    const monthIdx = Number(month.slice(5, 7)) - 1;
    const inboundZak = data.inboundLogs
      .filter((l) => l.tanggalMasuk.startsWith(month))
      .reduce((s, l) => s + l.jumlahZak, 0);
    const outboundZak = data.outboundLogs
      .filter((l) => l.tanggalKeluar.startsWith(month))
      .reduce((s, l) => s + l.jumlahZak, 0);

    const trxWithDur = (data.transactionDetails || []).filter(
      (t) => t.tanggal.startsWith(month) && (t.durasiMenit || 0) > 0,
    );
    const avgDwellMinutes =
      trxWithDur.length > 0
        ? Math.round(trxWithDur.reduce((s, t) => s + t.durasiMenit, 0) / trxWithDur.length)
        : 0;

    const opnames = (data.stockOpnameLogs || []).filter((o) => o.tanggalOpname.startsWith(month));
    const opnameMatch = opnames.filter((o) => o.status === 'Sesuai').length;
    const opnameAccuracyPct =
      opnames.length > 0 ? Math.round((opnameMatch / opnames.length) * 1000) / 10 : null;

    const fuels = (data.fuelUsageLogs || []).filter((f) => f.tanggal.startsWith(month));
    const fuelLiter = Math.round(fuels.reduce((s, f) => s + (f.solarLiter || 0), 0) * 100) / 100;
    const fuelHours = fuels.reduce((s, f) => s + (f.jamJalan || 0), 0);
    const fuelAvgPerHour = fuelHours > 0 ? Math.round((fuelLiter / fuelHours) * 100) / 100 : null;

    const insps = data.inspectionLogs.filter((l) => l.tanggalCek.startsWith(month));
    const inspLayak = insps.filter((l) => l.statusKondisi === 'Layak').length;
    const inspectionLayakPct =
      insps.length > 0 ? Math.round((inspLayak / insps.length) * 1000) / 10 : null;

    const maintenanceCost = (data.maintenanceLogs || [])
      .filter((m) => m.tanggal.startsWith(month))
      .reduce((s, m) => s + (m.biaya || 0), 0);

    const kpis = (data.kpiEvaluations || []).filter((e) => e.periode.startsWith(month));
    const kpiAvgScore =
      kpis.length > 0
        ? Math.round((kpis.reduce((s, e) => s + e.skorAkhir, 0) / kpis.length) * 10) / 10
        : null;

    return {
      month,
      label: formatMonthShort(month),
      shortLabel: SHORT_MONTHS[monthIdx] || month.slice(5),
      inboundZak: Math.round(inboundZak),
      outboundZak: Math.round(outboundZak),
      avgDwellMinutes,
      trxCountWithDuration: trxWithDur.length,
      opnameCount: opnames.length,
      opnameAccuracyPct,
      fuelLiter,
      fuelAvgPerHour,
      inspectionCount: insps.length,
      inspectionLayakPct,
      maintenanceCost: Math.round(maintenanceCost),
      kpiAvgScore,
    };
  });
}

export function formatMinutesAsDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return '-';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} mnt`;
  return m > 0 ? `${h} jam ${m} mnt` : `${h} jam`;
}
