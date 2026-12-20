import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardEdit,
  Download,
  Eye,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { exportExcelWorkbook } from '../lib/excelExport';
import {
  buildAutoKpiMetrics,
  buildEmployeeRecapRows,
  clampScore,
  computeWeightedKpiScore,
  formatFullDateId,
  formatShortDateId,
  getKpiPredicate,
  getRecapRange,
  getTodayIsoDate,
  isDailyPeriode,
  KpiEmployeeRecapRow,
  KpiRecapMode,
  shiftIsoDate,
  shiftRecapAnchor,
  sortKpiEmployees,
} from '../lib/kpiUtils';
import {
  removeKpiEmployee,
  removeKpiEvaluation,
  saveKpiEmployee,
  saveKpiEvaluation,
  saveKpiEvaluationBatch,
  WmsDataset,
} from '../services/wmsService';
import {
  KPI_POSITION_LIST,
  KPI_POSITION_META,
  KpiEmployee,
  KpiEvaluation,
  KpiMetricScore,
  KpiPosition,
  KpiPredicate,
} from '../types/wms';

interface KpiViewProps {
  data: WmsDataset;
  canManage: boolean;
  evaluatorLabel: string;
  onReload: (forceRefresh?: boolean) => Promise<void>;
  mode?: 'operasional' | 'rekap';
}

const POSITION_ORDER_MAP: Record<KpiPosition, number> = {
  WAKIL_KEPALA: KPI_POSITION_META.WAKIL_KEPALA.order,
  ADMIN_GUDANG: KPI_POSITION_META.ADMIN_GUDANG.order,
  ADMIN_TIMBANGAN: KPI_POSITION_META.ADMIN_TIMBANGAN.order,
  CHECKER: KPI_POSITION_META.CHECKER.order,
  FORKLIFT: KPI_POSITION_META.FORKLIFT.order,
  SATPAM: KPI_POSITION_META.SATPAM.order,
  OB: KPI_POSITION_META.OB.order,
};

function getPredicateStyle(predicate: KpiPredicate | 'Belum Dinilai'): string {
  switch (predicate) {
    case 'Sangat Baik':
      return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    case 'Baik':
      return 'bg-sky-100 text-sky-900 border-sky-200';
    case 'Cukup':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'Perlu Pembinaan':
      return 'bg-red-100 text-red-900 border-red-200';
    case 'Belum Dinilai':
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function getScoreBarColor(score: number): string {
  if (score >= 90) return 'bg-emerald-600';
  if (score >= 80) return 'bg-sky-600';
  if (score >= 70) return 'bg-amber-500';
  return 'bg-red-600';
}

type DeductionKind = 'ringan' | 'sedang' | 'berat';

interface DeductionCounts {
  ringan: number;
  sedang: number;
  berat: number;
}

const DEDUCTION_POINTS: Record<DeductionKind, number> = {
  ringan: 5,
  sedang: 10,
  berat: 20,
};

function parseDeductionFromNote(raw?: string): { counts: DeductionCounts; cleanNote: string } {
  const text = (raw || '').trim();
  const match = text.match(/^Potongan:\s*([^|]+)(?:\|\s*(.*))?$/i);
  if (!match) {
    return { counts: { ringan: 0, sedang: 0, berat: 0 }, cleanNote: text };
  }
  const summary = match[1];
  const r = summary.match(/(\d+)\s*Ringan/i);
  const s = summary.match(/(\d+)\s*Sedang/i);
  const b = summary.match(/(\d+)\s*Berat/i);
  return {
    counts: {
      ringan: r ? Number(r[1]) : 0,
      sedang: s ? Number(s[1]) : 0,
      berat: b ? Number(b[1]) : 0,
    },
    cleanNote: (match[2] || '').trim(),
  };
}

function buildNoteWithDeduction(counts: DeductionCounts, cleanNote: string): string {
  const parts: string[] = [];
  if (counts.ringan > 0) parts.push(`${counts.ringan} Ringan (-${counts.ringan * 5})`);
  if (counts.sedang > 0) parts.push(`${counts.sedang} Sedang (-${counts.sedang * 10})`);
  if (counts.berat > 0) parts.push(`${counts.berat} Berat (-${counts.berat * 20})`);
  const note = cleanNote.trim();
  if (parts.length === 0) return note;
  const prefix = `Potongan: ${parts.join(', ')}`;
  return note ? `${prefix} | ${note}` : prefix;
}

interface DailyRow {
  employee: KpiEmployee;
  saved: KpiEvaluation | null;
  metrik: KpiMetricScore[];
  skorAkhir: number;
  predikat: KpiPredicate;
  isSaved: boolean;
}

export const KpiView: React.FC<KpiViewProps> = ({
  data,
  canManage,
  evaluatorLabel,
  onReload,
  mode = 'operasional',
}) => {
  const isRecapOnly = mode === 'rekap';
  const [activeTab, setActiveTab] = useState<'harian' | 'rekap' | 'personel'>(
    isRecapOnly ? 'rekap' : 'harian',
  );
  const currentTab: 'harian' | 'rekap' | 'personel' = isRecapOnly
    ? 'rekap'
    : activeTab === 'rekap'
      ? 'harian'
      : activeTab;
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate);
  const [recapMode, setRecapMode] = useState<KpiRecapMode>('mingguan');
  const [recapAnchorDate, setRecapAnchorDate] = useState<string>(getTodayIsoDate);
  const [positionFilter, setPositionFilter] = useState<'ALL' | KpiPosition>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modal Penilaian Harian KPI
  const [evalModalEmployee, setEvalModalEmployee] = useState<KpiEmployee | null>(null);
  const [evalModalDate, setEvalModalDate] = useState<string>(getTodayIsoDate);
  const [evalMetrics, setEvalMetrics] = useState<KpiMetricScore[]>([]);
  const [evalNote, setEvalNote] = useState('');
  const [evalExistingId, setEvalExistingId] = useState<string | undefined>(undefined);
  const [savingEval, setSavingEval] = useState(false);

  // Modal Rincian Rekap Karyawan
  const [recapDetailRow, setRecapDetailRow] = useState<KpiEmployeeRecapRow | null>(null);

  // Modal Tambah/Edit Personel
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [empEditing, setEmpEditing] = useState<KpiEmployee | null>(null);
  const [empNama, setEmpNama] = useState('');
  const [empPosisi, setEmpPosisi] = useState<KpiPosition>('CHECKER');
  const [empAlias, setEmpAlias] = useState('');
  const [empAktif, setEmpAktif] = useState(true);
  const [empUrutan, setEmpUrutan] = useState(1);
  const [savingEmp, setSavingEmp] = useState(false);

  // Konfirmasi hapus inline
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState<string | null>(null);
  const [confirmDeleteEvalId, setConfirmDeleteEvalId] = useState<string | null>(null);

  const employees = useMemo(
    () => sortKpiEmployees(data.kpiEmployees || [], POSITION_ORDER_MAP),
    [data.kpiEmployees],
  );

  const activeEmployees = useMemo(() => employees.filter((e) => e.aktif), [employees]);

  const dailyEvalMap = useMemo(() => {
    const map = new Map<string, KpiEvaluation>();
    for (const ev of data.kpiEvaluations || []) {
      if (ev.periode === selectedDate) {
        map.set(ev.employeeId, ev);
      }
    }
    return map;
  }, [data.kpiEvaluations, selectedDate]);

  const dailyRows: DailyRow[] = useMemo(() => {
    return activeEmployees.map((employee) => {
      const saved = dailyEvalMap.get(employee.id) || null;
      if (saved) {
        const skorAkhir = computeWeightedKpiScore(saved.metrik);
        return {
          employee,
          saved,
          metrik: saved.metrik,
          skorAkhir,
          predikat: getKpiPredicate(skorAkhir),
          isSaved: true,
        };
      }
      const autoMetrics = buildAutoKpiMetrics(employee, selectedDate, data);
      const skorAkhir = computeWeightedKpiScore(autoMetrics);
      return {
        employee,
        saved: null,
        metrik: autoMetrics,
        skorAkhir,
        predikat: getKpiPredicate(skorAkhir),
        isSaved: false,
      };
    });
  }, [activeEmployees, dailyEvalMap, selectedDate, data]);

  const recapRange = useMemo(
    () => getRecapRange(recapMode, recapAnchorDate),
    [recapMode, recapAnchorDate],
  );

  const recapRows = useMemo(
    () => buildEmployeeRecapRows(activeEmployees, data.kpiEvaluations || [], recapRange),
    [activeEmployees, data.kpiEvaluations, recapRange],
  );

  const filteredDailyRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dailyRows.filter((row) => {
      if (positionFilter !== 'ALL' && row.employee.posisi !== positionFilter) return false;
      if (!q) return true;
      const posLabel = KPI_POSITION_META[row.employee.posisi].label.toLowerCase();
      return (
        row.employee.nama.toLowerCase().includes(q) ||
        posLabel.includes(q) ||
        (row.employee.aliasPencocokan || '').toLowerCase().includes(q)
      );
    });
  }, [dailyRows, positionFilter, searchQuery]);

  const filteredRecapRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recapRows.filter((row) => {
      if (positionFilter !== 'ALL' && row.employee.posisi !== positionFilter) return false;
      if (!q) return true;
      const posLabel = KPI_POSITION_META[row.employee.posisi].label.toLowerCase();
      return (
        row.employee.nama.toLowerCase().includes(q) ||
        posLabel.includes(q) ||
        (row.employee.aliasPencocokan || '').toLowerCase().includes(q)
      );
    });
  }, [recapRows, positionFilter, searchQuery]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (positionFilter !== 'ALL' && emp.posisi !== positionFilter) return false;
      if (!q) return true;
      const posLabel = KPI_POSITION_META[emp.posisi].label.toLowerCase();
      return (
        emp.nama.toLowerCase().includes(q) ||
        posLabel.includes(q) ||
        (emp.aliasPencocokan || '').toLowerCase().includes(q)
      );
    });
  }, [employees, positionFilter, searchQuery]);

  const positionCounts = useMemo(() => {
    const map: Record<KpiPosition, number> = {
      WAKIL_KEPALA: 0,
      ADMIN_GUDANG: 0,
      ADMIN_TIMBANGAN: 0,
      CHECKER: 0,
      FORKLIFT: 0,
      SATPAM: 0,
      OB: 0,
    };
    for (const emp of activeEmployees) {
      map[emp.posisi] = (map[emp.posisi] || 0) + 1;
    }
    return map;
  }, [activeEmployees]);

  const dailySummary = useMemo(() => {
    const total = dailyRows.length;
    const savedCount = dailyRows.filter((r) => r.isSaved).length;
    const avgScore =
      total > 0
        ? Math.round((dailyRows.reduce((s, r) => s + r.skorAkhir, 0) / total) * 10) / 10
        : 0;
    const dist = {
      sangatBaik: dailyRows.filter((r) => r.predikat === 'Sangat Baik').length,
      baik: dailyRows.filter((r) => r.predikat === 'Baik').length,
      cukup: dailyRows.filter((r) => r.predikat === 'Cukup').length,
      pembinaan: dailyRows.filter((r) => r.predikat === 'Perlu Pembinaan').length,
    };
    return { total, savedCount, avgScore, dist };
  }, [dailyRows]);

  const recapSummary = useMemo(() => {
    const total = recapRows.length;
    const assessedRows = recapRows.filter((r) => r.avgScore !== null);
    const totalDailyLogs = recapRows.reduce((s, r) => s + r.evaluatedDays, 0);
    const maxPossibleLogs = total * recapRange.totalDays;
    const avgScore =
      assessedRows.length > 0
        ? Math.round(
            (assessedRows.reduce((s, r) => s + (r.avgScore ?? 0), 0) / assessedRows.length) * 10,
          ) / 10
        : null;
    const uniqueDates = new Set<string>();
    for (const r of recapRows) {
      for (const d of r.dailyLogs) uniqueDates.add(d.periode);
    }
    const dist = {
      sangatBaik: recapRows.filter((r) => r.predikat === 'Sangat Baik').length,
      baik: recapRows.filter((r) => r.predikat === 'Baik').length,
      cukup: recapRows.filter((r) => r.predikat === 'Cukup').length,
      pembinaan: recapRows.filter((r) => r.predikat === 'Perlu Pembinaan').length,
      belumDinilai: recapRows.filter((r) => r.predikat === 'Belum Dinilai').length,
    };
    return {
      total,
      assessedCount: assessedRows.length,
      totalDailyLogs,
      maxPossibleLogs,
      filledDays: uniqueDates.size,
      avgScore,
      dist,
    };
  }, [recapRows, recapRange.totalDays]);

  const dailyPositionSummary = useMemo(() => {
    return KPI_POSITION_LIST.map((pos) => {
      const posRows = dailyRows.filter((r) => r.employee.posisi === pos);
      const avg =
        posRows.length > 0
          ? Math.round((posRows.reduce((s, r) => s + r.skorAkhir, 0) / posRows.length) * 10) / 10
          : 0;
      const saved = posRows.filter((r) => r.isSaved).length;
      return {
        posisi: pos,
        label: KPI_POSITION_META[pos].label,
        count: posRows.length,
        saved,
        avg,
      };
    });
  }, [dailyRows]);

  const recapPositionSummary = useMemo(() => {
    return KPI_POSITION_LIST.map((pos) => {
      const posRows = recapRows.filter((r) => r.employee.posisi === pos);
      const assessed = posRows.filter((r) => r.avgScore !== null);
      const avg =
        assessed.length > 0
          ? Math.round((assessed.reduce((s, r) => s + (r.avgScore ?? 0), 0) / assessed.length) * 10) /
            10
          : null;
      return {
        posisi: pos,
        label: KPI_POSITION_META[pos].label,
        count: posRows.length,
        assessedCount: assessed.length,
        avg,
      };
    });
  }, [recapRows]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const openEvalModalForDate = (employee: KpiEmployee, dateStr: string, existing?: KpiEvaluation | null) => {
    const saved =
      existing ??
      (data.kpiEvaluations || []).find(
        (ev) => ev.periode === dateStr && ev.employeeId === employee.id,
      ) ??
      null;
    setEvalModalEmployee(employee);
    setEvalModalDate(dateStr);
    setEvalExistingId(saved?.id);
    setEvalMetrics(
      saved
        ? saved.metrik.map((m) => ({ ...m }))
        : buildAutoKpiMetrics(employee, dateStr, data),
    );
    setEvalNote(saved?.catatanUmum || '');
    setConfirmDeleteEvalId(null);
  };

  const closeEvalModal = () => {
    setEvalModalEmployee(null);
    setEvalMetrics([]);
    setEvalNote('');
    setEvalExistingId(undefined);
    setConfirmDeleteEvalId(null);
  };

  const handleRecalcAuto = () => {
    if (!evalModalEmployee) return;
    const freshAuto = buildAutoKpiMetrics(evalModalEmployee, evalModalDate, data);
    setEvalMetrics((prev) =>
      freshAuto.map((fm) => {
        const old = prev.find((p) => p.id === fm.id);
        return {
          ...fm,
          skor: fm.otomatis ? fm.skor : old ? old.skor : fm.skor,
          catatan: old?.catatan || '',
        };
      }),
    );
    showToast('ok', `Indikator otomatis dihitung ulang dari data operasional tanggal ${formatShortDateId(evalModalDate)}.`);
  };

  const applyQuickDeduction = (metricId: string, kind: DeductionKind) => {
    setEvalMetrics((prev) =>
      prev.map((item) => {
        if (item.id !== metricId) return item;
        const { counts, cleanNote } = parseDeductionFromNote(item.catatan);
        const nextCounts: DeductionCounts = {
          ...counts,
          [kind]: counts[kind] + 1,
        };
        return {
          ...item,
          skor: clampScore(item.skor - DEDUCTION_POINTS[kind]),
          catatan: buildNoteWithDeduction(nextCounts, cleanNote),
        };
      }),
    );
  };

  const applyQuickBonus = (metricId: string, delta = 5) => {
    setEvalMetrics((prev) =>
      prev.map((item) =>
        item.id === metricId ? { ...item, skor: clampScore(item.skor + delta) } : item,
      ),
    );
  };

  const setMetricPerfect = (metricId: string) => {
    setEvalMetrics((prev) =>
      prev.map((item) => {
        if (item.id !== metricId) return item;
        const { cleanNote } = parseDeductionFromNote(item.catatan);
        return {
          ...item,
          skor: 100,
          catatan: cleanNote,
        };
      }),
    );
  };

  const resetMetricDeductions = (metricId: string) => {
    setEvalMetrics((prev) =>
      prev.map((item) => {
        if (item.id !== metricId) return item;
        const { counts, cleanNote } = parseDeductionFromNote(item.catatan);
        const refund = counts.ringan * 5 + counts.sedang * 10 + counts.berat * 20;
        return {
          ...item,
          skor: clampScore(item.skor + refund),
          catatan: cleanNote,
        };
      }),
    );
  };

  const setAllManualPerfect = () => {
    setEvalMetrics((prev) =>
      prev.map((item) => {
        if (item.otomatis) return item;
        const { cleanNote } = parseDeductionFromNote(item.catatan);
        return {
          ...item,
          skor: 100,
          catatan: cleanNote,
        };
      }),
    );
  };

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalModalEmployee || !canManage) return;
    setSavingEval(true);
    try {
      await saveKpiEvaluation({
        id: evalExistingId,
        periode: evalModalDate,
        employeeId: evalModalEmployee.id,
        metrik: evalMetrics.map((m) => ({
          ...m,
          skor: clampScore(m.skor),
        })),
        catatanUmum: evalNote.trim(),
      });
      await onReload(true);
      closeEvalModal();
      showToast(
        'ok',
        `KPI harian ${evalModalEmployee.nama} (${formatShortDateId(evalModalDate)}) berhasil disimpan.`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menyimpan penilaian KPI harian.');
    } finally {
      setSavingEval(false);
    }
  };

  const handleDeleteEvaluation = async (evalId: string) => {
    if (!canManage) return;
    setSavingEval(true);
    try {
      await removeKpiEvaluation(evalId);
      await onReload(true);
      closeEvalModal();
      showToast('ok', 'Penilaian harian tersimpan dihapus dan kembali ke draft otomatis.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menghapus penilaian KPI.');
    } finally {
      setSavingEval(false);
    }
  };

  const handleSaveAllDailyDrafts = async () => {
    if (!canManage) return;
    const drafts = dailyRows.filter((r) => !r.isSaved);
    if (drafts.length === 0) {
      showToast('ok', `Seluruh personel pada ${formatShortDateId(selectedDate)} sudah tersimpan.`);
      return;
    }
    setBusy(true);
    try {
      await saveKpiEvaluationBatch(
        drafts.map((d) => ({
          periode: selectedDate,
          employeeId: d.employee.id,
          metrik: d.metrik,
          catatanUmum: 'Disimpan dari perhitungan draft otomatis harian WMS.',
        })),
      );
      await onReload(true);
      showToast(
        'ok',
        `${drafts.length} penilaian harian (${formatShortDateId(selectedDate)}) berhasil disimpan.`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menyimpan draft KPI harian.');
    } finally {
      setBusy(false);
    }
  };

  const openAddEmployeeModal = () => {
    setEmpEditing(null);
    setEmpNama('');
    setEmpPosisi(positionFilter !== 'ALL' ? positionFilter : 'CHECKER');
    setEmpAlias('');
    setEmpAktif(true);
    setEmpUrutan(employees.length + 1);
    setEmpModalOpen(true);
  };

  const openEditEmployeeModal = (emp: KpiEmployee) => {
    setEmpEditing(emp);
    setEmpNama(emp.nama);
    setEmpPosisi(emp.posisi);
    setEmpAlias(emp.aliasPencocokan || '');
    setEmpAktif(emp.aktif);
    setEmpUrutan(emp.urutan || 1);
    setEmpModalOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (!empNama.trim()) {
      showToast('err', 'Nama personel wajib diisi.');
      return;
    }
    setSavingEmp(true);
    try {
      await saveKpiEmployee(
        {
          nama: empNama.trim(),
          posisi: empPosisi,
          aliasPencocokan: empAlias.trim(),
          aktif: empAktif,
          urutan: empUrutan,
        },
        empEditing?.id,
      );
      await onReload(true);
      setEmpModalOpen(false);
      showToast('ok', `Data personel ${empNama.trim()} berhasil disimpan.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menyimpan data personel.');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleDeleteEmployee = async (id: string) => {
    if (!canManage) return;
    setBusy(true);
    try {
      await removeKpiEmployee(id);
      await onReload(true);
      setConfirmDeleteEmpId(null);
      showToast('ok', 'Data personel KPI berhasil dihapus.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menghapus personel KPI.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportDailyExcel = async () => {
    setBusy(true);
    try {
      const dateLabel = formatFullDateId(selectedDate);
      const summaryRows: Array<Array<string | number>> = dailyRows.map((r, idx) => [
        idx + 1,
        selectedDate,
        r.employee.nama,
        KPI_POSITION_META[r.employee.posisi].label,
        r.skorAkhir,
        r.predikat,
        r.isSaved ? 'Tersimpan' : 'Draft Otomatis',
        r.saved?.dinilaiOleh || '-',
        r.saved?.catatanUmum || '-',
      ]);

      const detailRows: Array<Array<string | number>> = [];
      for (const r of dailyRows) {
        for (const m of r.metrik) {
          detailRows.push([
            selectedDate,
            r.employee.nama,
            KPI_POSITION_META[r.employee.posisi].label,
            m.label,
            m.otomatis ? 'Otomatis' : 'Manual',
            m.bobot,
            m.skor,
            Math.round((m.skor * m.bobot) / 10) / 10,
            m.infoAktual || '-',
            m.catatan || '-',
          ]);
        }
      }

      await exportExcelWorkbook(`KPI_Harian_${selectedDate}.xlsx`, [
        {
          sheetName: 'KPI Harian',
          title: `KPI Harian Karyawan Gudang — ${dateLabel}`,
          subtitle: `Tanggal: ${selectedDate} · Total Personel: ${dailyRows.length} · Rata-rata Skor: ${dailySummary.avgScore}`,
          tableName: 'KpiHarian',
          columns: [
            { header: 'No', width: 6, align: 'center' },
            { header: 'Tanggal', width: 13, align: 'center' },
            { header: 'Nama Personel', width: 28, align: 'left' },
            { header: 'Posisi', width: 24, align: 'left' },
            { header: 'Skor Akhir', width: 12, align: 'right', numFmt: '0.0' },
            { header: 'Predikat', width: 18, align: 'center' },
            { header: 'Status', width: 16, align: 'center' },
            { header: 'Dinilai Oleh', width: 18, align: 'left' },
            { header: 'Catatan Umum', width: 34, align: 'left' },
          ],
          rows: summaryRows,
        },
        {
          sheetName: 'Detail Indikator',
          title: `Detail Indikator KPI Harian — ${dateLabel}`,
          subtitle: 'Rincian bobot, sumber perhitungan otomatis/manual, dan catatan per indikator.',
          tableName: 'DetailKpiHarian',
          columns: [
            { header: 'Tanggal', width: 13, align: 'center' },
            { header: 'Nama Personel', width: 26, align: 'left' },
            { header: 'Posisi', width: 22, align: 'left' },
            { header: 'Indikator KPI', width: 34, align: 'left' },
            { header: 'Sumber', width: 12, align: 'center' },
            { header: 'Bobot (%)', width: 11, align: 'right', numFmt: '0' },
            { header: 'Skor (0-100)', width: 13, align: 'right', numFmt: '0' },
            { header: 'Kontribusi', width: 12, align: 'right', numFmt: '0.0' },
            { header: 'Data Aktual WMS', width: 34, align: 'left' },
            { header: 'Catatan', width: 26, align: 'left' },
          ],
          rows: detailRows,
        },
      ]);
      showToast('ok', `File KPI_Harian_${selectedDate}.xlsx berhasil diunduh.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengekspor KPI harian.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportRecapExcel = async () => {
    setBusy(true);
    try {
      const summaryRows: Array<Array<string | number>> = recapRows.map((r, idx) => [
        idx + 1,
        r.employee.nama,
        KPI_POSITION_META[r.employee.posisi].label,
        `${r.evaluatedDays} / ${recapRange.totalDays} hari`,
        r.avgScore !== null ? r.avgScore : '-',
        r.minScore !== null ? r.minScore : '-',
        r.maxScore !== null ? r.maxScore : '-',
        r.predikat,
      ]);

      const dailyLogRows: Array<Array<string | number>> = [];
      for (const r of recapRows) {
        for (const d of r.dailyLogs) {
          const score = computeWeightedKpiScore(d.metrik);
          dailyLogRows.push([
            d.periode,
            r.employee.nama,
            KPI_POSITION_META[r.employee.posisi].label,
            score,
            getKpiPredicate(score),
            d.dinilaiOleh || '-',
            d.catatanUmum || '-',
          ]);
        }
      }
      dailyLogRows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));

      const metricAvgRows: Array<Array<string | number>> = [];
      for (const r of recapRows) {
        for (const m of r.metricAverages) {
          metricAvgRows.push([
            r.employee.nama,
            KPI_POSITION_META[r.employee.posisi].label,
            m.label,
            m.bobot,
            m.avgSkor,
            m.count,
          ]);
        }
      }

      const filename = `Rekap_KPI_${recapRange.fileTag}.xlsx`;
      await exportExcelWorkbook(filename, [
        {
          sheetName: `Rekap ${recapRange.modeLabel}`,
          title: `Rekap KPI ${recapRange.modeLabel} — ${recapRange.label}`,
          subtitle: `Rentang: ${recapRange.startDate} s.d. ${recapRange.endDate} · Rata-rata Tim: ${
            recapSummary.avgScore !== null ? recapSummary.avgScore.toFixed(1) : '-'
          } · Input Harian Terisi: ${recapSummary.totalDailyLogs}`,
          tableName: 'RekapKpiPeriode',
          columns: [
            { header: 'No', width: 6, align: 'center' },
            { header: 'Nama Personel', width: 28, align: 'left' },
            { header: 'Posisi', width: 24, align: 'left' },
            { header: 'Hari Dinilai', width: 16, align: 'center' },
            { header: 'Rata-rata Skor', width: 15, align: 'right', numFmt: '0.0' },
            { header: 'Skor Terendah', width: 14, align: 'right', numFmt: '0' },
            { header: 'Skor Tertinggi', width: 14, align: 'right', numFmt: '0' },
            { header: 'Predikat Rekap', width: 18, align: 'center' },
          ],
          rows: summaryRows,
        },
        {
          sheetName: 'Rincian Harian',
          title: `Rincian Penilaian Harian — ${recapRange.label}`,
          subtitle: 'Seluruh catatan KPI harian tersimpan yang membentuk angka rekap periode ini.',
          tableName: 'RincianHarianKpi',
          columns: [
            { header: 'Tanggal', width: 13, align: 'center' },
            { header: 'Nama Personel', width: 26, align: 'left' },
            { header: 'Posisi', width: 22, align: 'left' },
            { header: 'Skor Harian', width: 13, align: 'right', numFmt: '0.0' },
            { header: 'Predikat', width: 18, align: 'center' },
            { header: 'Dinilai Oleh', width: 18, align: 'left' },
            { header: 'Catatan Umum', width: 34, align: 'left' },
          ],
          rows: dailyLogRows,
        },
        {
          sheetName: 'Rata-rata Indikator',
          title: `Rata-rata Skor per Indikator — ${recapRange.label}`,
          subtitle: 'Akumulasi rata-rata setiap indikator dari penilaian harian dalam periode ini.',
          tableName: 'AvgIndikatorKpi',
          columns: [
            { header: 'Nama Personel', width: 26, align: 'left' },
            { header: 'Posisi', width: 22, align: 'left' },
            { header: 'Indikator KPI', width: 34, align: 'left' },
            { header: 'Bobot (%)', width: 11, align: 'right', numFmt: '0' },
            { header: 'Rata-rata Skor', width: 15, align: 'right', numFmt: '0.0' },
            { header: 'Jumlah Hari', width: 12, align: 'center' },
          ],
          rows: metricAvgRows,
        },
      ]);
      showToast('ok', `File ${filename} berhasil diunduh.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengekspor rekap KPI ke Excel.');
    } finally {
      setBusy(false);
    }
  };

  const modalWeightedScore = computeWeightedKpiScore(evalMetrics);
  const modalPredicate = getKpiPredicate(modalWeightedScore);
  const dailyDraftCount = dailyRows.filter((r) => !r.isSaved).length;
  const legacyMonthlyCount = useMemo(
    () => (data.kpiEvaluations || []).filter((ev) => !isDailyPeriode(ev.periode)).length,
    [data.kpiEvaluations],
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current/70 hover:text-current"
            aria-label="Tutup notifikasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs & Primary Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!isRecapOnly && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('harian')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                  currentTab === 'harian'
                    ? 'bg-[#0F3D24] text-amber-300'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                Input Harian
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('personel')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                  currentTab === 'personel'
                    ? 'bg-[#0F3D24] text-amber-300'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Personel ({employees.length})
              </button>
            </div>
          )}

          {currentTab === 'harian' && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftIsoDate(d, -1))}
                className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                title="Hari sebelumnya"
                aria-label="Hari sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
              />
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftIsoDate(d, 1))}
                className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                title="Hari berikutnya"
                aria-label="Hari berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(getTodayIsoDate())}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                Hari Ini
              </button>
            </div>
          )}

          {currentTab === 'rekap' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                {([
                  { id: 'mingguan', label: 'Mingguan' },
                  { id: 'dua-mingguan', label: '2 Mingguan' },
                  { id: 'bulanan', label: 'Bulanan' },
                ] as Array<{ id: KpiRecapMode; label: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecapMode(opt.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      recapMode === opt.id
                        ? 'bg-amber-400 text-[#0F3D24]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRecapAnchorDate((d) => shiftRecapAnchor(recapMode, d, -1))}
                  className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                  title="Periode sebelumnya"
                  aria-label="Periode sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 whitespace-nowrap">
                  {recapRange.label}
                </span>
                <button
                  type="button"
                  onClick={() => setRecapAnchorDate((d) => shiftRecapAnchor(recapMode, d, 1))}
                  className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                  title="Periode berikutnya"
                  aria-label="Periode berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && currentTab === 'harian' && dailyDraftCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveAllDailyDrafts()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Simpan Semua Draft ({dailyDraftCount})
            </button>
          )}
          {isRecapOnly && (
            <>
              <button
                type="button"
                disabled={busy || dailyRows.length === 0}
                onClick={() => void handleExportDailyExcel()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Export Harian
              </button>
              <button
                type="button"
                disabled={busy || recapRows.length === 0}
                onClick={() => void handleExportRecapExcel()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Export Rekap {recapRange.modeLabel}
              </button>
            </>
          )}
          {canManage && currentTab === 'personel' && (
            <button
              type="button"
              onClick={openAddEmployeeModal}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Personel
            </button>
          )}
        </div>
      </div>

      {!isRecapOnly && (
        <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
          Rekap KPI (Mingguan, 2 Mingguan, Bulanan) dan tombol Export Excel tersedia terpusat di menu{' '}
          <span className="font-semibold text-[#0F3D24]">Laporan &amp; Rekap</span>.
        </div>
      )}

      {/* TAB 1: INPUT HARIAN */}
      {currentTab === 'harian' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Personel Aktif
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[#0F3D24] tabular-nums">
                {dailySummary.total}
                <span className="text-xs font-medium text-slate-500 ml-1.5">orang</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 truncate">
                {formatFullDateId(selectedDate)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Rata-rata Harian
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {dailySummary.avgScore.toFixed(1)}
                <span className="text-xs font-medium text-slate-500 ml-1">/ 100</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-medium">
                Predikat: {getKpiPredicate(dailySummary.avgScore)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Tersimpan Hari Ini
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-800 tabular-nums">
                {dailySummary.savedCount}
                <span className="text-sm font-medium text-slate-500 ml-1">
                  / {dailySummary.total}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {dailySummary.total - dailySummary.savedCount > 0
                  ? `${dailySummary.total - dailySummary.savedCount} masih draft otomatis`
                  : 'Semua sudah tersimpan'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Sebaran Predikat
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-emerald-800 font-medium">Sangat Baik</span>
                  <span className="font-bold text-emerald-900">{dailySummary.dist.sangatBaik}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sky-800 font-medium">Baik</span>
                  <span className="font-bold text-sky-900">{dailySummary.dist.baik}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-amber-800 font-medium">Cukup</span>
                  <span className="font-bold text-amber-900">{dailySummary.dist.cukup}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-red-800 font-medium">Pembinaan</span>
                  <span className="font-bold text-red-900">{dailySummary.dist.pembinaan}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                Rata-rata per Posisi — {formatShortDateId(selectedDate)}
              </h3>
              {!canManage && (
                <span className="text-[11px] font-medium text-slate-500">
                  Mode lihat saja (perubahan oleh Kepala / Wakil Kepala)
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
              {dailyPositionSummary.map((ps) => {
                const selected = positionFilter === ps.posisi;
                return (
                  <button
                    key={ps.posisi}
                    type="button"
                    onClick={() => setPositionFilter(selected ? 'ALL' : ps.posisi)}
                    className={`text-left rounded-lg border p-2.5 transition-colors ${
                      selected
                        ? 'border-[#0F3D24] bg-emerald-50 ring-1 ring-[#0F3D24]'
                        : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-slate-700 truncate">
                      {ps.label}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                      <span className="text-lg font-bold text-[#0F3D24]">{ps.avg.toFixed(1)}</span>
                      <span className="text-[10px] font-medium text-slate-500">
                        {ps.saved}/{ps.count} simpan
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${getScoreBarColor(ps.avg)}`}
                        style={{ width: `${Math.min(100, Math.max(0, ps.avg))}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* TAB 2: REKAP PERIODE */}
      {currentTab === 'rekap' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Periode Rekap ({recapRange.modeLabel})
              </div>
              <div className="mt-1.5 text-lg font-bold text-[#0F3D24] tabular-nums">
                {recapSummary.filledDays}
                <span className="text-xs font-medium text-slate-500 ml-1">
                  / {recapRange.totalDays} hari terisi
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 truncate">{recapRange.label}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Rata-rata Rekap Tim
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {recapSummary.avgScore !== null ? recapSummary.avgScore.toFixed(1) : '-'}
                {recapSummary.avgScore !== null && (
                  <span className="text-xs font-medium text-slate-500 ml-1">/ 100</span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-medium">
                {recapSummary.avgScore !== null
                  ? `Predikat: ${getKpiPredicate(recapSummary.avgScore)}`
                  : 'Belum ada input harian tersimpan'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Total Catatan Harian
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-800 tabular-nums">
                {recapSummary.totalDailyLogs}
                <span className="text-xs font-medium text-slate-500 ml-1">
                  / {recapSummary.maxPossibleLogs}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {recapSummary.assessedCount}/{recapSummary.total} personel punya nilai harian
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                Sebaran Predikat Rekap
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-emerald-800 font-medium">Sangat Baik</span>
                  <span className="font-bold text-emerald-900">{recapSummary.dist.sangatBaik}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sky-800 font-medium">Baik</span>
                  <span className="font-bold text-sky-900">{recapSummary.dist.baik}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-amber-800 font-medium">Cukup</span>
                  <span className="font-bold text-amber-900">{recapSummary.dist.cukup}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-red-800 font-medium">Pembinaan</span>
                  <span className="font-bold text-red-900">{recapSummary.dist.pembinaan}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                Rekap Rata-rata per Posisi — {recapRange.modeLabel}
              </h3>
              <span className="text-[11px] text-slate-500">
                Dihitung otomatis dari penilaian harian yang sudah disimpan pada rentang tanggal ini.
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
              {recapPositionSummary.map((ps) => {
                const selected = positionFilter === ps.posisi;
                return (
                  <button
                    key={ps.posisi}
                    type="button"
                    onClick={() => setPositionFilter(selected ? 'ALL' : ps.posisi)}
                    className={`text-left rounded-lg border p-2.5 transition-colors ${
                      selected
                        ? 'border-[#0F3D24] bg-emerald-50 ring-1 ring-[#0F3D24]'
                        : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-slate-700 truncate">
                      {ps.label}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                      <span className="text-lg font-bold text-[#0F3D24]">
                        {ps.avg !== null ? ps.avg.toFixed(1) : '-'}
                      </span>
                      <span className="text-[10px] font-medium text-slate-500">
                        {ps.assessedCount}/{ps.count} org
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          ps.avg !== null ? getScoreBarColor(ps.avg) : 'bg-slate-300'
                        }`}
                        style={{ width: `${ps.avg !== null ? Math.min(100, Math.max(0, ps.avg)) : 0}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {legacyMonthlyCount > 0 && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Catatan: Rekap di atas dihitung dari penilaian <strong>harian</strong>. Terdapat{' '}
              {legacyMonthlyCount} catatan format bulanan lama yang tetap tersimpan di riwayat.
            </div>
          )}
        </>
      )}

      {/* Filter Posisi & Pencarian */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPositionFilter('ALL')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              positionFilter === 'ALL'
                ? 'bg-[#0F3D24] text-amber-300'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Semua ({activeEmployees.length})
          </button>
          {KPI_POSITION_LIST.map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() => setPositionFilter(pos)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                positionFilter === pos
                  ? 'bg-[#0F3D24] text-amber-300 font-semibold'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {KPI_POSITION_META[pos].label} ({positionCounts[pos]})
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama atau posisi..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
          />
        </div>
      </div>

      {/* TABEL INPUT HARIAN */}
      {currentTab === 'harian' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0F3D24] text-emerald-50">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold w-10">No</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Personel & Posisi</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Ringkasan Indikator Harian</th>
                  <th className="py-2.5 px-3 text-right font-semibold w-28">Skor Hari Ini</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-36">Predikat</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-32">Status</th>
                  <th className="py-2.5 px-3 text-right font-semibold w-28">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDailyRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Tidak ada personel yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredDailyRows.map((row, idx) => (
                    <tr key={row.employee.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{row.employee.nama}</div>
                        <div className="text-[11px] text-slate-500">
                          {KPI_POSITION_META[row.employee.posisi].label}
                          {row.employee.aliasPencocokan
                            ? ` · Alias: ${row.employee.aliasPencocokan}`
                            : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="space-y-0.5 text-[11px] text-slate-600">
                          {row.metrik.slice(0, 2).map((m) => (
                            <div key={m.id} className="flex items-center justify-between gap-2 max-w-md">
                              <span className="truncate">
                                {m.label} ({m.bobot}%)
                              </span>
                              <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">
                                {m.skor}
                              </span>
                            </div>
                          ))}
                          {row.metrik.length > 2 && (
                            <div className="text-[10px] text-slate-400">
                              +{row.metrik.length - 2} indikator lainnya
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="font-mono text-sm font-bold text-[#0F3D24] tabular-nums">
                          {row.skorAkhir.toFixed(1)}
                        </div>
                        <div className="mt-1 h-1.5 w-20 ml-auto rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${getScoreBarColor(row.skorAkhir)}`}
                            style={{ width: `${Math.min(100, Math.max(0, row.skorAkhir))}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${getPredicateStyle(
                            row.predikat,
                          )}`}
                        >
                          {row.predikat}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {row.isSaved ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Tersimpan
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-amber-800">
                            Draft Otomatis
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEvalModalForDate(row.employee, selectedDate, row.saved)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                            canManage
                              ? 'bg-[#0F3D24] hover:bg-emerald-900 text-amber-300'
                              : 'border border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {canManage ? (
                            <>
                              <ClipboardEdit className="w-3.5 h-3.5" />
                              {row.isSaved ? 'Edit' : 'Nilai'}
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5" />
                              Lihat
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-200">
            {filteredDailyRows.map((row) => (
              <div key={row.employee.id} className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {row.employee.nama}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {KPI_POSITION_META[row.employee.posisi].label}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-bold font-mono text-[#0F3D24] tabular-nums">
                      {row.skorAkhir.toFixed(1)}
                    </div>
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${getPredicateStyle(
                        row.predikat,
                      )}`}
                    >
                      {row.predikat}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-600">
                    {row.isSaved ? 'Tersimpan' : 'Draft Otomatis'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEvalModalForDate(row.employee, selectedDate, row.saved)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      canManage
                        ? 'bg-[#0F3D24] text-amber-300'
                        : 'border border-slate-300 text-slate-700'
                    }`}
                  >
                    {canManage ? (row.isSaved ? 'Edit Nilai' : 'Nilai Sekarang') : 'Lihat Detail'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TABEL REKAP PERIODE */}
      {currentTab === 'rekap' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0F3D24] text-emerald-50">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold w-10">No</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Personel & Posisi</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-32">Hari Dinilai</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-28">Rentang Skor</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Rata-rata Indikator</th>
                  <th className="py-2.5 px-3 text-right font-semibold w-28">Skor Rekap</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-36">Predikat</th>
                  <th className="py-2.5 px-3 text-right font-semibold w-28">Rincian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRecapRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Tidak ada personel yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredRecapRows.map((row, idx) => (
                    <tr key={row.employee.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{row.employee.nama}</div>
                        <div className="text-[11px] text-slate-500">
                          {KPI_POSITION_META[row.employee.posisi].label}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        <div className="font-semibold text-slate-800">
                          {row.evaluatedDays} / {recapRange.totalDays} hari
                        </div>
                        <div className="mt-1 h-1.5 w-20 mx-auto rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F3D24]"
                            style={{
                              width: `${Math.min(
                                100,
                                (row.evaluatedDays / Math.max(1, recapRange.totalDays)) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-700 tabular-nums">
                        {row.minScore !== null && row.maxScore !== null
                          ? `${row.minScore} – ${row.maxScore}`
                          : '-'}
                      </td>
                      <td className="py-2.5 px-3">
                        {row.metricAverages.length === 0 ? (
                          <span className="text-[11px] text-slate-400 italic">
                            Belum ada penilaian harian pada periode ini
                          </span>
                        ) : (
                          <div className="space-y-0.5 text-[11px] text-slate-600">
                            {row.metricAverages.slice(0, 2).map((m) => (
                              <div key={m.id} className="flex items-center justify-between gap-2 max-w-sm">
                                <span className="truncate">{m.label}</span>
                                <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">
                                  {m.avgSkor.toFixed(1)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="font-mono text-sm font-bold text-[#0F3D24] tabular-nums">
                          {row.avgScore !== null ? row.avgScore.toFixed(1) : '-'}
                        </div>
                        {row.avgScore !== null && (
                          <div className="mt-1 h-1.5 w-20 ml-auto rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${getScoreBarColor(row.avgScore)}`}
                              style={{ width: `${Math.min(100, Math.max(0, row.avgScore))}%` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${getPredicateStyle(
                            row.predikat,
                          )}`}
                        >
                          {row.predikat}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setRecapDetailRow(row)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Award className="w-3.5 h-3.5" />
                          Rincian
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-200">
            {filteredRecapRows.map((row) => (
              <div key={row.employee.id} className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {row.employee.nama}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {KPI_POSITION_META[row.employee.posisi].label} · {row.evaluatedDays}/
                      {recapRange.totalDays} hari
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-bold font-mono text-[#0F3D24] tabular-nums">
                      {row.avgScore !== null ? row.avgScore.toFixed(1) : '-'}
                    </div>
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${getPredicateStyle(
                        row.predikat,
                      )}`}
                    >
                      {row.predikat}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-600 tabular-nums">
                    {row.minScore !== null && row.maxScore !== null
                      ? `Min ${row.minScore} – Max ${row.maxScore}`
                      : 'Belum ada input harian'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecapDetailRow(row)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    Rincian Harian
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: DAFTAR PERSONEL */}
      {currentTab === 'personel' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 text-xs text-slate-600">
            Ganti nama placeholder (mis. <span className="font-semibold">Checker 1</span>,{' '}
            <span className="font-semibold">Satpam 1</span>) menjadi nama asli karyawan. Tambahkan{' '}
            <span className="font-semibold">Alias Pencocokan</span> (dipisahkan koma) agar sistem
            otomatis mencocokkan log barang masuk/keluar, opname, solar, antrian satpam, dan cek
            kebersihan ke masing-masing orang.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0F3D24] text-emerald-50">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold w-12">Urut</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Nama Personel</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Posisi</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Alias Pencocokan Log</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-24">Status</th>
                  {canManage && (
                    <th className="py-2.5 px-3 text-right font-semibold w-36">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-slate-500 tabular-nums">{emp.urutan}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{emp.nama}</td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {KPI_POSITION_META[emp.posisi].label}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {emp.aliasPencocokan || (
                        <span className="text-slate-400 italic">Sama dengan nama</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`text-[11px] font-semibold ${
                          emp.aktif ? 'text-emerald-800' : 'text-slate-400'
                        }`}
                      >
                        {emp.aktif ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    {canManage && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {confirmDeleteEmpId === emp.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteEmployee(emp.id)}
                              className="px-2 py-1 rounded bg-red-700 text-white text-[11px] font-semibold"
                            >
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteEmpId(null)}
                              className="px-2 py-1 rounded border border-slate-300 text-slate-700 text-[11px]"
                            >
                              Batal
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditEmployeeModal(emp)}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteEmpId(emp.id)}
                              className="p-1.5 rounded-lg text-red-700 hover:bg-red-50"
                              aria-label={`Hapus ${emp.nama}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL PENILAIAN HARIAN KPI */}
      {evalModalEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">{evalModalEmployee.nama}</h3>
                <p className="text-xs text-emerald-200 mt-0.5">
                  {KPI_POSITION_META[evalModalEmployee.posisi].label} ·{' '}
                  {formatFullDateId(evalModalDate)} · Penilai: {evaluatorLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={closeEvalModal}
                className="p-1 rounded-lg text-emerald-200 hover:bg-emerald-800"
                aria-label="Tutup modal penilaian"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveEvaluation(e)}
              className="flex-1 overflow-y-auto p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                    Skor Akhir Harian Tertimbang
                  </div>
                  <div className="flex items-center gap-2.5 mt-0.5">
                    <span className="text-2xl font-bold font-mono text-[#0F3D24] tabular-nums">
                      {modalWeightedScore.toFixed(1)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border text-xs font-semibold ${getPredicateStyle(
                        modalPredicate,
                      )}`}
                    >
                      {modalPredicate}
                    </span>
                  </div>
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={setAllManualPerfect}
                      className="px-3 py-1.5 rounded-lg border border-emerald-300 text-emerald-900 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold whitespace-nowrap"
                    >
                      Manual = 100
                    </button>
                    <button
                      type="button"
                      onClick={handleRecalcAuto}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 bg-white hover:bg-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Hitung Ulang Otomatis
                    </button>
                  </div>
                )}
              </div>

              {canManage && (
                <div className="text-[11px] text-slate-500 -mt-1">
                  Klik cepat potongan tanpa hitung manual: <span className="font-semibold text-amber-800">Ringan −5</span>,{' '}
                  <span className="font-semibold text-orange-800">Sedang −10</span>, atau{' '}
                  <span className="font-semibold text-red-800">Berat −20</span>. Jumlah potongan otomatis tercatat di catatan.
                </div>
              )}

              <div className="space-y-3">
                {evalMetrics.map((m, idx) => {
                  const { counts, cleanNote } = parseDeductionFromNote(m.catatan);
                  const hasDeductions = counts.ringan > 0 || counts.sedang > 0 || counts.berat > 0;
                  return (
                    <div
                      key={m.id}
                      className="border border-slate-200 rounded-xl p-3.5 space-y-2.5 bg-white"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            {idx + 1}. {m.label}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Bobot: <span className="font-semibold text-slate-700">{m.bobot}%</span> ·{' '}
                            <span
                              className={
                                m.otomatis
                                  ? 'text-emerald-800 font-medium'
                                  : 'text-amber-800 font-medium'
                              }
                            >
                              {m.otomatis ? 'Otomatis WMS' : 'Manual'}
                            </span>
                            {m.infoAktual ? ` — ${m.infoAktual}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={!canManage}
                            value={m.skor}
                            onChange={(e) => {
                              const val = clampScore(Number(e.target.value));
                              setEvalMetrics((prev) =>
                                prev.map((item) =>
                                  item.id === m.id ? { ...item, skor: val } : item,
                                ),
                              );
                            }}
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-right font-mono text-xs font-bold text-slate-900 disabled:bg-slate-100"
                          />
                          <span className="text-[11px] text-slate-500">/100</span>
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setMetricPerfect(m.id)}
                            className="px-2 py-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-semibold whitespace-nowrap"
                          >
                            100 Aman
                          </button>
                          <button
                            type="button"
                            onClick={() => applyQuickDeduction(m.id, 'ringan')}
                            className="px-2 py-1 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold whitespace-nowrap tabular-nums"
                          >
                            −5 Ringan
                          </button>
                          <button
                            type="button"
                            onClick={() => applyQuickDeduction(m.id, 'sedang')}
                            className="px-2 py-1 rounded-md border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-[11px] font-semibold whitespace-nowrap tabular-nums"
                          >
                            −10 Sedang
                          </button>
                          <button
                            type="button"
                            onClick={() => applyQuickDeduction(m.id, 'berat')}
                            className="px-2 py-1 rounded-md border border-red-300 bg-red-50 hover:bg-red-100 text-red-900 text-[11px] font-semibold whitespace-nowrap tabular-nums"
                          >
                            −20 Berat
                          </button>
                          <button
                            type="button"
                            onClick={() => applyQuickBonus(m.id, 5)}
                            className="px-2 py-1 rounded-md border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-[11px] font-semibold whitespace-nowrap tabular-nums"
                          >
                            +5
                          </button>
                          {hasDeductions && (
                            <button
                              type="button"
                              onClick={() => resetMetricDeductions(m.id)}
                              className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-600 hover:bg-slate-100 underline whitespace-nowrap ml-auto"
                            >
                              Reset potongan ({counts.ringan}R/{counts.sedang}S/{counts.berat}B)
                            </button>
                          )}
                        </div>
                      )}

                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        disabled={!canManage}
                        value={m.skor}
                        onChange={(e) => {
                          const val = clampScore(Number(e.target.value));
                          setEvalMetrics((prev) =>
                            prev.map((item) => (item.id === m.id ? { ...item, skor: val } : item)),
                          );
                        }}
                        className="w-full accent-[#0F3D24] disabled:opacity-60"
                      />

                      <input
                        type="text"
                        disabled={!canManage}
                        value={cleanNote}
                        onChange={(e) => {
                          const text = e.target.value;
                          setEvalMetrics((prev) =>
                            prev.map((item) =>
                              item.id === m.id
                                ? { ...item, catatan: buildNoteWithDeduction(counts, text) }
                                : item,
                            ),
                          );
                        }}
                        placeholder="Catatan detail kesalahan / alasan (opsional)..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] text-slate-700 disabled:bg-slate-50"
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Evaluasi Harian
                </label>
                <textarea
                  rows={3}
                  disabled={!canManage}
                  value={evalNote}
                  onChange={(e) => setEvalNote(e.target.value)}
                  placeholder="Apresiasi, kendala, atau arahan untuk shift hari berikutnya..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {canManage &&
                    evalExistingId &&
                    (confirmDeleteEvalId === evalExistingId ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={savingEval}
                          onClick={() => void handleDeleteEvaluation(evalExistingId)}
                          className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold"
                        >
                          Ya, Reset ke Draft
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEvalId(null)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteEvalId(evalExistingId)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        Hapus Nilai Tersimpan
                      </button>
                    ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEvalModal}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {canManage ? 'Batal' : 'Tutup'}
                  </button>
                  {canManage && (
                    <button
                      type="submit"
                      disabled={savingEval}
                      className="px-4 py-2 rounded-lg bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingEval ? 'Menyimpan...' : 'Simpan KPI Harian'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL RINCIAN REKAP KARYAWAN */}
      {recapDetailRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">{recapDetailRow.employee.nama}</h3>
                <p className="text-xs text-emerald-200 mt-0.5">
                  Rekap {recapRange.modeLabel} · {recapRange.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecapDetailRow(null)}
                className="p-1 rounded-lg text-emerald-200 hover:bg-emerald-800"
                aria-label="Tutup rincian rekap"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">
                    Rata-rata Rekap
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono text-[#0F3D24] tabular-nums">
                    {recapDetailRow.avgScore !== null ? recapDetailRow.avgScore.toFixed(1) : '-'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">
                    Hari Dinilai
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">
                    {recapDetailRow.evaluatedDays}/{recapRange.totalDays}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Predikat</div>
                  <div className="mt-1.5">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded border text-xs font-semibold ${getPredicateStyle(
                        recapDetailRow.predikat,
                      )}`}
                    >
                      {recapDetailRow.predikat}
                    </span>
                  </div>
                </div>
              </div>

              {recapDetailRow.metricAverages.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">
                    Rata-rata per Indikator
                  </h4>
                  <div className="space-y-2">
                    {recapDetailRow.metricAverages.map((m) => (
                      <div
                        key={m.id}
                        className="border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 truncate">
                            {m.label}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Bobot {m.bobot}% · {m.count} hari
                          </div>
                        </div>
                        <div className="text-right shrink-0 w-24">
                          <div className="text-xs font-mono font-bold text-[#0F3D24] tabular-nums">
                            {m.avgSkor.toFixed(1)}
                          </div>
                          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${getScoreBarColor(m.avgSkor)}`}
                              style={{ width: `${Math.min(100, Math.max(0, m.avgSkor))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">
                  Riwayat Penilaian Harian ({recapDetailRow.dailyLogs.length})
                </h4>
                {recapDetailRow.dailyLogs.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-500">
                    Belum ada catatan KPI harian tersimpan dalam periode ini.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100 text-slate-700">
                        <tr>
                          <th className="py-2 px-3 text-left font-semibold">Tanggal</th>
                          <th className="py-2 px-3 text-right font-semibold">Skor</th>
                          <th className="py-2 px-3 text-center font-semibold">Predikat</th>
                          <th className="py-2 px-3 text-left font-semibold">Catatan</th>
                          {canManage && (
                            <th className="py-2 px-3 text-right font-semibold">Aksi</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {recapDetailRow.dailyLogs.map((log) => {
                          const sc = computeWeightedKpiScore(log.metrik);
                          const pred = getKpiPredicate(sc);
                          return (
                            <tr key={log.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                                {formatShortDateId(log.periode)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-[#0F3D24] tabular-nums">
                                {sc.toFixed(1)}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span
                                  className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${getPredicateStyle(
                                    pred,
                                  )}`}
                                >
                                  {pred}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-[11px] text-slate-600 max-w-[200px] truncate">
                                {log.catatanUmum || '-'}
                              </td>
                              {canManage && (
                                <td className="py-2 px-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const emp = recapDetailRow.employee;
                                      setRecapDetailRow(null);
                                      openEvalModalForDate(emp, log.periode, log);
                                    }}
                                    className="text-[11px] font-semibold text-[#0F3D24] hover:underline"
                                  >
                                    Edit
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setRecapDetailRow(null)}
                  className="px-4 py-2 rounded-lg bg-[#0F3D24] text-amber-300 text-xs font-bold"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT PERSONEL */}
      {empModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {empEditing ? 'Ubah Data Personel KPI' : 'Tambah Personel KPI'}
              </h3>
              <button
                type="button"
                onClick={() => setEmpModalOpen(false)}
                className="p-1 rounded-lg text-emerald-200 hover:bg-emerald-800"
                aria-label="Tutup modal personel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEmployee(e)} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Karyawan
                </label>
                <input
                  type="text"
                  required
                  value={empNama}
                  onChange={(e) => setEmpNama(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Posisi / Jabatan
                </label>
                <select
                  value={empPosisi}
                  onChange={(e) => setEmpPosisi(e.target.value as KpiPosition)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
                >
                  {KPI_POSITION_LIST.map((pos) => (
                    <option key={pos} value={pos}>
                      {KPI_POSITION_META[pos].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Alias Pencocokan Log (opsional)
                </label>
                <input
                  type="text"
                  value={empAlias}
                  onChange={(e) => setEmpAlias(e.target.value)}
                  placeholder="Pisahkan dengan koma, mis: Budi, B. Santoso"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Digunakan untuk mencocokkan nama pada kolom Checker, Kerani, Operator, Petugas,
                  atau Satpam di log operasional.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Urutan</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={empUrutan}
                    onChange={(e) => setEmpUrutan(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2 pt-5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={empAktif}
                    onChange={(e) => setEmpAktif(e.target.checked)}
                    className="rounded border-slate-300 text-[#0F3D24] focus:ring-[#0F3D24]"
                  />
                  Status Aktif
                </label>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEmpModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEmp}
                  className="px-4 py-2 rounded-lg bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 text-xs font-bold disabled:opacity-50"
                >
                  {savingEmp ? 'Menyimpan...' : 'Simpan Personel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
