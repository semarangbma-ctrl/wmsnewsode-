import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { exportExcelWorkbook } from '../lib/excelExport';
import {
  formatShortDateId,
  getRecapRange,
  getTodayIsoDate,
  KpiRecapMode,
  shiftRecapAnchor,
  sortKpiEmployees,
} from '../lib/kpiUtils';
import {
  removeLeaveRecord,
  saveLeaveRecord,
  updateEmployeeLeaveQuota,
  WmsDataset,
} from '../services/wmsService';
import {
  DEFAULT_ANNUAL_LEAVE_QUOTA,
  KPI_POSITION_LIST,
  KPI_POSITION_META,
  KpiEmployee,
  KpiPosition,
  LEAVE_STATUS_LIST,
  LEAVE_TYPE_LIST,
  LEAVE_TYPE_META,
  LeaveRecord,
  LeaveStatus,
  LeaveType,
} from '../types/wms';

interface LeaveAttendanceViewProps {
  data: WmsDataset;
  canManage: boolean;
  onReload: (forceRefresh?: boolean) => Promise<void>;
  mode?: 'operasional' | 'rekap';
}

type RecapPeriodMode = KpiRecapMode | 'tahunan';

const POSITION_ORDER_MAP: Record<KpiPosition, number> = {
  WAKIL_KEPALA: KPI_POSITION_META.WAKIL_KEPALA.order,
  ADMIN_GUDANG: KPI_POSITION_META.ADMIN_GUDANG.order,
  ADMIN_TIMBANGAN: KPI_POSITION_META.ADMIN_TIMBANGAN.order,
  CHECKER: KPI_POSITION_META.CHECKER.order,
  FORKLIFT: KPI_POSITION_META.FORKLIFT.order,
  SATPAM: KPI_POSITION_META.SATPAM.order,
  OB: KPI_POSITION_META.OB.order,
};

function getTypeBadgeStyle(tipe: LeaveType): string {
  switch (tipe) {
    case 'CUTI':
      return 'bg-sky-100 text-sky-900 border-sky-200';
    case 'IJIN_TELAT':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'IJIN_TIDAK_MASUK':
      return 'bg-rose-100 text-rose-900 border-rose-200';
  }
}

function getStatusBadgeStyle(status: LeaveStatus): string {
  switch (status) {
    case 'Disetujui':
      return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    case 'Menunggu':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'Ditolak':
      return 'bg-slate-200 text-slate-700 border-slate-300';
  }
}

function formatDayValue(val: number): string {
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(1).replace('.', ',');
}

function formatMinutesAsReadable(minutes: number): string {
  if (minutes <= 0) return '0 mnt';
  if (minutes < 60) return `${minutes} mnt`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} jam ${m} mnt` : `${h} jam`;
}

function getPeriodRange(mode: RecapPeriodMode, anchorDate: string) {
  if (mode === 'tahunan') {
    const year = anchorDate.slice(0, 4);
    return {
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
      label: `Tahun ${year}`,
      modeLabel: 'Tahunan',
      fileTag: `Tahunan_${year}`,
    };
  }
  const r = getRecapRange(mode, anchorDate);
  return {
    startDate: r.startDate,
    endDate: r.endDate,
    label: r.label,
    modeLabel: r.modeLabel,
    fileTag: r.fileTag,
  };
}

function shiftPeriodAnchor(mode: RecapPeriodMode, anchorDate: string, dir: -1 | 1): string {
  if (mode === 'tahunan') {
    const year = Number(anchorDate.slice(0, 4)) || new Date().getFullYear();
    return `${year + dir}-01-01`;
  }
  return shiftRecapAnchor(mode, anchorDate, dir);
}

interface EmployeeLeaveSummaryRow {
  employee: KpiEmployee;
  kuotaTahunan: number;
  cutiTerpakaiTahun: number;
  cutiMenungguTahun: number;
  sisaCuti: number;
  ijinTelatCount: number;
  ijinTelatMenit: number;
  ijinTidakMasukCount: number;
  ijinTidakMasukHari: number;
  cutiPeriodeHari: number;
  periodRecords: LeaveRecord[];
  yearRecords: LeaveRecord[];
}

export const LeaveAttendanceView: React.FC<LeaveAttendanceViewProps> = ({
  data,
  canManage,
  onReload,
  mode = 'operasional',
}) => {
  const isRecapOnly = mode === 'rekap';
  const [activeTab, setActiveTab] = useState<'rekap' | 'riwayat'>(
    isRecapOnly ? 'rekap' : 'riwayat',
  );
  const currentTab: 'rekap' | 'riwayat' = isRecapOnly ? 'rekap' : activeTab;
  const [periodMode, setPeriodMode] = useState<RecapPeriodMode>(isRecapOnly ? 'bulanan' : 'tahunan');
  const [anchorDate, setAnchorDate] = useState<string>(getTodayIsoDate);
  const [historyScope, setHistoryScope] = useState<'periode' | 'semua'>(
    isRecapOnly ? 'periode' : 'semua',
  );
  const [positionFilter, setPositionFilter] = useState<'ALL' | KpiPosition>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | LeaveType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LeaveStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modal Catat / Edit Cuti & Ijin
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<LeaveRecord | null>(null);
  const [formEmployeeId, setFormEmployeeId] = useState('');
  const [formTipe, setFormTipe] = useState<LeaveType>('CUTI');
  const [formMulai, setFormMulai] = useState(getTodayIsoDate);
  const [formSelesai, setFormSelesai] = useState(getTodayIsoDate);
  const [formSetengahHari, setFormSetengahHari] = useState(false);
  const [formMenitTelat, setFormMenitTelat] = useState(15);
  const [formAlasan, setFormAlasan] = useState('');
  const [formStatus, setFormStatus] = useState<LeaveStatus>('Disetujui');
  const [savingForm, setSavingForm] = useState(false);

  // Modal Edit Kuota Cuti
  const [quotaEmp, setQuotaEmp] = useState<KpiEmployee | null>(null);
  const [quotaValue, setQuotaValue] = useState(DEFAULT_ANNUAL_LEAVE_QUOTA);
  const [savingQuota, setSavingQuota] = useState(false);

  // Modal Rincian Karyawan
  const [detailRow, setDetailRow] = useState<EmployeeLeaveSummaryRow | null>(null);

  // Konfirmasi hapus inline
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const employees = useMemo(
    () => sortKpiEmployees(data.kpiEmployees || [], POSITION_ORDER_MAP),
    [data.kpiEmployees],
  );
  const activeEmployees = useMemo(() => employees.filter((e) => e.aktif), [employees]);
  const allRecords = useMemo(() => data.leaveRecords || [], [data.leaveRecords]);

  const activeRange = useMemo(
    () => getPeriodRange(periodMode, anchorDate),
    [periodMode, anchorDate],
  );
  const activeYear = activeRange.startDate.slice(0, 4);

  const summaryRows: EmployeeLeaveSummaryRow[] = useMemo(() => {
    return activeEmployees.map((employee) => {
      const kuotaTahunan =
        typeof employee.kuotaCutiTahunan === 'number'
          ? employee.kuotaCutiTahunan
          : DEFAULT_ANNUAL_LEAVE_QUOTA;

      const empRecords = allRecords.filter((r) => r.employeeId === employee.id);
      const yearRecords = empRecords.filter((r) => r.tanggalMulai.startsWith(`${activeYear}-`));
      const periodRecords = empRecords.filter(
        (r) => r.tanggalMulai >= activeRange.startDate && r.tanggalMulai <= activeRange.endDate,
      );

      const cutiTerpakaiTahun = yearRecords
        .filter((r) => r.tipe === 'CUTI' && r.status === 'Disetujui')
        .reduce((s, r) => s + r.jumlahHari, 0);

      const cutiMenungguTahun = yearRecords
        .filter((r) => r.tipe === 'CUTI' && r.status === 'Menunggu')
        .reduce((s, r) => s + r.jumlahHari, 0);

      const sisaCuti = Math.round((kuotaTahunan - cutiTerpakaiTahun) * 10) / 10;

      const approvedLate = periodRecords.filter(
        (r) => r.tipe === 'IJIN_TELAT' && r.status !== 'Ditolak',
      );
      const approvedAbsent = periodRecords.filter(
        (r) => r.tipe === 'IJIN_TIDAK_MASUK' && r.status !== 'Ditolak',
      );
      const cutiPeriodeHari = periodRecords
        .filter((r) => r.tipe === 'CUTI' && r.status === 'Disetujui')
        .reduce((s, r) => s + r.jumlahHari, 0);

      return {
        employee,
        kuotaTahunan,
        cutiTerpakaiTahun: Math.round(cutiTerpakaiTahun * 10) / 10,
        cutiMenungguTahun: Math.round(cutiMenungguTahun * 10) / 10,
        sisaCuti,
        ijinTelatCount: approvedLate.length,
        ijinTelatMenit: approvedLate.reduce((s, r) => s + (r.menitTelat || 0), 0),
        ijinTidakMasukCount: approvedAbsent.length,
        ijinTidakMasukHari: Math.round(
          approvedAbsent.reduce((s, r) => s + (r.jumlahHari || 0), 0) * 10,
        ) / 10,
        cutiPeriodeHari: Math.round(cutiPeriodeHari * 10) / 10,
        periodRecords,
        yearRecords,
      };
    });
  }, [activeEmployees, allRecords, activeRange, activeYear]);

  const filteredSummaryRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summaryRows.filter((row) => {
      if (positionFilter !== 'ALL' && row.employee.posisi !== positionFilter) return false;
      if (!q) return true;
      const posLabel = KPI_POSITION_META[row.employee.posisi].label.toLowerCase();
      return row.employee.nama.toLowerCase().includes(q) || posLabel.includes(q);
    });
  }, [summaryRows, positionFilter, searchQuery]);

  const filteredHistoryRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRecords.filter((rec) => {
      if (
        historyScope === 'periode' &&
        (rec.tanggalMulai < activeRange.startDate || rec.tanggalMulai > activeRange.endDate)
      ) {
        return false;
      }
      if (positionFilter !== 'ALL' && rec.posisi !== positionFilter) return false;
      if (typeFilter !== 'ALL' && rec.tipe !== typeFilter) return false;
      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      if (!q) return true;
      const posLabel = KPI_POSITION_META[rec.posisi].label.toLowerCase();
      return (
        rec.employeeName.toLowerCase().includes(q) ||
        posLabel.includes(q) ||
        (rec.alasan || '').toLowerCase().includes(q)
      );
    });
  }, [allRecords, historyScope, activeRange, positionFilter, typeFilter, statusFilter, searchQuery]);

  const kpiCards = useMemo(() => {
    const totalCutiHari = summaryRows.reduce((s, r) => s + r.cutiTerpakaiTahun, 0);
    const lowLeaveCount = summaryRows.filter((r) => r.sisaCuti <= 3).length;
    const totalLateCount = summaryRows.reduce((s, r) => s + r.ijinTelatCount, 0);
    const totalLateMin = summaryRows.reduce((s, r) => s + r.ijinTelatMenit, 0);
    const totalAbsentCount = summaryRows.reduce((s, r) => s + r.ijinTidakMasukCount, 0);
    const totalAbsentDays = summaryRows.reduce((s, r) => s + r.ijinTidakMasukHari, 0);
    return {
      totalCutiHari: Math.round(totalCutiHari * 10) / 10,
      lowLeaveCount,
      totalLateCount,
      totalLateMin,
      totalAbsentCount,
      totalAbsentDays: Math.round(totalAbsentDays * 10) / 10,
    };
  }, [summaryRows]);

  const selectedFormEmployeeSummary = useMemo(
    () => summaryRows.find((r) => r.employee.id === formEmployeeId) || null,
    [summaryRows, formEmployeeId],
  );

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const openCreateModal = (presetEmployeeId?: string, presetType: LeaveType = 'CUTI') => {
    const defaultEmpId = presetEmployeeId || activeEmployees[0]?.id || '';
    const today = getTodayIsoDate();
    setEditingRecord(null);
    setFormEmployeeId(defaultEmpId);
    setFormTipe(presetType);
    setFormMulai(today);
    setFormSelesai(today);
    setFormSetengahHari(false);
    setFormMenitTelat(15);
    setFormAlasan('');
    setFormStatus('Disetujui');
    setFormOpen(true);
  };

  const openEditModal = (rec: LeaveRecord) => {
    setEditingRecord(rec);
    setFormEmployeeId(rec.employeeId);
    setFormTipe(rec.tipe);
    setFormMulai(rec.tanggalMulai);
    setFormSelesai(rec.tanggalSelesai);
    setFormSetengahHari(rec.jumlahHari === 0.5);
    setFormMenitTelat(rec.menitTelat > 0 ? rec.menitTelat : 15);
    setFormAlasan(rec.alasan || '');
    setFormStatus(rec.status);
    setFormOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (!formEmployeeId) {
      showToast('err', 'Pilih karyawan terlebih dahulu.');
      return;
    }
    if (formTipe !== 'IJIN_TELAT' && formSelesai < formMulai) {
      showToast('err', 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      return;
    }
    setSavingForm(true);
    try {
      await saveLeaveRecord({
        id: editingRecord?.id,
        employeeId: formEmployeeId,
        tipe: formTipe,
        tanggalMulai: formMulai,
        tanggalSelesai: formTipe === 'IJIN_TELAT' ? formMulai : formSelesai,
        setengahHari: formTipe !== 'IJIN_TELAT' && formMulai === formSelesai && formSetengahHari,
        menitTelat: formTipe === 'IJIN_TELAT' ? Number(formMenitTelat) : 0,
        alasan: formAlasan.trim(),
        status: formStatus,
      });
      await onReload(true);
      setFormOpen(false);
      showToast(
        'ok',
        `Catatan ${LEAVE_TYPE_META[formTipe].label} berhasil ${editingRecord ? 'diperbarui' : 'disimpan'}.`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menyimpan catatan cuti/ijin.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    if (!canManage) return;
    setBusy(true);
    try {
      await removeLeaveRecord(id);
      await onReload(true);
      setConfirmDeleteId(null);
      if (detailRow) {
        setDetailRow(null);
      }
      showToast('ok', 'Catatan cuti/ijin berhasil dihapus.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menghapus catatan cuti/ijin.');
    } finally {
      setBusy(false);
    }
  };

  const openQuotaModal = (emp: KpiEmployee) => {
    setQuotaEmp(emp);
    setQuotaValue(
      typeof emp.kuotaCutiTahunan === 'number'
        ? emp.kuotaCutiTahunan
        : DEFAULT_ANNUAL_LEAVE_QUOTA,
    );
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotaEmp || !canManage) return;
    setSavingQuota(true);
    try {
      await updateEmployeeLeaveQuota(quotaEmp.id, Math.max(0, Math.min(60, Math.round(quotaValue))));
      await onReload(true);
      setQuotaEmp(null);
      showToast('ok', `Kuota cuti tahunan ${quotaEmp.nama} berhasil diperbarui.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal memperbarui kuota cuti.');
    } finally {
      setSavingQuota(false);
    }
  };

  const handleExportExcel = async () => {
    setBusy(true);
    try {
      const recapSheetRows: Array<Array<string | number>> = summaryRows.map((r, idx) => [
        idx + 1,
        r.employee.nama,
        KPI_POSITION_META[r.employee.posisi].label,
        r.kuotaTahunan,
        r.cutiTerpakaiTahun,
        r.sisaCuti,
        r.ijinTelatCount,
        r.ijinTelatMenit,
        r.ijinTidakMasukCount,
        r.ijinTidakMasukHari,
      ]);

      const detailRecords =
        activeTab === 'riwayat' && historyScope === 'semua'
          ? allRecords
          : allRecords.filter(
              (r) => r.tanggalMulai >= activeRange.startDate && r.tanggalMulai <= activeRange.endDate,
            );

      const historySheetRows: Array<Array<string | number>> = detailRecords.map((rec, idx) => [
        idx + 1,
        rec.employeeName,
        KPI_POSITION_META[rec.posisi].label,
        LEAVE_TYPE_META[rec.tipe].label,
        rec.tanggalMulai,
        rec.tanggalSelesai,
        rec.tipe === 'IJIN_TELAT' ? '-' : rec.jumlahHari,
        rec.tipe === 'IJIN_TELAT' ? rec.menitTelat : '-',
        rec.status,
        rec.alasan || '-',
        rec.dicatatOleh || '-',
      ]);

      const filename = `Rekap_Cuti_Ijin_${activeRange.fileTag}.xlsx`;
      await exportExcelWorkbook(filename, [
        {
          sheetName: 'Rekap Cuti & Ijin',
          title: `Rekap Cuti, Sisa Cuti & Ijin Karyawan — ${activeRange.label}`,
          subtitle: `Sisa cuti dihitung dari kuota Tahun ${activeYear}. Ijin telat & tidak masuk sesuai rentang ${activeRange.startDate} s.d. ${activeRange.endDate}.`,
          tableName: 'RekapCutiIjin',
          columns: [
            { header: 'No', width: 6, align: 'center' },
            { header: 'Nama Karyawan', width: 28, align: 'left' },
            { header: 'Posisi', width: 22, align: 'left' },
            { header: `Kuota Cuti ${activeYear}`, width: 14, align: 'right', numFmt: '0' },
            { header: `Cuti Terpakai`, width: 14, align: 'right', numFmt: '0.0' },
            { header: 'Sisa Cuti', width: 12, align: 'right', numFmt: '0.0' },
            { header: 'Ijin Telat (x)', width: 13, align: 'right', numFmt: '0' },
            { header: 'Total Telat (mnt)', width: 16, align: 'right', numFmt: '0' },
            { header: 'Tidak Masuk (x)', width: 15, align: 'right', numFmt: '0' },
            { header: 'Tidak Masuk (hari)', width: 17, align: 'right', numFmt: '0.0' },
          ],
          rows: recapSheetRows,
        },
        {
          sheetName: 'Riwayat Detail',
          title: `Riwayat Detail Cuti & Ijin — ${activeRange.label}`,
          subtitle: 'Daftar seluruh pengajuan cuti, ijin telat, dan ijin tidak masuk.',
          tableName: 'RiwayatCutiIjin',
          columns: [
            { header: 'No', width: 6, align: 'center' },
            { header: 'Nama Karyawan', width: 26, align: 'left' },
            { header: 'Posisi', width: 22, align: 'left' },
            { header: 'Jenis', width: 18, align: 'center' },
            { header: 'Tgl Mulai', width: 13, align: 'center' },
            { header: 'Tgl Selesai', width: 13, align: 'center' },
            { header: 'Hari', width: 9, align: 'right', numFmt: '0.0' },
            { header: 'Menit Telat', width: 12, align: 'right', numFmt: '0' },
            { header: 'Status', width: 13, align: 'center' },
            { header: 'Alasan', width: 32, align: 'left' },
            { header: 'Dicatat Oleh', width: 16, align: 'left' },
          ],
          rows: historySheetRows,
        },
      ]);
      showToast('ok', `File ${filename} berhasil diunduh.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengekspor rekap cuti & ijin.');
    } finally {
      setBusy(false);
    }
  };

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

      {/* Toolbar Tab, Periode & Aksi */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!isRecapOnly && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('riwayat')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                  currentTab === 'riwayat'
                    ? 'bg-[#0F3D24] text-amber-300'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarOff className="w-3.5 h-3.5" />
                Catatan Cuti &amp; Ijin ({allRecords.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('rekap')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                  currentTab === 'rekap'
                    ? 'bg-[#0F3D24] text-amber-300'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Sisa Cuti Karyawan
              </button>
            </div>
          )}

          {isRecapOnly && (
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
              {(
                [
                  { id: 'mingguan', label: 'Mingguan' },
                  { id: 'dua-mingguan', label: '2 Mingguan' },
                  { id: 'bulanan', label: 'Bulanan' },
                  { id: 'tahunan', label: 'Tahunan' },
                ] as Array<{ id: RecapPeriodMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodMode(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    periodMode === opt.id
                      ? 'bg-amber-400 text-[#0F3D24]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {isRecapOnly && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAnchorDate((d) => shiftPeriodAnchor(periodMode, d, -1))}
                className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                aria-label="Periode sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 whitespace-nowrap">
                {activeRange.label}
              </span>
              <button
                type="button"
                onClick={() => setAnchorDate((d) => shiftPeriodAnchor(periodMode, d, 1))}
                className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                aria-label="Periode berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && !isRecapOnly && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Catat Cuti / Ijin
            </button>
          )}
          {isRecapOnly && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportExcel()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel Rekap
            </button>
          )}
        </div>
      </div>

      {!isRecapOnly && (
        <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
          Rekap Cuti &amp; Ijin (Mingguan, 2 Mingguan, Bulanan, Tahunan) dan tombol Export Excel tersedia terpusat di menu{' '}
          <span className="font-semibold text-[#0F3D24]">Laporan &amp; Rekap</span>.
        </div>
      )}

      {/* Ringkasan KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Cuti Terpakai ({activeYear})
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#0F3D24] tabular-nums">
            {formatDayValue(kpiCards.totalCutiHari)}
            <span className="text-xs font-medium text-slate-500 ml-1.5">hari</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Hanya cuti berstatus Disetujui</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Sisa Cuti ≤ 3 Hari
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">
            {kpiCards.lowLeaveCount}
            <span className="text-xs font-medium text-slate-500 ml-1.5">
              / {activeEmployees.length} org
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Perlu perhatian jadwal cuti</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Ijin Telat ({activeRange.modeLabel})
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {kpiCards.totalLateCount}
            <span className="text-xs font-medium text-slate-500 ml-1.5">kali</span>
          </div>
          <div className="mt-1 text-[11px] text-amber-800 font-medium tabular-nums">
            Total {formatMinutesAsReadable(kpiCards.totalLateMin)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
            Ijin Tidak Masuk ({activeRange.modeLabel})
          </div>
          <div className="mt-1.5 text-2xl font-bold text-rose-800 tabular-nums">
            {kpiCards.totalAbsentCount}
            <span className="text-xs font-medium text-slate-500 ml-1.5">kali</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600 font-medium tabular-nums">
            Total {formatDayValue(kpiCards.totalAbsentDays)} hari
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col gap-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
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
              Semua Posisi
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
                {KPI_POSITION_META[pos].label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau alasan..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
            />
          </div>
        </div>

        {currentTab === 'riwayat' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <select
              value={historyScope}
              onChange={(e) => setHistoryScope(e.target.value as 'periode' | 'semua')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-700 font-medium"
            >
              <option value="periode">Rentang Periode Aktif ({activeRange.label})</option>
              <option value="semua">Semua Riwayat</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | LeaveType)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-700 font-medium"
            >
              <option value="ALL">Semua Jenis</option>
              {LEAVE_TYPE_LIST.map((t) => (
                <option key={t} value={t}>
                  {LEAVE_TYPE_META[t].label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | LeaveStatus)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-700 font-medium"
            >
              <option value="ALL">Semua Status</option>
              {LEAVE_STATUS_LIST.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: REKAP & SISA CUTI */}
      {currentTab === 'rekap' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0F3D24] text-emerald-50">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold w-10">No</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Karyawan & Posisi</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-28">Kuota {activeYear}</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-28">Cuti Terpakai</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-28">Sisa Cuti</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-36">Ijin Telat</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-36">Ijin Tidak Masuk</th>
                  <th className="py-2.5 px-3 text-right font-semibold w-36">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Tidak ada karyawan yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredSummaryRows.map((row, idx) => (
                    <tr key={row.employee.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{row.employee.nama}</div>
                        <div className="text-[11px] text-slate-500">
                          {KPI_POSITION_META[row.employee.posisi].label}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        <span className="font-semibold text-slate-800">{row.kuotaTahunan} hari</span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openQuotaModal(row.employee)}
                            className="ml-1.5 text-slate-400 hover:text-[#0F3D24] align-middle"
                            title="Ubah kuota cuti tahunan"
                            aria-label={`Ubah kuota cuti ${row.employee.nama}`}
                          >
                            <Edit3 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        <div className="font-semibold text-sky-900">
                          {formatDayValue(row.cutiTerpakaiTahun)} hari
                        </div>
                        {row.cutiMenungguTahun > 0 && (
                          <div className="text-[10px] text-amber-700 font-medium">
                            +{formatDayValue(row.cutiMenungguTahun)} menunggu
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded border text-xs font-bold ${
                            row.sisaCuti <= 0
                              ? 'bg-red-100 text-red-900 border-red-200'
                              : row.sisaCuti <= 3
                                ? 'bg-amber-100 text-amber-900 border-amber-200'
                                : 'bg-emerald-100 text-emerald-900 border-emerald-200'
                          }`}
                        >
                          {formatDayValue(row.sisaCuti)} hari
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        {row.ijinTelatCount > 0 ? (
                          <div>
                            <div className="font-semibold text-amber-900">
                              {row.ijinTelatCount}x
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {formatMinutesAsReadable(row.ijinTelatMenit)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        {row.ijinTidakMasukCount > 0 ? (
                          <div>
                            <div className="font-semibold text-rose-900">
                              {row.ijinTidakMasukCount}x
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {formatDayValue(row.ijinTidakMasukHari)} hari
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailRow(row)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold"
                          >
                            Rincian
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openCreateModal(row.employee.id)}
                              className="px-2 py-1 rounded-lg bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 text-[11px] font-semibold"
                              title={`Catat cuti/ijin untuk ${row.employee.nama}`}
                            >
                              + Catat
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-200">
            {filteredSummaryRows.map((row) => (
              <div key={row.employee.id} className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {row.employee.nama}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {KPI_POSITION_META[row.employee.posisi].label} · Kuota {row.kuotaTahunan} hari
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded border text-xs font-bold tabular-nums ${
                      row.sisaCuti <= 0
                        ? 'bg-red-100 text-red-900 border-red-200'
                        : row.sisaCuti <= 3
                          ? 'bg-amber-100 text-amber-900 border-amber-200'
                          : 'bg-emerald-100 text-emerald-900 border-emerald-200'
                    }`}
                  >
                    Sisa {formatDayValue(row.sisaCuti)} hr
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums bg-slate-50 rounded-lg p-2">
                  <div>
                    <div className="text-slate-500">Cuti Pakai</div>
                    <div className="font-bold text-sky-900">
                      {formatDayValue(row.cutiTerpakaiTahun)} hr
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Telat</div>
                    <div className="font-bold text-amber-900">
                      {row.ijinTelatCount}x ({row.ijinTelatMenit}m)
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Tdk Masuk</div>
                    <div className="font-bold text-rose-900">
                      {row.ijinTidakMasukCount}x ({formatDayValue(row.ijinTidakMasukHari)}h)
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailRow(row)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    Rincian
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openCreateModal(row.employee.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#0F3D24] text-amber-300 text-xs font-semibold"
                    >
                      + Catat
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: RIWAYAT CATATAN */}
      {currentTab === 'riwayat' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0F3D24] text-emerald-50">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold">Tanggal</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Karyawan & Posisi</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-32">Jenis</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-28">Durasi</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Alasan</th>
                  <th className="py-2.5 px-3 text-center font-semibold w-28">Status</th>
                  {canManage && (
                    <th className="py-2.5 px-3 text-right font-semibold w-32">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredHistoryRecords.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 7 : 6} className="py-8 text-center text-slate-500">
                      Belum ada catatan cuti atau ijin pada filter yang dipilih.
                    </td>
                  </tr>
                ) : (
                  filteredHistoryRecords.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800">
                        {formatShortDateId(rec.tanggalMulai)}
                        {rec.tanggalSelesai !== rec.tanggalMulai && (
                          <span className="text-slate-500">
                            {' '}
                            – {formatShortDateId(rec.tanggalSelesai)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{rec.employeeName}</div>
                        <div className="text-[11px] text-slate-500">
                          {KPI_POSITION_META[rec.posisi].label}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${getTypeBadgeStyle(
                            rec.tipe,
                          )}`}
                        >
                          {LEAVE_TYPE_META[rec.tipe].shortLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                        {rec.tipe === 'IJIN_TELAT'
                          ? formatMinutesAsReadable(rec.menitTelat)
                          : `${formatDayValue(rec.jumlahHari)} hari`}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">
                        {rec.alasan || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${getStatusBadgeStyle(
                            rec.status,
                          )}`}
                        >
                          {rec.status}
                        </span>
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {confirmDeleteId === rec.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteRecord(rec.id)}
                                className="px-2 py-1 rounded bg-red-700 text-white text-[11px] font-semibold"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded border border-slate-300 text-slate-700 text-[11px]"
                              >
                                Batal
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditModal(rec)}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold"
                              >
                                Ubah
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(rec.id)}
                                className="p-1.5 rounded-lg text-red-700 hover:bg-red-50"
                                aria-label="Hapus catatan"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-200">
            {filteredHistoryRecords.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Belum ada catatan cuti atau ijin pada filter yang dipilih.
              </div>
            ) : (
              filteredHistoryRecords.map((rec) => (
                <div key={rec.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {rec.employeeName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatShortDateId(rec.tanggalMulai)}
                        {rec.tanggalSelesai !== rec.tanggalMulai
                          ? ` – ${formatShortDateId(rec.tanggalSelesai)}`
                          : ''}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded border text-[10px] font-semibold ${getTypeBadgeStyle(
                        rec.tipe,
                      )}`}
                    >
                      {LEAVE_TYPE_META[rec.tipe].shortLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-slate-800">
                      {rec.tipe === 'IJIN_TELAT'
                        ? formatMinutesAsReadable(rec.menitTelat)
                        : `${formatDayValue(rec.jumlahHari)} hari`}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getStatusBadgeStyle(
                        rec.status,
                      )}`}
                    >
                      {rec.status}
                    </span>
                  </div>
                  {rec.alasan && <div className="text-[11px] text-slate-600">{rec.alasan}</div>}
                  {canManage && (
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(rec)}
                        className="px-3 py-1 rounded-lg border border-slate-300 text-[11px] font-semibold text-slate-700"
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRecord(rec.id)}
                        className="px-3 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MODAL CATAT / EDIT CUTI & IJIN */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingRecord ? 'Ubah Catatan Cuti / Ijin' : 'Catat Cuti / Ijin Karyawan'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 rounded-lg text-emerald-200 hover:bg-emerald-800"
                aria-label="Tutup form cuti"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveForm(e)}
              className="flex-1 overflow-y-auto p-5 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Karyawan</label>
                <select
                  required
                  value={formEmployeeId}
                  onChange={(e) => setFormEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
                >
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.nama} — {KPI_POSITION_META[emp.posisi].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis</label>
                <div className="grid grid-cols-3 gap-2">
                  {LEAVE_TYPE_LIST.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setFormTipe(t)}
                      className={`py-2 px-2 rounded-lg border text-xs font-semibold transition-colors ${
                        formTipe === t
                          ? 'bg-[#0F3D24] border-[#0F3D24] text-amber-300'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {LEAVE_TYPE_META[t].shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              {formTipe === 'CUTI' && selectedFormEmployeeSummary && (
                <div className="px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center justify-between">
                  <span>Sisa cuti tahun {activeYear}:</span>
                  <span className="font-bold tabular-nums">
                    {formatDayValue(selectedFormEmployeeSummary.sisaCuti)} /{' '}
                    {selectedFormEmployeeSummary.kuotaTahunan} hari
                  </span>
                </div>
              )}

              {formTipe === 'IJIN_TELAT' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tanggal
                      </label>
                      <input
                        type="date"
                        required
                        value={formMulai}
                        onChange={(e) => {
                          setFormMulai(e.target.value);
                          setFormSelesai(e.target.value);
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Durasi Telat (Menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        required
                        value={formMenitTelat}
                        onChange={(e) => setFormMenitTelat(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 mr-1">
                      <Clock className="w-3 h-3" /> Cepat:
                    </span>
                    {[15, 30, 45, 60, 90, 120].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFormMenitTelat(m)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-semibold tabular-nums ${
                          formMenitTelat === m
                            ? 'bg-amber-400 border-amber-500 text-[#0F3D24]'
                            : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {m} mnt
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tanggal Mulai
                      </label>
                      <input
                        type="date"
                        required
                        value={formMulai}
                        onChange={(e) => {
                          const v = e.target.value;
                          setFormMulai(v);
                          if (formSelesai < v) setFormSelesai(v);
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tanggal Selesai
                      </label>
                      <input
                        type="date"
                        required
                        min={formMulai}
                        value={formSelesai}
                        onChange={(e) => {
                          setFormSelesai(e.target.value);
                          if (e.target.value !== formMulai) setFormSetengahHari(false);
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                  </div>
                  {formMulai === formSelesai && (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSetengahHari}
                        onChange={(e) => setFormSetengahHari(e.target.checked)}
                        className="rounded border-slate-300 text-[#0F3D24] focus:ring-[#0F3D24]"
                      />
                      Setengah hari (0,5 hari)
                    </label>
                  )}
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <div className="grid grid-cols-3 gap-2">
                  {LEAVE_STATUS_LIST.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFormStatus(st)}
                      className={`py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        formStatus === st
                          ? 'bg-emerald-800 border-emerald-900 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Alasan / Keterangan
                </label>
                <textarea
                  rows={2}
                  value={formAlasan}
                  onChange={(e) => setFormAlasan(e.target.value)}
                  placeholder="Contoh: urusan keluarga, ban bocor, periksa dokter..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F3D24]/30"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 rounded-lg bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 text-xs font-bold disabled:opacity-50"
                >
                  {savingForm ? 'Menyimpan...' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL UBAH KUOTA CUTI TAHUNAN */}
      {quotaEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Kuota Cuti Tahunan</h3>
              <button
                type="button"
                onClick={() => setQuotaEmp(null)}
                className="p-1 rounded-lg text-emerald-200 hover:bg-emerald-800"
                aria-label="Tutup modal kuota"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveQuota(e)} className="p-5 space-y-3.5">
              <div className="text-xs text-slate-700">
                Karyawan: <span className="font-bold text-slate-900">{quotaEmp.nama}</span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jatah Cuti per Tahun (Hari)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  required
                  value={quotaValue}
                  onChange={(e) => setQuotaValue(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono font-bold text-slate-900 tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQuotaEmp(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingQuota}
                  className="px-3.5 py-2 rounded-lg bg-[#0F3D24] text-amber-300 text-xs font-bold disabled:opacity-50"
                >
                  {savingQuota ? 'Menyimpan...' : 'Simpan Kuota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL RINCIAN CUTI & IJIN KARYAWAN */}
      {detailRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">{detailRow.employee.nama}</h3>
                <p className="text-xs text-emerald-200 mt-0.5">
                  {KPI_POSITION_META[detailRow.employee.posisi].label} · Tahun {activeYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="p-1 rounded-lg text-emerald-200 hover:bg-emerald-800"
                aria-label="Tutup rincian"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center tabular-nums">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Kuota</div>
                  <div className="mt-1 text-lg font-bold text-slate-900">
                    {detailRow.kuotaTahunan} hr
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
                  <div className="text-[10px] font-semibold text-sky-700 uppercase">Terpakai</div>
                  <div className="mt-1 text-lg font-bold text-sky-900">
                    {formatDayValue(detailRow.cutiTerpakaiTahun)} hr
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <div className="text-[10px] font-semibold text-emerald-700 uppercase">Sisa Cuti</div>
                  <div className="mt-1 text-lg font-bold text-emerald-900">
                    {formatDayValue(detailRow.sisaCuti)} hr
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <div className="text-[10px] font-semibold text-amber-800 uppercase">Telat ({activeRange.modeLabel})</div>
                  <div className="mt-1 text-lg font-bold text-amber-900">
                    {detailRow.ijinTelatCount}x
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">
                  Seluruh Riwayat Tahun {activeYear} ({detailRow.yearRecords.length})
                </h4>
                {detailRow.yearRecords.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-500">
                    Belum ada catatan cuti atau ijin untuk karyawan ini di tahun {activeYear}.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100 text-slate-700">
                        <tr>
                          <th className="py-2 px-3 text-left font-semibold">Tanggal</th>
                          <th className="py-2 px-3 text-center font-semibold">Jenis</th>
                          <th className="py-2 px-3 text-center font-semibold">Durasi</th>
                          <th className="py-2 px-3 text-left font-semibold">Alasan</th>
                          <th className="py-2 px-3 text-center font-semibold">Status</th>
                          {canManage && (
                            <th className="py-2 px-3 text-right font-semibold">Aksi</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {detailRow.yearRecords.map((rec) => (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 whitespace-nowrap text-slate-800 font-medium">
                              {formatShortDateId(rec.tanggalMulai)}
                              {rec.tanggalSelesai !== rec.tanggalMulai
                                ? ` – ${formatShortDateId(rec.tanggalSelesai)}`
                                : ''}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span
                                className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${getTypeBadgeStyle(
                                  rec.tipe,
                                )}`}
                              >
                                {LEAVE_TYPE_META[rec.tipe].shortLabel}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-center font-mono text-[11px] font-semibold">
                              {rec.tipe === 'IJIN_TELAT'
                                ? formatMinutesAsReadable(rec.menitTelat)
                                : `${formatDayValue(rec.jumlahHari)} hr`}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-slate-600 max-w-[180px] truncate">
                              {rec.alasan || '-'}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span
                                className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${getStatusBadgeStyle(
                                  rec.status,
                                )}`}
                              >
                                {rec.status}
                              </span>
                            </td>
                            {canManage && (
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailRow(null);
                                    openEditModal(rec);
                                  }}
                                  className="text-[11px] font-semibold text-[#0F3D24] hover:underline"
                                >
                                  Ubah
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => {
                      const empId = detailRow.employee.id;
                      setDetailRow(null);
                      openCreateModal(empId);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#0F3D24] text-amber-300 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Catatan Baru
                  </button>
                ) : (
                  <div />
                )}
                <button
                  type="button"
                  onClick={() => setDetailRow(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
