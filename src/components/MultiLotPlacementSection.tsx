import React, { useMemo, useState } from 'react';
import { Layers, Plus, Split, Trash2, X } from 'lucide-react';
import { parseLotTokens, roundQty } from '../lib/lotUtils';
import { KG_PER_ZAK, MasterLocation } from '../types/wms';

export type LotEntryMode = 'per_lot' | 'mixed';

export interface LotFormRow {
  rowKey: string;
  lot: string;
  lotList?: string[];
  jumlahZak: number;
  lokasiKode: string;
}

interface MultiLotPlacementSectionProps {
  lotMode: LotEntryMode;
  onChangeLotMode: (mode: LotEntryMode) => void;
  lotRows: LotFormRow[];
  onChangeRows: (nextRows: LotFormRow[]) => void;
  locations: MasterLocation[];
  usedCapacityMap: Map<string, number>;
  datalistId: string;
  plannedZak?: number;
  locked?: boolean;
  lockedMessage?: string;
  onAddRow: () => void;
  onSplitTwoLocations: (targetRowKey?: string) => void;
  onAutoSplitByCapacity: (targetRowKey?: string) => void;
  onEqualizeLocation?: () => void;
  onClearError?: () => void;
}

export function buildLotItemsPayload(
  rows: LotFormRow[],
  mode: LotEntryMode,
  locationLookupMap: Map<string, MasterLocation>,
) {
  if (mode === 'mixed') {
    const valid = rows
      .map((r) => {
        const tokens =
          Array.isArray(r.lotList) && r.lotList.length > 0
            ? parseLotTokens(r.lotList.join('\n'))
            : parseLotTokens(r.lot);
        return {
          tokens,
          lot: tokens.join(', '),
          jumlahZak: roundQty(Number(r.jumlahZak) || 0),
          lokasiKode: r.lokasiKode.trim().toUpperCase(),
        };
      })
      .filter((r) => r.tokens.length > 0 && r.jumlahZak > 0 && r.lokasiKode);

    return {
      isValid: valid.length > 0 && valid.length === rows.length,
      items: valid.map((v) => {
        const loc = locationLookupMap.get(v.lokasiKode.toUpperCase());
        return {
          lot: v.lot,
          jumlahZak: v.jumlahZak,
          lokasiKode: loc?.kodeArea ?? v.lokasiKode,
          lokasiArea: loc?.area || 'Lokasi Manual',
          isMixedLot: true,
          lotList: v.tokens,
        };
      }),
    };
  }

  const valid = rows
    .map((r) => ({
      lot: r.lot.trim(),
      jumlahZak: roundQty(Number(r.jumlahZak) || 0),
      lokasiKode: r.lokasiKode.trim().toUpperCase(),
    }))
    .filter((r) => r.lot && r.jumlahZak > 0 && r.lokasiKode);

  return {
    isValid: valid.length > 0 && valid.length === rows.length,
    items: valid.map((v) => {
      const loc = locationLookupMap.get(v.lokasiKode.toUpperCase());
      return {
        lot: v.lot,
        jumlahZak: v.jumlahZak,
        lokasiKode: loc?.kodeArea ?? v.lokasiKode,
        lokasiArea: loc?.area || 'Lokasi Manual',
      };
    }),
  };
}

export const MultiLotPlacementSection: React.FC<MultiLotPlacementSectionProps> = ({
  lotMode,
  onChangeLotMode,
  lotRows,
  onChangeRows,
  locations,
  usedCapacityMap,
  datalistId,
  plannedZak,
  locked = false,
  lockedMessage,
  onAddRow,
  onSplitTwoLocations,
  onAutoSplitByCapacity,
  onEqualizeLocation,
  onClearError,
}) => {
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [inputUnit, setInputUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  const locationLookupMap = useMemo(() => {
    const map = new Map<string, MasterLocation>();
    for (const l of locations) {
      map.set(l.kodeArea.toUpperCase(), l);
    }
    return map;
  }, [locations]);

  const totalLotZak = useMemo(
    () => roundQty(lotRows.reduce((sum, r) => sum + Math.max(0, roundQty(Number(r.jumlahZak) || 0)), 0)),
    [lotRows],
  );

  const plannedByLoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of lotRows) {
      const key = r.lokasiKode.trim().toUpperCase();
      if (!key) continue;
      map.set(key, roundQty((map.get(key) ?? 0) + Math.max(0, roundQty(Number(r.jumlahZak) || 0))));
    }
    return map;
  }, [lotRows]);

  const totalMixedLotsCount = useMemo(() => {
    if (lotMode !== 'mixed') return lotRows.length;
    return lotRows.reduce((sum, r) => {
      const list = Array.isArray(r.lotList) ? r.lotList : parseLotTokens(r.lot);
      return sum + list.length;
    }, 0);
  }, [lotMode, lotRows]);

  const updateRow = (rowKey: string, patch: Partial<LotFormRow>) => {
    onChangeRows(lotRows.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowKey: string) => {
    if (lotRows.length <= 1) return;
    setQtyDrafts((prev) => {
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });
    onChangeRows(lotRows.filter((r) => r.rowKey !== rowKey));
  };

  const handleQtyChange = (rowKey: string, rawText: string) => {
    setQtyDrafts((prev) => ({ ...prev, [rowKey]: rawText }));
    const parsed = Number(rawText.replace(',', '.'));
    if (!Number.isNaN(parsed) && parsed >= 0) {
      const zak = inputUnit === 'KG' ? roundQty(parsed / KG_PER_ZAK) : roundQty(parsed);
      updateRow(rowKey, { jumlahZak: zak });
    } else if (rawText.trim() === '') {
      updateRow(rowKey, { jumlahZak: 0 });
    }
    onClearError?.();
  };

  const getDisplayQty = (row: LotFormRow): string => {
    if (Object.prototype.hasOwnProperty.call(qtyDrafts, row.rowKey)) {
      return qtyDrafts[row.rowKey];
    }
    const baseZak = Number(row.jumlahZak) || 0;
    const val = inputUnit === 'KG' ? roundQty(baseZak * KG_PER_ZAK) : roundQty(baseZak);
    return String(val);
  };

  const handleSwitchInputUnit = (nextUnit: 'ZAK' | 'KG') => {
    if (nextUnit === inputUnit) return;
    setQtyDrafts({});
    setInputUnit(nextUnit);
  };

  const handleModeSwitch = (nextMode: LotEntryMode) => {
    if (locked || nextMode === lotMode) return;
    setQtyDrafts({});
    if (nextMode === 'mixed') {
      const grouped = new Map<string, LotFormRow>();
      for (const r of lotRows) {
        const locKey = (r.lokasiKode || '').trim().toUpperCase() || `ROW_${r.rowKey}`;
        const tokens =
          Array.isArray(r.lotList) && r.lotList.length > 0
            ? r.lotList
            : parseLotTokens(r.lot);
        const existing = grouped.get(locKey);
        if (existing) {
          const mergedTokens = parseLotTokens([...(existing.lotList ?? []), ...tokens].join('\n'));
          existing.jumlahZak = roundQty(existing.jumlahZak + Math.max(0, roundQty(Number(r.jumlahZak) || 0)));
          existing.lotList = mergedTokens;
          existing.lot = mergedTokens.join(', ');
        } else {
          grouped.set(locKey, {
            rowKey: r.rowKey,
            lot: tokens.join(', '),
            lotList: tokens,
            jumlahZak: Math.max(0.01, roundQty(Number(r.jumlahZak) || 0)),
            lokasiKode: r.lokasiKode,
          });
        }
      }
      onChangeRows(Array.from(grouped.values()));
    } else {
      onChangeRows(
        lotRows.map((r) => {
          const tokens =
            Array.isArray(r.lotList) && r.lotList.length > 0
              ? r.lotList
              : parseLotTokens(r.lot);
          return {
            ...r,
            lot: tokens.join(', '),
            lotList: undefined,
          };
        }),
      );
    }
    onChangeLotMode(nextMode);
    onClearError?.();
  };

  const appendMixedTokens = (row: LotFormRow, rawText: string) => {
    const incoming = parseLotTokens(rawText);
    if (incoming.length === 0) return;
    const current = Array.isArray(row.lotList) ? row.lotList : parseLotTokens(row.lot);
    const merged = parseLotTokens([...current, ...incoming].join('\n'));
    updateRow(row.rowKey, {
      lotList: merged,
      lot: merged.join(', '),
    });
    setDraftInputs((prev) => ({ ...prev, [row.rowKey]: '' }));
    onClearError?.();
  };

  const removeMixedToken = (row: LotFormRow, tokenToRemove: string) => {
    const current = Array.isArray(row.lotList) ? row.lotList : parseLotTokens(row.lot);
    const next = current.filter((t) => t !== tokenToRemove);
    updateRow(row.rowKey, {
      lotList: next,
      lot: next.join(', '),
    });
  };

  const clearAllMixedTokens = (row: LotFormRow) => {
    updateRow(row.rowKey, {
      lotList: [],
      lot: '',
    });
  };

  return (
    <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-3 sm:p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-emerald-700" />
            Lot &amp; Lokasi Rak ({lotRows.length} Lokasi)
          </div>
          {locked && lockedMessage && (
            <p className="text-[11px] text-amber-800 font-medium mt-0.5">{lockedMessage}</p>
          )}
        </div>
        {!locked && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSplitTwoLocations(lotRows[0]?.rowKey)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-emerald-600 bg-emerald-700 text-white hover:bg-emerald-800"
              title="Pecah baris #1 menjadi 2 lokasi rak (misal 700 zak -> 400 + 300)"
            >
              <Split className="w-3.5 h-3.5" />
              Bagi ke 2 Lokasi
            </button>
            {lotRows.length > 1 && onEqualizeLocation && (
              <button
                type="button"
                onClick={onEqualizeLocation}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-50"
              >
                Samakan Lokasi ({lotRows[0]?.lokasiKode})
              </button>
            )}
            <button
              type="button"
              onClick={onAddRow}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#0F3D24]"
            >
              <Plus className="w-3.5 h-3.5" />
              {lotMode === 'mixed' ? 'Tambah Lokasi' : 'Tambah Lot'}
            </button>
          </div>
        )}
      </div>

      {/* Pilihan Mode Input Lot & Satuan */}
      {!locked && (
        <div className="space-y-2">
          <div className="bg-white border border-emerald-200 rounded-lg p-1.5 flex flex-col sm:flex-row gap-1.5">
            <button
              type="button"
              onClick={() => handleModeSwitch('per_lot')}
              className={`flex-1 px-3 py-2 rounded-md text-xs font-semibold transition-colors text-left sm:text-center ${
                lotMode === 'per_lot'
                  ? 'bg-[#0F3D24] text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Per Lot (Zak/Kg per Lot Diketahui)
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('mixed')}
              className={`flex-1 px-3 py-2 rounded-md text-xs font-semibold transition-colors text-left sm:text-center ${
                lotMode === 'mixed'
                  ? 'bg-amber-400 text-[#0F3D24] shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Multi-Lot Campuran (Gabungan)
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-[11px] font-medium text-emerald-950">
              Satuan Input Jumlah (1 Zak = {KG_PER_ZAK} Kg):
            </span>
            <div className="inline-flex rounded-lg border border-emerald-300 bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => handleSwitchInputUnit('ZAK')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  inputUnit === 'ZAK' ? 'bg-[#0F3D24] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Input Zak
              </button>
              <button
                type="button"
                onClick={() => handleSwitchInputUnit('KG')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  inputUnit === 'KG' ? 'bg-[#0F3D24] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Input Kg
              </button>
            </div>
          </div>
        </div>
      )}

      {lotMode === 'mixed' && !locked && (
        <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
          Isi <strong>Total Zak Gabungan</strong> per lokasi lalu masukkan daftar nomor lot (ketik Enter/koma atau tempel langsung).
        </div>
      )}

      <datalist id={datalistId}>
        {locations.map((loc) => {
          const used = usedCapacityMap.get(loc.kodeArea.toUpperCase()) ?? 0;
          const free = Math.max(0, loc.kapasitasMaksimalZak - used);
          return (
            <option key={loc.id} value={loc.kodeArea}>
              {loc.area} — Sisa {free} / {loc.kapasitasMaksimalZak} zak
            </option>
          );
        })}
      </datalist>

      <div className="space-y-2.5">
        {lotRows.map((row, index) => {
          const locKey = row.lokasiKode.trim().toUpperCase();
          const targetLoc = locationLookupMap.get(locKey);
          const existingUsed = targetLoc ? usedCapacityMap.get(targetLoc.kodeArea.toUpperCase()) ?? 0 : 0;
          const plannedLocTotal = plannedByLoc.get(locKey) ?? 0;
          const freeRoom = targetLoc ? Math.max(0, targetLoc.kapasitasMaksimalZak - existingUsed) : 0;
          const isOverCap =
            !locked && targetLoc ? existingUsed + plannedLocTotal > targetLoc.kapasitasMaksimalZak : false;

          const mixedTokens =
            lotMode === 'mixed'
              ? Array.isArray(row.lotList)
                ? row.lotList
                : parseLotTokens(row.lot)
              : [];
          const draftText = draftInputs[row.rowKey] ?? '';

          return (
            <div
              key={row.rowKey}
              className={`bg-white border rounded-lg p-2.5 sm:p-3 space-y-2.5 ${
                isOverCap ? 'border-red-400 bg-red-50/30' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                <span>
                  {lotMode === 'mixed' ? `Penempatan Lokasi #${index + 1}` : `Penempatan #${index + 1}`}
                </span>
                {!locked && (
                  <div className="flex items-center gap-2">
                    {row.jumlahZak > 0.02 && (
                      <button
                        type="button"
                        onClick={() => onSplitTwoLocations(row.rowKey)}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900"
                      >
                        <Split className="w-3 h-3" />
                        Pecah 2 Tempat
                      </button>
                    )}
                    {lotRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRow(row.rowKey)}
                        className="inline-flex items-center gap-1 text-red-600 hover:text-red-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus
                      </button>
                    )}
                  </div>
                )}
              </div>

              {lotMode === 'per_lot' ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Nomor Lot</label>
                    <input
                      type="text"
                      value={row.lot}
                      disabled={locked}
                      onChange={(e) => updateRow(row.rowKey, { lot: e.target.value })}
                      maxLength={120}
                      placeholder="Ketik nomor lot..."
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 disabled:text-slate-500"
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Jumlah ({inputUnit === 'KG' ? 'Kg' : 'Zak'})
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      value={getDisplayQty(row)}
                      disabled={locked}
                      onChange={(e) => handleQtyChange(row.rowKey, e.target.value)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 disabled:text-slate-500"
                      required
                    />
                    <div className="text-[10px] mt-1 text-slate-500 font-mono">
                      {inputUnit === 'KG'
                        ? `= ${roundQty(row.jumlahZak || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak`
                        : `= ${roundQty((row.jumlahZak || 0) * KG_PER_ZAK).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg`}
                    </div>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Lokasi Simpan (Pilih / Ketik Manual)
                    </label>
                    <input
                      type="text"
                      list={datalistId}
                      value={row.lokasiKode}
                      disabled={locked}
                      onChange={(e) => updateRow(row.rowKey, { lokasiKode: e.target.value.toUpperCase() })}
                      maxLength={40}
                      placeholder="Contoh: A01 atau STAGING"
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono uppercase disabled:bg-slate-100 disabled:text-slate-500"
                      required
                    />
                    {!locked && (
                      <div className="text-[10px] mt-1 text-slate-500">
                        {targetLoc
                          ? `${targetLoc.area} · Sisa ${freeRoom.toLocaleString('id-ID', { maximumFractionDigits: 2 })} / ${targetLoc.kapasitasMaksimalZak} zak`
                          : row.lokasiKode.trim()
                          ? 'Lokasi manual (di luar Master Lokasi)'
                          : 'Ketik atau pilih kode rak'}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Total Gabungan Lokasi ini ({inputUnit === 'KG' ? 'Kg' : 'Zak'})
                      </label>
                      <input
                        type="number"
                        min={0.01}
                        step="any"
                        value={getDisplayQty(row)}
                        disabled={locked}
                        onChange={(e) => handleQtyChange(row.rowKey, e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 disabled:text-slate-500"
                        required
                      />
                      <div className="text-[10px] mt-1 text-slate-500 font-mono">
                        {inputUnit === 'KG'
                          ? `= ${roundQty(row.jumlahZak || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak`
                          : `= ${roundQty((row.jumlahZak || 0) * KG_PER_ZAK).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg`}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Lokasi Simpan (Pilih / Ketik Manual)
                      </label>
                      <input
                        type="text"
                        list={datalistId}
                        value={row.lokasiKode}
                        disabled={locked}
                        onChange={(e) => updateRow(row.rowKey, { lokasiKode: e.target.value.toUpperCase() })}
                        maxLength={40}
                        placeholder="Contoh: A01 atau STAGING"
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono uppercase disabled:bg-slate-100 disabled:text-slate-500"
                        required
                      />
                      {!locked && (
                        <div className="text-[10px] mt-1 text-slate-500">
                          {targetLoc
                            ? `${targetLoc.area} · Sisa ${freeRoom} / ${targetLoc.kapasitasMaksimalZak} zak`
                            : row.lokasiKode.trim()
                            ? 'Lokasi manual (di luar Master Lokasi)'
                            : 'Ketik atau pilih kode rak'}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Input Daftar Banyak Lot Tanpa Zak per Lot */}
                  <div className="space-y-2 bg-slate-50/80 border border-slate-200 rounded-lg p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Daftar Nomor Lot Campuran ({mixedTokens.length} lot tercatat)
                      </label>
                      {!locked && mixedTokens.length > 0 && (
                        <button
                          type="button"
                          onClick={() => clearAllMixedTokens(row)}
                          className="text-[11px] text-red-600 hover:text-red-800 font-medium"
                        >
                          Hapus Semua Lot
                        </button>
                      )}
                    </div>

                    {!locked && (
                      <div className="flex flex-col sm:flex-row gap-1.5">
                        <input
                          type="text"
                          value={draftText}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val.includes(',') || val.includes(';') || val.includes('\n')) {
                              appendMixedTokens(row, val);
                            } else {
                              setDraftInputs((prev) => ({ ...prev, [row.rowKey]: val }));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (draftText.trim()) {
                                appendMixedTokens(row, draftText);
                              }
                            }
                          }}
                          onPaste={(e) => {
                            const pasted = e.clipboardData.getData('text');
                            if (pasted && /[\n,;]/.test(pasted)) {
                              e.preventDefault();
                              appendMixedTokens(row, `${draftText} ${pasted}`);
                            }
                          }}
                          onBlur={() => {
                            if (draftText.trim()) {
                              appendMixedTokens(row, draftText);
                            }
                          }}
                          placeholder="Ketik no lot lalu tekan Enter / koma, atau tempel banyak lot..."
                          className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => appendMixedTokens(row, draftText)}
                          disabled={!draftText.trim()}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-40 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah Lot
                        </button>
                      </div>
                    )}

                    {mixedTokens.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {mixedTokens.map((token) => (
                          <span
                            key={token}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono font-semibold bg-amber-50 border border-amber-300 text-amber-950"
                          >
                            <span>{token}</span>
                            {!locked && (
                              <button
                                type="button"
                                onClick={() => removeMixedToken(row, token)}
                                className="text-amber-700 hover:text-red-700 p-0.5 rounded"
                                title={`Hapus ${token}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-700 font-medium">
                        Belum ada nomor lot di lokasi ini. Ketik atau tempel minimal 1 nomor lot.
                      </div>
                    )}

                    {!locked && (
                      <div className="text-[10px] text-slate-500">
                        Tips: Bisa ketik satu per satu (Enter / koma) atau copy-paste daftar lot dari Excel / WA
                        (dipisah koma atau baris baru).
                      </div>
                    )}
                  </div>
                </div>
              )}

              {isOverCap && targetLoc && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-700 font-medium bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                  <span>
                    Total ke {targetLoc.kodeArea} ({plannedLocTotal} zak) melebihi sisa ruang ({freeRoom} zak).
                  </span>
                  <button
                    type="button"
                    onClick={() => onAutoSplitByCapacity(row.rowKey)}
                    className="px-2.5 py-1 rounded bg-red-700 hover:bg-red-800 text-white font-semibold"
                  >
                    Pecah Otomatis Sesuai Kapasitas
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Ringkasan Total */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200 text-xs">
        <span className="text-slate-700">
          {typeof plannedZak === 'number'
            ? `Total Masuk Gabungan vs Rencana (${plannedZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak):`
            : 'Total Masuk Gabungan:'}{' '}
          {lotMode === 'mixed' && (
            <span className="font-semibold text-amber-900">({totalMixedLotsCount} nomor lot)</span>
          )}
        </span>
        <span
          className={`font-mono tabular-nums font-bold ${
            typeof plannedZak === 'number' && Math.abs(totalLotZak - plannedZak) >= 0.001
              ? 'text-amber-800'
              : 'text-emerald-900'
          }`}
        >
          {totalLotZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak ·{' '}
          {roundQty(totalLotZak * KG_PER_ZAK).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg
          {typeof plannedZak === 'number' &&
            Math.abs(totalLotZak - plannedZak) >= 0.001 &&
            ` (${totalLotZak > plannedZak ? '+' : ''}${roundQty(totalLotZak - plannedZak).toLocaleString('id-ID', { maximumFractionDigits: 2 })} selisih)`}
        </span>
      </div>
    </div>
  );
};
