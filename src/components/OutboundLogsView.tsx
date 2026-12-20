import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarArrowUp,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateShort, formatMonthShort, getLocalTodayIso } from '../lib/dateUtils';
import { exportExcelWorkbook } from '../lib/excelExport';
import { FifoRecommendResult } from '../lib/fifoEngine';
import { formatLotForExcel, matchesLotSearch, roundQty } from '../lib/lotUtils';
import {
  createDirectOutboundEntry,
  fetchFifoRecommendation,
  removeOutboundLog,
  updateOutboundLog,
} from '../services/wmsService';
import { KG_PER_ZAK, MasterCustomer, MasterSku, OutboundLog, StockBatch, StockJenis } from '../types/wms';
import { LotBadges } from './LotBadges';

interface OutboundLogsViewProps {
  logs: OutboundLog[];
  skus?: MasterSku[];
  batches?: StockBatch[];
  customers?: MasterCustomer[];
  canManage?: boolean;
  onProcessOutbound?: () => void;
  onReload: () => Promise<void>;
}

export const OutboundLogsView: React.FC<OutboundLogsViewProps> = ({
  logs,
  skus = [],
  batches = [],
  customers = [],
  canManage = true,
  onProcessOutbound,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [jenisFilter, setJenisFilter] = useState('Semua');
  const [metodeFilter, setMetodeFilter] = useState<'Semua' | 'FIFO Otomatis' | 'Request Lokasi'>('Semua');
  const [monthFilter, setMonthFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Quick Input Jam Mulai & Jam Selesai (plus Checker opsional)
  const [quickTimeLog, setQuickTimeLog] = useState<OutboundLog | null>(null);
  const [quickJamMulai, setQuickJamMulai] = useState('');
  const [quickJamSelesai, setQuickJamSelesai] = useState('');
  const [quickChecker, setQuickChecker] = useState('');
  const [quickTimeError, setQuickTimeError] = useState('');

  // Edit penuh data Barang Keluar
  const [editing, setEditing] = useState<OutboundLog | null>(null);
  const [editTanggal, setEditTanggal] = useState('');
  const [editNoDo, setEditNoDo] = useState('');
  const [editKodeSku, setEditKodeSku] = useState('');
  const [editNamaBarang, setEditNamaBarang] = useState('');
  const [editCustomer, setEditCustomer] = useState('');
  const [editUnit, setEditUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [editQtyStr, setEditQtyStr] = useState<string>('1');
  const [editLokasi, setEditLokasi] = useState('');
  const [editLot, setEditLot] = useState('');
  const [editChecker, setEditChecker] = useState('');
  const [editJenis, setEditJenis] = useState<StockJenis>('Bukit');
  const [editMetode, setEditMetode] = useState<'FIFO Otomatis' | 'Request Lokasi'>('FIFO Otomatis');
  const [editJamMulai, setEditJamMulai] = useState('');
  const [editJamSelesai, setEditJamSelesai] = useState('');
  const [editTransporter, setEditTransporter] = useState('');
  const [editNoMobil, setEditNoMobil] = useState('');
  const [editNamaSopir, setEditNamaSopir] = useState('');
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);

  // Hapus data Barang Keluar
  const [deleting, setDeleting] = useState<OutboundLog | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Tambah Barang Keluar langsung (FIFO Otomatis / Request Lokasi)
  const [createOpen, setCreateOpen] = useState(false);
  const [createTanggal, setCreateTanggal] = useState(() => getLocalTodayIso());
  const [createNoDo, setCreateNoDo] = useState('');
  const [createKodeSku, setCreateKodeSku] = useState('');
  const [createNamaBarang, setCreateNamaBarang] = useState('');
  const [createCustomer, setCreateCustomer] = useState('');
  const [createCustDropOpen, setCreateCustDropOpen] = useState(false);
  const [createJenis, setCreateJenis] = useState<StockJenis>('Bukit');
  const [createUnit, setCreateUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [createQtyStr, setCreateQtyStr] = useState('10');
  const [createFifoMode, setCreateFifoMode] = useState<'fifo' | 'manual'>('fifo');
  const [createManualUnit, setCreateManualUnit] = useState<'ZAK' | 'KG'>('ZAK');
  const [createManualDrafts, setCreateManualDrafts] = useState<Record<string, string>>({});
  const [createManualOverrides, setCreateManualOverrides] = useState<Record<string, number>>({});
  const [createIncludeRestricted, setCreateIncludeRestricted] = useState(false);
  const [createRecommendation, setCreateRecommendation] = useState<FifoRecommendResult | null>(null);
  const [createLoadingFifo, setCreateLoadingFifo] = useState(false);
  const [createChecker, setCreateChecker] = useState('');
  const [createJamMulai, setCreateJamMulai] = useState('');
  const [createJamSelesai, setCreateJamSelesai] = useState('');
  const [createTransporter, setCreateTransporter] = useState('');
  const [createNoMobil, setCreateNoMobil] = useState('');
  const [createNamaSopir, setCreateNamaSopir] = useState('');
  const [createError, setCreateError] = useState('');

  const toLocalYmd = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const applyDatePreset = (preset: 'today' | '7days' | 'month' | 'reset') => {
    const now = new Date();
    const today = toLocalYmd(now);
    if (preset === 'today') {
      setMonthFilter('');
      setStartDate(today);
      setEndDate(today);
      return;
    }
    if (preset === '7days') {
      const prev = new Date(now);
      prev.setDate(prev.getDate() - 6);
      setMonthFilter('');
      setStartDate(toLocalYmd(prev));
      setEndDate(today);
      return;
    }
    if (preset === 'month') {
      const ym = today.slice(0, 7);
      const [yStr, mStr] = ym.split('-');
      const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
      setMonthFilter(ym);
      setStartDate(`${ym}-01`);
      setEndDate(`${ym}-${String(lastDay).padStart(2, '0')}`);
      return;
    }
    setMonthFilter('');
    setStartDate('');
    setEndDate('');
  };

  const handleMonthChange = (val: string) => {
    setMonthFilter(val);
    if (!val) {
      setStartDate('');
      setEndDate('');
      return;
    }
    const [yStr, mStr] = val.split('-');
    const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
    setStartDate(`${val}-01`);
    setEndDate(`${val}-${String(lastDay).padStart(2, '0')}`);
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return logs.filter((l) => {
      if (monthFilter && !l.tanggalKeluar.startsWith(monthFilter)) return false;
      if (startDate && l.tanggalKeluar < startDate) return false;
      if (endDate && l.tanggalKeluar > endDate) return false;
      if (jenisFilter !== 'Semua' && l.jenis !== jenisFilter) return false;
      if (metodeFilter !== 'Semua' && l.metodePengambilan !== metodeFilter) return false;
      if (
        q &&
        !l.kodeSku.toLowerCase().includes(q) &&
        !l.namaBarang.toLowerCase().includes(q) &&
        !l.noDo.toLowerCase().includes(q) &&
        !l.namaCustomer.toLowerCase().includes(q) &&
        !l.lokasi.toLowerCase().includes(q) &&
        !matchesLotSearch(q, l.lot, l.lotDetails)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, monthFilter, startDate, endDate, jenisFilter, metodeFilter, search]);

  const summaryTotals = useMemo(
    () => ({
      zak: roundQty(filtered.reduce((sum, l) => sum + l.jumlahZak, 0)),
      kg: roundQty(filtered.reduce((sum, l) => sum + l.jumlahKg, 0)),
    }),
    [filtered],
  );

  const openQuickTimeModal = (log: OutboundLog) => {
    setQuickTimeLog(log);
    setQuickJamMulai(log.jamMulai || '08:00');
    setQuickJamSelesai(log.jamSelesai || '09:00');
    setQuickChecker(log.checker || '');
    setQuickTimeError('');
  };

  const handleSaveQuickTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTimeLog) return;
    if (!quickJamMulai.trim() || !quickJamSelesai.trim()) {
      setQuickTimeError('Jam Mulai dan Jam Selesai wajib diisi.');
      return;
    }
    setSaving(true);
    setQuickTimeError('');
    try {
      await updateOutboundLog(quickTimeLog.id, {
        jamMulai: quickJamMulai.trim(),
        jamSelesai: quickJamSelesai.trim(),
        checker: quickChecker.trim(),
      });
      await onReload();
      setQuickTimeLog(null);
    } catch (err) {
      setQuickTimeError(err instanceof Error ? err.message : 'Gagal menyimpan jam muat.');
    } finally {
      setSaving(false);
    }
  };

  const barangOptions = useMemo(() => {
    const map = new Map<string, { kodeSku: string; namaBarang: string; stokTersediaZak: number }>();
    for (const s of skus) {
      const k = s.kodeSku.trim().toUpperCase();
      if (!k) continue;
      if (!map.has(k)) {
        map.set(k, { kodeSku: s.kodeSku.trim(), namaBarang: s.namaBarang.trim(), stokTersediaZak: 0 });
      }
    }
    for (const b of batches) {
      const k = b.kodeSku.trim().toUpperCase();
      if (!k) continue;
      const prev = map.get(k);
      const addZak = b.sisaZak > 0 && b.status === 'Tersedia' ? b.sisaZak : 0;
      if (prev) {
        prev.stokTersediaZak = roundQty(prev.stokTersediaZak + addZak);
      } else {
        map.set(k, {
          kodeSku: b.kodeSku.trim(),
          namaBarang: b.namaBarang.trim(),
          stokTersediaZak: roundQty(addZak),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.stokTersediaZak - a.stokTersediaZak);
  }, [skus, batches]);

  const customerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      const clean = (c.namaCustomer || '').trim();
      if (clean && clean !== '-' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    for (const l of logs) {
      const clean = (l.namaCustomer || '').trim();
      if (clean && clean !== '-' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [customers, logs]);

  const filteredCreateCustomers = useMemo(() => {
    const q = createCustomer.trim().toLowerCase();
    if (!q) return customerOptions;
    return customerOptions.filter((name) => name.toLowerCase().includes(q));
  }, [customerOptions, createCustomer]);

  const createParsedQty = Number(createQtyStr.replace(',', '.')) || 0;
  const computedCreateZak =
    createUnit === 'KG' ? roundQty(createParsedQty / KG_PER_ZAK) : roundQty(createParsedQty);
  const computedCreateKg =
    createUnit === 'KG' ? roundQty(createParsedQty) : roundQty(createParsedQty * KG_PER_ZAK);

  useEffect(() => {
    if (!createOpen) return;
    const cleanSku = createKodeSku.trim();
    if (!cleanSku || computedCreateZak <= 0) {
      setCreateRecommendation(null);
      setCreateLoadingFifo(false);
      return;
    }
    let cancelled = false;
    setCreateLoadingFifo(true);

    void fetchFifoRecommendation({
      batches,
      kodeSku: cleanSku,
      requestedZak: computedCreateZak,
      mode: createFifoMode,
      preferJenis: 'Semua',
      includeRestrictedAreas: createIncludeRestricted,
      manualOverrides: createManualOverrides,
    }).then((res) => {
      if (!cancelled) {
        setCreateRecommendation(res);
        setCreateLoadingFifo(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    createOpen,
    batches,
    createKodeSku,
    computedCreateZak,
    createFifoMode,
    createIncludeRestricted,
    createManualOverrides,
  ]);

  const openCreateModal = () => {
    const firstWithStock = barangOptions.find((b) => b.stokTersediaZak > 0) ?? barangOptions[0];
    setCreateTanggal(getLocalTodayIso());
    setCreateNoDo('');
    setCreateKodeSku(firstWithStock?.kodeSku || '');
    setCreateNamaBarang(firstWithStock?.namaBarang || '');
    setCreateCustomer('');
    setCreateCustDropOpen(false);
    setCreateJenis('Bukit');
    setCreateUnit('ZAK');
    setCreateQtyStr(
      firstWithStock && firstWithStock.stokTersediaZak > 0
        ? String(Math.min(50, firstWithStock.stokTersediaZak))
        : '10',
    );
    setCreateFifoMode('fifo');
    setCreateManualUnit('ZAK');
    setCreateManualDrafts({});
    setCreateManualOverrides({});
    setCreateIncludeRestricted(false);
    setCreateRecommendation(null);
    setCreateChecker('');
    setCreateJamMulai('');
    setCreateJamSelesai('');
    setCreateTransporter('');
    setCreateNoMobil('');
    setCreateNamaSopir('');
    setCreateError('');
    setCreateOpen(true);
  };

  const handleCreateSkuChange = (value: string) => {
    setCreateKodeSku(value);
    setCreateManualDrafts({});
    setCreateManualOverrides({});
    const matched = barangOptions.find((b) => b.kodeSku.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      setCreateNamaBarang(matched.namaBarang);
    }
  };

  const handleCreateNamaChange = (value: string) => {
    setCreateNamaBarang(value);
    const matched = barangOptions.find((b) => b.namaBarang.toLowerCase() === value.trim().toLowerCase());
    if (matched) {
      setCreateKodeSku(matched.kodeSku);
      setCreateManualDrafts({});
      setCreateManualOverrides({});
    }
  };

  const handleSwitchCreateUnit = (nextUnit: 'ZAK' | 'KG') => {
    if (nextUnit === createUnit) return;
    if (nextUnit === 'KG') {
      setCreateQtyStr(String(roundQty(computedCreateZak * KG_PER_ZAK)));
    } else {
      setCreateQtyStr(String(computedCreateZak));
    }
    setCreateUnit(nextUnit);
  };

  const switchCreateToManual = () => {
    if (createRecommendation) {
      const next: Record<string, number> = {};
      for (const a of createRecommendation.allocations) {
        if (a.ambilZak > 0) next[a.batchId] = a.ambilZak;
      }
      setCreateManualOverrides(next);
    }
    setCreateManualDrafts({});
    setCreateFifoMode('manual');
  };

  const handleCreateManualChange = (batchId: string, maxSisaZak: number, rawText: string) => {
    setCreateManualDrafts((prev) => ({ ...prev, [batchId]: rawText }));
    const parsed = Number(rawText.replace(',', '.'));
    if (!Number.isNaN(parsed) && parsed >= 0) {
      const zakVal = createManualUnit === 'KG' ? roundQty(parsed / KG_PER_ZAK) : roundQty(parsed);
      const clamped = Math.max(0, Math.min(maxSisaZak, zakVal));
      setCreateManualOverrides((prev) => ({ ...prev, [batchId]: clamped }));
    } else if (rawText.trim() === '') {
      setCreateManualOverrides((prev) => ({ ...prev, [batchId]: 0 }));
    }
  };

  const getCreateManualDisplay = (batchId: string) => {
    if (Object.prototype.hasOwnProperty.call(createManualDrafts, batchId)) {
      return createManualDrafts[batchId];
    }
    const baseZak = Number(createManualOverrides[batchId] ?? 0);
    return String(createManualUnit === 'KG' ? roundQty(baseZak * KG_PER_ZAK) : roundQty(baseZak));
  };

  const handleCreateOutbound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !createTanggal.trim() ||
      !createNoDo.trim() ||
      !createKodeSku.trim() ||
      !createNamaBarang.trim() ||
      !createCustomer.trim()
    ) {
      setCreateError('Tanggal Keluar, No DO, Kode SKU, Nama Barang, dan Customer wajib diisi.');
      return;
    }
    if (computedCreateZak <= 0) {
      setCreateError('Jumlah keluar harus lebih dari 0.');
      return;
    }
    const selectedAllocations = (createRecommendation?.allocations ?? []).filter((a) => a.ambilZak > 0);
    if (selectedAllocations.length === 0) {
      setCreateError('Tidak ada alokasi batch stok yang dipilih. Pastikan stok SKU tersedia.');
      return;
    }

    setSaving(true);
    setCreateError('');
    try {
      await createDirectOutboundEntry({
        tanggalKeluar: createTanggal.trim(),
        noDo: createNoDo.trim(),
        kodeSku: createKodeSku.trim(),
        namaBarang: createNamaBarang.trim(),
        namaCustomer: createCustomer.trim(),
        jenis: createJenis,
        metodePengambilan: createFifoMode === 'fifo' ? 'FIFO Otomatis' : 'Request Lokasi',
        allocations: selectedAllocations,
        checker: createChecker.trim(),
        jamMulai: createJamMulai.trim(),
        jamSelesai: createJamSelesai.trim(),
        transporter: createTransporter.trim(),
        noMobil: createNoMobil.trim(),
        namaSopir: createNamaSopir.trim(),
      });
      await onReload();
      setCreateOpen(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Gagal menyimpan data barang keluar.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (log: OutboundLog) => {
    setEditing(log);
    setEditTanggal(log.tanggalKeluar || '');
    setEditNoDo(log.noDo || '');
    setEditKodeSku(log.kodeSku || '');
    setEditNamaBarang(log.namaBarang || '');
    setEditCustomer(log.namaCustomer || '');
    setEditUnit('ZAK');
    setEditQtyStr(String(Math.max(0.01, roundQty(log.jumlahZak || 1))));
    setEditLokasi(log.lokasi || '');
    setEditLot(log.lot || '');
    setEditChecker(log.checker || '');
    setEditJenis(log.jenis);
    setEditMetode(log.metodePengambilan || 'FIFO Otomatis');
    setEditJamMulai(log.jamMulai || '');
    setEditJamSelesai(log.jamSelesai || '');
    setEditTransporter(log.transporter || '');
    setEditNoMobil(log.noMobil || '');
    setEditNamaSopir(log.namaSopir || '');
    setEditError('');
  };

  const handleEditSkuChange = (val: string) => {
    setEditKodeSku(val);
    const matched = skus.find((s) => s.kodeSku.toLowerCase() === val.trim().toLowerCase());
    if (matched) {
      setEditNamaBarang(matched.namaBarang);
    }
  };

  const editParsedQty = Number(editQtyStr.replace(',', '.')) || 0;
  const computedEditZak = editUnit === 'KG' ? roundQty(editParsedQty / KG_PER_ZAK) : roundQty(editParsedQty);
  const computedEditKg = editUnit === 'KG' ? roundQty(editParsedQty) : roundQty(editParsedQty * KG_PER_ZAK);

  const handleSwitchEditUnit = (nextUnit: 'ZAK' | 'KG') => {
    if (nextUnit === editUnit) return;
    if (nextUnit === 'KG') {
      setEditQtyStr(String(roundQty(computedEditZak * KG_PER_ZAK)));
    } else {
      setEditQtyStr(String(computedEditZak));
    }
    setEditUnit(nextUnit);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (
      !editTanggal.trim() ||
      !editNoDo.trim() ||
      !editKodeSku.trim() ||
      !editNamaBarang.trim() ||
      !editCustomer.trim()
    ) {
      setEditError('Tanggal, No DO, Kode SKU, Nama Barang, dan Customer wajib diisi.');
      return;
    }
    if (computedEditZak <= 0) {
      setEditError('Jumlah harus lebih dari 0.');
      return;
    }

    setSaving(true);
    setEditError('');
    try {
      await updateOutboundLog(editing.id, {
        tanggalKeluar: editTanggal.trim(),
        noDo: editNoDo.trim(),
        kodeSku: editKodeSku.trim(),
        namaBarang: editNamaBarang.trim(),
        namaCustomer: editCustomer.trim(),
        jumlahZak: computedEditZak,
        jumlahKg: computedEditKg,
        lokasi: editLokasi.trim().toUpperCase(),
        lot: editLot.trim(),
        checker: editChecker.trim(),
        jenis: editJenis,
        metodePengambilan: editMetode,
        jamMulai: editJamMulai.trim(),
        jamSelesai: editJamSelesai.trim(),
        transporter: editTransporter.trim(),
        noMobil: editNoMobil.trim(),
        namaSopir: editNamaSopir.trim(),
      });
      await onReload();
      setEditing(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui data barang keluar.');
    } finally {
      setSaving(false);
    }
  };

  const openDeleteModal = (log: OutboundLog) => {
    setDeleting(log);
    setDeleteError('');
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeletingLoading(true);
    setDeleteError('');
    try {
      await removeOutboundLog(deleting.id);
      await onReload();
      setDeleting(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus data barang keluar.');
    } finally {
      setDeletingLoading(false);
    }
  };

  const exportExcel = async () => {
    const today = toLocalYmd(new Date());
    const totalZak = roundQty(filtered.reduce((sum, l) => sum + l.jumlahZak, 0));
    const totalKg = roundQty(filtered.reduce((sum, l) => sum + l.jumlahKg, 0));
    const periodLabel =
      startDate && endDate
        ? `${formatDateShort(startDate)} s/d ${formatDateShort(endDate)}`
        : startDate
          ? `Mulai ${formatDateShort(startDate)}`
          : endDate
            ? `Sampai ${formatDateShort(endDate)}`
            : monthFilter
              ? formatMonthShort(monthFilter)
              : 'Semua Tanggal';

    await exportExcelWorkbook(`barang-keluar-${today}.xlsx`, [
      {
        sheetName: 'Barang Keluar',
        title: 'LAPORAN RIWAYAT BARANG KELUAR (FIFO & REQUEST)',
        subtitle: `Periode: ${periodLabel} | Filter Jenis: ${jenisFilter} | Jumlah Pengeluaran: ${filtered.length} | Tanggal Cetak: ${formatDateShort(today)}`,
        tableName: 'TblBarangKeluar',
        columns: [
          { header: 'Tanggal Keluar', align: 'center', width: 15 },
          { header: 'No DO', width: 18 },
          { header: 'Kode SKU', width: 16 },
          { header: 'Nama Barang', width: 28 },
          { header: 'Jumlah Zak', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Jumlah Kg', align: 'right', numFmt: '#,##0.##', width: 14 },
          { header: 'Nama Customer', width: 26 },
          { header: 'Lokasi', align: 'center', width: 12 },
          { header: 'Lot (Multi Gabungan)', width: 28 },
          { header: 'Checker', width: 18 },
          { header: 'Jam Mulai', align: 'center', width: 12 },
          { header: 'Jam Selesai', align: 'center', width: 12 },
          { header: 'Angkutan', width: 22 },
          { header: 'No Mobil', align: 'center', width: 15 },
          { header: 'Supir', width: 18 },
          { header: 'Jenis', align: 'center', width: 13 },
          { header: 'Metode Pengambilan', width: 20 },
        ],
        rows: filtered.map((l) => [
          formatDateShort(l.tanggalKeluar),
          l.noDo,
          l.kodeSku,
          l.namaBarang,
          l.jumlahZak,
          l.jumlahKg,
          l.namaCustomer,
          l.lokasi,
          formatLotForExcel(l.lot, l.lotDetails),
          l.checker || '-',
          l.jamMulai || '-',
          l.jamSelesai || '-',
          l.transporter || '-',
          l.noMobil || '-',
          l.namaSopir || '-',
          l.jenis,
          l.metodePengambilan,
        ]),
        totalsRow: ['TOTAL', '', '', `${filtered.length} Data`, totalZak, totalKg, '', '', '', '', '', '', '', '', '', '', ''],
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No DO, SKU, customer, lot..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
            </div>
            <select
              value={jenisFilter}
              onChange={(e) => setJenisFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Jenis</option>
              <option value="Bukit">Bukit</option>
              <option value="Alokasi">Alokasi</option>
              <option value="Tokoplas">Tokoplas</option>
            </select>
            <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
              {(['Semua', 'FIFO Otomatis', 'Request Lokasi'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetodeFilter(m)}
                  className={`flex-1 sm:flex-none px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    metodeFilter === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m === 'FIFO Otomatis' ? 'FIFO' : m === 'Request Lokasi' ? 'Request' : 'Semua'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-[#0F3D24] whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah Barang Keluar
              </button>
            )}
            {onProcessOutbound && (
              <button
                type="button"
                onClick={onProcessOutbound}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 whitespace-nowrap"
              >
                <CalendarArrowUp className="w-3.5 h-3.5 text-emerald-700" />
                Jadwal Muat
              </button>
            )}
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-600 font-medium">Tanggal Keluar:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setMonthFilter('');
                setStartDate(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              title="Dari tanggal"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setMonthFilter('');
                setEndDate(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              title="Sampai tanggal"
            />
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white"
              title="Filter per bulan"
            />
            <button
              type="button"
              onClick={() => applyDatePreset('today')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('7days')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('month')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              Bulan Ini
            </button>
            {(monthFilter || startDate || endDate || search || jenisFilter !== 'Semua' || metodeFilter !== 'Semua') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setJenisFilter('Semua');
                  setMetodeFilter('Semua');
                  applyDatePreset('reset');
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold border border-amber-200 bg-amber-50 rounded-lg text-amber-900 hover:bg-amber-100"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 text-xs text-slate-600">
            <span>
              Menampilkan <strong className="text-slate-900">{filtered.length}</strong> transaksi keluar
            </span>
            <span className="font-mono tabular-nums font-semibold text-emerald-900">
              Total: {summaryTotals.zak.toLocaleString('id-ID')} zak · {summaryTotals.kg.toLocaleString('id-ID')} kg
            </span>
          </div>
        </div>
      </div>

      {/* Mobile Cards (HP) */}
      <div className="md:hidden space-y-3 max-h-[560px] overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            Belum ada riwayat barang keluar pada filter ini.
          </div>
        ) : (
          filtered.map((l) => (
            <div key={l.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono text-slate-500">{formatDateShort(l.tanggalKeluar)}</div>
                  <div className="font-mono font-bold text-sm text-slate-900">{l.noDo}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold text-sm text-emerald-800">{l.lokasi}</div>
                  <div className="text-[11px] text-emerald-700 font-medium">{l.metodePengambilan}</div>
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-2.5 text-xs space-y-1.5">
                <div className="font-medium text-slate-900">
                  <span className="font-mono font-semibold text-emerald-900">{l.kodeSku}</span> — {l.namaBarang}
                </div>
                <div className="text-slate-700">Customer: {l.namaCustomer}</div>
                {(l.transporter || l.noMobil || l.namaSopir || l.jamMulai || l.jamSelesai) && (
                  <div className="text-[11px] text-slate-600 space-y-0.5 pt-0.5">
                    {(l.jamMulai || l.jamSelesai) && (
                      <div className="font-mono">
                        Jam Muat: {l.jamMulai || '--:--'} – {l.jamSelesai || '--:--'}
                      </div>
                    )}
                    {(l.transporter || l.noMobil || l.namaSopir) && (
                      <div>
                        {[l.transporter, l.noMobil, l.namaSopir].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                )}
                <LotBadges lot={l.lot} lotDetails={l.lotDetails} compact />
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-600">
                  Checker: <strong className="text-slate-800">{l.checker || '-'}</strong> · {l.jenis}
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {l.jumlahZak.toLocaleString('id-ID')} zak ({l.jumlahKg.toLocaleString('id-ID')} kg)
                </span>
              </div>

              {canManage && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openQuickTimeModal(l)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      l.jamMulai && l.jamSelesai
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                        : 'border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {l.jamMulai && l.jamSelesai ? 'Ubah Jam' : 'Input Jam'}
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(l)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteModal(l)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-200 bg-red-50 text-red-800 hover:bg-red-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4 font-semibold">Tanggal &amp; No DO</th>
                <th className="py-3 px-4 font-semibold">Barang &amp; Metode</th>
                <th className="py-3 px-4 font-semibold">Customer &amp; Angkutan</th>
                <th className="py-3 px-4 font-semibold">Lokasi &amp; Lot</th>
                <th className="py-3 px-4 font-semibold text-right">Jumlah</th>
                <th className="py-3 px-4 font-semibold">Checker &amp; Jam</th>
                {canManage && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 7 : 6} className="py-10 text-center text-slate-500">
                    Belum ada riwayat barang keluar pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-emerald-50/40 align-top">
                    <td className="py-3 px-4 whitespace-nowrap space-y-0.5">
                      <div className="font-mono tabular-nums font-medium text-slate-900">
                        {formatDateShort(l.tanggalKeluar)}
                      </div>
                      <div className="font-mono font-semibold text-emerald-900">{l.noDo}</div>
                    </td>
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="font-mono font-semibold text-slate-900">{l.kodeSku}</div>
                      <div className="text-slate-800">{l.namaBarang}</div>
                      <div className="text-[11px] text-slate-500">
                        {l.jenis} · {l.metodePengambilan}
                      </div>
                    </td>
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="font-medium text-slate-800">{l.namaCustomer}</div>
                      {(l.transporter || l.noMobil || l.namaSopir) && (
                        <div className="text-[11px] text-slate-500">
                          {l.transporter || '-'}
                          {l.noMobil ? ` · ${l.noMobil}` : ''}
                          {l.namaSopir ? ` (${l.namaSopir})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 min-w-[190px] space-y-1">
                      <div className="font-mono font-bold text-emerald-800">{l.lokasi}</div>
                      <LotBadges lot={l.lot} lotDetails={l.lotDetails} compact />
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                      <div className="font-bold text-slate-900">{l.jumlahZak.toLocaleString('id-ID')} zak</div>
                      <div className="text-[11px] text-slate-500">{l.jumlahKg.toLocaleString('id-ID')} kg</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap space-y-1">
                      <div className="font-medium text-slate-800">{l.checker || '-'}</div>
                      {l.jamMulai || l.jamSelesai ? (
                        canManage ? (
                          <button
                            type="button"
                            onClick={() => openQuickTimeModal(l)}
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded"
                            title="Klik untuk ubah Jam Mulai & Jam Selesai"
                          >
                            <Clock className="w-3 h-3" />
                            {l.jamMulai || '--:--'} – {l.jamSelesai || '--:--'}
                          </button>
                        ) : (
                          <div className="text-[11px] font-mono text-slate-500">
                            {l.jamMulai || '--:--'} – {l.jamSelesai || '--:--'}
                          </div>
                        )
                      ) : canManage ? (
                        <button
                          type="button"
                          onClick={() => openQuickTimeModal(l)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200"
                        >
                          <Clock className="w-3 h-3" />
                          Input Jam
                        </button>
                      ) : (
                        <div className="text-[11px] text-slate-400">Belum input jam</div>
                      )}
                    </td>
                    {canManage && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(l)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                            title="Edit Data Barang Keluar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDeleteModal(l)}
                            className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700"
                            title="Hapus Data Barang Keluar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Edit Penuh Data Barang Keluar (Khusus Kepala Gudang & Admin) */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">Edit Data Barang Keluar</h3>
                <p className="text-[11px] text-emerald-200">
                  Mengubah Jumlah Zak otomatis menyesuaikan sisa stok pada batch FIFO terkait.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="p-5 space-y-3.5 overflow-y-auto">
              {editError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Keluar</label>
                  <input
                    type="date"
                    value={editTanggal}
                    onChange={(e) => setEditTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No DO</label>
                  <input
                    type="text"
                    value={editNoDo}
                    onChange={(e) => setEditNoDo(e.target.value)}
                    maxLength={80}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kode SKU</label>
                  <input
                    type="text"
                    list="edit-outbound-sku-list"
                    value={editKodeSku}
                    onChange={(e) => handleEditSkuChange(e.target.value)}
                    maxLength={60}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                  <datalist id="edit-outbound-sku-list">
                    {skus.map((s) => (
                      <option key={s.id} value={s.kodeSku}>
                        {s.namaBarang} ({s.grade})
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
                  <input
                    type="text"
                    value={editNamaBarang}
                    onChange={(e) => setEditNamaBarang(e.target.value)}
                    maxLength={120}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Customer</label>
                  <input
                    type="text"
                    list="edit-outbound-customer-list"
                    value={editCustomer}
                    onChange={(e) => setEditCustomer(e.target.value)}
                    maxLength={120}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                  <datalist id="edit-outbound-customer-list">
                    {Array.from(
                      new Set([
                        ...customers.map((c) => c.namaCustomer.trim()),
                        ...logs.map((l) => (l.namaCustomer || '').trim()),
                      ].filter((n) => n && n !== '-')),
                    )
                      .sort((a, b) => a.localeCompare(b))
                      .map((name) => (
                        <option key={name} value={name} />
                      ))}
                  </datalist>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Jumlah Keluar ({editUnit === 'KG' ? 'Kg' : 'Zak'})
                    </label>
                    <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => handleSwitchEditUnit('ZAK')}
                        className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                          editUnit === 'ZAK' ? 'bg-[#0F3D24] text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Zak
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchEditUnit('KG')}
                        className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                          editUnit === 'KG' ? 'bg-[#0F3D24] text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Kg
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    value={editQtyStr}
                    onChange={(e) => setEditQtyStr(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                  <div className="text-[11px] text-slate-500 font-mono mt-1">
                    {editUnit === 'KG'
                      ? `= ${computedEditZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak (${computedEditKg.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg)`
                      : `= ${computedEditKg.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg (${computedEditZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak)`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi Rak</label>
                  <input
                    type="text"
                    value={editLokasi}
                    onChange={(e) => setEditLokasi(e.target.value.toUpperCase())}
                    maxLength={40}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Lot</label>
                  <input
                    type="text"
                    value={editLot}
                    onChange={(e) => setEditLot(e.target.value)}
                    maxLength={2000}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Checker (Opsional)</label>
                  <input
                    type="text"
                    value={editChecker}
                    onChange={(e) => setEditChecker(e.target.value)}
                    maxLength={80}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis</label>
                  <select
                    value={editJenis}
                    onChange={(e) => setEditJenis(e.target.value as StockJenis)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Bukit">Bukit</option>
                    <option value="Alokasi">Alokasi</option>
                    <option value="Tokoplas">Tokoplas</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Metode Pengambilan</label>
                  <select
                    value={editMetode}
                    onChange={(e) => setEditMetode(e.target.value as 'FIFO Otomatis' | 'Request Lokasi')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="FIFO Otomatis">FIFO Otomatis</option>
                    <option value="Request Lokasi">Request Lokasi</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
                  <input
                    type="time"
                    value={editJamMulai}
                    onChange={(e) => setEditJamMulai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai</label>
                  <input
                    type="time"
                    value={editJamSelesai}
                    onChange={(e) => setEditJamSelesai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Angkutan (Transporter)</label>
                  <input
                    type="text"
                    value={editTransporter}
                    onChange={(e) => setEditTransporter(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: PT Samudera Logistik"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No Mobil</label>
                  <input
                    type="text"
                    value={editNoMobil}
                    onChange={(e) => setEditNoMobil(e.target.value.toUpperCase())}
                    maxLength={40}
                    placeholder="Contoh: H 1234 AB"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supir</label>
                  <input
                    type="text"
                    value={editNamaSopir}
                    onChange={(e) => setEditNamaSopir(e.target.value)}
                    maxLength={80}
                    placeholder="Nama supir"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Data Barang Keluar */}
      {deleting && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">Konfirmasi Hapus Barang Keluar</h3>
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="p-1 rounded text-red-100 hover:bg-red-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              {deleteError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700">
                  {deleteError}
                </div>
              )}
              <p>
                Anda yakin ingin menghapus data barang keluar{' '}
                <strong className="text-slate-900">{deleting.namaBarang}</strong> (DO{' '}
                <strong className="font-mono">{deleting.noDo}</strong>,{' '}
                <strong>{deleting.jumlahZak.toLocaleString('id-ID')} zak</strong> dari lokasi{' '}
                <strong>{deleting.lokasi}</strong>)?
              </p>
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                Sebanyak <strong>{deleting.jumlahZak.toLocaleString('id-ID')} zak</strong> akan otomatis dikembalikan ke
                stok batch FIFO terkait, Rincian Transaksi diperbarui, dan Jadwal Muatan dikembalikan ke antrian jika
                tidak ada pengeluaran tersisa pada DO ini.
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleting(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingLoading}
                  onClick={() => void handleConfirmDelete()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-700 hover:bg-red-800 text-white disabled:opacity-60"
                >
                  {deletingLoading ? 'Menghapus...' : 'Ya, Hapus Data'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal Input Cepat Jam Mulai & Jam Selesai Barang Keluar */}
      {quickTimeLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Input Jam Muat Barang Keluar</h3>
                <p className="text-[11px] text-emerald-200 font-mono">
                  {quickTimeLog.noDo} · {formatDateShort(quickTimeLog.tanggalKeluar)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickTimeLog(null)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveQuickTime(e)} className="p-5 space-y-3.5">
              {quickTimeError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {quickTimeError}
                </div>
              )}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="font-semibold text-slate-900">{quickTimeLog.namaBarang}</div>
                <div className="text-slate-600">
                  Customer: {quickTimeLog.namaCustomer} · {quickTimeLog.jumlahZak.toLocaleString('id-ID')} zak
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
                  <input
                    type="time"
                    value={quickJamMulai}
                    onChange={(e) => setQuickJamMulai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai</label>
                  <input
                    type="time"
                    value={quickJamSelesai}
                    onChange={(e) => setQuickJamSelesai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Checker (Opsional)</label>
                <input
                  type="text"
                  value={quickChecker}
                  onChange={(e) => setQuickChecker(e.target.value)}
                  maxLength={80}
                  placeholder="Nama checker muat (opsional)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setQuickTimeLog(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Jam Muat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Tambah Barang Keluar Langsung (FIFO Otomatis / Request Lokasi) */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl overflow-hidden shadow-2xl max-h-[93vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm sm:text-base font-bold">Tambah Barang Keluar</h3>
                <p className="text-[11px] text-emerald-200 mt-0.5">
                  Catat pengeluaran stok (FIFO Otomatis atau Request Lokasi); sisa stok FIFO &amp; rincian transaksi langsung diperbarui.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateOutbound(e)} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {createError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Keluar</label>
                  <input
                    type="date"
                    value={createTanggal}
                    onChange={(e) => setCreateTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No DO</label>
                  <input
                    type="text"
                    value={createNoDo}
                    onChange={(e) => setCreateNoDo(e.target.value)}
                    maxLength={80}
                    placeholder="Contoh: DO-2026-0912"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Transaksi</label>
                  <select
                    value={createJenis}
                    onChange={(e) => setCreateJenis(e.target.value as StockJenis)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Bukit">Bukit</option>
                    <option value="Alokasi">Alokasi</option>
                    <option value="Tokoplas">Tokoplas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode SKU (Pilih dari Stok / Master)
                  </label>
                  <input
                    type="text"
                    list="create-outbound-sku-list"
                    value={createKodeSku}
                    onChange={(e) => handleCreateSkuChange(e.target.value)}
                    maxLength={60}
                    placeholder="Ketik atau pilih Kode SKU"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                  <datalist id="create-outbound-sku-list">
                    {barangOptions.map((b) => (
                      <option key={b.kodeSku} value={b.kodeSku}>
                        {b.namaBarang} · Stok {b.stokTersediaZak.toLocaleString('id-ID')} zak
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Barang</label>
                  <input
                    type="text"
                    list="create-outbound-nama-list"
                    value={createNamaBarang}
                    onChange={(e) => handleCreateNamaChange(e.target.value)}
                    maxLength={120}
                    placeholder="Nama barang"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                  <datalist id="create-outbound-nama-list">
                    {barangOptions.map((b) => (
                      <option key={b.kodeSku} value={b.namaBarang}>
                        {b.kodeSku} · Stok {b.stokTersediaZak.toLocaleString('id-ID')} zak
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Customer</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={createCustomer}
                      onFocus={() => setCreateCustDropOpen(true)}
                      onBlur={() => setTimeout(() => setCreateCustDropOpen(false), 150)}
                      onChange={(e) => {
                        setCreateCustomer(e.target.value);
                        setCreateCustDropOpen(true);
                      }}
                      maxLength={120}
                      placeholder="Pilih atau ketik nama customer..."
                      className="w-full pl-3 pr-8 py-2 text-xs border border-slate-300 rounded-lg"
                      required
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCreateCustDropOpen((prev) => !prev);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
                      title="Pilih dari Master Customer"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                  {createCustDropOpen && filteredCreateCustomers.length > 0 && (
                    <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-44 overflow-y-auto">
                      {filteredCreateCustomers.map((cust) => (
                        <button
                          key={cust}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setCreateCustomer(cust);
                            setCreateCustDropOpen(false);
                          }}
                          className="w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 text-slate-800 border-b border-slate-100 last:border-b-0"
                        >
                          {cust}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Jumlah Keluar ({createUnit === 'KG' ? 'Kg' : 'Zak'})
                    </label>
                    <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => handleSwitchCreateUnit('ZAK')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          createUnit === 'ZAK' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                        }`}
                      >
                        Zak
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchCreateUnit('KG')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          createUnit === 'KG' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                        }`}
                      >
                        Kg
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    value={createQtyStr}
                    onChange={(e) => setCreateQtyStr(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                    required
                  />
                  <div className="text-[11px] text-slate-500 font-mono mt-1">
                    {createUnit === 'KG'
                      ? `= ${computedCreateZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak (${computedCreateKg.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg)`
                      : `= ${computedCreateKg.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg (${computedCreateZak.toLocaleString('id-ID', { maximumFractionDigits: 2 })} zak)`}
                  </div>
                </div>
              </div>

              {/* Pemilih Batch FIFO / Request Lokasi */}
              <div className="border border-slate-200 rounded-xl p-3.5 space-y-3 bg-slate-50/50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
                    <button
                      type="button"
                      onClick={() => setCreateFifoMode('fifo')}
                      className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        createFifoMode === 'fifo'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      FIFO Otomatis
                    </button>
                    <button
                      type="button"
                      onClick={switchCreateToManual}
                      className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        createFifoMode === 'manual'
                          ? 'bg-amber-400 text-[#0F3D24] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Request Lokasi
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    {createFifoMode === 'manual' && (
                      <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setCreateManualDrafts({});
                            setCreateManualUnit('ZAK');
                          }}
                          className={`px-2 py-1 rounded font-semibold ${
                            createManualUnit === 'ZAK' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                          }`}
                        >
                          Input Zak
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCreateManualDrafts({});
                            setCreateManualUnit('KG');
                          }}
                          className={`px-2 py-1 rounded font-semibold ${
                            createManualUnit === 'KG' ? 'bg-[#0F3D24] text-white' : 'text-slate-600'
                          }`}
                        >
                          Input Kg
                        </button>
                      </div>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createIncludeRestricted}
                        onChange={(e) => setCreateIncludeRestricted(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                      />
                      Tampilkan Perbaikan/Karantina
                    </label>
                  </div>
                </div>

                {createRecommendation && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                      !createRecommendation.isFifoCompliant || !createRecommendation.isFulfilled
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    {!createRecommendation.isFifoCompliant || !createRecommendation.isFulfilled ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1">
                      <div className="font-semibold">{createRecommendation.fifoAuditMessage}</div>
                      <div className="mt-1 text-[11px] font-mono font-semibold text-emerald-900">
                        Total Diambil: {createRecommendation.totalAllocatedZak.toLocaleString('id-ID')} /{' '}
                        {computedCreateZak.toLocaleString('id-ID')} zak (
                        {createRecommendation.totalAllocatedKg.toLocaleString('id-ID')} kg)
                      </div>
                    </div>
                  </div>
                )}

                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-emerald-50/70 text-emerald-950 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-3 font-semibold">FIFO</th>
                          <th className="py-2 px-3 font-semibold">Tgl Masuk</th>
                          <th className="py-2 px-3 font-semibold">Lokasi</th>
                          <th className="py-2 px-3 font-semibold">Lot</th>
                          <th className="py-2 px-3 font-semibold text-right">Stok</th>
                          <th className="py-2 px-3 font-semibold text-right">
                            Ambil ({createFifoMode === 'manual' && createManualUnit === 'KG' ? 'Kg' : 'Zak'})
                          </th>
                          <th className="py-2 px-3 font-semibold text-right">Sisa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {createLoadingFifo && !createRecommendation ? (
                          <tr>
                            <td colSpan={7} className="py-5 text-center text-slate-500">
                              Menghitung alokasi stok FIFO...
                            </td>
                          </tr>
                        ) : !createRecommendation || createRecommendation.allocations.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-5 text-center text-slate-500">
                              Tidak ada batch stok tersedia untuk SKU {createKodeSku || '-'}.
                            </td>
                          </tr>
                        ) : (
                          createRecommendation.allocations.map((row) => {
                            const isPicked = row.ambilZak > 0;
                            return (
                              <tr key={row.batchId} className={isPicked ? 'bg-emerald-50/50' : ''}>
                                <td className="py-2 px-3 font-mono font-bold text-amber-700">#{row.urutanFifo}</td>
                                <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                                  {formatDateShort(row.tanggalMasuk)}
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-emerald-900 whitespace-nowrap">
                                  {row.lokasiKode}
                                </td>
                                <td className="py-2 px-3 min-w-[150px]">
                                  <LotBadges lot={row.lot} lotDetails={row.lotDetails} compact />
                                </td>
                                <td className="py-2 px-3 font-mono text-right text-slate-800">
                                  {row.sisaTersediaZak.toLocaleString('id-ID')}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  {createFifoMode === 'fifo' ? (
                                    <span className={`font-mono font-bold ${isPicked ? 'text-emerald-800' : 'text-slate-400'}`}>
                                      {row.ambilZak.toLocaleString('id-ID')}
                                    </span>
                                  ) : (
                                    <div className="inline-flex items-center gap-1 justify-end">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        max={createManualUnit === 'KG' ? roundQty(row.sisaTersediaZak * KG_PER_ZAK) : row.sisaTersediaZak}
                                        value={getCreateManualDisplay(row.batchId)}
                                        onChange={(e) => handleCreateManualChange(row.batchId, row.sisaTersediaZak, e.target.value)}
                                        className="w-20 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const currentOther = Object.entries(createManualOverrides).reduce(
                                            (sum, [k, v]) => (k === row.batchId ? sum : roundQty(sum + (Number(v) || 0))),
                                            0,
                                          );
                                          const needed = Math.max(0, roundQty(computedCreateZak - currentOther));
                                          const fill = roundQty(Math.min(row.sisaTersediaZak, needed));
                                          setCreateManualDrafts((prev) => {
                                            const next = { ...prev };
                                            delete next[row.batchId];
                                            return next;
                                          });
                                          setCreateManualOverrides((prev) => ({
                                            ...prev,
                                            [row.batchId]: fill,
                                          }));
                                        }}
                                        className="px-1.5 py-1 text-[10px] font-medium bg-emerald-100 text-emerald-900 rounded"
                                      >
                                        Maks
                                      </button>
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 font-mono text-right text-slate-600">
                                  {row.sisaSetelahAmbilZak.toLocaleString('id-ID')}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai (Opsional)</label>
                  <input
                    type="time"
                    value={createJamMulai}
                    onChange={(e) => setCreateJamMulai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai (Opsional)</label>
                  <input
                    type="time"
                    value={createJamSelesai}
                    onChange={(e) => setCreateJamSelesai(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Checker (Opsional)</label>
                  <input
                    type="text"
                    value={createChecker}
                    onChange={(e) => setCreateChecker(e.target.value)}
                    maxLength={80}
                    placeholder="Nama checker"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Angkutan (Opsional)</label>
                  <input
                    type="text"
                    value={createTransporter}
                    onChange={(e) => setCreateTransporter(e.target.value)}
                    maxLength={80}
                    placeholder="Nama ekspedisi"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No Mobil (Opsional)</label>
                  <input
                    type="text"
                    value={createNoMobil}
                    onChange={(e) => setCreateNoMobil(e.target.value.toUpperCase())}
                    maxLength={40}
                    placeholder="Contoh: H 1234 AB"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supir (Opsional)</label>
                  <input
                    type="text"
                    value={createNamaSopir}
                    onChange={(e) => setCreateNamaSopir(e.target.value)}
                    maxLength={80}
                    placeholder="Nama supir"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || !createRecommendation || createRecommendation.totalAllocatedZak <= 0}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Barang Keluar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

