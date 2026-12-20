import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download, Search } from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { formatLotForExcel, matchesLotSearch } from '../lib/lotUtils';
import {
  InboundLog,
  KG_PER_ZAK,
  MasterSku,
  OutboundLog,
  StockBatch,
  StockJenis,
} from '../types/wms';

interface GoodsStockCardViewProps {
  skus: MasterSku[];
  batches: StockBatch[];
  inboundLogs: InboundLog[];
  outboundLogs: OutboundLog[];
}

interface StockCardMovement {
  id: string;
  tanggal: string;
  tipe: 'Masuk' | 'Keluar';
  kodeSku: string;
  namaBarang: string;
  jenis: StockJenis;
  dokumen: string;
  noTransaksiSage: string;
  pihakTerkait: string;
  lokasi: string;
  lot: string;
  checker: string;
  masukZak: number;
  keluarZak: number;
  saldoSetelahZak: number;
  saldoSetelahKg: number;
}

export const GoodsStockCardView: React.FC<GoodsStockCardViewProps> = ({
  skus,
  batches,
  inboundLogs,
  outboundLogs,
}) => {
  const [skuFilter, setSkuFilter] = useState<string>('Semua');
  const [jenisFilter, setJenisFilter] = useState<'Semua' | StockJenis>('Semua');
  const [tipeFilter, setTipeFilter] = useState<'Semua' | 'Masuk' | 'Keluar'>('Semua');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'kronologis' | 'terbaru'>('kronologis');

  const skuOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of skus) {
      map.set(s.kodeSku, s.namaBarang);
    }
    for (const b of batches) {
      if (!map.has(b.kodeSku)) map.set(b.kodeSku, b.namaBarang);
    }
    for (const l of inboundLogs) {
      if (!map.has(l.kodeSku)) map.set(l.kodeSku, l.namaBarang);
    }
    for (const o of outboundLogs) {
      if (!map.has(o.kodeSku)) map.set(o.kodeSku, o.namaBarang);
    }
    return Array.from(map.entries())
      .map(([kodeSku, namaBarang]) => ({ kodeSku, namaBarang }))
      .sort((a, b) => a.kodeSku.localeCompare(b.kodeSku));
  }, [skus, batches, inboundLogs, outboundLogs]);

  const toLocalYmd = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const applyPreset = (preset: '7days' | 'month' | 'reset') => {
    const now = new Date();
    const today = toLocalYmd(now);
    if (preset === '7days') {
      const prev = new Date(now);
      prev.setDate(prev.getDate() - 6);
      setStartDate(toLocalYmd(prev));
      setEndDate(today);
      return;
    }
    if (preset === 'month') {
      const ym = today.slice(0, 7);
      const [yStr, mStr] = ym.split('-');
      const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
      setStartDate(`${ym}-01`);
      setEndDate(`${ym}-${String(lastDay).padStart(2, '0')}`);
      return;
    }
    setStartDate('');
    setEndDate('');
    setJenisFilter('Semua');
    setTipeFilter('Semua');
    setSearch('');
  };

  // Hitung seluruh mutasi secara kronologis per SKU (Masuk sebelum Keluar pada tanggal yang sama)
  const { openingZak, rowsInRange, summary } = useMemo(() => {
    interface RawEvent {
      id: string;
      tanggal: string;
      tipe: 'Masuk' | 'Keluar';
      kodeSku: string;
      namaBarang: string;
      jenis: StockJenis;
      dokumen: string;
      noTransaksiSage: string;
      pihakTerkait: string;
      lokasi: string;
      lot: string;
      lotRaw: string;
      lotDetails?: InboundLog['lotDetails'];
      checker: string;
      qtyZak: number;
    }

    const rawEvents: RawEvent[] = [];

    for (const l of inboundLogs) {
      if (skuFilter !== 'Semua' && l.kodeSku !== skuFilter) continue;
      if (jenisFilter !== 'Semua' && l.jenis !== jenisFilter) continue;
      rawEvents.push({
        id: l.id,
        tanggal: l.tanggalMasuk,
        tipe: 'Masuk',
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        jenis: l.jenis,
        dokumen: l.noPoSuratJalan || '-',
        noTransaksiSage: l.noTransaksiSage || '-',
        pihakTerkait: l.asalPemasok || '-',
        lokasi: l.lokasi,
        lot: formatLotForExcel(l.lot, l.lotDetails),
        lotRaw: l.lot,
        lotDetails: l.lotDetails,
        checker: l.checker,
        qtyZak: l.jumlahZak,
      });
    }

    for (const o of outboundLogs) {
      if (skuFilter !== 'Semua' && o.kodeSku !== skuFilter) continue;
      if (jenisFilter !== 'Semua' && o.jenis !== jenisFilter) continue;
      rawEvents.push({
        id: o.id,
        tanggal: o.tanggalKeluar,
        tipe: 'Keluar',
        kodeSku: o.kodeSku,
        namaBarang: o.namaBarang,
        jenis: o.jenis,
        dokumen: o.noDo || '-',
        noTransaksiSage: '-',
        pihakTerkait: o.namaCustomer || '-',
        lokasi: o.lokasi,
        lot: formatLotForExcel(o.lot, o.lotDetails),
        lotRaw: o.lot,
        lotDetails: o.lotDetails,
        checker: o.checker,
        qtyZak: o.jumlahZak,
      });
    }

    rawEvents.sort((a, b) => {
      const d = a.tanggal.localeCompare(b.tanggal);
      if (d !== 0) return d;
      if (a.tipe !== b.tipe) return a.tipe === 'Masuk' ? -1 : 1;
      return a.id.localeCompare(b.id);
    });

    const runningPerSku = new Map<string, number>();
    let totalOpening = 0;

    // Hitung running balance per SKU dan juga saldo awal sebelum startDate
    const withBalances: Array<StockCardMovement & { lotRaw: string; lotDetails?: InboundLog['lotDetails'] }> = [];

    for (const ev of rawEvents) {
      const prevSku = runningPerSku.get(ev.kodeSku) ?? 0;
      const nextSku =
        ev.tipe === 'Masuk' ? prevSku + ev.qtyZak : Math.max(0, prevSku - ev.qtyZak);
      runningPerSku.set(ev.kodeSku, nextSku);

      if (startDate && ev.tanggal < startDate) {
        totalOpening += ev.tipe === 'Masuk' ? ev.qtyZak : -ev.qtyZak;
        continue;
      }
      if (endDate && ev.tanggal > endDate) {
        continue;
      }

      withBalances.push({
        id: ev.id,
        tanggal: ev.tanggal,
        tipe: ev.tipe,
        kodeSku: ev.kodeSku,
        namaBarang: ev.namaBarang,
        jenis: ev.jenis,
        dokumen: ev.dokumen,
        noTransaksiSage: ev.noTransaksiSage,
        pihakTerkait: ev.pihakTerkait,
        lokasi: ev.lokasi,
        lot: ev.lot,
        lotRaw: ev.lotRaw,
        lotDetails: ev.lotDetails,
        checker: ev.checker,
        masukZak: ev.tipe === 'Masuk' ? ev.qtyZak : 0,
        keluarZak: ev.tipe === 'Keluar' ? ev.qtyZak : 0,
        saldoSetelahZak: nextSku,
        saldoSetelahKg: nextSku * KG_PER_ZAK,
      });
    }

    const q = search.toLowerCase().trim();
    const visible = withBalances.filter((row) => {
      if (tipeFilter !== 'Semua' && row.tipe !== tipeFilter) return false;
      if (
        q &&
        !row.kodeSku.toLowerCase().includes(q) &&
        !row.namaBarang.toLowerCase().includes(q) &&
        !row.dokumen.toLowerCase().includes(q) &&
        !row.noTransaksiSage.toLowerCase().includes(q) &&
        !row.pihakTerkait.toLowerCase().includes(q) &&
        !row.lokasi.toLowerCase().includes(q) &&
        !row.checker.toLowerCase().includes(q) &&
        !formatDateShort(row.tanggal).toLowerCase().includes(q) &&
        !matchesLotSearch(q, row.lotRaw, row.lotDetails)
      ) {
        return false;
      }
      return true;
    });

    const totalMasuk = visible.reduce((s, r) => s + r.masukZak, 0);
    const totalKeluar = visible.reduce((s, r) => s + r.keluarZak, 0);
    const closingLedgerZak = Math.max(0, totalOpening + totalMasuk - totalKeluar);

    const fifoActualZak = batches
      .filter(
        (b) =>
          (skuFilter === 'Semua' || b.kodeSku === skuFilter) &&
          (jenisFilter === 'Semua' || b.jenis === jenisFilter),
      )
      .reduce((s, b) => s + b.sisaZak, 0);

    const sortedRows = sortOrder === 'terbaru' ? [...visible].reverse() : visible;

    return {
      openingZak: Math.max(0, totalOpening),
      rowsInRange: sortedRows,
      summary: {
        totalMasuk,
        totalKeluar,
        closingLedgerZak,
        fifoActualZak,
      },
    };
  }, [
    inboundLogs,
    outboundLogs,
    batches,
    skuFilter,
    jenisFilter,
    tipeFilter,
    startDate,
    endDate,
    search,
    sortOrder,
  ]);

  const exportExcel = async () => {
    const today = toLocalYmd(new Date());
    const skuLabel = skuFilter === 'Semua' ? 'Semua SKU' : skuFilter;
    const periodLabel =
      startDate && endDate
        ? `${formatDateShort(startDate)} s/d ${formatDateShort(endDate)}`
        : startDate
          ? `Mulai ${formatDateShort(startDate)}`
          : endDate
            ? `Sampai ${formatDateShort(endDate)}`
            : 'Semua Periode';

    await exportExcelWorkbook(`kartu-stok-barang-${today}.xlsx`, [
      {
        sheetName: 'Kartu Stok Barang',
        title: `KARTU STOK BARANG GUDANG (${skuLabel.toUpperCase()})`,
        subtitle: `Periode: ${periodLabel} | Jenis: ${jenisFilter} | Saldo Awal: ${openingZak} zak | Saldo Akhir Buku: ${summary.closingLedgerZak} zak | Stok FIFO Aktual: ${summary.fifoActualZak} zak`,
        tableName: 'TblKartuStokBarang',
        columns: [
          { header: 'Tanggal', align: 'center', width: 14 },
          { header: 'Mutasi', align: 'center', width: 11 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Jenis', align: 'center', width: 12 },
          { header: 'No PO / No DO', width: 18 },
          { header: 'No Sage', width: 16 },
          { header: 'Pemasok / Customer', width: 24 },
          { header: 'Lokasi', align: 'center', width: 12 },
          { header: 'Lot', width: 24 },
          { header: 'Masuk (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Keluar (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Saldo SKU (Zak)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Saldo SKU (Kg)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Checker', width: 16 },
        ],
        rows: rowsInRange.map((r) => [
          formatDateShort(r.tanggal),
          r.tipe,
          r.kodeSku,
          r.namaBarang,
          r.jenis,
          r.dokumen,
          r.noTransaksiSage,
          r.pihakTerkait,
          r.lokasi,
          r.lot,
          r.masukZak,
          r.keluarZak,
          r.saldoSetelahZak,
          r.saldoSetelahKg,
          r.checker,
        ]),
        totalsRow: [
          'TOTAL',
          '',
          '',
          `${rowsInRange.length} Mutasi`,
          '',
          '',
          '',
          '',
          '',
          '',
          summary.totalMasuk,
          summary.totalKeluar,
          summary.closingLedgerZak,
          summary.closingLedgerZak * KG_PER_ZAK,
          '',
        ],
      },
    ]);
  };

  return (
    <div className="space-y-4">
      {/* KPI Ringkasan Kartu Stok */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Saldo Awal Periode</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {openingZak.toLocaleString('id-ID')} zak
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {(openingZak * KG_PER_ZAK).toLocaleString('id-ID')} kg
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-emerald-700">Total Masuk</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-800 mt-1">
            +{summary.totalMasuk.toLocaleString('id-ID')} zak
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {(summary.totalMasuk * KG_PER_ZAK).toLocaleString('id-ID')} kg
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-amber-700">Total Keluar</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-800 mt-1">
            -{summary.totalKeluar.toLocaleString('id-ID')} zak
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {(summary.totalKeluar * KG_PER_ZAK).toLocaleString('id-ID')} kg
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500">Saldo Akhir / Stok FIFO</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {summary.closingLedgerZak.toLocaleString('id-ID')} zak
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            Aktual FIFO: {summary.fifoActualZak.toLocaleString('id-ID')} zak
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={skuFilter}
              onChange={(e) => setSkuFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white font-medium max-w-xs"
            >
              <option value="Semua">Semua SKU Barang</option>
              {skuOptions.map((s) => (
                <option key={s.kodeSku} value={s.kodeSku}>
                  {s.kodeSku} — {s.namaBarang}
                </option>
              ))}
            </select>

            <select
              value={jenisFilter}
              onChange={(e) => setJenisFilter(e.target.value as 'Semua' | StockJenis)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Jenis</option>
              <option value="Bukit">Bukit</option>
              <option value="Alokasi">Alokasi</option>
              <option value="Tokoplas">Tokoplas</option>
            </select>

            <div className="flex items-center p-1 bg-slate-100 rounded-lg">
              {(['Semua', 'Masuk', 'Keluar'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTipeFilter(t)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    tipeFilter === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari PO/DO, Lot, lokasi..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg w-full"
              />
            </div>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-600 font-medium">Periode:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
            />
            <button
              type="button"
              onClick={() => applyPreset('7days')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => applyPreset('month')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              Bulan Ini
            </button>
            {(startDate || endDate || jenisFilter !== 'Semua' || tipeFilter !== 'Semua' || search) && (
              <button
                type="button"
                onClick={() => applyPreset('reset')}
                className="px-2.5 py-1.5 text-[11px] font-semibold border border-amber-200 bg-amber-50 rounded-lg text-amber-900 hover:bg-amber-100"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-3">
            <span className="text-slate-600">
              Menampilkan <strong className="text-slate-900">{rowsInRange.length}</strong> mutasi
            </span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'kronologis' | 'terbaru')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium"
            >
              <option value="kronologis">Urut: Kronologis (Terlama → Terbaru)</option>
              <option value="terbaru">Urut: Terbaru di Atas</option>
            </select>
          </div>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5 max-h-[560px] overflow-y-auto pr-0.5">
        {rowsInRange.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            Belum ada mutasi kartu stok pada filter ini.
          </div>
        ) : (
          rowsInRange.map((r) => (
            <div key={`${r.tipe}_${r.id}`} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {formatDateShort(r.tanggal)} · {r.dokumen}
                  </div>
                  <div className="font-semibold text-slate-900">
                    {r.kodeSku} — {r.namaBarang}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-bold shrink-0 ${
                    r.tipe === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {r.tipe === 'Masuk' ? (
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  )}
                  {r.tipe === 'Masuk' ? `+${r.masukZak}` : `-${r.keluarZak}`} zak
                </span>
              </div>
              <div className="bg-slate-50 rounded-lg p-2.5 text-[11px] space-y-1 text-slate-700">
                <div>
                  Lokasi: <strong className="font-mono text-emerald-900">{r.lokasi}</strong> · {r.jenis}
                </div>
                <div className="truncate">Lot: {r.lot}</div>
                <div className="truncate">
                  {r.tipe === 'Masuk' ? 'Pemasok' : 'Customer'}: {r.pihakTerkait}
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Checker: {r.checker}</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  Saldo SKU: {r.saldoSetelahZak.toLocaleString('id-ID')} zak ({r.saldoSetelahKg.toLocaleString('id-ID')} kg)
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal &amp; Mutasi</th>
                <th className="py-3 px-3 font-semibold">SKU &amp; Nama Barang</th>
                <th className="py-3 px-3 font-semibold">Dokumen &amp; Pihak</th>
                <th className="py-3 px-3 font-semibold">Lokasi &amp; Lot</th>
                <th className="py-3 px-3 font-semibold text-right text-emerald-800">Masuk (Zak)</th>
                <th className="py-3 px-3 font-semibold text-right text-amber-800">Keluar (Zak)</th>
                <th className="py-3 px-4 font-semibold text-right">Saldo SKU</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rowsInRange.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Belum ada mutasi kartu stok pada filter ini.
                  </td>
                </tr>
              ) : (
                rowsInRange.map((r) => (
                  <tr key={`${r.tipe}_${r.id}`} className="hover:bg-emerald-50/35 align-top">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-medium text-slate-900">{formatDateShort(r.tanggal)}</div>
                      <div
                        className={`inline-flex items-center gap-1 text-[11px] font-bold mt-0.5 ${
                          r.tipe === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {r.tipe === 'Masuk' ? (
                          <ArrowDownLeft className="w-3 h-3" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        {r.tipe}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold text-slate-900">{r.kodeSku}</div>
                      <div className="text-slate-700">{r.namaBarang}</div>
                      <div className="text-[11px] text-slate-500">{r.jenis}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold text-slate-900">{r.dokumen}</div>
                      <div className="text-[11px] text-slate-600">{r.pihakTerkait}</div>
                      {r.noTransaksiSage !== '-' && (
                        <div className="text-[11px] font-mono text-amber-800">Sage: {r.noTransaksiSage}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 min-w-[170px]">
                      <div className="font-mono font-bold text-emerald-800">{r.lokasi}</div>
                      <div className="text-[11px] font-mono text-slate-600">{r.lot}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                      {r.masukZak > 0 ? `+${r.masukZak.toLocaleString('id-ID')}` : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-amber-700 whitespace-nowrap">
                      {r.keluarZak > 0 ? `-${r.keluarZak.toLocaleString('id-ID')}` : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        {r.saldoSetelahZak.toLocaleString('id-ID')} zak
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.saldoSetelahKg.toLocaleString('id-ID')} kg
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {rowsInRange.length > 0 && (
              <tfoot className="bg-amber-50/70 border-t border-slate-200 font-semibold text-xs">
                <tr>
                  <td colSpan={4} className="py-2.5 px-4 text-slate-800">
                    Total Mutasi ({rowsInRange.length} transaksi) · Saldo Awal:{' '}
                    {openingZak.toLocaleString('id-ID')} zak
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-800">
                    +{summary.totalMasuk.toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-amber-800">
                    -{summary.totalKeluar.toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                    {summary.closingLedgerZak.toLocaleString('id-ID')} zak
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
};
