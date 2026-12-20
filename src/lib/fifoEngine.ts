import { KG_PER_ZAK, LotBreakdownItem, StockBatch, StockJenis } from '../types/wms';

export interface FifoAllocationItem {
  batchId: string;
  lokasiKode: string;
  lokasiArea: string;
  lot: string;
  lotDetails?: LotBreakdownItem[];
  tanggalMasuk: string;
  urutanMasuk: number;
  urutanFifo: number;
  jenis: StockJenis;
  sisaTersediaZak: number;
  ambilZak: number;
  ambilKg: number;
  sisaSetelahAmbilZak: number;
  isNonStandardArea: boolean;
}

export interface FifoRecommendInput {
  batches: StockBatch[];
  kodeSku: string;
  requestedZak: number;
  mode: 'fifo' | 'manual';
  preferJenis?: StockJenis | 'Semua';
  includeRestrictedAreas?: boolean;
  manualOverrides?: Record<string, number>;
}

export interface FifoRecommendResult {
  kodeSku: string;
  mode: 'fifo' | 'manual';
  requestedZak: number;
  requestedKg: number;
  totalAvailableZak: number;
  totalAllocatedZak: number;
  totalAllocatedKg: number;
  shortfallZak: number;
  isFulfilled: boolean;
  isFifoCompliant: boolean;
  fifoAuditMessage: string;
  allocations: FifoAllocationItem[];
  skippedOlderBatches: Array<{
    batchId: string;
    lokasiKode: string;
    tanggalMasuk: string;
    sisaZak: number;
  }>;
}

const RESTRICTED_AREAS = new Set(['Perbaikan', 'Karantina']);

/**
 * Mengurutkan batch stok berdasarkan urutan FIFO ketat:
 * 1. tanggalMasuk paling lama (ascending YYYY-MM-DD)
 * 2. urutanMasuk paling awal (ascending epoch/sequence)
 * 3. lokasiKode alfabetis (ascending)
 */
export function sortBatchesFifo(batches: StockBatch[]): StockBatch[] {
  return [...batches].sort((a, b) => {
    const dateCompare = a.tanggalMasuk.localeCompare(b.tanggalMasuk);
    if (dateCompare !== 0) return dateCompare;
    if (a.urutanMasuk !== b.urutanMasuk) return a.urutanMasuk - b.urutanMasuk;
    return a.lokasiKode.localeCompare(b.lokasiKode, undefined, { numeric: true });
  });
}

/**
 * Mesin rekomendasi pengambilan barang FIFO:
 * Memecah kebutuhan jumlah zak dari satu DO ke beberapa lokasi penyimpanan
 * berdasarkan tanggal masuk tertua (First-In, First-Out).
 */
export function allocateFifoStock(input: FifoRecommendInput): FifoRecommendResult {
  const {
    batches,
    kodeSku,
    requestedZak,
    mode,
    preferJenis = 'Semua',
    includeRestrictedAreas = false,
    manualOverrides = {},
  } = input;

  const roundQty = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const fmtNum = (n: number) => roundQty(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });

  const safeRequested = Math.max(0, roundQty(Number(requestedZak) || 0));

  // Filter batch aktif untuk SKU terkait.
  // Catatan: Jenis (Bukit/Alokasi/Tokoplas) tidak memisahkan/mempengaruhi stok gudang,
  // melainkan hanya digunakan sebagai pemisah jenis transaksi di Rincian Transaksi & Pembayaran.
  const normalizedTargetSku = kodeSku.trim().toLowerCase();
  const activeBatches = batches.filter((b) => {
    if (b.kodeSku.trim().toLowerCase() !== normalizedTargetSku) return false;
    if (b.sisaZak <= 0 || b.status === 'Habis') return false;
    if (!includeRestrictedAreas && RESTRICTED_AREAS.has(b.lokasiArea)) return false;
    return true;
  });

  void preferJenis;

  const sorted = sortBatchesFifo(activeBatches);
  const totalAvailableZak = roundQty(sorted.reduce((sum, b) => sum + b.sisaZak, 0));

  let remainingNeeded = safeRequested;
  const allocations: FifoAllocationItem[] = [];

  if (mode === 'fifo') {
    sorted.forEach((batch, idx) => {
      let take = 0;
      if (remainingNeeded > 0) {
        take = roundQty(Math.min(batch.sisaZak, remainingNeeded));
        remainingNeeded = roundQty(Math.max(0, remainingNeeded - take));
      }
      allocations.push({
        batchId: batch.id,
        lokasiKode: batch.lokasiKode,
        lokasiArea: batch.lokasiArea,
        lot: batch.lot,
        lotDetails: batch.lotDetails,
        tanggalMasuk: batch.tanggalMasuk,
        urutanMasuk: batch.urutanMasuk,
        urutanFifo: idx + 1,
        jenis: batch.jenis,
        sisaTersediaZak: batch.sisaZak,
        ambilZak: take,
        ambilKg: roundQty(take * KG_PER_ZAK),
        sisaSetelahAmbilZak: roundQty(Math.max(0, batch.sisaZak - take)),
        isNonStandardArea: RESTRICTED_AREAS.has(batch.lokasiArea),
      });
    });
  } else {
    // Mode Request Lokasi (manual), tetap tampil dalam urutan FIFO agar operator melihat batch tertua
    sorted.forEach((batch, idx) => {
      const rawManual = roundQty(Number(manualOverrides[batch.id]) || 0);
      const take = roundQty(Math.max(0, Math.min(batch.sisaZak, rawManual)));
      allocations.push({
        batchId: batch.id,
        lokasiKode: batch.lokasiKode,
        lokasiArea: batch.lokasiArea,
        lot: batch.lot,
        lotDetails: batch.lotDetails,
        tanggalMasuk: batch.tanggalMasuk,
        urutanMasuk: batch.urutanMasuk,
        urutanFifo: idx + 1,
        jenis: batch.jenis,
        sisaTersediaZak: batch.sisaZak,
        ambilZak: take,
        ambilKg: roundQty(take * KG_PER_ZAK),
        sisaSetelahAmbilZak: roundQty(Math.max(0, batch.sisaZak - take)),
        isNonStandardArea: RESTRICTED_AREAS.has(batch.lokasiArea),
      });
    });
  }

  const totalAllocatedZak = roundQty(allocations.reduce((sum, a) => sum + a.ambilZak, 0));
  const totalAllocatedKg = roundQty(totalAllocatedZak * KG_PER_ZAK);
  const shortfallZak = roundQty(Math.max(0, safeRequested - totalAllocatedZak));
  const isFulfilled = Math.abs(totalAllocatedZak - safeRequested) < 0.001 && safeRequested > 0;

  // Audit kepatuhan FIFO: cek apakah ada batch lebih lama yang masih tersisa sementara batch lebih baru sudah diambil
  const pickedAllocations = allocations.filter((a) => a.ambilZak > 0);
  const skippedOlderBatches: FifoRecommendResult['skippedOlderBatches'] = [];

  if (pickedAllocations.length > 0) {
    const latestPickedIndex = Math.max(...pickedAllocations.map((p) => p.urutanFifo));
    for (const item of allocations) {
      if (item.urutanFifo < latestPickedIndex && item.sisaSetelahAmbilZak > 0) {
        skippedOlderBatches.push({
          batchId: item.batchId,
          lokasiKode: item.lokasiKode,
          tanggalMasuk: item.tanggalMasuk,
          sisaZak: item.sisaSetelahAmbilZak,
        });
      }
    }
  }

  const isFifoCompliant = skippedOlderBatches.length === 0;
  let fifoAuditMessage = '';
  if (totalAvailableZak === 0) {
    fifoAuditMessage = `Stok tersedia untuk SKU ${kodeSku} kosong (0 zak).`;
  } else if (mode === 'fifo') {
    fifoAuditMessage = isFulfilled
      ? `Rekomendasi FIFO membagi ${fmtNum(totalAllocatedZak)} zak ke ${pickedAllocations.length} lokasi berdasarkan tanggal masuk tertua.`
      : `Stok hanya mencukupi ${fmtNum(totalAllocatedZak)} zak dari ${fmtNum(safeRequested)} zak yang diminta (kurang ${fmtNum(shortfallZak)} zak).`;
  } else if (!isFifoCompliant) {
    const skippedLabels = skippedOlderBatches.map((s) => `${s.lokasiKode} (${s.tanggalMasuk})`).join(', ');
    fifoAuditMessage = `Peringatan FIFO: Anda melewati stok lebih lama di ${skippedLabels}. Pastikan ini sesuai instruksi Request Lokasi.`;
  } else if (Math.abs(totalAllocatedZak - safeRequested) >= 0.001) {
    fifoAuditMessage = `Total pengambilan manual saat ini ${fmtNum(totalAllocatedZak)} zak (target DO: ${fmtNum(safeRequested)} zak).`;
  } else {
    fifoAuditMessage = `Pengambilan manual tetap mematuhi urutan FIFO tertua untuk ${fmtNum(totalAllocatedZak)} zak.`;
  }

  return {
    kodeSku,
    mode,
    requestedZak: safeRequested,
    requestedKg: roundQty(safeRequested * KG_PER_ZAK),
    totalAvailableZak,
    totalAllocatedZak,
    totalAllocatedKg,
    shortfallZak,
    isFulfilled,
    isFifoCompliant,
    fifoAuditMessage,
    allocations,
    skippedOlderBatches,
  };
}
