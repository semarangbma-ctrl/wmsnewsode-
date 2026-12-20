import React, { useMemo, useState } from 'react';
import {
  Award,
  CalendarOff,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderDown,
  Printer,
  TrendingUp,
} from 'lucide-react';
import { formatDateShort, formatMonthShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { formatLotForExcel } from '../lib/lotUtils';
import {
  buildInspectionComplianceRows,
  recalculateConsumableBalances,
  summarizeConsumables,
  summarizeFuelByUnit,
} from '../lib/operationalUtils';
import {
  exportAgingStokExcel,
  exportAllInspectionsExcel,
  exportAuditTrailExcel,
  exportConsumablesExcel,
  exportCustomerReturnsExcel,
  exportFuelUsageExcel,
  exportInboundExcel,
  exportKartuStokBarangExcel,
  exportMaintenanceExcel,
  exportMasterDataExcel,
  exportOutboundExcel,
  exportOverStapelExcel,
  exportPaymentTagihanExcel,
  exportStokFifoExcel,
  exportStokOpnameExcel,
  exportTransactionsExcel,
} from '../lib/reportExports';
import { WmsDataset } from '../services/wmsService';
import {
  CONSUMABLE_META,
  ConsumableCategory,
  INSPECTION_SCHEDULE_META,
  InspectionCategory,
  KG_PER_ZAK,
} from '../types/wms';
import { ExecutiveTrendsPanel } from './ExecutiveTrendsPanel';
import { KpiView } from './KpiView';
import { LeaveAttendanceView } from './LeaveAttendanceView';
import { LotBadges } from './LotBadges';

interface MonthlyReportViewProps {
  data: WmsDataset;
  canManage: boolean;
  evaluatorLabel: string;
  onReload: (forceRefresh?: boolean) => Promise<void>;
}

type HubTab = 'eksekutif' | 'bulanan' | 'rekap-kpi' | 'rekap-cuti' | 'export-center';
type ReportSection = 'stok' | 'solar' | 'perlengkapan' | 'inspeksi';

const INSP_CATEGORY_META: Array<{
  key: InspectionCategory;
  label: string;
  defaultRole: string;
}> = [
  { key: 'APAR', label: 'APAR', defaultRole: 'Satpam' },
  { key: 'FORKLIFT', label: 'Forklift', defaultRole: 'Operator Forklift' },
  { key: 'GENSET', label: 'Genset', defaultRole: 'Operator Forklift' },
  { key: 'MESIN_WRAPP', label: 'Mesin Wrapp', defaultRole: 'Kerani' },
  { key: 'BANGUNAN', label: 'Kelayakan Bangunan', defaultRole: 'Kerani' },
  { key: 'KEBERSIHAN', label: 'Kebersihan Area', defaultRole: 'OB (Kebersihan)' },
];

function getInspectionDefaultRole(kategori: InspectionCategory): string {
  return INSP_CATEGORY_META.find((c) => c.key === kategori)?.defaultRole || 'Petugas';
}

function getInspectionLabel(kategori: InspectionCategory): string {
  return INSP_CATEGORY_META.find((c) => c.key === kategori)?.label || kategori;
}

export const MonthlyReportView: React.FC<MonthlyReportViewProps> = ({
  data,
  canManage,
  evaluatorLabel,
  onReload,
}) => {
  const [hubTab, setHubTab] = useState<HubTab>('bulanan');
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [section, setSection] = useState<ReportSection>('stok');
  const [exportScope, setExportScope] = useState<'bulan' | 'semua'>('bulan');
  const [busyExportId, setBusyExportId] = useState<string>('');
  const [exportNotice, setExportNotice] = useState<string>('');
  const monthLabel = formatMonthShort(selectedMonth);

  const monthlyInbound = useMemo(
    () => data.inboundLogs.filter((l) => l.tanggalMasuk.startsWith(selectedMonth)),
    [data.inboundLogs, selectedMonth],
  );
  const monthlyOutbound = useMemo(
    () => data.outboundLogs.filter((l) => l.tanggalKeluar.startsWith(selectedMonth)),
    [data.outboundLogs, selectedMonth],
  );
  const monthlyTransactions = useMemo(
    () => (data.transactionDetails || []).filter((t) => t.tanggal.startsWith(selectedMonth)),
    [data.transactionDetails, selectedMonth],
  );
  const monthlyInspectionLogs = useMemo(
    () => data.inspectionLogs.filter((l) => l.tanggalCek.startsWith(selectedMonth)),
    [data.inspectionLogs, selectedMonth],
  );
  const monthlyFuelLogs = useMemo(
    () => (data.fuelUsageLogs || []).filter((f) => f.tanggal.startsWith(selectedMonth)),
    [data.fuelUsageLogs, selectedMonth],
  );
  const normalizedConsumablesDesc = useMemo(
    () => [...recalculateConsumableBalances(data.consumableStockLogs || [])].reverse(),
    [data.consumableStockLogs],
  );
  const monthlyConsumables = useMemo(
    () => normalizedConsumablesDesc.filter((c) => c.tanggal.startsWith(selectedMonth)),
    [normalizedConsumablesDesc, selectedMonth],
  );

  const forkliftFuelSummary = useMemo(
    () => summarizeFuelByUnit(monthlyFuelLogs, data.inspectionAssets, 'FORKLIFT'),
    [monthlyFuelLogs, data.inspectionAssets],
  );
  const gensetFuelSummary = useMemo(
    () => summarizeFuelByUnit(monthlyFuelLogs, data.inspectionAssets, 'GENSET'),
    [monthlyFuelLogs, data.inspectionAssets],
  );
  const consumableSummaries = useMemo(
    () => summarizeConsumables(data.consumableStockLogs || [], selectedMonth),
    [data.consumableStockLogs, selectedMonth],
  );
  const fuelTotals = useMemo(() => {
    const flSolar = forkliftFuelSummary.reduce((s, r) => s + r.totalSolarLiter, 0);
    const flJam = forkliftFuelSummary.reduce((s, r) => s + r.totalJamJalan, 0);
    const gsSolar = gensetFuelSummary.reduce((s, r) => s + r.totalSolarLiter, 0);
    const gsJam = gensetFuelSummary.reduce((s, r) => s + r.totalJamJalan, 0);
    const borosCount = [...forkliftFuelSummary, ...gensetFuelSummary].filter(
      (r) => r.statusEfisiensi === 'Boros',
    ).length;
    return {
      flSolar: Math.round(flSolar * 100) / 100,
      flJam: Math.round(flJam * 100) / 100,
      gsSolar: Math.round(gsSolar * 100) / 100,
      gsJam: Math.round(gsJam * 100) / 100,
      totalSolar: Math.round((flSolar + gsSolar) * 100) / 100,
      borosCount,
    };
  }, [forkliftFuelSummary, gensetFuelSummary]);

  const skuMonthlySummary = useMemo(() => {
    const map = new Map<
      string,
      {
        kodeSku: string;
        namaBarang: string;
        grade: string;
        masukZak: number;
        keluarZak: number;
        stokAkhirZak: number;
        bukitZak: number;
        alokasiZak: number;
        tokoplasZak: number;
      }
    >();

    const normalizeKey = (rawCode?: string, rawName?: string): string => {
      const code = (rawCode || '').trim().toUpperCase();
      if (code && code !== '-') return code;
      return (rawName || '').trim().toUpperCase();
    };

    for (const sku of data.skus) {
      const key = normalizeKey(sku.kodeSku, sku.namaBarang);
      if (!key) continue;
      map.set(key, {
        kodeSku: (sku.kodeSku || '').trim() || '-',
        namaBarang: sku.namaBarang,
        grade: sku.grade || '-',
        masukZak: 0,
        keluarZak: 0,
        stokAkhirZak: 0,
        bukitZak: 0,
        alokasiZak: 0,
        tokoplasZak: 0,
      });
    }

    for (const log of monthlyInbound) {
      const key = normalizeKey(log.kodeSku, log.namaBarang);
      if (!key) continue;
      const entry = map.get(key) ?? {
        kodeSku: (log.kodeSku || '').trim() || '-',
        namaBarang: log.namaBarang,
        grade: log.grade || '-',
        masukZak: 0,
        keluarZak: 0,
        stokAkhirZak: 0,
        bukitZak: 0,
        alokasiZak: 0,
        tokoplasZak: 0,
      };
      if ((!entry.grade || entry.grade === '-') && log.grade && log.grade !== '-') {
        entry.grade = log.grade;
      }
      entry.masukZak += log.jumlahZak;
      map.set(key, entry);
    }

    for (const log of monthlyOutbound) {
      const key = normalizeKey(log.kodeSku, log.namaBarang);
      if (!key) continue;
      const entry = map.get(key) ?? {
        kodeSku: (log.kodeSku || '').trim() || '-',
        namaBarang: log.namaBarang,
        grade: '-',
        masukZak: 0,
        keluarZak: 0,
        stokAkhirZak: 0,
        bukitZak: 0,
        alokasiZak: 0,
        tokoplasZak: 0,
      };
      entry.keluarZak += log.jumlahZak;
      map.set(key, entry);
    }

    for (const b of data.stockBatches) {
      if (b.sisaZak <= 0 || b.status === 'Habis') continue;
      const key = normalizeKey(b.kodeSku, b.namaBarang);
      if (!key) continue;
      const entry = map.get(key) ?? {
        kodeSku: (b.kodeSku || '').trim() || '-',
        namaBarang: b.namaBarang,
        grade: b.grade || '-',
        masukZak: 0,
        keluarZak: 0,
        stokAkhirZak: 0,
        bukitZak: 0,
        alokasiZak: 0,
        tokoplasZak: 0,
      };
      if ((!entry.grade || entry.grade === '-') && b.grade && b.grade !== '-') {
        entry.grade = b.grade;
      }
      entry.stokAkhirZak += b.sisaZak;
      map.set(key, entry);
    }

    for (const trx of monthlyTransactions) {
      const key = normalizeKey(trx.kodeSku, trx.namaBarang);
      if (!key) continue;
      const entry = map.get(key) ?? {
        kodeSku: (trx.kodeSku || '').trim() || '-',
        namaBarang: trx.namaBarang,
        grade: '-',
        masukZak: 0,
        keluarZak: 0,
        stokAkhirZak: 0,
        bukitZak: 0,
        alokasiZak: 0,
        tokoplasZak: 0,
      };
      if (trx.jenis === 'Bukit') entry.bukitZak += trx.jumlahZak;
      if (trx.jenis === 'Alokasi') entry.alokasiZak += trx.jumlahZak;
      if (trx.jenis === 'Tokoplas') entry.tokoplasZak += trx.jumlahZak;
      map.set(key, entry);
    }

    return Array.from(map.values()).sort((a, b) => a.kodeSku.localeCompare(b.kodeSku));
  }, [data.skus, data.stockBatches, monthlyInbound, monthlyOutbound, monthlyTransactions]);

  const totals = useMemo(() => {
    return skuMonthlySummary.reduce(
      (acc, r) => {
        acc.masuk += r.masukZak;
        acc.keluar += r.keluarZak;
        acc.akhir += r.stokAkhirZak;
        return acc;
      },
      { masuk: 0, keluar: 0, akhir: 0 },
    );
  }, [skuMonthlySummary]);

  const inspectionSummary = useMemo(() => {
    const complianceMap = new Map(
      buildInspectionComplianceRows(
        data.inspectionAssets,
        data.inspectionLogs,
        selectedMonth,
      ).map((r) => [r.kategori, r]),
    );
    return INSP_CATEGORY_META.map((c) => {
      const assets = data.inspectionAssets.filter((a) => a.kategori === c.key);
      const checkedInMonth = monthlyInspectionLogs.filter((l) => l.kategori === c.key).length;
      const layak = assets.filter((a) => a.statusKondisi === 'Layak').length;
      const bermasalah = assets.filter(
        (a) => a.statusKondisi === 'Perlu Perbaikan' || a.statusKondisi === 'Tidak Layak',
      ).length;
      const comp = complianceMap.get(c.key);
      return {
        key: c.key,
        label: c.label,
        frequency: INSPECTION_SCHEDULE_META[c.key].frequency,
        dueCount: comp?.dueCount ?? 0,
        picRole: c.defaultRole,
        totalUnit: assets.length,
        checkedInMonth,
        layak,
        bermasalah,
      };
    });
  }, [data.inspectionAssets, data.inspectionLogs, monthlyInspectionLogs, selectedMonth]);

  const exportExcel = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const todayDisplay = formatDateShort(today);

    const totalBukit = skuMonthlySummary.reduce((s, r) => s + r.bukitZak, 0);
    const totalAlokasi = skuMonthlySummary.reduce((s, r) => s + r.alokasiZak, 0);
    const totalTokoplas = skuMonthlySummary.reduce((s, r) => s + r.tokoplasZak, 0);

    const inboundTotalZak = monthlyInbound.reduce((s, l) => s + l.jumlahZak, 0);
    const inboundTotalKg = monthlyInbound.reduce((s, l) => s + l.jumlahKg, 0);
    const outboundTotalZak = monthlyOutbound.reduce((s, l) => s + l.jumlahZak, 0);
    const outboundTotalKg = monthlyOutbound.reduce((s, l) => s + l.jumlahKg, 0);

    const inspTotalUnit = inspectionSummary.reduce((s, r) => s + r.totalUnit, 0);
    const inspChecked = inspectionSummary.reduce((s, r) => s + r.checkedInMonth, 0);
    const inspLayak = inspectionSummary.reduce((s, r) => s + r.layak, 0);
    const inspBermasalah = inspectionSummary.reduce((s, r) => s + r.bermasalah, 0);

    await exportExcelWorkbook(`laporan-bulanan-wms-${selectedMonth}.xlsx`, [
      {
        sheetName: 'Rekap Stok Bulanan',
        title: `LAPORAN REKAPITULASI STOK BULANAN (${monthLabel})`,
        subtitle: `Sistem WMS dan Operasional | 1 Zak = ${KG_PER_ZAK} Kg | Dicetak: ${todayDisplay}`,
        tableName: 'TblRekapStokBulanan',
        columns: [
          { header: 'Periode', align: 'center', width: 12 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Grade', width: 14 },
          { header: 'Masuk (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Masuk (Kg)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Keluar (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Keluar (Kg)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Stok Aktif (Zak)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Stok Aktif (Kg)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Bukit (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Alokasi (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Tokoplas (Zak)', align: 'right', numFmt: '#,##0.##', width: 15 },
        ],
        rows: skuMonthlySummary.map((r) => [
          monthLabel,
          r.kodeSku,
          r.namaBarang,
          r.grade,
          r.masukZak,
          r.masukZak * KG_PER_ZAK,
          r.keluarZak,
          r.keluarZak * KG_PER_ZAK,
          r.stokAkhirZak,
          r.stokAkhirZak * KG_PER_ZAK,
          r.bukitZak,
          r.alokasiZak,
          r.tokoplasZak,
        ]),
        totalsRow: [
          'TOTAL',
          '',
          `${skuMonthlySummary.length} SKU`,
          '',
          totals.masuk,
          totals.masuk * KG_PER_ZAK,
          totals.keluar,
          totals.keluar * KG_PER_ZAK,
          totals.akhir,
          totals.akhir * KG_PER_ZAK,
          totalBukit,
          totalAlokasi,
          totalTokoplas,
        ],
      },
      {
        sheetName: 'Barang Masuk',
        title: `DETAIL BARANG MASUK PERIODE ${monthLabel}`,
        subtitle: `Total Transaksi Masuk: ${monthlyInbound.length} | Dicetak: ${todayDisplay}`,
        tableName: 'TblBulananMasuk',
        columns: [
          { header: 'Tanggal Masuk', align: 'center', width: 15 },
          { header: 'No Transaksi Sage', width: 20 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Grade', width: 14 },
          { header: 'Jumlah Zak', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Jumlah Kg', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Lot', width: 32 },
          { header: 'Asal Pemasok', width: 24 },
          { header: 'No PO/SJ', width: 20 },
          { header: 'Lokasi', align: 'center', width: 14 },
          { header: 'Checker', width: 18 },
          { header: 'Jenis', align: 'center', width: 13 },
          { header: 'Diisi Oleh Jabatan', width: 20 },
        ],
        rows: monthlyInbound.map((l) => [
          formatDateShort(l.tanggalMasuk),
          l.noTransaksiSage || '-',
          l.kodeSku,
          l.namaBarang,
          l.grade,
          l.jumlahZak,
          l.jumlahKg,
          formatLotForExcel(l.lot, l.lotDetails),
          l.asalPemasok,
          l.noPoSuratJalan,
          l.lokasi,
          l.checker,
          l.jenis,
          l.diisiOlehJabatan || 'Admin Gudang',
        ]),
        totalsRow: [
          'TOTAL',
          '',
          '',
          `${monthlyInbound.length} Transaksi`,
          '',
          inboundTotalZak,
          inboundTotalKg,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
        ],
      },
      {
        sheetName: 'Barang Keluar',
        title: `DETAIL BARANG KELUAR PERIODE ${monthLabel}`,
        subtitle: `Total Transaksi Keluar: ${monthlyOutbound.length} | Dicetak: ${todayDisplay}`,
        tableName: 'TblBulananKeluar',
        columns: [
          { header: 'Tanggal Keluar', align: 'center', width: 15 },
          { header: 'No DO', width: 18 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Nama Customer', width: 24 },
          { header: 'Lokasi', align: 'center', width: 14 },
          { header: 'Lot', width: 32 },
          { header: 'Jumlah Zak', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Jumlah Kg', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Checker', width: 18 },
          { header: 'Metode', width: 18 },
          { header: 'Diisi Oleh Jabatan', width: 20 },
        ],
        rows: monthlyOutbound.map((l) => [
          formatDateShort(l.tanggalKeluar),
          l.noDo,
          l.kodeSku,
          l.namaBarang,
          l.namaCustomer,
          l.lokasi,
          formatLotForExcel(l.lot, l.lotDetails),
          l.jumlahZak,
          l.jumlahKg,
          l.checker,
          l.metodePengambilan,
          l.diisiOlehJabatan || 'Admin Gudang',
        ]),
        totalsRow: [
          'TOTAL',
          '',
          '',
          `${monthlyOutbound.length} Transaksi`,
          '',
          '',
          '',
          outboundTotalZak,
          outboundTotalKg,
          '',
          '',
          '',
        ],
      },
      {
        sheetName: 'Rekap Inspeksi',
        title: `REKAP KEPATUHAN & JADWAL INSPEKSI (${monthLabel})`,
        subtitle: `Harian (Forklift & Kebersihan), Mingguan (Mesin Wrapp, Bangunan, Genset), Bulanan (APAR) | Dicetak: ${todayDisplay}`,
        tableName: 'TblBulananInspeksi',
        columns: [
          { header: 'Modul Pemeriksaan', width: 22 },
          { header: 'Jadwal Rutin', align: 'center', width: 15 },
          { header: 'Jabatan Penanggung Jawab', width: 22 },
          { header: 'Total Unit/Area', align: 'right', numFmt: '#,##0', width: 16 },
          { header: 'Pemeriksaan Bulan Ini', align: 'right', numFmt: '#,##0', width: 20 },
          { header: 'Jatuh Tempo Saat Ini', align: 'right', numFmt: '#,##0', width: 18 },
          { header: 'Kondisi Layak', align: 'right', numFmt: '#,##0', width: 15 },
          { header: 'Perlu Tindakan', align: 'right', numFmt: '#,##0', width: 15 },
        ],
        rows: inspectionSummary.map((r) => [
          r.label,
          r.frequency,
          r.picRole,
          r.totalUnit,
          r.checkedInMonth,
          r.dueCount,
          r.layak,
          r.bermasalah,
        ]),
        totalsRow: [
          'TOTAL',
          'Harian/Mingguan/Bulanan',
          'Semua Jabatan',
          inspTotalUnit,
          inspChecked,
          inspectionSummary.reduce((s, r) => s + r.dueCount, 0),
          inspLayak,
          inspBermasalah,
        ],
      },
      {
        sheetName: 'Detail Hasil Inspeksi',
        title: `DETAIL RIWAYAT INSPEKSI & KEBERSIHAN SEMUA JABATAN (${monthLabel})`,
        subtitle: `Total Log Pemeriksaan: ${monthlyInspectionLogs.length} | Dicetak: ${todayDisplay}`,
        tableName: 'TblDetailInspeksi',
        columns: [
          { header: 'Tanggal Cek', align: 'center', width: 14 },
          { header: 'Modul', width: 20 },
          { header: 'Jabatan Pengisi', width: 20 },
          { header: 'Kode Unit', width: 14 },
          { header: 'Nama Unit / Area', width: 26 },
          { header: 'Petugas Pemeriksa', width: 20 },
          { header: 'Status Kondisi', align: 'center', width: 16 },
          { header: 'Ringkasan Checklist', width: 38 },
          { header: 'Catatan', width: 26 },
        ],
        rows: monthlyInspectionLogs.map((l) => [
          formatDateShort(l.tanggalCek),
          getInspectionLabel(l.kategori),
          l.diisiOlehJabatan || getInspectionDefaultRole(l.kategori),
          l.kodeUnit,
          l.namaUnit,
          l.petugas,
          l.statusKondisi,
          l.hasilChecklist,
          l.catatan || '-',
        ]),
        totalsRow: [
          'TOTAL',
          `${monthlyInspectionLogs.length} Cek`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
        ],
      },
      {
        sheetName: 'Solar & HM Unit',
        title: `REKAP PEMAKAIAN SOLAR & JAM JALAN (HM) FORKLIFT & GENSET (${monthLabel})`,
        subtitle: `Total Solar: ${fuelTotals.totalSolar} L (Forklift ${fuelTotals.flSolar} L, Genset ${fuelTotals.gsSolar} L) | Dicetak: ${todayDisplay}`,
        tableName: 'TblBulananSolarUnit',
        columns: [
          { header: 'Tipe', align: 'center', width: 13 },
          { header: 'Kode Unit', width: 14 },
          { header: 'Nama Unit', width: 26 },
          { header: 'HM Awal', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'HM Akhir', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'Jam Jalan (HM)', align: 'right', numFmt: '#,##0.00', width: 16 },
          { header: 'Solar (Liter)', align: 'right', numFmt: '#,##0.00', width: 15 },
          { header: 'Konsumsi (L/Jam)', align: 'right', numFmt: '#,##0.00', width: 18 },
          { header: 'Efisiensi', align: 'center', width: 16 },
        ],
        rows: [
          ...forkliftFuelSummary.map((r) => [
            'FORKLIFT',
            r.kodeUnit,
            r.namaUnit,
            r.hmAwalMin ?? 0,
            r.hmAkhirMax ?? 0,
            r.totalJamJalan,
            r.totalSolarLiter,
            r.rataKonsumsiPerJam,
            r.jumlahCatatan === 0 ? 'Belum Ada Data' : r.statusEfisiensi,
          ]),
          ...gensetFuelSummary.map((r) => [
            'GENSET',
            r.kodeUnit,
            r.namaUnit,
            r.hmAwalMin ?? 0,
            r.hmAkhirMax ?? 0,
            r.totalJamJalan,
            r.totalSolarLiter,
            r.rataKonsumsiPerJam,
            r.jumlahCatatan === 0 ? 'Belum Ada Data' : r.statusEfisiensi,
          ]),
        ],
        totalsRow: [
          'TOTAL',
          '',
          `${forkliftFuelSummary.length} Forklift · ${gensetFuelSummary.length} Genset`,
          '',
          '',
          Math.round((fuelTotals.flJam + fuelTotals.gsJam) * 100) / 100,
          fuelTotals.totalSolar,
          '',
          fuelTotals.borosCount > 0 ? `${fuelTotals.borosCount} Unit Boros` : 'Normal/Irit',
        ],
      },
      {
        sheetName: 'Detail Log Solar',
        title: `DETAIL LOG PENGISIAN SOLAR & HM (${monthLabel})`,
        subtitle: `Total Catatan: ${monthlyFuelLogs.length} | Dicetak: ${todayDisplay}`,
        tableName: 'TblDetailBulananSolar',
        columns: [
          { header: 'Tanggal', align: 'center', width: 14 },
          { header: 'Tipe', align: 'center', width: 12 },
          { header: 'Kode Unit', width: 14 },
          { header: 'HM Awal', align: 'right', numFmt: '#,##0.00', width: 13 },
          { header: 'HM Akhir', align: 'right', numFmt: '#,##0.00', width: 13 },
          { header: 'Jam Jalan', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'Solar (L)', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'L/Jam', align: 'right', numFmt: '#,##0.00', width: 13 },
          { header: 'Efisiensi', align: 'center', width: 14 },
          { header: 'Operator', width: 18 },
          { header: 'Keterangan', width: 30 },
        ],
        rows: monthlyFuelLogs.map((l) => [
          formatDateShort(l.tanggal),
          l.unitType,
          l.kodeUnit,
          l.hmAwal,
          l.hmAkhir,
          l.jamJalan,
          l.solarLiter,
          l.konsumsiPerJam,
          l.statusEfisiensi,
          l.operator,
          l.keterangan || '-',
        ]),
      },
      {
        sheetName: 'Kartu Stok Operasional',
        title: `RINGKASAN & MUTASI SOLAR, PLASTIK WRAPP, PALLET BIL & PALLET EX IMPORT (${monthLabel})`,
        subtitle: `Solar: ${consumableSummaries.SOLAR.saldoSaatIni} L | Plastik Wrapp: ${consumableSummaries.PLASTIK_WRAPP.saldoSaatIni} Roll | Pallet Bil: ${consumableSummaries.PALLET_BIL.saldoSaatIni} Pcs | Pallet Ex Import: ${consumableSummaries.PALLET_EX_IMPORT.saldoSaatIni} Pcs`,
        tableName: 'TblBulananPerlengkapan',
        columns: [
          { header: 'Tanggal', align: 'center', width: 14 },
          { header: 'Item Operasional', width: 22 },
          { header: 'Mutasi', align: 'center', width: 12 },
          { header: 'Jumlah', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'Satuan', align: 'center', width: 12 },
          { header: 'Saldo Akhir', align: 'right', numFmt: '#,##0.00', width: 15 },
          { header: 'Unit / Referensi', width: 24 },
          { header: 'PIC', width: 18 },
          { header: 'Keterangan', width: 32 },
        ],
        rows: monthlyConsumables.map((c) => [
          formatDateShort(c.tanggal),
          CONSUMABLE_META[c.kategori].label,
          c.tipe,
          c.jumlah,
          c.satuan,
          c.saldoSetelah,
          c.referensiUnit || '-',
          c.pic,
          c.keterangan || '-',
        ]),
      },
    ]);
  };

  const showSection = (key: ReportSection) => section === key;

  const runExport = async (id: string, label: string, fn: () => Promise<void>) => {
    setBusyExportId(id);
    setExportNotice('');
    try {
      await fn();
      setExportNotice(`File Excel "${label}" berhasil diunduh.`);
    } catch (err) {
      setExportNotice(
        err instanceof Error && err.message ? err.message : `Gagal mengunduh "${label}".`,
      );
    } finally {
      setBusyExportId('');
    }
  };

  const monthArg = exportScope === 'bulan' ? selectedMonth : undefined;

  const exportCards: Array<{
    id: string;
    group: string;
    title: string;
    desc: string;
    countText: string;
    supportsPeriod: boolean;
    action: () => Promise<void>;
  }> = [
    {
      id: 'bulanan-lengkap',
      group: 'Laporan Utama',
      title: 'Laporan Bulanan Lengkap (8 Sheet)',
      desc: 'Gabungan rekap stok, barang masuk/keluar, inspeksi, solar & HM, serta kartu stok operasional.',
      countText: `Periode ${monthLabel}`,
      supportsPeriod: false,
      action: exportExcel,
    },
    {
      id: 'stok-fifo',
      group: 'Stok & Gudang',
      title: 'Stok Aktif FIFO',
      desc: 'Seluruh batch stok aktif urut prioritas tanggal masuk tertua.',
      countText: `${data.stockBatches.filter((b) => b.sisaZak > 0).length} batch aktif`,
      supportsPeriod: false,
      action: () => exportStokFifoExcel(data),
    },
    {
      id: 'kartu-stok-barang',
      group: 'Stok & Gudang',
      title: 'Kartu Stok Barang',
      desc: 'Riwayat mutasi masuk dan keluar per kode SKU.',
      countText: `${data.inboundLogs.length + data.outboundLogs.length} mutasi`,
      supportsPeriod: true,
      action: () => exportKartuStokBarangExcel(data, monthArg),
    },
    {
      id: 'stok-opname',
      group: 'Stok & Gudang',
      title: 'Riwayat Stok Opname',
      desc: 'Hasil hitung fisik gudang, selisih, dan status penyesuaian.',
      countText: `${(data.stockOpnameLogs || []).length} log opname`,
      supportsPeriod: true,
      action: () => exportStokOpnameExcel(data, monthArg),
    },
    {
      id: 'barang-masuk',
      group: 'Operasional Bongkar Muat',
      title: 'Catatan Barang Masuk',
      desc: 'Detail penerimaan barang, nomor Sage, lot, pemasok, dan lokasi.',
      countText: `${data.inboundLogs.length} transaksi`,
      supportsPeriod: true,
      action: () => exportInboundExcel(data, monthArg),
    },
    {
      id: 'barang-keluar',
      group: 'Operasional Bongkar Muat',
      title: 'Catatan Barang Keluar',
      desc: 'Detail pengiriman DO keluar, customer, lot, dan checker.',
      countText: `${data.outboundLogs.length} transaksi`,
      supportsPeriod: true,
      action: () => exportOutboundExcel(data, monthArg),
    },
    {
      id: 'retur-customer',
      group: 'Operasional Bongkar Muat',
      title: 'Retur Barang Customer',
      desc: 'Daftar retur beserta status dan tanggal penggantian.',
      countText: `${(data.customerReturns || []).length} retur`,
      supportsPeriod: true,
      action: () => exportCustomerReturnsExcel(data, monthArg),
    },
    {
      id: 'rincian-transaksi',
      group: 'Transaksi & Biaya',
      title: 'Rincian Transaksi (3 Bagian)',
      desc: 'Bukit, Alokasi, dan Tokoplas lengkap dengan durasi dan kerani.',
      countText: `${(data.transactionDetails || []).length} transaksi`,
      supportsPeriod: true,
      action: () => exportTransactionsExcel(data, monthArg),
    },
    {
      id: 'over-stapel',
      group: 'Transaksi & Biaya',
      title: 'Over Stapel Barang',
      desc: 'Kegiatan over stapel yang masuk tagihan bagian Bukit.',
      countText: `${(data.overStapelLogs || []).length} entri`,
      supportsPeriod: true,
      action: () => exportOverStapelExcel(data, monthArg),
    },
    {
      id: 'pembayaran-tagihan',
      group: 'Transaksi & Biaya',
      title: 'Tagihan Pembayaran (Format Resmi)',
      desc: 'Rekap biaya bongkar muat & over stapel siap tanda tangan.',
      countText: 'Format PT. BMM',
      supportsPeriod: true,
      action: () => exportPaymentTagihanExcel(data, monthArg),
    },
    {
      id: 'solar-hm',
      group: 'Solar, Perlengkapan & Inspeksi',
      title: 'Laporan Solar & HM Unit',
      desc: 'Ringkasan efisiensi dan log pengisian solar Forklift & Genset.',
      countText: `${(data.fuelUsageLogs || []).length} log solar`,
      supportsPeriod: true,
      action: () => exportFuelUsageExcel(data, monthArg),
    },
    {
      id: 'kartu-stok-ops',
      group: 'Solar, Perlengkapan & Inspeksi',
      title: 'Kartu Stok Operasional (5 Sheet)',
      desc: 'Mutasi Solar, Plastik Wrapp, Pallet Bil, dan Pallet Ex Import.',
      countText: `${(data.consumableStockLogs || []).length} mutasi`,
      supportsPeriod: true,
      action: () => exportConsumablesExcel(data, monthArg),
    },
    {
      id: 'inspeksi-semua',
      group: 'Solar, Perlengkapan & Inspeksi',
      title: 'Inspeksi & Kebersihan Semua Unit',
      desc: 'Daftar unit dan riwayat cek APAR, Forklift, Genset, Wrapp, Bangunan, OB.',
      countText: `${data.inspectionLogs.length} log inspeksi`,
      supportsPeriod: true,
      action: () => exportAllInspectionsExcel(data, monthArg),
    },
    {
      id: 'aging-stok',
      group: 'Stok & Gudang',
      title: 'Aging Stok (Barang Mengendap)',
      desc: 'Daftar seluruh batch aktif diurutkan dari umur simpan terlama (0–30, 31–60, 61–90, >90 hari).',
      countText: `${data.stockBatches.filter((b) => b.sisaZak > 0).length} batch aktif`,
      supportsPeriod: false,
      action: () => exportAgingStokExcel(data),
    },
    {
      id: 'perawatan-unit',
      group: 'Solar, Perlengkapan & Inspeksi',
      title: 'Jadwal & Biaya Perawatan Unit',
      desc: 'Status servis berkala (HM & tanggal) serta riwayat biaya perbaikan Forklift, Genset, Mesin Wrapp.',
      countText: `${(data.maintenanceLogs || []).length} log servis`,
      supportsPeriod: true,
      action: () => exportMaintenanceExcel(data, monthArg),
    },
    ...(canManage
      ? [
          {
            id: 'audit-trail',
            group: 'Kontrol & Audit Pimpinan',
            title: 'Audit Trail (Log Aktivitas)',
            desc: 'Catatan permanen seluruh perubahan, penambahan, dan penghapusan data oleh setiap jabatan.',
            countText: `${(data.auditLogs || []).length} log`,
            supportsPeriod: true,
            action: () => exportAuditTrailExcel(data, monthArg),
          },
        ]
      : []),
    {
      id: 'master-data',
      group: 'Master Data',
      title: 'Master Data WMS (4 Sheet)',
      desc: 'Ekspor Master SKU, Master Lokasi, Master Customer, dan Riwayat Lot.',
      countText: `${data.skus.length} SKU · ${data.locations.length} lokasi`,
      supportsPeriod: false,
      action: () => exportMasterDataExcel(data),
    },
  ];

  const exportGroups = Array.from(new Set(exportCards.map((c) => c.group)));

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Navigasi Utama Hub Laporan & Rekap */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center gap-1.5 no-print">
        {(
          [
            { id: 'eksekutif', label: 'Ringkasan Eksekutif & Tren', icon: TrendingUp },
            { id: 'bulanan', label: 'Laporan Bulanan WMS', icon: FileSpreadsheet },
            { id: 'rekap-kpi', label: 'Rekap KPI Karyawan', icon: Award },
            { id: 'rekap-cuti', label: 'Rekap Cuti & Ijin', icon: CalendarOff },
            { id: 'export-center', label: 'Pusat Export Excel', icon: FolderDown },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = hubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setHubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0F3D24] text-amber-300'
                  : 'text-slate-700 hover:bg-emerald-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-amber-300' : 'text-emerald-700'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {hubTab === 'eksekutif' && <ExecutiveTrendsPanel data={data} />}

      {hubTab === 'rekap-kpi' && (
        <KpiView
          data={data}
          canManage={canManage}
          evaluatorLabel={evaluatorLabel}
          onReload={onReload}
          mode="rekap"
        />
      )}

      {hubTab === 'rekap-cuti' && (
        <LeaveAttendanceView
          data={data}
          canManage={canManage}
          onReload={onReload}
          mode="rekap"
        />
      )}

      {hubTab === 'export-center' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Pusat Export Excel Terpusat
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Semua unduhan laporan Excel dari seluruh menu WMS dikumpulkan di halaman ini.
                Untuk export KPI &amp; Cuti/Ijin sesuai periode mingguan/2 mingguan/bulanan, buka tab{' '}
                <button
                  type="button"
                  onClick={() => setHubTab('rekap-kpi')}
                  className="font-semibold text-emerald-800 underline"
                >
                  Rekap KPI
                </button>{' '}
                atau{' '}
                <button
                  type="button"
                  onClick={() => setHubTab('rekap-cuti')}
                  className="font-semibold text-emerald-800 underline"
                >
                  Rekap Cuti &amp; Ijin
                </button>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setExportScope('bulan')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                    exportScope === 'bulan'
                      ? 'bg-[#0F3D24] text-amber-300'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bulan {monthLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setExportScope('semua')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                    exportScope === 'semua'
                      ? 'bg-[#0F3D24] text-amber-300'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua Data
                </button>
              </div>
              {exportScope === 'bulan' && (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono bg-white"
                />
              )}
            </div>
          </div>

          {exportNotice && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{exportNotice}</span>
            </div>
          )}

          {exportGroups.map((group) => (
            <div key={group} className="space-y-2.5">
              <div className="text-xs font-bold text-slate-700 tracking-wide uppercase px-1">
                {group}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {exportCards
                  .filter((c) => c.group === group)
                  .map((card) => {
                    const isBusy = busyExportId === card.id;
                    return (
                      <div
                        key={card.id}
                        className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-bold text-slate-900">{card.title}</div>
                            <span className="text-[11px] font-mono text-emerald-800 whitespace-nowrap shrink-0">
                              {card.supportsPeriod && exportScope === 'bulan'
                                ? monthLabel
                                : card.countText}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 leading-relaxed">{card.desc}</p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(busyExportId)}
                          onClick={() => void runExport(card.id, card.title, card.action)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Menyiapkan File...' : 'Export Excel'}</span>
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      )}

      {hubTab === 'bulanan' && (
        <>
      {/* Toolbar Periode & Filter Bagian */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <label className="text-xs font-semibold text-slate-700">Periode Laporan:</label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono flex-1 sm:flex-none"
            />
          </div>
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
            <button
              type="button"
              onClick={() => void exportExcel()}
              className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="truncate">Export Excel (8 Sheet)</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          {(
            [
              { id: 'stok', label: 'Stok, Masuk & Keluar' },
              { id: 'solar', label: 'Solar & HM (Forklift/Genset)' },
              { id: 'perlengkapan', label: 'Kartu Stok Solar, Wrapp & Pallet' },
              { id: 'inspeksi', label: 'Jadwal & Hasil Inspeksi' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                section === tab.id
                  ? 'bg-[#0F3D24] text-amber-300 font-semibold'
                  : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ringkasan KPI Bulanan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Barang Masuk ({monthLabel})</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-800 mt-1">
            {totals.masuk.toLocaleString('id-ID')} zak
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {(totals.masuk * KG_PER_ZAK).toLocaleString('id-ID')} kg · {monthlyInbound.length} transaksi
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Barang Keluar ({monthLabel})</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {totals.keluar.toLocaleString('id-ID')} zak
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {(totals.keluar * KG_PER_ZAK).toLocaleString('id-ID')} kg · {monthlyOutbound.length} pengambilan
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Stok Akhir Aktif Saat Ini</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totals.akhir.toLocaleString('id-ID')} zak
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {(totals.akhir * KG_PER_ZAK).toLocaleString('id-ID')} kg ({data.skus.length} SKU / {data.locations.length} lokasi)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Inspeksi &amp; Kebersihan ({monthLabel})</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {monthlyInspectionLogs.length} pemeriksaan
          </div>
          <div className="text-xs text-slate-500">
            {inspectionSummary.reduce((s, r) => s + r.layak, 0)} unit layak ·{' '}
            {inspectionSummary.reduce((s, r) => s + r.bermasalah, 0)} perlu tindakan
          </div>
        </div>
      </div>

      {/* Section: Rekap Stok + Barang Masuk + Barang Keluar */}
      {showSection('stok') && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-[#0F3D24] text-white">
              <h3 className="text-sm font-semibold">
                Rekapitulasi Pergerakan Stok Bulanan per SKU ({monthLabel})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {skuMonthlySummary.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Belum ada data SKU untuk laporan bulan ini.
                </div>
              ) : (
                skuMonthlySummary.map((r) => (
                  <div key={r.kodeSku} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-xs font-bold text-emerald-900">{r.kodeSku}</div>
                        <div className="text-xs font-semibold text-slate-900">{r.namaBarang}</div>
                        <div className="text-[11px] text-slate-500">{r.grade}</div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="text-xs font-bold text-slate-900">{r.stokAkhirZak.toLocaleString('id-ID')} zak</div>
                        <div className="text-[10px] text-slate-500">Stok Aktif</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <div>
                        <span className="text-slate-500 font-sans">Masuk: </span>
                        <span className="font-semibold text-emerald-800">{r.masukZak.toLocaleString('id-ID')} zak</span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 font-sans">Keluar: </span>
                        <span className="font-semibold text-amber-800">{r.keluarZak.toLocaleString('id-ID')} zak</span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono">
                      Bukit: {r.bukitZak} · Alokasi: {r.alokasiZak} · Tokoplas: {r.tokoplasZak}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Kode SKU</th>
                    <th className="py-3 px-4 font-semibold">Nama Barang</th>
                    <th className="py-3 px-4 font-semibold text-right">Masuk (Zak / Kg)</th>
                    <th className="py-3 px-4 font-semibold text-right">Keluar (Zak / Kg)</th>
                    <th className="py-3 px-4 font-semibold text-right">Stok Aktif (Zak / Kg)</th>
                    <th className="py-3 px-4 font-semibold text-right">Transaksi: Bukit / Alokasi / Tokoplas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {skuMonthlySummary.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Belum ada data SKU untuk laporan bulan ini.
                      </td>
                    </tr>
                  ) : (
                    skuMonthlySummary.map((r) => (
                      <tr key={r.kodeSku} className="hover:bg-emerald-50/30">
                        <td className="py-2.5 px-4 font-mono font-bold text-emerald-900">{r.kodeSku}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{r.namaBarang}</div>
                          <div className="text-[11px] text-slate-500">{r.grade}</div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-800">
                          <div className="font-semibold">{r.masukZak.toLocaleString('id-ID')} zak</div>
                          <div className="text-[11px] text-slate-500">
                            {(r.masukZak * KG_PER_ZAK).toLocaleString('id-ID')} kg
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                          <div className="font-semibold">{r.keluarZak.toLocaleString('id-ID')} zak</div>
                          <div className="text-[11px] text-slate-500">
                            {(r.keluarZak * KG_PER_ZAK).toLocaleString('id-ID')} kg
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          <div className="font-bold">{r.stokAkhirZak.toLocaleString('id-ID')} zak</div>
                          <div className="text-[11px] text-slate-500">
                            {(r.stokAkhirZak * KG_PER_ZAK).toLocaleString('id-ID')} kg
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {r.bukitZak} / {r.alokasiZak} / {r.tokoplasZak}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Detail Barang Masuk ({monthLabel})
              </h3>
              <span className="text-xs font-mono text-emerald-800 font-semibold">
                {monthlyInbound.length} transaksi
              </span>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {monthlyInbound.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Tidak ada barang masuk pada bulan {monthLabel}.
                </div>
              ) : (
                monthlyInbound.map((l) => (
                  <div key={l.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatDateShort(l.tanggalMasuk)} · {l.noTransaksiSage || 'Tanpa Sage'}
                        </div>
                        <div className="text-xs font-bold text-slate-900 mt-0.5">
                          {l.kodeSku} · {l.namaBarang}
                        </div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="text-xs font-bold text-emerald-800">{l.jumlahZak} zak</div>
                        <div className="text-[10px] text-slate-500">{l.lokasi}</div>
                      </div>
                    </div>
                    <LotBadges lot={l.lot} lotDetails={l.lotDetails} showLocation compact />
                    <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600 gap-1">
                      <span>{l.asalPemasok} · Checker: {l.checker}</span>
                      <span className="font-semibold text-slate-700">{l.jenis}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal</th>
                    <th className="py-3 px-4 font-semibold">No Transaksi Sage</th>
                    <th className="py-3 px-4 font-semibold">SKU &amp; Barang</th>
                    <th className="py-3 px-4 font-semibold text-right">Zak / Kg</th>
                    <th className="py-3 px-4 font-semibold">Lot / Pemasok</th>
                    <th className="py-3 px-4 font-semibold">Lokasi</th>
                    <th className="py-3 px-4 font-semibold">Checker</th>
                    <th className="py-3 px-4 font-semibold">Jenis</th>
                    <th className="py-3 px-4 font-semibold">Jabatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyInbound.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Tidak ada barang masuk pada bulan {monthLabel}.
                      </td>
                    </tr>
                  ) : (
                    monthlyInbound.map((l) => (
                      <tr key={l.id} className="hover:bg-emerald-50/30">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{formatDateShort(l.tanggalMasuk)}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-900">{l.noTransaksiSage || '-'}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-bold text-emerald-900">{l.kodeSku}</div>
                          <div className="text-slate-700">{l.namaBarang}</div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">{l.jumlahZak} zak</div>
                          <div className="text-[11px] text-slate-500">{l.jumlahKg.toLocaleString('id-ID')} kg</div>
                        </td>
                        <td className="py-2.5 px-4 space-y-1">
                          <LotBadges lot={l.lot} lotDetails={l.lotDetails} showLocation compact />
                          <div className="text-[11px] text-slate-500">{l.asalPemasok}</div>
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-emerald-800">{l.lokasi}</td>
                        <td className="py-2.5 px-4 text-slate-800">{l.checker}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-700">{l.jenis}</td>
                        <td className="py-2.5 px-4 text-slate-600">{l.diisiOlehJabatan || 'Admin Gudang'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Detail Barang Keluar FIFO ({monthLabel})
              </h3>
              <span className="text-xs font-mono text-amber-800 font-semibold">
                {monthlyOutbound.length} pengambilan
              </span>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {monthlyOutbound.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Tidak ada barang keluar pada bulan {monthLabel}.
                </div>
              ) : (
                monthlyOutbound.map((l) => (
                  <div key={l.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatDateShort(l.tanggalKeluar)} · {l.noDo}
                        </div>
                        <div className="text-xs font-bold text-slate-900 mt-0.5">
                          {l.kodeSku} · {l.namaBarang}
                        </div>
                        <div className="text-[11px] text-slate-600">{l.namaCustomer}</div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="text-xs font-bold text-amber-800">{l.jumlahZak} zak</div>
                        <div className="text-[10px] text-emerald-800 font-semibold">{l.lokasi}</div>
                      </div>
                    </div>
                    <LotBadges lot={l.lot} lotDetails={l.lotDetails} compact />
                    <div className="text-[11px] text-slate-500">
                      {l.metodePengambilan} · Checker: {l.checker}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal</th>
                    <th className="py-3 px-4 font-semibold">No DO</th>
                    <th className="py-3 px-4 font-semibold">SKU &amp; Barang</th>
                    <th className="py-3 px-4 font-semibold">Customer</th>
                    <th className="py-3 px-4 font-semibold">Lokasi / Lot</th>
                    <th className="py-3 px-4 font-semibold text-right">Zak / Kg</th>
                    <th className="py-3 px-4 font-semibold">Metode</th>
                    <th className="py-3 px-4 font-semibold">Checker</th>
                    <th className="py-3 px-4 font-semibold">Jabatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyOutbound.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Tidak ada barang keluar pada bulan {monthLabel}.
                      </td>
                    </tr>
                  ) : (
                    monthlyOutbound.map((l) => (
                      <tr key={l.id} className="hover:bg-emerald-50/30">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{formatDateShort(l.tanggalKeluar)}</td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{l.noDo}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-bold text-emerald-900">{l.kodeSku}</div>
                          <div className="text-slate-700">{l.namaBarang}</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{l.namaCustomer}</td>
                        <td className="py-2.5 px-4 space-y-1">
                          <div className="font-mono font-semibold text-emerald-800">{l.lokasi}</div>
                          <LotBadges lot={l.lot} lotDetails={l.lotDetails} compact />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">{l.jumlahZak} zak</div>
                          <div className="text-[11px] text-slate-500">{l.jumlahKg.toLocaleString('id-ID')} kg</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{l.metodePengambilan}</td>
                        <td className="py-2.5 px-4 text-slate-800">{l.checker}</td>
                        <td className="py-2.5 px-4 text-slate-600">{l.diisiOlehJabatan || 'Admin Gudang'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Section: Laporan Pemakaian Solar & HM (Forklift & Genset) */}
      {showSection('solar') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-[#0F3D24] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                Laporan Pemakaian Solar &amp; Jam Jalan HM Forklift &amp; Genset ({monthLabel})
              </h3>
              <p className="text-[11px] text-emerald-200">
                Total Solar: {fuelTotals.totalSolar} L (Forklift {fuelTotals.flSolar} L / {fuelTotals.flJam} jam · Genset {fuelTotals.gsSolar} L / {fuelTotals.gsJam} jam)
              </p>
            </div>
            <span className="text-xs font-mono text-amber-300 font-semibold whitespace-nowrap">
              {fuelTotals.borosCount > 0 ? `${fuelTotals.borosCount} Unit Boros` : 'Efisiensi Normal/Irit'}
            </span>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {[...forkliftFuelSummary.map((r) => ({ ...r, tipe: 'FORKLIFT' })), ...gensetFuelSummary.map((r) => ({ ...r, tipe: 'GENSET' }))].map((r) => (
              <div key={`${r.tipe}_${r.kodeUnit}`} className="p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-emerald-900">
                      {r.kodeUnit} · <span className="text-slate-600">{r.tipe}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900">{r.namaUnit}</div>
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      r.statusEfisiensi === 'Boros'
                        ? 'text-red-700'
                        : r.statusEfisiensi === 'Irit'
                          ? 'text-emerald-700'
                          : 'text-slate-700'
                    }`}
                  >
                    {r.jumlahCatatan === 0 ? 'Belum Ada Data' : r.statusEfisiensi}
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-700 bg-slate-50 rounded px-2.5 py-1.5">
                  HM {r.hmAwalMin ?? '-'}–{r.hmAkhirMax ?? '-'} · {r.totalJamJalan} jam · {r.totalSolarLiter} L ({r.rataKonsumsiPerJam} L/jam)
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">Tipe</th>
                  <th className="py-3 px-4 font-semibold">Kode Unit</th>
                  <th className="py-3 px-4 font-semibold">Nama Unit</th>
                  <th className="py-3 px-4 font-semibold text-right">HM Awal – Akhir</th>
                  <th className="py-3 px-4 font-semibold text-right">Jam Jalan (HM)</th>
                  <th className="py-3 px-4 font-semibold text-right">Solar (Liter)</th>
                  <th className="py-3 px-4 font-semibold text-right">Konsumsi (L/Jam)</th>
                  <th className="py-3 px-4 font-semibold">Efisiensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...forkliftFuelSummary.map((r) => ({ ...r, tipe: 'FORKLIFT' })), ...gensetFuelSummary.map((r) => ({ ...r, tipe: 'GENSET' }))].map((r) => (
                  <tr key={`${r.tipe}_${r.kodeUnit}`} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono text-slate-600">{r.tipe}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-emerald-900">{r.kodeUnit}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{r.namaUnit}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {r.hmAwalMin !== null && r.hmAkhirMax !== null ? `${r.hmAwalMin} – ${r.hmAkhirMax}` : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {r.totalJamJalan.toLocaleString('id-ID')} jam
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-800">
                      {r.totalSolarLiter.toLocaleString('id-ID')} L
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {r.rataKonsumsiPerJam.toLocaleString('id-ID')} L/jam
                    </td>
                    <td className="py-2.5 px-4">
                      {r.jumlahCatatan === 0 ? (
                        <span className="text-slate-400">Belum ada input</span>
                      ) : (
                        <span
                          className={
                            r.statusEfisiensi === 'Boros'
                              ? 'font-bold text-red-700'
                              : r.statusEfisiensi === 'Irit'
                                ? 'font-bold text-emerald-700'
                                : 'font-semibold text-slate-800'
                          }
                        >
                          {r.statusEfisiensi}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section: Kartu Stok Solar, Plastik Wrapp, Pallet Bil & Pallet Ex Import */}
      {showSection('perlengkapan') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Kartu Stok Solar, Plastik Wrapp, Pallet Bil &amp; Pallet Ex Import ({monthLabel})
              </h3>
              <p className="text-[11px] text-slate-500">
                Saldo aktual &amp; riwayat mutasi perlengkapan operasional gudang bulan terpilih.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-emerald-800 whitespace-nowrap">
              {monthlyConsumables.length} mutasi bulan ini
            </span>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border-b border-slate-200 bg-slate-50/40">
            {(
              ['SOLAR', 'PLASTIK_WRAPP', 'PALLET_BIL', 'PALLET_EX_IMPORT'] as ConsumableCategory[]
            ).map((cat) => {
              const s = consumableSummaries[cat];
              return (
                <div key={cat} className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
                  <div className="text-xs font-semibold text-slate-800">{s.label}</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                    {s.saldoSaatIni.toLocaleString('id-ID')}{' '}
                    <span className="text-xs font-medium text-slate-600">{s.satuan}</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    +{s.masukBulanIni} · -{s.keluarBulanIni} ({s.isLow ? 'Menipis' : 'Aman'})
                  </div>
                </div>
              );
            })}
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {monthlyConsumables.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Belum ada mutasi stok perlengkapan pada bulan {monthLabel}.
              </div>
            ) : (
              monthlyConsumables.map((c) => (
                <div key={c.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500">{formatDateShort(c.tanggal)}</span>
                    <span className={c.tipe === 'Masuk' ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                      {c.tipe === 'Masuk' ? '+' : '-'}{c.jumlah} {c.satuan}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900">
                    {CONSUMABLE_META[c.kategori].label} · Saldo: {c.saldoSetelah} {c.satuan}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {c.referensiUnit || '-'} · PIC: {c.pic}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">Tanggal</th>
                  <th className="py-3 px-4 font-semibold">Item Operasional</th>
                  <th className="py-3 px-4 font-semibold">Mutasi</th>
                  <th className="py-3 px-4 font-semibold text-right">Jumlah</th>
                  <th className="py-3 px-4 font-semibold text-right">Saldo Setelah</th>
                  <th className="py-3 px-4 font-semibold">Unit / Referensi</th>
                  <th className="py-3 px-4 font-semibold">PIC &amp; Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlyConsumables.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Belum ada mutasi stok perlengkapan pada bulan {monthLabel}.
                    </td>
                  </tr>
                ) : (
                  monthlyConsumables.map((c) => (
                    <tr key={c.id} className="hover:bg-emerald-50/30">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{formatDateShort(c.tanggal)}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        {CONSUMABLE_META[c.kategori].label}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">
                        <span className={c.tipe === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'}>
                          {c.tipe}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">
                        {c.tipe === 'Masuk' ? '+' : '-'}{c.jumlah.toLocaleString('id-ID')} {c.satuan}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                        {c.saldoSetelah.toLocaleString('id-ID')} {c.satuan}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{c.referensiUnit || '-'}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{c.pic}</div>
                        {c.keterangan && <div className="text-[11px] text-slate-500">{c.keterangan}</div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section: Inspeksi & Kebersihan + Detail Hasil Pemeriksaan Semua Jabatan */}
      {showSection('inspeksi') && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Rekapitulasi Jadwal &amp; Kepatuhan Inspeksi ({monthLabel})
              </h3>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {inspectionSummary.map((row) => (
                <div key={row.label} className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {row.label} · <span className="text-emerald-800">{row.frequency}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">PIC: {row.picRole}</div>
                  </div>
                  <div className="text-right font-mono text-[11px] space-y-0.5">
                    <div className="font-semibold text-emerald-800">
                      {row.checkedInMonth}x cek ({row.totalUnit} unit)
                    </div>
                    <div>
                      <span className="text-emerald-700">{row.layak} layak</span> ·{' '}
                      <span className={row.dueCount > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'}>
                        {row.dueCount} jatuh tempo
                      </span>{' '}
                      ·{' '}
                      <span className={row.bermasalah > 0 ? 'text-red-700 font-bold' : 'text-slate-500'}>
                        {row.bermasalah} bermasalah
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Modul Pemeriksaan</th>
                    <th className="py-3 px-4 font-semibold">Jadwal</th>
                    <th className="py-3 px-4 font-semibold">Jabatan Penanggung Jawab</th>
                    <th className="py-3 px-4 font-semibold text-right">Total Unit/Area</th>
                    <th className="py-3 px-4 font-semibold text-right">Cek Bulan Ini</th>
                    <th className="py-3 px-4 font-semibold text-right">Jatuh Tempo</th>
                    <th className="py-3 px-4 font-semibold text-right">Kondisi Layak</th>
                    <th className="py-3 px-4 font-semibold text-right">Perlu Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectionSummary.map((row) => (
                    <tr key={row.label} className="hover:bg-emerald-50/30">
                      <td className="py-2.5 px-4 font-medium text-slate-900">{row.label}</td>
                      <td className="py-2.5 px-4 font-semibold text-emerald-800">{row.frequency}</td>
                      <td className="py-2.5 px-4 text-slate-700">{row.picRole}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.totalUnit}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-800 font-semibold">
                        {row.checkedInMonth}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        <span className={row.dueCount > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                          {row.dueCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {row.layak}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        <span className={row.bermasalah > 0 ? 'text-red-700' : 'text-slate-500'}>
                          {row.bermasalah}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Detail Hasil Pemeriksaan Semua Jabatan ({monthLabel})
              </h3>
              <span className="text-xs font-mono font-semibold text-emerald-800 shrink-0">
                {monthlyInspectionLogs.length} log cek
              </span>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {monthlyInspectionLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Belum ada pemeriksaan unit/area yang dicatat pada bulan {monthLabel}.
                </div>
              ) : (
                monthlyInspectionLogs.map((l) => (
                  <div key={l.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatDateShort(l.tanggalCek)} · {getInspectionLabel(l.kategori)}
                        </div>
                        <div className="text-xs font-bold text-slate-900 mt-0.5">
                          {l.kodeUnit} · {l.namaUnit}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          l.statusKondisi === 'Layak'
                            ? 'text-emerald-700'
                            : l.statusKondisi === 'Perlu Perbaikan'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {l.statusKondisi}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Petugas: {l.petugas} ({l.diisiOlehJabatan || getInspectionDefaultRole(l.kategori)})
                    </div>
                    <div className="text-[11px] text-slate-700 bg-slate-50 rounded px-2.5 py-1.5">
                      {l.hasilChecklist}
                    </div>
                    {l.catatan && <div className="text-[11px] text-slate-500">Catatan: {l.catatan}</div>}
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal Cek</th>
                    <th className="py-3 px-4 font-semibold">Modul</th>
                    <th className="py-3 px-4 font-semibold">Jabatan</th>
                    <th className="py-3 px-4 font-semibold">Unit / Area</th>
                    <th className="py-3 px-4 font-semibold">Petugas</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Hasil Checklist &amp; Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyInspectionLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        Belum ada pemeriksaan unit/area yang dicatat pada bulan {monthLabel}.
                      </td>
                    </tr>
                  ) : (
                    monthlyInspectionLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-emerald-50/30">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{formatDateShort(l.tanggalCek)}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          {getInspectionLabel(l.kategori)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          {l.diisiOlehJabatan || getInspectionDefaultRole(l.kategori)}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="font-mono font-bold text-emerald-900">{l.kodeUnit}</span> ·{' '}
                          <span className="text-slate-800">{l.namaUnit}</span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{l.petugas}</td>
                        <td className="py-2.5 px-4 font-semibold">
                          <span
                            className={
                              l.statusKondisi === 'Layak'
                                ? 'text-emerald-700'
                                : l.statusKondisi === 'Perlu Perbaikan'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }
                          >
                            {l.statusKondisi}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-700">{l.hasilChecklist}</div>
                          {l.catatan && (
                            <div className="text-[11px] text-slate-500 mt-0.5">Catatan: {l.catatan}</div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
        </>
      )}
    </div>
  );
};
