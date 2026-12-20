import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Fuel,
  Gauge,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort, formatMonthShort } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import {
  computeFuelMetrics,
  DEFAULT_FUEL_STD_FORKLIFT,
  DEFAULT_FUEL_STD_GENSET,
  summarizeConsumables,
  summarizeFuelByUnit,
} from '../lib/operationalUtils';
import { removeFuelUsageLog, saveFuelUsageLog } from '../services/wmsService';
import {
  ConsumableStockLog,
  FuelEfficiencyStatus,
  FuelUsageLog,
  InspectionAsset,
} from '../types/wms';

interface FuelUsageReportViewProps {
  logs: FuelUsageLog[];
  assets: InspectionAsset[];
  consumableLogs: ConsumableStockLog[];
  onReload: () => Promise<void>;
}

function getEfficiencyTextClass(status: FuelEfficiencyStatus): string {
  if (status === 'Boros') return 'text-red-700 font-bold';
  if (status === 'Irit') return 'text-emerald-700 font-bold';
  return 'text-slate-800 font-semibold';
}

export const FuelUsageReportView: React.FC<FuelUsageReportViewProps> = ({
  logs,
  assets,
  consumableLogs,
  onReload,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [unitTypeFilter, setUnitTypeFilter] = useState<'Semua' | 'FORKLIFT' | 'GENSET'>('Semua');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Modal Form Catat / Edit Solar & HM
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<FuelUsageLog | null>(null);
  const [unitType, setUnitType] = useState<'FORKLIFT' | 'GENSET'>('FORKLIFT');
  const [assetId, setAssetId] = useState('');
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [hmAwal, setHmAwal] = useState('0');
  const [hmAkhir, setHmAkhir] = useState('0');
  const [solarLiter, setSolarLiter] = useState('0');
  const [standarMax, setStandarMax] = useState(String(DEFAULT_FUEL_STD_FORKLIFT));
  const [operator, setOperator] = useState('');
  const [keterangan, setKeterangan] = useState('');

  const periodLogs = useMemo(() => {
    if (showAllMonths) return logs;
    return logs.filter((l) => l.tanggal.startsWith(selectedMonth));
  }, [logs, selectedMonth, showAllMonths]);

  const filteredLogs = useMemo(() => {
    const q = search.toLowerCase().trim();
    return periodLogs.filter((l) => {
      if (unitTypeFilter !== 'Semua' && l.unitType !== unitTypeFilter) return false;
      if (
        q &&
        !l.kodeUnit.toLowerCase().includes(q) &&
        !l.namaUnit.toLowerCase().includes(q) &&
        !l.operator.toLowerCase().includes(q) &&
        !l.keterangan.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [periodLogs, unitTypeFilter, search]);

  const forkliftUnitSummary = useMemo(
    () => summarizeFuelByUnit(periodLogs, assets, 'FORKLIFT'),
    [periodLogs, assets],
  );

  const gensetUnitSummary = useMemo(
    () => summarizeFuelByUnit(periodLogs, assets, 'GENSET'),
    [periodLogs, assets],
  );

  const solarSummary = useMemo(
    () => summarizeConsumables(consumableLogs, selectedMonth).SOLAR,
    [consumableLogs, selectedMonth],
  );

  const kpis = useMemo(() => {
    const flLogs = periodLogs.filter((l) => l.unitType === 'FORKLIFT');
    const gsLogs = periodLogs.filter((l) => l.unitType === 'GENSET');
    const flJam = flLogs.reduce((s, l) => s + l.jamJalan, 0);
    const flSolar = flLogs.reduce((s, l) => s + l.solarLiter, 0);
    const gsJam = gsLogs.reduce((s, l) => s + l.jamJalan, 0);
    const gsSolar = gsLogs.reduce((s, l) => s + l.solarLiter, 0);
    const flAvg = flJam > 0 ? Math.round((flSolar / flJam) * 100) / 100 : 0;
    const borosUnits = [...forkliftUnitSummary, ...gensetUnitSummary].filter(
      (u) => u.statusEfisiensi === 'Boros',
    );

    return {
      totalSolar: Math.round((flSolar + gsSolar) * 100) / 100,
      flJam: Math.round(flJam * 100) / 100,
      flSolar: Math.round(flSolar * 100) / 100,
      flAvg,
      gsJam: Math.round(gsJam * 100) / 100,
      gsSolar: Math.round(gsSolar * 100) / 100,
      borosCount: borosUnits.length,
      borosCodes: borosUnits.map((u) => u.kodeUnit).join(', '),
    };
  }, [periodLogs, forkliftUnitSummary, gensetUnitSummary]);

  const selectableAssets = useMemo(
    () => assets.filter((a) => a.kategori === unitType),
    [assets, unitType],
  );

  const getLatestHmForAsset = (targetAssetId: string, targetKode: string): number => {
    const matching = logs
      .filter((l) => l.assetId === targetAssetId || l.kodeUnit === targetKode)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.hmAkhir - a.hmAkhir);
    return matching.length > 0 ? matching[0].hmAkhir : 0;
  };

  const openCreateModal = (defaultType: 'FORKLIFT' | 'GENSET' = 'FORKLIFT') => {
    setEditingLog(null);
    setErrorMsg('');
    setUnitType(defaultType);
    const firstUnit = assets.find((a) => a.kategori === defaultType);
    const nextAssetId = firstUnit?.id || '';
    const lastHm = firstUnit ? getLatestHmForAsset(firstUnit.id, firstUnit.kodeUnit) : 0;
    setAssetId(nextAssetId);
    setTanggal(new Date().toISOString().slice(0, 10));
    setHmAwal(String(lastHm));
    setHmAkhir(String(lastHm));
    setSolarLiter('');
    setStandarMax(
      String(defaultType === 'GENSET' ? DEFAULT_FUEL_STD_GENSET : DEFAULT_FUEL_STD_FORKLIFT),
    );
    setOperator('');
    setKeterangan('');
    setModalOpen(true);
  };

  const openEditModal = (log: FuelUsageLog) => {
    setEditingLog(log);
    setErrorMsg('');
    setUnitType(log.unitType);
    setAssetId(log.assetId);
    setTanggal(log.tanggal);
    setHmAwal(String(log.hmAwal));
    setHmAkhir(String(log.hmAkhir));
    setSolarLiter(String(log.solarLiter));
    setStandarMax(String(log.standarMaxLiterPerJam));
    setOperator(log.operator);
    setKeterangan(log.keterangan);
    setModalOpen(true);
  };

  const handleUnitTypeChange = (nextType: 'FORKLIFT' | 'GENSET') => {
    setUnitType(nextType);
    const first = assets.find((a) => a.kategori === nextType);
    setAssetId(first?.id || '');
    const lastHm = first ? getLatestHmForAsset(first.id, first.kodeUnit) : 0;
    setHmAwal(String(lastHm));
    setHmAkhir(String(lastHm));
    setStandarMax(
      String(nextType === 'GENSET' ? DEFAULT_FUEL_STD_GENSET : DEFAULT_FUEL_STD_FORKLIFT),
    );
  };

  const handleAssetChange = (nextId: string) => {
    setAssetId(nextId);
    if (!editingLog) {
      const selected = assets.find((a) => a.id === nextId);
      if (selected) {
        const lastHm = getLatestHmForAsset(selected.id, selected.kodeUnit);
        setHmAwal(String(lastHm));
        setHmAkhir(String(lastHm));
      }
    }
  };

  const liveMetrics = useMemo(() => {
    return computeFuelMetrics({
      unitType,
      hmAwal: Number(hmAwal) || 0,
      hmAkhir: Number(hmAkhir) || 0,
      solarLiter: Number(solarLiter) || 0,
      standarMaxLiterPerJam: Number(standarMax) || undefined,
    });
  }, [unitType, hmAwal, hmAkhir, solarLiter, standarMax]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const aNum = Number(hmAwal);
    const bNum = Number(hmAkhir);
    const sNum = Number(solarLiter);
    if (Number.isNaN(aNum) || Number.isNaN(bNum) || bNum < aNum) {
      setErrorMsg('HM Akhir harus lebih besar atau sama dengan HM Awal.');
      return;
    }
    if (Number.isNaN(sNum) || sNum < 0) {
      setErrorMsg('Jumlah pemakaian solar (liter) harus >= 0.');
      return;
    }
    const chosenAsset = assets.find((a) => a.id === assetId);
    setSaving(true);
    try {
      await saveFuelUsageLog(
        {
          unitType,
          assetId: chosenAsset?.id || assetId,
          kodeUnit: chosenAsset?.kodeUnit || editingLog?.kodeUnit || 'UNIT',
          namaUnit: chosenAsset?.namaUnit || editingLog?.namaUnit || 'Unit Operasional',
          tanggal,
          hmAwal: aNum,
          hmAkhir: bNum,
          solarLiter: sNum,
          standarMaxLiterPerJam: Number(standarMax) || undefined,
          operator: operator.trim(),
          keterangan: keterangan.trim(),
        },
        editingLog?.id,
      );
      await onReload();
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan laporan solar.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (log: FuelUsageLog) => {
    setSaving(true);
    try {
      await removeFuelUsageLog(log.id);
      await onReload();
    } finally {
      setSaving(false);
    }
  };

  const exportExcel = async () => {
    const filePeriod = showAllMonths ? 'Semua-Periode' : selectedMonth;
    const periodLabel = showAllMonths ? 'Semua Periode' : formatMonthShort(selectedMonth);
    const today = new Date().toISOString().slice(0, 10);
    const todayLabel = formatDateShort(today);

    await exportExcelWorkbook(`laporan-solar-hm-${filePeriod}.xlsx`, [
      {
        sheetName: 'Rekap Forklift & Genset',
        title: `REKAP PEMAKAIAN SOLAR & JAM JALAN (HM) PER UNIT (${periodLabel})`,
        subtitle: `Analisis Efisiensi BBM Forklift (Std <= ${DEFAULT_FUEL_STD_FORKLIFT} L/Jam) & Genset (Std <= ${DEFAULT_FUEL_STD_GENSET} L/Jam) | Dicetak: ${todayLabel}`,
        tableName: 'TblRekapSolarUnit',
        columns: [
          { header: 'Jenis Unit', align: 'center', width: 14 },
          { header: 'Kode Unit', width: 14 },
          { header: 'Nama Unit', width: 28 },
          { header: 'HM Awal', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'HM Akhir', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'Jam Jalan (Selisih HM)', align: 'right', numFmt: '#,##0.00', width: 22 },
          { header: 'Total Solar (Liter)', align: 'right', numFmt: '#,##0.00', width: 18 },
          { header: 'Konsumsi (Liter/Jam)', align: 'right', numFmt: '#,##0.00', width: 20 },
          { header: 'Standar Maks (L/Jam)', align: 'right', numFmt: '#,##0.00', width: 20 },
          { header: 'Status Efisiensi', align: 'center', width: 18 },
        ],
        rows: [
          ...forkliftUnitSummary.map((r) => [
            'FORKLIFT',
            r.kodeUnit,
            r.namaUnit,
            r.hmAwalMin ?? 0,
            r.hmAkhirMax ?? 0,
            r.totalJamJalan,
            r.totalSolarLiter,
            r.rataKonsumsiPerJam,
            r.standarMax,
            r.jumlahCatatan === 0 ? 'Belum Ada Data' : r.statusEfisiensi,
          ]),
          ...gensetUnitSummary.map((r) => [
            'GENSET',
            r.kodeUnit,
            r.namaUnit,
            r.hmAwalMin ?? 0,
            r.hmAkhirMax ?? 0,
            r.totalJamJalan,
            r.totalSolarLiter,
            r.rataKonsumsiPerJam,
            r.standarMax,
            r.jumlahCatatan === 0 ? 'Belum Ada Data' : r.statusEfisiensi,
          ]),
        ],
        totalsRow: [
          'TOTAL',
          '',
          `${forkliftUnitSummary.length} Forklift · ${gensetUnitSummary.length} Genset`,
          '',
          '',
          Math.round((kpis.flJam + kpis.gsJam) * 100) / 100,
          kpis.totalSolar,
          '',
          '',
          kpis.borosCount > 0 ? `${kpis.borosCount} Unit Boros` : 'Normal/Irit',
        ],
      },
      {
        sheetName: 'Detail Log Solar & HM',
        title: `DETAIL CATATAN PEMAKAIAN SOLAR & HM (${periodLabel})`,
        subtitle: `Terkoneksi otomatis ke Kartu Stok Solar | Dicetak: ${todayLabel}`,
        tableName: 'TblDetailLogSolar',
        columns: [
          { header: 'Tanggal', align: 'center', width: 14 },
          { header: 'Tipe', align: 'center', width: 13 },
          { header: 'Kode Unit', width: 14 },
          { header: 'Nama Unit', width: 26 },
          { header: 'HM Awal', align: 'right', numFmt: '#,##0.00', width: 13 },
          { header: 'HM Akhir', align: 'right', numFmt: '#,##0.00', width: 13 },
          { header: 'Jam Jalan', align: 'right', numFmt: '#,##0.00', width: 14 },
          { header: 'Solar (Liter)', align: 'right', numFmt: '#,##0.00', width: 15 },
          { header: 'L/Jam', align: 'right', numFmt: '#,##0.00', width: 13 },
          { header: 'Efisiensi', align: 'center', width: 14 },
          { header: 'Operator', width: 18 },
          { header: 'Keterangan', width: 32 },
        ],
        rows: filteredLogs.map((l) => [
          formatDateShort(l.tanggal),
          l.unitType,
          l.kodeUnit,
          l.namaUnit,
          l.hmAwal,
          l.hmAkhir,
          l.jamJalan,
          l.solarLiter,
          l.konsumsiPerJam,
          l.statusEfisiensi,
          l.operator,
          l.keterangan || '-',
        ]),
      },
    ]);
  };

  return (
    <div className="space-y-5">
      {/* KPI Ringkasan Solar & HM */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Solar Terpakai</span>
            <Fuel className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
              {kpis.totalSolar.toLocaleString('id-ID')}
            </span>
            <span className="text-xs font-medium text-slate-600">Liter</span>
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
            Forklift: {kpis.flSolar} L · Genset: {kpis.gsSolar} L
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Jam Jalan Forklift (HM)</span>
            <Gauge className="w-4 h-4 text-emerald-700 shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-900">
              {kpis.flJam.toLocaleString('id-ID')}
            </span>
            <span className="text-xs font-medium text-emerald-800">Jam</span>
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
            Rata-rata: {kpis.flAvg} L/Jam (Std &le; {DEFAULT_FUEL_STD_FORKLIFT})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Operasional Genset</span>
            <Gauge className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
              {kpis.gsJam.toLocaleString('id-ID')}
            </span>
            <span className="text-xs font-medium text-slate-600">Jam</span>
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
            Pemakaian Solar: {kpis.gsSolar.toLocaleString('id-ID')} Liter
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Pantauan Efisiensi &amp; Tangki</span>
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                kpis.borosCount > 0 || solarSummary.isLow ? 'text-red-600' : 'text-emerald-700'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span
              className={`text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                kpis.borosCount > 0 ? 'text-red-700' : 'text-emerald-800'
              }`}
            >
              {kpis.borosCount}
            </span>
            <span className="text-xs font-medium text-slate-700">Unit Boros</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            {kpis.borosCount > 0 ? (
              <span className="text-red-700 font-semibold">Cek unit: {kpis.borosCodes}</span>
            ) : (
              <span>Sisa Tangki Solar: {solarSummary.saldoSaatIni.toLocaleString('id-ID')} L</span>
            )}
          </div>
        </div>
      </div>

      {/* Toolbar Filter & Aksi */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
          <div className="flex items-center gap-2">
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
              {showAllMonths ? 'Semua Bulan' : 'Filter Bulan Ini'}
            </button>
          </div>

          <div className="flex items-center p-1 bg-slate-100 rounded-lg w-fit">
            {(['Semua', 'FORKLIFT', 'GENSET'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setUnitTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  unitTypeFilter === t ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t === 'Semua' ? 'Semua Unit' : t === 'FORKLIFT' ? 'Forklift' : 'Genset'}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari unit / operator..."
              className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openCreateModal('FORKLIFT')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Catat Solar &amp; HM
          </button>
        </div>
      </div>

      {/* Ringkasan Efisiensi Per Forklift */}
      {(unitTypeFilter === 'Semua' || unitTypeFilter === 'FORKLIFT') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                Evaluasi Pemakaian Solar &amp; Jam Jalan per Unit Forklift
              </h3>
              <p className="text-[11px] text-emerald-200">
                Jam jalan dihitung dari selisih HM (HM Akhir - HM Awal). Standar batas normal Forklift &le; {DEFAULT_FUEL_STD_FORKLIFT} Liter/Jam.
              </p>
            </div>
            <span className="text-[11px] font-mono text-amber-300 whitespace-nowrap">
              {forkliftUnitSummary.length} Unit Terdaftar
            </span>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {forkliftUnitSummary.map((u) => (
              <div key={u.kodeUnit} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-emerald-900">{u.kodeUnit}</div>
                    <div className="text-xs font-semibold text-slate-900">{u.namaUnit}</div>
                  </div>
                  <span className={`text-xs ${getEfficiencyTextClass(u.statusEfisiensi)}`}>
                    {u.jumlahCatatan === 0 ? 'Belum Ada Data' : u.statusEfisiensi}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-lg p-2.5 font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 font-sans">Jam Jalan</div>
                    <div className="font-bold text-slate-900">{u.totalJamJalan} jam</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Solar</div>
                    <div className="font-bold text-amber-800">{u.totalSolarLiter} L</div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500 font-sans">Rata-rata</div>
                    <div className={getEfficiencyTextClass(u.statusEfisiensi)}>
                      {u.rataKonsumsiPerJam} L/jam
                    </div>
                  </div>
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  Rentang HM: {u.hmAwalMin ?? '-'} s/d {u.hmAkhirMax ?? '-'} · {u.jumlahCatatan} catatan
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kode Unit</th>
                  <th className="py-3 px-4 font-semibold">Nama Unit Forklift</th>
                  <th className="py-3 px-4 font-semibold text-right">HM Awal – Akhir</th>
                  <th className="py-3 px-4 font-semibold text-right">Jam Jalan (Selisih HM)</th>
                  <th className="py-3 px-4 font-semibold text-right">Total Solar (Liter)</th>
                  <th className="py-3 px-4 font-semibold text-right">Konsumsi (L/Jam)</th>
                  <th className="py-3 px-4 font-semibold text-right">Standar Maks</th>
                  <th className="py-3 px-4 font-semibold">Evaluasi Pemakaian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {forkliftUnitSummary.map((u) => {
                  const pct =
                    u.standarMax > 0
                      ? Math.min(100, Math.round((u.rataKonsumsiPerJam / (u.standarMax * 1.4)) * 100))
                      : 0;
                  return (
                    <tr key={u.kodeUnit} className="hover:bg-emerald-50/30">
                      <td className="py-2.5 px-4 font-mono font-bold text-emerald-900">{u.kodeUnit}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{u.namaUnit}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {u.hmAwalMin !== null && u.hmAkhirMax !== null
                          ? `${u.hmAwalMin} – ${u.hmAkhirMax}`
                          : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {u.totalJamJalan.toLocaleString('id-ID')} jam
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-800">
                        {u.totalSolarLiter.toLocaleString('id-ID')} L
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        <span className={getEfficiencyTextClass(u.statusEfisiensi)}>
                          {u.rataKonsumsiPerJam.toLocaleString('id-ID')} L/jam
                        </span>
                        <div className="mt-1 h-1.5 w-24 ml-auto bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              u.statusEfisiensi === 'Boros'
                                ? 'bg-red-600'
                                : u.statusEfisiensi === 'Irit'
                                  ? 'bg-emerald-600'
                                  : 'bg-amber-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                        &le; {u.standarMax} L/jam
                      </td>
                      <td className="py-2.5 px-4">
                        {u.jumlahCatatan === 0 ? (
                          <span className="text-slate-400">Belum ada input</span>
                        ) : (
                          <span className={getEfficiencyTextClass(u.statusEfisiensi)}>
                            {u.statusEfisiensi === 'Boros'
                              ? 'Boros (Di atas standar)'
                              : u.statusEfisiensi === 'Irit'
                                ? 'Irit (Sangat efisien)'
                                : 'Normal (Sesuai standar)'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ringkasan Pemakaian Solar Genset */}
      {(unitTypeFilter === 'Semua' || unitTypeFilter === 'GENSET') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Laporan Pemakaian Solar Genset
              </h3>
              <p className="text-[11px] text-slate-500">
                Pemantauan jam jalan (selisih HM) dan konsumsi BBM solar unit genset gudang (Std &le; {DEFAULT_FUEL_STD_GENSET} L/Jam).
              </p>
            </div>
            <button
              type="button"
              onClick={() => openCreateModal('GENSET')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-emerald-900 hover:bg-emerald-50 whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              Input Solar Genset
            </button>
          </div>
          <div className="md:hidden divide-y divide-slate-100">
            {gensetUnitSummary.map((u) => (
              <div key={u.kodeUnit} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-emerald-900">{u.kodeUnit}</div>
                    <div className="text-xs font-semibold text-slate-900">{u.namaUnit}</div>
                  </div>
                  <span className={`text-xs ${getEfficiencyTextClass(u.statusEfisiensi)}`}>
                    {u.jumlahCatatan === 0 ? 'Belum Ada Data' : u.statusEfisiensi}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-lg p-2.5 font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 font-sans">Jam Jalan</div>
                    <div className="font-bold text-slate-900">{u.totalJamJalan} jam</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Solar</div>
                    <div className="font-bold text-amber-800">{u.totalSolarLiter} L</div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500 font-sans">Rata-rata</div>
                    <div className={getEfficiencyTextClass(u.statusEfisiensi)}>
                      {u.rataKonsumsiPerJam} L/jam
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kode Unit</th>
                  <th className="py-3 px-4 font-semibold">Nama Genset</th>
                  <th className="py-3 px-4 font-semibold text-right">HM Awal – Akhir</th>
                  <th className="py-3 px-4 font-semibold text-right">Jam Jalan (Selisih HM)</th>
                  <th className="py-3 px-4 font-semibold text-right">Solar Terpakai (Liter)</th>
                  <th className="py-3 px-4 font-semibold text-right">Konsumsi (L/Jam)</th>
                  <th className="py-3 px-4 font-semibold">Status Efisiensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gensetUnitSummary.map((u) => (
                  <tr key={u.kodeUnit} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono font-bold text-emerald-900">{u.kodeUnit}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{u.namaUnit}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {u.hmAwalMin !== null && u.hmAkhirMax !== null
                        ? `${u.hmAwalMin} – ${u.hmAkhirMax}`
                        : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {u.totalJamJalan.toLocaleString('id-ID')} jam
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-800">
                      {u.totalSolarLiter.toLocaleString('id-ID')} L
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <span className={getEfficiencyTextClass(u.statusEfisiensi)}>
                        {u.rataKonsumsiPerJam.toLocaleString('id-ID')} L/jam
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      {u.jumlahCatatan === 0 ? (
                        <span className="text-slate-400">Belum ada input</span>
                      ) : (
                        <span className={getEfficiencyTextClass(u.statusEfisiensi)}>
                          {u.statusEfisiensi}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tabel Detail Log Harian Solar & HM */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Riwayat Detail Pengisian &amp; HM Operasional
            </h3>
            <p className="text-[11px] text-slate-500">
              Setiap pengisian solar otomatis mengurangi saldo pada Kartu Stok Solar.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-emerald-800">
            {filteredLogs.length} catatan
          </span>
        </div>

        <div className="md:hidden divide-y divide-slate-100">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada catatan pemakaian solar pada filter saat ini.
            </div>
          ) : (
            filteredLogs.map((l) => (
              <div key={l.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {formatDateShort(l.tanggal)} · {l.unitType}
                    </div>
                    <div className="text-xs font-bold text-slate-900">
                      {l.kodeUnit} · {l.namaUnit}
                    </div>
                  </div>
                  <span className={`text-xs ${getEfficiencyTextClass(l.statusEfisiensi)}`}>
                    {l.statusEfisiensi}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-700 bg-slate-50 rounded-lg p-2.5 space-y-1">
                  <div>
                    HM: {l.hmAwal} &rarr; {l.hmAkhir} (<strong>{l.jamJalan} jam</strong>)
                  </div>
                  <div>
                    Solar: <strong>{l.solarLiter} L</strong> · Konsumsi: {l.konsumsiPerJam} L/jam
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600">
                  <span>Operator: {l.operator}</span>
                  <div className="flex items-center gap-1">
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
              </div>
            ))
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal</th>
                <th className="py-3 px-4 font-semibold">Unit</th>
                <th className="py-3 px-4 font-semibold text-right">HM Awal</th>
                <th className="py-3 px-4 font-semibold text-right">HM Akhir</th>
                <th className="py-3 px-4 font-semibold text-right">Jam Jalan</th>
                <th className="py-3 px-4 font-semibold text-right">Solar (L)</th>
                <th className="py-3 px-4 font-semibold text-right">L/Jam</th>
                <th className="py-3 px-4 font-semibold">Efisiensi</th>
                <th className="py-3 px-4 font-semibold">Operator &amp; Keterangan</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    Belum ada catatan pemakaian solar pada filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateShort(l.tanggal)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-bold text-emerald-900">{l.kodeUnit}</div>
                      <div className="text-[11px] text-slate-500">
                        {l.unitType} · {l.namaUnit}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {l.hmAwal.toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {l.hmAkhir.toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {l.jamJalan.toLocaleString('id-ID')} jam
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-amber-800">
                      {l.solarLiter.toLocaleString('id-ID')} L
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <span className={getEfficiencyTextClass(l.statusEfisiensi)}>
                        {l.konsumsiPerJam}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <span className={getEfficiencyTextClass(l.statusEfisiensi)}>
                        {l.statusEfisiensi}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{l.operator}</div>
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

      {/* Modal Input / Edit Solar & HM */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold">
                {editingLog ? 'Edit Catatan Solar & HM' : 'Catat Pemakaian Solar & HM'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-3.5 overflow-y-auto">
              {errorMsg && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Unit</label>
                  <select
                    value={unitType}
                    onChange={(e) => handleUnitTypeChange(e.target.value as 'FORKLIFT' | 'GENSET')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="FORKLIFT">Forklift</option>
                    <option value="GENSET">Genset</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Unit</label>
                  <select
                    value={assetId}
                    onChange={(e) => handleAssetChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                    required
                  >
                    {selectableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.kodeUnit} — {a.namaUnit}
                      </option>
                    ))}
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Operator</label>
                  <input
                    type="text"
                    value={operator}
                    onChange={(e) => setOperator(e.target.value)}
                    placeholder="Nama operator / teknisi"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">HM Awal</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={hmAwal}
                    onChange={(e) => setHmAwal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">HM Akhir</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={hmAkhir}
                    onChange={(e) => setHmAkhir(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Solar (Liter)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={solarLiter}
                    onChange={(e) => setSolarLiter(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
              </div>

              {/* Pratinjau Hitungan Jam Jalan & Efisiensi */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-slate-500">Selisih HM (Jam Jalan)</div>
                  <div className="font-bold text-slate-900">{liveMetrics.jamJalan} jam</div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">Konsumsi BBM</div>
                  <div className="font-bold text-slate-900">{liveMetrics.konsumsiPerJam} L/jam</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-sans text-slate-500">Status Efisiensi</div>
                  <div className={getEfficiencyTextClass(liveMetrics.statusEfisiensi)}>
                    {liveMetrics.statusEfisiensi}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Standar Maks Normal (L/Jam)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.5"
                    value={standarMax}
                    onChange={(e) => setStandarMax(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
                  <input
                    type="text"
                    value={keterangan}
                    onChange={(e) => setKeterangan(e.target.value)}
                    placeholder="Area kerja / catatan kondisi..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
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
                  {saving ? 'Menyimpan...' : 'Simpan & Potong Stok Solar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
