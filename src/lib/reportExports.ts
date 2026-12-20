import { formatDateShort, formatMonthShort } from './dateUtils';
import {
  BillingReportSection,
  exportBillingReportExcel,
  exportExcelWorkbook,
  exportSingleSheetMultiTableExcel,
  SingleSheetTableBlock,
} from './excelExport';
import { sortBatchesFifo } from './fifoEngine';
import { formatLotForExcel, roundQty } from './lotUtils';
import {
  recalculateConsumableBalances,
  summarizeFuelByUnit,
} from './operationalUtils';
import {
  computeAgeDays,
  computeMaintenanceStatuses,
  getAgingBucket,
} from './managerUtils';
import { WmsDataset } from '../services/wmsService';
import {
  CONSUMABLE_META,
  ConsumableCategory,
  InspectionCategory,
  KG_PER_ZAK,
  StockJenis,
  TARIF_PEMBAYARAN_PER_ZAK,
} from '../types/wms';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function periodFilter(dateStr: string | undefined, month?: string): boolean {
  if (!month) return true;
  return Boolean(dateStr && dateStr.startsWith(month));
}

function periodTag(month?: string): string {
  return month || `semua-${todayIso()}`;
}

function periodSubtitle(month?: string): string {
  return month ? `Periode: ${formatMonthShort(month)}` : 'Periode: Semua Data';
}

export async function exportStokFifoExcel(data: WmsDataset): Promise<void> {
  const activeBatches = sortBatchesFifo(data.stockBatches.filter((b) => b.sisaZak > 0));
  const totalZak = roundQty(activeBatches.reduce((s, b) => s + b.sisaZak, 0));
  const totalKg = roundQty(activeBatches.reduce((s, b) => s + b.sisaKg, 0));

  await exportExcelWorkbook(`stok-fifo-${todayIso()}.xlsx`, [
    {
      sheetName: 'Stok Aktif FIFO',
      title: 'Laporan Stok Aktif Gudang (Urutan FIFO)',
      subtitle: `Tanggal Unduh: ${formatDateShort(todayIso())} · Total Batch Aktif: ${activeBatches.length}`,
      tableName: 'TblStokFifo',
      columns: [
        { header: 'Prioritas', width: 10, align: 'center' },
        { header: 'Tgl Masuk', width: 13, align: 'center' },
        { header: 'No Transaksi Sage', width: 18 },
        { header: 'Nomor Lot', width: 20 },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 28 },
        { header: 'Jenis', width: 12, align: 'center' },
        { header: 'Lokasi', width: 11, align: 'center' },
        { header: 'Sisa Zak', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Sisa Kg', width: 14, align: 'right', numFmt: '#,##0.##' },
      ],
      rows: activeBatches.map((b, i) => [
        i + 1,
        b.tanggalMasuk,
        b.noTransaksiSage || '-',
        formatLotForExcel(b.lot, b.lotDetails),
        b.kodeSku,
        b.namaBarang,
        b.jenis,
        b.lokasiKode,
        roundQty(b.sisaZak),
        roundQty(b.sisaKg),
      ]),
      totalsRow: ['TOTAL', '', '', '', '', '', '', '', totalZak, totalKg],
    },
  ]);
}

export async function exportKartuStokBarangExcel(data: WmsDataset, month?: string): Promise<void> {
  const events: Array<{
    tanggal: string;
    kodeSku: string;
    namaBarang: string;
    tipe: 'Masuk' | 'Keluar';
    referensi: string;
    lot: string;
    masukZak: number;
    keluarZak: number;
    lokasi: string;
    checker: string;
  }> = [];

  for (const l of data.inboundLogs) {
    if (!periodFilter(l.tanggalMasuk, month)) continue;
    events.push({
      tanggal: l.tanggalMasuk,
      kodeSku: l.kodeSku,
      namaBarang: l.namaBarang,
      tipe: 'Masuk',
      referensi: l.noTransaksiSage || l.noPoSuratJalan || '-',
      lot: formatLotForExcel(l.lot, l.lotDetails),
      masukZak: l.jumlahZak,
      keluarZak: 0,
      lokasi: l.lokasi || '-',
      checker: l.checker || '-',
    });
  }
  for (const l of data.outboundLogs) {
    if (!periodFilter(l.tanggalKeluar, month)) continue;
    events.push({
      tanggal: l.tanggalKeluar,
      kodeSku: l.kodeSku,
      namaBarang: l.namaBarang,
      tipe: 'Keluar',
      referensi: l.noDo || '-',
      lot: formatLotForExcel(l.lot, l.lotDetails),
      masukZak: 0,
      keluarZak: l.jumlahZak,
      lokasi: l.lokasi || '-',
      checker: l.checker || '-',
    });
  }
  events.sort((a, b) => a.tanggal.localeCompare(b.tanggal));

  const totalMasuk = roundQty(events.reduce((s, e) => s + e.masukZak, 0));
  const totalKeluar = roundQty(events.reduce((s, e) => s + e.keluarZak, 0));

  await exportExcelWorkbook(`kartu-stok-barang-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Kartu Stok Barang',
      title: 'Kartu Stok Mutasi Barang per SKU',
      subtitle: periodSubtitle(month),
      tableName: 'TblKartuStokBarang',
      columns: [
        { header: 'Tanggal', width: 13, align: 'center' },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 28 },
        { header: 'Tipe', width: 10, align: 'center' },
        { header: 'Referensi', width: 18 },
        { header: 'Lot', width: 20 },
        { header: 'Masuk (Zak)', width: 13, align: 'right', numFmt: '#,##0.##' },
        { header: 'Keluar (Zak)', width: 13, align: 'right', numFmt: '#,##0.##' },
        { header: 'Lokasi', width: 18 },
        { header: 'Checker', width: 16 },
      ],
      rows: events.map((e) => [
        e.tanggal,
        e.kodeSku,
        e.namaBarang,
        e.tipe,
        e.referensi,
        e.lot,
        roundQty(e.masukZak),
        roundQty(e.keluarZak),
        e.lokasi,
        e.checker,
      ]),
      totalsRow: ['TOTAL', '', '', '', '', '', totalMasuk, totalKeluar, '', ''],
    },
  ]);
}

export async function exportStokOpnameExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = (data.stockOpnameLogs || []).filter((o) => periodFilter(o.tanggalOpname, month));
  await exportExcelWorkbook(`stok-opname-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Riwayat Stok Opname',
      title: 'Laporan Riwayat Stok Opname Barang',
      subtitle: periodSubtitle(month),
      tableName: 'TblStokOpname',
      columns: [
        { header: 'Tanggal', width: 13, align: 'center' },
        { header: 'Lokasi', width: 11, align: 'center' },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 26 },
        { header: 'Nomor Lot', width: 18 },
        { header: 'Stok Sistem', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Stok Fisik', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Selisih Zak', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Status', width: 13, align: 'center' },
        { header: 'Petugas', width: 18 },
        { header: 'Catatan', width: 26 },
      ],
      rows: logs.map((o) => [
        o.tanggalOpname,
        o.lokasiKode,
        o.kodeSku,
        o.namaBarang,
        formatLotForExcel(o.lot),
        roundQty(o.stokSistemZak),
        roundQty(o.stokFisikZak),
        roundQty(o.selisihZak),
        o.status,
        o.petugas,
        o.catatan || '-',
      ]),
    },
  ]);
}

export async function exportInboundExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = data.inboundLogs.filter((l) => periodFilter(l.tanggalMasuk, month));
  const totalZak = roundQty(logs.reduce((s, l) => s + l.jumlahZak, 0));
  const totalKg = roundQty(logs.reduce((s, l) => s + l.jumlahKg, 0));

  await exportExcelWorkbook(`barang-masuk-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Barang Masuk',
      title: 'Laporan Barang Masuk (Inbound)',
      subtitle: periodSubtitle(month),
      tableName: 'TblBarangMasuk',
      columns: [
        { header: 'Tanggal Masuk', width: 13, align: 'center' },
        { header: 'No Transaksi Sage', width: 18 },
        { header: 'No PO / SJ', width: 18 },
        { header: 'Pemasok', width: 22 },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 26 },
        { header: 'Lot', width: 18 },
        { header: 'Jenis', width: 11, align: 'center' },
        { header: 'Zak', width: 10, align: 'right', numFmt: '#,##0.##' },
        { header: 'Kg', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Timbangan', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Lokasi', width: 18 },
        { header: 'Checker', width: 16 },
      ],
      rows: logs.map((l) => [
        l.tanggalMasuk,
        l.noTransaksiSage || '-',
        l.noPoSuratJalan || '-',
        l.asalPemasok || '-',
        l.kodeSku,
        l.namaBarang,
        formatLotForExcel(l.lot, l.lotDetails),
        l.jenis,
        roundQty(l.jumlahZak),
        roundQty(l.jumlahKg),
        roundQty(l.timbangan || 0),
        l.lokasi || '-',
        l.checker || '-',
      ]),
      totalsRow: ['TOTAL', '', '', '', '', '', '', '', totalZak, totalKg, '', '', ''],
    },
  ]);
}

export async function exportOutboundExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = data.outboundLogs.filter((l) => periodFilter(l.tanggalKeluar, month));
  const totalZak = roundQty(logs.reduce((s, l) => s + l.jumlahZak, 0));
  const totalKg = roundQty(logs.reduce((s, l) => s + l.jumlahKg, 0));

  await exportExcelWorkbook(`barang-keluar-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Barang Keluar',
      title: 'Laporan Barang Keluar (Outbound)',
      subtitle: periodSubtitle(month),
      tableName: 'TblBarangKeluar',
      columns: [
        { header: 'Tanggal Keluar', width: 13, align: 'center' },
        { header: 'No DO', width: 16 },
        { header: 'Customer', width: 24 },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 26 },
        { header: 'Lot', width: 18 },
        { header: 'Jenis', width: 11, align: 'center' },
        { header: 'Zak', width: 10, align: 'right', numFmt: '#,##0.##' },
        { header: 'Kg', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Lokasi Ambil', width: 18 },
        { header: 'Checker', width: 16 },
      ],
      rows: logs.map((l) => [
        l.tanggalKeluar,
        l.noDo || '-',
        l.namaCustomer || '-',
        l.kodeSku,
        l.namaBarang,
        formatLotForExcel(l.lot, l.lotDetails),
        l.jenis,
        roundQty(l.jumlahZak),
        roundQty(l.jumlahKg),
        l.lokasi || '-',
        l.checker || '-',
      ]),
      totalsRow: ['TOTAL', '', '', '', '', '', '', totalZak, totalKg, '', ''],
    },
  ]);
}

export async function exportCustomerReturnsExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = (data.customerReturns || []).filter((r) => periodFilter(r.tanggalRetur, month));
  await exportExcelWorkbook(`retur-customer-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Retur Customer',
      title: 'Laporan Retur Barang Customer',
      subtitle: periodSubtitle(month),
      tableName: 'TblReturCustomer',
      columns: [
        { header: 'Tgl Retur', width: 13, align: 'center' },
        { header: 'Customer', width: 24 },
        { header: 'No DO', width: 16 },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 26 },
        { header: 'Zak', width: 10, align: 'right', numFmt: '#,##0.##' },
        { header: 'Kg', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Alasan Retur', width: 26 },
        { header: 'Status', width: 15, align: 'center' },
        { header: 'Tgl Diganti', width: 13, align: 'center' },
      ],
      rows: logs.map((r) => [
        r.tanggalRetur,
        r.namaCustomer,
        r.noDo || '-',
        r.kodeSku,
        r.namaBarang,
        roundQty(r.jumlahZak),
        roundQty(r.jumlahKg),
        r.alasanRetur || '-',
        r.statusPenggantian,
        r.tanggalDiganti || '-',
      ]),
    },
  ]);
}

export async function exportTransactionsExcel(data: WmsDataset, month?: string): Promise<void> {
  const rows = (data.transactionDetails || []).filter((t) => periodFilter(t.tanggal, month));
  const isOut = (s: string) => s === 'Barang Keluar' || s === 'Muat';
  const jenisList: StockJenis[] = ['Bukit', 'Alokasi', 'Tokoplas'];
  const colors: Record<StockJenis, { bg: string; fg: string }> = {
    Bukit: { bg: '0F3D24', fg: 'FFFFFF' },
    Alokasi: { bg: '1E3A8A', fg: 'FFFFFF' },
    Tokoplas: { bg: '92400E', fg: 'FFFFFF' },
  };

  const tables: SingleSheetTableBlock[] = jenisList.map((j, idx) => {
    const list = rows.filter((r) => r.jenis === j);
    const totalMasuk = list.reduce((s, r) => s + (!isOut(r.sumber || '') ? r.jumlahZak : 0), 0);
    const totalKeluar = list.reduce((s, r) => s + (isOut(r.sumber || '') ? r.jumlahZak : 0), 0);
    return {
      sectionTitle: `${idx + 1}. RINCIAN TRANSAKSI — ${j.toUpperCase()}`,
      sectionColorHex: colors[j].bg,
      sectionTextHex: colors[j].fg,
      tableName: `TblTx${j}`,
      columns: [
        { header: 'Tanggal', align: 'center', width: 14 },
        { header: 'No Transaksi Sage', width: 20 },
        { header: 'No DO', width: 18 },
        { header: 'Nama Barang', width: 28 },
        { header: 'Zak Masuk', align: 'right', numFmt: '#,##0', width: 13 },
        { header: 'Zak Keluar', align: 'right', numFmt: '#,##0', width: 13 },
        { header: 'Jam Mulai', align: 'center', width: 11 },
        { header: 'Jam Selesai', align: 'center', width: 11 },
        { header: 'Lama Waktu', align: 'center', width: 16 },
        { header: 'Kerani', width: 18 },
      ],
      rows: list.map((r) => [
        r.tanggal,
        r.noTransaksiSage || '-',
        r.noDo || '-',
        r.namaBarang,
        !isOut(r.sumber || '') ? r.jumlahZak : 0,
        isOut(r.sumber || '') ? r.jumlahZak : 0,
        r.jamMulai || '-',
        r.jamSelesai || '-',
        r.lamaWaktu || '-',
        r.kerani || '-',
      ]),
      totalsRow: ['TOTAL', '', '', `${list.length} transaksi`, totalMasuk, totalKeluar, '', '', '', ''],
    };
  });

  await exportSingleSheetMultiTableExcel(`rincian-transaksi-${periodTag(month)}.xlsx`, {
    sheetName: 'Rincian Transaksi',
    title: 'LAPORAN RINCIAN TRANSAKSI (BUKIT, ALOKASI & TOKOPLAS)',
    subtitle: periodSubtitle(month),
    tables,
  });
}

export async function exportOverStapelExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = (data.overStapelLogs || []).filter((r) => periodFilter(r.tanggal, month));
  const totalZak = roundQty(logs.reduce((s, r) => s + r.jumlahZak, 0));

  await exportExcelWorkbook(`over-stapel-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Over Stapel',
      title: 'Laporan Over Stapel Barang (Tagihan Bukit)',
      subtitle: periodSubtitle(month),
      tableName: 'TblOverStapel',
      columns: [
        { header: 'Tanggal', width: 13, align: 'center' },
        { header: 'Nama Barang', width: 32 },
        { header: 'Jumlah Zak', width: 13, align: 'right', numFmt: '#,##0.##' },
        { header: 'Jumlah Kg', width: 14, align: 'right', numFmt: '#,##0.##' },
        { header: 'Catatan', width: 34 },
      ],
      rows: logs.map((r) => [
        r.tanggal,
        r.namaBarang,
        roundQty(r.jumlahZak),
        roundQty(r.jumlahZak * KG_PER_ZAK),
        r.catatan || '-',
      ]),
      totalsRow: ['TOTAL', '', totalZak, roundQty(totalZak * KG_PER_ZAK), ''],
    },
  ]);
}

export async function exportPaymentTagihanExcel(data: WmsDataset, month?: string): Promise<void> {
  const isOut = (s: string) => s === 'Barang Keluar' || s === 'Muat';
  const txRows = (data.transactionDetails || []).filter((t) => periodFilter(t.tanggal, month));
  const osRows = (data.overStapelLogs || []).filter((r) => periodFilter(r.tanggal, month));

  type CombinedRow = {
    jenis: StockJenis;
    tanggal: string;
    noTransaksiSage: string;
    noDo: string;
    namaBarang: string;
    bongkar: number;
    muat: number;
    total: number;
    mulai: string;
    selesai: string;
    lamaWaktu: string;
    kerani: string;
  };

  const combined: CombinedRow[] = [
    ...txRows.map((t) => ({
      jenis: t.jenis,
      tanggal: t.tanggal,
      noTransaksiSage: t.noTransaksiSage || '-',
      noDo: t.noDo || '-',
      namaBarang: t.namaBarang,
      bongkar: !isOut(t.sumber || '') ? t.jumlahZak : 0,
      muat: isOut(t.sumber || '') ? t.jumlahZak : 0,
      total: t.jumlahZak,
      mulai: t.jamMulai || '-',
      selesai: t.jamSelesai || '-',
      lamaWaktu: t.lamaWaktu || '-',
      kerani: t.kerani || '-',
    })),
    ...osRows.map((r) => ({
      jenis: 'Bukit' as StockJenis,
      tanggal: r.tanggal,
      noTransaksiSage: 'OVER STAPEL',
      noDo: '-',
      namaBarang: r.namaBarang,
      bongkar: r.jumlahZak,
      muat: 0,
      total: r.jumlahZak,
      mulai: '-',
      selesai: '-',
      lamaWaktu: '-',
      kerani: '-',
    })),
  ].sort((a, b) => a.tanggal.localeCompare(b.tanggal));

  const order: Array<{ jenis: StockJenis; prefix: string }> = [
    { jenis: 'Bukit', prefix: 'A' },
    { jenis: 'Alokasi', prefix: 'B' },
    { jenis: 'Tokoplas', prefix: 'C' },
  ];

  const sections: BillingReportSection[] = order.map(({ jenis, prefix }) => {
    const items = combined.filter((c) => c.jenis === jenis);
    const totalBongkar = items.reduce((s, r) => s + r.bongkar, 0);
    const totalMuat = items.reduce((s, r) => s + r.muat, 0);
    const totalZak = totalBongkar + totalMuat;
    return {
      prefixLetter: prefix,
      jenisLabel: jenis,
      items: items.map((r) => ({
        transaksiSage: r.noTransaksiSage || '-',
        noDo: r.noDo,
        namaBarang: r.namaBarang,
        bongkar: r.bongkar,
        muat: r.muat,
        total: r.total,
        mulai: r.mulai,
        selesai: r.selesai,
        lamaWaktu: r.lamaWaktu,
        kerani: r.kerani,
      })),
      totalBongkar,
      totalMuat,
      totalZak,
      totalBiaya: totalZak * TARIF_PEMBAYARAN_PER_ZAK,
    };
  });

  const grandBongkar = sections.reduce((s, sec) => s + sec.totalBongkar, 0);
  const grandMuat = sections.reduce((s, sec) => s + sec.totalMuat, 0);
  const grandTotalZak = grandBongkar + grandMuat;

  await exportBillingReportExcel(`tagihan-pembayaran-${periodTag(month)}.xlsx`, {
    companyName: 'PT. BUKIT MEGA MASABADI',
    reportTitle: 'RINCIAN BIAYA BONGKAR MUAT & OVER STAPEL',
    branchLabel: 'Gudang Utama',
    dateLabel: month ? formatMonthShort(month) : 'Semua Periode',
    totalZakHeaderLabel: month ? 'TOTAL ZAK BULANAN' : 'TOTAL ZAK PERIODE',
    tarifPerZak: TARIF_PEMBAYARAN_PER_ZAK,
    grandBongkar,
    grandMuat,
    grandTotalZak,
    grandTotalBiaya: grandTotalZak * TARIF_PEMBAYARAN_PER_ZAK,
    sections,
    signatories: {
      adminGudang: 'Admin Gudang',
      kepalaGudang: 'Kepala Gudang',
      tkbm: 'Koordinator TKBM',
    },
  });
}

export async function exportFuelUsageExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = (data.fuelUsageLogs || []).filter((f) => periodFilter(f.tanggal, month));
  const flSum = summarizeFuelByUnit(logs, data.inspectionAssets, 'FORKLIFT');
  const gsSum = summarizeFuelByUnit(logs, data.inspectionAssets, 'GENSET');

  await exportExcelWorkbook(`laporan-solar-hm-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Ringkasan Unit',
      title: 'Ringkasan Pemakaian Solar & HM (Forklift & Genset)',
      subtitle: periodSubtitle(month),
      tableName: 'TblRingkasanSolar',
      columns: [
        { header: 'Jenis', width: 12, align: 'center' },
        { header: 'Kode Unit', width: 12, align: 'center' },
        { header: 'Nama Unit', width: 26 },
        { header: 'Total Jam', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Total Solar (L)', width: 15, align: 'right', numFmt: '#,##0.##' },
        { header: 'Rata-rata L/Jam', width: 15, align: 'right', numFmt: '#,##0.##' },
        { header: 'Status Efisiensi', width: 16, align: 'center' },
      ],
      rows: [
        ...flSum.map((u) => [
          'FORKLIFT',
          u.kodeUnit,
          u.namaUnit,
          roundQty(u.totalJamJalan),
          roundQty(u.totalSolarLiter),
          roundQty(u.rataKonsumsiPerJam),
          u.jumlahCatatan === 0 ? 'Belum Ada Data' : u.statusEfisiensi,
        ]),
        ...gsSum.map((u) => [
          'GENSET',
          u.kodeUnit,
          u.namaUnit,
          roundQty(u.totalJamJalan),
          roundQty(u.totalSolarLiter),
          roundQty(u.rataKonsumsiPerJam),
          u.jumlahCatatan === 0 ? 'Belum Ada Data' : u.statusEfisiensi,
        ]),
      ],
    },
    {
      sheetName: 'Log Harian Solar',
      title: 'Riwayat Pengisian Solar & Hour Meter',
      subtitle: periodSubtitle(month),
      tableName: 'TblLogSolar',
      columns: [
        { header: 'Tanggal', width: 13, align: 'center' },
        { header: 'Unit', width: 14 },
        { header: 'HM Awal', width: 11, align: 'right', numFmt: '#,##0.##' },
        { header: 'HM Akhir', width: 11, align: 'right', numFmt: '#,##0.##' },
        { header: 'Selisih HM', width: 11, align: 'right', numFmt: '#,##0.##' },
        { header: 'Solar (L)', width: 11, align: 'right', numFmt: '#,##0.##' },
        { header: 'L/Jam', width: 11, align: 'right', numFmt: '#,##0.##' },
        { header: 'Efisiensi', width: 12, align: 'center' },
        { header: 'Operator', width: 18 },
      ],
      rows: logs.map((f) => [
        f.tanggal,
        f.kodeUnit,
        f.hmAwal,
        f.hmAkhir,
        f.jamJalan,
        f.solarLiter,
        f.konsumsiPerJam,
        f.statusEfisiensi,
        f.operator || '-',
      ]),
    },
  ]);
}

export async function exportConsumablesExcel(data: WmsDataset, month?: string): Promise<void> {
  const normalized = [...recalculateConsumableBalances(data.consumableStockLogs || [])].reverse();
  const filtered = normalized.filter((c) => periodFilter(c.tanggal, month));
  const categories: ConsumableCategory[] = [
    'SOLAR',
    'PLASTIK_WRAPP',
    'PALLET_BIL',
    'PALLET_EX_IMPORT',
  ];

  await exportExcelWorkbook(`kartu-stok-operasional-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Semua Mutasi',
      title: 'Kartu Stok Solar, Plastik Wrapp & Pallet',
      subtitle: periodSubtitle(month),
      tableName: 'TblOperasionalAll',
      columns: [
        { header: 'Tanggal', width: 13, align: 'center' },
        { header: 'Kategori', width: 18 },
        { header: 'Tipe', width: 10, align: 'center' },
        { header: 'Jumlah', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Satuan', width: 10, align: 'center' },
        { header: 'Saldo Setelah', width: 14, align: 'right', numFmt: '#,##0.##' },
        { header: 'Unit / Ref', width: 20 },
        { header: 'PIC', width: 16 },
        { header: 'Keterangan', width: 28 },
      ],
      rows: filtered.map((c) => [
        c.tanggal,
        CONSUMABLE_META[c.kategori]?.label || c.kategori,
        c.tipe,
        c.jumlah,
        c.satuan,
        c.saldoSetelah,
        c.referensiUnit || '-',
        c.pic,
        c.keterangan || '-',
      ]),
    },
    ...categories.map((cat) => {
      const rows = filtered.filter((c) => c.kategori === cat);
      return {
        sheetName: CONSUMABLE_META[cat].label.slice(0, 28),
        title: `Kartu Stok ${CONSUMABLE_META[cat].label}`,
        subtitle: periodSubtitle(month),
        tableName: `TblOps_${cat}`,
        columns: [
          { header: 'Tanggal', width: 13, align: 'center' as const },
          { header: 'Tipe', width: 10, align: 'center' as const },
          { header: 'Jumlah', width: 12, align: 'right' as const, numFmt: '#,##0.##' },
          { header: 'Saldo', width: 14, align: 'right' as const, numFmt: '#,##0.##' },
          { header: 'Unit / Ref', width: 20 },
          { header: 'PIC', width: 16 },
          { header: 'Keterangan', width: 28 },
        ],
        rows: rows.map((c) => [
          c.tanggal,
          c.tipe,
          c.jumlah,
          c.saldoSetelah,
          c.referensiUnit || '-',
          c.pic,
          c.keterangan || '-',
        ]),
      };
    }),
  ]);
}

export async function exportMasterDataExcel(data: WmsDataset): Promise<void> {
  await exportExcelWorkbook(`master-data-wms-${todayIso()}.xlsx`, [
    {
      sheetName: 'Master SKU',
      title: 'Master Data SKU Barang',
      subtitle: `Total SKU: ${data.skus.length}`,
      tableName: 'TblMasterSku',
      columns: [
        { header: 'Kode SKU', width: 16 },
        { header: 'Nama Barang', width: 32 },
        { header: 'Grade', width: 14 },
        { header: 'Asal Pemasok', width: 24 },
      ],
      rows: data.skus.map((s) => [s.kodeSku, s.namaBarang, s.grade, s.asalPemasok]),
    },
    {
      sheetName: 'Master Lokasi',
      title: 'Master Data Lokasi Gudang',
      subtitle: `Total Lokasi: ${data.locations.length}`,
      tableName: 'TblMasterLokasi',
      columns: [
        { header: 'Kode Lokasi', width: 14, align: 'center' },
        { header: 'Area', width: 18 },
        { header: 'Kapasitas (Zak)', width: 16, align: 'right', numFmt: '#,##0' },
      ],
      rows: data.locations.map((l) => [l.kodeArea, l.area, l.kapasitasMaksimalZak]),
    },
    {
      sheetName: 'Master Customer',
      title: 'Master Data Customer',
      subtitle: `Total Customer: ${(data.customers || []).length}`,
      tableName: 'TblMasterCustomer',
      columns: [
        { header: 'Nama Customer', width: 28 },
        { header: 'Sumber', width: 16, align: 'center' },
        { header: 'Catatan', width: 30 },
      ],
      rows: (data.customers || []).map((c) => [c.namaCustomer, c.sumber || '-', c.catatan || '-']),
    },
    {
      sheetName: 'Riwayat Lot',
      title: 'Master Nomor Lot (dari Barang Masuk)',
      subtitle: `Total Log Barang Masuk: ${data.inboundLogs.length}`,
      tableName: 'TblMasterLot',
      columns: [
        { header: 'Tgl Masuk', width: 13, align: 'center' },
        { header: 'Nomor Lot', width: 22 },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 26 },
        { header: 'No PO / SJ', width: 18 },
        { header: 'Zak', width: 10, align: 'right', numFmt: '#,##0.##' },
      ],
      rows: data.inboundLogs.map((l) => [
        l.tanggalMasuk,
        formatLotForExcel(l.lot, l.lotDetails),
        l.kodeSku,
        l.namaBarang,
        l.noPoSuratJalan || '-',
        roundQty(l.jumlahZak),
      ]),
    },
  ]);
}

export async function exportAllInspectionsExcel(data: WmsDataset, month?: string): Promise<void> {
  const categories: InspectionCategory[] = [
    'APAR',
    'FORKLIFT',
    'GENSET',
    'MESIN_WRAPP',
    'BANGUNAN',
    'KEBERSIHAN',
  ];
  const logs = data.inspectionLogs.filter((l) => periodFilter(l.tanggalCek, month));

  await exportExcelWorkbook(`inspeksi-semua-unit-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Daftar Unit',
      title: 'Daftar Seluruh Unit & Area Inspeksi',
      subtitle: `Total Unit: ${data.inspectionAssets.length}`,
      tableName: 'TblDaftarUnit',
      columns: [
        { header: 'Kategori', width: 16, align: 'center' },
        { header: 'Kode Unit', width: 14, align: 'center' },
        { header: 'Nama Unit', width: 30 },
        { header: 'Lokasi', width: 22 },
        { header: 'Status Terakhir', width: 16, align: 'center' },
        { header: 'Tgl Cek Terakhir', width: 16, align: 'center' },
      ],
      rows: data.inspectionAssets.map((a) => [
        a.kategori,
        a.kodeUnit,
        a.namaUnit,
        a.lokasi,
        a.statusKondisi,
        a.tanggalCekTerakhir || '-',
      ]),
    },
    ...categories.map((cat) => {
      const catLogs = logs.filter((l) => l.kategori === cat);
      return {
        sheetName: `Log ${cat}`.slice(0, 28),
        title: `Riwayat Inspeksi ${cat}`,
        subtitle: periodSubtitle(month),
        tableName: `TblInsp_${cat}`,
        columns: [
          { header: 'Tanggal Cek', width: 13, align: 'center' as const },
          { header: 'Kode Unit', width: 13, align: 'center' as const },
          { header: 'Nama Unit', width: 26 },
          { header: 'Status', width: 16, align: 'center' as const },
          { header: 'Petugas', width: 18 },
          { header: 'Catatan', width: 30 },
        ],
        rows: catLogs.map((l) => [
          l.tanggalCek,
          l.kodeUnit,
          l.namaUnit,
          l.statusKondisi,
          l.petugas,
          l.catatan || '-',
        ]),
      };
    }),
  ]);
}

export async function exportAgingStokExcel(data: WmsDataset): Promise<void> {
  const activeBatches = sortBatchesFifo(
    data.stockBatches.filter((b) => b.sisaZak > 0 && b.status !== 'Habis'),
  ).map((b) => {
    const ageDays = computeAgeDays(b.tanggalMasuk);
    return { ...b, ageDays, bucket: getAgingBucket(ageDays) };
  });
  activeBatches.sort((a, b) => b.ageDays - a.ageDays);

  const totalZak = roundQty(activeBatches.reduce((s, b) => s + b.sisaZak, 0));
  const totalKg = roundQty(activeBatches.reduce((s, b) => s + b.sisaKg, 0));

  await exportExcelWorkbook(`aging-stok-gudang-${todayIso()}.xlsx`, [
    {
      sheetName: 'Aging Stok Aktif',
      title: 'LAPORAN AGING STOK & BARANG MENGENDAP',
      subtitle: `Diurutkan dari umur terlama · Tanggal Unduh: ${formatDateShort(todayIso())}`,
      tableName: 'TblAgingStok',
      columns: [
        { header: 'Umur (Hari)', width: 12, align: 'right', numFmt: '#,##0' },
        { header: 'Kelompok Umur', width: 14, align: 'center' },
        { header: 'Tgl Masuk', width: 13, align: 'center' },
        { header: 'Kode SKU', width: 15 },
        { header: 'Nama Barang', width: 28 },
        { header: 'Lokasi', width: 12, align: 'center' },
        { header: 'Area', width: 14 },
        { header: 'Lot', width: 22 },
        { header: 'Sisa Zak', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Sisa Kg', width: 14, align: 'right', numFmt: '#,##0.##' },
        { header: 'Pemasok', width: 22 },
      ],
      rows: activeBatches.map((b) => [
        b.ageDays,
        `${b.bucket} hari`,
        b.tanggalMasuk,
        b.kodeSku,
        b.namaBarang,
        b.lokasiKode,
        b.lokasiArea,
        formatLotForExcel(b.lot, b.lotDetails),
        roundQty(b.sisaZak),
        roundQty(b.sisaKg),
        b.asalPemasok || '-',
      ]),
      totalsRow: ['TOTAL', '', '', '', `${activeBatches.length} batch`, '', '', '', totalZak, totalKg, ''],
    },
  ]);
}

export async function exportMaintenanceExcel(data: WmsDataset, month?: string): Promise<void> {
  const statuses = computeMaintenanceStatuses(
    data.inspectionAssets,
    data.maintenanceSchedules || [],
    data.fuelUsageLogs || [],
  );
  const logs = (data.maintenanceLogs || []).filter((l) => periodFilter(l.tanggal, month));
  const totalCost = logs.reduce((s, l) => s + (l.biaya || 0), 0);

  await exportExcelWorkbook(`perawatan-servis-unit-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Status Jadwal Servis',
      title: 'STATUS JADWAL SERVIS BERKALA UNIT',
      subtitle: `Berdasarkan Hour Meter (HM) & Kalender · Unduh: ${formatDateShort(todayIso())}`,
      tableName: 'TblJadwalServis',
      columns: [
        { header: 'Kode Unit', width: 13, align: 'center' },
        { header: 'Tipe', width: 14, align: 'center' },
        { header: 'Nama Unit', width: 28 },
        { header: 'Status', width: 15, align: 'center' },
        { header: 'HM Saat Ini', width: 13, align: 'right', numFmt: '#,##0.##' },
        { header: 'Target HM', width: 13, align: 'right', numFmt: '#,##0.##' },
        { header: 'Sisa HM', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Servis Terakhir', width: 15, align: 'center' },
        { header: 'Jatuh Tempo Tgl', width: 15, align: 'center' },
        { header: 'Keterangan Status', width: 26 },
      ],
      rows: statuses.map((s) => [
        s.kodeUnit,
        s.unitType,
        s.namaUnit,
        s.status,
        s.hmSaatIni,
        s.hmBerikutnya ?? 0,
        s.sisaHm ?? 0,
        s.schedule?.tanggalServisTerakhir || '-',
        s.tanggalBerikutnya || '-',
        s.alasanStatus,
      ]),
    },
    {
      sheetName: 'Riwayat & Biaya Servis',
      title: 'RIWAYAT PERAWATAN, PERBAIKAN & BIAYA UNIT',
      subtitle: periodSubtitle(month),
      tableName: 'TblRiwayatServis',
      columns: [
        { header: 'Tanggal', width: 13, align: 'center' },
        { header: 'Kode Unit', width: 12, align: 'center' },
        { header: 'Nama Unit', width: 26 },
        { header: 'Jenis', width: 16, align: 'center' },
        { header: 'HM Servis', width: 12, align: 'right', numFmt: '#,##0.##' },
        { header: 'Deskripsi Pekerjaan', width: 32 },
        { header: 'Teknisi / Vendor', width: 22 },
        { header: 'Biaya (Rp)', width: 16, align: 'right', numFmt: '#,##0' },
        { header: 'Catatan', width: 26 },
      ],
      rows: logs.map((l) => [
        l.tanggal,
        l.kodeUnit,
        l.namaUnit,
        l.jenis,
        l.hmSaatServis,
        l.deskripsi,
        l.vendorTeknisi || '-',
        l.biaya || 0,
        l.catatan || '-',
      ]),
      totalsRow: ['TOTAL', '', '', `${logs.length} pekerjaan`, '', '', '', totalCost, ''],
    },
  ]);
}

export async function exportAuditTrailExcel(data: WmsDataset, month?: string): Promise<void> {
  const logs = (data.auditLogs || []).filter((l) => periodFilter(l.timestamp, month));
  await exportExcelWorkbook(`audit-trail-wms-${periodTag(month)}.xlsx`, [
    {
      sheetName: 'Audit Trail',
      title: 'LOG AKTIVITAS SISTEM (AUDIT TRAIL)',
      subtitle: `${periodSubtitle(month)} · Total: ${logs.length} aktivitas`,
      tableName: 'TblAuditTrail',
      columns: [
        { header: 'Waktu (ISO)', width: 22, align: 'center' },
        { header: 'Jabatan', width: 18 },
        { header: 'Aksi', width: 14, align: 'center' },
        { header: 'Modul', width: 22 },
        { header: 'Ringkasan Aktivitas', width: 48 },
        { header: 'Detail Teknis', width: 34 },
      ],
      rows: logs.map((l) => [
        l.timestamp,
        l.roleLabel,
        l.aksi,
        l.modul,
        l.ringkasan,
        l.detail || '-',
      ]),
    },
  ]);
}

