import ExcelJS from 'exceljs';

export interface ExcelColumnSpec {
  header: string;
  width?: number;
  numFmt?: string;
  align?: 'left' | 'center' | 'right';
}

export interface ExcelTableSheetSpec {
  sheetName: string;
  title: string;
  subtitle: string;
  tableName: string;
  columns: ExcelColumnSpec[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, '').trim();
  return (cleaned || 'Data').slice(0, 31);
}

function sanitizeTableName(name: string, index: number): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, '_');
  const safe = /^[a-zA-Z_]/.test(cleaned) ? cleaned : `Tbl_${cleaned}`;
  return `${safe.slice(0, 28)}_${index + 1}`;
}

function colLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export async function exportExcelWorkbook(
  filename: string,
  sheets: ExcelTableSheetSpec[],
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GudangPrima WMS FIFO';
  workbook.created = new Date();

  sheets.forEach((spec, sheetIdx) => {
    const sheet = workbook.addWorksheet(sanitizeSheetName(spec.sheetName), {
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    const colCount = Math.max(1, spec.columns.length);
    const lastCol = colLetter(colCount);

    // Baris 1: Judul Laporan
    sheet.mergeCells(`A1:${lastCol}1`);
    const titleCell = sheet.getCell('A1');
    titleCell.value = spec.title;
    titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F3D24' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(1).height = 28;

    // Baris 2: Subjudul / Periode & Tanggal Cetak
    sheet.mergeCells(`A2:${lastCol}2`);
    const subCell = sheet.getCell('A2');
    subCell.value = spec.subtitle;
    subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(2).height = 20;

    // Baris 3: Spasi
    sheet.getRow(3).height = 8;

    // Pastikan tabel minimal punya 1 baris agar struktur Excel Table valid
    const tableRows =
      spec.rows.length > 0
        ? spec.rows
        : [spec.columns.map((_, idx) => (idx === 0 ? 'Tidak ada data pada periode/filter ini' : ''))];

    // Tambahkan Native Excel Table mulai baris 4
    sheet.addTable({
      name: sanitizeTableName(spec.tableName, sheetIdx),
      ref: 'A4',
      headerRow: true,
      totalsRow: false,
      style: {
        theme: 'TableStyleMedium7',
        showRowStripes: true,
      },
      columns: spec.columns.map((c) => ({
        name: c.header,
        filterButton: true,
      })),
      rows: tableRows,
    });

    // Styling Header Tabel (Baris 4) - Hijau Tua + Teks Putih Tebal
    const headerRow = sheet.getRow(4);
    headerRow.height = 24;
    spec.columns.forEach((col, cIdx) => {
      const cell = headerRow.getCell(cIdx + 1);
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3D24' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align ?? 'left',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF0F3D24' } },
        bottom: { style: 'medium', color: { argb: 'FFFACC15' } },
        left: { style: 'thin', color: { argb: 'FF14532D' } },
        right: { style: 'thin', color: { argb: 'FF14532D' } },
      };
    });

    // Styling Baris Data
    const startDataRow = 5;
    tableRows.forEach((rowData, rIdx) => {
      const row = sheet.getRow(startDataRow + rIdx);
      row.height = 20;
      const isStripe = rIdx % 2 === 1;
      spec.columns.forEach((col, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const rawVal = rowData[cIdx];
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        if (isStripe) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAF8' } };
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: col.align ?? (typeof rawVal === 'number' ? 'right' : 'left'),
        };
        if (typeof rawVal === 'number') {
          cell.numFmt = col.numFmt ?? '#,##0';
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    // Baris Total Opsional (Highlight Kuning Hangat)
    if (spec.totalsRow && spec.totalsRow.length > 0) {
      const totalRowNum = startDataRow + tableRows.length;
      const totalRow = sheet.getRow(totalRowNum);
      totalRow.height = 22;
      spec.columns.forEach((col, cIdx) => {
        const cell = totalRow.getCell(cIdx + 1);
        const val = spec.totalsRow![cIdx] ?? '';
        cell.value = val;
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F3D24' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: col.align ?? (typeof val === 'number' ? 'right' : 'left'),
        };
        if (typeof val === 'number') {
          cell.numFmt = col.numFmt ?? '#,##0';
        }
        cell.border = {
          top: { style: 'medium', color: { argb: 'FF0F3D24' } },
          bottom: { style: 'medium', color: { argb: 'FF0F3D24' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
    }

    // Auto-fit lebar kolom agar teks dan angka terbaca rapi
    spec.columns.forEach((col, cIdx) => {
      let maxLen = col.header.length;
      for (const r of tableRows) {
        const text = String(r[cIdx] ?? '');
        if (text.length > maxLen) maxLen = text.length;
      }
      if (spec.totalsRow) {
        const tText = String(spec.totalsRow[cIdx] ?? '');
        if (tText.length > maxLen) maxLen = tText.length;
      }
      const computedWidth = Math.min(46, Math.max(12, maxLen + 4));
      sheet.getColumn(cIdx + 1).width = col.width ?? computedWidth;
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

export interface SingleSheetTableBlock {
  sectionTitle: string;
  sectionColorHex?: string;
  sectionTextHex?: string;
  tableName: string;
  columns: ExcelColumnSpec[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

export async function exportSingleSheetMultiTableExcel(
  filename: string,
  config: {
    sheetName: string;
    title: string;
    subtitle: string;
    tables: SingleSheetTableBlock[];
  },
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GudangPrima WMS FIFO';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sanitizeSheetName(config.sheetName));
  const maxCols = Math.max(
    1,
    ...config.tables.map((t) => t.columns.length),
  );
  const lastSheetCol = colLetter(maxCols);

  // Baris 1: Judul Utama
  sheet.mergeCells(`A1:${lastSheetCol}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = config.title;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F3D24' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 28;

  // Baris 2: Subjudul
  sheet.mergeCells(`A2:${lastSheetCol}2`);
  const subCell = sheet.getCell('A2');
  subCell.value = config.subtitle;
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(2).height = 20;

  let currentRow = 4;
  const colMaxWidth = new Array<number>(maxCols).fill(12);

  config.tables.forEach((tbl, tblIdx) => {
    const colCount = Math.max(1, tbl.columns.length);
    const tblLastCol = colLetter(colCount);

    // Judul Seksi Tabel
    sheet.mergeCells(`A${currentRow}:${tblLastCol}${currentRow}`);
    const secCell = sheet.getCell(`A${currentRow}`);
    secCell.value = tbl.sectionTitle;
    secCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: tbl.sectionTextHex ?? 'FFFFFFFF' },
    };
    secCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: tbl.sectionColorHex ?? 'FF0F3D24' },
    };
    secCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(currentRow).height = 24;
    currentRow += 1;

    const tableRows =
      tbl.rows.length > 0
        ? tbl.rows
        : [tbl.columns.map((_, idx) => (idx === 0 ? 'Tidak ada data pada periode/filter ini' : ''))];

    // Native Excel Table untuk masing-masing bagian
    const headerRowNum = currentRow;
    sheet.addTable({
      name: sanitizeTableName(tbl.tableName, tblIdx),
      ref: `A${headerRowNum}`,
      headerRow: true,
      totalsRow: false,
      style: {
        theme: 'TableStyleMedium7',
        showRowStripes: true,
      },
      columns: tbl.columns.map((c) => ({
        name: c.header,
        filterButton: true,
      })),
      rows: tableRows,
    });

    // Styling Header Tabel
    const headerRow = sheet.getRow(headerRowNum);
    headerRow.height = 23;
    tbl.columns.forEach((col, cIdx) => {
      const cell = headerRow.getCell(cIdx + 1);
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F3D24' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align ?? 'left',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF0F3D24' } },
        bottom: { style: 'medium', color: { argb: 'FF0F3D24' } },
        left: { style: 'thin', color: { argb: 'FFA7F3D0' } },
        right: { style: 'thin', color: { argb: 'FFA7F3D0' } },
      };
      colMaxWidth[cIdx] = Math.max(colMaxWidth[cIdx], col.header.length + 4, col.width ?? 0);
    });

    // Styling Baris Data
    const startDataRow = headerRowNum + 1;
    tableRows.forEach((rowData, rIdx) => {
      const row = sheet.getRow(startDataRow + rIdx);
      row.height = 20;
      const isStripe = rIdx % 2 === 1;
      tbl.columns.forEach((col, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const rawVal = rowData[cIdx];
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        if (isStripe) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAF8' } };
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: col.align ?? (typeof rawVal === 'number' ? 'right' : 'left'),
        };
        if (typeof rawVal === 'number') {
          cell.numFmt = col.numFmt ?? '#,##0';
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
        const len = String(rawVal ?? '').length + 4;
        colMaxWidth[cIdx] = Math.max(colMaxWidth[cIdx], len);
      });
    });

    currentRow = startDataRow + tableRows.length;

    // Baris Total per Tabel
    if (tbl.totalsRow && tbl.totalsRow.length > 0) {
      const totalRow = sheet.getRow(currentRow);
      totalRow.height = 22;
      tbl.columns.forEach((col, cIdx) => {
        const cell = totalRow.getCell(cIdx + 1);
        const val = tbl.totalsRow![cIdx] ?? '';
        cell.value = val;
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F3D24' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: col.align ?? (typeof val === 'number' ? 'right' : 'left'),
        };
        if (typeof val === 'number') {
          cell.numFmt = col.numFmt ?? '#,##0';
        }
        cell.border = {
          top: { style: 'medium', color: { argb: 'FF0F3D24' } },
          bottom: { style: 'medium', color: { argb: 'FF0F3D24' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
        colMaxWidth[cIdx] = Math.max(colMaxWidth[cIdx], String(val ?? '').length + 5);
      });
      currentRow += 1;
    }

    // Spasi antar tabel
    currentRow += 2;
  });

  colMaxWidth.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = Math.min(44, Math.max(12, w));
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

export interface BillingReportItem {
  transaksiSage: string;
  noDo: string;
  namaBarang: string;
  bongkar: number;
  muat: number;
  total: number;
  mulai: string;
  selesai: string;
  lamaWaktu: string;
  kerani: string;
}

export interface BillingReportSection {
  prefixLetter: string;
  jenisLabel: string;
  items: BillingReportItem[];
  totalBongkar: number;
  totalMuat: number;
  totalZak: number;
  totalBiaya: number;
}

export interface BillingReportConfig {
  companyName: string;
  reportTitle: string;
  branchLabel: string;
  dateLabel: string;
  totalZakHeaderLabel: string;
  tarifPerZak: number;
  grandBongkar: number;
  grandMuat: number;
  grandTotalZak: number;
  grandTotalBiaya: number;
  sections: BillingReportSection[];
  signatories: {
    adminGudang: string;
    kepalaGudang: string;
    tkbm: string;
  };
}

export async function exportBillingReportExcel(
  filename: string,
  config: BillingReportConfig,
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = config.companyName || 'PT. BUKIT MEGA MASABADI';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Rincian Biaya Tagihan', {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  const colWidths = [6, 19, 19, 34, 12, 12, 12, 10, 10, 13, 16];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  const lightBorder: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FFCBD5E1' } };
  const darkThin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF0F172A' } };
  const darkMedium: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF0F172A' } };

  // Row 1: Nama Perusahaan
  sheet.mergeCells('A1:K1');
  const r1 = sheet.getCell('A1');
  r1.value = config.companyName;
  r1.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  r1.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 24;

  // Row 2: Judul Laporan
  sheet.mergeCells('A2:K2');
  const r2 = sheet.getCell('A2');
  r2.value = config.reportTitle;
  r2.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F172A' } };
  r2.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(2).height = 22;

  // Row 3: Cabang
  sheet.mergeCells('A3:K3');
  const r3 = sheet.getCell('A3');
  r3.value = `CABANG : ${config.branchLabel}`;
  r3.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF0F172A' } };
  r3.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(3).height = 18;

  // Row 4 & 5: Ringkasan Atas (Tanggal, Tarif, Total Zak, Grand Total Tagihan)
  const summaryBlocks: Array<{ range: string; label: string; value: string | number; numFmt?: string }> = [
    { range: 'A4:C4', label: 'TANGGAL', value: config.dateLabel },
    { range: 'D4:E4', label: 'TARIF BONGKAR MUAT (RP/ZAK)', value: config.tarifPerZak, numFmt: '"Rp"#,##0' },
    { range: 'F4:H4', label: config.totalZakHeaderLabel, value: config.grandTotalZak, numFmt: '#,##0.##' },
    { range: 'I4:K4', label: 'GRAND TOTAL TAGIHAN (RP)', value: config.grandTotalBiaya, numFmt: '"Rp "#,##0' },
  ];

  sheet.getRow(4).height = 20;
  sheet.getRow(5).height = 22;

  for (const blk of summaryBlocks) {
    const [startCol, endCol] = blk.range.replace(/4/g, '').split(':');
    sheet.mergeCells(`${startCol}4:${endCol}4`);
    sheet.mergeCells(`${startCol}5:${endCol}5`);

    const hCell = sheet.getCell(`${startCol}4`);
    hCell.value = blk.label;
    hCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF334155' } };
    hCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const vCell = sheet.getCell(`${startCol}5`);
    vCell.value = blk.value;
    vCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    vCell.alignment = { vertical: 'middle', horizontal: 'center' };
    if (blk.numFmt) {
      vCell.numFmt = blk.numFmt;
    }
  }

  for (let c = 1; c <= 11; c++) {
    sheet.getRow(4).getCell(c).border = {
      top: lightBorder,
      bottom: lightBorder,
      left: lightBorder,
      right: lightBorder,
    };
    sheet.getRow(5).getCell(c).border = {
      top: lightBorder,
      bottom: lightBorder,
      left: lightBorder,
      right: lightBorder,
    };
  }

  // Row 6: Spasi
  sheet.getRow(6).height = 12;

  let currentRow = 7;
  const tableHeaders = [
    'No',
    'Transaksi Sage',
    'No DO',
    'Nama Barang',
    'Bongkar',
    'Muat',
    'Total',
    'Mulai',
    'Selesai',
    'Lama Waktu',
    'Kerani',
  ];

  config.sections.forEach((sec, secIdx) => {
    // Judul Seksi Bagian
    sheet.mergeCells(currentRow, 1, currentRow, 11);
    const secRow = sheet.getRow(currentRow);
    secRow.height = 20;
    const secCell = secRow.getCell(1);
    secCell.value = `${sec.prefixLetter}. RINCIAN PENAGIHAN BAGIAN: ${sec.jenisLabel}`;
    secCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    secCell.alignment = { vertical: 'middle', horizontal: 'left' };
    for (let c = 1; c <= 11; c++) {
      secRow.getCell(c).border = { bottom: darkMedium };
    }
    currentRow += 1;

    // Header Tabel
    const hdrRow = sheet.getRow(currentRow);
    hdrRow.height = 22;
    tableHeaders.forEach((h, cIdx) => {
      const cell = hdrRow.getCell(cIdx + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: darkMedium,
        bottom: darkMedium,
        left: lightBorder,
        right: lightBorder,
      };
    });
    currentRow += 1;

    // Baris Data (jika kosong tampilkan 2 baris kosong ber-grid seperti template)
    if (sec.items.length === 0) {
      for (let emptyIdx = 0; emptyIdx < 2; emptyIdx++) {
        const emptyRow = sheet.getRow(currentRow);
        emptyRow.height = 19;
        for (let c = 1; c <= 11; c++) {
          emptyRow.getCell(c).value = '';
          emptyRow.getCell(c).border = {
            top: lightBorder,
            bottom: lightBorder,
            left: lightBorder,
            right: lightBorder,
          };
        }
        currentRow += 1;
      }
    } else {
      sec.items.forEach((item, idx) => {
        const row = sheet.getRow(currentRow);
        row.height = 19;
        const vals: Array<string | number> = [
          idx + 1,
          item.transaksiSage,
          item.noDo,
          item.namaBarang,
          item.bongkar,
          item.muat,
          item.total,
          item.mulai,
          item.selesai,
          item.lamaWaktu,
          item.kerani,
        ];
        vals.forEach((v, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          cell.value = v;
          const isBold = cIdx === 0 || cIdx === 6;
          cell.font = { name: 'Calibri', size: 10, bold: isBold, color: { argb: 'FF0F172A' } };
          cell.alignment = {
            vertical: 'middle',
            horizontal: cIdx === 3 ? 'left' : 'center',
          };
          if (cIdx === 4 || cIdx === 5 || cIdx === 6) {
            cell.numFmt = '#,##0.##';
          }
          cell.border = {
            top: lightBorder,
            bottom: lightBorder,
            left: lightBorder,
            right: lightBorder,
          };
        });
        currentRow += 1;
      });
    }

    // Baris Subtotal Bagian
    const subRow = sheet.getRow(currentRow);
    subRow.height = 22;
    sheet.mergeCells(currentRow, 1, currentRow, 3);
    subRow.getCell(1).value = `SUBTOTAL ${sec.jenisLabel}`;
    subRow.getCell(4).value = '';
    subRow.getCell(5).value = sec.totalBongkar;
    subRow.getCell(6).value = sec.totalMuat;
    subRow.getCell(7).value = sec.totalZak;
    subRow.getCell(8).value = '';
    subRow.getCell(9).value = '';
    subRow.getCell(10).value = '';
    subRow.getCell(11).value = sec.totalBiaya;

    for (let c = 1; c <= 11; c++) {
      const cell = subRow.getCell(c);
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      if (c === 5 || c === 6 || c === 7) {
        cell.numFmt = '#,##0.##';
      } else if (c === 11) {
        cell.numFmt = '"Rp"#,##0';
      }
      cell.border = {
        top: darkThin,
        bottom: darkMedium,
        left: lightBorder,
        right: lightBorder,
      };
    }
    currentRow += 1;

    // Spasi antar seksi
    const spacerCount = secIdx < config.sections.length - 1 ? 2 : 1;
    for (let s = 0; s < spacerCount; s++) {
      sheet.getRow(currentRow).height = 12;
      currentRow += 1;
    }
  });

  // GRAND TOTAL Row
  const grandRow = sheet.getRow(currentRow);
  grandRow.height = 22;
  sheet.mergeCells(currentRow, 1, currentRow, 4);
  grandRow.getCell(1).value = 'GRAND TOTAL';
  grandRow.getCell(5).value = config.grandBongkar;
  grandRow.getCell(6).value = config.grandMuat;
  grandRow.getCell(7).value = config.grandTotalZak;
  for (let c = 8; c <= 11; c++) {
    grandRow.getCell(c).value = '';
  }
  for (let c = 1; c <= 11; c++) {
    const cell = grandRow.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    if (c === 5 || c === 6 || c === 7) {
      cell.numFmt = '#,##0.##';
    }
    cell.border = {
      top: darkThin,
      bottom: darkMedium,
      left: lightBorder,
      right: lightBorder,
    };
  }
  currentRow += 1;

  // Spasi sebelum tanda tangan
  sheet.getRow(currentRow).height = 14;
  currentRow += 1;

  // Blok Tanda Tangan (Dibuat Oleh / Menyetujui / Penerima)
  const sigTopRow = sheet.getRow(currentRow);
  sigTopRow.height = 18;
  sheet.mergeCells(currentRow, 1, currentRow, 4);
  sheet.mergeCells(currentRow, 5, currentRow, 9);
  sheet.mergeCells(currentRow, 10, currentRow, 11);
  sigTopRow.getCell(1).value = 'Dibuat Oleh,';
  sigTopRow.getCell(5).value = 'Menyetujui,';
  sigTopRow.getCell(10).value = 'Penerima,';
  [1, 5, 10].forEach((c) => {
    const cell = sigTopRow.getCell(c);
    cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  currentRow += 1;

  const sigRoleRow = sheet.getRow(currentRow);
  sigRoleRow.height = 18;
  sheet.mergeCells(currentRow, 1, currentRow, 4);
  sheet.mergeCells(currentRow, 5, currentRow, 9);
  sheet.mergeCells(currentRow, 10, currentRow, 11);
  sigRoleRow.getCell(1).value = 'Admin Gudang';
  sigRoleRow.getCell(5).value = 'Kepala Gudang';
  sigRoleRow.getCell(10).value = 'TKBM';
  [1, 5, 10].forEach((c) => {
    const cell = sigRoleRow.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  currentRow += 1;

  // Ruang kosong tanda tangan (4 baris)
  for (let b = 0; b < 4; b++) {
    sheet.getRow(currentRow).height = 18;
    currentRow += 1;
  }

  const sigNameRow = sheet.getRow(currentRow);
  sigNameRow.height = 20;
  sheet.mergeCells(currentRow, 1, currentRow, 4);
  sheet.mergeCells(currentRow, 5, currentRow, 9);
  sheet.mergeCells(currentRow, 10, currentRow, 11);
  sigNameRow.getCell(1).value = `(${config.signatories.adminGudang.trim() || 'ADMIN GUDANG'})`;
  sigNameRow.getCell(5).value = `( ${config.signatories.kepalaGudang.trim() || 'KEPALA GUDANG'} )`;
  sigNameRow.getCell(10).value = `(${config.signatories.tkbm.trim() || 'TKBM'} )`;
  [1, 5, 10].forEach((c) => {
    const cell = sigNameRow.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
