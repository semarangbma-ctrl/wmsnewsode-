import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import {
  BarcodeFormatType,
  LabelSizePreset,
  PrintableLabel,
} from '../lib/barcodeUtils';
import { BarcodePreview } from './BarcodeSvg';

interface LabelPrintModalProps {
  open: boolean;
  onClose: () => void;
  labels: PrintableLabel[];
  title?: string;
  defaultFormat?: BarcodeFormatType;
  defaultSize?: LabelSizePreset;
}

const SIZE_PRESETS: Array<{
  id: LabelSizePreset;
  label: string;
  desc: string;
  previewGrid: string;
  printGridStyle: React.CSSProperties;
  qrSize: number;
  barHeight: number;
  barWidth: number;
}> = [
  {
    id: 'A4_3COL',
    label: 'A4 Sedang (3 kolom)',
    desc: 'Stiker rak, batch, dan aset',
    previewGrid: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3',
    printGridStyle: {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
      gap: '4mm',
    },
    qrSize: 84,
    barHeight: 34,
    barWidth: 1.2,
  },
  {
    id: 'A4_4COL',
    label: 'A4 Ringkas (4 kolom)',
    desc: 'Hemat kertas untuk cetak banyak',
    previewGrid: 'grid-cols-2 lg:grid-cols-4 gap-2.5',
    printGridStyle: {
      display: 'grid',
      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
      gap: '3mm',
    },
    qrSize: 66,
    barHeight: 28,
    barWidth: 1.0,
  },
  {
    id: 'THERMAL_60X40',
    label: 'Termal 60×40 mm',
    desc: 'Printer label gulung (1 per halaman)',
    previewGrid: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3',
    printGridStyle: {
      display: 'flex',
      flexDirection: 'column',
      gap: '4mm',
    },
    qrSize: 78,
    barHeight: 30,
    barWidth: 1.15,
  },
];

const LabelStickerCard: React.FC<{
  label: PrintableLabel;
  format: BarcodeFormatType;
  sizePreset: LabelSizePreset;
  qrSize: number;
  barHeight: number;
  barWidth: number;
  forPrint?: boolean;
}> = ({ label, format, sizePreset, qrSize, barHeight, barWidth, forPrint = false }) => {
  const isThermal = sizePreset === 'THERMAL_60X40';
  const thermalStyle: React.CSSProperties | undefined =
    forPrint && isThermal
      ? {
          width: '60mm',
          minHeight: '40mm',
          pageBreakAfter: 'always',
          breakAfter: 'page',
        }
      : undefined;

  return (
    <div
      style={thermalStyle}
      className="label-print-card bg-white border border-slate-300 rounded-lg p-2.5 flex flex-col justify-between gap-2 text-slate-900 overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-1.5">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold tracking-wider text-emerald-900 uppercase truncate">
            {label.badgeText}
          </p>
          <p className="text-sm font-bold font-mono tracking-tight text-slate-950 truncate leading-tight">
            {label.title}
          </p>
          <p className="text-[11px] text-slate-600 truncate leading-snug">
            {label.subtitle}
          </p>
        </div>
        <span className="text-[9px] font-mono text-slate-400 shrink-0 uppercase">
          GP
        </span>
      </div>

      <div className="py-1 flex items-center justify-center">
        <BarcodePreview
          qrPayload={label.qrPayload}
          barcodeValue={label.barcodeValue}
          format={format}
          qrSize={qrSize}
          barcodeHeight={barHeight}
          barWidth={barWidth}
          showBarcodeText={true}
        />
      </div>

      {label.metaLines.length > 0 && (
        <div className="border-t border-slate-200 pt-1 space-y-0.5">
          {label.metaLines.map((line, idx) => (
            <p key={idx} className="text-[10px] text-slate-700 font-mono tabular-nums truncate leading-tight">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

export const LabelPrintModal: React.FC<LabelPrintModalProps> = ({
  open,
  onClose,
  labels,
  title = 'Pratinjau & Cetak Label Barcode / QR',
  defaultFormat = 'BOTH',
  defaultSize = 'A4_3COL',
}) => {
  const [format, setFormat] = useState<BarcodeFormatType>(defaultFormat);
  const [sizePreset, setSizePreset] = useState<LabelSizePreset>(defaultSize);
  const [copies, setCopies] = useState<number>(1);
  const cleanupRef = useRef<number | null>(null);

  useEffect(() => {
    setFormat(defaultFormat);
  }, [defaultFormat, open]);

  useEffect(() => {
    setSizePreset(defaultSize);
  }, [defaultSize, open]);

  useEffect(() => {
    return () => {
      document.body.classList.remove('printing-labels');
      if (cleanupRef.current) window.clearTimeout(cleanupRef.current);
    };
  }, []);

  const expandedLabels = useMemo(() => {
    const safeCopies = Math.min(20, Math.max(1, copies));
    const list: Array<{ key: string; label: PrintableLabel }> = [];
    for (const lbl of labels) {
      for (let i = 0; i < safeCopies; i++) {
        list.push({ key: `${lbl.id}-${i}`, label: lbl });
      }
    }
    return list;
  }, [labels, copies]);

  const preset = SIZE_PRESETS.find((p) => p.id === sizePreset) ?? SIZE_PRESETS[0];

  const handlePrint = () => {
    document.body.classList.add('printing-labels');
    const removePrintClass = () => {
      document.body.classList.remove('printing-labels');
      window.removeEventListener('afterprint', removePrintClass);
    };
    window.addEventListener('afterprint', removePrintClass);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
        cleanupRef.current = window.setTimeout(removePrintClass, 1200);
      });
    });
  };

  if (!open || labels.length === 0) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 no-print">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">{title}</h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {labels.length} label dipilih · {expandedLabels.length} stiker siap cetak
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors shrink-0"
              aria-label="Tutup pratinjau cetak"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-white overflow-hidden">
                {(
                  [
                    { id: 'BOTH', label: 'QR + 1D' },
                    { id: 'QR', label: 'QR Code' },
                    { id: 'CODE128', label: 'Barcode 1D' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      format === opt.id
                        ? 'bg-[#0F3D24] text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                value={sizePreset}
                onChange={(e) => setSizePreset(e.target.value as LabelSizePreset)}
                className="text-xs rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {SIZE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 whitespace-nowrap">
                <span>Salinan:</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={copies}
                  onChange={(e) => setCopies(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-14 text-xs font-mono tabular-nums rounded-lg border border-slate-300 bg-white px-2 py-1 text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0F3D24] text-white text-xs font-semibold hover:bg-emerald-900 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Label</span>
              </button>
            </div>
          </div>

          <div className="p-5 overflow-y-auto bg-slate-100/70 flex-1">
            <div className={`grid ${preset.previewGrid}`}>
              {expandedLabels.slice(0, 60).map(({ key, label }) => (
                <LabelStickerCard
                  key={key}
                  label={label}
                  format={format}
                  sizePreset={sizePreset}
                  qrSize={preset.qrSize}
                  barHeight={preset.barHeight}
                  barWidth={preset.barWidth}
                />
              ))}
            </div>
            {expandedLabels.length > 60 && (
              <p className="text-xs text-slate-500 text-center mt-4">
                Menampilkan 60 dari {expandedLabels.length} stiker di pratinjau. Semua {expandedLabels.length} stiker tetap ikut tercetak.
              </p>
            )}
          </div>
        </div>
      </div>

      {createPortal(
        <div className="print-only-label-sheet">
          <div style={preset.printGridStyle}>
            {expandedLabels.map(({ key, label }) => (
              <LabelStickerCard
                key={`print-${key}`}
                label={label}
                format={format}
                sizePreset={sizePreset}
                qrSize={preset.qrSize}
                barHeight={preset.barHeight}
                barWidth={preset.barWidth}
                forPrint
              />
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};
