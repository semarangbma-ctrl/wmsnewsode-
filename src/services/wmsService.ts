import { allocateFifoStock, FifoAllocationItem, FifoRecommendResult } from '../lib/fifoEngine';
import {
  AuditLogEntry,
  ConsumableCategory,
  ConsumableStockLog,
  CustomerReturnLog,
  DockQueue,
  FuelUsageLog,
  InboundLog,
  InspectionAsset,
  InspectionCategory,
  InspectionLog,
  InspectionResultStatus,
  KpiEmployee,
  KpiEvaluation,
  KpiMetricScore,
  KpiPosition,
  LeaveRecord,
  LeaveStatus,
  LeaveType,
  LoadSchedule,
  MaintenanceLog,
  MaintenanceSchedule,
  MaintenanceType,
  MasterCustomer,
  MasterLocation,
  MasterSku,
  MenuId,
  OutboundLog,
  OverStapelLog,
  StockBatch,
  StockJenis,
  StockOpnameLog,
  TransactionDetail,
  UnloadSchedule,
  UserRole,
  WorkspaceDoc,
} from '../types/wms';

declare global {
  interface GoogleScriptRunBuilder {
    withSuccessHandler: (cb: (result: unknown) => void) => GoogleScriptRunBuilder;
    withFailureHandler: (cb: (err: Error) => void) => GoogleScriptRunBuilder;
    wmsDispatch?: (requestJson: string) => void;
  }

  interface Window {
    google?: {
      script?: {
        run?: GoogleScriptRunBuilder;
      };
    };
  }
}

export interface WmsDataset {
  workspace: WorkspaceDoc | null;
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
  stockOpnameLogs: StockOpnameLog[];
  overStapelLogs: OverStapelLog[];
  customerReturns?: CustomerReturnLog[];
  kpiEmployees?: KpiEmployee[];
  kpiEvaluations?: KpiEvaluation[];
  leaveRecords?: LeaveRecord[];
  auditLogs?: AuditLogEntry[];
  maintenanceSchedules?: MaintenanceSchedule[];
  maintenanceLogs?: MaintenanceLog[];
}

export interface AuthSession {
  token: string;
  role: UserRole;
  label: string;
  allowedMenus: MenuId[];
  canChangePassword: boolean;
  recoveryCode?: string;
}

export interface ProtectedRoleStatus {
  configured: boolean;
  viaEnv: boolean;
  needsSetup: boolean;
  hasRecoveryCode?: boolean;
}

export type ProtectedRole = 'KEPALA_GUDANG' | 'WAKIL_KEPALA' | 'ADMIN';

export interface AuthStatusResponse {
  protectedRoles: {
    KEPALA_GUDANG: ProtectedRoleStatus;
    WAKIL_KEPALA: ProtectedRoleStatus;
    ADMIN: ProtectedRoleStatus;
  };
}

// Token sesi disimpan murni di memori JavaScript (tidak di localStorage/sessionStorage)
let activeAuthToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let freshDatasetCache: { data: WmsDataset; expiresAt: number } | null = null;

function captureDatasetFromResponse(body: unknown): void {
  if (body && typeof body === 'object' && 'dataset' in body) {
    const ds = (body as { dataset?: WmsDataset }).dataset;
    if (ds && typeof ds === 'object' && Array.isArray(ds.stockBatches)) {
      freshDatasetCache = { data: ds, expiresAt: Date.now() + 8000 };
    }
  }
}

export function setAuthToken(token: string | null): void {
  activeAuthToken = token;
}

export function getAuthToken(): string | null {
  return activeAuthToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function isGoogleAppsScriptEnv(): boolean {
  return typeof window !== 'undefined' && typeof window.google?.script?.run?.wmsDispatch === 'function';
}

function invokeGas<T>(action: string, payload?: unknown): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const runner = window.google?.script?.run;
    if (!runner || typeof runner.wmsDispatch !== 'function') {
      reject(new Error('Lingkungan Google Apps Script tidak terdeteksi.'));
      return;
    }

    const requestJson = JSON.stringify({
      action,
      token: activeAuthToken || '',
      payload: payload ?? {},
    });

    runner
      .withSuccessHandler((raw) => {
        try {
          const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as T & {
            __error?: boolean;
            status?: number;
            error?: string;
          };
          if (parsed && parsed.__error) {
            if (parsed.status === 401 && activeAuthToken) {
              activeAuthToken = null;
              freshDatasetCache = null;
              unauthorizedHandler?.();
            }
            reject(new Error(parsed.error || 'Terjadi kesalahan pada Google Apps Script.'));
            return;
          }
          captureDatasetFromResponse(parsed);
          resolve(parsed);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Gagal membaca respons Google Apps Script.'));
        }
      })
      .withFailureHandler((err) => {
        reject(new Error(err?.message || 'Koneksi ke Google Apps Script gagal.'));
      })
      .wmsDispatch?.(requestJson);
  });
}

async function apiRequest<T>(
  url: string,
  options?: RequestInit,
  gasRoute?: { action: string; payload?: unknown },
): Promise<T> {
  if (isGoogleAppsScriptEnv() && gasRoute) {
    return invokeGas<T>(gasRoute.action, gasRoute.payload);
  }

  const headers = new Headers(options?.headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (activeAuthToken) {
    headers.set('Authorization', `Bearer ${activeAuthToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });
  const rawText = await res.text();
  let body = {} as T & { error?: string };
  if (rawText.trim()) {
    try {
      body = JSON.parse(rawText) as T & { error?: string };
    } catch {
      body = { error: rawText.trim() } as T & { error?: string };
    }
  }
  if (res.status === 401 && activeAuthToken) {
    activeAuthToken = null;
    freshDatasetCache = null;
    unauthorizedHandler?.();
  }
  if (!res.ok) {
    throw new Error(body.error || `Terjadi kesalahan pada server WMS (HTTP ${res.status}).`);
  }
  captureDatasetFromResponse(body);
  return body;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiRequest<AuthStatusResponse>('/api/auth/status', undefined, {
    action: 'auth:status',
  });
}

export async function loginWithRole(role: UserRole, password?: string): Promise<AuthSession> {
  const payload = { role, password };
  const res = await apiRequest<AuthSession>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'auth:login',
      payload,
    },
  );
  activeAuthToken = res.token;
  return res;
}

export async function setupRolePassword(
  role: ProtectedRole,
  password: string,
): Promise<AuthSession> {
  const payload = { role, password };
  const res = await apiRequest<AuthSession>(
    '/api/auth/setup',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'auth:setup',
      payload,
    },
  );
  activeAuthToken = res.token;
  return res;
}

export async function changeRolePassword(payload: {
  currentPassword?: string;
  newPassword: string;
  targetRole?: ProtectedRole;
}): Promise<void> {
  await apiRequest(
    '/api/auth/change-password',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'auth:changePassword',
      payload,
    },
  );
}

export async function generateRecoveryCode(payload: {
  currentPassword?: string;
  targetRole?: ProtectedRole;
}): Promise<{ recoveryCode: string }> {
  return apiRequest<{ recoveryCode: string }>(
    '/api/auth/recovery-code',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'auth:generateRecoveryCode',
      payload,
    },
  );
}

export async function forgotResetPassword(payload: {
  role: ProtectedRole;
  method: 'recovery_code' | 'kepala_gudang_auth';
  verificationCode: string;
  newPassword: string;
}): Promise<{ ok: boolean; newRecoveryCode?: string }> {
  return apiRequest<{ ok: boolean; newRecoveryCode?: string }>(
    '/api/auth/forgot-password',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'auth:forgotPassword',
      payload,
    },
  );
}

export async function logoutAuth(): Promise<void> {
  try {
    if (activeAuthToken) {
      await apiRequest(
        '/api/auth/logout',
        { method: 'POST' },
        { action: 'auth:logout' },
      );
    }
  } finally {
    activeAuthToken = null;
    freshDatasetCache = null;
  }
}

export async function loadAllWmsData(_uid = 'default', forceRefresh = false): Promise<WmsDataset> {
  if (!forceRefresh && freshDatasetCache && Date.now() < freshDatasetCache.expiresAt) {
    const cached = freshDatasetCache.data;
    freshDatasetCache = null;
    return cached;
  }
  freshDatasetCache = null;
  return apiRequest<WmsDataset>('/api/wms/state', undefined, {
    action: 'wms:state',
  });
}

export async function seedStandardWmsData(_uid = 'default'): Promise<void> {
  await loadAllWmsData();
}

// --- Master SKU CRUD ---
export async function saveSku(
  _uid: string,
  payload: Omit<MasterSku, 'id' | 'ownerId'>,
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/skus',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'sku:save',
      payload: body,
    },
  );
}

export async function removeSku(skuId: string): Promise<void> {
  await apiRequest(
    `/api/wms/skus/${encodeURIComponent(skuId)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'sku:delete',
      payload: { id: skuId },
    },
  );
}

// --- Master Lokasi CRUD ---
export async function saveLocation(
  _uid: string,
  payload: Omit<MasterLocation, 'id' | 'ownerId'>,
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/locations',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'location:save',
      payload: body,
    },
  );
}

export async function removeLocation(locationId: string): Promise<void> {
  await apiRequest(
    `/api/wms/locations/${encodeURIComponent(locationId)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'location:delete',
      payload: { id: locationId },
    },
  );
}

// --- Master Customer CRUD ---
export async function saveCustomer(
  _uid: string,
  payload: { namaCustomer: string; catatan?: string },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/customers',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'customer:save',
      payload: body,
    },
  );
}

export async function removeCustomer(customerId: string): Promise<void> {
  await apiRequest(
    `/api/wms/customers/${encodeURIComponent(customerId)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'customer:delete',
      payload: { id: customerId },
    },
  );
}

export async function syncCustomersFromOutbound(): Promise<void> {
  await apiRequest(
    '/api/wms/customers/sync',
    {
      method: 'POST',
    },
    {
      action: 'customer:sync',
    },
  );
}

// --- Jadwal Bongkar + Otomatis Masuk Antrian Bongkar Muat ---
export async function createUnloadScheduleWithQueue(
  _uid: string,
  payload: {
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
  },
): Promise<void> {
  await apiRequest(
    '/api/wms/unload-schedules',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'unload:create',
      payload,
    },
  );
}

export async function deleteUnloadScheduleWithQueue(schedule: UnloadSchedule): Promise<void> {
  await apiRequest(
    `/api/wms/unload-schedules/${encodeURIComponent(schedule.id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'unload:delete',
      payload: { id: schedule.id },
    },
  );
}

export async function processUnloadToInbound(
  _uid: string,
  schedule: UnloadSchedule,
  form: {
    tanggalMasuk: string;
    noTransaksiSage?: string;
    kodeSku?: string;
    namaBarang?: string;
    grade?: string;
    asalPemasok?: string;
    jumlahZak: number;
    lot: string;
    lokasiKode: string;
    lokasiArea: string;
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
  },
): Promise<void> {
  await apiRequest(
    `/api/wms/unload-schedules/${encodeURIComponent(schedule.id)}/process`,
    {
      method: 'POST',
      body: JSON.stringify(form),
    },
    {
      action: 'unload:process',
      payload: { id: schedule.id, ...form },
    },
  );
}

export async function createDirectInboundEntry(payload: {
  tanggalMasuk: string;
  noTransaksiSage: string;
  kodeSku: string;
  namaBarang?: string;
  grade?: string;
  asalPemasok?: string;
  noPoSuratJalan: string;
  lotItems: Array<{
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
}): Promise<void> {
  await apiRequest(
    '/api/wms/inbound-logs',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'inbound:create',
      payload,
    },
  );
}

export async function updateInboundLog(
  logId: string,
  payload: {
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
  },
): Promise<void> {
  await apiRequest(
    `/api/wms/inbound-logs/${encodeURIComponent(logId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    {
      action: 'inbound:update',
      payload: { id: logId, ...payload },
    },
  );
}

export async function updateInboundLogSage(
  logId: string,
  payload: { noTransaksiSage: string; catatan?: string },
): Promise<void> {
  await updateInboundLog(logId, payload);
}

export async function removeInboundLog(logId: string): Promise<void> {
  await apiRequest(
    `/api/wms/inbound-logs/${encodeURIComponent(logId)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'inbound:delete',
      payload: { id: logId },
    },
  );
}

export async function createDirectOutboundEntry(payload: {
  tanggalKeluar: string;
  noDo: string;
  kodeSku: string;
  namaBarang: string;
  namaCustomer: string;
  jenis: StockJenis;
  metodePengambilan: 'FIFO Otomatis' | 'Request Lokasi';
  allocations: FifoAllocationItem[];
  checker?: string;
  jamMulai?: string;
  jamSelesai?: string;
  transporter?: string;
  noMobil?: string;
  namaSopir?: string;
}): Promise<void> {
  await apiRequest(
    '/api/wms/outbound-logs',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'outbound:create',
      payload,
    },
  );
}

export async function updateOutboundLog(
  logId: string,
  payload: {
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
  },
): Promise<void> {
  await apiRequest(
    `/api/wms/outbound-logs/${encodeURIComponent(logId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    {
      action: 'outbound:update',
      payload: { id: logId, ...payload },
    },
  );
}

export async function removeOutboundLog(logId: string): Promise<void> {
  await apiRequest(
    `/api/wms/outbound-logs/${encodeURIComponent(logId)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'outbound:delete',
      payload: { id: logId },
    },
  );
}

// --- Jadwal Muatan + FIFO ---
export async function createLoadScheduleWithQueue(
  _uid: string,
  payload: {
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
  },
): Promise<void> {
  await apiRequest(
    '/api/wms/load-schedules',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'load:create',
      payload,
    },
  );
}

export async function deleteLoadScheduleWithQueue(schedule: LoadSchedule): Promise<void> {
  await apiRequest(
    `/api/wms/load-schedules/${encodeURIComponent(schedule.id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'load:delete',
      payload: { id: schedule.id },
    },
  );
}

export async function fetchFifoRecommendation(params: {
  batches: StockBatch[];
  kodeSku: string;
  requestedZak: number;
  mode: 'fifo' | 'manual';
  preferJenis?: StockJenis | 'Semua';
  includeRestrictedAreas?: boolean;
  manualOverrides?: Record<string, number>;
}): Promise<FifoRecommendResult> {
  try {
    return await apiRequest<FifoRecommendResult>(
      '/api/fifo/recommend',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      {
        action: 'fifo:recommend',
        payload: params,
      },
    );
  } catch {
    return allocateFifoStock(params);
  }
}

export async function processLoadWithFifo(
  _uid: string,
  schedule: LoadSchedule,
  allocations: FifoAllocationItem[],
  details: {
    tanggalKeluar: string;
    checker?: string;
    metodePengambilan: 'FIFO Otomatis' | 'Request Lokasi';
    noTransaksiSage?: string;
    jamMulai?: string;
    jamSelesai?: string;
    kerani?: string;
  },
): Promise<void> {
  const body = { allocations, ...details };
  await apiRequest(
    `/api/wms/load-schedules/${encodeURIComponent(schedule.id)}/process`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'load:process',
      payload: { id: schedule.id, ...body },
    },
  );
}

// --- Rincian Transaksi (Bukit / Alokasi / Tokoplas) ---
export async function saveTransactionDetail(
  payload: {
    tanggal: string;
    noTransaksiSage: string;
    noDo: string;
    kodeSku: string;
    namaBarang: string;
    jumlahZak: number;
    jamMulai: string;
    jamSelesai: string;
    kerani: string;
    jenis: StockJenis;
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/transaction-details',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'trx:save',
      payload: body,
    },
  );
}

export async function removeTransactionDetail(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/transaction-details/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'trx:delete',
      payload: { id },
    },
  );
}

// --- Edit Jumlah Stok Sesuai Lokasi ---
export async function updateStockBatch(
  batchId: string,
  payload: {
    sisaZak: number;
    sisaKg?: number;
    lokasiKode: string;
    lokasiArea?: string;
    catatan?: string;
  },
): Promise<void> {
  await apiRequest(
    `/api/wms/stock-batches/${encodeURIComponent(batchId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    {
      action: 'batch:update',
      payload: { id: batchId, ...payload },
    },
  );
}

// --- Over Stapel (Masuk Penagihan Bagian Bukit) ---
export async function saveOverStapelLog(
  payload: {
    tanggal: string;
    namaBarang: string;
    jumlahZak: number;
    catatan?: string;
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/over-stapel',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'overStapel:save',
      payload: body,
    },
  );
}

export async function removeOverStapelLog(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/over-stapel/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'overStapel:delete',
      payload: { id },
    },
  );
}

// --- Retur Barang Customer ---
export async function saveCustomerReturn(
  payload: {
    tanggalRetur: string;
    namaCustomer: string;
    noDo?: string;
    kodeSku?: string;
    namaBarang: string;
    jumlahZak: number;
    jumlahKg?: number;
    alasanRetur?: string;
    statusPenggantian: 'Belum Diganti' | 'Sudah Diganti';
    tanggalDiganti?: string;
    catatan?: string;
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/returns',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'return:save',
      payload: body,
    },
  );
}

export async function removeCustomerReturn(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/returns/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'return:delete',
      payload: { id },
    },
  );
}

// --- Antrian Bongkar Muat ---
export async function updateDockQueueGate(
  queue: DockQueue,
  payload: {
    tanggal: string;
    noMobil: string;
    namaSopir: string;
    jamMasuk: string;
    jamKeluar: string;
    petugasSatpam: string;
    status: 'Menunggu' | 'Proses' | 'Selesai';
  },
): Promise<void> {
  await apiRequest(
    `/api/wms/dock-queues/${encodeURIComponent(queue.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    {
      action: 'queue:update',
      payload: { id: queue.id, ...payload },
    },
  );
}

// --- Inspeksi Fasilitas & Kebersihan ---
export async function saveInspectionAsset(
  _uid: string,
  payload: {
    kategori: InspectionCategory;
    kodeUnit: string;
    namaUnit: string;
    lokasi: string;
    spesifikasi: string;
    tanggalKadaluarsa: string;
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/inspection-assets',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'inspection:saveAsset',
      payload: body,
    },
  );
}

export async function removeInspectionAsset(assetId: string): Promise<void> {
  await apiRequest(
    `/api/wms/inspection-assets/${encodeURIComponent(assetId)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'inspection:deleteAsset',
      payload: { id: assetId },
    },
  );
}

export async function recordInspectionCheck(
  _uid: string,
  asset: InspectionAsset,
  payload: {
    tanggalCek: string;
    petugas: string;
    hasilChecklist: string;
    statusKondisi: InspectionResultStatus;
    catatan: string;
  },
): Promise<void> {
  await apiRequest(
    `/api/wms/inspection-assets/${encodeURIComponent(asset.id)}/check`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'inspection:check',
      payload: { id: asset.id, ...payload },
    },
  );
}

// --- Pemakaian Solar & HM (Forklift & Genset) ---
export async function saveFuelUsageLog(
  payload: {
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
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/fuel-usage',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'fuel:save',
      payload: body,
    },
  );
}

export async function removeFuelUsageLog(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/fuel-usage/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'fuel:delete',
      payload: { id },
    },
  );
}

// --- Kartu Stok Operasional (Solar, Plastik Wrapp, Pallet Bil, Pallet Ex Import) ---
export async function saveConsumableStockLog(
  payload: {
    kategori: ConsumableCategory;
    tanggal: string;
    tipe: 'Masuk' | 'Keluar';
    jumlah: number;
    referensiUnit?: string;
    pic: string;
    keterangan?: string;
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/consumables',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'consumable:save',
      payload: body,
    },
  );
}

export async function removeConsumableStockLog(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/consumables/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'consumable:delete',
      payload: { id },
    },
  );
}

// --- Stok Opname Barang ---
export async function saveStockOpnameBatch(payload: {
  tanggalOpname: string;
  petugas: string;
  sesuaikanStok: boolean;
  catatan?: string;
  items: Array<{
    batchId: string;
    stokFisikZak: number;
    catatan?: string;
  }>;
}): Promise<void> {
  await apiRequest(
    '/api/wms/stock-opname',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'opname:save',
      payload,
    },
  );
}

export async function removeStockOpnameLog(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/stock-opname/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'opname:delete',
      payload: { id },
    },
  );
}

// --- KPI Karyawan Gudang ---
export async function saveKpiEmployee(
  payload: {
    nama: string;
    posisi: KpiPosition;
    aliasPencocokan?: string;
    aktif?: boolean;
    urutan?: number;
  },
  existingId?: string,
): Promise<void> {
  const body = { ...payload, id: existingId };
  await apiRequest(
    '/api/wms/kpi-employees',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    {
      action: 'kpiEmployee:save',
      payload: body,
    },
  );
}

export async function removeKpiEmployee(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/kpi-employees/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'kpiEmployee:delete',
      payload: { id },
    },
  );
}

export async function saveKpiEvaluation(payload: {
  id?: string;
  periode: string;
  employeeId: string;
  metrik: KpiMetricScore[];
  catatanUmum?: string;
}): Promise<void> {
  await apiRequest(
    '/api/wms/kpi-evaluations',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'kpiEvaluation:save',
      payload,
    },
  );
}

export async function saveKpiEvaluationBatch(
  evaluations: Array<{
    id?: string;
    periode: string;
    employeeId: string;
    metrik: KpiMetricScore[];
    catatanUmum?: string;
  }>,
): Promise<void> {
  await apiRequest(
    '/api/wms/kpi-evaluations',
    {
      method: 'POST',
      body: JSON.stringify({ evaluations }),
    },
    {
      action: 'kpiEvaluation:saveBatch',
      payload: { evaluations },
    },
  );
}

export async function removeKpiEvaluation(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/kpi-evaluations/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'kpiEvaluation:delete',
      payload: { id },
    },
  );
}

// --- Cuti, Sisa Cuti, Ijin Telat & Ijin Tidak Masuk ---
export async function saveLeaveRecord(payload: {
  id?: string;
  employeeId: string;
  tipe: LeaveType;
  tanggalMulai: string;
  tanggalSelesai?: string;
  setengahHari?: boolean;
  menitTelat?: number;
  alasan: string;
  status: LeaveStatus;
}): Promise<void> {
  await apiRequest(
    '/api/wms/leave-records',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'leaveRecord:save',
      payload,
    },
  );
}

export async function removeLeaveRecord(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/leave-records/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'leaveRecord:delete',
      payload: { id },
    },
  );
}

export async function updateEmployeeLeaveQuota(
  employeeId: string,
  kuotaCutiTahunan: number,
): Promise<void> {
  await apiRequest(
    '/api/wms/leave-quota',
    {
      method: 'POST',
      body: JSON.stringify({ employeeId, kuotaCutiTahunan }),
    },
    {
      action: 'leaveQuota:update',
      payload: { employeeId, kuotaCutiTahunan },
    },
  );
}

// --- Jadwal Servis Berkala & Riwayat Perawatan Unit ---
export async function saveMaintenanceSchedule(payload: {
  id?: string;
  assetId: string;
  intervalHm: number;
  intervalHari: number;
  hmServisTerakhir: number;
  tanggalServisTerakhir: string;
  catatan: string;
}): Promise<void> {
  await apiRequest(
    '/api/wms/maintenance-schedules',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'maintenanceSchedule:save',
      payload,
    },
  );
}

export async function removeMaintenanceSchedule(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/maintenance-schedules/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'maintenanceSchedule:delete',
      payload: { id },
    },
  );
}

export async function saveMaintenanceLog(payload: {
  id?: string;
  assetId: string;
  tanggal: string;
  jenis: MaintenanceType;
  hmSaatServis: number;
  biaya: number;
  vendorTeknisi: string;
  deskripsi: string;
  catatan: string;
  perbaruiJadwal?: boolean;
}): Promise<void> {
  await apiRequest(
    '/api/wms/maintenance-logs',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    {
      action: 'maintenanceLog:save',
      payload,
    },
  );
}

export async function removeMaintenanceLog(id: string): Promise<void> {
  await apiRequest(
    `/api/wms/maintenance-logs/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    {
      action: 'maintenanceLog:delete',
      payload: { id },
    },
  );
}



