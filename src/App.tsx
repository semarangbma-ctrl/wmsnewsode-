import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AuditTrailView } from './components/AuditTrailView';
import { BarcodeCenterView } from './components/BarcodeCenterView';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { ConsumableStockView } from './components/ConsumableStockView';
import { CustomerReturnView } from './components/CustomerReturnView';
import { DashboardView } from './components/DashboardView';
import { DockQueueView } from './components/DockQueueView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FuelUsageReportView } from './components/FuelUsageReportView';
import { GoodsStockCardView } from './components/GoodsStockCardView';
import { InboundLogsView } from './components/InboundLogsView';
import { InspectionModuleView } from './components/InspectionModuleView';
import { KpiView } from './components/KpiView';
import { LabelPrintModal } from './components/LabelPrintModal';
import { LeaveAttendanceView } from './components/LeaveAttendanceView';
import { LoadScheduleFifoView } from './components/LoadScheduleFifoView';
import { MaintenanceView } from './components/MaintenanceView';
import { MasterCustomerView } from './components/MasterCustomerView';
import { MasterLocationView } from './components/MasterLocationView';
import { MasterLotView } from './components/MasterLotView';
import { MasterSkuView } from './components/MasterSkuView';
import { MonthlyReportView } from './components/MonthlyReportView';
import { OutboundLogsView } from './components/OutboundLogsView';
import { OverStapelView } from './components/OverStapelView';
import { PasswordManagementView } from './components/PasswordManagementView';
import { PaymentView } from './components/PaymentView';
import { RoleLoginView } from './components/RoleLoginView';
import { MenuId, Sidebar } from './components/Sidebar';
import { StockFifoView } from './components/StockFifoView';
import { StockOpnameView } from './components/StockOpnameView';
import { TopBar } from './components/TopBar';
import { TransactionDetailView } from './components/TransactionDetailView';
import { UnloadScheduleView } from './components/UnloadScheduleView';
import { PrintableLabel } from './lib/barcodeUtils';
import { computeMaintenanceStatuses } from './lib/managerUtils';
import { generateWmsNotifications } from './lib/notifications';
import {
  AuthSession,
  loadAllWmsData,
  logoutAuth,
  setUnauthorizedHandler,
  WmsDataset,
} from './services/wmsService';

const MENU_META: Record<MenuId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard Operasional WMS',
    subtitle: 'Ringkasan stok gudang, denah semua lokasi A–H, dan daftar jadwal bongkar muat.',
  },
  'stok-fifo': {
    title: 'Manajemen Stok Sistem FIFO',
    subtitle: 'Urutan prioritas pengeluaran barang berdasarkan tanggal masuk tertua (1 zak = 25 kg).',
  },
  'kartu-stok-barang': {
    title: 'Kartu Stok Barang',
    subtitle: 'Riwayat mutasi masuk, keluar, dan saldo berjalan stok barang per SKU (1 zak = 25 kg).',
  },
  'stok-opname': {
    title: 'Stok Opname Barang',
    subtitle: 'Pencatatan hasil hitung fisik gudang, deteksi selisih, dan penyesuaian stok sistem.',
  },
  'barcode-center': {
    title: 'Barcode & QR Code WMS',
    subtitle: 'Scan cepat lokasi, batch FIFO, SKU, atau unit inspeksi serta cetak stiker label thermal & A4.',
  },
  'antrian-bongkar-muat': {
    title: 'Antrian Bongkar Muat & Pos Satpam',
    subtitle: 'Integrasi otomatis dari Jadwal Bongkar dan Jadwal Muat dengan jam masuk/keluar dan satpam.',
  },
  'jadwal-bongkar': {
    title: 'Jadwal Bongkar (Inbound)',
    subtitle: 'Penjadwalan kedatangan barang dari pemasok untuk diproses masuk ke stok FIFO.',
  },
  'barang-masuk': {
    title: 'Catatan Barang Masuk',
    subtitle: 'Riwayat penerimaan barang, no transaksi Sage, lot, timbangan, checker, dan lokasi penyimpanan.',
  },
  'jadwal-muatan': {
    title: 'Jadwal Muat',
    subtitle: 'Proses DO keluar dengan pemecahan lokasi pengambilan otomatis berdasarkan stok tertua.',
  },
  'barang-keluar': {
    title: 'Catatan Barang Keluar',
    subtitle: 'Riwayat pengeluaran barang per lokasi pengambilan, DO, customer, dan checker.',
  },
  'retur-barang': {
    title: 'Retur Barang Customer',
    subtitle: 'Catat barang retur dari customer beserta status penggantian dan tanggal penggantian.',
  },
  'rincian-transaksi': {
    title: 'Rincian Transaksi (Bukit, Alokasi & Tokoplas)',
    subtitle: 'Catatan tanggal, no transaksi Sage, no DO, barang, jumlah zak, jam mulai/selesai, lama waktu, dan kerani.',
  },
  'over-stapel': {
    title: 'Over Stapel Barang (Tagihan Bukit)',
    subtitle: 'Pencatatan kegiatan over stapel (tanggal, nama barang, jumlah zak) yang masuk rincian biaya bagian Bukit.',
  },
  pembayaran: {
    title: 'Pembayaran',
    subtitle: 'Rekap biaya rincian transaksi Bukit (termasuk Over Stapel), Alokasi, dan Tokoplas dikali Rp 130 per zak.',
  },
  'master-sku': {
    title: 'Master Data SKU Barang',
    subtitle: 'Kelola kode SKU, nama barang, grade, dan asal pemasok.',
  },
  'master-lokasi': {
    title: 'Master Lokasi Gudang',
    subtitle: 'Kelola kode area dan kapasitas maksimal zak (Gudang A–H, Perbaikan PB01–05, Karantina KR01–05).',
  },
  'master-lot': {
    title: 'Master Data Nomor Lot',
    subtitle: 'Daftar nomor lot otomatis dari seluruh catatan Barang Masuk beserta tanggal masuk, SKU, barang, dan No PO.',
  },
  'master-customer': {
    title: 'Master Data Nama Customer',
    subtitle: 'Daftar nama customer dari data Barang Keluar & input manual untuk mempermudah pembuatan Jadwal Muat.',
  },
  'cek-apar': {
    title: 'Inspeksi Unit APAR',
    subtitle: 'Pemeriksaan rutin tekanan, segel, selang, dan masa berlaku unit APAR.',
  },
  'cek-forklift': {
    title: 'Inspeksi Unit Forklift',
    subtitle: 'Pemeriksaan kelayakan rem, garpu, hidrolik, dan baterai/oli forklift.',
  },
  'cek-genset': {
    title: 'Inspeksi Unit Genset',
    subtitle: 'Pemeriksaan rutin BBM, oli mesin, radiator, aki, dan uji nyala genset.',
  },
  'cek-mesin-wrapp': {
    title: 'Inspeksi Unit Mesin Wrapp',
    subtitle: 'Pemeriksaan motor turntable, carriage stretch film, panel kontrol, dan tombol emergency stop.',
  },
  'cek-bangunan': {
    title: 'Cek Kelayakan Bangunan',
    subtitle: 'Inspeksi kondisi fisik atap, lantai, dinding, ventilasi, dan drainase Gudang A–H & Kantor.',
  },
  'cek-kebersihan': {
    title: 'Cek Kebersihan Semua Area',
    subtitle: 'Kontrol kebersihan lantai, kerapihan pallet, bebas hama, dan sanitasi area kerja.',
  },
  'laporan-bulanan': {
    title: 'Laporan & Rekap WMS',
    subtitle: 'Pusat laporan bulanan, rekap KPI karyawan, rekap cuti & ijin, dan seluruh export Excel sistem.',
  },
  'kpi-karyawan': {
    title: 'KPI Karyawan Gudang',
    subtitle: 'Penilaian harian 17 personel (7 posisi) sekali klik. Rekap & export tersedia di menu Laporan & Rekap.',
  },
  'cuti-ijin': {
    title: 'Cuti, Sisa Cuti & Ijin Karyawan',
    subtitle: 'Kelola cuti tahunan, sisa cuti, ijin telat, dan ijin tidak masuk. Rekap & export tersedia di menu Laporan & Rekap.',
  },
  'pemakaian-solar': {
    title: 'Laporan Pemakaian Solar & HM (Forklift & Genset)',
    subtitle: 'Analisa jam jalan (selisih HM), liter solar, L/jam, dan evaluasi efisiensi (Irit / Normal / Boros).',
  },
  'kartu-stok-operasional': {
    title: 'Kartu Stok Solar, Plastik Wrapp & Pallet',
    subtitle: 'Mutasi masuk, keluar, dan saldo aktual Solar, Plastik Wrapp, Pallet Bil, dan Pallet Ex Import.',
  },
  'perawatan-unit': {
    title: 'Jadwal Servis & Perawatan Unit',
    subtitle: 'Pengingat servis berkala berbasis Hour Meter (HM) & kalender serta riwayat biaya perbaikan unit.',
  },
  'audit-trail': {
    title: 'Audit Trail (Log Aktivitas)',
    subtitle: 'Rekam jejak otomatis penambahan, perubahan, proses jadwal, penyesuaian opname, dan penghapusan data.',
  },
  'ganti-password': {
    title: 'Ganti Password & Kode Pemulihan',
    subtitle: 'Kelola password akun Kepala Gudang, Wakil Kepala, dan Admin Gudang serta kode pemulihan.',
  },
};

const EMPTY_DATASET: WmsDataset = {
  workspace: null,
  skus: [],
  locations: [],
  customers: [],
  stockBatches: [],
  unloadSchedules: [],
  loadSchedules: [],
  dockQueues: [],
  inboundLogs: [],
  outboundLogs: [],
  transactionDetails: [],
  inspectionAssets: [],
  inspectionLogs: [],
  fuelUsageLogs: [],
  consumableStockLogs: [],
  stockOpnameLogs: [],
  overStapelLogs: [],
  customerReturns: [],
  kpiEmployees: [],
  kpiEvaluations: [],
  leaveRecords: [],
  auditLogs: [],
  maintenanceSchedules: [],
  maintenanceLogs: [],
};

const WORKSPACE_UID = 'default';

function WmsWorkspace() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [data, setData] = useState<WmsDataset>(EMPTY_DATASET);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string>('');
  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');
  const [stockAreaFilter, setStockAreaFilter] = useState<string>('Semua');
  const [fifoSearchPreset, setFifoSearchPreset] = useState<string>('');
  const [opnameSearchPreset, setOpnameSearchPreset] = useState<string>('');
  const [opnameTabPreset, setOpnameTabPreset] = useState<'input' | 'riwayat' | 'excel'>('input');
  const [inspectAssetPreset, setInspectAssetPreset] = useState<string>('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [globalPrintLabels, setGlobalPrintLabels] = useState<PrintableLabel[]>([]);
  const [globalPrintTitle, setGlobalPrintTitle] = useState('Pratinjau & Cetak Label');
  const [globalPrintOpen, setGlobalPrintOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      setData(EMPTY_DATASET);
      setLoadError('');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const reloadData = useCallback(async (forceRefresh = false) => {
    if (!session) return;
    setLoadingData(true);
    setLoadError('');
    try {
      const next = await loadAllWmsData(WORKSPACE_UID, forceRefresh);
      setData(next);
    } catch (err) {
      setLoadError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal memuat data operasional WMS dari server.',
      );
    } finally {
      setLoadingData(false);
    }
  }, [session]);

  useEffect(() => {
    if (session) {
      void reloadData(true);
    }
  }, [session, reloadData]);

  const allowedMenus = useMemo(() => session?.allowedMenus ?? [], [session]);

  const effectiveMenu: MenuId = useMemo(() => {
    if (!session || session.allowedMenus.length === 0) return 'dashboard';
    return session.allowedMenus.includes(activeMenu) ? activeMenu : session.allowedMenus[0];
  }, [session, activeMenu]);

  const canViewNotifications =
    session?.role === 'KEPALA_GUDANG' || session?.role === 'WAKIL_KEPALA';

  const notifications = useMemo(() => {
    if (!session || !canViewNotifications) return [];
    return generateWmsNotifications(data).filter((n) =>
      session.allowedMenus.includes(n.targetMenu as MenuId),
    );
  }, [data, session, canViewNotifications]);

  const counts = useMemo(
    () => ({
      activeQueue: data.dockQueues.filter((q) => q.status !== 'Selesai').length,
      pendingUnload: data.unloadSchedules.filter((u) => u.status !== 'Selesai').length,
      pendingLoad: data.loadSchedules.filter((l) => l.status !== 'Selesai').length,
      pendingReturns: (data.customerReturns || []).filter(
        (r) => r.statusPenggantian === 'Belum Diganti',
      ).length,
      pendingLeaves: (data.leaveRecords || []).filter((l) => l.status === 'Menunggu').length,
      pendingMaintenance: computeMaintenanceStatuses(
        data.inspectionAssets,
        data.maintenanceSchedules || [],
        data.fuelUsageLogs || [],
      ).filter((m) => m.status === 'Jatuh Tempo' || m.status === 'Segera Servis').length,
      aparCount: data.inspectionAssets.filter((a) => a.kategori === 'APAR').length,
      forkliftCount: data.inspectionAssets.filter((a) => a.kategori === 'FORKLIFT').length,
      gensetCount: data.inspectionAssets.filter((a) => a.kategori === 'GENSET').length,
      mesinWrappCount: data.inspectionAssets.filter((a) => a.kategori === 'MESIN_WRAPP').length,
      buildingCount: data.inspectionAssets.filter((a) => a.kategori === 'BANGUNAN').length,
      cleaningCount: data.inspectionAssets.filter((a) => a.kategori === 'KEBERSIHAN').length,
    }),
    [data],
  );

  const handleNavigate = (menu: MenuId, areaFilter?: string) => {
    if (!allowedMenus.includes(menu)) return;
    if (menu === 'stok-fifo' && areaFilter) {
      setStockAreaFilter(areaFilter);
    } else if (menu === 'stok-fifo') {
      setStockAreaFilter('Semua');
      setFifoSearchPreset('');
    }
    if (menu === 'stok-opname') {
      setOpnameSearchPreset('');
      setOpnameTabPreset('input');
    }
    setActiveMenu(menu);
  };

  const handleScanNavigate = (
    menu: MenuId,
    opts?: { search?: string; inspectAssetId?: string },
  ) => {
    if (!allowedMenus.includes(menu)) return;
    if (menu === 'stok-fifo') {
      setStockAreaFilter('Semua');
      setFifoSearchPreset(opts?.search ?? '');
    } else if (menu === 'stok-opname') {
      setOpnameSearchPreset(opts?.search ?? '');
    } else if (opts?.inspectAssetId) {
      setInspectAssetPreset(opts.inspectAssetId);
    }
    setActiveMenu(menu);
  };

  const canManageAdmin =
    session?.role === 'KEPALA_GUDANG' ||
    session?.role === 'WAKIL_KEPALA' ||
    session?.role === 'ADMIN';

  const handleAuthenticated = (nextSession: AuthSession) => {
    setData(EMPTY_DATASET);
    setLoadError('');
    setSession(nextSession);
    setActiveMenu(nextSession.allowedMenus[0] ?? 'dashboard');
  };

  const handleLogout = async () => {
    await logoutAuth();
    setSession(null);
    setData(EMPTY_DATASET);
    setLoadError('');
    setMobileMenuOpen(false);
  };

  if (!session) {
    return <RoleLoginView onAuthenticated={handleAuthenticated} />;
  }

  const meta = MENU_META[effectiveMenu];

  return (
    <div className="min-h-screen flex bg-transparent text-slate-900 overflow-x-hidden">
      <Sidebar
        activeMenu={effectiveMenu}
        allowedMenus={allowedMenus}
        roleLabel={session.label}
        onSelectMenu={(m) => handleNavigate(m)}
        counts={counts}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          title={meta.title}
          subtitle={meta.subtitle}
          roleLabel={session.label}
          canChangePassword={allowedMenus.includes('ganti-password')}
          onOpenChangePassword={() => handleNavigate('ganti-password')}
          onLogout={() => void handleLogout()}
          notifications={notifications}
          showNotifications={canViewNotifications}
          onNavigate={(m) => handleNavigate(m)}
          onRefresh={() => void reloadData(true)}
          isRefreshing={loadingData}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenScanner={() => setScannerOpen(true)}
        />

        <main className="flex-1 p-3 sm:p-5 lg:p-6 overflow-y-auto overflow-x-hidden">
          {loadError && !data.workspace ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-center space-y-3 max-w-lg mx-auto my-6">
              <div className="text-sm font-bold text-red-900">Gagal Memuat Data WMS</div>
              <p className="text-xs text-red-700">{loadError}</p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void reloadData(true)}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300"
                >
                  Coba Muat Ulang
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50"
                >
                  Ganti Jabatan
                </button>
              </div>
            </div>
          ) : loadingData && data.dockQueues.length === 0 && data.inspectionAssets.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Memuat data Sistem WMS dan Operasional...
            </div>
          ) : (
            <>
              {loadError && (
                <div className="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-xs text-red-800">
                  <span>{loadError}</span>
                  <button
                    type="button"
                    onClick={() => void reloadData(true)}
                    className="px-3 py-1 rounded-md bg-red-700 hover:bg-red-800 text-white font-semibold whitespace-nowrap"
                  >
                    Muat Ulang
                  </button>
                </div>
              )}
              {effectiveMenu === 'dashboard' && (
                <DashboardView
                  data={data}
                  allowedMenus={allowedMenus}
                  onNavigate={handleNavigate}
                />
              )}
              {effectiveMenu === 'stok-fifo' && (
                <StockFifoView
                  batches={data.stockBatches}
                  locations={data.locations}
                  initialAreaFilter={stockAreaFilter}
                  initialSearch={fifoSearchPreset}
                  canManage={canManageAdmin}
                  onReload={reloadData}
                  onOpenExcelCompare={
                    allowedMenus.includes('stok-opname')
                      ? () => {
                          setOpnameSearchPreset('');
                          setOpnameTabPreset('excel');
                          setActiveMenu('stok-opname');
                        }
                      : undefined
                  }
                />
              )}
              {effectiveMenu === 'kartu-stok-barang' && (
                <GoodsStockCardView
                  skus={data.skus}
                  batches={data.stockBatches}
                  inboundLogs={data.inboundLogs}
                  outboundLogs={data.outboundLogs}
                />
              )}
              {effectiveMenu === 'stok-opname' && (
                <StockOpnameView
                  batches={data.stockBatches}
                  opnameLogs={data.stockOpnameLogs || []}
                  locations={data.locations}
                  skus={data.skus}
                  initialSearch={opnameSearchPreset}
                  initialTab={opnameTabPreset}
                  canManage={
                    canManageAdmin ||
                    session.role === 'KERANI' ||
                    session.role === 'FORKLIFT'
                  }
                  canDelete={canManageAdmin}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'barcode-center' && (
                <BarcodeCenterView
                  locations={data.locations}
                  stockBatches={data.stockBatches}
                  skus={data.skus}
                  inspectionAssets={data.inspectionAssets}
                  allowedMenus={allowedMenus}
                  canPrintLabels={canManageAdmin}
                  onNavigate={handleScanNavigate}
                />
              )}
              {effectiveMenu === 'antrian-bongkar-muat' && (
                <DockQueueView
                  queues={data.dockQueues}
                  allowedMenus={allowedMenus}
                  onReload={reloadData}
                  onNavigate={(m) => handleNavigate(m)}
                />
              )}
              {effectiveMenu === 'jadwal-bongkar' && (
                <UnloadScheduleView
                  uid={WORKSPACE_UID}
                  schedules={data.unloadSchedules}
                  skus={data.skus}
                  locations={data.locations}
                  batches={data.stockBatches}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'barang-masuk' && (
                <InboundLogsView
                  logs={data.inboundLogs}
                  skus={data.skus}
                  locations={data.locations}
                  batches={data.stockBatches}
                  canManage={
                    session.role === 'KEPALA_GUDANG' ||
                    session.role === 'WAKIL_KEPALA' ||
                    session.role === 'ADMIN'
                  }
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'jadwal-muatan' && (
                <LoadScheduleFifoView
                  uid={WORKSPACE_UID}
                  schedules={data.loadSchedules}
                  skus={data.skus}
                  batches={data.stockBatches}
                  customers={data.customers || []}
                  outboundLogs={data.outboundLogs}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'barang-keluar' && (
                <OutboundLogsView
                  logs={data.outboundLogs}
                  skus={data.skus}
                  batches={data.stockBatches}
                  customers={data.customers || []}
                  canManage={
                    session.role === 'KEPALA_GUDANG' ||
                    session.role === 'WAKIL_KEPALA' ||
                    session.role === 'ADMIN'
                  }
                  onProcessOutbound={() => handleNavigate('jadwal-muatan')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'retur-barang' && (
                <CustomerReturnView
                  returns={data.customerReturns || []}
                  skus={data.skus}
                  customers={data.customers || []}
                  outboundLogs={data.outboundLogs}
                  canManage={
                    session.role === 'KEPALA_GUDANG' ||
                    session.role === 'WAKIL_KEPALA' ||
                    session.role === 'ADMIN'
                  }
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'rincian-transaksi' && (
                <TransactionDetailView
                  transactions={data.transactionDetails || []}
                  skus={data.skus}
                  canManage={
                    session.role === 'KEPALA_GUDANG' ||
                    session.role === 'WAKIL_KEPALA' ||
                    session.role === 'ADMIN'
                  }
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'over-stapel' && (
                <OverStapelView
                  logs={data.overStapelLogs || []}
                  skus={data.skus}
                  canManage={
                    session.role === 'KEPALA_GUDANG' ||
                    session.role === 'WAKIL_KEPALA' ||
                    session.role === 'ADMIN'
                  }
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'pembayaran' && (
                <PaymentView
                  transactions={data.transactionDetails || []}
                  overStapelLogs={data.overStapelLogs || []}
                />
              )}
              {effectiveMenu === 'master-sku' && (
                <MasterSkuView
                  uid={WORKSPACE_UID}
                  skus={data.skus}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'master-lokasi' && (
                <MasterLocationView
                  uid={WORKSPACE_UID}
                  locations={data.locations}
                  batches={data.stockBatches}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'master-lot' && (
                <MasterLotView inboundLogs={data.inboundLogs} />
              )}
              {effectiveMenu === 'master-customer' && (
                <MasterCustomerView
                  uid={WORKSPACE_UID}
                  customers={data.customers || []}
                  outboundLogs={data.outboundLogs}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cek-apar' && (
                <InspectionModuleView
                  uid={WORKSPACE_UID}
                  kategori="APAR"
                  assets={data.inspectionAssets}
                  logs={data.inspectionLogs}
                  autoOpenAssetId={inspectAssetPreset}
                  onAutoOpenHandled={() => setInspectAssetPreset('')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cek-forklift' && (
                <InspectionModuleView
                  uid={WORKSPACE_UID}
                  kategori="FORKLIFT"
                  assets={data.inspectionAssets}
                  logs={data.inspectionLogs}
                  fuelLogs={data.fuelUsageLogs || []}
                  autoOpenAssetId={inspectAssetPreset}
                  onAutoOpenHandled={() => setInspectAssetPreset('')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cek-genset' && (
                <InspectionModuleView
                  uid={WORKSPACE_UID}
                  kategori="GENSET"
                  assets={data.inspectionAssets}
                  logs={data.inspectionLogs}
                  fuelLogs={data.fuelUsageLogs || []}
                  autoOpenAssetId={inspectAssetPreset}
                  onAutoOpenHandled={() => setInspectAssetPreset('')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cek-mesin-wrapp' && (
                <InspectionModuleView
                  uid={WORKSPACE_UID}
                  kategori="MESIN_WRAPP"
                  assets={data.inspectionAssets}
                  logs={data.inspectionLogs}
                  autoOpenAssetId={inspectAssetPreset}
                  onAutoOpenHandled={() => setInspectAssetPreset('')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cek-bangunan' && (
                <InspectionModuleView
                  uid={WORKSPACE_UID}
                  kategori="BANGUNAN"
                  assets={data.inspectionAssets}
                  logs={data.inspectionLogs}
                  autoOpenAssetId={inspectAssetPreset}
                  onAutoOpenHandled={() => setInspectAssetPreset('')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cek-kebersihan' && (
                <InspectionModuleView
                  uid={WORKSPACE_UID}
                  kategori="KEBERSIHAN"
                  assets={data.inspectionAssets}
                  logs={data.inspectionLogs}
                  autoOpenAssetId={inspectAssetPreset}
                  onAutoOpenHandled={() => setInspectAssetPreset('')}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'pemakaian-solar' && (
                <FuelUsageReportView
                  logs={data.fuelUsageLogs || []}
                  assets={data.inspectionAssets}
                  consumableLogs={data.consumableStockLogs || []}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'kartu-stok-operasional' && (
                <ConsumableStockView
                  logs={data.consumableStockLogs || []}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'laporan-bulanan' && (
                <MonthlyReportView
                  data={data}
                  canManage={
                    session.role === 'KEPALA_GUDANG' || session.role === 'WAKIL_KEPALA'
                  }
                  evaluatorLabel={session.label}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'kpi-karyawan' && (
                <KpiView
                  data={data}
                  canManage={
                    session.role === 'KEPALA_GUDANG' || session.role === 'WAKIL_KEPALA'
                  }
                  evaluatorLabel={session.label}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'cuti-ijin' && (
                <LeaveAttendanceView
                  data={data}
                  canManage={
                    session.role === 'KEPALA_GUDANG' || session.role === 'WAKIL_KEPALA'
                  }
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'perawatan-unit' && (
                <MaintenanceView
                  assets={data.inspectionAssets}
                  schedules={data.maintenanceSchedules || []}
                  logs={data.maintenanceLogs || []}
                  fuelLogs={data.fuelUsageLogs || []}
                  canManageSchedule={canManageAdmin}
                  canDeleteLog={canManageAdmin}
                  onReload={reloadData}
                />
              )}
              {effectiveMenu === 'audit-trail' && (
                <AuditTrailView logs={data.auditLogs || []} />
              )}
              {effectiveMenu === 'ganti-password' && <PasswordManagementView session={session} />}
            </>
          )}
        </main>
      </div>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        dataset={{
          locations: data.locations,
          stockBatches: data.stockBatches,
          skus: data.skus,
          inspectionAssets: data.inspectionAssets,
        }}
        allowedMenus={allowedMenus}
        onNavigate={handleScanNavigate}
        onPrintLabel={
          canManageAdmin
            ? (labels, title) => {
                setGlobalPrintLabels(labels);
                setGlobalPrintTitle(title);
                setGlobalPrintOpen(true);
              }
            : undefined
        }
      />

      <LabelPrintModal
        open={globalPrintOpen}
        onClose={() => setGlobalPrintOpen(false)}
        labels={globalPrintLabels}
        title={globalPrintTitle}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WmsWorkspace />
    </ErrorBoundary>
  );
}

