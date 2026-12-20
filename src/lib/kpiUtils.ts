import {
  KpiEmployee,
  KpiEvaluation,
  KpiMetricScore,
  KpiPosition,
  KpiPredicate,
  KG_PER_ZAK,
} from '../types/wms';
import type { WmsDataset } from '../services/wmsService';

export type KpiRecapMode = 'mingguan' | 'dua-mingguan' | 'bulanan';

export interface KpiRecapRange {
  mode: KpiRecapMode;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totalDays: number;
  label: string;
  modeLabel: string;
  fileTag: string;
}

export interface KpiMetricAverage {
  id: string;
  label: string;
  bobot: number;
  avgSkor: number;
  count: number;
}

export interface KpiEmployeeRecapRow {
  employee: KpiEmployee;
  dailyLogs: KpiEvaluation[];
  evaluatedDays: number;
  avgScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  predikat: KpiPredicate | 'Belum Dinilai';
  metricAverages: KpiMetricAverage[];
}

export function clampScore(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function computeWeightedKpiScore(metrics: KpiMetricScore[]): number {
  const totalWeight = metrics.reduce((sum, m) => sum + (Number(m.bobot) || 0), 0);
  if (totalWeight <= 0) return 0;
  const weighted = metrics.reduce((sum, m) => sum + clampScore(m.skor) * (Number(m.bobot) || 0), 0);
  return Math.round((weighted / totalWeight) * 10) / 10;
}

export function getKpiPredicate(score: number): KpiPredicate {
  if (score >= 90) return 'Sangat Baik';
  if (score >= 80) return 'Baik';
  if (score >= 70) return 'Cukup';
  return 'Perlu Pembinaan';
}

export function isDailyPeriode(periode: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(periode);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDateLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

function formatDateToIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const dt = parseIsoDateLocal(dateStr);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateToIso(dt);
}

export function formatShortDateId(dateStr: string): string {
  const dt = parseIsoDateLocal(dateStr);
  return dt.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatFullDateId(dateStr: string): string {
  const dt = parseIsoDateLocal(dateStr);
  return dt.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function getRecapRange(mode: KpiRecapMode, anchorDate: string): KpiRecapRange {
  const base = parseIsoDateLocal(anchorDate);
  const year = base.getFullYear();
  const month = base.getMonth(); // 0-indexed
  const day = base.getDate();

  if (mode === 'mingguan') {
    // Senin (1) s.d. Minggu (7)
    const dow = base.getDay(); // 0 = Minggu, 1 = Senin
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    const start = new Date(year, month, day + diffToMonday);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const startDate = formatDateToIso(start);
    const endDate = formatDateToIso(end);
    return {
      mode,
      startDate,
      endDate,
      totalDays: 7,
      label: `${formatShortDateId(startDate)} – ${formatShortDateId(endDate)}`,
      modeLabel: 'Mingguan',
      fileTag: `Mingguan_${startDate}_sd_${endDate}`,
    };
  }

  if (mode === 'dua-mingguan') {
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    if (day <= 15) {
      const startDate = formatDateToIso(new Date(year, month, 1));
      const endDate = formatDateToIso(new Date(year, month, 15));
      const monthName = base.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      return {
        mode,
        startDate,
        endDate,
        totalDays: 15,
        label: `Periode 1 (${formatShortDateId(startDate)} – ${formatShortDateId(endDate)})`,
        modeLabel: '2 Mingguan',
        fileTag: `2Mingguan_${year}-${String(month + 1).padStart(2, '0')}_P1_${monthName.replace(/\s+/g, '_')}`,
      };
    }
    const startDate = formatDateToIso(new Date(year, month, 16));
    const endDate = formatDateToIso(new Date(year, month, lastDayOfMonth));
    const totalDays = lastDayOfMonth - 15;
    const monthName = base.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    return {
      mode,
      startDate,
      endDate,
      totalDays,
      label: `Periode 2 (${formatShortDateId(startDate)} – ${formatShortDateId(endDate)})`,
      modeLabel: '2 Mingguan',
      fileTag: `2Mingguan_${year}-${String(month + 1).padStart(2, '0')}_P2_${monthName.replace(/\s+/g, '_')}`,
    };
  }

  // Bulanan
  const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
  const startDate = formatDateToIso(new Date(year, month, 1));
  const endDate = formatDateToIso(new Date(year, month, lastDayOfMonth));
  const monthLabel = base.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const ym = `${year}-${String(month + 1).padStart(2, '0')}`;
  return {
    mode: 'bulanan',
    startDate,
    endDate,
    totalDays: lastDayOfMonth,
    label: `${monthLabel} (${lastDayOfMonth} hari)`,
    modeLabel: 'Bulanan',
    fileTag: `Bulanan_${ym}`,
  };
}

export function shiftRecapAnchor(
  mode: KpiRecapMode,
  anchorDate: string,
  direction: -1 | 1,
): string {
  const base = parseIsoDateLocal(anchorDate);
  const year = base.getFullYear();
  const month = base.getMonth();
  const day = base.getDate();

  if (mode === 'mingguan') {
    return shiftIsoDate(anchorDate, direction * 7);
  }

  if (mode === 'dua-mingguan') {
    if (direction === 1) {
      return day <= 15
        ? formatDateToIso(new Date(year, month, 16))
        : formatDateToIso(new Date(year, month + 1, 1));
    }
    return day <= 15
      ? formatDateToIso(new Date(year, month - 1, 16))
      : formatDateToIso(new Date(year, month, 1));
  }

  return formatDateToIso(new Date(year, month + direction, 1));
}

export function buildEmployeeRecapRows(
  employees: KpiEmployee[],
  evaluations: KpiEvaluation[],
  range: KpiRecapRange,
): KpiEmployeeRecapRow[] {
  const inRangeDaily = evaluations.filter(
    (ev) =>
      isDailyPeriode(ev.periode) &&
      ev.periode >= range.startDate &&
      ev.periode <= range.endDate,
  );

  return employees.map((employee) => {
    const dailyLogs = inRangeDaily
      .filter((ev) => ev.employeeId === employee.id)
      .sort((a, b) => a.periode.localeCompare(b.periode));

    const evaluatedDays = dailyLogs.length;
    if (evaluatedDays === 0) {
      return {
        employee,
        dailyLogs: [],
        evaluatedDays: 0,
        avgScore: null,
        minScore: null,
        maxScore: null,
        predikat: 'Belum Dinilai',
        metricAverages: [],
      };
    }

    const scores = dailyLogs.map((d) => computeWeightedKpiScore(d.metrik));
    const avgScore = Math.round((scores.reduce((s, v) => s + v, 0) / scores.length) * 10) / 10;
    const minScore = Math.min(...scores);
    const maxScore = Math.max(...scores);

    const metricMap = new Map<
      string,
      { id: string; label: string; bobot: number; sum: number; count: number }
    >();
    for (const log of dailyLogs) {
      for (const m of log.metrik) {
        const curr = metricMap.get(m.id);
        if (curr) {
          curr.sum += clampScore(m.skor);
          curr.count += 1;
        } else {
          metricMap.set(m.id, {
            id: m.id,
            label: m.label,
            bobot: m.bobot,
            sum: clampScore(m.skor),
            count: 1,
          });
        }
      }
    }

    const metricAverages: KpiMetricAverage[] = Array.from(metricMap.values()).map((item) => ({
      id: item.id,
      label: item.label,
      bobot: item.bobot,
      avgSkor: Math.round((item.sum / item.count) * 10) / 10,
      count: item.count,
    }));

    return {
      employee,
      dailyLogs,
      evaluatedDays,
      avgScore,
      minScore,
      maxScore,
      predikat: getKpiPredicate(avgScore),
      metricAverages,
    };
  });
}

function getEmployeeTokens(employee: KpiEmployee): string[] {
  const tokens = [
    employee.nama,
    ...(employee.aliasPencocokan ? employee.aliasPencocokan.split(',') : []),
  ]
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2 && !/^(checker|satpam|ob|operator forklift)\s*\d+$/i.test(t));
  return Array.from(new Set(tokens));
}

function matchesEmployee(value: string | undefined, tokens: string[]): boolean {
  if (!value || tokens.length === 0) return false;
  const norm = value.trim().toLowerCase();
  return tokens.some((t) => norm.includes(t));
}

function inPeriod(dateStr: string | undefined, periode: string): boolean {
  return Boolean(dateStr && dateStr.startsWith(periode));
}

function pct(part: number, total: number, fallback = 85): number {
  if (total <= 0) return fallback;
  return clampScore((part / total) * 100);
}

function dailyInspectionScore(checkedUnits: number, totalUnits: number, isDaily: boolean): number {
  if (!isDaily) {
    return totalUnits > 0 ? pct(checkedUnits, totalUnits, 80) : 85;
  }
  if (checkedUnits <= 0) return 80;
  return clampScore(85 + Math.min(15, checkedUnits * 3));
}

export function buildAutoKpiMetrics(
  employee: KpiEmployee,
  periode: string,
  data: WmsDataset,
): KpiMetricScore[] {
  const isDaily = isDailyPeriode(periode);
  const pLabel = isDaily ? 'hari ini' : 'bulan ini';
  const tokens = getEmployeeTokens(employee);

  const inboundPeriod = (data.inboundLogs || []).filter((l) => inPeriod(l.tanggalMasuk, periode));
  const outboundPeriod = (data.outboundLogs || []).filter((l) => inPeriod(l.tanggalKeluar, periode));
  const queuesPeriod = (data.dockQueues || []).filter((q) => inPeriod(q.tanggal, periode));
  const unloadPeriod = (data.unloadSchedules || []).filter((u) => inPeriod(u.tanggal, periode));
  const loadPeriod = (data.loadSchedules || []).filter((l) => inPeriod(l.tanggal, periode));
  const opnamePeriod = (data.stockOpnameLogs || []).filter((o) => inPeriod(o.tanggalOpname, periode));
  const txPeriod = (data.transactionDetails || []).filter((t) => inPeriod(t.tanggal, periode));
  const returnsPeriod = (data.customerReturns || []).filter((r) => inPeriod(r.tanggalRetur, periode));
  const fuelPeriod = (data.fuelUsageLogs || []).filter((f) => inPeriod(f.tanggal, periode));
  const inspPeriod = (data.inspectionLogs || []).filter((i) => inPeriod(i.tanggalCek, periode));
  const assets = data.inspectionAssets || [];

  switch (employee.posisi) {
    case 'WAKIL_KEPALA': {
      const opnameOk = opnamePeriod.filter((o) => o.status === 'Sesuai').length;
      const opnameScore = opnamePeriod.length > 0 ? pct(opnameOk, opnamePeriod.length) : 85;

      const assetIdsChecked = new Set(inspPeriod.map((i) => i.assetId));
      const assetScore = dailyInspectionScore(assetIdsChecked.size, assets.length, isDaily);

      const qDone = queuesPeriod.filter((q) => q.status === 'Selesai').length;
      const queueScore = queuesPeriod.length > 0 ? pct(qDone, queuesPeriod.length) : 85;

      return [
        {
          id: 'wk_opname',
          label: 'Akurasi Stok Opname & FIFO',
          bobot: 30,
          skor: opnameScore,
          otomatis: true,
          infoAktual:
            opnamePeriod.length > 0
              ? `${opnameOk}/${opnamePeriod.length} opname sesuai`
              : `Belum ada opname ${pLabel} (default 85)`,
        },
        {
          id: 'wk_inspeksi',
          label: 'Kepatuhan Jadwal Inspeksi Fasilitas',
          bobot: 25,
          skor: assetScore,
          otomatis: true,
          infoAktual:
            assetIdsChecked.size > 0
              ? `${assetIdsChecked.size}/${assets.length} unit dicek ${pLabel}`
              : `Belum ada inspeksi ${pLabel} (default ${isDaily ? 80 : 0})`,
        },
        {
          id: 'wk_antrian',
          label: 'Kelancaran Antrian Bongkar Muat',
          bobot: 20,
          skor: queueScore,
          otomatis: true,
          infoAktual:
            queuesPeriod.length > 0
              ? `${qDone}/${queuesPeriod.length} antrian selesai`
              : `Belum ada antrian ${pLabel} (default 85)`,
        },
        {
          id: 'wk_supervisi',
          label: 'Supervisi & Kepemimpinan Tim',
          bobot: 25,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }

    case 'ADMIN_GUDANG': {
      const withSage = inboundPeriod.filter((l) => (l.noTransaksiSage || '').trim().length > 0).length;
      const sageScore = inboundPeriod.length > 0 ? pct(withSage, inboundPeriod.length) : 85;

      const totalSched = unloadPeriod.length + loadPeriod.length;
      const doneSched =
        unloadPeriod.filter((u) => u.status === 'Selesai').length +
        loadPeriod.filter((l) => l.status === 'Selesai').length;
      const schedScore = totalSched > 0 ? pct(doneSched, totalSched) : 85;

      const retDone = returnsPeriod.filter((r) => r.statusPenggantian === 'Sudah Diganti').length;
      const retScore = returnsPeriod.length > 0 ? pct(retDone, returnsPeriod.length) : 90;

      return [
        {
          id: 'adm_sage',
          label: 'Kelengkapan Input No. Sage',
          bobot: 30,
          skor: sageScore,
          otomatis: true,
          infoAktual:
            inboundPeriod.length > 0
              ? `${withSage}/${inboundPeriod.length} barang masuk ada No. Sage`
              : `Belum ada barang masuk ${pLabel} (default 85)`,
        },
        {
          id: 'adm_jadwal',
          label: 'Ketepatan Jadwal Bongkar & Muat',
          bobot: 25,
          skor: schedScore,
          otomatis: true,
          infoAktual:
            totalSched > 0
              ? `${doneSched}/${totalSched} jadwal selesai`
              : `Belum ada jadwal ${pLabel} (default 85)`,
        },
        {
          id: 'adm_retur',
          label: 'Penanganan Retur Customer',
          bobot: 20,
          skor: retScore,
          otomatis: true,
          infoAktual:
            returnsPeriod.length > 0
              ? `${retDone}/${returnsPeriod.length} retur diganti`
              : `Tidak ada retur tertunda ${pLabel}`,
        },
        {
          id: 'adm_laporan',
          label: 'Ketepatan Waktu & Kerapihan Laporan',
          bobot: 25,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }

    case 'ADMIN_TIMBANGAN': {
      const accurateWeigh = inboundPeriod.filter((l) => {
        if (!l.timbangan || l.timbangan <= 0) return false;
        const std = l.jumlahZak * KG_PER_ZAK;
        if (std <= 0) return true;
        return Math.abs(l.timbangan - std) / std <= 0.02;
      }).length;
      const weighScore = inboundPeriod.length > 0 ? pct(accurateWeigh, inboundPeriod.length) : 85;

      const totalDocs = inboundPeriod.length + outboundPeriod.length;
      const completeDocs =
        inboundPeriod.filter((l) => (l.noPoSuratJalan || '').trim().length > 0).length +
        outboundPeriod.filter((l) => (l.noDo || '').trim().length > 0).length;
      const docScore = totalDocs > 0 ? pct(completeDocs, totalDocs) : 85;

      const txComplete = txPeriod.filter((t) => t.jamMulai && t.jamSelesai && t.durasiMenit > 0).length;
      const txScore = txPeriod.length > 0 ? pct(txComplete, txPeriod.length) : 85;

      return [
        {
          id: 'timb_akurasi',
          label: 'Akurasi Data Timbangan Barang Masuk',
          bobot: 30,
          skor: weighScore,
          otomatis: true,
          infoAktual:
            inboundPeriod.length > 0
              ? `${accurateWeigh}/${inboundPeriod.length} selisih timbangan ≤ 2%`
              : `Belum ada barang masuk ${pLabel} (default 85)`,
        },
        {
          id: 'timb_dokumen',
          label: 'Kelengkapan Dokumen PO/SJ & DO',
          bobot: 30,
          skor: docScore,
          otomatis: true,
          infoAktual:
            totalDocs > 0
              ? `${completeDocs}/${totalDocs} dokumen lengkap`
              : `Belum ada dokumen ${pLabel} (default 85)`,
        },
        {
          id: 'timb_tx',
          label: 'Kelengkapan Jam & Durasi Transaksi',
          bobot: 20,
          skor: txScore,
          otomatis: true,
          infoAktual:
            txPeriod.length > 0
              ? `${txComplete}/${txPeriod.length} transaksi tercatat lengkap`
              : `Belum ada rincian transaksi ${pLabel} (default 85)`,
        },
        {
          id: 'timb_arsip',
          label: 'Kerapihan Arsip & Pelayanan Sopir',
          bobot: 20,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }

    case 'CHECKER': {
      const myIn = inboundPeriod.filter((l) => matchesEmployee(l.checker, tokens));
      const myOut = outboundPeriod.filter((l) => matchesEmployee(l.checker, tokens));
      const myTx = txPeriod.filter((t) => matchesEmployee(t.kerani, tokens));
      const hasIndividual = myIn.length + myOut.length + myTx.length > 0;
      const handledCount = hasIndividual
        ? myIn.length + myOut.length + myTx.length
        : inboundPeriod.length + outboundPeriod.length + txPeriod.length;
      const handledZak = hasIndividual
        ? myIn.reduce((s, l) => s + l.jumlahZak, 0) + myOut.reduce((s, l) => s + l.jumlahZak, 0)
        : inboundPeriod.reduce((s, l) => s + l.jumlahZak, 0) +
          outboundPeriod.reduce((s, l) => s + l.jumlahZak, 0);
      const prodScore = isDaily
        ? handledCount >= 3
          ? 95
          : handledCount === 2
            ? 90
            : handledCount === 1
              ? 84
              : 80
        : handledCount >= 10
          ? 95
          : handledCount >= 5
            ? 88
            : handledCount > 0
              ? 80
              : 80;

      const myOpname = opnamePeriod.filter((o) => matchesEmployee(o.petugas, tokens));
      const opPool = myOpname.length > 0 ? myOpname : opnamePeriod;
      const opOk = opPool.filter((o) => o.status === 'Sesuai').length;
      const opScore = opPool.length > 0 ? pct(opOk, opPool.length) : 85;

      const bgnWrpLogs = inspPeriod.filter(
        (i) => i.kategori === 'BANGUNAN' || i.kategori === 'MESIN_WRAPP',
      );
      const myBgnWrp = bgnWrpLogs.filter((i) => matchesEmployee(i.petugas, tokens));
      const bgnWrpTarget = assets.filter(
        (a) => a.kategori === 'BANGUNAN' || a.kategori === 'MESIN_WRAPP',
      ).length;
      const usedInsp = myBgnWrp.length > 0 ? myBgnWrp : bgnWrpLogs;
      const checkedUnits = new Set(usedInsp.map((i) => i.assetId)).size;
      const inspScore = dailyInspectionScore(checkedUnits, bgnWrpTarget, isDaily);

      return [
        {
          id: 'chk_prod',
          label: 'Produktivitas Transaksi & Zak',
          bobot: 30,
          skor: prodScore,
          otomatis: true,
          infoAktual:
            handledCount > 0
              ? `${hasIndividual ? 'Individu' : 'Tim'}: ${handledCount} transaksi (${handledZak.toLocaleString('id-ID')} zak)`
              : `Belum ada transaksi ${pLabel} (default 80)`,
        },
        {
          id: 'chk_opname',
          label: 'Akurasi Stok & Nomor Lot',
          bobot: 30,
          skor: opScore,
          otomatis: true,
          infoAktual:
            opPool.length > 0
              ? `${myOpname.length > 0 ? 'Individu' : 'Tim'}: ${opOk}/${opPool.length} sesuai`
              : `Belum ada opname ${pLabel} (default 85)`,
        },
        {
          id: 'chk_inspeksi',
          label: 'Cek Bangunan & Mesin Wrapp',
          bobot: 20,
          skor: inspScore,
          otomatis: true,
          infoAktual:
            checkedUnits > 0
              ? `${myBgnWrp.length > 0 ? 'Individu' : 'Tim'}: ${checkedUnits}/${bgnWrpTarget} unit dicek`
              : `Belum ada cek bangunan/wrapp ${pLabel} (default ${isDaily ? 80 : 0})`,
        },
        {
          id: 'chk_disiplin',
          label: 'Kedisiplinan & Kerjasama Tim',
          bobot: 20,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }

    case 'FORKLIFT': {
      const flFuelAll = fuelPeriod.filter((f) => f.unitType === 'FORKLIFT');
      const myFuel = flFuelAll.filter((f) => matchesEmployee(f.operator, tokens));
      const fuelPool = myFuel.length > 0 ? myFuel : flFuelAll;
      const fuelScore =
        fuelPool.length > 0
          ? clampScore(
              fuelPool.reduce((s, f) => {
                if (f.statusEfisiensi === 'Irit') return s + 100;
                if (f.statusEfisiensi === 'Normal') return s + 88;
                return s + 60;
              }, 0) / fuelPool.length,
            )
          : 85;

      const flGenLogs = inspPeriod.filter(
        (i) => i.kategori === 'FORKLIFT' || i.kategori === 'GENSET',
      );
      const myFlGen = flGenLogs.filter((i) => matchesEmployee(i.petugas, tokens));
      const flGenTarget = assets.filter(
        (a) => a.kategori === 'FORKLIFT' || a.kategori === 'GENSET',
      ).length;
      const usedFlGen = myFlGen.length > 0 ? myFlGen : flGenLogs;
      const checkedUnits = new Set(usedFlGen.map((i) => i.assetId)).size;
      const inspScore = dailyInspectionScore(checkedUnits, flGenTarget, isDaily);

      const qDone = queuesPeriod.filter((q) => q.status === 'Selesai').length;
      const prodScore = queuesPeriod.length > 0 ? pct(qDone, queuesPeriod.length) : 85;

      return [
        {
          id: 'fl_solar',
          label: 'Efisiensi Pemakaian Solar (HM)',
          bobot: 35,
          skor: fuelScore,
          otomatis: true,
          infoAktual:
            fuelPool.length > 0
              ? `${myFuel.length > 0 ? 'Individu' : 'Tim'}: ${fuelPool.length} catatan solar`
              : `Belum ada data solar ${pLabel} (default 85)`,
        },
        {
          id: 'fl_inspeksi',
          label: 'Kedisiplinan Cek Forklift & Genset',
          bobot: 25,
          skor: inspScore,
          otomatis: true,
          infoAktual:
            checkedUnits > 0
              ? `${myFlGen.length > 0 ? 'Individu' : 'Tim'}: ${checkedUnits}/${flGenTarget} unit dicek`
              : `Belum ada cek forklift/genset ${pLabel} (default ${isDaily ? 80 : 0})`,
        },
        {
          id: 'fl_prod',
          label: 'Produktivitas Bongkar Muat',
          bobot: 20,
          skor: prodScore,
          otomatis: true,
          infoAktual:
            queuesPeriod.length > 0
              ? `${qDone}/${queuesPeriod.length} antrian selesai`
              : `Belum ada antrian ${pLabel} (default 85)`,
        },
        {
          id: 'fl_k3',
          label: 'Keselamatan Kerja (K3) & Kehadiran',
          bobot: 20,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }

    case 'SATPAM': {
      const myQueue = queuesPeriod.filter((q) => matchesEmployee(q.petugasSatpam, tokens));
      const qPool = myQueue.length > 0 ? myQueue : queuesPeriod;
      const qLogged = qPool.filter((q) => q.jamMasuk && q.jamKeluar).length;
      const queueScore = qPool.length > 0 ? pct(qLogged, qPool.length) : 85;

      const aparLogs = inspPeriod.filter((i) => i.kategori === 'APAR');
      const myApar = aparLogs.filter((i) => matchesEmployee(i.petugas, tokens));
      const aparTarget = assets.filter((a) => a.kategori === 'APAR').length;
      const usedApar = myApar.length > 0 ? myApar : aparLogs;
      const checkedApar = new Set(usedApar.map((i) => i.assetId)).size;
      const aparScore = dailyInspectionScore(checkedApar, aparTarget, isDaily);

      return [
        {
          id: 'sat_gerbang',
          label: 'Pencatatan Antrian & Jam Gerbang',
          bobot: 35,
          skor: queueScore,
          otomatis: true,
          infoAktual:
            qPool.length > 0
              ? `${myQueue.length > 0 ? 'Individu' : 'Tim'}: ${qLogged}/${qPool.length} jam masuk/keluar lengkap`
              : `Belum ada antrian ${pLabel} (default 85)`,
        },
        {
          id: 'sat_apar',
          label: 'Inspeksi Rutin Unit APAR',
          bobot: 30,
          skor: aparScore,
          otomatis: true,
          infoAktual:
            checkedApar > 0
              ? `${myApar.length > 0 ? 'Individu' : 'Tim'}: ${checkedApar}/${aparTarget} APAR dicek`
              : `Belum ada cek APAR ${pLabel} (default ${isDaily ? 80 : 0})`,
        },
        {
          id: 'sat_patroli',
          label: 'Keamanan Area & Patroli Shift',
          bobot: 20,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
        {
          id: 'sat_disiplin',
          label: 'Kedisiplinan, Kehadiran & Sikap',
          bobot: 15,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }

    case 'OB': {
      const kbrLogs = inspPeriod.filter((i) => i.kategori === 'KEBERSIHAN');
      const myKbr = kbrLogs.filter((i) => matchesEmployee(i.petugas, tokens));
      const kbrTarget = assets.filter((a) => a.kategori === 'KEBERSIHAN').length;
      const usedKbr = myKbr.length > 0 ? myKbr : kbrLogs;
      const checkedAreas = new Set(usedKbr.map((i) => i.assetId)).size;
      const kbrScore = dailyInspectionScore(checkedAreas, kbrTarget, isDaily);

      return [
        {
          id: 'ob_cek',
          label: 'Kelengkapan Cek Kebersihan Area',
          bobot: 45,
          skor: kbrScore,
          otomatis: true,
          infoAktual:
            checkedAreas > 0
              ? `${myKbr.length > 0 ? 'Individu' : 'Tim'}: ${checkedAreas}/${kbrTarget} area dicek`
              : `Belum ada cek kebersihan ${pLabel} (default ${isDaily ? 80 : 0})`,
        },
        {
          id: 'ob_kualitas',
          label: 'Kualitas & Kerapihan Area Gudang/Kantor',
          bobot: 30,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
        {
          id: 'ob_disiplin',
          label: 'Kedisiplinan & Kehadiran',
          bobot: 25,
          skor: 85,
          otomatis: false,
          infoAktual: 'Penilaian manual Kepala Gudang',
        },
      ];
    }
  }
}

export function sortKpiEmployees(
  employees: KpiEmployee[],
  orderMap: Record<KpiPosition, number>,
): KpiEmployee[] {
  return [...employees].sort((a, b) => {
    const posDiff = (orderMap[a.posisi] ?? 99) - (orderMap[b.posisi] ?? 99);
    if (posDiff !== 0) return posDiff;
    const ordDiff = (a.urutan ?? 0) - (b.urutan ?? 0);
    if (ordDiff !== 0) return ordDiff;
    return a.nama.localeCompare(b.nama);
  });
}
