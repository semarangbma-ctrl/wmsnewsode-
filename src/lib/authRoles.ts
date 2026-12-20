import { InspectionCategory, MenuId, UserRole } from '../types/wms';

export interface RoleDefinition {
  role: UserRole;
  label: string;
  shortDesc: string;
  requiresPassword: boolean;
  allowedMenus: MenuId[];
  allowedInspectionCategories: InspectionCategory[];
}

export const ALL_MENUS: MenuId[] = [
  'dashboard',
  'stok-fifo',
  'kartu-stok-barang',
  'stok-opname',
  'barcode-center',
  'laporan-bulanan',
  'pemakaian-solar',
  'kartu-stok-operasional',
  'antrian-bongkar-muat',
  'jadwal-bongkar',
  'barang-masuk',
  'jadwal-muatan',
  'barang-keluar',
  'retur-barang',
  'rincian-transaksi',
  'over-stapel',
  'pembayaran',
  'master-sku',
  'master-lokasi',
  'master-lot',
  'master-customer',
  'cek-apar',
  'cek-forklift',
  'cek-genset',
  'cek-mesin-wrapp',
  'cek-bangunan',
  'cek-kebersihan',
  'kpi-karyawan',
  'cuti-ijin',
  'perawatan-unit',
  'audit-trail',
  'ganti-password',
];

export const ROLE_DEFINITIONS: Record<UserRole, RoleDefinition> = {
  KEPALA_GUDANG: {
    role: 'KEPALA_GUDANG',
    label: 'Kepala Gudang',
    shortDesc: 'Akses penuh ke seluruh menu operasional, stok, solar/perlengkapan, biaya, master data, dan inspeksi.',
    requiresPassword: true,
    allowedMenus: ALL_MENUS,
    allowedInspectionCategories: ['APAR', 'FORKLIFT', 'GENSET', 'MESIN_WRAPP', 'BANGUNAN', 'KEBERSIHAN'],
  },
  WAKIL_KEPALA: {
    role: 'WAKIL_KEPALA',
    label: 'Wakil Kepala',
    shortDesc: 'Hak akses penuh yang sama dengan Kepala Gudang ke seluruh menu operasional, stok, biaya, master data & inspeksi.',
    requiresPassword: true,
    allowedMenus: ALL_MENUS,
    allowedInspectionCategories: ['APAR', 'FORKLIFT', 'GENSET', 'MESIN_WRAPP', 'BANGUNAN', 'KEBERSIHAN'],
  },
  ADMIN: {
    role: 'ADMIN',
    label: 'Admin Gudang',
    shortDesc: 'Akses Ringkasan & Stok, Solar & Perlengkapan, Operasional Bongkar Muat, Transaksi & Biaya, dan Master Data.',
    requiresPassword: true,
    allowedMenus: [
      'dashboard',
      'stok-fifo',
      'kartu-stok-barang',
      'stok-opname',
      'barcode-center',
      'laporan-bulanan',
      'pemakaian-solar',
      'kartu-stok-operasional',
      'antrian-bongkar-muat',
      'jadwal-bongkar',
      'barang-masuk',
      'jadwal-muatan',
      'barang-keluar',
      'retur-barang',
      'rincian-transaksi',
      'over-stapel',
      'pembayaran',
      'master-sku',
      'master-lokasi',
      'master-lot',
      'master-customer',
      'kpi-karyawan',
      'cuti-ijin',
      'perawatan-unit',
      'ganti-password',
    ],
    allowedInspectionCategories: [],
  },
  FORKLIFT: {
    role: 'FORKLIFT',
    label: 'Operator Forklift',
    shortDesc: 'Kartu Stok Barang, Stok Opname, Cek Forklift, Cek Genset, Perawatan Unit, dan Antrian Bongkar Muat.',
    requiresPassword: false,
    allowedMenus: ['kartu-stok-barang', 'stok-opname', 'barcode-center', 'cek-forklift', 'cek-genset', 'perawatan-unit', 'antrian-bongkar-muat'],
    allowedInspectionCategories: ['FORKLIFT', 'GENSET'],
  },
  KERANI: {
    role: 'KERANI',
    label: 'Kerani',
    shortDesc: 'Kartu Stok Barang, Stok Opname, Cek Kelayakan Bangunan, Cek Mesin Wrapp, Perawatan Unit, dan Antrian Bongkar Muat.',
    requiresPassword: false,
    allowedMenus: ['kartu-stok-barang', 'stok-opname', 'barcode-center', 'cek-bangunan', 'cek-mesin-wrapp', 'perawatan-unit', 'antrian-bongkar-muat'],
    allowedInspectionCategories: ['BANGUNAN', 'MESIN_WRAPP'],
  },
  OB: {
    role: 'OB',
    label: 'OB (Kebersihan)',
    shortDesc: 'Menu Cek Kebersihan Semua Area.',
    requiresPassword: false,
    allowedMenus: ['cek-kebersihan', 'barcode-center'],
    allowedInspectionCategories: ['KEBERSIHAN'],
  },
  SATPAM: {
    role: 'SATPAM',
    label: 'Satpam',
    shortDesc: 'Cek APAR dan Antrian Bongkar Muat (Gerbang & Jam Masuk/Keluar).',
    requiresPassword: false,
    allowedMenus: ['cek-apar', 'antrian-bongkar-muat', 'barcode-center'],
    allowedInspectionCategories: ['APAR'],
  },
};

export const ROLE_LIST: RoleDefinition[] = [
  ROLE_DEFINITIONS.KEPALA_GUDANG,
  ROLE_DEFINITIONS.WAKIL_KEPALA,
  ROLE_DEFINITIONS.ADMIN,
  ROLE_DEFINITIONS.FORKLIFT,
  ROLE_DEFINITIONS.KERANI,
  ROLE_DEFINITIONS.OB,
  ROLE_DEFINITIONS.SATPAM,
];

export function isMenuAllowedForRole(role: UserRole, menu: MenuId): boolean {
  return ROLE_DEFINITIONS[role].allowedMenus.includes(menu);
}
