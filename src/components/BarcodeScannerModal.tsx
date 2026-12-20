import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Keyboard,
  MapPin,
  Package,
  Printer,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  BarcodeDataset,
  BarcodeScanResult,
  createAssetLabel,
  createBatchLabel,
  createLocationLabel,
  createSkuLabel,
  getDaysInWarehouse,
  getInspectionCategoryLabel,
  getInspectionMenuId,
  parseBarcodePayload,
  PrintableLabel,
} from '../lib/barcodeUtils';
import { MenuId } from '../types/wms';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  dataset: BarcodeDataset;
  title?: string;
  hint?: string;
  mode?: 'quick' | 'pick';
  allowedMenus?: MenuId[];
  onDetected?: (raw: string, result: BarcodeScanResult) => void;
  onNavigate?: (menu: MenuId, opts?: { search?: string; inspectAssetId?: string }) => void;
  onPrintLabel?: (labels: PrintableLabel[], title: string) => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  onClose,
  dataset,
  title = 'Scan Barcode / QR Code',
  hint = 'Gunakan kamera HP/webcam atau arahkan scanner USB/Bluetooth lalu tekan Enter.',
  mode = 'quick',
  allowedMenus = [],
  onDetected,
  onNavigate,
  onPrintLabel,
}) => {
  const reactId = useId().replace(/:/g, '');
  const readerId = `wms-qr-reader-${reactId}`;

  const [tab, setTab] = useState<'camera' | 'manual'>('manual');
  const [manualValue, setManualValue] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [cameraRunning, setCameraRunning] = useState(false);
  const [lastResult, setLastResult] = useState<BarcodeScanResult | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastCodeRef = useRef<{ value: string; time: number }>({ value: '', time: 0 });
  const datasetRef = useRef<BarcodeDataset>(dataset);
  datasetRef.current = dataset;

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Ignore teardown errors when camera is already stopped
      }
    }
    setCameraRunning(false);
  }, []);

  const handleDecodedValue = useCallback(
    (rawText: string) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      const now = Date.now();
      if (lastCodeRef.current.value === cleaned && now - lastCodeRef.current.time < 1200) {
        return;
      }
      lastCodeRef.current = { value: cleaned, time: now };

      const parsed = parseBarcodePayload(cleaned, datasetRef.current);
      setLastResult(parsed);

      if (mode === 'pick' && onDetected) {
        void stopCamera();
        onDetected(cleaned, parsed);
        onClose();
        return;
      }

      if (onDetected) {
        onDetected(cleaned, parsed);
      }
    },
    [mode, onClose, onDetected, stopCamera],
  );

  useEffect(() => {
    if (!open) {
      void stopCamera();
      setLastResult(null);
      setManualValue('');
      setCameraError('');
      setTab('manual');
      return;
    }
    if (tab === 'manual') {
      const t = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(t);
    }
  }, [open, tab, stopCamera]);

  useEffect(() => {
    if (!open || tab !== 'camera') {
      void stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError('');

    const startCamera = async () => {
      try {
        const scanner = new Html5Qrcode(readerId);
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            if (!cancelled) handleDecodedValue(decoded);
          },
          () => {
            // Frame without barcode — ignore
          },
        );
        if (!cancelled) {
          setCameraRunning(true);
        } else {
          await scanner.stop().catch(() => {});
          scanner.clear();
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setCameraError(
            msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')
              ? 'Izin kamera ditolak. Aktifkan izin kamera di browser atau gunakan mode Scanner USB / Manual.'
              : 'Kamera tidak tersedia di perangkat ini. Anda tetap bisa memakai Scanner USB/Bluetooth atau ketik kode manual.',
          );
          setCameraRunning(false);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void startCamera();
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      void stopCamera();
    };
  }, [open, tab, readerId, handleDecodedValue, stopCamera]);

  if (!open) return null;

  const canGo = (menu: MenuId) => allowedMenus.includes(menu);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualValue.trim()) return;
    handleDecodedValue(manualValue);
    setManualValue('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 no-print">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0F3D24] text-amber-300 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">{title}</h2>
              <p className="text-xs text-slate-500 truncate">{hint}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"
            aria-label="Tutup scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3.5 pb-2">
          <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setTab('manual')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'manual'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Scanner USB / Manual</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('camera')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'camera'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Kamera HP / Webcam</span>
            </button>
          </div>
        </div>

        <div className="p-5 pt-2 overflow-y-auto space-y-4">
          {tab === 'manual' ? (
            <form onSubmit={handleManualSubmit} className="space-y-2.5">
              <label className="block text-xs font-medium text-slate-700">
                Arahkan scanner atau ketik kode (contoh: <span className="font-mono">LOC:A01</span>, <span className="font-mono">A01</span>, <span className="font-mono">APAR-01</span>, <span className="font-mono">SKU-PP-HI10</span>, atau nomor Lot)
              </label>
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={manualValue}
                  onChange={(e) => setManualValue(e.target.value)}
                  placeholder="Scan atau ketik kode di sini..."
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0F3D24] text-white text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap shrink-0"
                >
                  Cari
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2.5">
              <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950 min-h-[240px] flex items-center justify-center relative">
                <div id={readerId} className="w-full" />
                {cameraError && (
                  <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center text-center p-5 text-white gap-2">
                    <CameraOff className="w-7 h-7 text-amber-300" />
                    <p className="text-xs leading-relaxed max-w-xs">{cameraError}</p>
                  </div>
                )}
              </div>
              {cameraRunning && (
                <p className="text-xs text-emerald-700 text-center">
                  Kamera aktif. Arahkan ke QR Code atau Barcode 1D (Code 128).
                </p>
              )}
            </div>
          )}

          {mode === 'quick' && lastResult && (
            <ScanResultCard
              result={lastResult}
              canGo={canGo}
              onNavigate={(menu, opts) => {
                onClose();
                onNavigate?.(menu, opts);
              }}
              onPrintLabel={(labels, lblTitle) => {
                onPrintLabel?.(labels, lblTitle);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};

interface ScanResultCardProps {
  result: BarcodeScanResult;
  canGo: (menu: MenuId) => boolean;
  onNavigate?: (menu: MenuId, opts?: { search?: string; inspectAssetId?: string }) => void;
  onPrintLabel?: (labels: PrintableLabel[], title: string) => void;
}

export const ScanResultCard: React.FC<ScanResultCardProps> = ({
  result,
  canGo,
  onNavigate,
  onPrintLabel,
}) => {
  if (result.kind === 'unknown') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Kode tidak ditemukan</p>
          <p className="mt-0.5 text-amber-800">
            Nilai terbaca: <span className="font-mono font-semibold">{result.raw}</span>. Pastikan label terdaftar di Master Lokasi, SKU, Batch aktif, atau Aset Inspeksi.
          </p>
        </div>
      </div>
    );
  }

  if (result.kind === 'location') {
    const pct =
      result.location.kapasitasMaksimalZak > 0
        ? Math.min(100, Math.round((result.totalZak / result.location.kapasitasMaksimalZak) * 100))
        : 0;
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                Lokasi Gudang
              </p>
              <p className="text-base font-bold font-mono text-slate-900">
                {result.location.kodeArea}
              </p>
              <p className="text-xs text-slate-600">
                {result.location.area} · Kapasitas {result.location.kapasitasMaksimalZak.toLocaleString('id-ID')} zak · Terisi {pct}%
              </p>
            </div>
          </div>
          {onPrintLabel && (
            <button
              type="button"
              onClick={() =>
                onPrintLabel(
                  [createLocationLabel(result.location, result.totalZak)],
                  `Label Lokasi ${result.location.kodeArea}`,
                )
              }
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              title="Cetak label lokasi"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="border-t border-emerald-200/70 pt-2.5 space-y-1.5">
          {result.batches.length === 0 ? (
            <p className="text-xs text-slate-600">Slot ini saat ini kosong.</p>
          ) : (
            result.batches.slice(0, 4).map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-slate-900">{b.kodeSku}</span>
                  <span className="text-slate-500"> · Lot {b.lot || '-'}</span>
                </div>
                <span className="font-mono tabular-nums font-semibold text-emerald-800 shrink-0">
                  {b.sisaZak.toLocaleString('id-ID')} zak
                </span>
              </div>
            ))
          )}
          {result.batches.length > 4 && (
            <p className="text-[11px] text-slate-500">+{result.batches.length - 4} batch lain di lokasi ini.</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {canGo('stok-fifo') && (
            <button
              type="button"
              onClick={() => onNavigate?.('stok-fifo', { search: result.location.kodeArea })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3D24] text-white text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap"
            >
              <span>Buka Stok FIFO</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {canGo('stok-opname') && (
            <button
              type="button"
              onClick={() => onNavigate?.('stok-opname', { search: result.location.kodeArea })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Opname Lokasi Ini</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (result.kind === 'batch') {
    const { batch, fifo } = result;
    const days = getDaysInWarehouse(batch.tanggalMasuk);
    const isDepleted = batch.status === 'Habis' || batch.sisaZak <= 0;

    return (
      <div
        className={`rounded-xl border p-4 space-y-3 ${
          !isDepleted && !fifo.isOldest
            ? 'border-amber-300 bg-amber-50/60'
            : 'border-emerald-200 bg-emerald-50/40'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <Package className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Batch FIFO · {batch.jenis}
              </p>
              <p className="text-base font-bold font-mono text-slate-900 truncate">
                {batch.kodeSku}
              </p>
              <p className="text-xs text-slate-700 truncate">{batch.namaBarang}</p>
            </div>
          </div>
          {onPrintLabel && (
            <button
              type="button"
              onClick={() =>
                onPrintLabel([createBatchLabel(batch)], `Label Batch ${batch.kodeSku}`)
              }
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              title="Cetak label batch"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs bg-white rounded-lg border border-slate-200 p-2.5">
          <div>
            <p className="text-slate-500">Lot</p>
            <p className="font-mono font-semibold text-slate-900 truncate">{batch.lot || '-'}</p>
          </div>
          <div>
            <p className="text-slate-500">Lokasi</p>
            <p className="font-mono font-semibold text-slate-900">{batch.lokasiKode}</p>
          </div>
          <div>
            <p className="text-slate-500">Tanggal Masuk</p>
            <p className="font-mono tabular-nums text-slate-900">
              {batch.tanggalMasuk} ({days} hr)
            </p>
          </div>
          <div>
            <p className="text-slate-500">Sisa Stok</p>
            <p className="font-mono tabular-nums font-semibold text-emerald-800">
              {batch.sisaZak.toLocaleString('id-ID')} zak ({batch.sisaKg.toLocaleString('id-ID')} kg)
            </p>
          </div>
        </div>

        {!isDepleted && fifo.totalActiveBatches > 0 && (
          <div
            className={`flex items-start gap-2 text-xs rounded-lg p-2.5 border ${
              fifo.isOldest
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-100/80 border-amber-300 text-amber-950'
            }`}
          >
            {fifo.isOldest ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            )}
            <div>
              {fifo.isOldest ? (
                <p className="font-semibold">
                  Prioritas FIFO #1 — lot tertua untuk {batch.kodeSku} ({batch.jenis}).
                </p>
              ) : (
                <>
                  <p className="font-semibold">
                    Peringatan FIFO: urutan #{fifo.rank} dari {fifo.totalActiveBatches} batch aktif.
                  </p>
                  {fifo.oldestBatch && (
                    <p className="mt-0.5">
                      Ambil lebih dulu lot <span className="font-mono font-semibold">{fifo.oldestBatch.lot || '-'}</span> di lokasi{' '}
                      <span className="font-mono font-semibold">{fifo.oldestBatch.lokasiKode}</span> (masuk {fifo.oldestBatch.tanggalMasuk}).
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {canGo('stok-fifo') && (
            <button
              type="button"
              onClick={() => onNavigate?.('stok-fifo', { search: batch.lot || batch.kodeSku })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3D24] text-white text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap"
            >
              <span>Lihat di Stok FIFO</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {canGo('stok-opname') && (
            <button
              type="button"
              onClick={() => onNavigate?.('stok-opname', { search: batch.lot || batch.kodeSku })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Opname Batch Ini</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (result.kind === 'sku') {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
              Master SKU
            </p>
            <p className="text-base font-bold font-mono text-slate-900">{result.sku.kodeSku}</p>
            <p className="text-xs text-slate-600 truncate">
              {result.sku.namaBarang} · Total aktif {result.totalZak.toLocaleString('id-ID')} zak
            </p>
          </div>
          {onPrintLabel && (
            <button
              type="button"
              onClick={() =>
                onPrintLabel([createSkuLabel(result.sku, result.totalZak)], `Label SKU ${result.sku.kodeSku}`)
              }
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              title="Cetak label SKU"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {canGo('stok-fifo') && (
            <button
              type="button"
              onClick={() => onNavigate?.('stok-fifo', { search: result.sku.kodeSku })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3D24] text-white text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap"
            >
              <span>Cek Lot FIFO</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {canGo('kartu-stok-barang') && (
            <button
              type="button"
              onClick={() => onNavigate?.('kartu-stok-barang', { search: result.sku.kodeSku })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap"
            >
              <span>Kartu Stok</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const targetMenu = getInspectionMenuId(result.asset.kategori);
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
              Aset Inspeksi · {getInspectionCategoryLabel(result.asset.kategori)}
            </p>
            <p className="text-base font-bold font-mono text-slate-900">{result.asset.kodeUnit}</p>
            <p className="text-xs text-slate-700 truncate">{result.asset.namaUnit}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {result.asset.lokasi} · Status: {result.asset.statusKondisi}
              {result.asset.tanggalCekTerakhir ? ` · Cek terakhir ${result.asset.tanggalCekTerakhir}` : ''}
            </p>
          </div>
        </div>
        {onPrintLabel && (
          <button
            type="button"
            onClick={() =>
              onPrintLabel([createAssetLabel(result.asset)], `Label Unit ${result.asset.kodeUnit}`)
            }
            className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
            title="Cetak label aset"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {canGo(targetMenu) ? (
        <button
          type="button"
          onClick={() => onNavigate?.(targetMenu, { inspectAssetId: result.asset.id })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3D24] text-white text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap"
        >
          <span>Buka Form Cek Unit</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      ) : (
        <p className="text-xs text-amber-800">
          Peran akun Anda tidak memiliki akses untuk mengisi inspeksi {getInspectionCategoryLabel(result.asset.kategori)}.
        </p>
      )}
    </div>
  );
};
