import {
  InspectionAsset,
  InspectionCategory,
  MasterLocation,
  MasterSku,
  MenuId,
  StockBatch,
} from '../types/wms';

export type BarcodeFormatType = 'QR' | 'CODE128' | 'BOTH';
export type LabelSizePreset = 'THERMAL_60X40' | 'A4_3COL' | 'A4_4COL';
export type LabelKind = 'LOCATION' | 'BATCH' | 'SKU' | 'ASSET';

export interface PrintableLabel {
  id: string;
  kind: LabelKind;
  badgeText: string;
  title: string;
  subtitle: string;
  qrPayload: string;
  barcodeValue: string;
  metaLines: string[];
}

export interface BarcodeDataset {
  locations: MasterLocation[];
  stockBatches: StockBatch[];
  skus: MasterSku[];
  inspectionAssets: InspectionAsset[];
}

export interface FifoPriorityCheck {
  isOldest: boolean;
  rank: number;
  totalActiveBatches: number;
  oldestBatch: StockBatch | null;
}

export type BarcodeScanResult =
  | {
      kind: 'location';
      raw: string;
      location: MasterLocation;
      batches: StockBatch[];
      totalZak: number;
    }
  | {
      kind: 'batch';
      raw: string;
      batch: StockBatch;
      fifo: FifoPriorityCheck;
    }
  | {
      kind: 'sku';
      raw: string;
      sku: MasterSku;
      batches: StockBatch[];
      totalZak: number;
    }
  | {
      kind: 'asset';
      raw: string;
      asset: InspectionAsset;
    }
  | {
      kind: 'unknown';
      raw: string;
    };

export function sanitizeCode128(value: string): string {
  const cleaned = value.replace(/[^\x20-\x7E]/g, '').trim();
  return cleaned || 'WMS';
}

export function buildLocationBarcode(kodeArea: string): string {
  return `LOC:${kodeArea.trim().toUpperCase()}`;
}

export function buildSkuBarcode(kodeSku: string): string {
  return `SKU:${kodeSku.trim().toUpperCase()}`;
}

export function buildAssetBarcode(kodeUnit: string): string {
  return `AST:${kodeUnit.trim().toUpperCase()}`;
}

export function buildBatchBarcode(batch: StockBatch): string {
  const lotPart = (batch.lot || '-').replace(/\|/g, '/').trim();
  return `BAT:${batch.id}|${batch.kodeSku}|${lotPart}`;
}

export function buildBatchCode128Value(batch: StockBatch): string {
  return sanitizeCode128(`BAT:${batch.id}`);
}

export function getInspectionMenuId(category: InspectionCategory): MenuId {
  switch (category) {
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
    case 'KEBERSIHAN':
      return 'cek-kebersihan';
  }
}

export function getInspectionCategoryLabel(category: InspectionCategory): string {
  switch (category) {
    case 'APAR':
      return 'APAR';
    case 'FORKLIFT':
      return 'Forklift';
    case 'GENSET':
      return 'Genset';
    case 'MESIN_WRAPP':
      return 'Mesin Wrapp';
    case 'BANGUNAN':
      return 'Bangunan';
    case 'KEBERSIHAN':
      return 'Kebersihan';
  }
}

export function getDaysInWarehouse(tanggalMasuk: string): number {
  if (!tanggalMasuk) return 0;
  const parsed = new Date(`${tanggalMasuk.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export function createLocationLabel(
  location: MasterLocation,
  currentZak?: number,
): PrintableLabel {
  const code = location.kodeArea.trim().toUpperCase();
  const capLine =
    typeof currentZak === 'number'
      ? `Isi: ${currentZak.toLocaleString('id-ID')} / ${location.kapasitasMaksimalZak.toLocaleString('id-ID')} zak`
      : `Kapasitas: ${location.kapasitasMaksimalZak.toLocaleString('id-ID')} zak`;
  return {
    id: `loc-${location.id}`,
    kind: 'LOCATION',
    badgeText: 'LOKASI RAK',
    title: code,
    subtitle: location.area,
    qrPayload: buildLocationBarcode(code),
    barcodeValue: sanitizeCode128(buildLocationBarcode(code)),
    metaLines: [capLine],
  };
}

export function createBatchLabel(batch: StockBatch): PrintableLabel {
  const lotLabel = batch.lot ? batch.lot : '-';
  const shortLot = lotLabel.length > 28 ? `${lotLabel.slice(0, 28)}…` : lotLabel;
  return {
    id: `bat-${batch.id}`,
    kind: 'BATCH',
    badgeText: `BATCH · ${batch.jenis.toUpperCase()}`,
    title: batch.kodeSku,
    subtitle: batch.namaBarang,
    qrPayload: buildBatchBarcode(batch),
    barcodeValue: buildBatchCode128Value(batch),
    metaLines: [
      `Lot: ${shortLot}`,
      `Masuk: ${batch.tanggalMasuk} · Lokasi: ${batch.lokasiKode}`,
      `Stok: ${batch.sisaZak.toLocaleString('id-ID')} zak (${batch.sisaKg.toLocaleString('id-ID')} kg)`,
    ],
  };
}

export function createSkuLabel(sku: MasterSku, totalZak?: number): PrintableLabel {
  const lines = [
    `Grade: ${sku.grade || '-'}`,
    sku.asalPemasok ? `Pemasok: ${sku.asalPemasok}` : '',
    typeof totalZak === 'number' ? `Stok aktif: ${totalZak.toLocaleString('id-ID')} zak` : '',
  ].filter(Boolean);
  return {
    id: `sku-${sku.id}`,
    kind: 'SKU',
    badgeText: 'MASTER SKU',
    title: sku.kodeSku,
    subtitle: sku.namaBarang,
    qrPayload: buildSkuBarcode(sku.kodeSku),
    barcodeValue: sanitizeCode128(buildSkuBarcode(sku.kodeSku)),
    metaLines: lines,
  };
}

export function createAssetLabel(asset: InspectionAsset): PrintableLabel {
  const catLabel = getInspectionCategoryLabel(asset.kategori).toUpperCase();
  const lines = [
    `Lokasi: ${asset.lokasi}`,
    asset.spesifikasi ? asset.spesifikasi : '',
    asset.tanggalKadaluarsa ? `Exp: ${asset.tanggalKadaluarsa}` : '',
  ].filter(Boolean);
  return {
    id: `ast-${asset.id}`,
    kind: 'ASSET',
    badgeText: `INSPEKSI · ${catLabel}`,
    title: asset.kodeUnit,
    subtitle: asset.namaUnit,
    qrPayload: buildAssetBarcode(asset.kodeUnit),
    barcodeValue: sanitizeCode128(buildAssetBarcode(asset.kodeUnit)),
    metaLines: lines,
  };
}

export function checkBatchFifoPriority(
  batch: StockBatch,
  allBatches: StockBatch[],
): FifoPriorityCheck {
  const sameSkuActive = allBatches
    .filter(
      (b) =>
        b.kodeSku.trim().toLowerCase() === batch.kodeSku.trim().toLowerCase() &&
        b.jenis === batch.jenis &&
        b.status === 'Tersedia' &&
        b.sisaZak > 0,
    )
    .sort((a, b) => {
      const dateCmp = (a.tanggalMasuk || '').localeCompare(b.tanggalMasuk || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.urutanMasuk || 0) - (b.urutanMasuk || 0);
    });

  if (sameSkuActive.length === 0) {
    return {
      isOldest: false,
      rank: 0,
      totalActiveBatches: 0,
      oldestBatch: null,
    };
  }

  const rankIndex = sameSkuActive.findIndex((b) => b.id === batch.id);
  const oldestBatch = sameSkuActive[0];
  return {
    isOldest: rankIndex === 0,
    rank: rankIndex >= 0 ? rankIndex + 1 : sameSkuActive.length + 1,
    totalActiveBatches: sameSkuActive.length,
    oldestBatch,
  };
}

function buildLocationResult(
  raw: string,
  location: MasterLocation,
  allBatches: StockBatch[],
): BarcodeScanResult {
  const kodeNorm = location.kodeArea.trim().toLowerCase();
  const batches = allBatches
    .filter(
      (b) =>
        b.lokasiKode.trim().toLowerCase() === kodeNorm &&
        b.status === 'Tersedia' &&
        b.sisaZak > 0,
    )
    .sort((a, b) => (a.tanggalMasuk || '').localeCompare(b.tanggalMasuk || ''));
  const totalZak = batches.reduce((acc, b) => acc + b.sisaZak, 0);
  return { kind: 'location', raw, location, batches, totalZak };
}

function buildSkuResult(
  raw: string,
  sku: MasterSku,
  allBatches: StockBatch[],
): BarcodeScanResult {
  const skuNorm = sku.kodeSku.trim().toLowerCase();
  const batches = allBatches
    .filter(
      (b) =>
        b.kodeSku.trim().toLowerCase() === skuNorm &&
        b.status === 'Tersedia' &&
        b.sisaZak > 0,
    )
    .sort((a, b) => {
      const dateCmp = (a.tanggalMasuk || '').localeCompare(b.tanggalMasuk || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.urutanMasuk || 0) - (b.urutanMasuk || 0);
    });
  const totalZak = batches.reduce((acc, b) => acc + b.sisaZak, 0);
  return { kind: 'sku', raw, sku, batches, totalZak };
}

export function parseBarcodePayload(
  rawInput: string,
  dataset: BarcodeDataset,
): BarcodeScanResult {
  const raw = rawInput.trim();
  if (!raw) return { kind: 'unknown', raw: '' };
  const upper = raw.toUpperCase();
  const lower = raw.toLowerCase();

  if (upper.startsWith('LOC:')) {
    const code = raw.slice(4).trim().toLowerCase();
    const loc = dataset.locations.find((l) => l.kodeArea.trim().toLowerCase() === code);
    if (loc) return buildLocationResult(raw, loc, dataset.stockBatches);
    return { kind: 'unknown', raw };
  }

  if (upper.startsWith('AST:')) {
    const code = raw.slice(4).trim().toLowerCase();
    const asset = dataset.inspectionAssets.find(
      (a) => a.kodeUnit.trim().toLowerCase() === code || a.id.toLowerCase() === code,
    );
    if (asset) return { kind: 'asset', raw, asset };
    return { kind: 'unknown', raw };
  }

  if (upper.startsWith('SKU:')) {
    const code = raw.slice(4).trim().toLowerCase();
    const sku = dataset.skus.find((s) => s.kodeSku.trim().toLowerCase() === code);
    if (sku) return buildSkuResult(raw, sku, dataset.stockBatches);
    return { kind: 'unknown', raw };
  }

  if (upper.startsWith('BAT:')) {
    const body = raw.slice(4).trim();
    const [batchIdPart, skuPart, lotPart] = body.split('|');
    const idNorm = (batchIdPart || '').trim().toLowerCase();

    let batch = dataset.stockBatches.find((b) => b.id.toLowerCase() === idNorm);
    if (!batch && idNorm) {
      batch = dataset.stockBatches.find((b) => b.id.toLowerCase().startsWith(idNorm));
    }
    if (!batch && skuPart && lotPart && lotPart !== '-') {
      const sNorm = skuPart.trim().toLowerCase();
      const lNorm = lotPart.trim().toLowerCase();
      batch = dataset.stockBatches.find(
        (b) =>
          b.kodeSku.trim().toLowerCase() === sNorm &&
          (b.lot || '').trim().toLowerCase().includes(lNorm),
      );
    }
    if (batch) {
      return {
        kind: 'batch',
        raw,
        batch,
        fifo: checkBatchFifoPriority(batch, dataset.stockBatches),
      };
    }
    return { kind: 'unknown', raw };
  }

  // Fallback: unprefixed plain code lookup (location, asset, sku, batch ID, or lot)
  const loc = dataset.locations.find((l) => l.kodeArea.trim().toLowerCase() === lower);
  if (loc) return buildLocationResult(raw, loc, dataset.stockBatches);

  const asset = dataset.inspectionAssets.find(
    (a) => a.kodeUnit.trim().toLowerCase() === lower,
  );
  if (asset) return { kind: 'asset', raw, asset };

  const sku = dataset.skus.find((s) => s.kodeSku.trim().toLowerCase() === lower);
  if (sku) return buildSkuResult(raw, sku, dataset.stockBatches);

  const exactBatch = dataset.stockBatches.find(
    (b) =>
      b.id.toLowerCase() === lower ||
      (b.lot || '').trim().toLowerCase() === lower ||
      (b.noTransaksiSage || '').trim().toLowerCase() === lower ||
      (b.noPoSuratJalan || '').trim().toLowerCase() === lower,
  );
  if (exactBatch) {
    return {
      kind: 'batch',
      raw,
      batch: exactBatch,
      fifo: checkBatchFifoPriority(exactBatch, dataset.stockBatches),
    };
  }

  const lotDetailBatch = dataset.stockBatches.find((b) =>
    (b.lotDetails || []).some((d) => {
      if ((d.lot || '').trim().toLowerCase() === lower) return true;
      return (d.lotList || []).some((token) => token.trim().toLowerCase() === lower);
    }),
  );
  if (lotDetailBatch) {
    return {
      kind: 'batch',
      raw,
      batch: lotDetailBatch,
      fifo: checkBatchFifoPriority(lotDetailBatch, dataset.stockBatches),
    };
  }

  return { kind: 'unknown', raw };
}
