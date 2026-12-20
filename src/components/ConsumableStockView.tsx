import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Fuel,
  Layers,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort, formatMonthShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { recalculateConsumableBalances, summarizeConsumables } from '../lib/operationalUtils';
import { removeConsumableStockLog, saveConsumableStockLog } from '../services/wmsService';
import { CONSUMABLE_META, ConsumableCategory, ConsumableStockLog } from '../types/wms';

interface ConsumableStockViewProps {
  logs: ConsumableStockLog[];
  onReload: () => Promise<void>;
  initialCategory?: ConsumableCategory | 'Semua';
}

const CATEGORIES: ConsumableCategory[] = [
  'SOLAR',
  'PLASTIK_WRAPP',
  'PALLET_BIL',
  'PALLET_EX_IMPORT',
];

export const ConsumableStockView: React.FC<ConsumableStockViewProps> = ({
  logs,
  onReload,
  initialCategory = 'Semua',
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [catFilter, setCatFilter] = useState<ConsumableCategory | 'Semua'>(initialCategory);
  const [tipeFilter, setTipeFilter] = useState<'Semua' | 'Masuk' | 'Keluar'>('Semua');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Modal Form Mutasi Masuk / Keluar
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<ConsumableStockLog | null>(null);
  const [kategori, setKategori] = useState<ConsumableCategory>('SOLAR');
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [tipe, setTipe] = useState<'Masuk' | 'Keluar'>('Masuk');
  const [jumlah, setJumlah] = useState('');
  const [referensiUnit, setReferensiUnit] = useState('');
  const [pic, setPic] = useState('');
  const [keterangan, setKeterangan] = useState('');

  const normalizedDesc = useMemo(() => {
    return [...recalculateConsumableBalances(logs)].reverse();
  }, [logs]);

  const summaries = useMemo(
    () => summarizeConsumables(logs, selectedMonth),
    [logs, selectedMonth],
  );

  const filteredLogs = useMemo(() => {
    const q = search.toLowerCase().trim();
    return normalizedDesc.filter((l) => {
      if (!showAllMonths && !l.tanggal.startsWith(selectedMonth)) return false;
      if (catFilter !== 'Semua' && l.kategori !== catFilter) return false;
      if (tipeFilter !== 'Semua' && l.tipe !== tipeFilter) return false;
      if (
        q &&
        !CONSUMABLE_META[l.kategori].label.toLowerCase().includes(q) &&
        !l.referensiUnit.toLowerCase().includes(q) &&
        !l.pic.toLowerCase().includes(q) &&
        !l.keterangan.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [normalizedDesc, selectedMonth, showAllMonths, catFilter, tipeFilter, search]);

  const openCreateModal = (defaultCat?: ConsumableCategory) => {
    setEditingLog(null);
    setErrorMsg('');
    setKategori(defaultCat || (catFilter !== 'Semua' ? catFilter : 'SOLAR'));
    setTanggal(new Date().toISOString().slice(0, 10));
    setTipe('Masuk');
    setJumlah('');
    setReferensiUnit('');
    setPic('');
    setKeterangan('');
    setModalOpen(true);
  };

  const openEditModal = (log: ConsumableStockLog) => {
    setEditingLog(log);
    setErrorMsg('');
    setKategori(log.kategori);
    setTanggal(log.tanggal);
    setTipe(log.tipe);
    setJumlah(String(log.jumlah));
    setReferensiUnit(log.referensiUnit);
    setPic(log.pic);
    setKeterangan(log.keterangan);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const qty = Number(jumlah);
    if (Number.isNaN(qty) || qty <= 0) {
      setErrorMsg('Jumlah harus lebih dari 0.');
      return;
    }
    setSaving(true);
    try {
      await saveConsumableStockLog(
        {
          kategori,
          tanggal,
          tipe,
          jumlah: qty,
          referensiUnit: referensiUnit.trim(),
          pic: pic.trim(),
          keterangan: keterangan.trim(),
        },
        editingLog?.id,
      );
      await onReload();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan mutasi kartu stok.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (log: ConsumableStockLog) => {
    setSaving(true);
    try {
      await removeConsumableStockLog(log.id);
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  const exportExcel = async () => {
    const periodLabel = showAllMonths ? 'Semua-Periode' : selectedMonth;
    const periodDisplay = showAllMonths ? 'Semua Periode' : formatMonthShort(selectedMonth);
    const today = new Date().toISOString().slice(0, 10);
    const todayDisplay = formatDateShort(today);

    const buildCardSheet = (cat: ConsumableCategory, sheetName: string) => {
      const meta = CONSUMABLE_META[cat];
      const rows = normalizedDesc
        .filter((l) => l.kategori === cat && (showAllMonths || l.tanggal.startsWith(selectedMonth)))
        .slice()
        .reverse();
      return {
        sheetName,
        title: `KARTU STOK ${meta.label.toUpperCase()} (${periodDisplay})`,
        subtitle: `Satuan: ${meta.satuan} | Saldo Saat Ini: ${summaries[cat].saldoSaatIni} ${meta.satuan} | Dicetak: ${todayDisplay}`,
        tableName: `TblKartu_${cat}`,
        columns: [
          { header: 'Tanggal', align: 'center' as const, width: 14 },
          { header: 'Mutasi', align: 'center' as const, width: 12 },
          { header: `Masuk (${meta.satuan})`, align: 'right' as const, numFmt: '#,##0.00', width: 16 },
          { header: `Keluar (${meta.satuan})`, align: 'right' as const, numFmt: '#,##0.00', width: 16 },
          { header: `Saldo (${meta.satuan})`, align: 'right' as const, numFmt: '#,##0.00', width: 16 },
          { header: 'Unit / Referensi', width: 24 },
          { header: 'PIC', width: 18 },
          { header: 'Keterangan', width: 34 },
        ],
        rows: rows.map((r) => [
          formatDateShort(r.tanggal),
          r.tipe,
          r.tipe === 'Masuk' ? r.jumlah : 0,
          r.tipe === 'Keluar' ? r.jumlah : 0,
          r.saldoSetelah,
          r.referensiUnit || '-',
          r.pic,
          r.keterangan || '-',
        ]),
      };
    };

    await exportExcelWorkbook(`kartu-stok-operasional-${periodLabel}.xlsx`, [
      {
        sheetName: 'Ringkasan 4 Kartu Stok',
        title: `RINGKASAN STOK SOLAR, PLASTIK WRAPP & PALLET (${periodDisplay})`,
        subtitle: `Dicetak: ${todayDisplay}`,
        tableName: 'TblRingkasanPerlengkapan',
        columns: [
          { header: 'Barang Operasional', width: 24 },
          { header: 'Satuan', align: 'center', width: 12 },
          { header: 'Masuk Periode Ini', align: 'right', numFmt: '#,##0.00', width: 18 },
          { header: 'Keluar Periode Ini', align: 'right', numFmt: '#,##0.00', width: 18 },
          { header: 'Saldo Saat Ini', align: 'right', numFmt: '#,##0.00', width: 18 },
          { header: 'Batas Minimum', align: 'right', numFmt: '#,##0', width: 15 },
          { header: 'Status', align: 'center', width: 16 },
        ],
        rows: CATEGORIES.map((cat) => {
          const s = summaries[cat];
          return [
            s.label,
            s.satuan,
            s.masukBulanIni,
            s.keluarBulanIni,
            s.saldoSaatIni,
            s.minAlert,
            s.isLow ? 'Stok Menipis' : 'Aman',
          ];
        }),
      },
      buildCardSheet('SOLAR', 'Kartu Stok Solar'),
      buildCardSheet('PLASTIK_WRAPP', 'Stok Plastik Wrapp'),
      buildCardSheet('PALLET_BIL', 'Kartu Stok Pallet Bil'),
      buildCardSheet('PALLET_EX_IMPORT', 'Kartu Stok Pallet Ex Import'),
    ]);
  };

  return (
    <div className="space-y-5">
      {/* 4 Kartu Ringkasan Operasional */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {CATEGORIES.map((cat) => {
          const s = summaries[cat];
          const isSelected = catFilter === cat;
          const Icon = cat === 'SOLAR' ? Fuel : cat === 'PLASTIK_WRAPP' ? Package : Layers;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter((cur) => (cur === cat ? 'Semua' : cat))}
              className={`text-left bg-white rounded-xl p-4 border transition-colors ${
                isSelected
                  ? 'border-emerald-700 ring-1 ring-emerald-700'
                  : 'border-slate-200 hover:border-emerald-400'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold text-slate-900">{s.label}</span>
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    cat === 'SOLAR' ? 'text-amber-600' : 'text-emerald-700'
                  }`}
                />
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {s.saldoSaatIni.toLocaleString('id-ID')}
                </span>
                <span className="text-xs font-medium text-slate-600">{s.satuan}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="text-slate-500">
                  +{s.masukBulanIni} · -{s.keluarBulanIni}
                </span>
                {s.isLow ? (
                  <span className="inline-flex items-center gap-1 font-sans font-semibold text-red-700">
                    <AlertTriangle className="w-3 h-3" />
                    Menipis (&le;{s.minAlert})
                  </span>
                ) : (
                  <span className="font-sans font-medium text-emerald-700">Stok Aman</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={selectedMonth}
              disabled={showAllMonths}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => setShowAllMonths((v) => !v)}
              className={`px-3 py-2 rounded-lg text-xs font-medium border whitespace-nowrap ${
                showAllMonths
                  ? 'bg-[#0F3D24] text-amber-300 border-[#0F3D24]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {showAllMonths ? 'Semua Periode' : 'Bulan Ini'}
            </button>

            <select
              value={tipeFilter}
              onChange={(e) => setTipeFilter(e.target.value as 'Semua' | 'Masuk' | 'Keluar')}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Mutasi</option>
              <option value="Masuk">Masuk Saja</option>
              <option value="Keluar">Keluar Saja</option>
            </select>

            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari unit, PIC, keterangan..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Catat Masuk / Keluar
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setCatFilter('Semua')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              catFilter === 'Semua'
                ? 'bg-[#0F3D24] text-amber-300 font-semibold'
                : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'
            }`}
          >
            Semua Kartu ({normalizedDesc.length})
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                catFilter === cat
                  ? 'bg-[#0F3D24] text-amber-300 font-semibold'
                  : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'
              }`}
            >
              {CONSUMABLE_META[cat].label}
            </button>
          ))}
        </div>
      </div>

      {/* Buku Mutasi Kartu Stok */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Kartu Mutasi Stok{' '}
              {catFilter === 'Semua' ? 'Operasional (4 Item)' : CONSUMABLE_META[catFilter].label}
            </h3>
            <p className="text-[11px] text-slate-500">
              Pemakaian Solar oleh Forklift &amp; Genset tercatat otomatis sebagai mutasi keluar di kartu stok ini.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-emerald-800 whitespace-nowrap">
            {filteredLogs.length} baris
          </span>
        </div>

        <div className="md:hidden divide-y divide-slate-100">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada mutasi stok pada filter saat ini.
            </div>
          ) : (
            filteredLogs.map((l) => (
              <div key={l.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {formatDateShort(l.tanggal)} · {CONSUMABLE_META[l.kategori].label}
                    </div>
                    <div className="text-xs font-bold text-slate-900 mt-0.5">
                      <span className={l.tipe === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'}>
                        {l.tipe === 'Masuk' ? '+' : '-'}
                        {l.jumlah.toLocaleString('id-ID')} {l.satuan}
                      </span>{' '}
                      <span className="font-mono text-slate-600 font-normal">
                        (Saldo: {l.saldoSetelah.toLocaleString('id-ID')} {l.satuan})
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${
                      l.tipe === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {l.tipe}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {l.referensiUnit || '-'} · PIC: {l.pic}
                </div>
                {l.keterangan && <div className="text-[11px] text-slate-500">{l.keterangan}</div>}
                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(l)}
                    className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(l)}
                    disabled={saving}
                    className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal</th>
                <th className="py-3 px-4 font-semibold">Item Operasional</th>
                <th className="py-3 px-4 font-semibold">Mutasi</th>
                <th className="py-3 px-4 font-semibold text-right">Jumlah</th>
                <th className="py-3 px-4 font-semibold text-right">Saldo Akhir</th>
                <th className="py-3 px-4 font-semibold">Unit / Referensi</th>
                <th className="py-3 px-4 font-semibold">PIC &amp; Keterangan</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Belum ada mutasi stok pada filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateShort(l.tanggal)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {CONSUMABLE_META[l.kategori].label}
                    </td>
                    <td className="py-2.5 px-4 font-semibold">
                      <span className={l.tipe === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'}>
                        {l.tipe}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">
                      <span className={l.tipe === 'Masuk' ? 'text-emerald-800' : 'text-amber-800'}>
                        {l.tipe === 'Masuk' ? '+' : '-'}
                        {l.jumlah.toLocaleString('id-ID')} {l.satuan}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {l.saldoSetelah.toLocaleString('id-ID')} {l.satuan}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{l.referensiUnit || '-'}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{l.pic}</div>
                      {l.keterangan && (
                        <div className="text-[11px] text-slate-500">{l.keterangan}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(l)}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                          title="Edit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(l)}
                          disabled={saving}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700"
                          title="Hapus"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Edit Mutasi Kartu Stok */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingLog ? 'Edit Mutasi Kartu Stok' : 'Catat Mutasi Kartu Stok'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-3.5">
              {errorMsg && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Item Operasional
                  </label>
                  <select
                    value={kategori}
                    onChange={(e) => setKategori(e.target.value as ConsumableCategory)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CONSUMABLE_META[cat].label} ({CONSUMABLE_META[cat].satuan})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tipe Mutasi</label>
                  <select
                    value={tipe}
                    onChange={(e) => setTipe(e.target.value as 'Masuk' | 'Keluar')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Masuk">Masuk (Penambahan Stok)</option>
                    <option value="Keluar">Keluar (Pemakaian Stok)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah ({CONSUMABLE_META[kategori].satuan})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={jumlah}
                    onChange={(e) => setJumlah(e.target.value)}
                    placeholder={`Masukkan jumlah ${CONSUMABLE_META[kategori].satuan}`}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit / Referensi
                  </label>
                  <input
                    type="text"
                    value={referensiUnit}
                    onChange={(e) => setReferensiUnit(e.target.value)}
                    placeholder="Tangki / WRP-01 / Gudang A"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PIC</label>
                  <input
                    type="text"
                    value={pic}
                    onChange={(e) => setPic(e.target.value)}
                    placeholder="Nama petugas"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
                <textarea
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  rows={2}
                  placeholder="Catatan pembelian / pemakaian..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Mutasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
