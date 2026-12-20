import React, { useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { getLotDisplayEntries, parseLotTokens } from '../lib/lotUtils';
import { InboundLog } from '../types/wms';

interface MasterLotViewProps {
  inboundLogs: InboundLog[];
}

interface MasterLotRecord {
  key: string;
  noLot: string;
  tanggalMasuk: string;
  kodeSku: string;
  namaBarang: string;
  noPo: string;
}

export const MasterLotView: React.FC<MasterLotViewProps> = ({ inboundLogs }) => {
  const [search, setSearch] = useState('');
  const [tanggalFilter, setTanggalFilter] = useState('');

  const lotRecords = useMemo<MasterLotRecord[]>(() => {
    const records: MasterLotRecord[] = [];

    for (const log of inboundLogs) {
      const entries = getLotDisplayEntries(log.lot, log.lotDetails);
      const extractedLots: string[] = [];

      for (const entry of entries) {
        if (entry.isMixedLot && Array.isArray(entry.lotList) && entry.lotList.length > 0) {
          for (const token of entry.lotList) {
            const clean = token.trim();
            if (clean && clean !== '-') extractedLots.push(clean);
          }
        } else if (entry.lot) {
          for (const token of parseLotTokens(entry.lot)) {
            const clean = token.trim();
            if (clean && clean !== '-') extractedLots.push(clean);
          }
        }
      }

      if (extractedLots.length === 0 && log.lot) {
        const fallback = log.lot.trim();
        if (fallback && fallback !== '-') extractedLots.push(fallback);
      }

      const seenInLog = new Set<string>();
      for (const lotVal of extractedLots) {
        const norm = lotVal.toLowerCase();
        if (seenInLog.has(norm)) continue;
        seenInLog.add(norm);

        records.push({
          key: `${log.id}__${norm}`,
          noLot: lotVal,
          tanggalMasuk: log.tanggalMasuk || '',
          kodeSku: log.kodeSku || '-',
          namaBarang: log.namaBarang || '-',
          noPo: log.noPoSuratJalan || '-',
        });
      }
    }

    return records.sort(
      (a, b) =>
        b.tanggalMasuk.localeCompare(a.tanggalMasuk) ||
        a.noLot.localeCompare(b.noLot) ||
        a.kodeSku.localeCompare(b.kodeSku),
    );
  }, [inboundLogs]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return lotRecords.filter((item) => {
      if (tanggalFilter && item.tanggalMasuk !== tanggalFilter) return false;
      if (
        q &&
        !item.noLot.toLowerCase().includes(q) &&
        !item.tanggalMasuk.toLowerCase().includes(q) &&
        !formatDateShort(item.tanggalMasuk).toLowerCase().includes(q) &&
        !item.kodeSku.toLowerCase().includes(q) &&
        !item.namaBarang.toLowerCase().includes(q) &&
        !item.noPo.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [lotRecords, search, tanggalFilter]);

  const exportExcel = async () => {
    const today = new Date().toISOString().slice(0, 10);
    await exportExcelWorkbook(`master-lot-${today}.xlsx`, [
      {
        sheetName: 'Master Lot',
        title: 'MASTER DATA NOMOR LOT (SUMBER BARANG MASUK)',
        subtitle: `Filter Tanggal: ${tanggalFilter ? formatDateShort(tanggalFilter) : 'Semua'} | Kata Kunci: ${search.trim() || '-'} | Dicetak: ${formatDateShort(today)}`,
        tableName: 'TblMasterLot',
        columns: [
          { header: 'No', align: 'center', width: 8 },
          { header: 'No Lot', width: 22 },
          { header: 'Tanggal Masuk', align: 'center', width: 15 },
          { header: 'Kode SKU', width: 18 },
          { header: 'Nama Barang', width: 34 },
          { header: 'No PO', width: 22 },
        ],
        rows: filtered.map((r, idx) => [
          idx + 1,
          r.noLot,
          formatDateShort(r.tanggalMasuk),
          r.kodeSku,
          r.namaBarang,
          r.noPo,
        ]),
        totalsRow: ['TOTAL', `${filtered.length} No Lot`, '', '', '', ''],
      },
    ]);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar Pencarian & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no lot, kode SKU, nama barang, no PO..."
                className="pl-9 pr-8 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <span className="whitespace-nowrap">Tanggal Masuk</span>
                <input
                  type="date"
                  value={tanggalFilter}
                  onChange={(e) => setTanggalFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
                />
              </label>
              {(search || tanggalFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setTanggalFilter('');
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Data nomor lot diambil otomatis dari riwayat Barang Masuk.</span>
          <span className="font-mono tabular-nums font-semibold text-slate-700">
            Menampilkan {filtered.length.toLocaleString('id-ID')} dari{' '}
            {lotRecords.length.toLocaleString('id-ID')} no lot
          </span>
        </div>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden space-y-2.5">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            {lotRecords.length === 0
              ? 'Belum ada nomor lot dari transaksi Barang Masuk.'
              : 'Tidak ada nomor lot yang sesuai dengan pencarian Anda.'}
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.key} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="font-mono text-xs font-bold text-emerald-900 break-all">{item.noLot}</div>
                <div className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                  {formatDateShort(item.tanggalMasuk)}
                </div>
              </div>
              <div className="text-xs font-semibold text-slate-900">{item.namaBarang}</div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-600 pt-1 border-t border-slate-100">
                <span>SKU: {item.kodeSku}</span>
                <span>PO: {item.noPo}</span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table (PC) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold w-14">No</th>
                <th className="py-3 px-4 font-semibold">No Lot</th>
                <th className="py-3 px-4 font-semibold">Tanggal Masuk</th>
                <th className="py-3 px-4 font-semibold">Kode SKU</th>
                <th className="py-3 px-4 font-semibold">Nama Barang</th>
                <th className="py-3 px-4 font-semibold">No PO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    {lotRecords.length === 0
                      ? 'Belum ada nomor lot dari transaksi Barang Masuk.'
                      : 'Tidak ada nomor lot yang sesuai dengan pencarian Anda.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => (
                  <tr key={item.key} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-emerald-900">{item.noLot}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateShort(item.tanggalMasuk)}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {item.kodeSku}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{item.namaBarang}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">{item.noPo}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
