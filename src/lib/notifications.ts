import {
  getInspectionDueStatus,
  summarizeConsumables,
  summarizeFuelByUnit,
} from './operationalUtils';
import { WmsDataset } from '../services/wmsService';
import { ConsumableCategory } from '../types/wms';

export type NotificationSeverity = 'kritis' | 'peringatan' | 'info';

export interface WmsNotification {
  id: string;
  severity: NotificationSeverity;
  kategori:
    | 'FIFO Stok'
    | 'Kapasitas Gudang'
    | 'Bongkar Muat'
    | 'Inspeksi Fasilitas'
    | 'Solar & Perlengkapan';
  judul: string;
  pesan: string;
  targetMenu: string;
}

function categoryToMenu(kategori: string): string {
  switch (kategori) {
    case 'APAR':
      return 'cek-apar';
    case 'FORKLIFT':
      return 'cek-forklift';
    case 'GENSET':
      return 'cek-genset';
    case 'MESIN_WRAPP':
      return 'cek-mesin-wrapp';
    case 'BANGUNAN':
      return 'cek-bangunan';
    default:
      return 'cek-kebersihan';
  }
}

export function generateWmsNotifications(data: WmsDataset): WmsNotification[] {
  const alerts: WmsNotification[] = [];
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const currentMonth = todayStr.slice(0, 7);

  // 1. Peringatan Umur Stok FIFO (>= 25 hari di gudang)
  const agingBatches = data.stockBatches.filter((b) => {
    if (b.sisaZak <= 0 || b.status === 'Habis') return false;
    const entry = new Date(b.tanggalMasuk);
    const diffDays = Math.floor((today.getTime() - entry.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays >= 25;
  });

  if (agingBatches.length > 0) {
    const oldest = [...agingBatches].sort((a, b) => a.tanggalMasuk.localeCompare(b.tanggalMasuk))[0];
    alerts.push({
      id: 'fifo-aging',
      severity: 'peringatan',
      kategori: 'FIFO Stok',
      judul: `${agingBatches.length} Batch Stok Menua (>= 25 Hari)`,
      pesan: `Prioritaskan pengeluaran batch tertua ${oldest.kodeSku} di lokasi ${oldest.lokasiKode} (masuk ${oldest.tanggalMasuk}, sisa ${oldest.sisaZak} zak).`,
      targetMenu: 'stok-fifo',
    });
  }

  // 2. Peringatan Kapasitas Lokasi Hampir Penuh (>= 85%)
  const occupiedMap = new Map<string, number>();
  for (const b of data.stockBatches) {
    if (b.sisaZak > 0 && b.status === 'Tersedia') {
      occupiedMap.set(b.lokasiKode, (occupiedMap.get(b.lokasiKode) ?? 0) + b.sisaZak);
    }
  }
  const nearFullLocs = data.locations.filter((loc) => {
    const used = occupiedMap.get(loc.kodeArea) ?? 0;
    return loc.kapasitasMaksimalZak > 0 && used / loc.kapasitasMaksimalZak >= 0.85;
  });

  if (nearFullLocs.length > 0) {
    alerts.push({
      id: 'capacity-high',
      severity: 'peringatan',
      kategori: 'Kapasitas Gudang',
      judul: `${nearFullLocs.length} Lokasi Kapasitas >= 85%`,
      pesan: `Lokasi ${nearFullLocs.slice(0, 4).map((l) => l.kodeArea).join(', ')} mendekati kapasitas maksimal.`,
      targetMenu: 'master-lokasi',
    });
  }

  // 3. Antrian Bongkar Muat & Jadwal Menunggu Proses
  const activeQueues = data.dockQueues.filter((q) => q.status !== 'Selesai');
  if (activeQueues.length > 0) {
    const waitingGate = activeQueues.filter((q) => !q.jamMasuk || !q.petugasSatpam);
    alerts.push({
      id: 'dock-queue-pending',
      severity: 'info',
      kategori: 'Bongkar Muat',
      judul: `${activeQueues.length} Antrian Bongkar Muat Aktif`,
      pesan:
        waitingGate.length > 0
          ? `${waitingGate.length} kendaraan belum tercatat jam masuk/satpam di pos keamanan.`
          : 'Semua kendaraan dalam antrian sudah tercatat petugas satpam, siap diproses checker.',
      targetMenu: 'antrian-bongkar-muat',
    });
  }

  // 4. Inspeksi Fasilitas (Kondisi Bermasalah, APAR Kadaluarsa, & Jadwal Harian/Mingguan/Bulanan)
  const problematicAssets = data.inspectionAssets.filter(
    (a) => a.statusKondisi === 'Tidak Layak' || a.statusKondisi === 'Perlu Perbaikan',
  );
  if (problematicAssets.length > 0) {
    alerts.push({
      id: 'asset-issue',
      severity: 'kritis',
      kategori: 'Inspeksi Fasilitas',
      judul: `${problematicAssets.length} Unit Fasilitas Memerlukan Tindakan`,
      pesan: `${problematicAssets.slice(0, 3).map((a) => `${a.kodeUnit} (${a.statusKondisi})`).join(', ')} segera butuh tindak lanjut.`,
      targetMenu: categoryToMenu(problematicAssets[0].kategori),
    });
  }

  const expiringApar = data.inspectionAssets.filter((a) => {
    if (a.kategori !== 'APAR' || !a.tanggalKadaluarsa) return false;
    const exp = new Date(a.tanggalKadaluarsa);
    const diffDays = Math.floor((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays <= 45;
  });
  if (expiringApar.length > 0) {
    alerts.push({
      id: 'apar-expiring',
      severity: 'kritis',
      kategori: 'Inspeksi Fasilitas',
      judul: `${expiringApar.length} Unit APAR Mendekati / Lewat Kadaluarsa`,
      pesan: `Segera isi ulang unit ${expiringApar.slice(0, 3).map((a) => a.kodeUnit).join(', ')}.`,
      targetMenu: 'cek-apar',
    });
  }

  const dueDaily = data.inspectionAssets.filter(
    (a) =>
      (a.kategori === 'FORKLIFT' || a.kategori === 'KEBERSIHAN') &&
      getInspectionDueStatus(a.kategori, a.tanggalCekTerakhir, todayStr).isDue,
  );
  if (dueDaily.length > 0) {
    alerts.push({
      id: 'inspection-daily-due',
      severity: 'peringatan',
      kategori: 'Inspeksi Fasilitas',
      judul: `${dueDaily.length} Cek Harian Belum Diisi (${todayStr})`,
      pesan: `Pengecekan Harian Forklift & Kebersihan perlu dilengkapi hari ini.`,
      targetMenu: categoryToMenu(dueDaily[0].kategori),
    });
  }

  const dueWeekly = data.inspectionAssets.filter(
    (a) =>
      (a.kategori === 'MESIN_WRAPP' || a.kategori === 'BANGUNAN' || a.kategori === 'GENSET') &&
      getInspectionDueStatus(a.kategori, a.tanggalCekTerakhir, todayStr).isDue,
  );
  if (dueWeekly.length > 0) {
    alerts.push({
      id: 'inspection-weekly-due',
      severity: 'info',
      kategori: 'Inspeksi Fasilitas',
      judul: `${dueWeekly.length} Cek Mingguan Jatuh Tempo`,
      pesan: `Pengecekan Mingguan Mesin Wrapp, Kelayakan Bangunan & Genset minggu ini belum lengkap.`,
      targetMenu: categoryToMenu(dueWeekly[0].kategori),
    });
  }

  const dueMonthly = data.inspectionAssets.filter(
    (a) =>
      a.kategori === 'APAR' &&
      getInspectionDueStatus(a.kategori, a.tanggalCekTerakhir, todayStr).isDue,
  );
  if (dueMonthly.length > 0) {
    alerts.push({
      id: 'inspection-monthly-due',
      severity: 'info',
      kategori: 'Inspeksi Fasilitas',
      judul: `${dueMonthly.length} Unit APAR Belum Dicek Bulan Ini`,
      pesan: `Lengkapi Pengecekan Bulanan unit APAR periode ${currentMonth}.`,
      targetMenu: 'cek-apar',
    });
  }

  // 5. Peringatan Efisiensi Solar & Stok Perlengkapan (Solar, Plastik Wrapp, Pallet)
  const monthFuel = (data.fuelUsageLogs || []).filter((f) => f.tanggal.startsWith(currentMonth));
  const borosUnits = [
    ...summarizeFuelByUnit(monthFuel, data.inspectionAssets, 'FORKLIFT'),
    ...summarizeFuelByUnit(monthFuel, data.inspectionAssets, 'GENSET'),
  ].filter((u) => u.statusEfisiensi === 'Boros');
  if (borosUnits.length > 0) {
    alerts.push({
      id: 'fuel-boros-alert',
      severity: 'peringatan',
      kategori: 'Solar & Perlengkapan',
      judul: `${borosUnits.length} Unit Forklift/Genset Boros Solar`,
      pesan: `Unit ${borosUnits.map((u) => `${u.kodeUnit} (${u.rataKonsumsiPerJam} L/jam)`).join(', ')} melebihi standar konsumsi.`,
      targetMenu: 'pemakaian-solar',
    });
  }

  if ((data.consumableStockLogs || []).length > 0) {
    const consSummary = summarizeConsumables(data.consumableStockLogs || [], currentMonth);
    const lowItems = (
      ['SOLAR', 'PLASTIK_WRAPP', 'PALLET_BIL', 'PALLET_EX_IMPORT'] as ConsumableCategory[]
    )
      .map((c) => consSummary[c])
      .filter((s) => s.isLow);

    if (lowItems.length > 0) {
      alerts.push({
        id: 'consumable-low-stock',
        severity: 'kritis',
        kategori: 'Solar & Perlengkapan',
        judul: `${lowItems.length} Item Perlengkapan Menipis`,
        pesan: `Segera lakukan pengisian ulang: ${lowItems.map((i) => `${i.label} (${i.saldoSaatIni} ${i.satuan})`).join(', ')}.`,
        targetMenu: 'kartu-stok-operasional',
      });
    }
  }

  return alerts;
}
