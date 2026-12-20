import ExcelJS from 'exceljs';
import { MasterSku, StockBatch, StockJenis } from '../types/wms';

export type CompareMatchMode = 'sku_or_nama' | 'sku' | 'nama';

export type CompareStatus =
  | 'Sesuai'
  | 'Kurang'
  | 'Lebih'
  | 'Hanya di Excel'
  | 'Hanya di Sistem';

export interface ParsedSheetTable {
  sheetName: string;
  rows: string[][];
  suggestedHeaderRowIndex: number;
}

export interface ParsedWorkbookData {
  fileName: string;
  sheets: ParsedSheetTable[];
}

export interface ColumnMapping {
  headerRowIndex: number; // 0-based index into sheet.rows
  kodeSkuCol: number; // -1 if unmapped
  namaBarangCol: number; // -1 if unmapped
  jumlahKgCol: number; // -1 if unmapped
  jumlahZakCol: number; // -1 if unmapped
}

export interface ExcelAggregatedItem {
  key: string;
  kodeSku: string;
  namaBarang: string;
  excelKg: number;
  excelZak: number;
  rowCount: number;
  rawRowNumbers: number[];
}

export interface StockCompareRow {
  key: string;
  kodeSku: string;
  namaBarang: string;
  sistemZak: number;
  sistemKg: number;
  sistemBatchCount: number;
  excelZak: number;
  excelKg: number;
  excelRowCount: number;
  selisihZak: number; // Excel - Sistem
  selisihKg: number; // Excel - Sistem
  status: CompareStatus;
  inExcel: boolean;
  inSistem: boolean;
}

export interface StockCompareSummary {
  totalItems: number;
  sesuaiCount: number;
  kurangCount: number;
  lebihCount: number;
  hanyaExcelCount: number;
  hanyaSistemCount: number;
  selisihCount: number;
  totalSistemZak: number;
  totalSistemKg: number;
  totalExcelZak: number;
  totalExcelKg: number;
  netSelisihZak: number;
  netSelisihKg: number;
}

const EPS = 0.01;

function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function normalizeHeader(text: string): string {
  return text
    .toLowerCase()
    .replace(/[_./\\()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMatchToken(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);

  if (typeof value === 'object') {
    if ('result' in value) {
      return extractCellText(value.result as ExcelJS.CellValue);
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? '').join('').trim();
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
  }
  return String(value).trim();
}

export function parseLocalizedNumber(raw: string): number {
  const cleaned = raw
    .replace(/[^\d.,-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-') return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let normalized = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    // Whichever appears last is the decimal separator
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const decimals = cleaned.length - lastComma - 1;
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (commaCount === 1 && decimals > 0 && decimals <= 2) {
      normalized = cleaned.replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastDot > -1) {
    const decimals = cleaned.length - lastDot - 1;
    const dotCount = (cleaned.match(/\./g) || []).length;
    // Treat single dot with exactly 3 trailing digits as thousands separator (e.g. "1.250")
    if (dotCount > 1 || (dotCount === 1 && decimals === 3 && cleaned.replace('-', '').length >= 5)) {
      normalized = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? round2(num) : 0;
}

const SKU_PATTERNS = [
  'kode sku',
  'kd sku',
  'sku',
  'kode barang',
  'kd barang',
  'item code',
  'kode item',
  'material',
  'kode material',
];
const NAMA_PATTERNS = [
  'nama barang',
  'nama item',
  'nama material',
  'deskripsi barang',
  'deskripsi',
  'description',
  'item name',
  'barang',
  'nama',
];
const KG_PATTERNS = [
  'jumlah kg',
  'jml kg',
  'qty kg',
  'stok kg',
  'stock kg',
  'total kg',
  'berat kg',
  'berat',
  'tonase',
  'sisa kg',
  'kg',
];
const ZAK_PATTERNS = [
  'jumlah zak',
  'jml zak',
  'qty zak',
  'stok zak',
  'stock zak',
  'total zak',
  'jumlah sak',
  'jml sak',
  'sisa zak',
  'zak',
  'sak',
  'bag',
  'qty',
  'jumlah',
];

function scoreHeaderMatch(header: string, patterns: string[]): number {
  const norm = normalizeHeader(header);
  if (!norm) return 0;
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i];
    if (norm === p) return 100 - i;
  }
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i];
    if (norm.includes(p)) return 60 - i;
  }
  return 0;
}

function findBestColumn(headers: string[], patterns: string[], excludeCols: Set<number>): number {
  let bestIdx = -1;
  let bestScore = 0;
  headers.forEach((h, idx) => {
    if (excludeCols.has(idx)) return;
    const score = scoreHeaderMatch(h, patterns);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function detectColumnMapping(
  rows: string[][],
  preferredHeaderRowIndex?: number,
): ColumnMapping {
  let headerRowIndex = preferredHeaderRowIndex ?? 0;

  if (typeof preferredHeaderRowIndex !== 'number') {
    let bestRowScore = -1;
    const scanLimit = Math.min(rows.length, 15);
    for (let r = 0; r < scanLimit; r++) {
      const cols = rows[r] || [];
      let rowScore = 0;
      for (const cell of cols) {
        rowScore += Math.max(
          scoreHeaderMatch(cell, SKU_PATTERNS),
          scoreHeaderMatch(cell, NAMA_PATTERNS),
          scoreHeaderMatch(cell, KG_PATTERNS),
          scoreHeaderMatch(cell, ZAK_PATTERNS),
        );
      }
      if (rowScore > bestRowScore) {
        bestRowScore = rowScore;
        headerRowIndex = r;
      }
    }
  }

  const headers = rows[headerRowIndex] || [];
  const used = new Set<number>();

  const kodeSkuCol = findBestColumn(headers, SKU_PATTERNS, used);
  if (kodeSkuCol >= 0) used.add(kodeSkuCol);

  const namaBarangCol = findBestColumn(headers, NAMA_PATTERNS, used);
  if (namaBarangCol >= 0) used.add(namaBarangCol);

  const jumlahKgCol = findBestColumn(headers, KG_PATTERNS, used);
  if (jumlahKgCol >= 0) used.add(jumlahKgCol);

  const jumlahZakCol = findBestColumn(headers, ZAK_PATTERNS, used);

  return {
    headerRowIndex,
    kodeSkuCol,
    namaBarangCol,
    jumlahKgCol,
    jumlahZakCol,
  };
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvText(text: string): ParsedSheetTable {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { sheetName: 'CSV', rows: [], suggestedHeaderRowIndex: 0 };
  }
  const sample = lines[0];
  const semiCount = (sample.match(/;/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const tabCount = (sample.match(/\t/g) || []).length;
  const delimiter = tabCount > semiCount && tabCount > commaCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows = lines.map((line) => parseCsvLine(line, delimiter));
  const mapping = detectColumnMapping(rows);
  return {
    sheetName: 'CSV',
    rows,
    suggestedHeaderRowIndex: mapping.headerRowIndex,
  };
}

export async function parseStockExcelFile(file: File): Promise<ParsedWorkbookData> {
  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('Ukuran file terlalu besar (maksimal 10 MB).');
  }

  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (ext === 'xls') {
    throw new Error(
      'Format .xls lama belum didukung langsung. Simpan ulang file di Excel sebagai .xlsx atau .csv lalu upload kembali.',
    );
  }

  if (ext === 'csv' || ext === 'txt') {
    const text = await file.text();
    const csvSheet = parseCsvText(text);
    if (csvSheet.rows.length < 2) {
      throw new Error('File CSV kosong atau tidak memiliki baris data.');
    }
    return { fileName: file.name, sheets: [csvSheet] };
  }

  if (ext !== 'xlsx') {
    throw new Error('Gunakan file Excel (.xlsx) atau CSV (.csv).');
  }

  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheets: ParsedSheetTable[] = [];
  for (const ws of workbook.worksheets) {
    const rows: string[][] = [];
    let maxCols = 0;

    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = row.values as ExcelJS.CellValue[];
      const rowArr: string[] = [];
      for (let c = 1; c < vals.length; c++) {
        rowArr.push(extractCellText(vals[c]));
      }
      if (rowArr.some((cell) => cell.length > 0)) {
        if (rowArr.length > maxCols) maxCols = rowArr.length;
        rows.push(rowArr);
      }
    });

    if (rows.length === 0) continue;
    const paddedRows = rows.map((r) => {
      const copy = [...r];
      while (copy.length < maxCols) copy.push('');
      return copy;
    });
    const mapping = detectColumnMapping(paddedRows);
    sheets.push({
      sheetName: ws.name,
      rows: paddedRows,
      suggestedHeaderRowIndex: mapping.headerRowIndex,
    });
  }

  if (sheets.length === 0) {
    throw new Error('File Excel tidak berisi sheet dengan data yang bisa dibaca.');
  }

  return { fileName: file.name, sheets };
}

function isSummaryRow(kodeSku: string, namaBarang: string): boolean {
  const tokens = [kodeSku, namaBarang].map((v) => normalizeHeader(v));
  return tokens.some(
    (t) =>
      t === 'total' ||
      t === 'grand total' ||
      t === 'jumlah' ||
      t === 'subtotal' ||
      t === 'sub total' ||
      t.startsWith('total '),
  );
}

export function compareStockWithExcel(params: {
  sheetRows: string[][];
  mapping: ColumnMapping;
  matchMode: CompareMatchMode;
  batches: StockBatch[];
  skus: MasterSku[];
  areaFilter: string;
  jenisFilter: 'Semua' | StockJenis;
}): {
  rows: StockCompareRow[];
  summary: StockCompareSummary;
  skippedEmptyRows: number;
  skippedSummaryRows: number;
} {
  const { sheetRows, mapping, matchMode, batches, skus, areaFilter, jenisFilter } = params;

  const skuMasterByCode = new Map<string, MasterSku>();
  const skuMasterByName = new Map<string, MasterSku>();
  for (const s of skus) {
    if (s.kodeSku) skuMasterByCode.set(normalizeMatchToken(s.kodeSku), s);
    if (s.namaBarang) skuMasterByName.set(normalizeMatchToken(s.namaBarang), s);
  }

  // 1. Aggregate system stock from active batches
  const systemMap = new Map<
    string,
    {
      kodeSku: string;
      namaBarang: string;
      zak: number;
      kg: number;
      batchCount: number;
    }
  >();

  const activeBatches = batches.filter((b) => {
    if (b.status !== 'Tersedia' || b.sisaZak <= 0) return false;
    if (areaFilter !== 'Semua' && b.lokasiArea !== areaFilter) return false;
    if (jenisFilter !== 'Semua' && b.jenis !== jenisFilter) return false;
    return true;
  });

  const makeKey = (kodeSku: string, namaBarang: string): string => {
    const skuNorm = normalizeMatchToken(kodeSku);
    const namaNorm = normalizeMatchToken(namaBarang);
    if (matchMode === 'nama') return namaNorm || skuNorm;
    if (matchMode === 'sku') return skuNorm || namaNorm;
    return skuNorm || namaNorm;
  };

  const systemKeyByName = new Map<string, string>();

  for (const b of activeBatches) {
    const key = makeKey(b.kodeSku, b.namaBarang);
    if (!key) continue;
    const prev = systemMap.get(key) ?? {
      kodeSku: b.kodeSku,
      namaBarang: b.namaBarang,
      zak: 0,
      kg: 0,
      batchCount: 0,
    };
    prev.zak = round2(prev.zak + b.sisaZak);
    prev.kg = round2(prev.kg + b.sisaKg);
    prev.batchCount += 1;
    systemMap.set(key, prev);

    const nNorm = normalizeMatchToken(b.namaBarang);
    if (nNorm && !systemKeyByName.has(nNorm)) {
      systemKeyByName.set(nNorm, key);
    }
  }

  // 2. Aggregate Excel rows
  const excelMap = new Map<string, ExcelAggregatedItem>();
  let skippedEmptyRows = 0;
  let skippedSummaryRows = 0;

  for (let r = mapping.headerRowIndex + 1; r < sheetRows.length; r++) {
    const row = sheetRows[r] || [];
    const kodeSkuRaw = mapping.kodeSkuCol >= 0 ? (row[mapping.kodeSkuCol] || '').trim() : '';
    const namaRaw = mapping.namaBarangCol >= 0 ? (row[mapping.namaBarangCol] || '').trim() : '';
    const kgRaw = mapping.jumlahKgCol >= 0 ? (row[mapping.jumlahKgCol] || '').trim() : '';
    const zakRaw = mapping.jumlahZakCol >= 0 ? (row[mapping.jumlahZakCol] || '').trim() : '';

    if (!kodeSkuRaw && !namaRaw) {
      skippedEmptyRows++;
      continue;
    }

    if (isSummaryRow(kodeSkuRaw, namaRaw)) {
      skippedSummaryRows++;
      continue;
    }

    const excelKg = mapping.jumlahKgCol >= 0 ? parseLocalizedNumber(kgRaw) : 0;
    const excelZak = mapping.jumlahZakCol >= 0 ? parseLocalizedNumber(zakRaw) : 0;

    let key = makeKey(kodeSkuRaw, namaRaw);
    if (matchMode === 'sku_or_nama' && !systemMap.has(key) && namaRaw) {
      const byNameKey = systemKeyByName.get(normalizeMatchToken(namaRaw));
      if (byNameKey) key = byNameKey;
    }

    if (!key) {
      skippedEmptyRows++;
      continue;
    }

    const masterFallback =
      (kodeSkuRaw && skuMasterByCode.get(normalizeMatchToken(kodeSkuRaw))) ||
      (namaRaw && skuMasterByName.get(normalizeMatchToken(namaRaw))) ||
      undefined;

    const existing = excelMap.get(key) ?? {
      key,
      kodeSku: kodeSkuRaw || masterFallback?.kodeSku || '-',
      namaBarang: namaRaw || masterFallback?.namaBarang || '-',
      excelKg: 0,
      excelZak: 0,
      rowCount: 0,
      rawRowNumbers: [],
    };
    existing.excelKg = round2(existing.excelKg + excelKg);
    existing.excelZak = round2(existing.excelZak + excelZak);
    existing.rowCount += 1;
    existing.rawRowNumbers.push(r + 1);
    if (existing.kodeSku === '-' && kodeSkuRaw) existing.kodeSku = kodeSkuRaw;
    if (existing.namaBarang === '-' && namaRaw) existing.namaBarang = namaRaw;
    excelMap.set(key, existing);
  }

  // 3. Merge both maps
  const allKeys = new Set<string>([...systemMap.keys(), ...excelMap.keys()]);
  const rows: StockCompareRow[] = [];

  for (const key of allKeys) {
    const sys = systemMap.get(key);
    const exc = excelMap.get(key);

    const sistemZak = round2(sys?.zak ?? 0);
    const sistemKg = round2(sys?.kg ?? 0);
    const excelZak = round2(exc?.excelZak ?? 0);
    const excelKg = round2(exc?.excelKg ?? 0);
    const selisihZak = round2(excelZak - sistemZak);
    const selisihKg = round2(excelKg - sistemKg);

    let status: CompareStatus;
    if (sys && !exc) {
      status = 'Hanya di Sistem';
    } else if (!sys && exc) {
      status = 'Hanya di Excel';
    } else {
      const compareZak = mapping.jumlahZakCol >= 0;
      const compareKg = mapping.jumlahKgCol >= 0;
      const diffZakSignificant = compareZak && Math.abs(selisihZak) >= EPS;
      const diffKgSignificant = compareKg && Math.abs(selisihKg) >= EPS;

      if (!diffZakSignificant && !diffKgSignificant) {
        status = 'Sesuai';
      } else {
        const primaryDiff = compareZak ? selisihZak : selisihKg;
        status = primaryDiff < 0 ? 'Kurang' : 'Lebih';
      }
    }

    rows.push({
      key,
      kodeSku: sys?.kodeSku || exc?.kodeSku || '-',
      namaBarang: sys?.namaBarang || exc?.namaBarang || '-',
      sistemZak,
      sistemKg,
      sistemBatchCount: sys?.batchCount ?? 0,
      excelZak,
      excelKg,
      excelRowCount: exc?.rowCount ?? 0,
      selisihZak,
      selisihKg,
      status,
      inExcel: Boolean(exc),
      inSistem: Boolean(sys),
    });
  }

  const statusOrder: Record<CompareStatus, number> = {
    Kurang: 0,
    Lebih: 1,
    'Hanya di Excel': 2,
    'Hanya di Sistem': 3,
    Sesuai: 4,
  };

  rows.sort((a, b) => {
    const sc = statusOrder[a.status] - statusOrder[b.status];
    if (sc !== 0) return sc;
    return a.kodeSku.localeCompare(b.kodeSku);
  });

  const summary: StockCompareSummary = {
    totalItems: rows.length,
    sesuaiCount: rows.filter((r) => r.status === 'Sesuai').length,
    kurangCount: rows.filter((r) => r.status === 'Kurang').length,
    lebihCount: rows.filter((r) => r.status === 'Lebih').length,
    hanyaExcelCount: rows.filter((r) => r.status === 'Hanya di Excel').length,
    hanyaSistemCount: rows.filter((r) => r.status === 'Hanya di Sistem').length,
    selisihCount: rows.filter((r) => r.status !== 'Sesuai').length,
    totalSistemZak: round2(rows.reduce((s, r) => s + r.sistemZak, 0)),
    totalSistemKg: round2(rows.reduce((s, r) => s + r.sistemKg, 0)),
    totalExcelZak: round2(rows.reduce((s, r) => s + r.excelZak, 0)),
    totalExcelKg: round2(rows.reduce((s, r) => s + r.excelKg, 0)),
    netSelisihZak: round2(rows.reduce((s, r) => s + r.selisihZak, 0)),
    netSelisihKg: round2(rows.reduce((s, r) => s + r.selisihKg, 0)),
  };

  return { rows, summary, skippedEmptyRows, skippedSummaryRows };
}
