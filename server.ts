import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ROLE_DEFINITIONS } from './src/lib/authRoles.ts';
import { allocateFifoStock, FifoAllocationItem } from './src/lib/fifoEngine.ts';
import {
  formatLocationsSummary,
  formatLotGabunganSummary,
  normalizeLotItems,
  roundQty,
} from './src/lib/lotUtils.ts';
import {
  computeFuelMetrics,
  recalculateConsumableBalances,
} from './src/lib/operationalUtils.ts';
import { computeDuration } from './src/lib/transactionUtils.ts';
import {
  AuditAction,
  AuditLogEntry,
  CONSUMABLE_META,
  ConsumableCategory,
  ConsumableStockLog,
  CustomerReturnLog,
  DEFAULT_INSPECTION_ASSETS_TEMPLATE,
  DEFAULT_KPI_EMPLOYEES_TEMPLATE,
  DEFAULT_LOCATIONS_TEMPLATE,
  DEFAULT_SKUS_TEMPLATE,
  DockQueue,
  FuelUsageLog,
  InboundLog,
  InspectionAsset,
  InspectionCategory,
  InspectionLog,
  InspectionResultStatus,
  KG_PER_ZAK,
  KPI_POSITION_LIST,
  KPI_POSITION_META,
  DEFAULT_ANNUAL_LEAVE_QUOTA,
  KpiEmployee,
  KpiEvaluation,
  KpiMetricScore,
  KpiPosition,
  KpiPredicate,
  LEAVE_STATUS_LIST,
  LEAVE_TYPE_LIST,
  LeaveRecord,
  LeaveStatus,
  LeaveType,
  LoadSchedule,
  LotBreakdownItem,
  MAINTENANCE_TYPE_LIST,
  MAINTENANCE_UNIT_TYPES,
  MaintenanceLog,
  MaintenanceSchedule,
  MaintenanceType,
  MaintenanceUnitType,
  MasterCustomer,
  MasterLocation,
  MasterSku,
  OutboundLog,
  OverStapelLog,
  ReturnReplacementStatus,
  StockBatch,
  StockJenis,
  StockOpnameLog,
  StockOpnameStatus,
  TransactionDetail,
  UnloadSchedule,
  UserRole,
  WorkspaceDoc,
} from './src/types/wms.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_DIR = path.resolve(__dirname, 'data');
const DB_FILE = path.join(DB_DIR, 'wms-db.json');

interface PasswordRecord {
  salt: string;
  hash: string;
}

type PasswordProtectedRole = 'KEPALA_GUDANG' | 'WAKIL_KEPALA' | 'ADMIN';

export interface WmsStore {
  workspace: WorkspaceDoc;
  skus: MasterSku[];
  locations: MasterLocation[];
  customers?: MasterCustomer[];
  stockBatches: StockBatch[];
  unloadSchedules: UnloadSchedule[];
  loadSchedules: LoadSchedule[];
  dockQueues: DockQueue[];
  inboundLogs: InboundLog[];
  outboundLogs: OutboundLog[];
  transactionDetails: TransactionDetail[];
  inspectionAssets: InspectionAsset[];
  inspectionLogs: InspectionLog[];
  fuelUsageLogs: FuelUsageLog[];
  consumableStockLogs: ConsumableStockLog[];
  stockOpnameLogs?: StockOpnameLog[];
  overStapelLogs?: OverStapelLog[];
  customerReturns?: CustomerReturnLog[];
  kpiEmployees?: KpiEmployee[];
  kpiEvaluations?: KpiEvaluation[];
  leaveRecords?: LeaveRecord[];
  auditLogs?: AuditLogEntry[];
  maintenanceSchedules?: MaintenanceSchedule[];
  maintenanceLogs?: MaintenanceLog[];
  deletedTransactionRefs?: string[];
  authCredentials?: Partial<Record<PasswordProtectedRole, PasswordRecord>>;
  recoveryCodes?: Partial<Record<PasswordProtectedRole, PasswordRecord>>;
}

function buildDefaultKpiEmployees(ownerId = 'default'): KpiEmployee[] {
  return DEFAULT_KPI_EMPLOYEES_TEMPLATE.map((tpl, idx) => ({
    id: `kpi_emp_seed_${String(idx + 1).padStart(2, '0')}`,
    ownerId,
    nama: tpl.nama,
    posisi: tpl.posisi,
    aliasPencocokan: '',
    aktif: true,
    urutan: tpl.urutan,
    kuotaCutiTahunan: DEFAULT_ANNUAL_LEAVE_QUOTA,
  }));
}

function isValidIsoCalendarDate(val: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function computeInclusiveDaysServer(start: string, end: string): number {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const sUtc = Date.UTC(sy, sm - 1, sd);
  const eUtc = Date.UTC(ey, em - 1, ed);
  if (!Number.isFinite(sUtc) || !Number.isFinite(eUtc) || eUtc < sUtc) return 0;
  return Math.round((eUtc - sUtc) / (24 * 60 * 60 * 1000)) + 1;
}

function clampKpiNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function computeKpiFinalScore(metrik: KpiMetricScore[]): {
  skorAkhir: number;
  predikat: KpiPredicate;
} {
  const totalWeight = metrik.reduce((sum, m) => sum + (Number(m.bobot) || 0), 0);
  const skorAkhir =
    totalWeight > 0
      ? Math.round(
          (metrik.reduce((sum, m) => sum + clampKpiNumber(m.skor) * (Number(m.bobot) || 0), 0) /
            totalWeight) *
            10,
        ) / 10
      : 0;
  const predikat: KpiPredicate =
    skorAkhir >= 90
      ? 'Sangat Baik'
      : skorAkhir >= 80
        ? 'Baik'
        : skorAkhir >= 70
          ? 'Cukup'
          : 'Perlu Pembinaan';
  return { skorAkhir, predikat };
}

function isValidKpiPosition(value: unknown): value is KpiPosition {
  return typeof value === 'string' && (KPI_POSITION_LIST as string[]).includes(value);
}

function ensureCustomerRegistered(
  store: WmsStore,
  namaCustomer: string,
  sumber: 'Barang Keluar' | 'Manual' = 'Manual',
  catatan = '',
): boolean {
  const clean = (namaCustomer || '').trim();
  if (!clean || clean === '-') return false;
  if (!Array.isArray(store.customers)) {
    store.customers = [];
  }
  const key = clean.toLowerCase();
  const exists = store.customers.some((c) => c.namaCustomer.trim().toLowerCase() === key);
  if (exists) return false;
  store.customers.push({
    id: makeId('cust'),
    ownerId: 'default',
    namaCustomer: clean,
    catatan: catatan.trim(),
    sumber,
  });
  return true;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function createInitialStore(): WmsStore {
  const ownerId = 'default';
  const today = new Date().toISOString().slice(0, 10);

  const locations: MasterLocation[] = DEFAULT_LOCATIONS_TEMPLATE.map((loc, idx) => ({
    id: `loc_${idx + 1}`,
    ownerId,
    kodeArea: loc.kodeArea,
    area: loc.area,
    kapasitasMaksimalZak: loc.kapasitasMaksimalZak,
  }));

  const skus: MasterSku[] = DEFAULT_SKUS_TEMPLATE.map((sku, idx) => ({
    id: `sku_${idx + 1}`,
    ownerId,
    ...sku,
  }));

  const inspectionAssets: InspectionAsset[] = DEFAULT_INSPECTION_ASSETS_TEMPLATE.map((asset, idx) => ({
    id: `asset_${idx + 1}`,
    ownerId,
    kategori: asset.kategori,
    kodeUnit: asset.kodeUnit,
    namaUnit: asset.namaUnit,
    lokasi: asset.lokasi,
    spesifikasi: asset.spesifikasi,
    tanggalKadaluarsa: asset.tanggalKadaluarsa,
    statusKondisi: 'Belum Dicek',
    tanggalCekTerakhir: '',
    petugasTerakhir: '',
    catatanTerakhir: '',
  }));

  const stockBatches: StockBatch[] = [
    {
      id: 'batch_1',
      ownerId,
      tanggalMasuk: '2026-11-20',
      urutanMasuk: 1,
      kodeSku: 'SKU-PP-HI10',
      namaBarang: 'Polipropilena Homopolimer HI10',
      grade: 'Prime A',
      jumlahZakAwal: 200,
      sisaZak: 200,
      sisaKg: 200 * KG_PER_ZAK,
      lot: 'LOT-261120-A',
      asalPemasok: 'PT Chandra Asri',
      noPoSuratJalan: 'SJ-2026-1101',
      lokasiKode: 'A01',
      lokasiArea: 'Gudang A',
      checker: 'Budi Santoso',
      timbanganKg: 200 * KG_PER_ZAK,
      jenis: 'Bukit',
      catatan: 'Stok awal FIFO',
      status: 'Tersedia',
    },
    {
      id: 'batch_2',
      ownerId,
      tanggalMasuk: '2026-11-25',
      urutanMasuk: 2,
      kodeSku: 'SKU-PP-HI10',
      namaBarang: 'Polipropilena Homopolimer HI10',
      grade: 'Prime A',
      jumlahZakAwal: 50,
      sisaZak: 50,
      sisaKg: 50 * KG_PER_ZAK,
      lot: 'LOT-261125-B',
      asalPemasok: 'PT Chandra Asri',
      noPoSuratJalan: 'SJ-2026-1114',
      lokasiKode: 'A03',
      lokasiArea: 'Gudang A',
      checker: 'Budi Santoso',
      timbanganKg: 50 * KG_PER_ZAK,
      jenis: 'Alokasi',
      catatan: 'Stok awal FIFO',
      status: 'Tersedia',
    },
    {
      id: 'batch_3',
      ownerId,
      tanggalMasuk: '2026-12-01',
      urutanMasuk: 3,
      kodeSku: 'SKU-PP-HI10',
      namaBarang: 'Polipropilena Homopolimer HI10',
      grade: 'Prime A',
      jumlahZakAwal: 120,
      sisaZak: 120,
      sisaKg: 120 * KG_PER_ZAK,
      lot: 'LOT-261201-C',
      asalPemasok: 'PT Chandra Asri',
      noPoSuratJalan: 'SJ-2026-1202',
      lokasiKode: 'A06',
      lokasiArea: 'Gudang A',
      checker: 'Budi Santoso',
      timbanganKg: 120 * KG_PER_ZAK,
      jenis: 'Bukit',
      catatan: 'Stok awal FIFO',
      status: 'Tersedia',
    },
    {
      id: 'batch_4',
      ownerId,
      tanggalMasuk: '2026-12-04',
      urutanMasuk: 4,
      kodeSku: 'SKU-PE-HD52',
      namaBarang: 'HDPE Injection Molding HD52',
      grade: 'Prime A',
      jumlahZakAwal: 160,
      sisaZak: 160,
      sisaKg: 160 * KG_PER_ZAK,
      lot: 'LOT-261204-D',
      asalPemasok: 'PT Lotte Chemical',
      noPoSuratJalan: 'SJ-2026-1208',
      lokasiKode: 'B01',
      lokasiArea: 'Gudang B',
      checker: 'Budi Santoso',
      timbanganKg: 160 * KG_PER_ZAK,
      jenis: 'Tokoplas',
      catatan: 'Stok awal FIFO',
      status: 'Tersedia',
    },
    {
      id: 'batch_5',
      ownerId,
      tanggalMasuk: '2026-12-06',
      urutanMasuk: 5,
      kodeSku: 'SKU-LLDPE-18',
      namaBarang: 'LLDPE Film Grade 18',
      grade: 'Standard',
      jumlahZakAwal: 300,
      sisaZak: 300,
      sisaKg: 300 * KG_PER_ZAK,
      lot: 'LOT-261206-E',
      asalPemasok: 'PT Bukit Makmur',
      noPoSuratJalan: 'SJ-2026-1215',
      lokasiKode: 'G01',
      lokasiArea: 'Gudang G',
      checker: 'Andi Wijaya',
      timbanganKg: 300 * KG_PER_ZAK,
      jenis: 'Bukit',
      catatan: 'Kapasitas penuh (300/300 zak)',
      status: 'Tersedia',
    },
  ];

  const loadId = 'load_1';
  const queueId = 'queue_1';

  const dockQueues: DockQueue[] = [
    {
      id: queueId,
      ownerId,
      tipe: 'Muat',
      referensiId: loadId,
      noDokumen: 'DO-2026-0891',
      tanggal: today,
      kodeSku: 'SKU-PP-HI10',
      namaBarang: 'Polipropilena Homopolimer HI10',
      pihakTerkait: 'PT Sinar Plastik Jaya',
      jumlahZak: 300,
      jumlahKg: 300 * KG_PER_ZAK,
      jenis: 'Bukit',
      transporter: 'PT Samudera Logistik',
      noMobil: '',
      namaSopir: '',
      jamMasuk: '',
      jamKeluar: '',
      petugasSatpam: '',
      status: 'Menunggu',
    },
  ];

  const loadSchedules: LoadSchedule[] = [
    {
      id: loadId,
      ownerId,
      tanggal: today,
      noDo: 'DO-2026-0891',
      kodeSku: 'SKU-PP-HI10',
      namaBarang: 'Polipropilena Homopolimer HI10',
      namaCustomer: 'PT Sinar Plastik Jaya',
      jumlahZak: 300,
      jumlahKg: 300 * KG_PER_ZAK,
      jenis: 'Bukit',
      transporter: 'PT Samudera Logistik',
      noMobil: '',
      namaSopir: '',
      catatan: 'Pengiriman reguler 300 zak (uji pemecahan lokasi FIFO)',
      status: 'Dalam Antrian',
      queueId,
    },
  ];

  const inboundLogs: InboundLog[] = stockBatches.map((b, idx) => ({
    id: `in_${idx + 1}`,
    ownerId,
    tanggalMasuk: b.tanggalMasuk,
    noTransaksiSage: `SAGE-${b.noPoSuratJalan.replace(/^SJ-/, '')}`,
    kodeSku: b.kodeSku,
    namaBarang: b.namaBarang,
    grade: b.grade,
    jumlahZak: b.jumlahZakAwal,
    jumlahKg: b.jumlahZakAwal * KG_PER_ZAK,
    lot: b.lot,
    asalPemasok: b.asalPemasok,
    noPoSuratJalan: b.noPoSuratJalan,
    lokasi: b.lokasiKode,
    checker: b.checker,
    timbangan: b.timbanganKg,
    jenis: b.jenis,
    catatan: b.catatan,
    unloadScheduleId: '',
    batchId: b.id,
  }));

  stockBatches.forEach((b, idx) => {
    b.noTransaksiSage = inboundLogs[idx].noTransaksiSage;
  });

  const seededOp = createInitialFuelAndConsumableSeeds(today, inspectionAssets);

  const store: WmsStore = {
    workspace: {
      id: 'default',
      ownerId,
      name: 'Gudang Utama FIFO',
      seeded: true,
      mesinWrappSeeded: true,
      consumableSeeded: true,
    },
    skus,
    locations,
    stockBatches,
    unloadSchedules: [],
    loadSchedules,
    dockQueues,
    inboundLogs,
    outboundLogs: [],
    transactionDetails: [],
    inspectionAssets,
    inspectionLogs: [],
    fuelUsageLogs: seededOp.fuelUsageLogs,
    consumableStockLogs: seededOp.consumableStockLogs,
    stockOpnameLogs: [],
    overStapelLogs: [],
    customerReturns: [],
    kpiEmployees: buildDefaultKpiEmployees(ownerId),
    kpiEvaluations: [],
    leaveRecords: [],
    authCredentials: {},
  };
  syncTransactionsFromInboundOutbound(store);
  return store;
}

function createInitialFuelAndConsumableSeeds(
  today: string,
  inspectionAssets: InspectionAsset[],
): { fuelUsageLogs: FuelUsageLog[]; consumableStockLogs: ConsumableStockLog[] } {
  const ownerId = 'default';
  const baseDate = `${today.slice(0, 7)}-01`;
  const findAsset = (kode: string, fallbackKat: 'FORKLIFT' | 'GENSET', fallbackName: string) =>
    inspectionAssets.find((a) => a.kodeUnit === kode) ?? {
      id: `asset_seed_${kode.toLowerCase()}`,
      kodeUnit: kode,
      namaUnit: fallbackName,
      kategori: fallbackKat,
    };

  const fl1 = findAsset('FL-01', 'FORKLIFT', 'Forklift Toyota 3 Ton #1');
  const fl2 = findAsset('FL-02', 'FORKLIFT', 'Forklift Mitsubishi 3 Ton #2');
  const fl3 = findAsset('FL-03', 'FORKLIFT', 'Forklift Electric Reach #3');
  const gs1 = findAsset('GS-01', 'GENSET', 'Genset Utama Perkins 500 kVA');

  const rawConsumables: ConsumableStockLog[] = [
    {
      id: 'cons_seed_solar_in',
      ownerId,
      kategori: 'SOLAR',
      tanggal: baseDate,
      tipe: 'Masuk',
      jumlah: 1000,
      satuan: 'Liter',
      saldoSetelah: 1000,
      referensiUnit: 'Tangki Induk Solar',
      pic: 'Admin Gudang',
      keterangan: 'Pengisian stok awal solar tangki operasional gudang',
      diisiOlehJabatan: 'Admin Gudang',
    },
    {
      id: 'cons_seed_wrapp_in',
      ownerId,
      kategori: 'PLASTIK_WRAPP',
      tanggal: baseDate,
      tipe: 'Masuk',
      jumlah: 40,
      satuan: 'Roll',
      saldoSetelah: 40,
      referensiUnit: 'Gudang Perlengkapan',
      pic: 'Admin Gudang',
      keterangan: 'Penerimaan stok plastik wrapping pallet',
      diisiOlehJabatan: 'Admin Gudang',
    },
    {
      id: 'cons_seed_wrapp_out',
      ownerId,
      kategori: 'PLASTIK_WRAPP',
      tanggal: today,
      tipe: 'Keluar',
      jumlah: 12,
      satuan: 'Roll',
      saldoSetelah: 28,
      referensiUnit: 'WRP-01 & WRP-02',
      pic: 'Kerani',
      keterangan: 'Pemakaian plastik wrapping muatan gudang',
      diisiOlehJabatan: 'Admin Gudang',
    },
    {
      id: 'cons_seed_bil_in',
      ownerId,
      kategori: 'PALLET_BIL',
      tanggal: baseDate,
      tipe: 'Masuk',
      jumlah: 250,
      satuan: 'Pcs',
      saldoSetelah: 250,
      referensiUnit: 'Stok Pallet Bil',
      pic: 'Admin Gudang',
      keterangan: 'Stok awal pallet Bil gudang penyimpanan',
      diisiOlehJabatan: 'Admin Gudang',
    },
    {
      id: 'cons_seed_bil_out',
      ownerId,
      kategori: 'PALLET_BIL',
      tanggal: today,
      tipe: 'Keluar',
      jumlah: 65,
      satuan: 'Pcs',
      saldoSetelah: 185,
      referensiUnit: 'Gudang A - D',
      pic: 'Admin Gudang',
      keterangan: 'Pemakaian pallet Bil untuk susun barang masuk',
      diisiOlehJabatan: 'Admin Gudang',
    },
    {
      id: 'cons_seed_ex_in',
      ownerId,
      kategori: 'PALLET_EX_IMPORT',
      tanggal: baseDate,
      tipe: 'Masuk',
      jumlah: 180,
      satuan: 'Pcs',
      saldoSetelah: 180,
      referensiUnit: 'Stok Pallet Ex Import',
      pic: 'Admin Gudang',
      keterangan: 'Stok awal pallet Ex Import siap pakai',
      diisiOlehJabatan: 'Admin Gudang',
    },
    {
      id: 'cons_seed_ex_out',
      ownerId,
      kategori: 'PALLET_EX_IMPORT',
      tanggal: today,
      tipe: 'Keluar',
      jumlah: 40,
      satuan: 'Pcs',
      saldoSetelah: 140,
      referensiUnit: 'Loading Dock Utama',
      pic: 'Admin Gudang',
      keterangan: 'Pemakaian pallet Ex Import untuk pengiriman DO',
      diisiOlehJabatan: 'Admin Gudang',
    },
  ];

  const fuelSpecs: Array<{
    id: string;
    consId: string;
    unitType: 'FORKLIFT' | 'GENSET';
    asset: { id: string; kodeUnit: string; namaUnit: string };
    hmAwal: number;
    hmAkhir: number;
    solarLiter: number;
    operator: string;
    keterangan: string;
  }> = [
    {
      id: 'fuel_seed_fl1',
      consId: 'cons_seed_solar_fl1',
      unitType: 'FORKLIFT',
      asset: fl1,
      hmAwal: 1240,
      hmAkhir: 1250,
      solarLiter: 22,
      operator: 'Budi Santoso',
      keterangan: 'Operasional bongkar muat shift pagi (efisien/irit)',
    },
    {
      id: 'fuel_seed_fl2',
      consId: 'cons_seed_solar_fl2',
      unitType: 'FORKLIFT',
      asset: fl2,
      hmAwal: 980,
      hmAkhir: 988,
      solarLiter: 24,
      operator: 'Andi Wijaya',
      keterangan: 'Operasional stacking Gudang E-H (normal)',
    },
    {
      id: 'fuel_seed_fl3',
      consId: 'cons_seed_solar_fl3',
      unitType: 'FORKLIFT',
      asset: fl3,
      hmAwal: 410,
      hmAkhir: 416,
      solarLiter: 29,
      operator: 'Rizky Pratama',
      keterangan: 'Konsumsi tinggi (>3.5 L/jam), perlu cek filter/injektor',
    },
    {
      id: 'fuel_seed_gs1',
      consId: 'cons_seed_solar_gs1',
      unitType: 'GENSET',
      asset: gs1,
      hmAwal: 312,
      hmAkhir: 315,
      solarLiter: 120,
      operator: 'Budi Santoso',
      keterangan: 'Back-up listrik gudang & mesin wrapping saat pemadaman PLN',
    },
  ];

  const fuelUsageLogs: FuelUsageLog[] = [];
  for (const spec of fuelSpecs) {
    const metrics = computeFuelMetrics({
      unitType: spec.unitType,
      hmAwal: spec.hmAwal,
      hmAkhir: spec.hmAkhir,
      solarLiter: spec.solarLiter,
    });
    fuelUsageLogs.push({
      id: spec.id,
      ownerId,
      unitType: spec.unitType,
      assetId: spec.asset.id,
      kodeUnit: spec.asset.kodeUnit,
      namaUnit: spec.asset.namaUnit,
      tanggal: today,
      ...metrics,
      operator: spec.operator,
      keterangan: spec.keterangan,
      consumableLogId: spec.consId,
      diisiOlehJabatan: 'Operator Forklift',
    });
    rawConsumables.push({
      id: spec.consId,
      ownerId,
      kategori: 'SOLAR',
      tanggal: today,
      tipe: 'Keluar',
      jumlah: metrics.solarLiter,
      satuan: 'Liter',
      saldoSetelah: 0,
      referensiUnit: `${spec.asset.kodeUnit} (${metrics.jamJalan} jam)`,
      pic: spec.operator,
      keterangan: `Pemakaian solar ${spec.asset.kodeUnit} HM ${metrics.hmAwal}–${metrics.hmAkhir}`,
      fuelLogId: spec.id,
      diisiOlehJabatan: 'Operator Forklift',
    });
  }

  return {
    fuelUsageLogs,
    consumableStockLogs: recalculateConsumableBalances(rawConsumables),
  };
}

function syncTransactionsFromInboundOutbound(store: WmsStore): boolean {
  const existing = Array.isArray(store.transactionDetails) ? store.transactionDetails : [];
  const deletedSet = new Set(Array.isArray(store.deletedTransactionRefs) ? store.deletedTransactionRefs : []);
  const next: TransactionDetail[] = [];

  // 1. Sumber dari Barang Masuk (1 baris InboundLog = 1 Rincian Transaksi)
  for (const log of store.inboundLogs || []) {
    if (
      deletedSet.has(`in:${log.id}`) ||
      (log.unloadScheduleId && deletedSet.has(`in:${log.unloadScheduleId}`))
    ) {
      continue;
    }
    const match = existing.find(
      (t) =>
        (t.sumber === 'Barang Masuk' || t.sumber === 'Bongkar') &&
        (t.referensiId === log.id || (log.unloadScheduleId && t.referensiId === log.unloadScheduleId)),
    );
    if (match?.manualOverride) {
      next.push({
        ...match,
        noTransaksiSage: match.noTransaksiSage || log.noTransaksiSage || '',
        referensiId: log.id,
        sumber: 'Barang Masuk',
      });
      continue;
    }
    const jamMulai = match?.jamMulai ?? '08:00';
    const jamSelesai = match?.jamSelesai ?? '09:00';
    const duration = computeDuration(jamMulai, jamSelesai);

    next.push({
      id: match?.id ?? `trx_in_${log.id}`,
      ownerId: log.ownerId || 'default',
      tanggal: log.tanggalMasuk,
      noTransaksiSage: log.noTransaksiSage || match?.noTransaksiSage || '',
      noDo: log.noPoSuratJalan,
      kodeSku: log.kodeSku,
      namaBarang: log.namaBarang,
      jumlahZak: log.jumlahZak,
      jamMulai,
      jamSelesai,
      lamaWaktu: duration.lamaWaktu,
      durasiMenit: duration.durasiMenit,
      kerani: match?.kerani || log.checker || '',
      jenis: log.jenis,
      sumber: 'Barang Masuk',
      referensiId: log.id,
      diisiOlehJabatan: match?.diisiOlehJabatan || log.diisiOlehJabatan,
    });
  }

  // 2. Sumber dari Barang Keluar (dikelompokkan per DO / loadScheduleId agar total zak sesuai DO)
  const outGroups = new Map<string, OutboundLog[]>();
  for (const log of store.outboundLogs || []) {
    const key = log.loadScheduleId || `${log.noDo}::${log.tanggalKeluar}`;
    const arr = outGroups.get(key) ?? [];
    arr.push(log);
    outGroups.set(key, arr);
  }

  for (const [groupKey, groupLogs] of outGroups.entries()) {
    if (deletedSet.has(`out:${groupKey}`)) {
      continue;
    }
    const first = groupLogs[0];
    const totalZak = roundQty(groupLogs.reduce((sum, l) => sum + l.jumlahZak, 0));
    const match = existing.find(
      (t) =>
        (t.sumber === 'Barang Keluar' || t.sumber === 'Muat') &&
        t.referensiId === groupKey,
    );
    if (match?.manualOverride) {
      next.push({
        ...match,
        noTransaksiSage: '',
        referensiId: groupKey,
        sumber: 'Barang Keluar',
      });
      continue;
    }
    const jamMulai =
      first.jamMulai !== undefined && first.jamMulai !== ''
        ? first.jamMulai
        : (match?.jamMulai ?? '');
    const jamSelesai =
      first.jamSelesai !== undefined && first.jamSelesai !== ''
        ? first.jamSelesai
        : (match?.jamSelesai ?? '');
    const duration = computeDuration(jamMulai, jamSelesai);

    next.push({
      id: match?.id ?? `trx_out_${groupKey}`,
      ownerId: first.ownerId || 'default',
      tanggal: first.tanggalKeluar,
      noTransaksiSage: '',
      noDo: first.noDo,
      kodeSku: first.kodeSku,
      namaBarang: first.namaBarang,
      jumlahZak: totalZak,
      jamMulai,
      jamSelesai,
      lamaWaktu: duration.lamaWaktu,
      durasiMenit: duration.durasiMenit,
      kerani: match?.kerani || first.checker || '',
      jenis: first.jenis,
      sumber: 'Barang Keluar',
      referensiId: groupKey,
      diisiOlehJabatan: match?.diisiOlehJabatan || first.diisiOlehJabatan,
    });
  }

  for (const t of existing) {
    if (t.sumber === 'Manual') {
      next.push(t);
    }
  }

  const changed = JSON.stringify(existing) !== JSON.stringify(next);
  store.transactionDetails = next;
  return changed;
}

function migrateStore(rawStore: WmsStore): WmsStore {
  let changed = false;
  const store = { ...rawStore };

  // Jika database lama belum punya inboundLogs & outboundLogs tetapi sudah punya stockBatches,
  // buat inboundLogs awal agar Barang Masuk dan Rincian Transaksi konsisten.
  if (
    (!Array.isArray(store.inboundLogs) || store.inboundLogs.length === 0) &&
    (!Array.isArray(store.outboundLogs) || store.outboundLogs.length === 0) &&
    Array.isArray(store.stockBatches) &&
    store.stockBatches.length > 0
  ) {
    store.inboundLogs = store.stockBatches.map((b, idx) => ({
      id: `in_${idx + 1}`,
      ownerId: b.ownerId || 'default',
      tanggalMasuk: b.tanggalMasuk,
      noTransaksiSage: b.noTransaksiSage || `SAGE-${b.noPoSuratJalan.replace(/^SJ-/, '')}`,
      kodeSku: b.kodeSku,
      namaBarang: b.namaBarang,
      grade: b.grade,
      jumlahZak: b.jumlahZakAwal,
      jumlahKg: b.jumlahZakAwal * KG_PER_ZAK,
      lot: b.lot,
      asalPemasok: b.asalPemasok,
      noPoSuratJalan: b.noPoSuratJalan,
      lokasi: b.lokasiKode,
      checker: b.checker,
      timbangan: b.timbanganKg,
      jenis: b.jenis,
      catatan: b.catatan,
      unloadScheduleId: '',
      batchId: b.id,
    }));
    changed = true;
  }

  if (Array.isArray(store.inboundLogs)) {
    store.inboundLogs = store.inboundLogs.map((l) => {
      if (typeof l.noTransaksiSage === 'string') return l;
      changed = true;
      return { ...l, noTransaksiSage: '' };
    });
  }

  if (syncTransactionsFromInboundOutbound(store)) {
    changed = true;
  }

  // Migrasi satu kali untuk menambahkan 2 unit Mesin Wrapp ke database yang sudah ada
  if (!store.workspace) {
    store.workspace = {
      id: 'default',
      ownerId: 'default',
      name: 'Gudang Utama FIFO',
      seeded: true,
      mesinWrappSeeded: false,
    };
    changed = true;
  }
  if (!store.workspace.mesinWrappSeeded) {
    const existingWrapp = (store.inspectionAssets || []).some((a) => a.kategori === 'MESIN_WRAPP');
    if (!existingWrapp) {
      const wrappTemplates = DEFAULT_INSPECTION_ASSETS_TEMPLATE.filter((t) => t.kategori === 'MESIN_WRAPP');
      const seededWrapp: InspectionAsset[] = wrappTemplates.map((t, idx) => ({
        id: `asset_wrp_${idx + 1}`,
        ownerId: 'default',
        kategori: t.kategori,
        kodeUnit: t.kodeUnit,
        namaUnit: t.namaUnit,
        lokasi: t.lokasi,
        spesifikasi: t.spesifikasi,
        tanggalKadaluarsa: t.tanggalKadaluarsa,
        statusKondisi: 'Belum Dicek',
        tanggalCekTerakhir: '',
        petugasTerakhir: '',
        catatanTerakhir: '',
      }));
      store.inspectionAssets = [...(store.inspectionAssets || []), ...seededWrapp];
    }
    store.workspace = { ...store.workspace, mesinWrappSeeded: true };
    changed = true;
  }

  if (!Array.isArray(store.fuelUsageLogs)) {
    store.fuelUsageLogs = [];
    changed = true;
  }
  if (!Array.isArray(store.consumableStockLogs)) {
    store.consumableStockLogs = [];
    changed = true;
  }
  if (!Array.isArray(store.stockOpnameLogs)) {
    store.stockOpnameLogs = [];
    changed = true;
  }
  if (!Array.isArray(store.overStapelLogs)) {
    store.overStapelLogs = [];
    changed = true;
  }
  if (!Array.isArray(store.customerReturns)) {
    store.customerReturns = [];
    changed = true;
  }
  if (!Array.isArray(store.customers)) {
    store.customers = [];
    changed = true;
  }
  if (!Array.isArray(store.kpiEmployees) || store.kpiEmployees.length === 0) {
    store.kpiEmployees = buildDefaultKpiEmployees('default');
    changed = true;
  }
  if (!Array.isArray(store.kpiEvaluations)) {
    store.kpiEvaluations = [];
    changed = true;
  }
  if (!Array.isArray(store.leaveRecords)) {
    store.leaveRecords = [];
    changed = true;
  }
  // Pastikan seluruh karyawan KPI lama memiliki nilai kuotaCutiTahunan default
  if (store.kpiEmployees.some((e) => typeof e.kuotaCutiTahunan !== 'number')) {
    store.kpiEmployees = store.kpiEmployees.map((e) =>
      typeof e.kuotaCutiTahunan === 'number'
        ? e
        : { ...e, kuotaCutiTahunan: DEFAULT_ANNUAL_LEAVE_QUOTA },
    );
    changed = true;
  }
  if (!store.workspace.customersSeeded) {
    for (const outLog of store.outboundLogs || []) {
      ensureCustomerRegistered(store, outLog.namaCustomer, 'Barang Keluar');
    }
    store.workspace = { ...store.workspace, customersSeeded: true };
    changed = true;
  }

  if (!store.workspace.consumableSeeded) {
    if (store.fuelUsageLogs.length === 0 && store.consumableStockLogs.length === 0) {
      const today = new Date().toISOString().slice(0, 10);
      const seededOp = createInitialFuelAndConsumableSeeds(today, store.inspectionAssets || []);
      store.fuelUsageLogs = seededOp.fuelUsageLogs;
      store.consumableStockLogs = seededOp.consumableStockLogs;
    } else {
      store.consumableStockLogs = recalculateConsumableBalances(store.consumableStockLogs);
    }
    store.workspace = { ...store.workspace, consumableSeeded: true };
    changed = true;
  } else {
    const hasOldPalletUnit = store.consumableStockLogs.some(
      (c) => (c.kategori === 'PALLET_BIL' || c.kategori === 'PALLET_EX_IMPORT') && c.satuan !== 'Pcs',
    );
    if (hasOldPalletUnit) {
      store.consumableStockLogs = recalculateConsumableBalances(store.consumableStockLogs);
      changed = true;
    }
  }

  if (Array.isArray(store.outboundLogs) && store.outboundLogs.length > 0) {
    const loadById = new Map((store.loadSchedules || []).map((l) => [l.id, l]));
    const queueByRef = new Map((store.dockQueues || []).filter((q) => q.referensiId).map((q) => [q.referensiId, q]));
    const trxByRef = new Map(
      (store.transactionDetails || [])
        .filter((t) => (t.sumber === 'Barang Keluar' || t.sumber === 'Muat') && t.referensiId)
        .map((t) => [t.referensiId!, t]),
    );
    let outBackfilled = false;
    store.outboundLogs = store.outboundLogs.map((o) => {
      const gKey = o.loadScheduleId || `${o.noDo}::${o.tanggalKeluar}`;
      const sch = o.loadScheduleId ? loadById.get(o.loadScheduleId) : undefined;
      const q = o.loadScheduleId ? queueByRef.get(o.loadScheduleId) : undefined;
      const trx = trxByRef.get(gKey);
      const nextJamMulai = o.jamMulai !== undefined ? o.jamMulai : (trx?.jamMulai || '');
      const nextJamSelesai = o.jamSelesai !== undefined ? o.jamSelesai : (trx?.jamSelesai || '');
      const nextTransporter = o.transporter !== undefined ? o.transporter : (sch?.transporter || q?.transporter || '');
      const nextNoMobil = o.noMobil !== undefined ? o.noMobil : (sch?.noMobil || q?.noMobil || '');
      const nextNamaSopir = o.namaSopir !== undefined ? o.namaSopir : (sch?.namaSopir || q?.namaSopir || '');
      if (
        o.jamMulai !== nextJamMulai ||
        o.jamSelesai !== nextJamSelesai ||
        o.transporter !== nextTransporter ||
        o.noMobil !== nextNoMobil ||
        o.namaSopir !== nextNamaSopir
      ) {
        outBackfilled = true;
        return {
          ...o,
          jamMulai: nextJamMulai,
          jamSelesai: nextJamSelesai,
          transporter: nextTransporter,
          noMobil: nextNoMobil,
          namaSopir: nextNamaSopir,
        };
      }
      return o;
    });
    if (outBackfilled) changed = true;
  }

  if (!Array.isArray(store.deletedTransactionRefs)) {
    store.deletedTransactionRefs = [];
    changed = true;
  }

  if (!Array.isArray(store.auditLogs)) {
    store.auditLogs = [];
    changed = true;
  }

  if (!Array.isArray(store.maintenanceLogs)) {
    store.maintenanceLogs = [];
    changed = true;
  }

  if (!Array.isArray(store.maintenanceSchedules)) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const eligibles = (store.inspectionAssets || []).filter(
      (a) => a.kategori === 'FORKLIFT' || a.kategori === 'GENSET' || a.kategori === 'MESIN_WRAPP',
    );
    store.maintenanceSchedules = eligibles.map((a) => {
      const unitType = a.kategori as MaintenanceUnitType;
      const latestFuel = (store.fuelUsageLogs || [])
        .filter((f) => f.assetId === a.id || f.kodeUnit === a.kodeUnit)
        .sort((x, y) => y.tanggal.localeCompare(x.tanggal))[0];
      return {
        id: `mnt_sch_${a.id}`,
        ownerId: 'default',
        assetId: a.id,
        unitType,
        kodeUnit: a.kodeUnit,
        namaUnit: a.namaUnit,
        intervalHm: unitType === 'FORKLIFT' ? 250 : unitType === 'GENSET' ? 200 : 0,
        intervalHari: unitType === 'MESIN_WRAPP' ? 30 : 90,
        hmServisTerakhir: latestFuel ? Math.max(0, Math.round(latestFuel.hmAkhir)) : 0,
        tanggalServisTerakhir: a.tanggalCekTerakhir || todayStr,
        catatan:
          unitType === 'FORKLIFT'
            ? 'Ganti oli mesin, cek hidrolik & rem berkala'
            : unitType === 'GENSET'
              ? 'Ganti oli, filter solar & uji beban rutin'
              : 'Pelumasan rantai, cek motor turntable & sensor',
        updatedAt: nowIso,
      };
    });
    changed = true;
  }

  if (!store.authCredentials) {
    store.authCredentials = {};
    changed = true;
  }

  if (changed) {
    writeStore(store);
  }
  return store;
}

let memoryStore: WmsStore | null = null;
let memoryStoreMtimeMs = 0;

function readStore(): WmsStore {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialStore();
    fs.writeFileSync(DB_FILE, JSON.stringify(initial), 'utf-8');
    memoryStore = initial;
    memoryStoreMtimeMs = fs.statSync(DB_FILE).mtimeMs;
    return structuredClone(initial);
  }
  try {
    const stat = fs.statSync(DB_FILE);
    if (memoryStore && stat.mtimeMs === memoryStoreMtimeMs) {
      return structuredClone(memoryStore);
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const migrated = migrateStore(JSON.parse(raw) as WmsStore);
    memoryStore = migrated;
    memoryStoreMtimeMs = fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).mtimeMs : stat.mtimeMs;
    return structuredClone(migrated);
  } catch {
    const initial = createInitialStore();
    fs.writeFileSync(DB_FILE, JSON.stringify(initial), 'utf-8');
    memoryStore = initial;
    memoryStoreMtimeMs = fs.statSync(DB_FILE).mtimeMs;
    return structuredClone(initial);
  }
}

function writeStore(store: WmsStore): void {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
  memoryStore = structuredClone(store);
  memoryStoreMtimeMs = fs.statSync(DB_FILE).mtimeMs;
}

function sortStore(store: WmsStore): WmsStore {
  return {
    ...store,
    skus: [...store.skus].sort((a, b) => a.kodeSku.localeCompare(b.kodeSku)),
    locations: [...store.locations].sort((a, b) =>
      a.kodeArea.localeCompare(b.kodeArea, undefined, { numeric: true }),
    ),
    customers: [...(store.customers || [])].sort((a, b) =>
      a.namaCustomer.localeCompare(b.namaCustomer),
    ),
    unloadSchedules: [...store.unloadSchedules].sort((a, b) => b.tanggal.localeCompare(a.tanggal)),
    loadSchedules: [...store.loadSchedules].sort((a, b) => b.tanggal.localeCompare(a.tanggal)),
    dockQueues: [...store.dockQueues].sort((a, b) => b.tanggal.localeCompare(a.tanggal)),
    inboundLogs: [...store.inboundLogs].sort((a, b) => b.tanggalMasuk.localeCompare(a.tanggalMasuk)),
    outboundLogs: [...store.outboundLogs].sort((a, b) => b.tanggalKeluar.localeCompare(a.tanggalKeluar)),
    transactionDetails: [...(store.transactionDetails || [])].sort((a, b) => {
      const d = b.tanggal.localeCompare(a.tanggal);
      return d !== 0 ? d : a.jamMulai.localeCompare(b.jamMulai);
    }),
    inspectionAssets: [...store.inspectionAssets].sort((a, b) =>
      a.kodeUnit.localeCompare(b.kodeUnit, undefined, { numeric: true }),
    ),
    inspectionLogs: [...store.inspectionLogs].sort((a, b) => b.tanggalCek.localeCompare(a.tanggalCek)),
    fuelUsageLogs: [...(store.fuelUsageLogs || [])].sort((a, b) =>
      b.tanggal.localeCompare(a.tanggal),
    ),
    consumableStockLogs: [...recalculateConsumableBalances(store.consumableStockLogs || [])].reverse(),
    stockOpnameLogs: [...(store.stockOpnameLogs || [])].sort((a, b) =>
      b.tanggalOpname.localeCompare(a.tanggalOpname),
    ),
    overStapelLogs: [...(store.overStapelLogs || [])].sort((a, b) =>
      b.tanggal.localeCompare(a.tanggal),
    ),
    customerReturns: [...(store.customerReturns || [])].sort((a, b) =>
      b.tanggalRetur.localeCompare(a.tanggalRetur),
    ),
    kpiEmployees: [...(store.kpiEmployees || [])].sort((a, b) => {
      const posDiff =
        (KPI_POSITION_META[a.posisi]?.order ?? 99) - (KPI_POSITION_META[b.posisi]?.order ?? 99);
      if (posDiff !== 0) return posDiff;
      const ordDiff = (a.urutan ?? 0) - (b.urutan ?? 0);
      if (ordDiff !== 0) return ordDiff;
      return a.nama.localeCompare(b.nama);
    }),
    kpiEvaluations: [...(store.kpiEvaluations || [])].sort((a, b) => {
      const p = b.periode.localeCompare(a.periode);
      if (p !== 0) return p;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }),
    leaveRecords: [...(store.leaveRecords || [])].sort((a, b) => {
      const d = b.tanggalMulai.localeCompare(a.tanggalMulai);
      if (d !== 0) return d;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }),
    auditLogs: [...(store.auditLogs || [])].sort((a, b) =>
      (b.timestamp || '').localeCompare(a.timestamp || ''),
    ),
    maintenanceSchedules: [...(store.maintenanceSchedules || [])].sort((a, b) =>
      a.kodeUnit.localeCompare(b.kodeUnit, undefined, { numeric: true }),
    ),
    maintenanceLogs: [...(store.maintenanceLogs || [])].sort((a, b) => {
      const d = b.tanggal.localeCompare(a.tanggal);
      if (d !== 0) return d;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }),
  };
}

const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const revokedTokenIds = new Set<string>();
const roleTokenNotBefore = new Map<UserRole, number>();

interface SessionPayload {
  jti: string;
  role: UserRole;
  iat: number;
  exp: number;
}

type AuthedRequest = Request & { auth?: SessionPayload };

function hashPasswordScrypt(password: string, existingSalt?: string): PasswordRecord {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasswordScrypt(password: string, record: PasswordRecord): boolean {
  const derived = crypto.scryptSync(password, record.salt, 64);
  const stored = Buffer.from(record.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function getEnvPassword(role: PasswordProtectedRole): string {
  const val =
    role === 'KEPALA_GUDANG'
      ? process.env.KEPALA_GUDANG_PASSWORD
      : role === 'WAKIL_KEPALA'
        ? process.env.WAKIL_KEPALA_PASSWORD
        : process.env.ADMIN_PASSWORD;
  return typeof val === 'string' ? val.trim() : '';
}

function getEnvRecoveryCode(): string {
  const val = process.env.WMS_RECOVERY_CODE;
  return typeof val === 'string' ? val.trim() : '';
}

function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]+/g, '').toUpperCase();
}

function generateFormattedRecoveryCode(): string {
  const hex = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `WMS-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

function verifyRolePassword(
  store: WmsStore,
  role: PasswordProtectedRole,
  inputPassword: string,
): { ok: boolean; reason?: 'not_configured' | 'invalid' } {
  const envPass = getEnvPassword(role);
  if (envPass) {
    const a = crypto.createHash('sha256').update(inputPassword).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'invalid' };
  }
  const stored = store.authCredentials?.[role];
  if (!stored) {
    return { ok: false, reason: 'not_configured' };
  }
  return verifyPasswordScrypt(inputPassword, stored) ? { ok: true } : { ok: false, reason: 'invalid' };
}

function verifyRoleRecoveryCode(
  store: WmsStore,
  role: PasswordProtectedRole,
  inputCode: string,
): { ok: boolean; usedEnvMaster?: boolean; reason?: 'not_configured' | 'invalid' } {
  const normalized = normalizeRecoveryCode(inputCode);
  if (!normalized) return { ok: false, reason: 'invalid' };

  const envCode = getEnvRecoveryCode();
  if (envCode) {
    const a = crypto.createHash('sha256').update(normalized).digest();
    const b = crypto.createHash('sha256').update(normalizeRecoveryCode(envCode)).digest();
    if (crypto.timingSafeEqual(a, b)) {
      return { ok: true, usedEnvMaster: true };
    }
  }

  const stored = store.recoveryCodes?.[role];
  if (!stored) {
    return { ok: false, reason: envCode ? 'invalid' : 'not_configured' };
  }
  return verifyPasswordScrypt(normalized, stored)
    ? { ok: true, usedEnvMaster: false }
    : { ok: false, reason: 'invalid' };
}

const AUTH_RATE_WINDOW_MS = 10 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const authFailureBuckets = new Map<string, { count: number; resetAt: number }>();

function getAuthRateKey(req: Request, scope: string): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `${ip}:${scope}`;
}

function isAuthRateLimited(req: Request, scope: string): boolean {
  const key = getAuthRateKey(req, scope);
  const bucket = authFailureBuckets.get(key);
  if (!bucket) return false;
  if (Date.now() > bucket.resetAt) {
    authFailureBuckets.delete(key);
    return false;
  }
  return bucket.count >= AUTH_MAX_FAILURES;
}

function recordAuthFailure(req: Request, scope: string): void {
  const key = getAuthRateKey(req, scope);
  const now = Date.now();
  const bucket = authFailureBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    authFailureBuckets.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
  } else {
    bucket.count += 1;
  }
}

function clearAuthFailures(req: Request, scope: string): void {
  authFailureBuckets.delete(getAuthRateKey(req, scope));
}

function signSessionToken(role: UserRole): string {
  const now = Date.now();
  const payload: SessionPayload = {
    jti: crypto.randomBytes(12).toString('hex'),
    role,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed || typeof parsed.role !== 'string' || typeof parsed.exp !== 'number') return null;
    if (!(parsed.role in ROLE_DEFINITIONS)) return null;
    if (Date.now() > parsed.exp) return null;
    if (revokedTokenIds.has(parsed.jti)) return null;
    const minIat = roleTokenNotBefore.get(parsed.role);
    if (minIat && (typeof parsed.iat !== 'number' || parsed.iat < minIat)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Silakan pilih akun jabatan terlebih dahulu.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sesi login telah berakhir atau tidak valid. Silakan login kembali.' });
    return;
  }
  req.auth = session;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const role = req.auth?.role;
    if (!role || !roles.includes(role)) {
      res.status(403).json({ error: 'Jabatan Anda tidak memiliki izin untuk aksi ini.' });
      return;
    }
    next();
  };
}

function filterStoreForRole(store: WmsStore, role: UserRole) {
  const sorted = sortStore(store);
  const base = {
    workspace: sorted.workspace,
    skus: [] as MasterSku[],
    locations: [] as MasterLocation[],
    customers: [] as MasterCustomer[],
    stockBatches: [] as StockBatch[],
    unloadSchedules: [] as UnloadSchedule[],
    loadSchedules: [] as LoadSchedule[],
    dockQueues: [] as DockQueue[],
    inboundLogs: [] as InboundLog[],
    outboundLogs: [] as OutboundLog[],
    transactionDetails: [] as TransactionDetail[],
    inspectionAssets: [] as InspectionAsset[],
    inspectionLogs: [] as InspectionLog[],
    fuelUsageLogs: [] as FuelUsageLog[],
    consumableStockLogs: [] as ConsumableStockLog[],
    stockOpnameLogs: [] as StockOpnameLog[],
    overStapelLogs: [] as OverStapelLog[],
    customerReturns: [] as CustomerReturnLog[],
    kpiEmployees: [] as KpiEmployee[],
    kpiEvaluations: [] as KpiEvaluation[],
    leaveRecords: [] as LeaveRecord[],
    auditLogs: [] as AuditLogEntry[],
    maintenanceSchedules: [] as MaintenanceSchedule[],
    maintenanceLogs: [] as MaintenanceLog[],
  };

  if (role === 'KEPALA_GUDANG' || role === 'WAKIL_KEPALA' || role === 'ADMIN') {
    const canSeeAudit = role === 'KEPALA_GUDANG' || role === 'WAKIL_KEPALA';
    return {
      ...base,
      skus: sorted.skus,
      locations: sorted.locations,
      customers: sorted.customers,
      stockBatches: sorted.stockBatches,
      unloadSchedules: sorted.unloadSchedules,
      loadSchedules: sorted.loadSchedules,
      dockQueues: sorted.dockQueues,
      inboundLogs: sorted.inboundLogs,
      outboundLogs: sorted.outboundLogs,
      transactionDetails: sorted.transactionDetails,
      inspectionAssets: sorted.inspectionAssets,
      inspectionLogs: sorted.inspectionLogs,
      fuelUsageLogs: sorted.fuelUsageLogs,
      consumableStockLogs: sorted.consumableStockLogs,
      stockOpnameLogs: sorted.stockOpnameLogs,
      overStapelLogs: sorted.overStapelLogs,
      customerReturns: sorted.customerReturns,
      kpiEmployees: sorted.kpiEmployees,
      kpiEvaluations: sorted.kpiEvaluations,
      leaveRecords: sorted.leaveRecords,
      auditLogs: canSeeAudit ? sorted.auditLogs : [],
      maintenanceSchedules: sorted.maintenanceSchedules,
      maintenanceLogs: sorted.maintenanceLogs,
    };
  }

  const allowedCats = ROLE_DEFINITIONS[role].allowedInspectionCategories;
  const includeQueues = ROLE_DEFINITIONS[role].allowedMenus.includes('antrian-bongkar-muat');
  const includeStockViews =
    ROLE_DEFINITIONS[role].allowedMenus.includes('kartu-stok-barang') ||
    ROLE_DEFINITIONS[role].allowedMenus.includes('stok-opname');
  const allowedMaintTypes: MaintenanceUnitType[] =
    role === 'FORKLIFT' ? ['FORKLIFT', 'GENSET'] : role === 'KERANI' ? ['MESIN_WRAPP'] : [];

  return {
    ...base,
    skus: includeStockViews ? sorted.skus : [],
    locations: includeStockViews ? sorted.locations : [],
    stockBatches: includeStockViews ? sorted.stockBatches : [],
    inboundLogs: includeStockViews ? sorted.inboundLogs : [],
    outboundLogs: includeStockViews ? sorted.outboundLogs : [],
    stockOpnameLogs: includeStockViews ? sorted.stockOpnameLogs : [],
    dockQueues: includeQueues ? sorted.dockQueues : [],
    inspectionAssets: sorted.inspectionAssets.filter((a) => allowedCats.includes(a.kategori)),
    inspectionLogs: sorted.inspectionLogs.filter((l) => allowedCats.includes(l.kategori)),
    // Operator Forklift dapat melihat & mencatat pemakaian solar/HM unit Forklift & Genset
    fuelUsageLogs: role === 'FORKLIFT' ? sorted.fuelUsageLogs : [],
    maintenanceSchedules: (sorted.maintenanceSchedules || []).filter((s) =>
      allowedMaintTypes.includes(s.unitType),
    ),
    maintenanceLogs: (sorted.maintenanceLogs || []).filter((l) =>
      allowedMaintTypes.includes(l.unitType),
    ),
  };
}

interface AuditRequestContext {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

const auditAls = new AsyncLocalStorage<AuditRequestContext>();

function resolveAuditMeta(ctx: AuditRequestContext): {
  modul: string;
  aksi: AuditAction;
  ringkasan: string;
  detail?: string;
} | null {
  const m = ctx.method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  const p = ctx.path.split('?')[0];
  if (!p.startsWith('/api/wms/')) return null;
  if (p.startsWith('/api/fifo/recommend')) return null;

  const segments = p.replace('/api/wms/', '').split('/').filter(Boolean);
  const resource = segments[0] || '';
  const body = ctx.body || {};

  const moduleMap: Record<string, string> = {
    skus: 'Master SKU',
    locations: 'Master Lokasi',
    customers: 'Master Customer',
    'unload-schedules': 'Jadwal Bongkar',
    'load-schedules': 'Jadwal Muat',
    'dock-queues': 'Antrian Bongkar Muat',
    'inbound-logs': 'Barang Masuk',
    'outbound-logs': 'Barang Keluar',
    'stock-batches': 'Stok FIFO',
    'stock-opname': 'Stok Opname',
    'transaction-details': 'Rincian Transaksi',
    'over-stapel': 'Over Stapel',
    'customer-returns': 'Retur Customer',
    'inspection-assets': 'Unit Inspeksi',
    'inspection-logs': 'Log Inspeksi',
    'fuel-usage': 'Solar & HM',
    'consumable-stock': 'Kartu Stok Operasional',
    'kpi-employees': 'Personel KPI',
    'kpi-evaluations': 'Penilaian KPI',
    'leave-records': 'Cuti & Ijin',
    'leave-quota': 'Kuota Cuti',
    'maintenance-schedules': 'Jadwal Servis Unit',
    'maintenance-logs': 'Riwayat Perawatan Unit',
  };

  const modul = moduleMap[resource] || resource.replace(/-/g, ' ');
  let aksi: AuditAction = 'UBAH';
  if (m === 'DELETE') aksi = 'HAPUS';
  else if (p.includes('/process')) aksi = 'PROSES';
  else if (resource === 'stock-opname') aksi = 'PENYESUAIAN';
  else if (m === 'POST') aksi = body.id ? 'UBAH' : 'TAMBAH';
  else if (m === 'PUT' || m === 'PATCH') aksi = 'UBAH';

  // Pick only safe non-secret operational fields for summary
  const safeStr = (v: unknown): string =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : '';
  const safeNum = (v: unknown): string =>
    typeof v === 'number' && Number.isFinite(v) ? String(v) : '';

  const hints: string[] = [];
  const labelCandidates = [
    safeStr(body.kodeSku),
    safeStr(body.namaBarang),
    safeStr(body.kodeArea),
    safeStr(body.namaCustomer),
    safeStr(body.noDo),
    safeStr(body.noTransaksiSage),
    safeStr(body.kodeUnit),
    safeStr(body.nama),
    safeStr(body.employeeName),
    safeStr(body.jenis),
    safeStr(body.tipe),
  ].filter(Boolean);

  if (labelCandidates.length > 0) {
    hints.push(labelCandidates.slice(0, 2).join(' · '));
  }
  const qtyZak = safeNum(body.jumlahZak);
  if (qtyZak) hints.push(`${qtyZak} zak`);
  const biaya = safeNum(body.biaya);
  if (biaya && Number(biaya) > 0) hints.push(`Rp ${Number(biaya).toLocaleString('id-ID')}`);
  const tgl =
    safeStr(body.tanggal) ||
    safeStr(body.tanggalMasuk) ||
    safeStr(body.tanggalKeluar) ||
    safeStr(body.tanggalOpname) ||
    safeStr(body.tanggalMulai) ||
    safeStr(body.periode);
  if (tgl) hints.push(`Tgl/Periode: ${tgl}`);
  if (body.status && typeof body.status === 'string') hints.push(`Status: ${body.status}`);
  if (resource === 'kpi-evaluations' && Array.isArray(body.items)) {
    hints.push(`${body.items.length} karyawan`);
  }

  const targetId = segments[1] && segments[1] !== 'sync' && segments[1] !== 'process' ? segments[1] : '';
  const verb =
    aksi === 'HAPUS'
      ? 'Menghapus data'
      : aksi === 'PROSES'
        ? 'Memproses jadwal'
        : aksi === 'PENYESUAIAN'
          ? 'Mencatat stok opname'
          : aksi === 'TAMBAH'
            ? 'Menambah data'
            : 'Memperbarui data';

  const ringkasan = `${verb} ${modul}${hints.length > 0 ? ` — ${hints.join(', ')}` : targetId ? ` (ID: ${targetId})` : ''}`;

  const detailPairs: string[] = [`${m} ${p}`];
  if (targetId) detailPairs.push(`ID: ${targetId}`);
  const note = safeStr(body.catatan) || safeStr(body.alasan) || safeStr(body.deskripsi);
  if (note) detailPairs.push(`Catatan: ${note}`);

  return { modul, aksi, ringkasan, detail: detailPairs.join(' | ') };
}

function sendWriteOk(res: Response, store: WmsStore, role: UserRole): void {
  const ctx = auditAls.getStore();
  if (ctx) {
    const meta = resolveAuditMeta(ctx);
    if (meta) {
      if (!Array.isArray(store.auditLogs)) store.auditLogs = [];
      const entry: AuditLogEntry = {
        id: makeId('aud'),
        ownerId: 'default',
        timestamp: new Date().toISOString(),
        role,
        roleLabel: ROLE_DEFINITIONS[role]?.label || role,
        modul: meta.modul,
        aksi: meta.aksi,
        ringkasan: meta.ringkasan,
        detail: meta.detail,
      };
      store.auditLogs.unshift(entry);
      if (store.auditLogs.length > 1000) {
        store.auditLogs = store.auditLogs.slice(0, 1000);
      }
    }
  }
  writeStore(store);
  res.json({ ok: true, dataset: filterStoreForRole(store, role) });
}

async function createServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => {
    const safeBody =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;
    auditAls.run({ method: req.method, path: req.originalUrl || req.url, body: safeBody }, () => {
      next();
    });
  });

  // Status konfigurasi password jabatan (tanpa membocorkan secret)
  app.get('/api/auth/status', (_req, res) => {
    const store = readStore();
    const buildStatus = (role: PasswordProtectedRole) => {
      const envSet = Boolean(getEnvPassword(role));
      const claimed = Boolean(store.authCredentials?.[role]);
      const hasRecoveryCode = Boolean(getEnvRecoveryCode() || store.recoveryCodes?.[role]);
      return {
        configured: envSet || claimed,
        viaEnv: envSet,
        needsSetup: !envSet && !claimed,
        hasRecoveryCode,
      };
    };

    res.json({
      protectedRoles: {
        KEPALA_GUDANG: buildStatus('KEPALA_GUDANG'),
        WAKIL_KEPALA: buildStatus('WAKIL_KEPALA'),
        ADMIN: buildStatus('ADMIN'),
      },
    });
  });

  // Setup awal password pertama kali (hanya aktif bila env kosong & belum pernah di-claim)
  app.post('/api/auth/setup', (req, res) => {
    const { role, password } = req.body as { role?: string; password?: string };
    if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') {
      res.status(400).json({ error: 'Setup password hanya untuk Kepala Gudang, Wakil Kepala, atau Admin.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password minimal harus 6 karakter.' });
      return;
    }
    const store = readStore();
    if (getEnvPassword(role) || store.authCredentials?.[role]) {
      res.status(409).json({ error: 'Password jabatan ini sudah dikonfigurasi. Silakan login.' });
      return;
    }
    const recoveryCode = generateFormattedRecoveryCode();
    store.authCredentials = {
      ...(store.authCredentials || {}),
      [role]: hashPasswordScrypt(password),
    };
    store.recoveryCodes = {
      ...(store.recoveryCodes || {}),
      [role]: hashPasswordScrypt(normalizeRecoveryCode(recoveryCode)),
    };
    writeStore(store);

    const token = signSessionToken(role);
    const def = ROLE_DEFINITIONS[role];
    res.json({
      token,
      role: def.role,
      label: def.label,
      allowedMenus: def.allowedMenus,
      canChangePassword: true,
      recoveryCode,
    });
  });

  // Login berdasarkan jabatan
  app.post('/api/auth/login', (req, res) => {
    const { role, password } = req.body as { role?: string; password?: string };
    if (!role || !(role in ROLE_DEFINITIONS)) {
      res.status(400).json({ error: 'Jabatan tidak dikenali.' });
      return;
    }
    const typedRole = role as UserRole;
    const def = ROLE_DEFINITIONS[typedRole];
    const store = readStore();

    if (def.requiresPassword) {
      const rateScope = `login:${typedRole}`;
      if (isAuthRateLimited(req, rateScope)) {
        res.status(429).json({ error: 'Terlalu banyak percobaan login gagal. Coba lagi beberapa menit lagi atau gunakan menu Lupa Password.' });
        return;
      }
      const protectedRole = typedRole as PasswordProtectedRole;
      if (typeof password !== 'string' || !password) {
        res.status(400).json({ error: `Password wajib diisi untuk jabatan ${def.label}.` });
        return;
      }
      const check = verifyRolePassword(store, protectedRole, password);
      if (!check.ok) {
        if (check.reason === 'not_configured') {
          res.status(403).json({ error: `Password ${def.label} belum diatur. Silakan buat password awal terlebih dahulu.` });
          return;
        }
        recordAuthFailure(req, rateScope);
        res.status(401).json({ error: `Password ${def.label} salah.` });
        return;
      }
      clearAuthFailures(req, rateScope);
    }

    const token = signSessionToken(typedRole);
    const canChangePassword =
      def.requiresPassword && !getEnvPassword(typedRole as PasswordProtectedRole);

    res.json({
      token,
      role: def.role,
      label: def.label,
      allowedMenus: def.allowedMenus,
      canChangePassword,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const role = req.auth!.role;
    const def = ROLE_DEFINITIONS[role];
    const canChangePassword =
      def.requiresPassword && !getEnvPassword(role as PasswordProtectedRole);
    res.json({
      role: def.role,
      label: def.label,
      allowedMenus: def.allowedMenus,
      canChangePassword,
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.auth?.jti) {
      revokedTokenIds.add(req.auth.jti);
    }
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/change-password',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const actorRole = req.auth!.role as PasswordProtectedRole;
      const { currentPassword, newPassword, targetRole } = req.body as {
        currentPassword?: string;
        newPassword?: string;
        targetRole?: PasswordProtectedRole;
      };
      const isLeader = actorRole === 'KEPALA_GUDANG' || actorRole === 'WAKIL_KEPALA';
      const target: PasswordProtectedRole =
        isLeader && (targetRole === 'ADMIN' || targetRole === 'WAKIL_KEPALA' || targetRole === 'KEPALA_GUDANG')
          ? targetRole
          : actorRole;

      if (getEnvPassword(target)) {
        res.status(400).json({ error: `Password ${ROLE_DEFINITIONS[target].label} dikelola lewat Secrets lingkungan.` });
        return;
      }
      if (typeof newPassword !== 'string' || newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }

      const store = readStore();
      if (target === actorRole) {
        if (typeof currentPassword !== 'string' || !verifyRolePassword(store, actorRole, currentPassword).ok) {
          res.status(401).json({ error: 'Password lama tidak sesuai.' });
          return;
        }
      }

      store.authCredentials = {
        ...(store.authCredentials || {}),
        [target]: hashPasswordScrypt(newPassword),
      };
      writeStore(store);
      res.json({ ok: true });
    },
  );

  // Buat atau perbarui Kode Pemulihan (khusus Kepala Gudang, Wakil Kepala & Admin yang sudah login)
  app.post(
    '/api/auth/recovery-code',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const actorRole = req.auth!.role as PasswordProtectedRole;
      const { currentPassword, targetRole } = req.body as {
        currentPassword?: string;
        targetRole?: PasswordProtectedRole;
      };
      const isLeader = actorRole === 'KEPALA_GUDANG' || actorRole === 'WAKIL_KEPALA';
      const target: PasswordProtectedRole =
        isLeader && (targetRole === 'ADMIN' || targetRole === 'WAKIL_KEPALA' || targetRole === 'KEPALA_GUDANG')
          ? targetRole
          : actorRole;

      const store = readStore();
      if (target === actorRole) {
        if (typeof currentPassword !== 'string' || !verifyRolePassword(store, actorRole, currentPassword).ok) {
          res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
          return;
        }
      }

      const recoveryCode = generateFormattedRecoveryCode();
      store.recoveryCodes = {
        ...(store.recoveryCodes || {}),
        [target]: hashPasswordScrypt(normalizeRecoveryCode(recoveryCode)),
      };
      writeStore(store);
      res.json({ recoveryCode });
    },
  );

  // Lupa Password: reset password Admin, Wakil Kepala, atau Kepala Gudang dengan Kode Pemulihan atau Otorisasi Kepala Gudang
  app.post('/api/auth/forgot-password', (req, res) => {
    const { role, method, verificationCode, newPassword } = req.body as {
      role?: string;
      method?: string;
      verificationCode?: string;
      newPassword?: string;
    };

    if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') {
      res.status(400).json({ error: 'Reset password hanya berlaku untuk akun Kepala Gudang, Wakil Kepala, atau Admin Gudang.' });
      return;
    }

    const rateScope = `forgot:${role}`;
    if (isAuthRateLimited(req, rateScope)) {
      res.status(429).json({ error: 'Terlalu banyak percobaan reset password gagal. Silakan tunggu beberapa menit.' });
      return;
    }

    if (getEnvPassword(role)) {
      res.status(400).json({
        error: `Password ${ROLE_DEFINITIONS[role].label} dikelola melalui Secrets lingkungan server. Ubah langsung di pengaturan Secrets.`,
      });
      return;
    }

    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      return;
    }

    if (typeof verificationCode !== 'string' || !verificationCode.trim()) {
      res.status(400).json({ error: 'Kode verifikasi wajib diisi.' });
      return;
    }

    const store = readStore();
    if (!store.authCredentials?.[role]) {
      res.status(400).json({
        error: `Password ${ROLE_DEFINITIONS[role].label} belum diatur. Klik kartu ${ROLE_DEFINITIONS[role].label} untuk membuat password awal.`,
      });
      return;
    }

    if (method === 'kepala_gudang_auth') {
      if (role !== 'ADMIN' && role !== 'WAKIL_KEPALA') {
        res.status(400).json({ error: 'Otorisasi Kepala Gudang hanya dapat digunakan untuk mereset akun Admin Gudang atau Wakil Kepala.' });
        return;
      }
      const kgCheck = verifyRolePassword(store, 'KEPALA_GUDANG', verificationCode);
      if (!kgCheck.ok) {
        recordAuthFailure(req, rateScope);
        res.status(401).json({
          error:
            kgCheck.reason === 'not_configured'
              ? 'Password Kepala Gudang belum diatur.'
              : 'Password Kepala Gudang tidak sesuai.',
        });
        return;
      }
      clearAuthFailures(req, rateScope);
      store.authCredentials = {
        ...(store.authCredentials || {}),
        [role]: hashPasswordScrypt(newPassword),
      };
      roleTokenNotBefore.set(role, Date.now());
      writeStore(store);
      res.json({ ok: true });
      return;
    }

    // Default: method === 'recovery_code'
    const recCheck = verifyRoleRecoveryCode(store, role, verificationCode);
    if (!recCheck.ok) {
      if (recCheck.reason === 'not_configured') {
        res.status(400).json({
          error:
            role !== 'KEPALA_GUDANG'
              ? 'Kode pemulihan belum dibuat. Gunakan opsi Otorisasi Kepala Gudang untuk mereset password.'
              : 'Kode pemulihan Kepala Gudang belum dibuat. Atur WMS_RECOVERY_CODE atau KEPALA_GUDANG_PASSWORD pada Secrets server.',
        });
        return;
      }
      recordAuthFailure(req, rateScope);
      res.status(401).json({ error: 'Kode pemulihan tidak sesuai.' });
      return;
    }

    clearAuthFailures(req, rateScope);
    store.authCredentials = {
      ...(store.authCredentials || {}),
      [role]: hashPasswordScrypt(newPassword),
    };

    let nextRecoveryCode: string | undefined;
    if (!recCheck.usedEnvMaster) {
      nextRecoveryCode = generateFormattedRecoveryCode();
      store.recoveryCodes = {
        ...(store.recoveryCodes || {}),
        [role]: hashPasswordScrypt(normalizeRecoveryCode(nextRecoveryCode)),
      };
    }

    roleTokenNotBefore.set(role, Date.now());
    writeStore(store);
    res.json({ ok: true, newRecoveryCode: nextRecoveryCode });
  });

  // Endpoint mengambil data WMS sesuai hak akses jabatan
  app.get('/api/wms/state', requireAuth, (req: AuthedRequest, res) => {
    const store = readStore();
    res.json(filterStoreForRole(store, req.auth!.role));
  });

  // Endpoint backend kalkulasi rekomendasi pengambilan barang otomatis metode FIFO
  app.post('/api/fifo/recommend', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req, res) => {
    try {
      const body = req.body as {
        batches?: StockBatch[];
        kodeSku?: string;
        requestedZak?: number;
        mode?: 'fifo' | 'manual';
        preferJenis?: StockJenis | 'Semua';
        includeRestrictedAreas?: boolean;
        manualOverrides?: Record<string, number>;
      };

      const store = readStore();
      const sourceBatches = Array.isArray(body.batches) && body.batches.length > 0 ? body.batches : store.stockBatches;

      if (typeof body.kodeSku !== 'string' || !body.kodeSku.trim()) {
        res.status(400).json({ error: 'Parameter kodeSku wajib diisi.' });
        return;
      }

      const requestedZak = Number(body.requestedZak);
      if (!Number.isFinite(requestedZak) || requestedZak <= 0) {
        res.status(400).json({ error: 'Jumlah zak yang diminta harus lebih besar dari 0.' });
        return;
      }

      const result = allocateFifoStock({
        batches: sourceBatches,
        kodeSku: body.kodeSku.trim(),
        requestedZak,
        mode: body.mode === 'manual' ? 'manual' : 'fifo',
        preferJenis: body.preferJenis ?? 'Semua',
        includeRestrictedAreas: Boolean(body.includeRestrictedAreas),
        manualOverrides: body.manualOverrides ?? {},
      });

      res.json(result);
    } catch (err) {
      console.error('FIFO recommendation error:', err);
      res.status(500).json({ error: 'Gagal menghitung rekomendasi FIFO.' });
    }
  });

  // Master SKU CRUD
  app.post('/api/wms/skus', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const { id, kodeSku, namaBarang, grade, asalPemasok } = req.body as Partial<MasterSku>;
    if (!kodeSku || !namaBarang || !grade || !asalPemasok) {
      res.status(400).json({ error: 'Data SKU tidak lengkap.' });
      return;
    }
    if (id) {
      store.skus = store.skus.map((s) =>
        s.id === id ? { ...s, kodeSku, namaBarang, grade, asalPemasok } : s,
      );
    } else {
      store.skus.push({
        id: makeId('sku'),
        ownerId: 'default',
        kodeSku,
        namaBarang,
        grade,
        asalPemasok,
      });
    }
    sendWriteOk(res, store, req.auth!.role);
  });

  app.delete('/api/wms/skus/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    store.skus = store.skus.filter((s) => s.id !== req.params.id);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Master Lokasi CRUD
  app.post('/api/wms/locations', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const { id, kodeArea, area, kapasitasMaksimalZak } = req.body as Partial<MasterLocation>;
    if (!kodeArea || !area || !kapasitasMaksimalZak || kapasitasMaksimalZak <= 0) {
      res.status(400).json({ error: 'Data Lokasi tidak valid.' });
      return;
    }
    if (id) {
      store.locations = store.locations.map((l) =>
        l.id === id ? { ...l, kodeArea, area, kapasitasMaksimalZak: Number(kapasitasMaksimalZak) } : l,
      );
    } else {
      store.locations.push({
        id: makeId('loc'),
        ownerId: 'default',
        kodeArea,
        area,
        kapasitasMaksimalZak: Number(kapasitasMaksimalZak),
      });
    }
    sendWriteOk(res, store, req.auth!.role);
  });

  app.delete('/api/wms/locations/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    store.locations = store.locations.filter((l) => l.id !== req.params.id);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Master Customer CRUD & Sinkron dari Barang Keluar
  app.post('/api/wms/customers', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const { id, namaCustomer, catatan } = req.body as { id?: string; namaCustomer?: string; catatan?: string };
    const cleanName = (namaCustomer || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Nama customer wajib diisi.' });
      return;
    }
    if (!Array.isArray(store.customers)) {
      store.customers = [];
    }
    const duplicate = store.customers.find(
      (c) => c.id !== id && c.namaCustomer.trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicate) {
      res.status(409).json({ error: `Customer "${duplicate.namaCustomer}" sudah ada di Master Customer.` });
      return;
    }
    if (id) {
      const exists = store.customers.some((c) => c.id === id);
      if (!exists) {
        res.status(404).json({ error: 'Data customer tidak ditemukan.' });
        return;
      }
      store.customers = store.customers.map((c) =>
        c.id === id ? { ...c, namaCustomer: cleanName, catatan: (catatan ?? c.catatan ?? '').trim() } : c,
      );
    } else {
      store.customers.push({
        id: makeId('cust'),
        ownerId: 'default',
        namaCustomer: cleanName,
        catatan: (catatan || '').trim(),
        sumber: 'Manual',
      });
    }
    sendWriteOk(res, store, req.auth!.role);
  });

  app.post('/api/wms/customers/sync', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    if (!Array.isArray(store.customers)) {
      store.customers = [];
    }
    for (const outLog of store.outboundLogs || []) {
      ensureCustomerRegistered(store, outLog.namaCustomer, 'Barang Keluar');
    }
    store.workspace = { ...store.workspace, customersSeeded: true };
    sendWriteOk(res, store, req.auth!.role);
  });

  app.delete('/api/wms/customers/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    store.customers = (store.customers || []).filter((c) => c.id !== req.params.id);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Jadwal Bongkar -> Otomatis Masuk Antrian Bongkar Muat
  app.post('/api/wms/unload-schedules', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const p = req.body as {
      tanggal: string;
      noTransaksiSage?: string;
      kodeSku: string;
      namaBarang: string;
      grade: string;
      asalPemasok: string;
      jumlahZak: number;
      jumlahKg?: number;
      noPoSuratJalan: string;
      jenis: StockJenis;
      transporter: string;
      noMobil: string;
      namaSopir: string;
      catatan: string;
    };

    const kodeSkuClean = (p.kodeSku || '').trim();
    const namaBarangClean = (p.namaBarang || '').trim();
    if (!kodeSkuClean || !namaBarangClean || !p.noPoSuratJalan?.trim()) {
      res.status(400).json({ error: 'Kode SKU, Nama Barang, dan No PO / Surat Jalan wajib diisi.' });
      return;
    }

    const rawKg = Number(p.jumlahKg);
    const hasKg = !Number.isNaN(rawKg) && rawKg > 0;
    const kg = hasKg
      ? roundQty(rawKg)
      : roundQty(Math.max(0.01, roundQty(Number(p.jumlahZak) || 0)) * KG_PER_ZAK);
    const zak = hasKg
      ? roundQty(kg / KG_PER_ZAK)
      : Math.max(0.01, roundQty(Number(p.jumlahZak) || 0));
    if (zak <= 0) {
      res.status(400).json({ error: 'Jumlah barang harus lebih dari 0.' });
      return;
    }
    const scheduleId = makeId('unload');
    const queueId = makeId('queue');

    store.dockQueues.push({
      id: queueId,
      ownerId: 'default',
      tipe: 'Bongkar',
      referensiId: scheduleId,
      noDokumen: p.noPoSuratJalan.trim(),
      tanggal: p.tanggal,
      kodeSku: kodeSkuClean,
      namaBarang: namaBarangClean,
      pihakTerkait: (p.asalPemasok || '-').trim(),
      jumlahZak: zak,
      jumlahKg: kg,
      jenis: p.jenis,
      transporter: p.transporter || '',
      noMobil: p.noMobil || '',
      namaSopir: p.namaSopir || '',
      jamMasuk: '',
      jamKeluar: '',
      petugasSatpam: '',
      status: 'Menunggu',
      diisiOlehJabatan: roleLabel,
    });

    store.unloadSchedules.push({
      id: scheduleId,
      ownerId: 'default',
      tanggal: p.tanggal,
      noTransaksiSage: p.noTransaksiSage?.trim() || '',
      kodeSku: kodeSkuClean,
      namaBarang: namaBarangClean,
      grade: (p.grade || 'Standard').trim(),
      asalPemasok: (p.asalPemasok || '-').trim(),
      jumlahZak: zak,
      jumlahKg: kg,
      noPoSuratJalan: p.noPoSuratJalan.trim(),
      jenis: p.jenis,
      transporter: p.transporter || '',
      noMobil: p.noMobil || '',
      namaSopir: p.namaSopir || '',
      catatan: p.catatan || '',
      status: 'Dalam Antrian',
      queueId,
      diisiOlehJabatan: roleLabel,
    });

    sendWriteOk(res, store, req.auth!.role);
  });

  app.delete('/api/wms/unload-schedules/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const target = store.unloadSchedules.find((u) => u.id === req.params.id);
    store.unloadSchedules = store.unloadSchedules.filter((u) => u.id !== req.params.id);
    if (target?.queueId) {
      store.dockQueues = store.dockQueues.filter((q) => q.id !== target.queueId);
    }
    sendWriteOk(res, store, req.auth!.role);
  });

  interface InboundEntryPayload {
    tanggalMasuk: string;
    noTransaksiSage?: string;
    kodeSku: string;
    namaBarang: string;
    grade: string;
    asalPemasok: string;
    noPoSuratJalan: string;
    unloadScheduleId?: string;
    jumlahZak?: number;
    lot?: string;
    lokasiKode?: string;
    lokasiArea?: string;
    lotItems?: Array<{
      lot: string;
      jumlahZak: number;
      lokasiKode: string;
      lokasiArea?: string;
      isMixedLot?: boolean;
      lotList?: string[];
    }>;
    checker: string;
    timbangan: number;
    jenis: StockJenis;
    catatan: string;
    jamMulai?: string;
    jamSelesai?: string;
    kerani?: string;
  }

  function executeInboundEntry(
    store: WmsStore,
    roleLabel: string,
    form: InboundEntryPayload,
  ): { error?: string } {
    const rawLotItems =
      Array.isArray(form.lotItems) && form.lotItems.length > 0
        ? form.lotItems
        : [
            {
              lot: form.lot || '',
              jumlahZak: Number(form.jumlahZak) || 0,
              lokasiKode: form.lokasiKode || '',
              lokasiArea: form.lokasiArea || '',
            },
          ];

    const normalizedItems = normalizeLotItems(rawLotItems);
    if (normalizedItems.length === 0) {
      return { error: 'Minimal 1 lot dengan jumlah zak (> 0) dan lokasi valid wajib diisi.' };
    }
    if (!form.checker?.trim()) {
      return { error: 'Nama Checker wajib diisi.' };
    }
    if (!form.noPoSuratJalan?.trim()) {
      return { error: 'No PO / Surat Jalan wajib diisi.' };
    }

    const usedByLocation = new Map<string, number>();
    for (const b of store.stockBatches) {
      if (b.sisaZak > 0 && b.status === 'Tersedia') {
        usedByLocation.set(b.lokasiKode, (usedByLocation.get(b.lokasiKode) ?? 0) + b.sisaZak);
      }
    }

    const incomingByLocation = new Map<string, LotBreakdownItem[]>();
    const resolvedLocationAreaMap = new Map<string, string>();
    for (const item of normalizedItems) {
      const targetLoc = store.locations.find(
        (l) => l.kodeArea.toUpperCase() === item.lokasiKode.toUpperCase(),
      );
      const finalKodeArea = targetLoc ? targetLoc.kodeArea : item.lokasiKode.trim().toUpperCase();
      const finalArea = targetLoc
        ? targetLoc.area
        : item.lokasiArea?.trim() || 'Lokasi Manual';
      resolvedLocationAreaMap.set(finalKodeArea, finalArea);

      const list = incomingByLocation.get(finalKodeArea) ?? [];
      list.push({
        lot: item.lot,
        jumlahZak: item.jumlahZak,
        lokasiKode: finalKodeArea,
        lokasiArea: finalArea,
        ...(item.isMixedLot ? { isMixedLot: true, lotList: item.lotList } : {}),
      });
      incomingByLocation.set(finalKodeArea, list);
    }

    for (const [kodeArea, locItems] of incomingByLocation.entries()) {
      const targetLoc = store.locations.find((l) => l.kodeArea === kodeArea);
      if (targetLoc) {
        const existingUsed = roundQty(usedByLocation.get(kodeArea) ?? 0);
        const incomingZak = roundQty(locItems.reduce((sum, i) => sum + i.jumlahZak, 0));
        if (roundQty(existingUsed + incomingZak) > targetLoc.kapasitasMaksimalZak) {
          const free = roundQty(Math.max(0, targetLoc.kapasitasMaksimalZak - existingUsed));
          return {
            error: `Kapasitas lokasi ${kodeArea} (${targetLoc.kapasitasMaksimalZak} zak) tidak mencukupi untuk ${incomingZak} zak. Sisa ruang: ${free} zak.`,
          };
        }
      }
    }

    const grandTotalZak = roundQty(normalizedItems.reduce((sum, i) => sum + i.jumlahZak, 0));
    const grandTotalKg = roundQty(grandTotalZak * KG_PER_ZAK);
    const actualTotalTimbangan = Number(form.timbangan) || grandTotalKg;
    const sageNo = (form.noTransaksiSage ?? '').trim();
    const baseTimestamp = Date.now();
    const createdBatchIds: string[] = [];

    let locIdx = 0;
    for (const [kodeArea, locItems] of incomingByLocation.entries()) {
      const finalArea = resolvedLocationAreaMap.get(kodeArea) || 'Lokasi Manual';
      const locTotalZak = roundQty(locItems.reduce((sum, i) => sum + i.jumlahZak, 0));
      const locKg = roundQty(locTotalZak * KG_PER_ZAK);
      const proportionalTimbangan =
        grandTotalZak > 0
          ? Math.round((locTotalZak / grandTotalZak) * actualTotalTimbangan * 10) / 10
          : locKg;
      const batchId = makeId('batch');
      createdBatchIds.push(batchId);

      store.stockBatches.push({
        id: batchId,
        ownerId: 'default',
        tanggalMasuk: form.tanggalMasuk,
        urutanMasuk: baseTimestamp + locIdx,
        kodeSku: form.kodeSku.trim(),
        namaBarang: form.namaBarang.trim(),
        grade: (form.grade || 'Standard').trim(),
        jumlahZakAwal: locTotalZak,
        sisaZak: locTotalZak,
        sisaKg: locKg,
        lot: formatLotGabunganSummary(locItems),
        lotDetails: locItems,
        asalPemasok: (form.asalPemasok || '-').trim(),
        noPoSuratJalan: form.noPoSuratJalan.trim(),
        lokasiKode: kodeArea,
        lokasiArea: finalArea,
        checker: form.checker.trim(),
        timbanganKg: proportionalTimbangan,
        jenis: form.jenis,
        catatan: form.catatan || '',
        noTransaksiSage: sageNo,
        status: 'Tersedia',
      });
      locIdx++;
    }

    const inboundLotSummary = formatLotGabunganSummary(normalizedItems);
    const inboundLocationsSummary = formatLocationsSummary(normalizedItems);
    const inboundLotDetails: LotBreakdownItem[] = Array.from(incomingByLocation.values()).flat();

    const inboundId = makeId('in');
    store.inboundLogs.push({
      id: inboundId,
      ownerId: 'default',
      tanggalMasuk: form.tanggalMasuk,
      noTransaksiSage: sageNo,
      kodeSku: form.kodeSku.trim(),
      namaBarang: form.namaBarang.trim(),
      grade: (form.grade || 'Standard').trim(),
      jumlahZak: grandTotalZak,
      jumlahKg: grandTotalKg,
      lot: inboundLotSummary,
      lotDetails: inboundLotDetails,
      asalPemasok: (form.asalPemasok || '-').trim(),
      noPoSuratJalan: form.noPoSuratJalan.trim(),
      lokasi: inboundLocationsSummary,
      checker: form.checker.trim(),
      timbangan: actualTotalTimbangan,
      jenis: form.jenis,
      catatan: form.catatan || '',
      unloadScheduleId: form.unloadScheduleId || '',
      batchId: createdBatchIds[0],
      batchIds: createdBatchIds,
      diisiOlehJabatan: roleLabel,
    });

    const jamMulai = form.jamMulai?.trim() || '';
    const jamSelesai = form.jamSelesai?.trim() || '';
    const duration = computeDuration(jamMulai, jamSelesai);

    store.transactionDetails.push({
      id: makeId('trx'),
      ownerId: 'default',
      tanggal: form.tanggalMasuk,
      noTransaksiSage: sageNo,
      noDo: form.noPoSuratJalan.trim(),
      kodeSku: form.kodeSku.trim(),
      namaBarang: form.namaBarang.trim(),
      jumlahZak: grandTotalZak,
      jamMulai,
      jamSelesai,
      lamaWaktu: duration.lamaWaktu,
      durasiMenit: duration.durasiMenit,
      kerani: form.kerani?.trim() || form.checker.trim(),
      jenis: form.jenis,
      sumber: 'Barang Masuk',
      referensiId: inboundId,
      diisiOlehJabatan: roleLabel,
    });

    return {};
  }

  app.post('/api/wms/unload-schedules/:id/process', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const schedule = store.unloadSchedules.find((u) => u.id === req.params.id);
    if (!schedule) {
      res.status(404).json({ error: 'Jadwal bongkar tidak ditemukan.' });
      return;
    }
    if (schedule.status === 'Selesai') {
      res.status(400).json({ error: 'Jadwal bongkar ini sudah diproses sebelumnya.' });
      return;
    }

    const form = req.body as {
      tanggalMasuk?: string;
      noTransaksiSage?: string;
      kodeSku?: string;
      namaBarang?: string;
      grade?: string;
      asalPemasok?: string;
      jumlahZak?: number;
      lot?: string;
      lokasiKode?: string;
      lokasiArea?: string;
      lotItems?: Array<{
        lot: string;
        jumlahZak: number;
        lokasiKode: string;
        lokasiArea?: string;
        isMixedLot?: boolean;
        lotList?: string[];
      }>;
      checker: string;
      timbangan: number;
      jenis: StockJenis;
      catatan: string;
      jamMulai?: string;
      jamSelesai?: string;
      kerani?: string;
    };

    const resolvedKodeSku = (form.kodeSku ?? '').trim() || schedule.kodeSku;
    const resolvedNamaBarang = (form.namaBarang ?? '').trim() || schedule.namaBarang;
    const matchedSku = store.skus.find(
      (s) => s.kodeSku.toLowerCase() === resolvedKodeSku.toLowerCase(),
    );
    const resolvedGrade = (form.grade ?? '').trim() || matchedSku?.grade || schedule.grade || 'Standard';
    const resolvedPemasok =
      (form.asalPemasok ?? '').trim() || matchedSku?.asalPemasok || schedule.asalPemasok || '-';
    const resolvedTanggalMasuk = (form.tanggalMasuk ?? '').trim() || schedule.tanggal;

    const result = executeInboundEntry(store, roleLabel, {
      ...form,
      tanggalMasuk: resolvedTanggalMasuk,
      noTransaksiSage: (form.noTransaksiSage ?? '').trim(),
      kodeSku: resolvedKodeSku,
      namaBarang: resolvedNamaBarang,
      grade: resolvedGrade,
      asalPemasok: resolvedPemasok,
      noPoSuratJalan: schedule.noPoSuratJalan,
      unloadScheduleId: schedule.id,
      jumlahZak: form.jumlahZak ?? schedule.jumlahZak,
    });

    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }

    schedule.kodeSku = resolvedKodeSku;
    schedule.namaBarang = resolvedNamaBarang;
    schedule.grade = resolvedGrade;
    schedule.asalPemasok = resolvedPemasok;
    schedule.status = 'Selesai';
    if (schedule.queueId) {
      store.dockQueues = store.dockQueues.map((q) =>
        q.id === schedule.queueId
          ? { ...q, kodeSku: resolvedKodeSku, namaBarang: resolvedNamaBarang, status: 'Selesai' }
          : q,
      );
    }

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Input Barang Masuk langsung dari menu Barang Masuk (dengan No Transaksi Sage & dukungan SKU/Lokasi manual)
  app.post('/api/wms/inbound-logs', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const form = req.body as {
      tanggalMasuk: string;
      noTransaksiSage?: string;
      kodeSku: string;
      namaBarang?: string;
      grade?: string;
      asalPemasok?: string;
      noPoSuratJalan: string;
      lotItems?: Array<{
        lot: string;
        jumlahZak: number;
        lokasiKode: string;
        lokasiArea?: string;
        isMixedLot?: boolean;
        lotList?: string[];
      }>;
      checker: string;
      timbangan: number;
      jenis: StockJenis;
      catatan: string;
      jamMulai?: string;
      jamSelesai?: string;
      kerani?: string;
    };

    const rawKodeSku = (form.kodeSku || '').trim();
    if (!rawKodeSku) {
      res.status(400).json({ error: 'Kode SKU wajib diisi.' });
      return;
    }

    const sku = store.skus.find((s) => s.kodeSku.toLowerCase() === rawKodeSku.toLowerCase());
    const finalKodeSku = sku ? sku.kodeSku : rawKodeSku;
    const finalNamaBarang = (form.namaBarang || '').trim() || sku?.namaBarang || '';
    if (!finalNamaBarang) {
      res.status(400).json({ error: 'Nama Barang wajib diisi untuk SKU manual.' });
      return;
    }

    const result = executeInboundEntry(store, roleLabel, {
      tanggalMasuk: form.tanggalMasuk,
      noTransaksiSage: (form.noTransaksiSage ?? '').trim(),
      kodeSku: finalKodeSku,
      namaBarang: finalNamaBarang,
      grade: (form.grade || '').trim() || sku?.grade || 'Standard',
      asalPemasok: (form.asalPemasok || '').trim() || sku?.asalPemasok || '-',
      noPoSuratJalan: form.noPoSuratJalan,
      lotItems: form.lotItems,
      checker: form.checker,
      timbangan: form.timbangan,
      jenis: form.jenis,
      catatan: form.catatan || '',
      jamMulai: form.jamMulai,
      jamSelesai: form.jamSelesai,
      kerani: form.kerani,
    });

    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Edit penuh Data Barang Masuk (Kepala Gudang & Admin)
  app.put('/api/wms/inbound-logs/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const log = store.inboundLogs.find((l) => l.id === req.params.id);
    if (!log) {
      res.status(404).json({ error: 'Data barang masuk tidak ditemukan.' });
      return;
    }

    const p = req.body as {
      tanggalMasuk?: string;
      noTransaksiSage?: string;
      kodeSku?: string;
      namaBarang?: string;
      grade?: string;
      asalPemasok?: string;
      noPoSuratJalan?: string;
      checker?: string;
      timbangan?: number;
      jenis?: StockJenis;
      catatan?: string;
      lotItems?: Array<{
        lot: string;
        jumlahZak: number;
        lokasiKode: string;
        lokasiArea?: string;
        isMixedLot?: boolean;
        lotList?: string[];
      }>;
    };

    const nextTanggal = (p.tanggalMasuk ?? log.tanggalMasuk).trim();
    const nextSage = typeof p.noTransaksiSage === 'string' ? p.noTransaksiSage.trim() : log.noTransaksiSage;
    const nextKodeSku = (p.kodeSku ?? log.kodeSku).trim();
    const nextNamaBarang = (p.namaBarang ?? log.namaBarang).trim();
    const nextGrade = (p.grade ?? log.grade).trim() || 'Standard';
    const nextPemasok = (p.asalPemasok ?? log.asalPemasok).trim() || '-';
    const nextPoSj = (p.noPoSuratJalan ?? log.noPoSuratJalan).trim();
    const nextChecker = (p.checker ?? log.checker).trim();
    const nextJenis = p.jenis ?? log.jenis;
    const nextCatatan = typeof p.catatan === 'string' ? p.catatan.trim() : log.catatan;

    if (!nextTanggal || !nextKodeSku || !nextNamaBarang || !nextPoSj || !nextChecker) {
      res.status(400).json({ error: 'Tanggal, Kode SKU, Nama Barang, No PO/SJ, dan Checker wajib diisi.' });
      return;
    }

    const linkedBatchIds = new Set<string>([
      ...(log.batchId ? [log.batchId] : []),
      ...(Array.isArray(log.batchIds) ? log.batchIds : []),
    ]);
    const linkedBatches = store.stockBatches.filter((b) => linkedBatchIds.has(b.id));
    const pickedZakTotal = linkedBatches.reduce(
      (sum, b) => sum + Math.max(0, b.jumlahZakAwal - b.sisaZak),
      0,
    );

    const hasLotEdit = Array.isArray(p.lotItems) && p.lotItems.length > 0;
    if (hasLotEdit && pickedZakTotal > 0) {
      res.status(400).json({
        error: `Lot, lokasi, dan jumlah zak tidak dapat diubah karena ${pickedZakTotal} zak dari stok ini sudah keluar di Barang Keluar.`,
      });
      return;
    }

    let nextTimbangan =
      typeof p.timbangan === 'number' && !Number.isNaN(p.timbangan) && p.timbangan >= 0
        ? p.timbangan
        : log.timbangan;

    if (hasLotEdit) {
      const normalizedItems = normalizeLotItems(p.lotItems!);
      if (normalizedItems.length === 0) {
        res.status(400).json({ error: 'Minimal 1 lot dengan jumlah zak (> 0) dan lokasi valid wajib diisi.' });
        return;
      }

      const usedByLocation = new Map<string, number>();
      for (const b of store.stockBatches) {
        if (linkedBatchIds.has(b.id)) continue;
        if (b.sisaZak > 0 && b.status === 'Tersedia') {
          usedByLocation.set(b.lokasiKode, (usedByLocation.get(b.lokasiKode) ?? 0) + b.sisaZak);
        }
      }

      const incomingByLocation = new Map<string, LotBreakdownItem[]>();
      const resolvedLocationAreaMap = new Map<string, string>();
      for (const item of normalizedItems) {
        const targetLoc = store.locations.find(
          (l) => l.kodeArea.toUpperCase() === item.lokasiKode.toUpperCase(),
        );
        const finalKodeArea = targetLoc ? targetLoc.kodeArea : item.lokasiKode.trim().toUpperCase();
        const finalArea = targetLoc ? targetLoc.area : item.lokasiArea?.trim() || 'Lokasi Manual';
        resolvedLocationAreaMap.set(finalKodeArea, finalArea);
        const list = incomingByLocation.get(finalKodeArea) ?? [];
        list.push({
          lot: item.lot,
          jumlahZak: item.jumlahZak,
          lokasiKode: finalKodeArea,
          lokasiArea: finalArea,
          ...(item.isMixedLot ? { isMixedLot: true, lotList: item.lotList } : {}),
        });
        incomingByLocation.set(finalKodeArea, list);
      }

      for (const [kodeArea, locItems] of incomingByLocation.entries()) {
        const targetLoc = store.locations.find((l) => l.kodeArea === kodeArea);
        if (targetLoc) {
          const existingUsed = roundQty(usedByLocation.get(kodeArea) ?? 0);
          const incomingZak = roundQty(locItems.reduce((sum, i) => sum + i.jumlahZak, 0));
          if (roundQty(existingUsed + incomingZak) > targetLoc.kapasitasMaksimalZak) {
            const free = roundQty(Math.max(0, targetLoc.kapasitasMaksimalZak - existingUsed));
            res.status(400).json({
              error: `Kapasitas lokasi ${kodeArea} (${targetLoc.kapasitasMaksimalZak} zak) tidak mencukupi untuk ${incomingZak} zak. Sisa ruang: ${free} zak.`,
            });
            return;
          }
        }
      }

      const grandTotalZak = roundQty(normalizedItems.reduce((sum, i) => sum + i.jumlahZak, 0));
      const grandTotalKg = roundQty(grandTotalZak * KG_PER_ZAK);
      if (!nextTimbangan) nextTimbangan = grandTotalKg;

      const baseOrder = linkedBatches.length > 0
        ? Math.min(...linkedBatches.map((b) => Number(b.urutanMasuk) || Date.now()))
        : Date.now();
      const keptBatches = store.stockBatches.filter((b) => !linkedBatchIds.has(b.id));
      const recreatedIds: string[] = [];
      let locIdx = 0;

      for (const [kodeArea, locItems] of incomingByLocation.entries()) {
        const finalArea = resolvedLocationAreaMap.get(kodeArea) || 'Lokasi Manual';
        const locTotalZak = roundQty(locItems.reduce((sum, i) => sum + i.jumlahZak, 0));
        const locKg = roundQty(locTotalZak * KG_PER_ZAK);
        const propTimb =
          grandTotalZak > 0
            ? Math.round((locTotalZak / grandTotalZak) * nextTimbangan * 10) / 10
            : locKg;
        const batchId = linkedBatches[locIdx]?.id ?? makeId('batch');
        recreatedIds.push(batchId);
        keptBatches.push({
          id: batchId,
          ownerId: log.ownerId || 'default',
          tanggalMasuk: nextTanggal,
          urutanMasuk: baseOrder + locIdx,
          kodeSku: nextKodeSku,
          namaBarang: nextNamaBarang,
          grade: nextGrade,
          jumlahZakAwal: locTotalZak,
          sisaZak: locTotalZak,
          sisaKg: locKg,
          lot: formatLotGabunganSummary(locItems),
          lotDetails: locItems,
          asalPemasok: nextPemasok,
          noPoSuratJalan: nextPoSj,
          lokasiKode: kodeArea,
          lokasiArea: finalArea,
          checker: nextChecker,
          timbanganKg: propTimb,
          jenis: nextJenis,
          catatan: nextCatatan,
          noTransaksiSage: nextSage,
          status: 'Tersedia',
        });
        locIdx++;
      }

      store.stockBatches = keptBatches;
      log.batchId = recreatedIds[0];
      log.batchIds = recreatedIds;
      log.jumlahZak = grandTotalZak;
      log.jumlahKg = grandTotalKg;
      log.lot = formatLotGabunganSummary(normalizedItems);
      log.lotDetails = Array.from(incomingByLocation.values()).flat();
      log.lokasi = formatLocationsSummary(normalizedItems);
    } else {
      const totalBatchAwal = linkedBatches.reduce((sum, b) => sum + b.jumlahZakAwal, 0);
      store.stockBatches = store.stockBatches.map((b) => {
        if (!linkedBatchIds.has(b.id)) return b;
        const propTimb =
          pickedZakTotal === 0 && totalBatchAwal > 0
            ? Math.round((b.jumlahZakAwal / totalBatchAwal) * nextTimbangan * 10) / 10
            : b.timbanganKg;
        return {
          ...b,
          tanggalMasuk: nextTanggal,
          noTransaksiSage: nextSage,
          kodeSku: nextKodeSku,
          namaBarang: nextNamaBarang,
          grade: nextGrade,
          asalPemasok: nextPemasok,
          noPoSuratJalan: nextPoSj,
          checker: nextChecker,
          timbanganKg: propTimb,
          jenis: nextJenis,
          catatan: nextCatatan,
        };
      });
    }

    log.tanggalMasuk = nextTanggal;
    log.noTransaksiSage = nextSage;
    log.kodeSku = nextKodeSku;
    log.namaBarang = nextNamaBarang;
    log.grade = nextGrade;
    log.asalPemasok = nextPemasok;
    log.noPoSuratJalan = nextPoSj;
    log.checker = nextChecker;
    log.timbangan = nextTimbangan;
    log.jenis = nextJenis;
    log.catatan = nextCatatan;
    log.diisiOlehJabatan = roleLabel;

    if (log.unloadScheduleId) {
      store.unloadSchedules = store.unloadSchedules.map((u) =>
        u.id === log.unloadScheduleId
          ? {
              ...u,
              noTransaksiSage: nextSage,
              kodeSku: nextKodeSku,
              namaBarang: nextNamaBarang,
              grade: nextGrade,
              asalPemasok: nextPemasok,
              noPoSuratJalan: nextPoSj,
              jenis: nextJenis,
            }
          : u,
      );
    }

    store.transactionDetails = store.transactionDetails.map((t) =>
      t.referensiId === log.id || (log.unloadScheduleId && t.referensiId === log.unloadScheduleId)
        ? {
            ...t,
            tanggal: nextTanggal,
            noTransaksiSage: nextSage,
            noDo: nextPoSj,
            kodeSku: nextKodeSku,
            namaBarang: nextNamaBarang,
            jumlahZak: log.jumlahZak,
            jenis: nextJenis,
            manualOverride: false,
          }
        : t,
    );

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Hapus Data Barang Masuk beserta stok batch & rincian transaksi terkait (Kepala Gudang & Admin)
  app.delete('/api/wms/inbound-logs/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const log = store.inboundLogs.find((l) => l.id === req.params.id);
    if (!log) {
      res.status(404).json({ error: 'Data barang masuk tidak ditemukan.' });
      return;
    }

    const linkedBatchIds = new Set<string>([
      ...(log.batchId ? [log.batchId] : []),
      ...(Array.isArray(log.batchIds) ? log.batchIds : []),
    ]);

    store.inboundLogs = store.inboundLogs.filter((l) => l.id !== log.id);
    store.stockBatches = store.stockBatches.filter((b) => !linkedBatchIds.has(b.id));
    store.deletedTransactionRefs = (store.deletedTransactionRefs || []).filter(
      (r) => r !== `in:${log.id}` && (!log.unloadScheduleId || r !== `in:${log.unloadScheduleId}`),
    );

    if (log.unloadScheduleId) {
      let targetQueueId = '';
      store.unloadSchedules = store.unloadSchedules.map((u) => {
        if (u.id === log.unloadScheduleId) {
          targetQueueId = u.queueId;
          return { ...u, status: 'Dalam Antrian' };
        }
        return u;
      });
      if (targetQueueId) {
        store.dockQueues = store.dockQueues.map((q) =>
          q.id === targetQueueId ? { ...q, status: 'Menunggu' } : q,
        );
      }
    }

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Jadwal Muatan -> Otomatis Masuk Antrian Bongkar Muat -> Proses FIFO ke Barang Keluar
  app.post('/api/wms/load-schedules', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const p = req.body as {
      tanggal: string;
      noDo: string;
      kodeSku: string;
      namaBarang: string;
      namaCustomer: string;
      jumlahZak: number;
      jumlahKg?: number;
      jenis: StockJenis;
      transporter: string;
      noMobil: string;
      namaSopir: string;
      catatan: string;
    };

    const rawKg = Number(p.jumlahKg);
    const hasKg = !Number.isNaN(rawKg) && rawKg > 0;
    const kg = hasKg
      ? roundQty(rawKg)
      : roundQty(Math.max(0.01, roundQty(Number(p.jumlahZak) || 0)) * KG_PER_ZAK);
    const zak = hasKg
      ? roundQty(kg / KG_PER_ZAK)
      : Math.max(0.01, roundQty(Number(p.jumlahZak) || 0));
    const scheduleId = makeId('load');
    const queueId = makeId('queue');

    store.dockQueues.push({
      id: queueId,
      ownerId: 'default',
      tipe: 'Muat',
      referensiId: scheduleId,
      noDokumen: p.noDo,
      tanggal: p.tanggal,
      kodeSku: p.kodeSku,
      namaBarang: p.namaBarang,
      pihakTerkait: p.namaCustomer,
      jumlahZak: zak,
      jumlahKg: kg,
      jenis: p.jenis,
      transporter: p.transporter,
      noMobil: p.noMobil || '',
      namaSopir: p.namaSopir || '',
      jamMasuk: '',
      jamKeluar: '',
      petugasSatpam: '',
      status: 'Menunggu',
      diisiOlehJabatan: roleLabel,
    });

    store.loadSchedules.push({
      id: scheduleId,
      ownerId: 'default',
      tanggal: p.tanggal,
      noDo: p.noDo,
      kodeSku: p.kodeSku,
      namaBarang: p.namaBarang,
      namaCustomer: p.namaCustomer,
      jumlahZak: zak,
      jumlahKg: kg,
      jenis: p.jenis,
      transporter: p.transporter,
      noMobil: p.noMobil || '',
      namaSopir: p.namaSopir || '',
      catatan: p.catatan || '',
      status: 'Dalam Antrian',
      queueId,
      diisiOlehJabatan: roleLabel,
    });

    ensureCustomerRegistered(store, p.namaCustomer, 'Manual');

    sendWriteOk(res, store, req.auth!.role);
  });

  app.delete('/api/wms/load-schedules/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const target = store.loadSchedules.find((l) => l.id === req.params.id);
    store.loadSchedules = store.loadSchedules.filter((l) => l.id !== req.params.id);
    if (target?.queueId) {
      store.dockQueues = store.dockQueues.filter((q) => q.id !== target.queueId);
    }
    sendWriteOk(res, store, req.auth!.role);
  });

  app.post('/api/wms/load-schedules/:id/process', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const schedule = store.loadSchedules.find((l) => l.id === req.params.id);
    if (!schedule) {
      res.status(404).json({ error: 'Jadwal muatan tidak ditemukan.' });
      return;
    }
    if (schedule.status === 'Selesai') {
      res.status(400).json({ error: 'Jadwal muatan ini sudah diproses sebelumnya.' });
      return;
    }

    const { allocations, tanggalKeluar, checker = '', metodePengambilan, jamMulai, jamSelesai, kerani } =
      req.body as {
        allocations: FifoAllocationItem[];
        tanggalKeluar: string;
        checker?: string;
        metodePengambilan: 'FIFO Otomatis' | 'Request Lokasi';
        noTransaksiSage?: string;
        jamMulai?: string;
        jamSelesai?: string;
        kerani?: string;
      };

    const selected = (allocations || [])
      .map((a) => ({ ...a, ambilZak: roundQty(Number(a.ambilZak) || 0) }))
      .filter((a) => a.ambilZak > 0);
    if (selected.length === 0) {
      res.status(400).json({ error: 'Pilih minimal 1 lokasi pengambilan dengan jumlah > 0.' });
      return;
    }

    // Validasi ketersediaan stok sebelum pengurangan atomik
    for (const item of selected) {
      const batch = store.stockBatches.find((b) => b.id === item.batchId);
      if (!batch || roundQty(batch.sisaZak) + 0.001 < item.ambilZak) {
        res.status(400).json({
          error: `Stok di ${item.lokasiKode} (${item.lot}) tidak mencukupi.`,
        });
        return;
      }
    }

    const safeChecker = (checker ?? '').trim();
    const startTime = (jamMulai ?? '').trim();
    const endTime = (jamSelesai ?? '').trim();
    const duration = computeDuration(startTime, endTime);

    let totalPicked = 0;
    for (const item of selected) {
      const batch = store.stockBatches.find((b) => b.id === item.batchId)!;
      const take = roundQty(Math.min(batch.sisaZak, item.ambilZak));
      batch.sisaZak = roundQty(Math.max(0, batch.sisaZak - take));
      batch.sisaKg = roundQty(batch.sisaZak * KG_PER_ZAK);
      batch.status = batch.sisaZak <= 0 ? 'Habis' : 'Tersedia';
      totalPicked = roundQty(totalPicked + take);

      store.outboundLogs.push({
        id: makeId('out'),
        ownerId: 'default',
        tanggalKeluar,
        noDo: schedule.noDo,
        kodeSku: schedule.kodeSku,
        namaBarang: schedule.namaBarang,
        jumlahZak: take,
        jumlahKg: roundQty(take * KG_PER_ZAK),
        namaCustomer: schedule.namaCustomer,
        lokasi: item.lokasiKode,
        lot: item.lot,
        lotDetails: batch.lotDetails,
        checker: safeChecker,
        jenis: schedule.jenis,
        metodePengambilan,
        loadScheduleId: schedule.id,
        batchId: item.batchId,
        jamMulai: startTime,
        jamSelesai: endTime,
        transporter: schedule.transporter || '',
        noMobil: schedule.noMobil || '',
        namaSopir: schedule.namaSopir || '',
        diisiOlehJabatan: roleLabel,
      });
    }

    ensureCustomerRegistered(store, schedule.namaCustomer, 'Barang Keluar');

    store.transactionDetails.push({
      id: makeId('trx'),
      ownerId: 'default',
      tanggal: tanggalKeluar,
      noTransaksiSage: '',
      noDo: schedule.noDo,
      kodeSku: schedule.kodeSku,
      namaBarang: schedule.namaBarang,
      jumlahZak: totalPicked,
      jamMulai: startTime,
      jamSelesai: endTime,
      lamaWaktu: duration.lamaWaktu,
      durasiMenit: duration.durasiMenit,
      kerani: (kerani ?? '').trim() || safeChecker,
      jenis: schedule.jenis,
      sumber: 'Barang Keluar',
      referensiId: schedule.id,
      diisiOlehJabatan: roleLabel,
    });

    store.deletedTransactionRefs = (store.deletedTransactionRefs || []).filter(
      (r) => r !== `out:${schedule.id}`,
    );

    schedule.status = 'Selesai';
    if (schedule.queueId) {
      store.dockQueues = store.dockQueues.map((q) =>
        q.id === schedule.queueId ? { ...q, status: 'Selesai' } : q,
      );
    }

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Input Barang Keluar langsung dari menu Barang Keluar (FIFO Otomatis / Request Lokasi)
  app.post('/api/wms/outbound-logs', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const p = req.body as {
      tanggalKeluar?: string;
      noDo?: string;
      kodeSku?: string;
      namaBarang?: string;
      namaCustomer?: string;
      jenis?: StockJenis;
      metodePengambilan?: 'FIFO Otomatis' | 'Request Lokasi';
      allocations?: FifoAllocationItem[];
      checker?: string;
      jamMulai?: string;
      jamSelesai?: string;
      transporter?: string;
      noMobil?: string;
      namaSopir?: string;
    };

    const tanggalKeluar = (p.tanggalKeluar || '').trim();
    const noDo = (p.noDo || '').trim();
    const kodeSku = (p.kodeSku || '').trim();
    const namaBarang = (p.namaBarang || '').trim();
    const namaCustomer = (p.namaCustomer || '').trim();
    const jenis: StockJenis =
      p.jenis === 'Alokasi' || p.jenis === 'Tokoplas' ? p.jenis : 'Bukit';
    const metodePengambilan: 'FIFO Otomatis' | 'Request Lokasi' =
      p.metodePengambilan === 'Request Lokasi' ? 'Request Lokasi' : 'FIFO Otomatis';

    if (!tanggalKeluar || !noDo || !kodeSku || !namaBarang || !namaCustomer) {
      res.status(400).json({ error: 'Tanggal Keluar, No DO, Kode SKU, Nama Barang, dan Customer wajib diisi.' });
      return;
    }

    const selected = (p.allocations || [])
      .map((a) => ({ ...a, ambilZak: roundQty(Number(a.ambilZak) || 0) }))
      .filter((a) => a.ambilZak > 0);
    if (selected.length === 0) {
      res.status(400).json({ error: 'Pilih minimal 1 lokasi pengambilan stok dengan jumlah > 0.' });
      return;
    }

    const requestedPerBatch = new Map<string, number>();
    for (const item of selected) {
      requestedPerBatch.set(item.batchId, roundQty((requestedPerBatch.get(item.batchId) ?? 0) + item.ambilZak));
    }

    for (const [batchId, totalReq] of requestedPerBatch.entries()) {
      const batch = store.stockBatches.find((b) => b.id === batchId);
      if (!batch || roundQty(batch.sisaZak) + 0.001 < totalReq) {
        const ref = selected.find((s) => s.batchId === batchId);
        res.status(400).json({
          error: `Stok di ${ref?.lokasiKode || batch?.lokasiKode || '-'} (${ref?.lot || batch?.lot || '-'}) tidak mencukupi.`,
        });
        return;
      }
    }

    const safeChecker = (p.checker ?? '').trim();
    const startTime = (p.jamMulai ?? '').trim();
    const endTime = (p.jamSelesai ?? '').trim();
    const safeTransporter = (p.transporter ?? '').trim();
    const safeNoMobil = (p.noMobil ?? '').trim();
    const safeNamaSopir = (p.namaSopir ?? '').trim();

    for (const item of selected) {
      const batch = store.stockBatches.find((b) => b.id === item.batchId)!;
      const take = roundQty(Math.min(batch.sisaZak, item.ambilZak));
      batch.sisaZak = roundQty(Math.max(0, batch.sisaZak - take));
      batch.sisaKg = roundQty(batch.sisaZak * KG_PER_ZAK);
      batch.status = batch.sisaZak <= 0.001 ? 'Habis' : 'Tersedia';

      store.outboundLogs.push({
        id: makeId('out'),
        ownerId: 'default',
        tanggalKeluar,
        noDo,
        kodeSku,
        namaBarang,
        jumlahZak: take,
        jumlahKg: roundQty(take * KG_PER_ZAK),
        namaCustomer,
        lokasi: batch.lokasiKode || item.lokasiKode,
        lot: batch.lot || item.lot,
        lotDetails: batch.lotDetails,
        checker: safeChecker,
        jenis,
        metodePengambilan,
        loadScheduleId: '',
        batchId: batch.id,
        jamMulai: startTime,
        jamSelesai: endTime,
        transporter: safeTransporter,
        noMobil: safeNoMobil,
        namaSopir: safeNamaSopir,
        diisiOlehJabatan: roleLabel,
      });
    }

    ensureCustomerRegistered(store, namaCustomer, 'Barang Keluar');
    const groupKey = `${noDo}::${tanggalKeluar}`;
    store.deletedTransactionRefs = (store.deletedTransactionRefs || []).filter(
      (r) => r !== `out:${groupKey}`,
    );

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Edit penuh Data Barang Keluar + penyesuaian otomatis sisa stok batch (Kepala Gudang & Admin)
  app.put('/api/wms/outbound-logs/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const log = store.outboundLogs.find((o) => o.id === req.params.id);
    if (!log) {
      res.status(404).json({ error: 'Data barang keluar tidak ditemukan.' });
      return;
    }

    const p = req.body as {
      tanggalKeluar?: string;
      noDo?: string;
      kodeSku?: string;
      namaBarang?: string;
      namaCustomer?: string;
      jumlahZak?: number;
      jumlahKg?: number;
      lokasi?: string;
      lot?: string;
      checker?: string;
      jenis?: StockJenis;
      metodePengambilan?: 'FIFO Otomatis' | 'Request Lokasi';
      jamMulai?: string;
      jamSelesai?: string;
      transporter?: string;
      noMobil?: string;
      namaSopir?: string;
    };

    const nextTanggal = (p.tanggalKeluar ?? log.tanggalKeluar).trim();
    const nextNoDo = (p.noDo ?? log.noDo).trim();
    const nextKodeSku = (p.kodeSku ?? log.kodeSku).trim();
    const nextNamaBarang = (p.namaBarang ?? log.namaBarang).trim();
    const nextCustomer = (p.namaCustomer ?? log.namaCustomer).trim();
    const nextLokasi = (p.lokasi ?? log.lokasi).trim().toUpperCase();
    const nextLot = (p.lot ?? log.lot).trim();
    const nextChecker = (p.checker !== undefined ? p.checker : (log.checker ?? '')).trim();
    const nextJenis = p.jenis ?? log.jenis;
    const nextMetode = p.metodePengambilan ?? log.metodePengambilan;
    const nextJamMulai = (p.jamMulai !== undefined ? p.jamMulai : (log.jamMulai ?? '')).trim();
    const nextJamSelesai = (p.jamSelesai !== undefined ? p.jamSelesai : (log.jamSelesai ?? '')).trim();
    const nextTransporter = (p.transporter !== undefined ? p.transporter : (log.transporter ?? '')).trim();
    const nextNoMobil = (p.noMobil !== undefined ? p.noMobil : (log.noMobil ?? '')).trim();
    const nextNamaSopir = (p.namaSopir !== undefined ? p.namaSopir : (log.namaSopir ?? '')).trim();
    const hasKgInput = typeof p.jumlahKg === 'number' && !Number.isNaN(p.jumlahKg) && p.jumlahKg > 0;
    const nextKg = hasKgInput
      ? roundQty(p.jumlahKg!)
      : typeof p.jumlahZak === 'number' && !Number.isNaN(p.jumlahZak)
        ? roundQty(Math.max(0.01, roundQty(p.jumlahZak)) * KG_PER_ZAK)
        : log.jumlahKg;
    const nextZak = hasKgInput
      ? roundQty(nextKg / KG_PER_ZAK)
      : typeof p.jumlahZak === 'number' && !Number.isNaN(p.jumlahZak)
        ? Math.max(0.01, roundQty(p.jumlahZak))
        : log.jumlahZak;

    if (!nextTanggal || !nextNoDo || !nextKodeSku || !nextNamaBarang || !nextCustomer) {
      res.status(400).json({ error: 'Tanggal, No DO, Kode SKU, Nama Barang, dan Customer wajib diisi.' });
      return;
    }

    const deltaZak = roundQty(nextZak - log.jumlahZak);
    if (Math.abs(deltaZak) >= 0.001 && log.batchId) {
      const batch = store.stockBatches.find((b) => b.id === log.batchId);
      if (batch) {
        if (deltaZak > 0 && roundQty(batch.sisaZak) + 0.001 < deltaZak) {
          res.status(400).json({
            error: `Sisa stok di batch ${batch.lokasiKode} (${batch.lot}) hanya ${batch.sisaZak} zak, tidak cukup untuk menambah ${deltaZak} zak.`,
          });
          return;
        }
        batch.sisaZak = roundQty(Math.max(0, batch.sisaZak - deltaZak));
        batch.sisaKg = roundQty(batch.sisaZak * KG_PER_ZAK);
        batch.status = batch.sisaZak <= 0 ? 'Habis' : 'Tersedia';
      }
    }

    const oldGroupKey = log.loadScheduleId || `${log.noDo}::${log.tanggalKeluar}`;
    log.tanggalKeluar = nextTanggal;
    log.noDo = nextNoDo;
    log.kodeSku = nextKodeSku;
    log.namaBarang = nextNamaBarang;
    log.namaCustomer = nextCustomer;
    log.jumlahZak = nextZak;
    log.jumlahKg = nextKg;
    log.lokasi = nextLokasi || log.lokasi;
    log.lot = nextLot || log.lot;
    log.checker = nextChecker;
    log.jenis = nextJenis;
    log.metodePengambilan = nextMetode;
    log.jamMulai = nextJamMulai;
    log.jamSelesai = nextJamSelesai;
    log.transporter = nextTransporter;
    log.noMobil = nextNoMobil;
    log.namaSopir = nextNamaSopir;
    log.diisiOlehJabatan = roleLabel;
    ensureCustomerRegistered(store, nextCustomer, 'Barang Keluar');

    if (log.loadScheduleId) {
      store.outboundLogs = store.outboundLogs.map((o) =>
        o.loadScheduleId === log.loadScheduleId && o.id !== log.id
          ? {
              ...o,
              checker: nextChecker || o.checker,
              jamMulai: nextJamMulai,
              jamSelesai: nextJamSelesai,
              transporter: nextTransporter,
              noMobil: nextNoMobil,
              namaSopir: nextNamaSopir,
            }
          : o,
      );
      store.loadSchedules = store.loadSchedules.map((l) =>
        l.id === log.loadScheduleId
          ? {
              ...l,
              transporter: nextTransporter,
              noMobil: nextNoMobil,
              namaSopir: nextNamaSopir,
            }
          : l,
      );
      store.dockQueues = store.dockQueues.map((q) =>
        q.referensiId === log.loadScheduleId
          ? {
              ...q,
              transporter: nextTransporter,
              noMobil: nextNoMobil,
              namaSopir: nextNamaSopir,
            }
          : q,
      );
    }

    const newGroupKey = log.loadScheduleId || `${log.noDo}::${log.tanggalKeluar}`;
    const updatedDuration = computeDuration(nextJamMulai, nextJamSelesai);
    store.transactionDetails = store.transactionDetails.map((t) =>
      (t.sumber === 'Barang Keluar' || t.sumber === 'Muat') && t.referensiId === oldGroupKey
        ? {
            ...t,
            referensiId: newGroupKey,
            noTransaksiSage: '',
            jamMulai: nextJamMulai || t.jamMulai,
            jamSelesai: nextJamSelesai || t.jamSelesai,
            lamaWaktu: nextJamMulai && nextJamSelesai ? updatedDuration.lamaWaktu : t.lamaWaktu,
            durasiMenit: nextJamMulai && nextJamSelesai ? updatedDuration.durasiMenit : t.durasiMenit,
            kerani: t.kerani || nextChecker,
            manualOverride: false,
          }
        : t,
    );

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Hapus Data Barang Keluar + kembalikan stok ke batch terkait (Kepala Gudang & Admin)
  app.delete('/api/wms/outbound-logs/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const log = store.outboundLogs.find((o) => o.id === req.params.id);
    if (!log) {
      res.status(404).json({ error: 'Data barang keluar tidak ditemukan.' });
      return;
    }

    if (log.batchId) {
      const batch = store.stockBatches.find((b) => b.id === log.batchId);
      if (batch) {
        batch.sisaZak = roundQty(batch.sisaZak + log.jumlahZak);
        batch.sisaKg = roundQty(batch.sisaZak * KG_PER_ZAK);
        batch.status = batch.sisaZak > 0 ? 'Tersedia' : 'Habis';
      }
    }

    store.outboundLogs = store.outboundLogs.filter((o) => o.id !== log.id);

    if (log.loadScheduleId) {
      const stillHasOutbound = store.outboundLogs.some((o) => o.loadScheduleId === log.loadScheduleId);
      if (!stillHasOutbound) {
        let targetQueueId = '';
        store.loadSchedules = store.loadSchedules.map((l) => {
          if (l.id === log.loadScheduleId) {
            targetQueueId = l.queueId;
            return { ...l, status: 'Dalam Antrian' };
          }
          return l;
        });
        if (targetQueueId) {
          store.dockQueues = store.dockQueues.map((q) =>
            q.id === targetQueueId ? { ...q, status: 'Menunggu' } : q,
          );
        }
      }
    }

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Rincian Transaksi Edit Penuh (Kepala Gudang & Admin)
  app.post('/api/wms/transaction-details', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const p = req.body as Partial<TransactionDetail>;
    if (!p.id) {
      res.status(400).json({ error: 'Rincian transaksi berasal dari Barang Masuk dan Barang Keluar.' });
      return;
    }
    const existing = store.transactionDetails.find((t) => t.id === p.id);
    if (!existing) {
      res.status(404).json({ error: 'Data rincian transaksi tidak ditemukan.' });
      return;
    }

    const tanggal = (p.tanggal ?? existing.tanggal).trim();
    const noDo = (p.noDo ?? existing.noDo).trim();
    const kodeSku = (p.kodeSku ?? existing.kodeSku).trim();
    const namaBarang = (p.namaBarang ?? existing.namaBarang).trim();
    const jumlahZak =
      typeof p.jumlahZak === 'number' && !Number.isNaN(p.jumlahZak)
        ? Math.max(0.01, roundQty(p.jumlahZak))
        : existing.jumlahZak;
    const jamMulai = (p.jamMulai ?? existing.jamMulai).trim();
    const jamSelesai = (p.jamSelesai ?? existing.jamSelesai).trim();
    const duration = computeDuration(jamMulai, jamSelesai);
    const isOutboundTrx = existing.sumber === 'Barang Keluar' || existing.sumber === 'Muat';
    const nextSage = isOutboundTrx ? '' : (p.noTransaksiSage ?? '').trim();
    const nextKerani = (p.kerani ?? '').trim();
    const nextJenis = p.jenis ?? existing.jenis;

    if (!tanggal || !namaBarang) {
      res.status(400).json({ error: 'Tanggal dan Nama Barang wajib diisi.' });
      return;
    }

    store.transactionDetails = store.transactionDetails.map((t) =>
      t.id === p.id
        ? {
            ...t,
            tanggal,
            noTransaksiSage: nextSage,
            noDo,
            kodeSku,
            namaBarang,
            jumlahZak,
            jamMulai,
            jamSelesai,
            lamaWaktu: duration.lamaWaktu,
            durasiMenit: duration.durasiMenit,
            kerani: nextKerani,
            jenis: nextJenis,
            manualOverride: true,
          }
        : t,
    );

    if (existing.sumber === 'Barang Masuk' && existing.referensiId) {
      store.inboundLogs = store.inboundLogs.map((l) => {
        if (l.id !== existing.referensiId) return l;
        return {
          ...l,
          noTransaksiSage: nextSage,
          jenis: nextJenis,
        };
      });
    } else if (existing.sumber === 'Barang Keluar' && existing.referensiId && p.jenis) {
      store.outboundLogs = store.outboundLogs.map((l) =>
        (l.loadScheduleId || `${l.noDo}::${l.tanggalKeluar}`) === existing.referensiId
          ? { ...l, jenis: nextJenis }
          : l,
      );
    }

    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  app.delete('/api/wms/transaction-details/:id', requireAuth, requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'), (req: AuthedRequest, res) => {
    const store = readStore();
    const target = store.transactionDetails.find((t) => t.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Data rincian transaksi tidak ditemukan.' });
      return;
    }
    if (target.referensiId) {
      const refs = new Set(Array.isArray(store.deletedTransactionRefs) ? store.deletedTransactionRefs : []);
      if (target.sumber === 'Barang Masuk' || target.sumber === 'Bongkar') {
        refs.add(`in:${target.referensiId}`);
      } else if (target.sumber === 'Barang Keluar' || target.sumber === 'Muat') {
        refs.add(`out:${target.referensiId}`);
      }
      store.deletedTransactionRefs = Array.from(refs);
    }
    store.transactionDetails = store.transactionDetails.filter((t) => t.id !== req.params.id);
    syncTransactionsFromInboundOutbound(store);
    sendWriteOk(res, store, req.auth!.role);
  });

  // Antrian Bongkar Muat (Kepala Gudang, Admin, Forklift, Kerani, Satpam)
  app.put(
    '/api/wms/dock-queues/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'FORKLIFT', 'KERANI', 'SATPAM'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
      const queue = store.dockQueues.find((q) => q.id === req.params.id);
      if (!queue) {
        res.status(404).json({ error: 'Data antrian tidak ditemukan.' });
        return;
      }
      const p = req.body as {
        tanggal: string;
        noMobil: string;
        namaSopir: string;
        jamMasuk: string;
        jamKeluar: string;
        petugasSatpam: string;
        status: 'Menunggu' | 'Proses' | 'Selesai';
      };

      Object.assign(queue, {
        tanggal: p.tanggal,
        noMobil: p.noMobil,
        namaSopir: p.namaSopir,
        jamMasuk: p.jamMasuk,
        jamKeluar: p.jamKeluar,
        petugasSatpam: p.petugasSatpam,
        status: p.status,
        diisiOlehJabatan: roleLabel,
      });

      if (queue.referensiId) {
        if (queue.tipe === 'Bongkar') {
          store.unloadSchedules = store.unloadSchedules.map((u) =>
            u.id === queue.referensiId ? { ...u, noMobil: p.noMobil, namaSopir: p.namaSopir } : u,
          );
        } else {
          store.loadSchedules = store.loadSchedules.map((l) =>
            l.id === queue.referensiId ? { ...l, noMobil: p.noMobil, namaSopir: p.namaSopir } : l,
          );
        }
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // Inspeksi Fasilitas & Kebersihan CRUD + Log (Terbatas per kategori jabatan)
  app.post('/api/wms/inspection-assets', requireAuth, (req: AuthedRequest, res) => {
    const store = readStore();
    const role = req.auth!.role;
    const allowedCategories = ROLE_DEFINITIONS[role].allowedInspectionCategories;
    const p = req.body as {
      id?: string;
      kategori: InspectionCategory;
      kodeUnit: string;
      namaUnit: string;
      lokasi: string;
      spesifikasi: string;
      tanggalKadaluarsa: string;
    };

    if (!p.kategori || !allowedCategories.includes(p.kategori)) {
      res.status(403).json({ error: 'Jabatan Anda tidak memiliki akses untuk modul inspeksi ini.' });
      return;
    }

    if (p.id) {
      const existing = store.inspectionAssets.find((a) => a.id === p.id);
      if (!existing) {
        res.status(404).json({ error: 'Unit inspeksi tidak ditemukan.' });
        return;
      }
      if (!allowedCategories.includes(existing.kategori)) {
        res.status(403).json({ error: 'Jabatan Anda tidak memiliki akses mengubah unit ini.' });
        return;
      }
      store.inspectionAssets = store.inspectionAssets.map((a) =>
        a.id === p.id
          ? {
              ...a,
              kodeUnit: p.kodeUnit,
              namaUnit: p.namaUnit,
              lokasi: p.lokasi,
              spesifikasi: p.spesifikasi,
              tanggalKadaluarsa: p.tanggalKadaluarsa,
            }
          : a,
      );
    } else {
      store.inspectionAssets.push({
        id: makeId('asset'),
        ownerId: 'default',
        kategori: p.kategori,
        kodeUnit: p.kodeUnit,
        namaUnit: p.namaUnit,
        lokasi: p.lokasi,
        spesifikasi: p.spesifikasi,
        tanggalKadaluarsa: p.tanggalKadaluarsa,
        statusKondisi: 'Belum Dicek',
        tanggalCekTerakhir: '',
        petugasTerakhir: '',
        catatanTerakhir: '',
      });
    }
    sendWriteOk(res, store, role);
  });

  app.delete('/api/wms/inspection-assets/:id', requireAuth, (req: AuthedRequest, res) => {
    const store = readStore();
    const asset = store.inspectionAssets.find((a) => a.id === req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Unit inspeksi tidak ditemukan.' });
      return;
    }
    const allowedCategories = ROLE_DEFINITIONS[req.auth!.role].allowedInspectionCategories;
    if (!allowedCategories.includes(asset.kategori)) {
      res.status(403).json({ error: 'Jabatan Anda tidak memiliki akses menghapus unit ini.' });
      return;
    }
    store.inspectionAssets = store.inspectionAssets.filter((a) => a.id !== req.params.id);
    sendWriteOk(res, store, req.auth!.role);
  });

  app.post('/api/wms/inspection-assets/:id/check', requireAuth, (req: AuthedRequest, res) => {
    const store = readStore();
    const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
    const asset = store.inspectionAssets.find((a) => a.id === req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Unit inspeksi tidak ditemukan.' });
      return;
    }
    const allowedCategories = ROLE_DEFINITIONS[req.auth!.role].allowedInspectionCategories;
    if (!allowedCategories.includes(asset.kategori)) {
      res.status(403).json({ error: 'Jabatan Anda tidak memiliki akses memeriksa unit ini.' });
      return;
    }
    const p = req.body as {
      tanggalCek: string;
      petugas: string;
      hasilChecklist: string;
      statusKondisi: InspectionResultStatus;
      catatan: string;
    };

    asset.statusKondisi = p.statusKondisi;
    asset.tanggalCekTerakhir = p.tanggalCek;
    asset.petugasTerakhir = p.petugas;
    asset.catatanTerakhir = p.catatan;

    store.inspectionLogs.push({
      id: makeId('insp'),
      ownerId: 'default',
      assetId: asset.id,
      kategori: asset.kategori,
      kodeUnit: asset.kodeUnit,
      namaUnit: asset.namaUnit,
      tanggalCek: p.tanggalCek,
      petugas: p.petugas,
      hasilChecklist: p.hasilChecklist,
      statusKondisi: p.statusKondisi,
      catatan: p.catatan,
      diisiOlehJabatan: roleLabel,
    });

    sendWriteOk(res, store, req.auth!.role);
  });

  // --- Pemakaian Solar & HM (Forklift & Genset) ---
  app.post(
    '/api/wms/fuel-usage',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'FORKLIFT'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const role = req.auth!.role;
      const roleLabel = ROLE_DEFINITIONS[role].label;
      const p = req.body as {
        id?: string;
        unitType: 'FORKLIFT' | 'GENSET';
        assetId?: string;
        kodeUnit?: string;
        namaUnit?: string;
        tanggal: string;
        hmAwal: number;
        hmAkhir: number;
        solarLiter: number;
        standarMaxLiterPerJam?: number;
        operator: string;
        keterangan?: string;
      };

      if (p.id && role === 'FORKLIFT') {
        res.status(403).json({ error: 'Hanya Kepala Gudang atau Admin yang dapat mengubah data solar.' });
        return;
      }

      if (p.unitType !== 'FORKLIFT' && p.unitType !== 'GENSET') {
        res.status(400).json({ error: 'Tipe unit harus FORKLIFT atau GENSET.' });
        return;
      }
      if (!p.tanggal || !p.operator?.trim()) {
        res.status(400).json({ error: 'Tanggal dan nama operator wajib diisi.' });
        return;
      }
      const hmAwal = Number(p.hmAwal);
      const hmAkhir = Number(p.hmAkhir);
      const solarLiter = Number(p.solarLiter);
      if (Number.isNaN(hmAwal) || Number.isNaN(hmAkhir) || hmAkhir < hmAwal) {
        res.status(400).json({ error: 'HM Akhir tidak boleh lebih kecil daripada HM Awal.' });
        return;
      }
      if (Number.isNaN(solarLiter) || solarLiter < 0) {
        res.status(400).json({ error: 'Jumlah solar (liter) tidak valid.' });
        return;
      }

      const asset =
        store.inspectionAssets.find((a) => a.id === p.assetId) ||
        store.inspectionAssets.find((a) => a.kodeUnit === p.kodeUnit && a.kategori === p.unitType);

      const kodeUnit = asset?.kodeUnit || p.kodeUnit?.trim() || 'UNIT';
      const namaUnit = asset?.namaUnit || p.namaUnit?.trim() || kodeUnit;
      const metrics = computeFuelMetrics({
        unitType: p.unitType,
        hmAwal,
        hmAkhir,
        solarLiter,
        standarMaxLiterPerJam: p.standarMaxLiterPerJam,
      });

      const existing = p.id ? (store.fuelUsageLogs || []).find((f) => f.id === p.id) : undefined;
      const fuelId = existing?.id || makeId('fuel');
      let consId = existing?.consumableLogId || '';

      if (metrics.solarLiter > 0) {
        consId = consId || makeId('cons');
        const existingConsIdx = (store.consumableStockLogs || []).findIndex(
          (c) => c.id === consId || c.fuelLogId === fuelId,
        );
        const nextCons: ConsumableStockLog = {
          id: existingConsIdx >= 0 ? store.consumableStockLogs[existingConsIdx].id : consId,
          ownerId: 'default',
          kategori: 'SOLAR',
          tanggal: p.tanggal,
          tipe: 'Keluar',
          jumlah: metrics.solarLiter,
          satuan: 'Liter',
          saldoSetelah: 0,
          referensiUnit: `${kodeUnit} (${metrics.jamJalan} jam)`,
          pic: p.operator.trim(),
          keterangan: `Pemakaian solar ${kodeUnit} HM ${metrics.hmAwal}–${metrics.hmAkhir}`,
          fuelLogId: fuelId,
          diisiOlehJabatan: existing?.diisiOlehJabatan || roleLabel,
        };
        consId = nextCons.id;
        if (existingConsIdx >= 0) {
          store.consumableStockLogs[existingConsIdx] = nextCons;
        } else {
          store.consumableStockLogs = [...(store.consumableStockLogs || []), nextCons];
        }
      } else if (consId) {
        store.consumableStockLogs = (store.consumableStockLogs || []).filter(
          (c) => c.id !== consId && c.fuelLogId !== fuelId,
        );
        consId = '';
      }

      const nextFuel: FuelUsageLog = {
        id: fuelId,
        ownerId: 'default',
        unitType: p.unitType,
        assetId: asset?.id || p.assetId || '',
        kodeUnit,
        namaUnit,
        tanggal: p.tanggal,
        ...metrics,
        operator: p.operator.trim(),
        keterangan: (p.keterangan || '').trim(),
        consumableLogId: consId || undefined,
        diisiOlehJabatan: existing?.diisiOlehJabatan || roleLabel,
      };

      if (existing) {
        store.fuelUsageLogs = (store.fuelUsageLogs || []).map((f) => (f.id === fuelId ? nextFuel : f));
      } else {
        store.fuelUsageLogs = [...(store.fuelUsageLogs || []), nextFuel];
      }

      store.consumableStockLogs = recalculateConsumableBalances(store.consumableStockLogs || []);
      sendWriteOk(res, store, role);
    },
  );

  app.delete(
    '/api/wms/fuel-usage/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.fuelUsageLogs || []).find((f) => f.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Catatan pemakaian solar tidak ditemukan.' });
        return;
      }
      store.fuelUsageLogs = (store.fuelUsageLogs || []).filter((f) => f.id !== target.id);
      store.consumableStockLogs = recalculateConsumableBalances(
        (store.consumableStockLogs || []).filter(
          (c) => c.id !== target.consumableLogId && c.fuelLogId !== target.id,
        ),
      );
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Kartu Stok Operasional (Solar, Plastik Wrapp, Pallet Bil, Pallet Ex Import) ---
  app.post(
    '/api/wms/consumables',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
      const p = req.body as {
        id?: string;
        kategori: ConsumableCategory;
        tanggal: string;
        tipe: 'Masuk' | 'Keluar';
        jumlah: number;
        referensiUnit?: string;
        pic: string;
        keterangan?: string;
      };

      if (!(p.kategori in CONSUMABLE_META)) {
        res.status(400).json({ error: 'Kategori barang operasional tidak valid.' });
        return;
      }
      if (p.tipe !== 'Masuk' && p.tipe !== 'Keluar') {
        res.status(400).json({ error: 'Tipe mutasi harus Masuk atau Keluar.' });
        return;
      }
      const jumlah = Math.round((Number(p.jumlah) || 0) * 100) / 100;
      if (!p.tanggal || !p.pic?.trim() || jumlah <= 0) {
        res.status(400).json({ error: 'Tanggal, PIC, dan jumlah (> 0) wajib diisi.' });
        return;
      }

      const existing = p.id
        ? (store.consumableStockLogs || []).find((c) => c.id === p.id)
        : undefined;
      const nextLog: ConsumableStockLog = {
        id: existing?.id || makeId('cons'),
        ownerId: 'default',
        kategori: p.kategori,
        tanggal: p.tanggal,
        tipe: p.tipe,
        jumlah,
        satuan: CONSUMABLE_META[p.kategori].satuan,
        saldoSetelah: 0,
        referensiUnit: (p.referensiUnit || '').trim(),
        pic: p.pic.trim(),
        keterangan: (p.keterangan || '').trim(),
        fuelLogId: existing?.fuelLogId,
        diisiOlehJabatan: existing?.diisiOlehJabatan || roleLabel,
      };

      if (existing) {
        store.consumableStockLogs = (store.consumableStockLogs || []).map((c) =>
          c.id === nextLog.id ? nextLog : c,
        );
      } else {
        store.consumableStockLogs = [...(store.consumableStockLogs || []), nextLog];
      }

      store.consumableStockLogs = recalculateConsumableBalances(store.consumableStockLogs);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/consumables/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.consumableStockLogs || []).find((c) => c.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Catatan kartu stok operasional tidak ditemukan.' });
        return;
      }
      if (target.fuelLogId) {
        store.fuelUsageLogs = (store.fuelUsageLogs || []).map((f) =>
          f.id === target.fuelLogId ? { ...f, consumableLogId: undefined } : f,
        );
      }
      store.consumableStockLogs = recalculateConsumableBalances(
        (store.consumableStockLogs || []).filter((c) => c.id !== target.id),
      );
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Stok Opname Barang (Kepala Gudang, Wakil Kepala, Admin, Kerani & Operator Forklift) ---
  app.post(
    '/api/wms/stock-opname',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'KERANI', 'FORKLIFT'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
      const p = req.body as {
        tanggalOpname?: string;
        petugas?: string;
        sesuaikanStok?: boolean;
        catatan?: string;
        items?: Array<{
          batchId: string;
          stokFisikZak: number;
          catatan?: string;
        }>;
      };

      const tanggalOpname = (p.tanggalOpname || '').trim();
      const petugas = (p.petugas || '').trim();
      const sesuaikanStok = Boolean(p.sesuaikanStok);
      const headerCatatan = (p.catatan || '').trim();
      const items = Array.isArray(p.items) ? p.items : [];

      if (!tanggalOpname || !petugas) {
        res.status(400).json({ error: 'Tanggal opname dan nama petugas wajib diisi.' });
        return;
      }
      if (items.length === 0) {
        res.status(400).json({ error: 'Pilih minimal 1 batch barang untuk disimpan hasil opnamenya.' });
        return;
      }

      if (!Array.isArray(store.stockOpnameLogs)) {
        store.stockOpnameLogs = [];
      }

      for (const item of items) {
        const batch = store.stockBatches.find((b) => b.id === item.batchId);
        if (!batch) {
          res.status(404).json({ error: `Batch stok (${item.batchId}) tidak ditemukan.` });
          return;
        }
        const rawFisik = Number(item.stokFisikZak);
        if (Number.isNaN(rawFisik) || rawFisik < 0) {
          res.status(400).json({
            error: `Stok fisik untuk ${batch.kodeSku} (${batch.lokasiKode}) tidak valid.`,
          });
          return;
        }
        const stokFisikZak = roundQty(rawFisik);
        const stokSistemZak = roundQty(batch.sisaZak);
        const selisihZak = roundQty(stokFisikZak - stokSistemZak);
        const selisihKg = roundQty(selisihZak * KG_PER_ZAK);
        const status: StockOpnameStatus =
          Math.abs(selisihZak) < 0.001 ? 'Sesuai' : selisihZak < 0 ? 'Kurang' : 'Lebih';

        if (sesuaikanStok && Math.abs(selisihZak) >= 0.001) {
          batch.sisaZak = stokFisikZak;
          batch.sisaKg = roundQty(stokFisikZak * KG_PER_ZAK);
          batch.status = stokFisikZak <= 0 ? 'Habis' : 'Tersedia';
        }

        store.stockOpnameLogs.push({
          id: makeId('opn'),
          ownerId: 'default',
          tanggalOpname,
          batchId: batch.id,
          kodeSku: batch.kodeSku,
          namaBarang: batch.namaBarang,
          lot: batch.lot,
          lokasiKode: batch.lokasiKode,
          jenis: batch.jenis,
          stokSistemZak,
          stokFisikZak,
          selisihZak,
          selisihKg,
          status,
          petugas,
          sesuaikanStok,
          catatan: (item.catatan || '').trim() || headerCatatan,
          diisiOlehJabatan: roleLabel,
        });
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/stock-opname/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.stockOpnameLogs || []).find((o) => o.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Riwayat stok opname tidak ditemukan.' });
        return;
      }
      store.stockOpnameLogs = (store.stockOpnameLogs || []).filter((o) => o.id !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Edit Jumlah Stok & Lokasi per Batch ---
  app.put(
    '/api/wms/stock-batches/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const batch = store.stockBatches.find((b) => b.id === req.params.id);
      if (!batch) {
        res.status(404).json({ error: 'Batch stok tidak ditemukan.' });
        return;
      }

      const p = req.body as {
        sisaZak?: number;
        sisaKg?: number;
        lokasiKode?: string;
        lokasiArea?: string;
        catatan?: string;
      };

      const nextLokasiRaw = (p.lokasiKode ?? batch.lokasiKode).trim().toUpperCase();
      if (!nextLokasiRaw) {
        res.status(400).json({ error: 'Kode lokasi tidak boleh kosong.' });
        return;
      }

      const rawKg = Number(p.sisaKg);
      const rawZak = Number(p.sisaZak);
      let nextSisaZak: number;
      let nextSisaKg: number;
      if (p.sisaZak !== undefined && !Number.isNaN(rawZak)) {
        if (rawZak < 0) {
          res.status(400).json({ error: 'Jumlah sisa stok tidak boleh kurang dari 0.' });
          return;
        }
        nextSisaZak = roundQty(rawZak);
        nextSisaKg =
          p.sisaKg !== undefined && !Number.isNaN(rawKg) && rawKg >= 0
            ? roundQty(rawKg)
            : roundQty(nextSisaZak * KG_PER_ZAK);
      } else if (p.sisaKg !== undefined && !Number.isNaN(rawKg)) {
        if (rawKg < 0) {
          res.status(400).json({ error: 'Berat sisa stok tidak boleh kurang dari 0.' });
          return;
        }
        nextSisaKg = roundQty(rawKg);
        nextSisaZak = roundQty(nextSisaKg / KG_PER_ZAK);
      } else {
        res.status(400).json({ error: 'Jumlah sisa stok tidak valid.' });
        return;
      }

      const targetLoc = store.locations.find(
        (l) => l.kodeArea.toUpperCase() === nextLokasiRaw,
      );
      const finalKodeArea = targetLoc ? targetLoc.kodeArea : nextLokasiRaw;
      const finalArea = targetLoc
        ? targetLoc.area
        : (p.lokasiArea ?? batch.lokasiArea ?? 'Lokasi Manual').trim() || 'Lokasi Manual';

      if (targetLoc && nextSisaZak > 0) {
        const usedOther = roundQty(
          store.stockBatches
            .filter(
              (b) =>
                b.id !== batch.id &&
                b.sisaZak > 0 &&
                b.status === 'Tersedia' &&
                b.lokasiKode.toUpperCase() === finalKodeArea.toUpperCase(),
            )
            .reduce((sum, b) => sum + b.sisaZak, 0),
        );
        if (roundQty(usedOther + nextSisaZak) > targetLoc.kapasitasMaksimalZak) {
          const free = roundQty(Math.max(0, targetLoc.kapasitasMaksimalZak - usedOther));
          res.status(400).json({
            error: `Kapasitas lokasi ${finalKodeArea} (${targetLoc.kapasitasMaksimalZak} zak) tidak mencukupi. Sisa kapasitas: ${free} zak.`,
          });
          return;
        }
      }

      batch.sisaZak = nextSisaZak;
      batch.sisaKg = nextSisaKg;
      batch.lokasiKode = finalKodeArea;
      batch.lokasiArea = finalArea;
      batch.status = nextSisaZak <= 0 ? 'Habis' : 'Tersedia';
      if (typeof p.catatan === 'string') {
        batch.catatan = p.catatan.trim();
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Over Stapel (Masuk Penagihan Bagian Bukit) ---
  app.post(
    '/api/wms/over-stapel',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
      const p = req.body as {
        id?: string;
        tanggal?: string;
        namaBarang?: string;
        jumlahZak?: number;
        catatan?: string;
      };

      const tanggal = (p.tanggal || '').trim();
      const namaBarang = (p.namaBarang || '').trim();
      const jumlahZak = roundQty(Number(p.jumlahZak) || 0);
      const catatan = (p.catatan || '').trim();

      if (!tanggal || !namaBarang || jumlahZak <= 0) {
        res.status(400).json({ error: 'Tanggal, Nama Barang, dan Jumlah Zak (> 0) wajib diisi.' });
        return;
      }

      if (!Array.isArray(store.overStapelLogs)) {
        store.overStapelLogs = [];
      }

      const existing = p.id ? store.overStapelLogs.find((o) => o.id === p.id) : undefined;
      const entry: OverStapelLog = {
        id: existing?.id || makeId('ost'),
        ownerId: 'default',
        tanggal,
        namaBarang,
        jumlahZak,
        catatan,
        diisiOlehJabatan: existing?.diisiOlehJabatan || roleLabel,
      };

      if (existing) {
        store.overStapelLogs = store.overStapelLogs.map((o) => (o.id === entry.id ? entry : o));
      } else {
        store.overStapelLogs.push(entry);
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/over-stapel/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.overStapelLogs || []).find((o) => o.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Data Over Stapel tidak ditemukan.' });
        return;
      }
      store.overStapelLogs = (store.overStapelLogs || []).filter((o) => o.id !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Retur Barang Customer ---
  app.post(
    '/api/wms/returns',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const roleLabel = ROLE_DEFINITIONS[req.auth!.role].label;
      const p = req.body as {
        id?: string;
        tanggalRetur?: string;
        namaCustomer?: string;
        noDo?: string;
        kodeSku?: string;
        namaBarang?: string;
        jumlahZak?: number;
        jumlahKg?: number;
        alasanRetur?: string;
        statusPenggantian?: ReturnReplacementStatus;
        tanggalDiganti?: string;
        catatan?: string;
      };

      const tanggalRetur = (p.tanggalRetur || '').trim();
      const namaCustomer = (p.namaCustomer || '').trim();
      const noDo = (p.noDo || '').trim();
      let kodeSku = (p.kodeSku || '').trim();
      const namaBarang = (p.namaBarang || '').trim();
      const rawZak = Number(p.jumlahZak) || 0;
      const rawKg = Number(p.jumlahKg) || 0;
      const jumlahZak = rawZak > 0 ? roundQty(rawZak) : rawKg > 0 ? roundQty(rawKg / KG_PER_ZAK) : 0;
      const jumlahKg = rawKg > 0 ? roundQty(rawKg) : roundQty(jumlahZak * KG_PER_ZAK);
      const alasanRetur = (p.alasanRetur || '').trim();
      const statusPenggantian: ReturnReplacementStatus =
        p.statusPenggantian === 'Sudah Diganti' ? 'Sudah Diganti' : 'Belum Diganti';
      const tanggalDiganti =
        statusPenggantian === 'Sudah Diganti' ? (p.tanggalDiganti || '').trim() : '';
      const catatan = (p.catatan || '').trim();

      if (!tanggalRetur || !namaCustomer || !namaBarang || jumlahZak <= 0) {
        res.status(400).json({
          error: 'Tanggal retur, nama customer, nama barang, dan jumlah (> 0) wajib diisi.',
        });
        return;
      }

      if (statusPenggantian === 'Sudah Diganti' && !tanggalDiganti) {
        res.status(400).json({
          error: 'Tanggal diganti wajib diisi jika status sudah diganti.',
        });
        return;
      }

      if (!kodeSku) {
        const matchedSku = store.skus.find(
          (s) => s.namaBarang.trim().toLowerCase() === namaBarang.toLowerCase(),
        );
        if (matchedSku) {
          kodeSku = matchedSku.kodeSku;
        }
      }

      if (!Array.isArray(store.customerReturns)) {
        store.customerReturns = [];
      }

      const existing = p.id ? store.customerReturns.find((r) => r.id === p.id) : undefined;
      if (p.id && !existing) {
        res.status(404).json({ error: 'Data retur barang tidak ditemukan.' });
        return;
      }

      const entry: CustomerReturnLog = {
        id: existing?.id || makeId('ret'),
        ownerId: 'default',
        tanggalRetur,
        namaCustomer,
        noDo,
        kodeSku,
        namaBarang,
        jumlahZak,
        jumlahKg,
        alasanRetur,
        statusPenggantian,
        tanggalDiganti,
        catatan,
        diisiOlehJabatan: existing?.diisiOlehJabatan || roleLabel,
      };

      if (existing) {
        store.customerReturns = store.customerReturns.map((r) => (r.id === entry.id ? entry : r));
      } else {
        store.customerReturns.push(entry);
      }

      ensureCustomerRegistered(store, namaCustomer, 'Manual');
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/returns/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.customerReturns || []).find((r) => r.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Data retur barang tidak ditemukan.' });
        return;
      }
      store.customerReturns = (store.customerReturns || []).filter((r) => r.id !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- KPI Karyawan Gudang (17 personel / 7 posisi) ---
  app.post(
    '/api/wms/kpi-employees',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      if (!Array.isArray(store.kpiEmployees)) {
        store.kpiEmployees = buildDefaultKpiEmployees('default');
      }

      const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : '';
      const nama = typeof req.body?.nama === 'string' ? req.body.nama.trim() : '';
      const posisi = req.body?.posisi;
      const aliasPencocokan =
        typeof req.body?.aliasPencocokan === 'string' ? req.body.aliasPencocokan.trim() : '';
      const aktif = typeof req.body?.aktif === 'boolean' ? req.body.aktif : true;
      const urutanRaw = Number(req.body?.urutan);
      const urutan = Number.isFinite(urutanRaw) && urutanRaw > 0 ? Math.round(urutanRaw) : store.kpiEmployees.length + 1;

      if (!nama || nama.length > 100) {
        res.status(400).json({ error: 'Nama personel wajib diisi (maksimal 100 karakter).' });
        return;
      }
      if (!isValidKpiPosition(posisi)) {
        res.status(400).json({ error: 'Posisi KPI tidak valid.' });
        return;
      }

      const existing = id ? store.kpiEmployees.find((e) => e.id === id) : undefined;
      const quotaRaw = req.body?.kuotaCutiTahunan;
      const quotaParsed =
        typeof quotaRaw === 'number' || (typeof quotaRaw === 'string' && quotaRaw.trim() !== '')
          ? Number(quotaRaw)
          : NaN;
      const kuotaCutiTahunan = Number.isFinite(quotaParsed)
        ? Math.max(0, Math.min(60, Math.round(quotaParsed)))
        : typeof existing?.kuotaCutiTahunan === 'number'
          ? existing.kuotaCutiTahunan
          : DEFAULT_ANNUAL_LEAVE_QUOTA;

      const entry: KpiEmployee = {
        id: existing ? existing.id : makeId('kpi_emp'),
        ownerId: 'default',
        nama,
        posisi,
        aliasPencocokan: aliasPencocokan.slice(0, 200),
        aktif,
        urutan,
        kuotaCutiTahunan,
      };

      if (existing) {
        store.kpiEmployees = store.kpiEmployees.map((e) => (e.id === entry.id ? entry : e));
        // Sinkronkan nama & posisi di evaluasi KPI dan riwayat cuti/ijin
        if (Array.isArray(store.kpiEvaluations)) {
          store.kpiEvaluations = store.kpiEvaluations.map((ev) =>
            ev.employeeId === entry.id
              ? { ...ev, employeeName: entry.nama, posisi: entry.posisi }
              : ev,
          );
        }
        if (Array.isArray(store.leaveRecords)) {
          store.leaveRecords = store.leaveRecords.map((lr) =>
            lr.employeeId === entry.id
              ? { ...lr, employeeName: entry.nama, posisi: entry.posisi }
              : lr,
          );
        }
      } else {
        store.kpiEmployees.push(entry);
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/kpi-employees/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.kpiEmployees || []).find((e) => e.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Data personel KPI tidak ditemukan.' });
        return;
      }
      store.kpiEmployees = (store.kpiEmployees || []).filter((e) => e.id !== target.id);
      store.kpiEvaluations = (store.kpiEvaluations || []).filter((ev) => ev.employeeId !== target.id);
      store.leaveRecords = (store.leaveRecords || []).filter((lr) => lr.employeeId !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.post(
    '/api/wms/kpi-evaluations',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      if (!Array.isArray(store.kpiEmployees)) {
        store.kpiEmployees = buildDefaultKpiEmployees('default');
      }
      if (!Array.isArray(store.kpiEvaluations)) {
        store.kpiEvaluations = [];
      }

      const rawList = Array.isArray(req.body?.evaluations) ? req.body.evaluations : [req.body];
      if (rawList.length === 0 || rawList.length > 50) {
        res.status(400).json({ error: 'Jumlah data penilaian KPI harus antara 1 sampai 50.' });
        return;
      }

      const roleLabel = ROLE_DEFINITIONS[req.auth!.role]?.label || req.auth!.role;
      const nowIso = new Date().toISOString();
      const monthlyRegex = /^\d{4}-(0[1-9]|1[0-2])$/;
      const dailyRegex = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

      const isValidKpiPeriode = (val: string): boolean => {
        if (monthlyRegex.test(val)) return true;
        if (!dailyRegex.test(val)) return false;
        const [y, m, d] = val.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
      };

      for (const item of rawList) {
        const periode = typeof item?.periode === 'string' ? item.periode.trim() : '';
        const employeeId = typeof item?.employeeId === 'string' ? item.employeeId.trim() : '';
        const rawMetrics = Array.isArray(item?.metrik) ? item.metrik : [];

        if (!isValidKpiPeriode(periode)) {
          res.status(400).json({ error: 'Format periode KPI wajib YYYY-MM-DD (harian) atau YYYY-MM (bulanan).' });
          return;
        }
        const employee = store.kpiEmployees.find((e) => e.id === employeeId);
        if (!employee) {
          res.status(404).json({ error: 'Personel KPI yang dinilai tidak ditemukan.' });
          return;
        }
        if (rawMetrics.length === 0 || rawMetrics.length > 20) {
          res.status(400).json({ error: 'Indikator KPI wajib diisi (maksimal 20 indikator).' });
          return;
        }

        const sanitizedMetrics: KpiMetricScore[] = rawMetrics.map((m: Record<string, unknown>, idx: number) => ({
          id: typeof m?.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 60) : `m_${idx + 1}`,
          label:
            typeof m?.label === 'string' && m.label.trim()
              ? m.label.trim().slice(0, 140)
              : `Indikator ${idx + 1}`,
          bobot: clampKpiNumber(m?.bobot, 0),
          skor: clampKpiNumber(m?.skor, 0),
          catatan: typeof m?.catatan === 'string' ? m.catatan.trim().slice(0, 300) : '',
          otomatis: Boolean(m?.otomatis),
          infoAktual: typeof m?.infoAktual === 'string' ? m.infoAktual.trim().slice(0, 200) : '',
        }));

        const totalBobot = sanitizedMetrics.reduce((s, m) => s + m.bobot, 0);
        if (totalBobot <= 0) {
          res.status(400).json({ error: 'Total bobot indikator KPI harus lebih dari 0.' });
          return;
        }

        const { skorAkhir, predikat } = computeKpiFinalScore(sanitizedMetrics);
        const currentEvals: KpiEvaluation[] = store.kpiEvaluations || [];
        const existing: KpiEvaluation | undefined = currentEvals.find(
          (ev) =>
            (typeof item?.id === 'string' && item.id.trim() && ev.id === item.id.trim()) ||
            (ev.periode === periode && ev.employeeId === employee.id),
        );

        const entry: KpiEvaluation = {
          id: existing ? existing.id : makeId('kpi_ev'),
          ownerId: 'default',
          periode,
          employeeId: employee.id,
          employeeName: employee.nama,
          posisi: employee.posisi,
          metrik: sanitizedMetrics,
          skorAkhir,
          predikat,
          catatanUmum: typeof item?.catatanUmum === 'string' ? item.catatanUmum.trim().slice(0, 500) : '',
          dinilaiOleh: roleLabel,
          updatedAt: nowIso,
        };

        if (existing) {
          store.kpiEvaluations = currentEvals.map((ev): KpiEvaluation =>
            ev.id === existing.id ? entry : ev,
          );
        } else {
          store.kpiEvaluations = [...currentEvals, entry];
        }
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/kpi-evaluations/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.kpiEvaluations || []).find((ev) => ev.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Data penilaian KPI tidak ditemukan.' });
        return;
      }
      store.kpiEvaluations = (store.kpiEvaluations || []).filter((ev) => ev.id !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Cuti, Sisa Cuti, Ijin Telat & Ijin Tidak Masuk ---
  app.post(
    '/api/wms/leave-quota',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      if (!Array.isArray(store.kpiEmployees)) {
        store.kpiEmployees = buildDefaultKpiEmployees('default');
      }
      const employeeId = typeof req.body?.employeeId === 'string' ? req.body.employeeId.trim() : '';
      const quotaNum = Number(req.body?.kuotaCutiTahunan);
      if (!Number.isFinite(quotaNum) || quotaNum < 0 || quotaNum > 60) {
        res.status(400).json({ error: 'Kuota cuti tahunan harus antara 0 sampai 60 hari.' });
        return;
      }
      const target = store.kpiEmployees.find((e) => e.id === employeeId);
      if (!target) {
        res.status(404).json({ error: 'Data karyawan tidak ditemukan.' });
        return;
      }
      const nextQuota = Math.round(quotaNum);
      store.kpiEmployees = store.kpiEmployees.map((e) =>
        e.id === target.id ? { ...e, kuotaCutiTahunan: nextQuota } : e,
      );
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.post(
    '/api/wms/leave-records',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      if (!Array.isArray(store.kpiEmployees)) {
        store.kpiEmployees = buildDefaultKpiEmployees('default');
      }
      if (!Array.isArray(store.leaveRecords)) {
        store.leaveRecords = [];
      }

      const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : '';
      const employeeId = typeof req.body?.employeeId === 'string' ? req.body.employeeId.trim() : '';
      const tipe = req.body?.tipe;
      const status = req.body?.status;
      const tanggalMulai =
        typeof req.body?.tanggalMulai === 'string' ? req.body.tanggalMulai.trim() : '';
      const rawSelesai =
        typeof req.body?.tanggalSelesai === 'string' && req.body.tanggalSelesai.trim()
          ? req.body.tanggalSelesai.trim()
          : tanggalMulai;
      const setengahHari = Boolean(req.body?.setengahHari);
      const alasan = typeof req.body?.alasan === 'string' ? req.body.alasan.trim().slice(0, 400) : '';

      const employee = store.kpiEmployees.find((e) => e.id === employeeId);
      if (!employee) {
        res.status(404).json({ error: 'Data karyawan tidak ditemukan.' });
        return;
      }
      if (typeof tipe !== 'string' || !(LEAVE_TYPE_LIST as string[]).includes(tipe)) {
        res.status(400).json({ error: 'Jenis cuti/ijin tidak valid.' });
        return;
      }
      if (typeof status !== 'string' || !(LEAVE_STATUS_LIST as string[]).includes(status)) {
        res.status(400).json({ error: 'Status persetujuan tidak valid.' });
        return;
      }
      if (!isValidIsoCalendarDate(tanggalMulai)) {
        res.status(400).json({ error: 'Tanggal mulai wajib format YYYY-MM-DD.' });
        return;
      }

      const isLate = tipe === 'IJIN_TELAT';
      const tanggalSelesai = isLate ? tanggalMulai : rawSelesai;
      if (!isValidIsoCalendarDate(tanggalSelesai)) {
        res.status(400).json({ error: 'Tanggal selesai wajib format YYYY-MM-DD.' });
        return;
      }
      if (tanggalSelesai < tanggalMulai) {
        res.status(400).json({ error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' });
        return;
      }

      let jumlahHari = 0;
      let menitTelat = 0;
      if (isLate) {
        const mt = Number(req.body?.menitTelat);
        if (!Number.isFinite(mt) || mt < 1 || mt > 600) {
          res.status(400).json({ error: 'Durasi ijin telat harus antara 1 sampai 600 menit.' });
          return;
        }
        menitTelat = Math.round(mt);
      } else if (setengahHari && tanggalMulai === tanggalSelesai) {
        jumlahHari = 0.5;
      } else {
        jumlahHari = computeInclusiveDaysServer(tanggalMulai, tanggalSelesai);
        if (jumlahHari <= 0 || jumlahHari > 60) {
          res.status(400).json({ error: 'Rentang hari cuti/ijin harus antara 1 sampai 60 hari.' });
          return;
        }
      }

      const roleLabel = ROLE_DEFINITIONS[req.auth!.role]?.label || req.auth!.role;
      const nowIso = new Date().toISOString();
      const existing = id ? store.leaveRecords.find((lr) => lr.id === id) : undefined;

      const entry: LeaveRecord = {
        id: existing ? existing.id : makeId('lv'),
        ownerId: 'default',
        employeeId: employee.id,
        employeeName: employee.nama,
        posisi: employee.posisi,
        tipe: tipe as LeaveType,
        tanggalMulai,
        tanggalSelesai,
        jumlahHari,
        menitTelat,
        alasan,
        status: status as LeaveStatus,
        dicatatOleh: roleLabel,
        updatedAt: nowIso,
      };

      if (existing) {
        store.leaveRecords = store.leaveRecords.map((lr) => (lr.id === entry.id ? entry : lr));
      } else {
        store.leaveRecords.push(entry);
      }

      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/leave-records/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.leaveRecords || []).find((lr) => lr.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Data cuti/ijin tidak ditemukan.' });
        return;
      }
      store.leaveRecords = (store.leaveRecords || []).filter((lr) => lr.id !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  // --- Jadwal Servis Berkala & Riwayat Perawatan Unit ---
  app.post(
    '/api/wms/maintenance-schedules',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      if (!Array.isArray(store.maintenanceSchedules)) store.maintenanceSchedules = [];

      const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : '';
      const assetId = typeof req.body?.assetId === 'string' ? req.body.assetId.trim() : '';
      const asset = store.inspectionAssets.find((a) => a.id === assetId);
      if (!asset || !(MAINTENANCE_UNIT_TYPES as string[]).includes(asset.kategori)) {
        res.status(400).json({ error: 'Unit (Forklift, Genset, atau Mesin Wrapp) tidak ditemukan.' });
        return;
      }

      const intervalHm = Math.max(0, Math.round(Number(req.body?.intervalHm) || 0));
      const intervalHari = Math.max(0, Math.round(Number(req.body?.intervalHari) || 0));
      if (intervalHm === 0 && intervalHari === 0) {
        res.status(400).json({ error: 'Minimal isi interval HM atau interval hari servis.' });
        return;
      }
      const hmServisTerakhir = Math.max(0, Math.round((Number(req.body?.hmServisTerakhir) || 0) * 100) / 100);
      const tanggalServisTerakhir =
        typeof req.body?.tanggalServisTerakhir === 'string' && isValidIsoCalendarDate(req.body.tanggalServisTerakhir.trim())
          ? req.body.tanggalServisTerakhir.trim()
          : new Date().toISOString().slice(0, 10);
      const catatan = typeof req.body?.catatan === 'string' ? req.body.catatan.trim().slice(0, 400) : '';

      const existing = store.maintenanceSchedules.find(
        (s) => (id && s.id === id) || s.assetId === asset.id,
      );
      const entry: MaintenanceSchedule = {
        id: existing ? existing.id : `mnt_sch_${asset.id}`,
        ownerId: 'default',
        assetId: asset.id,
        unitType: asset.kategori as MaintenanceUnitType,
        kodeUnit: asset.kodeUnit,
        namaUnit: asset.namaUnit,
        intervalHm,
        intervalHari,
        hmServisTerakhir,
        tanggalServisTerakhir,
        catatan,
        updatedAt: new Date().toISOString(),
      };

      if (existing) {
        store.maintenanceSchedules = store.maintenanceSchedules.map((s) =>
          s.id === entry.id ? entry : s,
        );
      } else {
        store.maintenanceSchedules.push(entry);
      }
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.delete(
    '/api/wms/maintenance-schedules/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.maintenanceSchedules || []).find((s) => s.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Jadwal servis unit tidak ditemukan.' });
        return;
      }
      store.maintenanceSchedules = (store.maintenanceSchedules || []).filter(
        (s) => s.id !== target.id,
      );
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  app.post(
    '/api/wms/maintenance-logs',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'FORKLIFT', 'KERANI'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      if (!Array.isArray(store.maintenanceLogs)) store.maintenanceLogs = [];
      if (!Array.isArray(store.maintenanceSchedules)) store.maintenanceSchedules = [];

      const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : '';
      const assetId = typeof req.body?.assetId === 'string' ? req.body.assetId.trim() : '';
      const asset = store.inspectionAssets.find((a) => a.id === assetId);
      if (!asset || !(MAINTENANCE_UNIT_TYPES as string[]).includes(asset.kategori)) {
        res.status(400).json({ error: 'Unit (Forklift, Genset, atau Mesin Wrapp) tidak ditemukan.' });
        return;
      }

      const role = req.auth!.role;
      if (role === 'FORKLIFT' && asset.kategori !== 'FORKLIFT' && asset.kategori !== 'GENSET') {
        res.status(403).json({ error: 'Operator Forklift hanya dapat mencatat perawatan Forklift/Genset.' });
        return;
      }
      if (role === 'KERANI' && asset.kategori !== 'MESIN_WRAPP') {
        res.status(403).json({ error: 'Kerani hanya dapat mencatat perawatan Mesin Wrapp.' });
        return;
      }

      const tanggal = typeof req.body?.tanggal === 'string' ? req.body.tanggal.trim() : '';
      if (!isValidIsoCalendarDate(tanggal)) {
        res.status(400).json({ error: 'Tanggal perawatan wajib format YYYY-MM-DD.' });
        return;
      }

      const jenis = req.body?.jenis;
      if (typeof jenis !== 'string' || !(MAINTENANCE_TYPE_LIST as string[]).includes(jenis)) {
        res.status(400).json({ error: 'Jenis perawatan tidak valid.' });
        return;
      }

      const hmSaatServis = Math.max(0, Math.round((Number(req.body?.hmSaatServis) || 0) * 100) / 100);
      const biaya = Math.max(0, Math.round(Number(req.body?.biaya) || 0));
      const vendorTeknisi =
        typeof req.body?.vendorTeknisi === 'string' ? req.body.vendorTeknisi.trim().slice(0, 120) : '';
      const deskripsi =
        typeof req.body?.deskripsi === 'string' ? req.body.deskripsi.trim().slice(0, 300) : '';
      if (!deskripsi) {
        res.status(400).json({ error: 'Deskripsi pekerjaan/servis wajib diisi.' });
        return;
      }
      const catatan = typeof req.body?.catatan === 'string' ? req.body.catatan.trim().slice(0, 400) : '';
      const perbaruiJadwal = Boolean(req.body?.perbaruiJadwal) || jenis === 'Servis Berkala';

      const roleLabel = ROLE_DEFINITIONS[role]?.label || role;
      const nowIso = new Date().toISOString();
      const existing = id ? store.maintenanceLogs.find((l) => l.id === id) : undefined;

      const entry: MaintenanceLog = {
        id: existing ? existing.id : makeId('mnt_log'),
        ownerId: 'default',
        assetId: asset.id,
        unitType: asset.kategori as MaintenanceUnitType,
        kodeUnit: asset.kodeUnit,
        namaUnit: asset.namaUnit,
        tanggal,
        jenis: jenis as MaintenanceType,
        hmSaatServis,
        biaya,
        vendorTeknisi,
        deskripsi,
        catatan,
        diisiOlehJabatan: existing?.diisiOlehJabatan || roleLabel,
        updatedAt: nowIso,
      };

      if (existing) {
        store.maintenanceLogs = store.maintenanceLogs.map((l) => (l.id === entry.id ? entry : l));
      } else {
        store.maintenanceLogs.push(entry);
      }

      if (perbaruiJadwal) {
        const sch = store.maintenanceSchedules.find((s) => s.assetId === asset.id);
        if (sch) {
          sch.tanggalServisTerakhir =
            tanggal >= (sch.tanggalServisTerakhir || '') ? tanggal : sch.tanggalServisTerakhir;
          if (hmSaatServis > 0) {
            sch.hmServisTerakhir = Math.max(sch.hmServisTerakhir || 0, hmSaatServis);
          }
          sch.updatedAt = nowIso;
        }
      }

      sendWriteOk(res, store, role);
    },
  );

  app.delete(
    '/api/wms/maintenance-logs/:id',
    requireAuth,
    requireRoles('KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const store = readStore();
      const target = (store.maintenanceLogs || []).find((l) => l.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Riwayat perawatan unit tidak ditemukan.' });
        return;
      }
      store.maintenanceLogs = (store.maintenanceLogs || []).filter((l) => l.id !== target.id);
      sendWriteOk(res, store, req.auth!.role);
    },
  );

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`WMS FIFO server listening on http://0.0.0.0:${port}`);
  });
}

void createServer();
