import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { BarcodeFormatType, sanitizeCode128 } from '../lib/barcodeUtils';

interface QrImageProps {
  value: string;
  size?: number;
  className?: string;
}

export const QrImage: React.FC<QrImageProps> = ({ value, size = 112, className = '' }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value || 'WMS', {
      width: Math.max(size * 2, 180),
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`bg-slate-100 rounded border border-slate-200 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR ${value}`}
      width={size}
      height={size}
      className={`block bg-white ${className}`}
    />
  );
};

interface Code128SvgProps {
  value: string;
  height?: number;
  barWidth?: number;
  showText?: boolean;
  className?: string;
}

export const Code128Svg: React.FC<Code128SvgProps> = ({
  value,
  height = 40,
  barWidth = 1.4,
  showText = true,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const safeVal = sanitizeCode128(value);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    try {
      JsBarcode(svg, safeVal, {
        format: 'CODE128',
        width: barWidth,
        height,
        displayValue: showText,
        fontSize: 10,
        font: 'JetBrains Mono, monospace',
        margin: 2,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      // Fallback: keep empty SVG without throwing
    }
  }, [safeVal, height, barWidth, showText]);

  return <svg ref={svgRef} className={`max-w-full h-auto block ${className}`} />;
};

interface BarcodePreviewProps {
  qrPayload: string;
  barcodeValue: string;
  format: BarcodeFormatType;
  qrSize?: number;
  barcodeHeight?: number;
  barWidth?: number;
  showBarcodeText?: boolean;
}

export const BarcodePreview: React.FC<BarcodePreviewProps> = ({
  qrPayload,
  barcodeValue,
  format,
  qrSize = 96,
  barcodeHeight = 36,
  barWidth = 1.25,
  showBarcodeText = true,
}) => {
  if (format === 'QR') {
    return (
      <div className="flex justify-center">
        <QrImage value={qrPayload} size={qrSize} />
      </div>
    );
  }

  if (format === 'CODE128') {
    return (
      <div className="flex justify-center w-full overflow-hidden">
        <Code128Svg
          value={barcodeValue}
          height={barcodeHeight}
          barWidth={barWidth}
          showText={showBarcodeText}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 w-full">
      <div className="shrink-0">
        <QrImage value={qrPayload} size={Math.max(64, qrSize - 20)} />
      </div>
      <div className="flex-1 min-w-0 overflow-hidden flex justify-center">
        <Code128Svg
          value={barcodeValue}
          height={Math.max(30, barcodeHeight - 4)}
          barWidth={Math.min(1.15, barWidth)}
          showText={showBarcodeText}
        />
      </div>
    </div>
  );
};
