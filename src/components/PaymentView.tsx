import React, { useMemo, useState } from 'react';
import { Download, Printer, Search, Settings2 } from 'lucide-react';
import { formatDateShort } from '../lib/dateUtils';
import {
  BillingReportSection,
  exportBillingReportExcel,
} from '../lib/excelExport';
import { formatRupiah } from '../lib/transactionUtils';
import { roundQty } from '../lib/lotUtils';
import { OverStapelLog, StockJenis, TARIF_PEMBAYARAN_PER_ZAK, TransactionDetail } from '../types/wms';

interface PaymentViewProps {
  transactions: TransactionDetail[];
  overStapelLogs?: OverStapelLog[];
}

interface PaymentItemRow extends Omit<TransactionDetail, 'sumber'> {
  sumber?: TransactionDetail['sumber'] | 'Over Stapel';
}

const BILLING_SETTINGS_KEY = 'wms_billing_template_v1';

interface BillingTemplateSettings {
  companyName: string;
  branchLabel: string;
  adminGudang: string;
  kepalaGudang: string;
  tkbm: string;
}

const DEFAULT_BILLING_SETTINGS: BillingTemplateSettings = {
  companyName: 'PT. BUKIT MEGA MASABADI',
  branchLabel: 'SEMARANG',
  adminGudang: 'MONICA',
  kepalaGudang: 'MURTI CAHYONO',
  tkbm: 'SRIYANTO',
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatBillingDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return ymd;
  const monthIdx = Number(m[2]) - 1;
  const monthName = SHORT_MONTHS[monthIdx] ?? m[2];
  return `${m[3]}-${monthName}-${m[1]}`;
}

function formatDurationHHMM(jamMulai?: string, jamSelesai?: string, durasiMenit?: number): string {
  const m1 = /^(\d{1,2}):(\d{2})$/.exec((jamMulai || '').trim());
  const m2 = /^(\d{1,2}):(\d{2})$/.exec((jamSelesai || '').trim());
  if (m1 && m2) {
    const startMin = Number(m1[1]) * 60 + Number(m1[2]);
    const endMin = Number(m2[1]) * 60 + Number(m2[2]);
    const diff = endMin >= startMin ? endMin - startMin : 24 * 60 - startMin + endMin;
    const hrs = Math.floor(diff / 60);
    const mins = diff % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }
  if (typeof durasiMenit === 'number' && durasiMenit > 0) {
    const hrs = Math.floor(durasiMenit / 60);
    const mins = durasiMenit % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }
  return '';
}

function loadBillingSettings(): BillingTemplateSettings {
  try {
    const raw = localStorage.getItem(BILLING_SETTINGS_KEY);
    if (!raw) return DEFAULT_BILLING_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BillingTemplateSettings>;
    return {
      companyName: parsed.companyName?.trim() || DEFAULT_BILLING_SETTINGS.companyName,
      branchLabel: parsed.branchLabel?.trim() || DEFAULT_BILLING_SETTINGS.branchLabel,
      adminGudang: parsed.adminGudang?.trim() || DEFAULT_BILLING_SETTINGS.adminGudang,
      kepalaGudang: parsed.kepalaGudang?.trim() || DEFAULT_BILLING_SETTINGS.kepalaGudang,
      tkbm: parsed.tkbm?.trim() || DEFAULT_BILLING_SETTINGS.tkbm,
    };
  } catch {
    return DEFAULT_BILLING_SETTINGS;
  }
}

const JENIS_LIST: StockJenis[] = ['Bukit', 'Alokasi', 'Tokoplas'];

const SECTION_STYLES: Record<
  StockJenis,
  { headerClass: string; title: string; excelBg: string; excelText: string }
> = {
  Bukit: {
    headerClass: 'bg-[#0F3D24] text-white',
    title: 'Rincian Pembayaran — Bukit',
    excelBg: 'FF0F3D24',
    excelText: 'FFFFFFFF',
  },
  Alokasi: {
    headerClass: 'bg-emerald-800 text-white',
    title: 'Rincian Pembayaran — Alokasi',
    excelBg: 'FF065F46',
    excelText: 'FFFFFFFF',
  },
  Tokoplas: {
    headerClass: 'bg-amber-400 text-[#0F3D24]',
    title: 'Rincian Pembayaran — Tokoplas',
    excelBg: 'FFFACC15',
    excelText: 'FF0F3D24',
  },
};

export const PaymentView: React.FC<PaymentViewProps> = ({
  transactions,
  overStapelLogs = [],
}) => {
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [jenisTab, setJenisTab] = useState<'Semua' | StockJenis>('Semua');
  const [showBillingConfig, setShowBillingConfig] = useState(false);
  const [billingSettings, setBillingSettings] = useState<BillingTemplateSettings>(() =>
    loadBillingSettings(),
  );

  const updateBillingSetting = (field: keyof BillingTemplateSettings, value: string) => {
    setBillingSettings((prev) => {
      const next = { ...prev, [field]: value };
      try {
        localStorage.setItem(BILLING_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const toLocalYmd = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const applyQuickPreset = (preset: 'today' | 'yesterday' | 'month' | 'reset') => {
    const now = new Date();
    const todayStr = toLocalYmd(now);
    if (preset === 'today') {
      setMonthFilter('');
      setStartDate(todayStr);
      setEndDate(todayStr);
      return;
    }
    if (preset === 'yesterday') {
      const prev = new Date(now);
      prev.setDate(prev.getDate() - 1);
      const yest = toLocalYmd(prev);
      setMonthFilter('');
      setStartDate(yest);
      setEndDate(yest);
      return;
    }
    if (preset === 'month') {
      const ym = todayStr.slice(0, 7);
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
    return transactions.filter((t) => {
      if (monthFilter && !t.tanggal.startsWith(monthFilter)) return false;
      if (startDate && t.tanggal < startDate) return false;
      if (endDate && t.tanggal > endDate) return false;
      if (
        q &&
        !t.noTransaksiSage.toLowerCase().includes(q) &&
        !t.noDo.toLowerCase().includes(q) &&
        !t.namaBarang.toLowerCase().includes(q) &&
        !t.kerani.toLowerCase().includes(q) &&
        !(t.sumber || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [transactions, monthFilter, startDate, endDate, search]);

  const filteredOverStapel = useMemo<PaymentItemRow[]>(() => {
    const q = search.toLowerCase().trim();
    return overStapelLogs
      .filter((o) => {
        if (monthFilter && !o.tanggal.startsWith(monthFilter)) return false;
        if (startDate && o.tanggal < startDate) return false;
        if (endDate && o.tanggal > endDate) return false;
        if (
          q &&
          !o.namaBarang.toLowerCase().includes(q) &&
          !(o.catatan || '').toLowerCase().includes(q) &&
          !'over stapel'.includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map((o) => ({
        id: `ost_pay_${o.id}`,
        ownerId: o.ownerId || 'default',
        tanggal: o.tanggal,
        noTransaksiSage: 'Over Stapel',
        noDo: '-',
        kodeSku: '-',
        namaBarang: o.namaBarang,
        jumlahZak: o.jumlahZak,
        jamMulai: '',
        jamSelesai: '',
        lamaWaktu: '',
        durasiMenit: 0,
        kerani: o.catatan || '',
        jenis: 'Bukit' as StockJenis,
        sumber: 'Over Stapel' as const,
        referensiId: o.id,
        diisiOlehJabatan: o.diisiOlehJabatan,
      }));
  }, [overStapelLogs, monthFilter, startDate, endDate, search]);

  const combinedRows = useMemo<PaymentItemRow[]>(
    () =>
      [...filtered, ...filteredOverStapel].sort((a, b) =>
        b.tanggal.localeCompare(a.tanggal),
      ),
    [filtered, filteredOverStapel],
  );

  const groupedByJenis = useMemo(() => {
    const map: Record<StockJenis, PaymentItemRow[]> = {
      Bukit: [],
      Alokasi: [],
      Tokoplas: [],
    };
    for (const t of combinedRows) {
      map[t.jenis].push(t);
    }
    return map;
  }, [combinedRows]);

  const summaryByJenis = useMemo(() => {
    return JENIS_LIST.map((j) => {
      const list = groupedByJenis[j];
      const totalZak = roundQty(list.reduce((s, r) => s + r.jumlahZak, 0));
      const totalBiaya = Math.round(totalZak * TARIF_PEMBAYARAN_PER_ZAK);
      return {
        jenis: j,
        jumlahTransaksi: list.length,
        totalZak,
        tarif: TARIF_PEMBAYARAN_PER_ZAK,
        totalBiaya,
      };
    });
  }, [groupedByJenis]);

  const grandTotal = useMemo(() => {
    return summaryByJenis.reduce(
      (acc, r) => {
        acc.transaksi += r.jumlahTransaksi;
        acc.zak = roundQty(acc.zak + r.totalZak);
        acc.biaya += r.totalBiaya;
        return acc;
      },
      { transaksi: 0, zak: 0, biaya: 0 },
    );
  }, [summaryByJenis]);

  // Export Excel Rincian Biaya Penagihan sesuai template Laporan Bongkar Muat Harian
  const exportExcel = async () => {
    const today = toLocalYmd(new Date());
    const uniqueDates = Array.from(new Set(combinedRows.map((t) => t.tanggal).filter(Boolean)));

    let dateLabel = 'Semua Periode';
    let totalZakHeaderLabel = 'TOTAL ZAK';
    let fileSuffix = today;

    if (startDate && endDate) {
      if (startDate === endDate) {
        dateLabel = formatBillingDate(startDate);
        totalZakHeaderLabel = 'TOTAL ZAK HARIAN';
        fileSuffix = startDate;
      } else {
        dateLabel = `${formatBillingDate(startDate)} s/d ${formatBillingDate(endDate)}`;
        totalZakHeaderLabel = 'TOTAL ZAK PERIODE';
        fileSuffix = `${startDate}_sd_${endDate}`;
      }
    } else if (startDate) {
      dateLabel = `Mulai ${formatBillingDate(startDate)}`;
      totalZakHeaderLabel = 'TOTAL ZAK PERIODE';
      fileSuffix = startDate;
    } else if (endDate) {
      dateLabel = `Sampai ${formatBillingDate(endDate)}`;
      totalZakHeaderLabel = 'TOTAL ZAK PERIODE';
      fileSuffix = endDate;
    } else if (monthFilter) {
      dateLabel = monthFilter;
      totalZakHeaderLabel = 'TOTAL ZAK BULANAN';
      fileSuffix = monthFilter;
    } else if (uniqueDates.length === 1) {
      dateLabel = formatBillingDate(uniqueDates[0]);
      totalZakHeaderLabel = 'TOTAL ZAK HARIAN';
      fileSuffix = uniqueDates[0];
    }

    const isOutboundRow = (t: PaymentItemRow) =>
      t.sumber === 'Barang Keluar' || t.sumber === 'Muat';

    const letters = ['A', 'B', 'C'];
    const sections: BillingReportSection[] = JENIS_LIST.map((j, idx) => {
      const list = groupedByJenis[j];
      const items = list.map((r) => {
        const outbound = isOutboundRow(r);
        const bongkar = !outbound ? r.jumlahZak : 0;
        const muat = outbound ? r.jumlahZak : 0;
        return {
          transaksiSage: r.noTransaksiSage?.trim() || '-',
          noDo: outbound ? r.noDo?.trim() || '-' : '-',
          namaBarang: r.namaBarang,
          bongkar,
          muat,
          total: roundQty(bongkar + muat),
          mulai: r.jamMulai && r.jamMulai !== '-' ? r.jamMulai : '',
          selesai: r.jamSelesai && r.jamSelesai !== '-' ? r.jamSelesai : '',
          lamaWaktu: formatDurationHHMM(r.jamMulai, r.jamSelesai, r.durasiMenit),
          kerani: r.kerani && r.kerani !== '-' ? r.kerani : '',
        };
      });

      const totalBongkar = roundQty(items.reduce((s, it) => s + it.bongkar, 0));
      const totalMuat = roundQty(items.reduce((s, it) => s + it.muat, 0));
      const totalZak = roundQty(totalBongkar + totalMuat);
      const totalBiaya = Math.round(totalZak * TARIF_PEMBAYARAN_PER_ZAK);

      return {
        prefixLetter: letters[idx],
        jenisLabel: j.toUpperCase(),
        items,
        totalBongkar,
        totalMuat,
        totalZak,
        totalBiaya,
      };
    });

    const grandBongkar = roundQty(sections.reduce((s, sec) => s + sec.totalBongkar, 0));
    const grandMuat = roundQty(sections.reduce((s, sec) => s + sec.totalMuat, 0));
    const grandTotalZak = roundQty(grandBongkar + grandMuat);
    const grandTotalBiaya = Math.round(grandTotalZak * TARIF_PEMBAYARAN_PER_ZAK);

    await exportBillingReportExcel(`rincian-biaya-penagihan-${fileSuffix}.xlsx`, {
      companyName: billingSettings.companyName.trim() || DEFAULT_BILLING_SETTINGS.companyName,
      reportTitle: 'LAPORAN BONGKAR MUAT HARIAN',
      branchLabel: billingSettings.branchLabel.trim() || DEFAULT_BILLING_SETTINGS.branchLabel,
      dateLabel,
      totalZakHeaderLabel,
      tarifPerZak: TARIF_PEMBAYARAN_PER_ZAK,
      grandBongkar,
      grandMuat,
      grandTotalZak,
      grandTotalBiaya,
      sections,
      signatories: {
        adminGudang: billingSettings.adminGudang,
        kepalaGudang: billingSettings.kepalaGudang,
        tkbm: billingSettings.tkbm,
      },
    });
  };

  const visibleJenis = jenisTab === 'Semua' ? JENIS_LIST : [jenisTab];

  return (
    <div className="space-y-5">
      {/* KPI Pembayaran per Jenis + Grand Total */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {summaryByJenis.map((s) => (
          <div key={s.jenis} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">Pembayaran {s.jenis}</span>
              <span className="font-mono tabular-nums text-slate-500">{s.jumlahTransaksi} trx</span>
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-emerald-900 mt-1.5">
              {formatRupiah(s.totalBiaya)}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
              {s.totalZak.toLocaleString('id-ID')} zak × {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)}
            </div>
          </div>
        ))}

        <div className="bg-[#0F3D24] text-white border border-emerald-950 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-emerald-200">
            <span className="font-semibold">Total Pembayaran Keseluruhan</span>
            <span className="font-mono tabular-nums">{grandTotal.transaksi} trx</span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-300 mt-1.5">
            {formatRupiah(grandTotal.biaya)}
          </div>
          <div className="text-xs font-mono tabular-nums text-emerald-200 mt-0.5">
            {grandTotal.zak.toLocaleString('id-ID')} zak × {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3 no-print">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No Sage, No DO, barang, kerani..."
                className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-full"
              />
            </div>

            <div className="flex flex-wrap items-center p-1 bg-slate-100 rounded-lg self-start">
              {(['Semua', ...JENIS_LIST] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setJenisTab(tab)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    jenisTab === tab ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'Semua' ? 'Semua (Terpisah)' : tab}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowBillingConfig((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border whitespace-nowrap ${
                showBillingConfig
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              Format Tagihan
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
          </div>
        </div>

        {/* Filter Tanggal Harian / Rentang / Bulan */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>Dari</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setMonthFilter('');
                  setStartDate(e.target.value);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setMonthFilter('');
                  setEndDate(e.target.value);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>Bulan</span>
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => handleMonthChange(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono bg-white text-slate-800"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyQuickPreset('today')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('yesterday')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
            >
              Kemarin
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset('month')}
              className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
            >
              Bulan Ini
            </button>
            {(startDate || endDate || monthFilter || search) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  applyQuickPreset('reset');
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold border border-amber-200 bg-amber-50 rounded-lg text-amber-900 hover:bg-amber-100"
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>

        {/* Pengaturan Header Perusahaan & Nama TTD Tagihan */}
        {showBillingConfig && (
          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 bg-slate-50 p-3 rounded-lg">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Perusahaan</label>
              <input
                type="text"
                value={billingSettings.companyName}
                onChange={(e) => updateBillingSetting('companyName', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cabang</label>
              <input
                type="text"
                value={billingSettings.branchLabel}
                onChange={(e) => updateBillingSetting('branchLabel', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Admin Gudang</label>
              <input
                type="text"
                value={billingSettings.adminGudang}
                onChange={(e) => updateBillingSetting('adminGudang', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kepala Gudang</label>
              <input
                type="text"
                value={billingSettings.kepalaGudang}
                onChange={(e) => updateBillingSetting('kepalaGudang', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Penerima (TKBM)</label>
              <input
                type="text"
                value={billingSettings.tkbm}
                onChange={(e) => updateBillingSetting('tkbm', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
            </div>
          </div>
        )}
      </div>

      {/* Ringkasan Tabel Per Jenis */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-emerald-950">
            Rekapitulasi Perhitungan Biaya (Jumlah Zak × Rp 130)
          </h3>
          <span className="text-xs font-mono font-semibold text-emerald-800">
            Tarif: {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)} / zak
          </span>
        </div>
        <div className="md:hidden divide-y divide-slate-100">
          {summaryByJenis.map((row) => (
            <div key={row.jenis} className="p-3.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">{row.jenis}</div>
                <div className="text-[11px] font-mono text-slate-500">
                  {row.jumlahTransaksi} trx · {row.totalZak.toLocaleString('id-ID')} zak
                </div>
              </div>
              <div className="text-right font-mono text-xs font-bold text-emerald-800">
                {formatRupiah(row.totalBiaya)}
              </div>
            </div>
          ))}
          <div className="p-3.5 bg-amber-50 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[#0F3D24]">GRAND TOTAL</div>
              <div className="text-[11px] font-mono text-slate-700">
                {grandTotal.transaksi} trx · {grandTotal.zak.toLocaleString('id-ID')} zak
              </div>
            </div>
            <div className="text-right font-mono text-sm font-bold text-[#0F3D24]">
              {formatRupiah(grandTotal.biaya)}
            </div>
          </div>
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Jenis Transaksi</th>
                <th className="py-2.5 px-4 font-semibold text-right">Jumlah Transaksi</th>
                <th className="py-2.5 px-4 font-semibold text-right">Total Zak</th>
                <th className="py-2.5 px-4 font-semibold text-right">Tarif / Zak</th>
                <th className="py-2.5 px-4 font-semibold text-right">Total Pembayaran</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summaryByJenis.map((row) => (
                <tr key={row.jenis} className="hover:bg-emerald-50/30">
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{row.jenis}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {row.jumlahTransaksi.toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {row.totalZak.toLocaleString('id-ID')} zak
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    {formatRupiah(row.tarif)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-800">
                    {formatRupiah(row.totalBiaya)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-amber-50 border-t border-slate-200 font-bold text-xs">
              <tr>
                <td className="py-3 px-4 text-[#0F3D24]">GRAND TOTAL (BUKIT + ALOKASI + TOKOPLAS)</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F3D24]">
                  {grandTotal.transaksi.toLocaleString('id-ID')}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F3D24]">
                  {grandTotal.zak.toLocaleString('id-ID')} zak
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F3D24]">
                  {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-sm text-[#0F3D24]">
                  {formatRupiah(grandTotal.biaya)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Tabel Detail Pembayaran Terpisah Per Jenis */}
      <div className="space-y-5">
        {visibleJenis.map((j) => {
          const rows = groupedByJenis[j];
          const totalZak = roundQty(rows.reduce((s, r) => s + r.jumlahZak, 0));
          const totalBiaya = Math.round(totalZak * TARIF_PEMBAYARAN_PER_ZAK);
          const style = SECTION_STYLES[j];

          return (
            <section key={j} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className={`px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 ${style.headerClass}`}>
                <div className="font-semibold text-sm">{style.title}</div>
                <div className="text-xs font-mono tabular-nums font-bold">
                  {totalZak.toLocaleString('id-ID')} zak × {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)} ={' '}
                  {formatRupiah(totalBiaya)}
                </div>
              </div>

              <div className="md:hidden divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Belum ada data pembayaran untuk kategori {j}.
                  </div>
                ) : (
                  rows.map((item) => (
                    <div key={item.id} className="p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {formatDateShort(item.tanggal)} · {item.sumber || 'Barang Masuk'}
                          </div>
                          <div className="text-xs font-bold text-slate-900 mt-0.5">{item.namaBarang}</div>
                          <div className="text-[11px] font-mono text-slate-600">
                            Sage: {item.noTransaksiSage || '-'} · DO: {item.noDo || '-'}
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="text-xs font-bold text-emerald-800">
                            {formatRupiah(item.jumlahZak * TARIF_PEMBAYARAN_PER_ZAK)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {item.jumlahZak.toLocaleString('id-ID')} zak
                          </div>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {item.jamMulai || '-'}–{item.jamSelesai || '-'} ({item.lamaWaktu || '-'}) · Kerani: {item.kerani || '-'}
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
                      <th className="py-3 px-4 font-semibold">Sumber</th>
                      <th className="py-3 px-4 font-semibold">No Transaksi Sage</th>
                      <th className="py-3 px-4 font-semibold">No DO</th>
                      <th className="py-3 px-4 font-semibold">Nama Barang</th>
                      <th className="py-3 px-4 font-semibold text-center">Jam Mulai - Selesai</th>
                      <th className="py-3 px-4 font-semibold">Lama Waktu</th>
                      <th className="py-3 px-4 font-semibold">Kerani</th>
                      <th className="py-3 px-4 font-semibold text-right">Jumlah Zak</th>
                      <th className="py-3 px-4 font-semibold text-right">Tarif</th>
                      <th className="py-3 px-4 font-semibold text-right">Total Biaya</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-8 text-center text-slate-500">
                          Belum ada data pembayaran untuk kategori {j}.
                        </td>
                      </tr>
                    ) : (
                      rows.map((item) => (
                        <tr key={item.id} className="hover:bg-emerald-50/30">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                            {formatDateShort(item.tanggal)}
                          </td>
                          <td className="py-2.5 px-4 font-semibold">
                            <span
                              className={
                                item.sumber === 'Over Stapel'
                                  ? 'text-purple-700'
                                  : item.sumber === 'Barang Keluar'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }
                            >
                              {item.sumber || 'Barang Masuk'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-amber-800">
                            {item.noTransaksiSage || '-'}
                          </td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{item.noDo || '-'}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-800">{item.namaBarang}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-center text-slate-700">
                            {item.jamMulai || '-'} – {item.jamSelesai || '-'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{item.lamaWaktu || '-'}</td>
                          <td className="py-2.5 px-4 text-slate-700">{item.kerani || '-'}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right font-semibold text-slate-900">
                            {item.jumlahZak.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600">
                            {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right font-bold text-emerald-800">
                            {formatRupiah(item.jumlahZak * TARIF_PEMBAYARAN_PER_ZAK)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {rows.length > 0 && (
                    <tfoot className="bg-amber-50/70 border-t border-slate-200 font-bold text-xs">
                      <tr>
                        <td colSpan={8} className="py-2.5 px-4 text-slate-800">
                          Subtotal Pembayaran {j} ({rows.length} transaksi)
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {totalZak.toLocaleString('id-ID')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {formatRupiah(TARIF_PEMBAYARAN_PER_ZAK)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-900">
                          {formatRupiah(totalBiaya)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
