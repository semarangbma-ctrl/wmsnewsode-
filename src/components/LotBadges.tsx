import React, { useState } from 'react';
import { getLotDisplayEntries } from '../lib/lotUtils';
import { LotBreakdownItem } from '../types/wms';

interface LotBadgesProps {
  lot: string;
  lotDetails?: LotBreakdownItem[];
  showLocation?: boolean;
  compact?: boolean;
}

export const LotBadges: React.FC<LotBadgesProps> = ({
  lot,
  lotDetails,
  showLocation = false,
  compact = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  const entries = getLotDisplayEntries(lot, lotDetails);

  if (entries.length === 0) {
    return <span className="text-slate-400 font-mono">-</span>;
  }

  const hasMixed = entries.some((e) => e.isMixedLot && Array.isArray(e.lotList) && e.lotList.length > 0);

  if (!hasMixed && entries.length === 1 && !entries[0].jumlahZak) {
    return (
      <span className="inline-block font-mono text-xs text-slate-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
        {entries[0].lot}
      </span>
    );
  }

  if (hasMixed) {
    const totalMixedLots = entries.reduce(
      (sum, e) => sum + (e.lotList?.length ? e.lotList.length : 1),
      0,
    );
    const maxVisiblePerGroup = compact ? 5 : 12;

    return (
      <div className="space-y-1.5">
        <div className="text-[10px] font-semibold text-amber-900">
          Multi-Lot Campuran ({totalMixedLots} lot · zak gabungan)
        </div>
        {entries.map((entry, idx) => {
          const tokens =
            entry.isMixedLot && entry.lotList && entry.lotList.length > 0
              ? entry.lotList
              : [entry.lot];
          const visibleTokens = expanded ? tokens : tokens.slice(0, maxVisiblePerGroup);
          const hiddenCount = tokens.length - visibleTokens.length;

          return (
            <div key={`${entry.lokasiKode}-${idx}`} className="space-y-1">
              {(entry.jumlahZak > 0 || (showLocation && entry.lokasiKode)) && (
                <div className="text-[10px] font-mono text-slate-700 flex flex-wrap items-center gap-1.5">
                  {entry.jumlahZak > 0 && (
                    <span className="font-bold text-emerald-800">
                      {entry.jumlahZak.toLocaleString('id-ID')} zak gabungan
                    </span>
                  )}
                  {showLocation && entry.lokasiKode && (
                    <span className="text-slate-600">@ {entry.lokasiKode}</span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-1">
                {visibleTokens.map((token, tIdx) => (
                  <span
                    key={`${token}-${tIdx}`}
                    className={`inline-flex items-center font-mono border rounded bg-amber-50 border-amber-300 text-amber-950 font-semibold ${
                      compact ? 'text-[10px] px-1.5 py-0.5' : 'text-[11px] px-2 py-0.5'
                    }`}
                  >
                    {token}
                  </span>
                ))}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  >
                    +{hiddenCount} lot lainnya
                  </button>
                )}
                {expanded && tokens.length > maxVisiblePerGroup && (
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  >
                    Ringkas
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {entries.length > 1 && (
        <div className="text-[10px] font-semibold text-amber-800">
          Multi-Lot Gabungan ({entries.length} lot)
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {entries.map((entry, idx) => (
          <span
            key={`${entry.lot}-${idx}`}
            className={`inline-flex items-center gap-1 font-mono border rounded ${
              compact ? 'text-[10px] px-1.5 py-0.5' : 'text-[11px] px-2 py-0.5'
            } ${
              entries.length > 1
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-slate-100 border-slate-200 text-slate-800'
            }`}
          >
            <span className="font-semibold">{entry.lot}</span>
            {entry.jumlahZak > 0 && (
              <span className="text-emerald-800 font-bold">
                · {entry.jumlahZak.toLocaleString('id-ID')} zak
              </span>
            )}
            {showLocation && entry.lokasiKode && (
              <span className="text-slate-600">@ {entry.lokasiKode}</span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
};
