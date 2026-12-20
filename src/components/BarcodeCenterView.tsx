import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckSquare,
  Keyboard,
  MapPin,
  Package,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
  Square,
  Tag,
} from 'lucide-react';
import {
  BarcodeDataset,
  BarcodeFormatType,
  BarcodeScanResult,
  buildAssetBarcode,
  buildLocationBarcode,
  buildSkuBarcode,
  createAssetLabel,
  createBatchLabel,
  createLocationLabel,
  createSkuLabel,
  getInspectionCategoryLabel,
  parseBarcodePayload,
  PrintableLabel,
} from '../lib/barcodeUtils';
import {
  InspectionAsset,
  InspectionCategory,
  MasterLocation,
  MasterSku,
  MenuId,
  StockBatch,
  WAREHOUSE_AREAS,
} from '../types/wms';
import { BarcodeScannerModal, ScanResultCard } from './BarcodeScannerModal';
import { LabelPrintModal } from './LabelPrintModal';

type CenterTab = 'scan' | 'lokasi' | 'batch' | 'sku' | 'aset';

interface ScanHistoryEntry {
  id: string;
  time: string;
  raw: string;
  summary: string;
  result: BarcodeScanResult;
}

interface BarcodeCenterViewProps {
  locations: MasterLocation[];
  stockBatches: StockBatch[];
  skus: MasterSku[];
  inspectionAssets: InspectionAsset[];
  allowedMenus: MenuId[];
  canPrintLabels: boolean;
  onNavigate: (menu: MenuId, opts?: { search?: string; inspectAssetId?: string }) => void;
}

function summarizeResult(res: BarcodeScanResult): string {
  switch (res.kind) {
    case 'location':
      return `Lokasi ${res.location.kodeArea} (${res.location.area})`;
    case 'batch':
      return `Batch ${res.batch.kodeSku} · Lot ${res.batch.lot || '-'}`;
    case 'sku':
      return `SKU ${res.sku.kodeSku}`;
    case 'asset':
      return `${getInspectionCategoryLabel(res.asset.kategori)} ${res.asset.kodeUnit}`;
    default:
      return `Tidak dikenal: ${res.raw}`;
  }
}

export const BarcodeCenterView: React.FC<BarcodeCenterViewProps> = ({
  locations,
  stockBatches,
  skus,
  inspectionAssets,
  allowedMenus,
  canPrintLabels,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<CenterTab>('scan');
  const [defaultFormat, setDefaultFormat] = useState<BarcodeFormatType>('BOTH');

  // Scan tab state
  const [manualInput, setManualInput] = useState('');
  const [scanResult, setScanResult] = useState<BarcodeScanResult | null>(null);
  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Filters & selection state
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('Semua');
  const [assetCatFilter, setAssetCatFilter] = useState<'Semua' | InspectionCategory>('Semua');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Print modal state
  const [printLabels, setPrintLabels] = useState<PrintableLabel[]>([]);
  const [printTitle, setPrintTitle] = useState('Pratinjau & Cetak Label');
  const [printOpen, setPrintOpen] = useState(false);

  const dataset: BarcodeDataset = useMemo(
    () => ({ locations, stockBatches, skus, inspectionAssets }),
    [locations, stockBatches, skus, inspectionAssets],
  );

  useEffect(() => {
    setSelectedIds(new Set());
    setSearch('');
    if (activeTab === 'scan') {
      const t = window.setTimeout(() => scanInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [activeTab]);

  const occupancyByLoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of stockBatches) {
      if (b.status !== 'Tersedia' || b.sisaZak <= 0) continue;
      const key = b.lokasiKode.trim().toLowerCase();
      map.set(key, (map.get(key) ?? 0) + b.sisaZak);
    }
    return map;
  }, [stockBatches]);

  const stockBySku = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of stockBatches) {
      if (b.status !== 'Tersedia' || b.sisaZak <= 0) continue;
      const key = b.kodeSku.trim().toLowerCase();
      map.set(key, (map.get(key) ?? 0) + b.sisaZak);
    }
    return map;
  }, [stockBatches]);

  const filteredLocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...locations]
      .filter((loc) => {
        if (areaFilter !== 'Semua' && loc.area !== areaFilter) return false;
        if (!q) return true;
        return (
          loc.kodeArea.toLowerCase().includes(q) ||
          loc.area.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.kodeArea.localeCompare(b.kodeArea, undefined, { numeric: true }));
  }, [locations, areaFilter, search]);

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockBatches
      .filter((b) => b.status === 'Tersedia' && b.sisaZak > 0)
      .filter((b) => {
        if (!q) return true;
        return (
          b.kodeSku.toLowerCase().includes(q) ||
          b.namaBarang.toLowerCase().includes(q) ||
          (b.lot || '').toLowerCase().includes(q) ||
          b.lokasiKode.toLowerCase().includes(q) ||
          (b.noPoSuratJalan || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.tanggalMasuk || '').localeCompare(b.tanggalMasuk || ''));
  }, [stockBatches, search]);

  const filteredSkus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...skus]
      .filter((s) => {
        if (!q) return true;
        return (
          s.kodeSku.toLowerCase().includes(q) ||
          s.namaBarang.toLowerCase().includes(q) ||
          s.asalPemasok.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.kodeSku.localeCompare(b.kodeSku));
  }, [skus, search]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...inspectionAssets]
      .filter((a) => {
        if (assetCatFilter !== 'Semua' && a.kategori !== assetCatFilter) return false;
        if (!q) return true;
        return (
          a.kodeUnit.toLowerCase().includes(q) ||
          a.namaUnit.toLowerCase().includes(q) ||
          a.lokasi.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.kodeUnit.localeCompare(b.kodeUnit, undefined, { numeric: true }));
  }, [inspectionAssets, assetCatFilter, search]);

  const recordScan = (raw: string, parsed?: BarcodeScanResult) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    const res = parsed ?? parseBarcodePayload(cleaned, dataset);
    setScanResult(res);
    setHistory((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        raw: cleaned,
        summary: summarizeResult(res),
        result: res,
      },
      ...prev.slice(0, 14),
    ]);
  };

  const handleManualScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    recordScan(manualInput);
    setManualInput('');
  };

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = (ids: string[]) => {
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        ids.forEach((id) => next.delete(id));
      } else {
        ids.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const openPrintSheet = (labels: PrintableLabel[], title: string) => {
    if (labels.length === 0) return;
    setPrintLabels(labels);
    setPrintTitle(title);
    setPrintOpen(true);
  };

  const handlePrintSelected = () => {
    if (activeTab === 'lokasi') {
      const chosen = filteredLocations.filter((l) => selectedIds.has(l.id));
      openPrintSheet(
        chosen.map((l) => createLocationLabel(l, occupancyByLoc.get(l.kodeArea.trim().toLowerCase()) ?? 0)),
        `Cetak Label Lokasi (${chosen.length} unit)`,
      );
    } else if (activeTab === 'batch') {
      const chosen = filteredBatches.filter((b) => selectedIds.has(b.id));
      openPrintSheet(
        chosen.map((b) => createBatchLabel(b)),
        `Cetak Label Batch FIFO (${chosen.length} unit)`,
      );
    } else if (activeTab === 'sku') {
      const chosen = filteredSkus.filter((s) => selectedIds.has(s.id));
      openPrintSheet(
        chosen.map((s) => createSkuLabel(s, stockBySku.get(s.kodeSku.trim().toLowerCase()) ?? 0)),
        `Cetak Label SKU (${chosen.length} unit)`,
      );
    } else if (activeTab === 'aset') {
      const chosen = filteredAssets.filter((a) => selectedIds.has(a.id));
      openPrintSheet(
        chosen.map((a) => createAssetLabel(a)),
        `Cetak Label Aset Inspeksi (${chosen.length} unit)`,
      );
    }
  };

  const tabs: Array<{ id: CenterTab; label: string; icon: React.ComponentType<{ className?: string }>; visible: boolean }> = [
    { id: 'scan', label: 'Scan Cepat & FIFO', icon: QrCode, visible: true },
    { id: 'lokasi', label: `Label Lokasi (${locations.length})`, icon: MapPin, visible: canPrintLabels },
    { id: 'batch', label: `Label Batch (${stockBatches.filter((b) => b.status === 'Tersedia' && b.sisaZak > 0).length})`, icon: Package, visible: canPrintLabels },
    { id: 'sku', label: `Label SKU (${skus.length})`, icon: Tag, visible: canPrintLabels },
    { id: 'aset', label: `Label Aset (${inspectionAssets.length})`, icon: ShieldCheck, visible: canPrintLabels },
  ];

  const currentVisibleIds =
    activeTab === 'lokasi'
      ? filteredLocations.map((l) => l.id)
      : activeTab === 'batch'
        ? filteredBatches.map((b) => b.id)
        : activeTab === 'sku'
          ? filteredSkus.map((s) => s.id)
          : activeTab === 'aset'
            ? filteredAssets.map((a) => a.id)
            : [];

  const allVisibleSelected =
    currentVisibleIds.length > 0 && currentVisibleIds.every((id) => selectedIds.has(id));

  const selectedVisibleCount = currentVisibleIds.filter((id) => selectedIds.has(id)).length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs
            .filter((t) => t.visible)
            .map((t) => {
              const Icon = t.icon;
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#0F3D24] text-amber-300'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
        </div>

        {canPrintLabels && activeTab !== 'scan' && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
            {(
              [
                { id: 'BOTH', label: 'QR + 1D' },
                { id: 'QR', label: 'QR' },
                { id: 'CODE128', label: '1D' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDefaultFormat(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  defaultFormat === opt.id
                    ? 'bg-emerald-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeTab === 'scan' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Scan Label Lokasi, Batch FIFO, SKU, atau Unit Inspeksi
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cocok untuk scanner USB/Bluetooth (langsung tekan Enter) maupun kamera HP/webcam.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCameraModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F3D24] text-amber-300 text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span>Scan Kamera</span>
                </button>
              </div>

              <form onSubmit={handleManualScanSubmit} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Keyboard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={scanInputRef}
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Scan atau ketik kode: LOC:A01, APAR-01, SKU-PP-HI10, nomor Lot..."
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 whitespace-nowrap shrink-0"
                >
                  Cek Kode
                </button>
              </form>

              {scanResult ? (
                <ScanResultCard
                  result={scanResult}
                  canGo={(menu) => allowedMenus.includes(menu)}
                  onNavigate={onNavigate}
                  onPrintLabel={
                    canPrintLabels
                      ? (labels, lblTitle) => openPrintSheet(labels, lblTitle)
                      : undefined
                  }
                />
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                  Hasil scan akan muncul di sini beserta status prioritas FIFO, isi slot lokasi, atau status inspeksi unit.
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Riwayat Scan Sesi Ini
              </h3>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                >
                  Bersihkan
                </button>
              )}
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Belum ada kode yang dipindai.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {history.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setScanResult(item.result)}
                      className="w-full text-left py-2.5 hover:bg-slate-50 rounded px-1.5 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {item.summary}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {item.time}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                        {item.raw}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {canPrintLabels && activeTab !== 'scan' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 min-w-[180px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    activeTab === 'lokasi'
                      ? 'Cari kode lokasi atau area...'
                      : activeTab === 'batch'
                        ? 'Cari SKU, barang, lot, lokasi...'
                        : activeTab === 'sku'
                          ? 'Cari SKU, nama barang, pemasok...'
                          : 'Cari kode unit, nama, lokasi...'
                  }
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {activeTab === 'lokasi' && (
                <select
                  value={areaFilter}
                  onChange={(e) => setAreaFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
                >
                  <option value="Semua">Semua Area</option>
                  {WAREHOUSE_AREAS.map((area) => (
                    <option key={area} value={area}>
                      {area}
                    </option>
                  ))}
                </select>
              )}

              {activeTab === 'aset' && (
                <select
                  value={assetCatFilter}
                  onChange={(e) =>
                    setAssetCatFilter(e.target.value as 'Semua' | InspectionCategory)
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
                >
                  <option value="Semua">Semua Kategori</option>
                  <option value="APAR">APAR</option>
                  <option value="FORKLIFT">Forklift</option>
                  <option value="GENSET">Genset</option>
                  <option value="MESIN_WRAPP">Mesin Wrapp</option>
                  <option value="BANGUNAN">Bangunan</option>
                  <option value="KEBERSIHAN">Kebersihan</option>
                </select>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => toggleAllVisible(currentVisibleIds)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>{allVisibleSelected ? 'Batal Semua' : 'Pilih Semua'}</span>
              </button>
              <button
                type="button"
                disabled={selectedVisibleCount === 0}
                onClick={handlePrintSelected}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F3D24] text-amber-300 text-xs font-semibold hover:bg-emerald-900 disabled:opacity-45 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="tabular-nums">Cetak Terpilih ({selectedVisibleCount})</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            {activeTab === 'lokasi' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="w-10 px-4 py-2.5"></th>
                    <th className="px-4 py-2.5">Kode Lokasi</th>
                    <th className="px-4 py-2.5">Area</th>
                    <th className="px-4 py-2.5">Payload QR</th>
                    <th className="px-4 py-2.5 text-right">Isi / Kapasitas</th>
                    <th className="px-4 py-2.5 text-right">Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLocations.map((loc) => {
                    const checked = selectedIds.has(loc.id);
                    const occ = occupancyByLoc.get(loc.kodeArea.trim().toLowerCase()) ?? 0;
                    return (
                      <tr key={loc.id} className={checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}>
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleId(loc.id)}
                            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                          />
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{loc.kodeArea}</td>
                        <td className="px-4 py-2.5 text-slate-700">{loc.area}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{buildLocationBarcode(loc.kodeArea)}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {occ.toLocaleString('id-ID')} / {loc.kapasitasMaksimalZak.toLocaleString('id-ID')} zak
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              openPrintSheet(
                                [createLocationLabel(loc, occ)],
                                `Label Lokasi ${loc.kodeArea}`,
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Cetak</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {activeTab === 'batch' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="w-10 px-4 py-2.5"></th>
                    <th className="px-4 py-2.5">SKU & Barang</th>
                    <th className="px-4 py-2.5">Lot</th>
                    <th className="px-4 py-2.5">Tgl Masuk</th>
                    <th className="px-4 py-2.5">Lokasi</th>
                    <th className="px-4 py-2.5 text-right">Sisa Zak</th>
                    <th className="px-4 py-2.5 text-right">Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBatches.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Tidak ada batch stok aktif yang sesuai pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredBatches.map((batch) => {
                      const checked = selectedIds.has(batch.id);
                      return (
                        <tr key={batch.id} className={checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}>
                          <td className="px-4 py-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleId(batch.id)}
                              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-mono font-bold text-slate-900">{batch.kodeSku}</div>
                            <div className="text-slate-600 truncate max-w-xs">{batch.namaBarang} · {batch.jenis}</div>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700 max-w-[160px] truncate">{batch.lot || '-'}</td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">{batch.tanggalMasuk}</td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{batch.lokasiKode}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-800">
                            {batch.sisaZak.toLocaleString('id-ID')}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                openPrintSheet(
                                  [createBatchLabel(batch)],
                                  `Label Batch ${batch.kodeSku}`,
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Cetak</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {activeTab === 'sku' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="w-10 px-4 py-2.5"></th>
                    <th className="px-4 py-2.5">Kode SKU</th>
                    <th className="px-4 py-2.5">Nama Barang</th>
                    <th className="px-4 py-2.5">Payload QR</th>
                    <th className="px-4 py-2.5 text-right">Stok Aktif</th>
                    <th className="px-4 py-2.5 text-right">Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSkus.map((sku) => {
                    const checked = selectedIds.has(sku.id);
                    const total = stockBySku.get(sku.kodeSku.trim().toLowerCase()) ?? 0;
                    return (
                      <tr key={sku.id} className={checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}>
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleId(sku.id)}
                            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                          />
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{sku.kodeSku}</td>
                        <td className="px-4 py-2.5 text-slate-700">{sku.namaBarang}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{buildSkuBarcode(sku.kodeSku)}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {total.toLocaleString('id-ID')} zak
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              openPrintSheet([createSkuLabel(sku, total)], `Label SKU ${sku.kodeSku}`)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Cetak</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {activeTab === 'aset' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="w-10 px-4 py-2.5"></th>
                    <th className="px-4 py-2.5">Kode Unit</th>
                    <th className="px-4 py-2.5">Kategori</th>
                    <th className="px-4 py-2.5">Nama & Lokasi</th>
                    <th className="px-4 py-2.5">Payload QR</th>
                    <th className="px-4 py-2.5 text-right">Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAssets.map((asset) => {
                    const checked = selectedIds.has(asset.id);
                    return (
                      <tr key={asset.id} className={checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}>
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleId(asset.id)}
                            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                          />
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{asset.kodeUnit}</td>
                        <td className="px-4 py-2.5 text-slate-700">{getInspectionCategoryLabel(asset.kategori)}</td>
                        <td className="px-4 py-2.5">
                          <div className="text-slate-900 font-medium">{asset.namaUnit}</div>
                          <div className="text-slate-500">{asset.lokasi}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{buildAssetBarcode(asset.kodeUnit)}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              openPrintSheet([createAssetLabel(asset)], `Label Unit ${asset.kodeUnit}`)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Cetak</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        dataset={dataset}
        mode="pick"
        title="Scan Kamera Barcode / QR"
        hint="Arahkan kamera ke stiker QR atau Barcode 1D."
        onDetected={(raw, parsed) => recordScan(raw, parsed)}
      />

      <LabelPrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        labels={printLabels}
        title={printTitle}
        defaultFormat={defaultFormat}
      />
    </div>
  );
};
