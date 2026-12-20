import {
  CONSUMABLE_META,
  ConsumableCategory,
  ConsumableStockLog,
  FuelEfficiencyStatus,
  FuelUsageLog,
  INSPECTION_SCHEDULE_META,
  InspectionAsset,
  InspectionCategory,
  InspectionFrequency,
  InspectionLog,
} from '../types/wms';

export const DEFAULT_FUEL_STD_FORKLIFT = 3.5; // Liter / jam maks normal forklift
export const DEFAULT_FUEL_STD_GENSET = 45; // Liter / jam maks normal genset

export function computeFuelMetrics(params: {
  unitType: 'FORKLIFT' | 'GENSET';
  hmAwal: number;
  hmAkhir: number;
  solarLiter: number;
  standarMaxLiterPerJam?: number;
}): {
  hmAwal: number;
  hmAkhir: number;
  jamJalan: number;
  solarLiter: number;
  konsumsiPerJam: number;
  standarMaxLiterPerJam: number;
  statusEfisiensi: FuelEfficiencyStatus;
} {
  const hmAwal = Math.max(0, Number(params.hmAwal) || 0);
  const hmAkhir = Math.max(hmAwal, Number(params.hmAkhir) || 0);
  const jamJalan = Math.round((hmAkhir - hmAwal) * 100) / 100;
  const solarLiter = Math.max(0, Math.round((Number(params.solarLiter) || 0) * 100) / 100);
  const defaultStd =
    params.unitType === 'GENSET' ? DEFAULT_FUEL_STD_GENSET : DEFAULT_FUEL_STD_FORKLIFT;
  const stdMax = Math.max(0.1, Number(params.standarMaxLiterPerJam) || defaultStd);
  const konsumsiPerJam =
    jamJalan > 0 ? Math.round((solarLiter / jamJalan) * 100) / 100 : 0;

  let statusEfisiensi: FuelEfficiencyStatus = 'Normal';
  if (jamJalan === 0 && solarLiter > 0) {
    statusEfisiensi = 'Boros';
  } else if (konsumsiPerJam > stdMax) {
    statusEfisiensi = 'Boros';
  } else if (konsumsiPerJam > 0 && konsumsiPerJam <= stdMax * 0.7) {
    statusEfisiensi = 'Irit';
  }

  return {
    hmAwal,
    hmAkhir,
    jamJalan,
    solarLiter,
    konsumsiPerJam,
    standarMaxLiterPerJam: stdMax,
    statusEfisiensi,
  };
}

export function recalculateConsumableBalances(logs: ConsumableStockLog[]): ConsumableStockLog[] {
  const sortedAsc = [...logs].sort((a, b) => {
    const d = a.tanggal.localeCompare(b.tanggal);
    if (d !== 0) return d;
    if (a.tipe !== b.tipe) return a.tipe === 'Masuk' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  const running: Record<ConsumableCategory, number> = {
    SOLAR: 0,
    PLASTIK_WRAPP: 0,
    PALLET_BIL: 0,
    PALLET_EX_IMPORT: 0,
  };

  return sortedAsc.map((item) => {
    const qty = Math.max(0, Number(item.jumlah) || 0);
    const prev = running[item.kategori] ?? 0;
    const next =
      item.tipe === 'Masuk'
        ? Math.round((prev + qty) * 100) / 100
        : Math.max(0, Math.round((prev - qty) * 100) / 100);
    running[item.kategori] = next;
    return {
      ...item,
      satuan: CONSUMABLE_META[item.kategori].satuan,
      jumlah: qty,
      saldoSetelah: next,
    };
  });
}

export interface ConsumableCategorySummary {
  kategori: ConsumableCategory;
  label: string;
  satuan: string;
  saldoSaatIni: number;
  masukBulanIni: number;
  keluarBulanIni: number;
  minAlert: number;
  isLow: boolean;
}

export function summarizeConsumables(
  logs: ConsumableStockLog[],
  monthStr?: string,
): Record<ConsumableCategory, ConsumableCategorySummary> {
  const normalized = recalculateConsumableBalances(logs);
  const currentMonth = monthStr || new Date().toISOString().slice(0, 7);

  const cats: ConsumableCategory[] = [
    'SOLAR',
    'PLASTIK_WRAPP',
    'PALLET_BIL',
    'PALLET_EX_IMPORT',
  ];

  const out = {} as Record<ConsumableCategory, ConsumableCategorySummary>;
  for (const cat of cats) {
    const meta = CONSUMABLE_META[cat];
    const catLogs = normalized.filter((l) => l.kategori === cat);
    const saldoSaatIni = catLogs.length > 0 ? catLogs[catLogs.length - 1].saldoSetelah : 0;
    const monthLogs = catLogs.filter((l) => l.tanggal.startsWith(currentMonth));
    const masukBulanIni = monthLogs
      .filter((l) => l.tipe === 'Masuk')
      .reduce((s, l) => s + l.jumlah, 0);
    const keluarBulanIni = monthLogs
      .filter((l) => l.tipe === 'Keluar')
      .reduce((s, l) => s + l.jumlah, 0);

    out[cat] = {
      kategori: cat,
      label: meta.label,
      satuan: meta.satuan,
      saldoSaatIni: Math.round(saldoSaatIni * 100) / 100,
      masukBulanIni: Math.round(masukBulanIni * 100) / 100,
      keluarBulanIni: Math.round(keluarBulanIni * 100) / 100,
      minAlert: meta.minAlert,
      isLow: saldoSaatIni <= meta.minAlert,
    };
  }
  return out;
}

export function getIsoWeekKey(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  const tmp = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getInspectionDueStatus(
  kategori: InspectionCategory,
  tanggalCekTerakhir?: string,
  referenceDateStr?: string,
): {
  frequency: InspectionFrequency;
  scheduleLabel: string;
  isDue: boolean;
  statusText: string;
} {
  const todayStr = referenceDateStr || new Date().toISOString().slice(0, 10);
  const meta = INSPECTION_SCHEDULE_META[kategori];

  if (!tanggalCekTerakhir) {
    return {
      frequency: meta.frequency,
      scheduleLabel: meta.label,
      isDue: true,
      statusText:
        meta.frequency === 'Harian'
          ? 'Belum cek hari ini'
          : meta.frequency === 'Mingguan'
            ? 'Belum cek minggu ini'
            : 'Belum cek bulan ini',
    };
  }

  if (meta.frequency === 'Harian') {
    const ok = tanggalCekTerakhir === todayStr;
    return {
      frequency: 'Harian',
      scheduleLabel: meta.label,
      isDue: !ok,
      statusText: ok ? 'Sudah cek hari ini' : 'Jatuh tempo (Harian)',
    };
  }

  if (meta.frequency === 'Mingguan') {
    const ok = getIsoWeekKey(tanggalCekTerakhir) === getIsoWeekKey(todayStr);
    return {
      frequency: 'Mingguan',
      scheduleLabel: meta.label,
      isDue: !ok,
      statusText: ok ? 'Sudah cek minggu ini' : 'Jatuh tempo (Mingguan)',
    };
  }

  const ok = tanggalCekTerakhir.slice(0, 7) === todayStr.slice(0, 7);
  return {
    frequency: 'Bulanan',
    scheduleLabel: meta.label,
    isDue: !ok,
    statusText: ok ? 'Sudah cek bulan ini' : 'Jatuh tempo (Bulanan)',
  };
}

export function summarizeFuelByUnit(
  logs: FuelUsageLog[],
  assets: InspectionAsset[],
  unitType: 'FORKLIFT' | 'GENSET',
) {
  const unitAssets = assets.filter((a) => a.kategori === unitType);
  const unitLogs = logs.filter((l) => l.unitType === unitType);
  const stdDefault =
    unitType === 'GENSET' ? DEFAULT_FUEL_STD_GENSET : DEFAULT_FUEL_STD_FORKLIFT;

  const map = new Map<
    string,
    {
      kodeUnit: string;
      namaUnit: string;
      hmAwalMin: number | null;
      hmAkhirMax: number | null;
      totalJamJalan: number;
      totalSolarLiter: number;
      rataKonsumsiPerJam: number;
      standarMax: number;
      statusEfisiensi: FuelEfficiencyStatus;
      jumlahCatatan: number;
    }
  >();

  for (const a of unitAssets) {
    map.set(a.kodeUnit, {
      kodeUnit: a.kodeUnit,
      namaUnit: a.namaUnit,
      hmAwalMin: null,
      hmAkhirMax: null,
      totalJamJalan: 0,
      totalSolarLiter: 0,
      rataKonsumsiPerJam: 0,
      standarMax: stdDefault,
      statusEfisiensi: 'Normal',
      jumlahCatatan: 0,
    });
  }

  for (const l of unitLogs) {
    const cur = map.get(l.kodeUnit) ?? {
      kodeUnit: l.kodeUnit,
      namaUnit: l.namaUnit,
      hmAwalMin: null,
      hmAkhirMax: null,
      totalJamJalan: 0,
      totalSolarLiter: 0,
      rataKonsumsiPerJam: 0,
      standarMax: l.standarMaxLiterPerJam || stdDefault,
      statusEfisiensi: 'Normal' as FuelEfficiencyStatus,
      jumlahCatatan: 0,
    };
    cur.hmAwalMin = cur.hmAwalMin === null ? l.hmAwal : Math.min(cur.hmAwalMin, l.hmAwal);
    cur.hmAkhirMax = cur.hmAkhirMax === null ? l.hmAkhir : Math.max(cur.hmAkhirMax, l.hmAkhir);
    cur.totalJamJalan = Math.round((cur.totalJamJalan + l.jamJalan) * 100) / 100;
    cur.totalSolarLiter = Math.round((cur.totalSolarLiter + l.solarLiter) * 100) / 100;
    cur.standarMax = l.standarMaxLiterPerJam || cur.standarMax;
    cur.jumlahCatatan += 1;
    map.set(l.kodeUnit, cur);
  }

  return Array.from(map.values())
    .map((row) => {
      const avg =
        row.totalJamJalan > 0
          ? Math.round((row.totalSolarLiter / row.totalJamJalan) * 100) / 100
          : 0;
      let status: FuelEfficiencyStatus = 'Normal';
      if (row.totalJamJalan === 0 && row.totalSolarLiter > 0) {
        status = 'Boros';
      } else if (avg > row.standarMax) {
        status = 'Boros';
      } else if (avg > 0 && avg <= row.standarMax * 0.7) {
        status = 'Irit';
      }
      return {
        ...row,
        rataKonsumsiPerJam: avg,
        statusEfisiensi: status,
      };
    })
    .sort((a, b) => a.kodeUnit.localeCompare(b.kodeUnit, undefined, { numeric: true }));
}

export function buildInspectionComplianceRows(
  assets: InspectionAsset[],
  logs: InspectionLog[],
  monthStr: string,
) {
  const categories: InspectionCategory[] = [
    'FORKLIFT',
    'KEBERSIHAN',
    'MESIN_WRAPP',
    'BANGUNAN',
    'GENSET',
    'APAR',
  ];
  const todayStr = new Date().toISOString().slice(0, 10);

  return categories.map((kat) => {
    const meta = INSPECTION_SCHEDULE_META[kat];
    const catAssets = assets.filter((a) => a.kategori === kat);
    const monthLogs = logs.filter((l) => l.kategori === kat && l.tanggalCek.startsWith(monthStr));
    const dueCount = catAssets.filter(
      (a) => getInspectionDueStatus(kat, a.tanggalCekTerakhir, todayStr).isDue,
    ).length;

    return {
      kategori: kat,
      frequency: meta.frequency,
      totalUnit: catAssets.length,
      checkedInMonth: monthLogs.length,
      dueCount,
      layak: catAssets.filter((a) => a.statusKondisi === 'Layak').length,
      bermasalah: catAssets.filter(
        (a) => a.statusKondisi === 'Perlu Perbaikan' || a.statusKondisi === 'Tidak Layak',
      ).length,
    };
  });
}
