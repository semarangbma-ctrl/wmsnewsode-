import React from 'react';
import {
  Award,
  Banknote,
  Boxes,
  Building2,
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarOff,
  ClipboardCheck,
  ClipboardList,
  Cog,
  FileSpreadsheet,
  Flame,
  Fuel,
  Hash,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  MapPin,
  PackageCheck,
  PackageMinus,
  PackagePlus,
  QrCode,
  ReceiptText,
  RotateCcw,
  Tag,
  Truck,
  Users,
  Warehouse,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { MenuId } from '../types/wms';

export type { MenuId };

interface NavGroup {
  label: string;
  accentClass: string;
  items: Array<{
    id: MenuId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    iconClass?: string;
    count?: number;
  }>;
}

interface SidebarProps {
  activeMenu: MenuId;
  allowedMenus: MenuId[];
  roleLabel: string;
  onSelectMenu: (menu: MenuId) => void;
  counts: {
    activeQueue: number;
    pendingUnload: number;
    pendingLoad: number;
    pendingReturns: number;
    pendingLeaves: number;
    pendingMaintenance: number;
    aparCount: number;
    forkliftCount: number;
    gensetCount: number;
    mesinWrappCount: number;
    buildingCount: number;
    cleaningCount: number;
  };
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeMenu,
  allowedMenus,
  roleLabel,
  onSelectMenu,
  counts,
  mobileOpen,
  onCloseMobile,
}) => {
  const groups: NavGroup[] = [
    {
      label: 'Ringkasan & Stok',
      accentClass: 'text-emerald-300/90',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, iconClass: 'text-emerald-300' },
        { id: 'stok-fifo', label: 'Manajemen Stok FIFO', icon: Boxes, iconClass: 'text-emerald-300' },
        { id: 'kartu-stok-barang', label: 'Kartu Stok Barang', icon: ClipboardList, iconClass: 'text-teal-300' },
        { id: 'stok-opname', label: 'Stok Opname Barang', icon: PackageCheck, iconClass: 'text-emerald-300' },
        { id: 'barcode-center', label: 'Barcode & QR', icon: QrCode, iconClass: 'text-sky-300' },
        { id: 'laporan-bulanan', label: 'Laporan & Rekap', icon: FileSpreadsheet, iconClass: 'text-indigo-300' },
        { id: 'kpi-karyawan', label: 'KPI Karyawan', icon: Award, iconClass: 'text-amber-300' },
        { id: 'cuti-ijin', label: 'Cuti & Ijin', icon: CalendarOff, iconClass: 'text-violet-300', count: counts.pendingLeaves },
      ],
    },
    {
      label: 'Solar & Perlengkapan',
      accentClass: 'text-amber-300/90',
      items: [
        { id: 'pemakaian-solar', label: 'Laporan Solar & HM', icon: Fuel, iconClass: 'text-amber-300' },
        { id: 'kartu-stok-operasional', label: 'Kartu Stok Operasional', icon: Layers, iconClass: 'text-amber-300' },
        { id: 'perawatan-unit', label: 'Jadwal Servis & Perawatan', icon: Wrench, iconClass: 'text-orange-300', count: counts.pendingMaintenance },
      ],
    },
    {
      label: 'Operasional Bongkar Muat',
      accentClass: 'text-sky-300/90',
      items: [
        { id: 'antrian-bongkar-muat', label: 'Antrian Bongkar Muat', icon: Truck, iconClass: 'text-sky-300', count: counts.activeQueue },
        { id: 'jadwal-bongkar', label: 'Jadwal Bongkar', icon: CalendarArrowDown, iconClass: 'text-sky-300', count: counts.pendingUnload },
        { id: 'barang-masuk', label: 'Barang Masuk', icon: PackagePlus, iconClass: 'text-emerald-300' },
        { id: 'jadwal-muatan', label: 'Jadwal Muat', icon: CalendarArrowUp, iconClass: 'text-amber-300', count: counts.pendingLoad },
        { id: 'barang-keluar', label: 'Barang Keluar', icon: PackageMinus, iconClass: 'text-sky-300' },
        { id: 'retur-barang', label: 'Retur Customer', icon: RotateCcw, iconClass: 'text-rose-300', count: counts.pendingReturns },
      ],
    },
    {
      label: 'Transaksi & Biaya',
      accentClass: 'text-teal-300/90',
      items: [
        { id: 'rincian-transaksi', label: 'Rincian Transaksi', icon: ReceiptText, iconClass: 'text-teal-300' },
        { id: 'over-stapel', label: 'Over Stapel', icon: Layers, iconClass: 'text-teal-300' },
        { id: 'pembayaran', label: 'Pembayaran', icon: Banknote, iconClass: 'text-emerald-300' },
      ],
    },
    {
      label: 'Master Data',
      accentClass: 'text-violet-300/90',
      items: [
        { id: 'master-sku', label: 'Master SKU', icon: Tag, iconClass: 'text-violet-300' },
        { id: 'master-lokasi', label: 'Master Lokasi', icon: MapPin, iconClass: 'text-violet-300' },
        { id: 'master-lot', label: 'Master Lot', icon: Hash, iconClass: 'text-violet-300' },
        { id: 'master-customer', label: 'Master Customer', icon: Users, iconClass: 'text-indigo-300' },
      ],
    },
    {
      label: 'Inspeksi & Kebersihan',
      accentClass: 'text-rose-300/90',
      items: [
        { id: 'cek-apar', label: 'Cek APAR', icon: Flame, iconClass: 'text-rose-300', count: counts.aparCount },
        { id: 'cek-forklift', label: 'Cek Forklift', icon: Wrench, iconClass: 'text-orange-300', count: counts.forkliftCount },
        { id: 'cek-genset', label: 'Cek Genset', icon: Zap, iconClass: 'text-amber-300', count: counts.gensetCount },
        { id: 'cek-mesin-wrapp', label: 'Cek Mesin Wrapp', icon: Cog, iconClass: 'text-sky-300', count: counts.mesinWrappCount },
        { id: 'cek-bangunan', label: 'Kelayakan Bangunan', icon: Building2, iconClass: 'text-teal-300', count: counts.buildingCount },
        { id: 'cek-kebersihan', label: 'Cek Kebersihan', icon: ClipboardCheck, iconClass: 'text-emerald-300', count: counts.cleaningCount },
      ],
    },
    {
      label: 'Akun & Keamanan',
      accentClass: 'text-amber-200/90',
      items: [
        { id: 'audit-trail', label: 'Audit Trail (Log)', icon: History, iconClass: 'text-indigo-300' },
        { id: 'ganti-password', label: 'Ganti Password', icon: KeyRound, iconClass: 'text-amber-300' },
      ],
    },
  ];

  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => allowedMenus.includes(item.id)),
    }))
    .filter((group) => group.items.length > 0);

  const handleNav = (id: MenuId) => {
    onSelectMenu(id);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 shrink-0 bg-gradient-to-b from-[#0F3D24] via-[#0D3520] to-[#082415] text-emerald-50 flex flex-col border-r border-emerald-950/90 shadow-lg lg:shadow-none transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-emerald-700/40 bg-[#0F3D24]/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-[#0F3D24] flex items-center justify-center shrink-0 shadow-sm">
              <Warehouse className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-base text-white truncate tracking-tight">Sistem WMS</div>
              <div className="text-[11px] text-amber-300 font-medium truncate">dan Operasional</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-md text-emerald-200 hover:bg-emerald-800"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.label}>
              <div className={`px-2.5 mb-1.5 text-[11px] font-semibold tracking-wide ${group.accentClass}`}>
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeMenu === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleNav(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm transition-all ${
                          isActive
                            ? 'bg-gradient-to-r from-amber-400 to-amber-300 text-[#0F3D24] font-semibold shadow-sm'
                            : 'text-emerald-50/90 hover:bg-white/10 hover:text-white font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-[#0F3D24]' : (item.iconClass || 'text-amber-300/90')
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {typeof item.count === 'number' && item.count > 0 && (
                          <span
                            className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${
                              isActive ? 'text-[#0F3D24]' : 'text-amber-300'
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="px-4 py-3 border-t border-emerald-700/40 bg-[#061C10]/80 text-[11px] text-emerald-100">
          <div className="font-semibold text-amber-300 truncate">Jabatan: {roleLabel}</div>
          <div className="text-emerald-200/75 mt-0.5">Gudang Utama · 1 Zak = 25 Kg</div>
        </div>
      </aside>
    </>
  );
};

