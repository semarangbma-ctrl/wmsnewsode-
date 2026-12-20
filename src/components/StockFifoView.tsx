import React, { useEffect, useMemo, useState } from 'react';
import { Boxes, Download, FileSpreadsheet, MapPin, Pencil, Printer, QrCode, Search, X } from 'lucide-react';
import { createBatchLabel, createLocationLabel, PrintableLabel } from '../lib/barcodeUtils';
import { formatDateShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { sortBatchesFifo } from '../lib/fifoEngine';
import { formatLotForExcel, matchesLotSearch, roundQty } from '../lib/lotUtils';
import {
  AGING_BUCKET_META,
  AgingBucketKey,
  computeAgeDays,
  getAgingBucket,
  summarizeStockAging,
} from '../lib/managerUtils';
import { updateStockBatch } from '../services/wmsService';
import { KG_PER_ZAK, MasterLocation, StockBatch, WAREHOUSE_AREAS } from '../types/wms';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { LabelPrintModal } from './LabelPrintModal';
import { LotBadges } from './LotBadges';

interface StockFifoViewProps {
  batches: StockBatch[];
  locations: MasterLocation[];
  initialAreaFilter?: string;
  initialSearch?: string;
  canManage?: boolean;
  onReload?: () => Promise<void>;
  onOpenExcelCompare?: () => void;
}

type OccupancyFilter = 'Semua' | 'Kosong' | 'Terisi' | 'Penuh';

export const StockFifoView: React.FC<StockFifoViewProps> = ({
  batches,
  locations,
  initialAreaFilter = 'Semua',
  initialSearch = '',
  canManage = false,
  onReload,
  onOpenExcelCompare,
}) => {
  const [search, setSearch] = useState(initialSearch);
  const [areaFilter, setAreaFilter] = useState<string>(initialAreaFilter);
  const [agingFilter, setAgingFilter] = useState<'Semua' | AgingBucketKey | '>60'>('Semua');
  const [occupancyFilter, setOccupancyFilter] = useState<OccupancyFilter>('Semua');
  const [viewMode, setViewMode] = useState<'batch' | 'peta'>('batch');
  const [scanOpen, setScanOpen] = useState(false);
  const [printLabels, setPrintLabels] = useState<PrintableLabel[]>([]);
  const [printTitle, setPrintTitle] = useState('Cetak Label');
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    setAreaFilter(initialAreaFilter);
  }, [initialAreaFilter]);

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
    }
  }, [initialSearch]);

  // Edit Stok per Lokasi / Batch
  const [locationPickerData, setLocationPickerData] = useState<{
    kodeArea: string;
    area: string;
    items: StockBatch[];
  } | null>(null);
  const [editingBatch, setEditingBatch] = useState<StockBatch | null>(null);
  const [editUnit, setEditUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [editQtyInput, setEditQtyInput] = useState<string>('');
  const [editLokasiKode, setEditLokasiKode] = useState<string>('');
  const [editCatatan, setEditCatatan] = useState<string>('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const activeBatches = useMemo(
    () => sortBatchesFifo(batches.filter((b) => b.sisaZak > 0 && b.status === 'Tersedia')),
    [batches],
  );

  const agingSummary = useMemo(() => summarizeStockAging(activeBatches), [activeBatches]);

  const filteredBatches = useMemo(() => {
    const q = search.toLowerCase().trim();
    return activeBatches.filter((b) => {
      if (areaFilter !== 'Semua' && b.lokasiArea !== areaFilter) return false;
      if (agingFilter !== 'Semua') {
        const age = computeAgeDays(b.tanggalMasuk);
        if (agingFilter === '>60') {
          if (age <= 60) return false;
        } else if (getAgingBucket(age) !== agingFilter) {
          return false;
        }
      }
      if (
        q &&
        !b.kodeSku.toLowerCase().includes(q) &&
        !b.namaBarang.toLowerCase().includes(q) &&
        !b.lokasiKode.toLowerCase().includes(q) &&
        !matchesLotSearch(q, b.lot, b.lotDetails)
      ) {
        return false;
      }
      return true;
    });
  }, [activeBatches, areaFilter, agingFilter, search]);

  const totalZakFiltered = useMemo(
    () => roundQty(filteredBatches.reduce((sum, b) => sum + b.sisaZak, 0)),
    [filteredBatches],
  );

  const locationUsageMap = useMemo(() => {
    const map = new Map<string, { usedZak: number; items: StockBatch[] }>();
    for (const b of activeBatches) {
      const key = b.lokasiKode.toUpperCase();
      const entry = map.get(key) ?? { usedZak: 0, items: [] };
      entry.usedZak = roundQty(entry.usedZak + b.sisaZak);
      entry.items.push(b);
      map.set(key, entry);
    }
    return map;
  }, [activeBatches]);

  const occupancyCounts = useMemo(() => {
    let kosong = 0;
    let terisi = 0;
    let penuh = 0;
    for (const loc of locations) {
      if (areaFilter !== 'Semua' && loc.area !== areaFilter) continue;
      const used = locationUsageMap.get(loc.kodeArea.toUpperCase())?.usedZak ?? 0;
      if (used <= 0) kosong++;
      else if (used >= loc.kapasitasMaksimalZak) penuh++;
      else terisi++;
    }
    return { kosong, terisi, penuh };
  }, [locations, areaFilter, locationUsageMap]);

  const filteredLocations = useMemo(() => {
    return locations.filter((l) => {
      if (areaFilter !== 'Semua' && l.area !== areaFilter) return false;
      const usage = locationUsageMap.get(l.kodeArea.toUpperCase());
      const usedZak = usage?.usedZak ?? 0;
      const isFull = usedZak >= l.kapasitasMaksimalZak && l.kapasitasMaksimalZak > 0;
      const isPartial = usedZak > 0 && !isFull;
      const isEmpty = usedZak <= 0;

      if (occupancyFilter === 'Kosong' && !isEmpty) return false;
      if (occupancyFilter === 'Terisi' && !isPartial) return false;
      if (occupancyFilter === 'Penuh' && !isFull) return false;

      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const matchesBatch = usage?.items.some(
          (i) =>
            i.kodeSku.toLowerCase().includes(q) ||
            i.namaBarang.toLowerCase().includes(q) ||
            matchesLotSearch(q, i.lot, i.lotDetails),
        );
        if (!l.kodeArea.toLowerCase().includes(q) && !matchesBatch) return false;
      }
      return true;
    });
  }, [locations, areaFilter, occupancyFilter, search, locationUsageMap]);

  const openEditBatch = (batch: StockBatch) => {
    setLocationPickerData(null);
    setEditingBatch(batch);
    setEditUnit('ZAK');
    setEditQtyInput(String(batch.sisaZak));
    setEditLokasiKode(batch.lokasiKode);
    setEditCatatan(batch.catatan || '');
    setEditError('');
  };

  const handleOpenLocationEdit = (loc: MasterLocation, items: StockBatch[]) => {
    if (!canManage || items.length === 0) return;
    if (items.length === 1) {
      openEditBatch(items[0]);
      return;
    }
    setLocationPickerData({
      kodeArea: loc.kodeArea,
      area: loc.area,
      items,
    });
  };

  const parsedEditSisaZak = useMemo(() => {
    const val = Number(editQtyInput);
    if (Number.isNaN(val) || val < 0) return 0;
    return editUnit === 'KG' ? roundQty(val / KG_PER_ZAK) : roundQty(val);
  }, [editQtyInput, editUnit]);

  const parsedEditSisaKg = useMemo(() => {
    const val = Number(editQtyInput);
    if (Number.isNaN(val) || val < 0) return 0;
    return editUnit === 'KG' ? roundQty(val) : roundQty(parsedEditSisaZak * KG_PER_ZAK);
  }, [editQtyInput, editUnit, parsedEditSisaZak]);

  const selectedTargetLocation = useMemo(() => {
    const clean = editLokasiKode.trim().toUpperCase();
    return locations.find((l) => l.kodeArea.toUpperCase() === clean) || null;
  }, [locations, editLokasiKode]);

  const handleSaveBatchEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBatch) return;
    const rawNum = Number(editQtyInput);
    if (Number.isNaN(rawNum) || rawNum < 0) {
      setEditError('Jumlah stok harus bernilai >= 0.');
      return;
    }
    const cleanLokasi = editLokasiKode.trim().toUpperCase();
    if (!cleanLokasi) {
      setEditError('Kode lokasi wajib diisi.');
      return;
    }

    setEditSaving(true);
    setEditError('');
    setStatusMessage('');
    try {
      await updateStockBatch(editingBatch.id, {
        sisaZak: parsedEditSisaZak,
        sisaKg: parsedEditSisaKg,
        lokasiKode: cleanLokasi,
        lokasiArea: selectedTargetLocation?.area || editingBatch.lokasiArea || 'Lokasi Manual',
        catatan: editCatatan.trim(),
      });
      setEditingBatch(null);
      setStatusMessage(
        `Stok ${editingBatch.namaBarang} di lokasi ${cleanLokasi} diperbarui menjadi ${parsedEditSisaZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak.`,
      );
      await onReload?.();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui jumlah stok lokasi.');
    } finally {
      setEditSaving(false);
    }
  };

  const fmtNum = (n: number) => roundQty(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });

  const exportExcel = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const totalZak = roundQty(filteredBatches.reduce((sum, b) => sum + b.sisaZak, 0));
    const totalKg = roundQty(filteredBatches.reduce((sum, b) => sum + b.sisaKg, 0));
    const totalKapasitas = filteredLocations.reduce((sum, l) => sum + l.kapasitasMaksimalZak, 0);
    const totalTerisi = roundQty(
      filteredLocations.reduce(
        (sum, l) => sum + (locationUsageMap.get(l.kodeArea.toUpperCase())?.usedZak ?? 0),
        0,
      ),
    );

    await exportExcelWorkbook(`stok-fifo-${today}.xlsx`, [
      {
        sheetName: 'Stok Aktif FIFO',
        title: 'DAFTAR STOK AKTIF (URUTAN PRIORITAS FIFO)',
        subtitle: `Filter Area: ${areaFilter} | Tanggal Cetak: ${formatDateShort(today)}`,
        tableName: 'TblStokFifo',
        columns: [
          { header: 'Prioritas FIFO', align: 'center', width: 15 },
          { header: 'Tanggal Masuk', align: 'center', width: 15 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Grade', width: 14 },
          { header: 'Lokasi', align: 'center', width: 12 },
          { header: 'Area', width: 16 },
          { header: 'Lot (Multi Gabungan)', width: 30 },
          { header: 'Pemasok', width: 24 },
          { header: 'No PO/SJ', width: 20 },
          { header: 'Sisa Zak', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Sisa Kg', align: 'right', numFmt: '#,##0.##', width: 14 },
        ],
        rows: filteredBatches.map((b, idx) => [
          idx + 1,
          formatDateShort(b.tanggalMasuk),
          b.kodeSku,
          b.namaBarang,
          b.grade,
          b.lokasiKode,
          b.lokasiArea,
          formatLotForExcel(b.lot, b.lotDetails),
          b.asalPemasok,
          b.noPoSuratJalan,
          b.sisaZak,
          b.sisaKg,
        ]),
        totalsRow: ['TOTAL', '', '', `${filteredBatches.length} Batch`, '', '', '', '', '', '', totalZak, totalKg],
      },
      {
        sheetName: 'Status Lokasi Gudang',
        title: 'REKAP OKUPANSI LOKASI PENYIMPANAN GUDANG',
        subtitle: `Filter Area: ${areaFilter} | Status: ${occupancyFilter} | Tanggal Cetak: ${formatDateShort(today)}`,
        tableName: 'TblLokasiGudang',
        columns: [
          { header: 'Kode Lokasi', align: 'center', width: 14 },
          { header: 'Area Gudang', width: 18 },
          { header: 'Status', align: 'center', width: 16 },
          { header: 'Nama Barang Tersimpan', width: 32 },
          { header: 'Terisi (Zak)', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Kapasitas (Zak)', align: 'right', numFmt: '#,##0.##', width: 16 },
          { header: 'Sisa Ruang (Zak)', align: 'right', numFmt: '#,##0.##', width: 16 },
        ],
        rows: filteredLocations.map((loc) => {
          const usage = locationUsageMap.get(loc.kodeArea.toUpperCase());
          const usedZak = usage?.usedZak ?? 0;
          const isFull = usedZak >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0;
          const status = usedZak <= 0 ? 'Kosong' : isFull ? 'Penuh' : 'Terisi';
          const itemsLabel =
            usage && usage.items.length > 0
              ? Array.from(new Set(usage.items.map((i) => i.namaBarang))).join(', ')
              : 'Kosong';
          return [
            loc.kodeArea,
            loc.area,
            status,
            itemsLabel,
            usedZak,
            loc.kapasitasMaksimalZak,
            roundQty(Math.max(0, loc.kapasitasMaksimalZak - usedZak)),
          ];
        }),
        totalsRow: [
          'TOTAL',
          `${filteredLocations.length} Lokasi`,
          '',
          '',
          totalTerisi,
          totalKapasitas,
          roundQty(Math.max(0, totalKapasitas - totalTerisi)),
        ],
      },
    ]);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Toolbar & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari SKU, barang, lot, lokasi..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
            </div>
            <button
              type="button"
              onClick={() => setScanOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold border border-emerald-700 bg-[#0F3D24] text-amber-300 hover:bg-emerald-900 whitespace-nowrap shrink-0"
              title="Scan Barcode / QR Lokasi atau Batch"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan</span>
            </button>
          </div>

          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
          >
            <option value="Semua">Semua Area Gudang</option>
            {WAREHOUSE_AREAS.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('batch')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'batch' ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Boxes className="w-3.5 h-3.5" />
              Daftar Batch FIFO
            </button>
            <button
              type="button"
              onClick={() => setViewMode('peta')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'peta' ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Peta Lokasi ({filteredLocations.length})
            </button>
          </div>

          {onOpenExcelCompare && (
            <button
              type="button"
              onClick={onOpenExcelCompare}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-emerald-700 bg-white text-emerald-900 hover:bg-emerald-50 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              Bandingkan Excel
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-700 hover:text-emerald-900 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter Aging Stok (Umur Simpan) */}
      <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-600 mr-1">Aging Stok:</span>
          {(
            [
              { id: 'Semua', label: 'Semua Umur' },
              { id: '0-30', label: `0–30 hr (${agingSummary.buckets[0].batchCount})` },
              { id: '31-60', label: `31–60 hr (${agingSummary.buckets[1].batchCount})` },
              { id: '61-90', label: `61–90 hr (${agingSummary.buckets[2].batchCount})` },
              { id: '>90', label: `>90 hr (${agingSummary.buckets[3].batchCount})` },
              { id: '>60', label: `Mengendap >60 hr (${agingSummary.overdue60Count})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAgingFilter(opt.id)}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                agingFilter === opt.id
                  ? opt.id === '>90' || opt.id === '>60'
                    ? 'bg-red-700 text-white font-semibold'
                    : 'bg-[#0F3D24] text-amber-300 font-semibold'
                  : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="font-mono tabular-nums text-[11px] text-slate-600 shrink-0">
          Rata-rata umur: <strong>{agingSummary.avgAgeDays} hr</strong> · Mengendap &gt;60 hr:{' '}
          <strong className={agingSummary.overdue60Zak > 0 ? 'text-amber-700' : 'text-emerald-700'}>
            {fmtNum(agingSummary.overdue60Zak)} zak
          </strong>
        </span>
      </div>

      {/* Summary Strip */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
        <span className="font-medium text-emerald-950">
          Menampilkan <span className="font-mono font-bold tabular-nums">{filteredBatches.length}</span> batch stok aktif
          diurutkan dari tanggal masuk terlama (First-In, First-Out).
        </span>
        <span className="font-mono tabular-nums font-bold text-emerald-900">
          Total: {fmtNum(totalZakFiltered)} Zak · {fmtNum(totalZakFiltered * KG_PER_ZAK)} Kg
        </span>
      </div>

      {viewMode === 'batch' ? (
        <>
          {/* Mobile Cards (HP) */}
          <div className="md:hidden space-y-3">
            {filteredBatches.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
                Tidak ada batch stok aktif yang cocok dengan filter saat ini.
              </div>
            ) : (
              filteredBatches.map((batch, idx) => {
                const ageDays = computeAgeDays(batch.tanggalMasuk);
                const bucket = getAgingBucket(ageDays);
                return (
                <div key={batch.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-mono font-bold text-xs">
                        #{idx + 1}
                      </span>
                      <span className="font-mono text-xs text-slate-600">{formatDateShort(batch.tanggalMasuk)}</span>
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${AGING_BUCKET_META[bucket].badgeClass}`}>
                        {ageDays} hr
                      </span>
                    </div>
                    <div className="font-mono text-xs font-bold text-emerald-800">
                      {batch.lokasiKode} · {batch.lokasiArea}
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-lg p-2.5 text-xs space-y-1.5">
                    <div className="font-mono font-semibold text-slate-900">{batch.kodeSku}</div>
                    <div className="font-medium text-slate-900">
                      {batch.namaBarang} · {batch.grade}
                    </div>
                    <div className="pt-0.5">
                      <LotBadges lot={batch.lot} lotDetails={batch.lotDetails} compact />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <div className="text-slate-600 truncate pr-2">
                      {batch.asalPemasok} · <span className="font-mono">{batch.noPoSuratJalan}</span>
                    </div>
                    <div className="font-mono tabular-nums text-right shrink-0">
                      <span className="font-bold text-slate-900">{fmtNum(batch.sisaZak)} zak</span>{' '}
                      <span className="text-slate-500">({fmtNum(batch.sisaKg)} kg)</span>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPrintLabels([createBatchLabel(batch)]);
                          setPrintTitle(`Label Batch ${batch.kodeSku}`);
                          setPrintOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white text-slate-700 border border-slate-300 hover:bg-slate-50"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Label
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditBatch(batch)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit Stok &amp; Lokasi
                      </button>
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>

          {/* Desktop Table (PC) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50 text-emerald-950 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Urutan FIFO</th>
                    <th className="py-3 px-4 font-semibold">Tgl Masuk</th>
                    <th className="py-3 px-4 font-semibold">Kode SKU</th>
                    <th className="py-3 px-4 font-semibold">Nama Barang &amp; Grade</th>
                    <th className="py-3 px-4 font-semibold">Lokasi</th>
                    <th className="py-3 px-4 font-semibold">No Lot (Multi Gabungan)</th>
                    <th className="py-3 px-4 font-semibold">Pemasok / PO</th>
                    <th className="py-3 px-4 font-semibold text-right">Sisa Zak</th>
                    <th className="py-3 px-4 font-semibold text-right">Sisa Kg</th>
                    {canManage && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBatches.length === 0 ? (
                    <tr>
                      <td colSpan={canManage ? 10 : 9} className="py-10 text-center text-slate-500">
                        Tidak ada batch stok aktif yang cocok dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    filteredBatches.map((batch, idx) => {
                      const ageDays = computeAgeDays(batch.tanggalMasuk);
                      const bucket = getAgingBucket(ageDays);
                      return (
                      <tr key={batch.id} className="hover:bg-emerald-50/30 align-top">
                        <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-amber-700">
                          #{idx + 1}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap space-y-1">
                          <div>{formatDateShort(batch.tanggalMasuk)}</div>
                          <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-bold ${AGING_BUCKET_META[bucket].badgeClass}`}>
                            {ageDays} hr
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {batch.kodeSku}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{batch.namaBarang}</div>
                          <div className="text-[11px] text-slate-500">{batch.grade}</div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="font-mono font-bold text-emerald-800">{batch.lokasiKode}</span>
                          <span className="text-slate-500"> · {batch.lokasiArea}</span>
                        </td>
                        <td className="py-2.5 px-4 min-w-[200px]">
                          <LotBadges lot={batch.lot} lotDetails={batch.lotDetails} compact />
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-800">{batch.asalPemasok}</div>
                          <div className="text-[11px] font-mono text-slate-500">{batch.noPoSuratJalan}</div>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right font-bold text-slate-900">
                          {fmtNum(batch.sisaZak)}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600">
                          {fmtNum(batch.sisaKg)}
                        </td>
                        {canManage && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setPrintLabels([createBatchLabel(batch)]);
                                  setPrintTitle(`Label Batch ${batch.kodeSku}`);
                                  setPrintOpen(true);
                                }}
                                className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800"
                                title="Cetak label batch barcode/QR"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditBatch(batch)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100"
                                title="Edit jumlah stok atau lokasi"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {/* Legenda Warna Status Lokasi & Filter Status */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-900">
                <span className="w-3 h-3 rounded bg-emerald-500 border border-emerald-700 inline-block" />
                Hijau: Kosong ({occupancyCounts.kosong})
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-900">
                <span className="w-3 h-3 rounded bg-amber-400 border border-amber-600 inline-block" />
                Kuning: Terisi ({occupancyCounts.terisi})
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-red-900">
                <span className="w-3 h-3 rounded bg-red-600 border border-red-800 inline-block" />
                Merah: Penuh ({occupancyCounts.penuh})
              </span>
            </div>

            <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
              {(['Semua', 'Kosong', 'Terisi', 'Penuh'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOccupancyFilter(st)}
                  className={`flex-1 sm:flex-none px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    occupancyFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {filteredLocations.map((loc) => {
              const usage = locationUsageMap.get(loc.kodeArea.toUpperCase());
              const usedZak = usage?.usedZak ?? 0;
              const isFull = usedZak >= loc.kapasitasMaksimalZak && loc.kapasitasMaksimalZak > 0;
              const isPartial = usedZak > 0 && !isFull;
              const pct =
                loc.kapasitasMaksimalZak > 0
                  ? Math.min(100, Math.round((usedZak / loc.kapasitasMaksimalZak) * 100))
                  : 0;

              const cardStyle = isFull
                ? 'bg-red-50 border-red-400 text-red-950'
                : isPartial
                  ? 'bg-amber-50 border-amber-400 text-amber-950'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-950';

              const barStyle = isFull
                ? 'bg-red-600'
                : isPartial
                  ? 'bg-amber-500'
                  : 'bg-emerald-600';

              const statusText = isFull ? 'Penuh' : isPartial ? 'Terisi' : 'Kosong';
              const statusTextColor = isFull
                ? 'text-red-700'
                : isPartial
                  ? 'text-amber-800'
                  : 'text-emerald-800';

              return (
                <div key={loc.id} className={`p-3 rounded-xl border ${cardStyle} flex flex-col justify-between`}>
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono font-bold text-sm">{loc.kodeArea}</span>
                      <span className={`text-[11px] font-semibold ${statusTextColor}`}>{statusText}</span>
                    </div>
                    <div className="text-[11px] opacity-80 truncate">
                      {loc.area} · <span className="font-mono tabular-nums">{pct}%</span>
                    </div>
                    <div className="mt-2 h-2 w-full bg-white/80 rounded-full overflow-hidden border border-black/5">
                      <div className={`h-full rounded-full ${barStyle}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-2 text-xs font-mono tabular-nums font-semibold">
                      {fmtNum(usedZak)} / {loc.kapasitasMaksimalZak} zak
                    </div>
                    <div className="mt-1 text-[11px] font-medium truncate opacity-90">
                      {usage && usage.items.length > 0
                        ? Array.from(new Set(usage.items.map((i) => i.namaBarang))).join(', ')
                        : 'Kosong'}
                    </div>
                  </div>
                  {canManage && (
                    <div className="mt-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPrintLabels([createLocationLabel(loc, usedZak)]);
                          setPrintTitle(`Label Lokasi ${loc.kodeArea}`);
                          setPrintOpen(true);
                        }}
                        className="p-1 rounded-md bg-white/90 hover:bg-white border border-black/15 text-slate-700 shrink-0"
                        title={`Cetak label lokasi ${loc.kodeArea}`}
                      >
                        <Printer className="w-3 h-3" />
                      </button>
                      {usage && usage.items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenLocationEdit(loc, usage.items)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white/90 hover:bg-white border border-black/15 text-slate-800"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit ({usage.items.length})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Pilih Batch di Lokasi (jika 1 lokasi punya > 1 batch) */}
      {locationPickerData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-emerald-900 text-white">
              <div className="text-sm font-bold">
                Pilih Batch di Lokasi {locationPickerData.kodeArea} ({locationPickerData.area})
              </div>
              <button
                type="button"
                onClick={() => setLocationPickerData(null)}
                className="p-1 rounded hover:bg-emerald-800 text-emerald-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[70vh] overflow-y-auto">
              {locationPickerData.items.map((b) => (
                <div
                  key={b.id}
                  className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{b.namaBarang}</div>
                    <div className="text-[11px] font-mono text-slate-600">
                      {formatDateShort(b.tanggalMasuk)} · Lot: {b.lot}
                    </div>
                    <div className="text-xs font-mono font-semibold text-emerald-800 mt-0.5">
                      {fmtNum(b.sisaZak)} zak ({fmtNum(b.sisaKg)} kg)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditBatch(b)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Edit Jumlah Stok & Lokasi */}
      {editingBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-[#0F3D24] text-white">
              <div className="text-sm font-bold">Edit Jumlah Stok Sesuai Lokasi</div>
              <button
                type="button"
                onClick={() => setEditingBatch(null)}
                className="p-1 rounded hover:bg-emerald-800 text-emerald-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveBatchEdit} className="p-4 space-y-3.5">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="font-bold text-slate-900">{editingBatch.namaBarang}</div>
                <div className="font-mono text-slate-600">
                  SKU: {editingBatch.kodeSku} · Tgl Masuk: {formatDateShort(editingBatch.tanggalMasuk)}
                </div>
                <div className="font-mono text-slate-600 truncate">Lot: {editingBatch.lot}</div>
              </div>

              {editError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {editError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Lokasi Penyimpanan (Pilih / Ketik Kode Rak)
                </label>
                <input
                  type="text"
                  list="stock-fifo-edit-locations"
                  value={editLokasiKode}
                  onChange={(e) => setEditLokasiKode(e.target.value.toUpperCase())}
                  maxLength={40}
                  placeholder="Contoh: A01"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono uppercase"
                  required
                />
                <datalist id="stock-fifo-edit-locations">
                  {locations.map((loc) => {
                    const usedRaw = locationUsageMap.get(loc.kodeArea.toUpperCase())?.usedZak ?? 0;
                    const usedOther =
                      loc.kodeArea.toUpperCase() === editingBatch.lokasiKode.toUpperCase()
                        ? Math.max(0, roundQty(usedRaw - editingBatch.sisaZak))
                        : usedRaw;
                    const free = Math.max(0, roundQty(loc.kapasitasMaksimalZak - usedOther));
                    return (
                      <option key={loc.id} value={loc.kodeArea}>
                        {loc.area} — Sisa {fmtNum(free)} / {loc.kapasitasMaksimalZak} zak
                      </option>
                    );
                  })}
                </datalist>
                <div className="text-[11px] text-slate-500 mt-1">
                  {selectedTargetLocation ? (
                    <>
                      Area: <span className="font-semibold">{selectedTargetLocation.area}</span> · Kapasitas:{' '}
                      {selectedTargetLocation.kapasitasMaksimalZak} zak
                    </>
                  ) : (
                    'Lokasi manual (di luar Master Lokasi)'
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Jumlah Stok Baru ({editUnit === 'ZAK' ? 'Zak' : 'Kg'})
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditQtyInput('0')}
                      className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                    >
                      Set 0
                    </button>
                    <div className="inline-flex rounded border border-slate-300 overflow-hidden text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          if (editUnit === 'KG') {
                            setEditQtyInput(String(parsedEditSisaZak));
                          }
                          setEditUnit('ZAK');
                        }}
                        className={`px-2 py-0.5 font-semibold ${
                          editUnit === 'ZAK' ? 'bg-emerald-700 text-white' : 'bg-slate-50 text-slate-600'
                        }`}
                      >
                        Zak
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (editUnit === 'ZAK') {
                            setEditQtyInput(String(parsedEditSisaKg));
                          }
                          setEditUnit('KG');
                        }}
                        className={`px-2 py-0.5 font-semibold ${
                          editUnit === 'KG' ? 'bg-emerald-700 text-white' : 'bg-slate-50 text-slate-600'
                        }`}
                      >
                        Kg
                      </button>
                    </div>
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={editQtyInput}
                  onChange={(e) => setEditQtyInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  required
                />
                <div className="text-[11px] text-slate-500 mt-1 font-mono">
                  Setara: <span className="font-bold text-emerald-900">{fmtNum(parsedEditSisaZak)} zak</span> (
                  {fmtNum(parsedEditSisaKg)} kg)
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan (Opsional)</label>
                <input
                  type="text"
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  maxLength={250}
                  placeholder="Alasan penyesuaian atau pindah lokasi..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingBatch(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        dataset={{
          locations,
          stockBatches: batches,
          skus: [],
          inspectionAssets: [],
        }}
        mode="pick"
        title="Scan Lokasi / Batch FIFO"
        hint="Pindai barcode atau QR untuk memfilter daftar stok FIFO secara instan."
        onDetected={(raw, res) => {
          if (res.kind === 'location') {
            setAreaFilter('Semua');
            setSearch(res.location.kodeArea);
          } else if (res.kind === 'batch') {
            setAreaFilter('Semua');
            setSearch(res.batch.lot || res.batch.kodeSku);
          } else if (res.kind === 'sku') {
            setSearch(res.sku.kodeSku);
          } else {
            setSearch(raw);
          }
        }}
      />

      <LabelPrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        labels={printLabels}
        title={printTitle}
      />
    </div>
  );
};

