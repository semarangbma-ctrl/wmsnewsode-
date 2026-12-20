import { LotBreakdownItem } from '../types/wms';

export interface RawLotInputItem {
  lot: string;
  jumlahZak: number;
  lokasiKode: string;
  lokasiArea?: string;
  isMixedLot?: boolean;
  lotList?: string[];
}

export function parseLotTokens(input: string): string[] {
  const tokens = (input || '')
    .split(/[\n,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const key = t.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

export function roundQty(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function parseLocaleQty(raw: string): number {
  const s = (raw || '').trim();
  if (!s) return 0;
  if (s.includes(',')) {
    return roundQty(Number(s.replace(/\./g, '').replace(',', '.')) || 0);
  }
  const dotParts = s.split('.');
  if (dotParts.length === 2 && dotParts[1].length <= 2) {
    return roundQty(Number(s) || 0);
  }
  return roundQty(Number(s.replace(/\./g, '')) || 0);
}

export function normalizeLotItems(items: RawLotInputItem[]): LotBreakdownItem[] {
  const result: LotBreakdownItem[] = [];
  for (const item of items) {
    const jumlahZak = Math.max(0, roundQty(Number(item.jumlahZak) || 0));
    const lokasiKode = (item.lokasiKode || '').trim().toUpperCase();
    const lokasiArea = item.lokasiArea?.trim() || '';
    if (jumlahZak <= 0 || !lokasiKode) continue;

    const rawMixedList = Array.isArray(item.lotList) && item.lotList.length > 0
      ? parseLotTokens(item.lotList.join('\n'))
      : item.isMixedLot
      ? parseLotTokens(item.lot || '')
      : [];

    if (item.isMixedLot || rawMixedList.length > 1) {
      const cleanList = rawMixedList.length > 0 ? rawMixedList : parseLotTokens(item.lot || '');
      if (cleanList.length === 0) continue;
      result.push({
        lot: cleanList.join(', '),
        jumlahZak,
        lokasiKode,
        lokasiArea,
        isMixedLot: true,
        lotList: cleanList,
      });
    } else {
      const cleanLot = (item.lot || '').trim();
      if (!cleanLot) continue;
      result.push({
        lot: cleanLot,
        jumlahZak,
        lokasiKode,
        lokasiArea,
      });
    }
  }
  return result;
}

function formatSingleBreakdownSummary(item: LotBreakdownItem, includeZak: boolean): string {
  const zakLabel = roundQty(item.jumlahZak).toLocaleString('id-ID', { maximumFractionDigits: 2 });
  if (item.isMixedLot && Array.isArray(item.lotList) && item.lotList.length > 0) {
    const base =
      item.lotList.length > 1
        ? `Campuran ${item.lotList.length} Lot: ${item.lotList.join(', ')}`
        : item.lotList[0];
    return includeZak ? `${base} (${zakLabel})` : base;
  }
  return includeZak ? `${item.lot} (${zakLabel})` : item.lot;
}

export function formatLotGabunganSummary(items: LotBreakdownItem[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return formatSingleBreakdownSummary(items[0], false);
  return items.map((i) => formatSingleBreakdownSummary(i, true)).join(' + ');
}

export function formatLocationsSummary(items: LotBreakdownItem[]): string {
  const unique = Array.from(new Set(items.map((i) => i.lokasiKode).filter(Boolean)));
  return unique.join(', ');
}

export function getLotDisplayEntries(
  lotString: string,
  lotDetails?: LotBreakdownItem[],
): LotBreakdownItem[] {
  if (Array.isArray(lotDetails) && lotDetails.length > 0) {
    return lotDetails.map((d) => {
      if (d.isMixedLot || (Array.isArray(d.lotList) && d.lotList.length > 0)) {
        const list =
          Array.isArray(d.lotList) && d.lotList.length > 0
            ? d.lotList
            : parseLotTokens(d.lot);
        return {
          ...d,
          isMixedLot: true,
          lotList: list,
        };
      }
      return d;
    });
  }
  const clean = (lotString || '').trim();
  if (!clean) return [];

  // Mendukung format string campuran tanpa rincian zak per lot: "Campuran 5 Lot: L1, L2, ..."
  const mixedMatch = clean.match(/^Campuran\s+\d+\s+Lot:\s*(.+)$/i);
  if (mixedMatch) {
    const list = parseLotTokens(mixedMatch[1]);
    if (list.length > 0) {
      return [
        {
          lot: list.join(', '),
          jumlahZak: 0,
          lokasiKode: '',
          isMixedLot: true,
          lotList: list,
        },
      ];
    }
  }

  // Mendukung format string gabungan seperti "LOT-A (100) + LOT-B (50)"
  if (clean.includes(' + ')) {
    return clean.split(' + ').map((part) => {
      const partMixed = part.trim().match(/^Campuran\s+\d+\s+Lot:\s*(.+?)\s*\((\d[\d.,]*)\)$/i);
      if (partMixed) {
        const list = parseLotTokens(partMixed[1]);
        return {
          lot: list.join(', '),
          jumlahZak: parseLocaleQty(partMixed[2]),
          lokasiKode: '',
          isMixedLot: true,
          lotList: list,
        };
      }
      const match = part.trim().match(/^(.+?)\s*\((\d[\d.,]*)\)$/);
      if (match) {
        return {
          lot: match[1].trim(),
          jumlahZak: parseLocaleQty(match[2]),
          lokasiKode: '',
        };
      }
      return { lot: part.trim(), jumlahZak: 0, lokasiKode: '' };
    });
  }
  return [{ lot: clean, jumlahZak: 0, lokasiKode: '' }];
}

export function formatLotForExcel(lotString: string, lotDetails?: LotBreakdownItem[]): string {
  if (Array.isArray(lotDetails) && lotDetails.length > 0) {
    return lotDetails
      .map((d) => {
        if (d.isMixedLot && Array.isArray(d.lotList) && d.lotList.length > 0) {
          const locSuffix = d.lokasiKode ? ` @ ${d.lokasiKode}` : '';
          return `Campuran ${d.lotList.length} Lot (${d.jumlahZak} zak${locSuffix}): ${d.lotList.join(', ')}`;
        }
        if (lotDetails.length > 1) {
          return d.lokasiKode
            ? `${d.lot} (${d.jumlahZak} zak @ ${d.lokasiKode})`
            : `${d.lot} (${d.jumlahZak} zak)`;
        }
        return d.lot;
      })
      .join(' + ');
  }
  return lotString || '-';
}

export function matchesLotSearch(
  query: string,
  lotString: string,
  lotDetails?: LotBreakdownItem[],
): boolean {
  const q = query.toLowerCase().trim();
  if (!q) return true;
  if ((lotString || '').toLowerCase().includes(q)) return true;
  if (Array.isArray(lotDetails)) {
    return lotDetails.some(
      (d) =>
        d.lot.toLowerCase().includes(q) ||
        (d.lokasiKode || '').toLowerCase().includes(q) ||
        (Array.isArray(d.lotList) && d.lotList.some((token) => token.toLowerCase().includes(q))),
    );
  }
  return false;
}
