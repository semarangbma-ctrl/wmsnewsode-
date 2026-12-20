/**
 * ============================================================================
 * SISTEM WMS DAN OPERASIONAL — GOOGLE APPS SCRIPT BACKEND (Code.gs)
 * ============================================================================
 * Cara Penggunaan Singkat:
 * 1. Buka Google Spreadsheet baru (atau yang sudah ada) -> Extensions -> Apps Script.
 * 2. Salin seluruh isi file Code.gs ini ke editor Code.gs.
 * 3. Jalankan `npm run build:gas` di komputer/workspace ini untuk menghasilkan `dist-gas/index.html`.
 * 4. Buat file HTML baru bernama `index` (`index.html`) di editor Apps Script, lalu tempel isi `dist-gas/index.html`.
 * 5. Pilih fungsi `setupDatabaseSheets` di toolbar atas Apps Script -> klik Run (sekali saja saat awal).
 * 6. Klik Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone / Anyone with Google account).
 * ============================================================================
 */

var KG_PER_ZAK = 25;
var SESSION_TTL_MS = 24 * 60 * 60 * 1000;
var PROP_PREFIX_AUTH = 'WMS_AUTH_';
var PROP_PREFIX_RECOVERY = 'WMS_REC_';
var PROP_PREFIX_SESS = 'WMS_SESS_';

var ROLE_DEFINITIONS = {
  KEPALA_GUDANG: {
    role: 'KEPALA_GUDANG',
    label: 'Kepala Gudang',
    requiresPassword: true,
    allowedMenus: [
      'dashboard', 'stok-fifo', 'kartu-stok-barang', 'stok-opname', 'laporan-bulanan', 'pemakaian-solar', 'kartu-stok-operasional',
      'antrian-bongkar-muat', 'jadwal-bongkar', 'barang-masuk', 'jadwal-muatan', 'barang-keluar', 'retur-barang',
      'rincian-transaksi', 'over-stapel', 'pembayaran', 'master-sku', 'master-lokasi', 'master-lot', 'master-customer',
      'cek-apar', 'cek-forklift', 'cek-genset', 'cek-mesin-wrapp',
      'cek-bangunan', 'cek-kebersihan', 'ganti-password',
    ],
    allowedInspectionCategories: ['APAR', 'FORKLIFT', 'GENSET', 'MESIN_WRAPP', 'BANGUNAN', 'KEBERSIHAN'],
  },
  WAKIL_KEPALA: {
    role: 'WAKIL_KEPALA',
    label: 'Wakil Kepala',
    requiresPassword: true,
    allowedMenus: [
      'dashboard', 'stok-fifo', 'kartu-stok-barang', 'stok-opname', 'laporan-bulanan', 'pemakaian-solar', 'kartu-stok-operasional',
      'antrian-bongkar-muat', 'jadwal-bongkar', 'barang-masuk', 'jadwal-muatan', 'barang-keluar', 'retur-barang',
      'rincian-transaksi', 'over-stapel', 'pembayaran', 'master-sku', 'master-lokasi', 'master-lot', 'master-customer',
      'cek-apar', 'cek-forklift', 'cek-genset', 'cek-mesin-wrapp',
      'cek-bangunan', 'cek-kebersihan', 'ganti-password',
    ],
    allowedInspectionCategories: ['APAR', 'FORKLIFT', 'GENSET', 'MESIN_WRAPP', 'BANGUNAN', 'KEBERSIHAN'],
  },
  ADMIN: {
    role: 'ADMIN',
    label: 'Admin Gudang',
    requiresPassword: true,
    allowedMenus: [
      'dashboard', 'stok-fifo', 'kartu-stok-barang', 'stok-opname', 'laporan-bulanan', 'pemakaian-solar', 'kartu-stok-operasional',
      'antrian-bongkar-muat', 'jadwal-bongkar', 'barang-masuk', 'jadwal-muatan', 'barang-keluar', 'retur-barang',
      'rincian-transaksi', 'over-stapel', 'pembayaran', 'master-sku', 'master-lokasi', 'master-lot', 'master-customer', 'ganti-password',
    ],
    allowedInspectionCategories: [],
  },
  FORKLIFT: {
    role: 'FORKLIFT',
    label: 'Operator Forklift',
    requiresPassword: false,
    allowedMenus: ['kartu-stok-barang', 'stok-opname', 'cek-forklift', 'cek-genset', 'antrian-bongkar-muat'],
    allowedInspectionCategories: ['FORKLIFT', 'GENSET'],
  },
  KERANI: {
    role: 'KERANI',
    label: 'Kerani',
    requiresPassword: false,
    allowedMenus: ['kartu-stok-barang', 'stok-opname', 'cek-bangunan', 'cek-mesin-wrapp', 'antrian-bongkar-muat'],
    allowedInspectionCategories: ['BANGUNAN', 'MESIN_WRAPP'],
  },
  OB: {
    role: 'OB',
    label: 'OB (Kebersihan)',
    requiresPassword: false,
    allowedMenus: ['cek-kebersihan'],
    allowedInspectionCategories: ['KEBERSIHAN'],
  },
  SATPAM: {
    role: 'SATPAM',
    label: 'Satpam',
    requiresPassword: false,
    allowedMenus: ['cek-apar', 'antrian-bongkar-muat'],
    allowedInspectionCategories: ['APAR'],
  },
};

// Definisi Nama Sheet & Kolom Resmi Google Sheets
var SHEETS_SCHEMA = {
  Master_SKU: ['id', 'ownerId', 'kodeSku', 'namaBarang', 'grade', 'asalPemasok'],
  Master_Lokasi: ['id', 'ownerId', 'kodeArea', 'area', 'kapasitasMaksimalZak'],
  Master_Customer: ['id', 'ownerId', 'namaCustomer', 'catatan', 'sumber'],
  Stok_Batch: [
    'id', 'ownerId', 'tanggalMasuk', 'urutanMasuk', 'kodeSku', 'namaBarang', 'grade',
    'jumlahZakAwal', 'sisaZak', 'sisaKg', 'lot', 'lotDetails', 'asalPemasok',
    'noPoSuratJalan', 'lokasiKode', 'lokasiArea', 'checker', 'timbanganKg',
    'jenis', 'catatan', 'noTransaksiSage', 'status',
  ],
  Jadwal_Bongkar: [
    'id', 'ownerId', 'tanggal', 'noTransaksiSage', 'kodeSku', 'namaBarang', 'grade',
    'asalPemasok', 'jumlahZak', 'jumlahKg', 'noPoSuratJalan', 'jenis',
    'transporter', 'noMobil', 'namaSopir', 'catatan', 'status', 'queueId', 'diisiOlehJabatan',
  ],
  Barang_Masuk: [
    'id', 'ownerId', 'tanggalMasuk', 'noTransaksiSage', 'kodeSku', 'namaBarang', 'grade',
    'jumlahZak', 'jumlahKg', 'lot', 'lotDetails', 'asalPemasok', 'noPoSuratJalan',
    'lokasi', 'checker', 'timbangan', 'jenis', 'catatan', 'unloadScheduleId',
    'batchId', 'batchIds', 'diisiOlehJabatan',
  ],
  Jadwal_Muatan: [
    'id', 'ownerId', 'tanggal', 'noDo', 'kodeSku', 'namaBarang', 'namaCustomer',
    'jumlahZak', 'jumlahKg', 'jenis', 'transporter', 'noMobil', 'namaSopir',
    'catatan', 'status', 'queueId', 'diisiOlehJabatan',
  ],
  Barang_Keluar: [
    'id', 'ownerId', 'tanggalKeluar', 'noDo', 'kodeSku', 'namaBarang',
    'jumlahZak', 'jumlahKg', 'namaCustomer', 'lokasi', 'lot', 'lotDetails',
    'checker', 'jenis', 'metodePengambilan', 'loadScheduleId', 'batchId',
    'jamMulai', 'jamSelesai', 'transporter', 'noMobil', 'namaSopir', 'diisiOlehJabatan',
  ],
  Antrian_Bongkar_Muat: [
    'id', 'ownerId', 'tipe', 'referensiId', 'noDokumen', 'tanggal', 'kodeSku',
    'namaBarang', 'pihakTerkait', 'jumlahZak', 'jumlahKg', 'jenis',
    'transporter', 'noMobil', 'namaSopir', 'jamMasuk', 'jamKeluar',
    'petugasSatpam', 'status', 'diisiOlehJabatan',
  ],
  Rincian_Transaksi: [
    'id', 'ownerId', 'tanggal', 'noTransaksiSage', 'noDo', 'kodeSku', 'namaBarang',
    'jumlahZak', 'jamMulai', 'jamSelesai', 'lamaWaktu', 'durasiMenit',
    'kerani', 'jenis', 'sumber', 'referensiId', 'diisiOlehJabatan', 'manualOverride',
  ],
  Aset_Inspeksi: [
    'id', 'ownerId', 'kategori', 'kodeUnit', 'namaUnit', 'lokasi', 'spesifikasi',
    'tanggalKadaluarsa', 'statusKondisi', 'tanggalCekTerakhir', 'petugasTerakhir', 'catatanTerakhir',
  ],
  Log_Inspeksi: [
    'id', 'ownerId', 'assetId', 'kategori', 'kodeUnit', 'namaUnit', 'tanggalCek',
    'petugas', 'hasilChecklist', 'statusKondisi', 'catatan', 'diisiOlehJabatan',
  ],
  Pemakaian_Solar: [
    'id', 'ownerId', 'unitType', 'assetId', 'kodeUnit', 'namaUnit', 'tanggal',
    'hmAwal', 'hmAkhir', 'jamJalan', 'solarLiter', 'konsumsiPerJam',
    'standarMaxLiterPerJam', 'statusEfisiensi', 'operator', 'keterangan',
    'consumableLogId', 'diisiOlehJabatan',
  ],
  Kartu_Stok_Operasional: [
    'id', 'ownerId', 'kategori', 'tanggal', 'tipe', 'jumlah', 'satuan',
    'saldoSetelah', 'referensiUnit', 'pic', 'keterangan', 'fuelLogId', 'diisiOlehJabatan',
  ],
  Stok_Opname: [
    'id', 'ownerId', 'tanggalOpname', 'batchId', 'kodeSku', 'namaBarang',
    'lot', 'lokasiKode', 'jenis', 'stokSistemZak', 'stokFisikZak',
    'selisihZak', 'selisihKg', 'status', 'petugas', 'sesuaikanStok', 'catatan', 'diisiOlehJabatan',
  ],
  Over_Stapel: ['id', 'ownerId', 'tanggal', 'namaBarang', 'jumlahZak', 'catatan', 'diisiOlehJabatan'],
  Retur_Customer: [
    'id', 'ownerId', 'tanggalRetur', 'namaCustomer', 'noDo', 'kodeSku', 'namaBarang',
    'jumlahZak', 'jumlahKg', 'alasanRetur', 'statusPenggantian', 'tanggalDiganti',
    'catatan', 'diisiOlehJabatan',
  ],
};

var NUMERIC_FIELDS = {
  kapasitasMaksimalZak: true,
  urutanMasuk: true,
  jumlahZakAwal: true,
  sisaZak: true,
  sisaKg: true,
  timbanganKg: true,
  jumlahZak: true,
  jumlahKg: true,
  timbangan: true,
  durasiMenit: true,
  hmAwal: true,
  hmAkhir: true,
  jamJalan: true,
  solarLiter: true,
  konsumsiPerJam: true,
  standarMaxLiterPerJam: true,
  jumlah: true,
  saldoSetelah: true,
  stokSistemZak: true,
  stokFisikZak: true,
  selisihZak: true,
  selisihKg: true,
};

var BOOLEAN_FIELDS = {
  manualOverride: true,
  sesuaikanStok: true,
};

var JSON_FIELDS = {
  lotDetails: true,
  batchIds: true,
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Sistem WMS dan Operasional')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Jalankan fungsi ini SEKALI saja di editor Apps Script untuk membuat
 * seluruh tab & header Google Sheets serta mengisi data standar awal.
 */
function setupDatabaseSheets() {
  var ss = getSpreadsheet_();
  var sheetNames = Object.keys(SHEETS_SCHEMA);

  for (var i = 0; i < sheetNames.length; i++) {
    var name = sheetNames[i];
    ensureSheetWithHeaders_(ss, name, SHEETS_SCHEMA[name]);
  }

  seedInitialDataIfEmpty_(ss);
  SpreadsheetApp.flush();
}

function getSpreadsheet_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  var savedId = PropertiesService.getScriptProperties().getProperty('WMS_SPREADSHEET_ID');
  if (savedId) return SpreadsheetApp.openById(savedId);
  var created = SpreadsheetApp.create('Database Sistem WMS dan Operasional');
  PropertiesService.getScriptProperties().setProperty('WMS_SPREADSHEET_ID', created.getId());
  return created;
}

function ensureSheetWithHeaders_(ss, sheetName, headers) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground('#0F3D24')
      .setFontColor('#FACC15')
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange(2, 1, Math.max(sheet.getMaxRows() - 1, 1), headers.length).setNumberFormat('@');
  } else if (sheet.getLastColumn() < headers.length) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground('#0F3D24')
      .setFontColor('#FACC15')
      .setFontWeight('bold');
  }
  return sheet;
}

function buildSheetMap_(ss) {
  var map = {};
  var list = ss.getSheets();
  for (var i = 0; i < list.length; i++) {
    map[list[i].getName()] = list[i];
  }
  return map;
}

function getAllSheetsPrepared_() {
  var ss = getSpreadsheet_();
  var sheetNames = Object.keys(SHEETS_SCHEMA);
  var sheetMap = buildSheetMap_(ss);
  var missing = false;
  for (var i = 0; i < sheetNames.length; i++) {
    if (!sheetMap[sheetNames[i]]) {
      missing = true;
      break;
    }
  }
  if (missing) {
    setupDatabaseSheets();
  }
  return ss;
}

function formatCellValueForRead_(val, colName, tz) {
  if (val instanceof Date) {
    if (colName === 'jamMulai' || colName === 'jamSelesai' || colName === 'jamMasuk' || colName === 'jamKeluar') {
      return Utilities.formatDate(val, tz, 'HH:mm');
    }
    return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  }
  if (JSON_FIELDS[colName]) {
    if (typeof val === 'string' && val.trim()) {
      try {
        return JSON.parse(val);
      } catch (e) {
        return undefined;
      }
    }
    return undefined;
  }
  if (BOOLEAN_FIELDS[colName]) {
    return val === true || String(val).toLowerCase() === 'true';
  }
  if (NUMERIC_FIELDS[colName]) {
    var num = Number(val);
    return isNaN(num) ? 0 : num;
  }
  return val === null || val === undefined ? '' : String(val);
}

function readSheetObjects_(ss, sheetName, sheetMap, tzCached) {
  var headers = SHEETS_SCHEMA[sheetName];
  var sheet = (sheetMap && sheetMap[sheetName]) || ensureSheetWithHeaders_(ss, sheetName, headers);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  var tz = tzCached || ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  var rows = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var result = [];

  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    if (!row[0]) continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var colName = headers[c];
      var formatted = formatCellValueForRead_(row[c], colName, tz);
      if (formatted !== undefined) {
        obj[colName] = formatted;
      }
    }
    result.push(obj);
  }
  return result;
}

function writeSheetObjects_(ss, sheetName, list, sheetMap) {
  var headers = SHEETS_SCHEMA[sheetName];
  var sheet = (sheetMap && sheetMap[sheetName]) || ensureSheetWithHeaders_(ss, sheetName, headers);
  var prevLastRow = sheet.getLastRow();
  var nextCount = list ? list.length : 0;

  if (nextCount === 0) {
    if (prevLastRow > 1) {
      sheet.getRange(2, 1, prevLastRow - 1, headers.length).clearContent();
    }
    return;
  }

  var values = [];
  for (var i = 0; i < nextCount; i++) {
    var item = list[i];
    var row = [];
    for (var c = 0; c < headers.length; c++) {
      var colName = headers[c];
      var val = item[colName];
      if (JSON_FIELDS[colName]) {
        row.push(val ? JSON.stringify(val) : '');
      } else if (BOOLEAN_FIELDS[colName]) {
        row.push(val ? 'true' : '');
      } else if (NUMERIC_FIELDS[colName]) {
        row.push(Number(val) || 0);
      } else {
        row.push(val === null || val === undefined ? '' : String(val));
      }
    }
    values.push(row);
  }

  sheet.getRange(2, 1, values.length, headers.length).setValues(values);
  if (prevLastRow - 1 > values.length) {
    sheet.getRange(values.length + 2, 1, prevLastRow - 1 - values.length, headers.length).clearContent();
  }
}

function loadStore_(ss) {
  var sheetMap = buildSheetMap_(ss);
  var tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  var store = {
    workspace: {
      id: 'default',
      ownerId: 'default',
      name: 'Gudang Utama FIFO',
      seeded: true,
      mesinWrappSeeded: true,
      consumableSeeded: true,
    },
    skus: readSheetObjects_(ss, 'Master_SKU', sheetMap, tz),
    locations: readSheetObjects_(ss, 'Master_Lokasi', sheetMap, tz),
    customers: readSheetObjects_(ss, 'Master_Customer', sheetMap, tz),
    stockBatches: readSheetObjects_(ss, 'Stok_Batch', sheetMap, tz),
    unloadSchedules: readSheetObjects_(ss, 'Jadwal_Bongkar', sheetMap, tz),
    loadSchedules: readSheetObjects_(ss, 'Jadwal_Muatan', sheetMap, tz),
    dockQueues: readSheetObjects_(ss, 'Antrian_Bongkar_Muat', sheetMap, tz),
    inboundLogs: readSheetObjects_(ss, 'Barang_Masuk', sheetMap, tz),
    outboundLogs: readSheetObjects_(ss, 'Barang_Keluar', sheetMap, tz),
    transactionDetails: readSheetObjects_(ss, 'Rincian_Transaksi', sheetMap, tz),
    inspectionAssets: readSheetObjects_(ss, 'Aset_Inspeksi', sheetMap, tz),
    inspectionLogs: readSheetObjects_(ss, 'Log_Inspeksi', sheetMap, tz),
    fuelUsageLogs: readSheetObjects_(ss, 'Pemakaian_Solar', sheetMap, tz),
    consumableStockLogs: readSheetObjects_(ss, 'Kartu_Stok_Operasional', sheetMap, tz),
    stockOpnameLogs: readSheetObjects_(ss, 'Stok_Opname', sheetMap, tz),
    overStapelLogs: readSheetObjects_(ss, 'Over_Stapel', sheetMap, tz),
    customerReturns: readSheetObjects_(ss, 'Retur_Customer', sheetMap, tz),
  };

  if (store.outboundLogs.length > 0) {
    var loadMap = {};
    for (var l = 0; l < store.loadSchedules.length; l++) {
      loadMap[store.loadSchedules[l].id] = store.loadSchedules[l];
    }
    var qMap = {};
    for (var q = 0; q < store.dockQueues.length; q++) {
      if (store.dockQueues[q].referensiId) qMap[store.dockQueues[q].referensiId] = store.dockQueues[q];
    }
    var trxMap = {};
    for (var t = 0; t < store.transactionDetails.length; t++) {
      var td = store.transactionDetails[t];
      if ((td.sumber === 'Barang Keluar' || td.sumber === 'Muat') && td.referensiId) {
        trxMap[td.referensiId] = td;
      }
    }
    for (var o = 0; o < store.outboundLogs.length; o++) {
      var ol = store.outboundLogs[o];
      var gKey = ol.loadScheduleId || (ol.noDo + '::' + ol.tanggalKeluar);
      var ls = ol.loadScheduleId ? loadMap[ol.loadScheduleId] : null;
      var dq = ol.loadScheduleId ? qMap[ol.loadScheduleId] : null;
      var tx = trxMap[gKey];
      if (!ol.jamMulai && tx && tx.jamMulai) ol.jamMulai = tx.jamMulai;
      if (!ol.jamSelesai && tx && tx.jamSelesai) ol.jamSelesai = tx.jamSelesai;
      if (!ol.transporter) ol.transporter = (ls && ls.transporter) || (dq && dq.transporter) || '';
      if (!ol.noMobil) ol.noMobil = (ls && ls.noMobil) || (dq && dq.noMobil) || '';
      if (!ol.namaSopir) ol.namaSopir = (ls && ls.namaSopir) || (dq && dq.namaSopir) || '';
    }
  }
  return store;
}

var STORE_KEY_BY_SHEET_ = {
  Master_SKU: 'skus',
  Master_Lokasi: 'locations',
  Master_Customer: 'customers',
  Stok_Batch: 'stockBatches',
  Jadwal_Bongkar: 'unloadSchedules',
  Jadwal_Muatan: 'loadSchedules',
  Antrian_Bongkar_Muat: 'dockQueues',
  Barang_Masuk: 'inboundLogs',
  Barang_Keluar: 'outboundLogs',
  Rincian_Transaksi: 'transactionDetails',
  Aset_Inspeksi: 'inspectionAssets',
  Log_Inspeksi: 'inspectionLogs',
  Pemakaian_Solar: 'fuelUsageLogs',
  Kartu_Stok_Operasional: 'consumableStockLogs',
  Stok_Opname: 'stockOpnameLogs',
  Over_Stapel: 'overStapelLogs',
  Retur_Customer: 'customerReturns',
};

function saveStore_(ss, store, dirtySheets) {
  var sheetMap = buildSheetMap_(ss);
  var targets = Array.isArray(dirtySheets) && dirtySheets.length > 0
    ? dirtySheets
    : Object.keys(STORE_KEY_BY_SHEET_);
  for (var i = 0; i < targets.length; i++) {
    var sheetName = targets[i];
    var storeKey = STORE_KEY_BY_SHEET_[sheetName];
    if (storeKey) {
      writeSheetObjects_(ss, sheetName, store[storeKey] || [], sheetMap);
    }
  }
}

var CONSUMABLE_UNITS_GAS = {
  SOLAR: 'Liter',
  PLASTIK_WRAPP: 'Roll',
  PALLET_BIL: 'Pcs',
  PALLET_EX_IMPORT: 'Pcs',
};

function computeFuelMetrics_(unitType, hmAwalIn, hmAkhirIn, solarIn, stdMaxIn) {
  var hmAwal = Math.max(0, Number(hmAwalIn) || 0);
  var hmAkhir = Math.max(hmAwal, Number(hmAkhirIn) || 0);
  var jamJalan = Math.round((hmAkhir - hmAwal) * 100) / 100;
  var solarLiter = Math.max(0, Math.round((Number(solarIn) || 0) * 100) / 100);
  var defaultStd = unitType === 'GENSET' ? 45 : 3.5;
  var stdMax = Math.max(0.1, Number(stdMaxIn) || defaultStd);
  var konsumsi = jamJalan > 0 ? Math.round((solarLiter / jamJalan) * 100) / 100 : 0;
  var status = 'Normal';
  if (jamJalan === 0 && solarLiter > 0) status = 'Boros';
  else if (konsumsi > stdMax) status = 'Boros';
  else if (konsumsi > 0 && konsumsi <= stdMax * 0.7) status = 'Irit';
  return {
    hmAwal: hmAwal,
    hmAkhir: hmAkhir,
    jamJalan: jamJalan,
    solarLiter: solarLiter,
    konsumsiPerJam: konsumsi,
    standarMaxLiterPerJam: stdMax,
    statusEfisiensi: status,
  };
}

function recalculateConsumableBalances_(logs) {
  var arr = (logs || []).slice().sort(function (a, b) {
    var d = String(a.tanggal).localeCompare(String(b.tanggal));
    if (d !== 0) return d;
    if (a.tipe !== b.tipe) return a.tipe === 'Masuk' ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });
  var running = { SOLAR: 0, PLASTIK_WRAPP: 0, PALLET_BIL: 0, PALLET_EX_IMPORT: 0 };
  for (var i = 0; i < arr.length; i++) {
    var item = arr[i];
    var qty = Math.max(0, Number(item.jumlah) || 0);
    var prev = running[item.kategori] || 0;
    var next = item.tipe === 'Masuk'
      ? Math.round((prev + qty) * 100) / 100
      : Math.max(0, Math.round((prev - qty) * 100) / 100);
    running[item.kategori] = next;
    item.satuan = CONSUMABLE_UNITS_GAS[item.kategori] || item.satuan || 'Pcs';
    item.jumlah = qty;
    item.saldoSetelah = next;
  }
  return arr;
}

function roundQty_(val) {
  var num = Number(val);
  if (isNaN(num)) return 0;
  return Math.round(num * 100) / 100;
}

function makeId_(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function ensureCustomerRegistered_(store, namaCustomer, sumber, catatan) {
  var clean = String(namaCustomer || '').trim();
  if (!clean || clean === '-') return false;
  if (!Array.isArray(store.customers)) store.customers = [];
  var key = clean.toLowerCase();
  for (var i = 0; i < store.customers.length; i++) {
    if (String(store.customers[i].namaCustomer || '').trim().toLowerCase() === key) {
      return false;
    }
  }
  store.customers.push({
    id: makeId_('cust'),
    ownerId: 'default',
    namaCustomer: clean,
    catatan: String(catatan || '').trim(),
    sumber: sumber || 'Manual',
  });
  return true;
}

function computeDuration_(jamMulai, jamSelesai) {
  if (!jamMulai || !jamSelesai) return { durasiMenit: 0, lamaWaktu: '-' };
  var p1 = String(jamMulai).split(':');
  var p2 = String(jamSelesai).split(':');
  if (p1.length < 2 || p2.length < 2) return { durasiMenit: 0, lamaWaktu: '-' };
  var m1 = Number(p1[0]) * 60 + Number(p1[1]);
  var m2 = Number(p2[0]) * 60 + Number(p2[1]);
  if (isNaN(m1) || isNaN(m2)) return { durasiMenit: 0, lamaWaktu: '-' };
  var diff = m2 >= m1 ? m2 - m1 : 24 * 60 - m1 + m2;
  var hours = Math.floor(diff / 60);
  var mins = diff % 60;
  var label = hours === 0 ? mins + ' menit' : mins === 0 ? hours + ' jam' : hours + ' jam ' + mins + ' menit';
  return { durasiMenit: diff, lamaWaktu: label };
}

function sha256Hex_(text) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var b = (raw[i] + 256) % 256;
    out.push(('0' + b.toString(16)).slice(-2));
  }
  return out.join('');
}

function verifyRolePassword_(role, inputPassword) {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(PROP_PREFIX_AUTH + role);
  if (!raw) return { ok: false, reason: 'not_configured' };
  var rec = JSON.parse(raw);
  var candidate = sha256Hex_(rec.salt + ':' + inputPassword);
  return candidate === rec.hash ? { ok: true } : { ok: false, reason: 'invalid' };
}

function saveRolePassword_(role, password) {
  var salt = Utilities.getUuid();
  var hash = sha256Hex_(salt + ':' + password);
  PropertiesService.getScriptProperties().setProperty(
    PROP_PREFIX_AUTH + role,
    JSON.stringify({ salt: salt, hash: hash }),
  );
}

function normalizeRecoveryCode_(code) {
  return String(code || '').replace(/[\s-]+/g, '').toUpperCase();
}

function generateRecoveryCode_() {
  var raw = Utilities.getUuid().replace(/-/g, '').toUpperCase().slice(0, 12);
  return 'WMS-' + raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12);
}

function saveRecoveryCode_(role, code) {
  var salt = Utilities.getUuid();
  var norm = normalizeRecoveryCode_(code);
  var hash = sha256Hex_(salt + ':' + norm);
  PropertiesService.getScriptProperties().setProperty(
    PROP_PREFIX_RECOVERY + role,
    JSON.stringify({ salt: salt, hash: hash }),
  );
}

function verifyRecoveryCode_(role, inputCode) {
  var norm = normalizeRecoveryCode_(inputCode);
  if (!norm) return { ok: false, reason: 'invalid' };
  var props = PropertiesService.getScriptProperties();
  var masterCode = props.getProperty('WMS_RECOVERY_CODE');
  if (masterCode && normalizeRecoveryCode_(masterCode) === norm) {
    return { ok: true, usedMaster: true };
  }
  var raw = props.getProperty(PROP_PREFIX_RECOVERY + role);
  if (!raw) return { ok: false, reason: masterCode ? 'invalid' : 'not_configured' };
  var rec = JSON.parse(raw);
  return sha256Hex_(rec.salt + ':' + norm) === rec.hash
    ? { ok: true, usedMaster: false }
    : { ok: false, reason: 'invalid' };
}

/**
 * Fungsi darurat khusus pemilik Google Sheet (jalankan manual dari editor Apps Script)
 * untuk mereset password jabatan KEPALA_GUDANG, WAKIL_KEPALA, atau ADMIN jika kehilangan akses.
 */
function resetPasswordJabatan(role, passwordBaru) {
  if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') {
    throw new Error('Role harus KEPALA_GUDANG, WAKIL_KEPALA, atau ADMIN');
  }
  if (!passwordBaru || String(passwordBaru).length < 6) {
    throw new Error('Password baru minimal 6 karakter');
  }
  saveRolePassword_(role, String(passwordBaru));
  var rec = generateRecoveryCode_();
  saveRecoveryCode_(role, rec);
  Logger.log('Password ' + role + ' berhasil direset. Kode pemulihan baru: ' + rec);
}

function createSessionToken_(role) {
  var token = Utilities.getUuid().replace(/-/g, '') + '_' + Date.now().toString(36);
  var payload = { role: role, exp: Date.now() + SESSION_TTL_MS };
  PropertiesService.getScriptProperties().setProperty(PROP_PREFIX_SESS + token, JSON.stringify(payload));
  return token;
}

function getSessionFromToken_(token) {
  if (!token) return null;
  var raw = PropertiesService.getScriptProperties().getProperty(PROP_PREFIX_SESS + token);
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || !ROLE_DEFINITIONS[parsed.role] || Date.now() > parsed.exp) {
      PropertiesService.getScriptProperties().deleteProperty(PROP_PREFIX_SESS + token);
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

function getDeletedTrxRefs_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty('WMS_DELETED_TRX_REFS');
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveDeletedTrxRefs_(refs) {
  PropertiesService.getScriptProperties().setProperty('WMS_DELETED_TRX_REFS', JSON.stringify(refs || []));
}

function syncTransactionsFromInboundOutbound_(store) {
  var existing = store.transactionDetails || [];
  var deletedArr = getDeletedTrxRefs_();
  var deletedMap = {};
  for (var d = 0; d < deletedArr.length; d++) {
    deletedMap[deletedArr[d]] = true;
  }
  var next = [];

  for (var i = 0; i < store.inboundLogs.length; i++) {
    var inLog = store.inboundLogs[i];
    if (deletedMap['in:' + inLog.id] || (inLog.unloadScheduleId && deletedMap['in:' + inLog.unloadScheduleId])) {
      continue;
    }
    var matchIn = null;
    for (var j = 0; j < existing.length; j++) {
      var t = existing[j];
      if (
        (t.sumber === 'Barang Masuk' || t.sumber === 'Bongkar') &&
        (t.referensiId === inLog.id || (inLog.unloadScheduleId && t.referensiId === inLog.unloadScheduleId))
      ) {
        matchIn = t;
        break;
      }
    }
    if (matchIn && matchIn.manualOverride) {
      matchIn.noTransaksiSage = matchIn.noTransaksiSage || inLog.noTransaksiSage || '';
      matchIn.referensiId = inLog.id;
      matchIn.sumber = 'Barang Masuk';
      next.push(matchIn);
      continue;
    }
    var jamMulaiIn = (matchIn && matchIn.jamMulai) || '08:00';
    var jamSelesaiIn = (matchIn && matchIn.jamSelesai) || '09:00';
    var durIn = computeDuration_(jamMulaiIn, jamSelesaiIn);

    next.push({
      id: (matchIn && matchIn.id) || 'trx_in_' + inLog.id,
      ownerId: inLog.ownerId || 'default',
      tanggal: inLog.tanggalMasuk,
      noTransaksiSage: inLog.noTransaksiSage || (matchIn && matchIn.noTransaksiSage) || '',
      noDo: inLog.noPoSuratJalan,
      kodeSku: inLog.kodeSku,
      namaBarang: inLog.namaBarang,
      jumlahZak: Number(inLog.jumlahZak) || 0,
      jamMulai: jamMulaiIn,
      jamSelesai: jamSelesaiIn,
      lamaWaktu: durIn.lamaWaktu,
      durasiMenit: durIn.durasiMenit,
      kerani: (matchIn && matchIn.kerani) || inLog.checker || '',
      jenis: inLog.jenis,
      sumber: 'Barang Masuk',
      referensiId: inLog.id,
      diisiOlehJabatan: (matchIn && matchIn.diisiOlehJabatan) || inLog.diisiOlehJabatan || '',
    });
  }

  var outGroups = {};
  var outKeys = [];
  for (var k = 0; k < store.outboundLogs.length; k++) {
    var outLog = store.outboundLogs[k];
    var gKey = outLog.loadScheduleId || outLog.noDo + '::' + outLog.tanggalKeluar;
    if (!outGroups[gKey]) {
      outGroups[gKey] = [];
      outKeys.push(gKey);
    }
    outGroups[gKey].push(outLog);
  }

  for (var m = 0; m < outKeys.length; m++) {
    var key = outKeys[m];
    if (deletedMap['out:' + key]) continue;
    var grp = outGroups[key];
    var first = grp[0];
    var totalZak = 0;
    for (var n = 0; n < grp.length; n++) {
      totalZak += Number(grp[n].jumlahZak) || 0;
    }
    var matchOut = null;
    for (var p = 0; p < existing.length; p++) {
      var tx = existing[p];
      if ((tx.sumber === 'Barang Keluar' || tx.sumber === 'Muat') && tx.referensiId === key) {
        matchOut = tx;
        break;
      }
    }
    if (matchOut && matchOut.manualOverride) {
      matchOut.noTransaksiSage = '';
      matchOut.referensiId = key;
      matchOut.sumber = 'Barang Keluar';
      next.push(matchOut);
      continue;
    }
    var jamMulaiOut = first.jamMulai ? first.jamMulai : ((matchOut && matchOut.jamMulai) || '');
    var jamSelesaiOut = first.jamSelesai ? first.jamSelesai : ((matchOut && matchOut.jamSelesai) || '');
    var durOut = computeDuration_(jamMulaiOut, jamSelesaiOut);

    next.push({
      id: (matchOut && matchOut.id) || 'trx_out_' + key,
      ownerId: first.ownerId || 'default',
      tanggal: first.tanggalKeluar,
      noTransaksiSage: '',
      noDo: first.noDo,
      kodeSku: first.kodeSku,
      namaBarang: first.namaBarang,
      jumlahZak: totalZak,
      jamMulai: jamMulaiOut,
      jamSelesai: jamSelesaiOut,
      lamaWaktu: durOut.lamaWaktu,
      durasiMenit: durOut.durasiMenit,
      kerani: (matchOut && matchOut.kerani) || first.checker || '',
      jenis: first.jenis,
      sumber: 'Barang Keluar',
      referensiId: key,
      diisiOlehJabatan: (matchOut && matchOut.diisiOlehJabatan) || first.diisiOlehJabatan || '',
    });
  }

  for (var q = 0; q < existing.length; q++) {
    if (existing[q].sumber === 'Manual') {
      next.push(existing[q]);
    }
  }

  store.transactionDetails = next;
}

function parseLotTokens_(input) {
  var raw = String(input || '').split(/[\n,;]+/);
  var out = [];
  var seen = {};
  for (var i = 0; i < raw.length; i++) {
    var token = raw[i].trim();
    if (!token) continue;
    var key = token.toLowerCase();
    if (!seen[key]) {
      seen[key] = true;
      out.push(token);
    }
  }
  return out;
}

function normalizeLotItems_(items) {
  var list = [];
  for (var i = 0; i < (items || []).length; i++) {
    var item = items[i];
    var jumlahZak = roundQty_(Number((item && item.jumlahZak) || 0));
    var lokasiKode = String((item && item.lokasiKode) || '').trim().toUpperCase();
    var lokasiArea = String((item && item.lokasiArea) || '').trim();
    if (jumlahZak <= 0 || !lokasiKode) continue;

    var rawList = (item && Array.isArray(item.lotList) && item.lotList.length > 0)
      ? parseLotTokens_(item.lotList.join('\n'))
      : (item && item.isMixedLot ? parseLotTokens_(item.lot || '') : []);

    if ((item && item.isMixedLot) || rawList.length > 1) {
      var cleanList = rawList.length > 0 ? rawList : parseLotTokens_((item && item.lot) || '');
      if (cleanList.length === 0) continue;
      list.push({
        lot: cleanList.join(', '),
        jumlahZak: jumlahZak,
        lokasiKode: lokasiKode,
        lokasiArea: lokasiArea,
        isMixedLot: true,
        lotList: cleanList,
      });
    } else {
      var lot = String((item && item.lot) || '').trim();
      if (!lot) continue;
      list.push({ lot: lot, jumlahZak: jumlahZak, lokasiKode: lokasiKode, lokasiArea: lokasiArea });
    }
  }
  return list;
}

function formatSingleLotSummary_(item, includeZak) {
  if (item && item.isMixedLot && Array.isArray(item.lotList) && item.lotList.length > 0) {
    var base = item.lotList.length > 1
      ? ('Campuran ' + item.lotList.length + ' Lot: ' + item.lotList.join(', '))
      : item.lotList[0];
    return includeZak ? (base + ' (' + item.jumlahZak + ')') : base;
  }
  return includeZak ? (item.lot + ' (' + item.jumlahZak + ')') : item.lot;
}

function formatLotSummary_(items) {
  if (!items || items.length === 0) return '';
  if (items.length === 1) return formatSingleLotSummary_(items[0], false);
  return items.map(function (i) { return formatSingleLotSummary_(i, true); }).join(' + ');
}

function formatLocationsSummary_(items) {
  var seen = {};
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var code = items[i].lokasiKode;
    if (code && !seen[code]) {
      seen[code] = true;
      out.push(code);
    }
  }
  return out.join(', ');
}

function executeInboundEntry_(store, roleLabel, form) {
  var rawLotItems = Array.isArray(form.lotItems) && form.lotItems.length > 0
    ? form.lotItems
    : [{
        lot: form.lot || '',
        jumlahZak: Number(form.jumlahZak) || 0,
        lokasiKode: form.lokasiKode || '',
        lokasiArea: form.lokasiArea || '',
      }];

  var normalized = normalizeLotItems_(rawLotItems);
  if (normalized.length === 0) return { error: 'Minimal 1 lot dengan jumlah zak (> 0) dan lokasi valid wajib diisi.' };
  if (!String(form.checker || '').trim()) return { error: 'Nama Checker wajib diisi.' };
  if (!String(form.noPoSuratJalan || '').trim()) return { error: 'No PO / Surat Jalan wajib diisi.' };

  var usedByLoc = {};
  for (var i = 0; i < store.stockBatches.length; i++) {
    var b = store.stockBatches[i];
    if (b.sisaZak > 0 && b.status === 'Tersedia') {
      usedByLoc[b.lokasiKode] = (usedByLoc[b.lokasiKode] || 0) + b.sisaZak;
    }
  }

  var incomingByLoc = {};
  var locAreaByCode = {};
  var locOrder = [];
  var locMap = {};
  for (var m = 0; m < store.locations.length; m++) {
    locMap[store.locations[m].kodeArea.toUpperCase()] = store.locations[m];
  }

  for (var j = 0; j < normalized.length; j++) {
    var item = normalized[j];
    var targetLoc = locMap[item.lokasiKode.toUpperCase()];
    var finalKode = targetLoc ? targetLoc.kodeArea : item.lokasiKode.trim().toUpperCase();
    var finalArea = targetLoc ? targetLoc.area : (item.lokasiArea || 'Lokasi Manual');
    locAreaByCode[finalKode] = finalArea;
    if (!incomingByLoc[finalKode]) {
      incomingByLoc[finalKode] = [];
      locOrder.push(finalKode);
    }
    var entryObj = {
      lot: item.lot,
      jumlahZak: item.jumlahZak,
      lokasiKode: finalKode,
      lokasiArea: finalArea,
    };
    if (item.isMixedLot) {
      entryObj.isMixedLot = true;
      entryObj.lotList = item.lotList;
    }
    incomingByLoc[finalKode].push(entryObj);
  }

  for (var k = 0; k < locOrder.length; k++) {
    var kode = locOrder[k];
    var locObj = locMap[kode.toUpperCase()];
    if (locObj) {
      var locItems = incomingByLoc[kode];
      var incomingZak = 0;
      for (var x = 0; x < locItems.length; x++) incomingZak += locItems[x].jumlahZak;
      var used = usedByLoc[kode] || 0;
      if (used + incomingZak > locObj.kapasitasMaksimalZak) {
        var free = Math.max(0, locObj.kapasitasMaksimalZak - used);
        return {
          error: 'Kapasitas lokasi ' + kode + ' (' + locObj.kapasitasMaksimalZak + ' zak) tidak mencukupi untuk ' + incomingZak + ' zak. Sisa ruang: ' + free + ' zak.',
        };
      }
    }
  }

  var grandTotalZak = 0;
  for (var g = 0; g < normalized.length; g++) grandTotalZak = roundQty_(grandTotalZak + normalized[g].jumlahZak);
  var grandTotalKg = roundQty_(grandTotalZak * KG_PER_ZAK);
  var actualTimbangan = Number(form.timbangan) || grandTotalKg;
  var sageNo = String(form.noTransaksiSage || '').trim();
  var baseTs = Date.now();
  var createdBatchIds = [];
  var flatDetails = [];

  for (var idx = 0; idx < locOrder.length; idx++) {
    var areaCode = locOrder[idx];
    var finalLocArea = locAreaByCode[areaCode] || 'Lokasi Manual';
    var itemsInLoc = incomingByLoc[areaCode];
    var locTotalZak = 0;
    for (var z = 0; z < itemsInLoc.length; z++) {
      locTotalZak = roundQty_(locTotalZak + itemsInLoc[z].jumlahZak);
      flatDetails.push(itemsInLoc[z]);
    }
    var locKg = roundQty_(locTotalZak * KG_PER_ZAK);
    var propTimb = grandTotalZak > 0 ? Math.round((locTotalZak / grandTotalZak) * actualTimbangan * 10) / 10 : locKg;
    var batchId = makeId_('batch');
    createdBatchIds.push(batchId);

    store.stockBatches.push({
      id: batchId,
      ownerId: 'default',
      tanggalMasuk: form.tanggalMasuk,
      urutanMasuk: baseTs + idx,
      kodeSku: String(form.kodeSku || '').trim(),
      namaBarang: String(form.namaBarang || '').trim(),
      grade: String(form.grade || 'Standard').trim(),
      jumlahZakAwal: locTotalZak,
      sisaZak: locTotalZak,
      sisaKg: locKg,
      lot: formatLotSummary_(itemsInLoc),
      lotDetails: itemsInLoc,
      asalPemasok: String(form.asalPemasok || '-').trim(),
      noPoSuratJalan: String(form.noPoSuratJalan).trim(),
      lokasiKode: areaCode,
      lokasiArea: finalLocArea,
      checker: String(form.checker).trim(),
      timbanganKg: propTimb,
      jenis: form.jenis,
      catatan: form.catatan || '',
      noTransaksiSage: sageNo,
      status: 'Tersedia',
    });
  }

  var inboundId = makeId_('in');
  store.inboundLogs.push({
    id: inboundId,
    ownerId: 'default',
    tanggalMasuk: form.tanggalMasuk,
    noTransaksiSage: sageNo,
    kodeSku: String(form.kodeSku || '').trim(),
    namaBarang: String(form.namaBarang || '').trim(),
    grade: String(form.grade || 'Standard').trim(),
    jumlahZak: grandTotalZak,
    jumlahKg: grandTotalKg,
    lot: formatLotSummary_(normalized),
    lotDetails: flatDetails,
    asalPemasok: String(form.asalPemasok || '-').trim(),
    noPoSuratJalan: String(form.noPoSuratJalan).trim(),
    lokasi: formatLocationsSummary_(normalized),
    checker: String(form.checker).trim(),
    timbangan: actualTimbangan,
    jenis: form.jenis,
    catatan: form.catatan || '',
    unloadScheduleId: form.unloadScheduleId || '',
    batchId: createdBatchIds[0],
    batchIds: createdBatchIds,
    diisiOlehJabatan: roleLabel,
  });

  var jm = String(form.jamMulai || '').trim();
  var js = String(form.jamSelesai || '').trim();
  var dur = computeDuration_(jm, js);
  store.transactionDetails.push({
    id: makeId_('trx'),
    ownerId: 'default',
    tanggal: form.tanggalMasuk,
    noTransaksiSage: sageNo,
    noDo: String(form.noPoSuratJalan).trim(),
    kodeSku: String(form.kodeSku || '').trim(),
    namaBarang: String(form.namaBarang || '').trim(),
    jumlahZak: grandTotalZak,
    jamMulai: jm,
    jamSelesai: js,
    lamaWaktu: dur.lamaWaktu,
    durasiMenit: dur.durasiMenit,
    kerani: String(form.kerani || '').trim() || String(form.checker).trim(),
    jenis: form.jenis,
    sumber: 'Barang Masuk',
    referensiId: inboundId,
    diisiOlehJabatan: roleLabel,
  });

  return {};
}

function allocateFifoStock_(batches, kodeSku, requestedZak, mode, includeRestricted, manualOverrides) {
  var restricted = { Perbaikan: true, Karantina: true };
  var safeReq = Math.max(0, roundQty_(Number(requestedZak) || 0));
  var targetSkuLower = String(kodeSku || '').trim().toLowerCase();
  var active = batches.filter(function (b) {
    if (String(b.kodeSku || '').trim().toLowerCase() !== targetSkuLower) return false;
    if (b.sisaZak <= 0 || b.status === 'Habis') return false;
    if (!includeRestricted && restricted[b.lokasiArea]) return false;
    return true;
  });

  active.sort(function (a, b) {
    var d = String(a.tanggalMasuk).localeCompare(String(b.tanggalMasuk));
    if (d !== 0) return d;
    if (a.urutanMasuk !== b.urutanMasuk) return a.urutanMasuk - b.urutanMasuk;
    return String(a.lokasiKode).localeCompare(String(b.lokasiKode));
  });

  var totalAvail = 0;
  for (var i = 0; i < active.length; i++) totalAvail = roundQty_(totalAvail + active[i].sisaZak);

  var remaining = safeReq;
  var allocations = [];
  for (var idx = 0; idx < active.length; idx++) {
    var batch = active[idx];
    var take = 0;
    if (mode === 'fifo') {
      if (remaining > 0) {
        take = roundQty_(Math.min(batch.sisaZak, remaining));
        remaining = roundQty_(remaining - take);
      }
    } else {
      var rawMan = roundQty_(Number((manualOverrides || {})[batch.id]) || 0);
      take = roundQty_(Math.max(0, Math.min(batch.sisaZak, rawMan)));
    }
    allocations.push({
      batchId: batch.id,
      lokasiKode: batch.lokasiKode,
      lokasiArea: batch.lokasiArea,
      lot: batch.lot,
      lotDetails: batch.lotDetails,
      tanggalMasuk: batch.tanggalMasuk,
      urutanMasuk: batch.urutanMasuk,
      urutanFifo: idx + 1,
      jenis: batch.jenis,
      sisaTersediaZak: batch.sisaZak,
      ambilZak: take,
      ambilKg: roundQty_(take * KG_PER_ZAK),
      sisaSetelahAmbilZak: roundQty_(batch.sisaZak - take),
      isNonStandardArea: Boolean(restricted[batch.lokasiArea]),
    });
  }

  var totalAlloc = 0;
  var picked = [];
  for (var a = 0; a < allocations.length; a++) {
    totalAlloc = roundQty_(totalAlloc + allocations[a].ambilZak);
    if (allocations[a].ambilZak > 0) picked.push(allocations[a]);
  }
  var shortfall = Math.max(0, roundQty_(safeReq - totalAlloc));
  var skipped = [];
  if (picked.length > 0) {
    var latestIdx = 0;
    for (var p = 0; p < picked.length; p++) {
      if (picked[p].urutanFifo > latestIdx) latestIdx = picked[p].urutanFifo;
    }
    for (var q = 0; q < allocations.length; q++) {
      if (allocations[q].urutanFifo < latestIdx && allocations[q].sisaSetelahAmbilZak > 0) {
        skipped.push({
          batchId: allocations[q].batchId,
          lokasiKode: allocations[q].lokasiKode,
          tanggalMasuk: allocations[q].tanggalMasuk,
          sisaZak: allocations[q].sisaSetelahAmbilZak,
        });
      }
    }
  }

  var compliant = skipped.length === 0;
  var isMatchReq = Math.abs(totalAlloc - safeReq) < 0.001;
  var msg = totalAvail === 0
    ? 'Stok tersedia untuk SKU ' + kodeSku + ' kosong (0 zak).'
    : mode === 'fifo'
    ? (isMatchReq && safeReq > 0
        ? 'Rekomendasi FIFO membagi ' + totalAlloc + ' zak ke ' + picked.length + ' lokasi berdasarkan tanggal masuk tertua.'
        : 'Stok hanya mencukupi ' + totalAlloc + ' zak dari ' + safeReq + ' zak yang diminta.')
    : (!compliant
        ? 'Peringatan FIFO: Anda melewati stok lebih lama.'
        : 'Pengambilan manual sesuai urutan FIFO untuk ' + totalAlloc + ' zak.');

  return {
    kodeSku: kodeSku,
    mode: mode === 'manual' ? 'manual' : 'fifo',
    requestedZak: safeReq,
    requestedKg: roundQty_(safeReq * KG_PER_ZAK),
    totalAvailableZak: totalAvail,
    totalAllocatedZak: totalAlloc,
    totalAllocatedKg: roundQty_(totalAlloc * KG_PER_ZAK),
    shortfallZak: shortfall,
    isFulfilled: isMatchReq && safeReq > 0,
    isFifoCompliant: compliant,
    fifoAuditMessage: msg,
    allocations: allocations,
    skippedOlderBatches: skipped,
  };
}

function filterStoreForRole_(store, role) {
  var base = {
    workspace: store.workspace,
    skus: [],
    locations: [],
    customers: [],
    stockBatches: [],
    unloadSchedules: [],
    loadSchedules: [],
    dockQueues: [],
    inboundLogs: [],
    outboundLogs: [],
    transactionDetails: [],
    inspectionAssets: [],
    inspectionLogs: [],
    fuelUsageLogs: [],
    consumableStockLogs: [],
    stockOpnameLogs: [],
    overStapelLogs: [],
    customerReturns: [],
  };

  var sortedFuel = (store.fuelUsageLogs || []).slice().sort(function (a, b) {
    return String(b.tanggal).localeCompare(String(a.tanggal));
  });
  var sortedCons = recalculateConsumableBalances_(store.consumableStockLogs || []).slice().reverse();
  var sortedOpname = (store.stockOpnameLogs || []).slice().sort(function (a, b) {
    return String(b.tanggalOpname).localeCompare(String(a.tanggalOpname));
  });
  var sortedOverStapel = (store.overStapelLogs || []).slice().sort(function (a, b) {
    return String(b.tanggal).localeCompare(String(a.tanggal));
  });
  var sortedReturns = (store.customerReturns || []).slice().sort(function (a, b) {
    return String(b.tanggalRetur || '').localeCompare(String(a.tanggalRetur || ''));
  });

  if (role === 'KEPALA_GUDANG' || role === 'WAKIL_KEPALA' || role === 'ADMIN') {
    store.skus.sort(function (a, b) { return a.kodeSku.localeCompare(b.kodeSku); });
    store.locations.sort(function (a, b) { return a.kodeArea.localeCompare(b.kodeArea); });
    store.customers = (store.customers || []).slice().sort(function (a, b) {
      return String(a.namaCustomer || '').localeCompare(String(b.namaCustomer || ''));
    });
    store.inboundLogs.sort(function (a, b) { return b.tanggalMasuk.localeCompare(a.tanggalMasuk); });
    store.outboundLogs.sort(function (a, b) { return b.tanggalKeluar.localeCompare(a.tanggalKeluar); });
    store.unloadSchedules.sort(function (a, b) { return b.tanggal.localeCompare(a.tanggal); });
    store.loadSchedules.sort(function (a, b) { return b.tanggal.localeCompare(a.tanggal); });
    store.dockQueues.sort(function (a, b) { return b.tanggal.localeCompare(a.tanggal); });
    store.fuelUsageLogs = sortedFuel;
    store.consumableStockLogs = sortedCons;
    store.stockOpnameLogs = sortedOpname;
    store.overStapelLogs = sortedOverStapel;
    store.customerReturns = sortedReturns;
    return store;
  }

  var def = ROLE_DEFINITIONS[role];
  var allowedCats = {};
  for (var i = 0; i < def.allowedInspectionCategories.length; i++) {
    allowedCats[def.allowedInspectionCategories[i]] = true;
  }
  var includeQueues = def.allowedMenus.indexOf('antrian-bongkar-muat') !== -1;
  var includeStockViews =
    def.allowedMenus.indexOf('kartu-stok-barang') !== -1 ||
    def.allowedMenus.indexOf('stok-opname') !== -1;

  if (includeStockViews) {
    base.skus = store.skus.slice().sort(function (a, b) { return a.kodeSku.localeCompare(b.kodeSku); });
    base.locations = store.locations.slice().sort(function (a, b) { return a.kodeArea.localeCompare(b.kodeArea); });
    base.stockBatches = store.stockBatches;
    base.inboundLogs = store.inboundLogs.slice().sort(function (a, b) { return b.tanggalMasuk.localeCompare(a.tanggalMasuk); });
    base.outboundLogs = store.outboundLogs.slice().sort(function (a, b) { return b.tanggalKeluar.localeCompare(a.tanggalKeluar); });
    base.stockOpnameLogs = sortedOpname;
  }

  base.dockQueues = includeQueues ? store.dockQueues : [];
  base.inspectionAssets = store.inspectionAssets.filter(function (a) { return allowedCats[a.kategori]; });
  base.inspectionLogs = store.inspectionLogs.filter(function (l) { return allowedCats[l.kategori]; });
  base.fuelUsageLogs = role === 'FORKLIFT' ? sortedFuel : [];
  return base;
}

function errResp_(status, msg) {
  return JSON.stringify({ __error: true, status: status, error: msg });
}

/**
 * Entry point tunggal yang dipanggil frontend lewat `google.script.run.wmsDispatch(...)`
 */
function wmsDispatch(requestJson) {
  var req = JSON.parse(requestJson || '{}');
  var action = req.action;
  var token = req.token || '';
  var p = req.payload || {};

  // --- Endpoint Auth Publik ---
  if (action === 'auth:status') {
    var props = PropertiesService.getScriptProperties();
    var kgSet = Boolean(props.getProperty(PROP_PREFIX_AUTH + 'KEPALA_GUDANG'));
    var wkSet = Boolean(props.getProperty(PROP_PREFIX_AUTH + 'WAKIL_KEPALA'));
    var admSet = Boolean(props.getProperty(PROP_PREFIX_AUTH + 'ADMIN'));
    var masterRec = Boolean(props.getProperty('WMS_RECOVERY_CODE'));
    var kgRec = masterRec || Boolean(props.getProperty(PROP_PREFIX_RECOVERY + 'KEPALA_GUDANG'));
    var wkRec = masterRec || Boolean(props.getProperty(PROP_PREFIX_RECOVERY + 'WAKIL_KEPALA'));
    var admRec = masterRec || Boolean(props.getProperty(PROP_PREFIX_RECOVERY + 'ADMIN'));
    return JSON.stringify({
      protectedRoles: {
        KEPALA_GUDANG: { configured: kgSet, viaEnv: false, needsSetup: !kgSet, hasRecoveryCode: kgRec },
        WAKIL_KEPALA: { configured: wkSet, viaEnv: false, needsSetup: !wkSet, hasRecoveryCode: wkRec },
        ADMIN: { configured: admSet, viaEnv: false, needsSetup: !admSet, hasRecoveryCode: admRec },
      },
    });
  }

  if (action === 'auth:setup') {
    if (p.role !== 'KEPALA_GUDANG' && p.role !== 'WAKIL_KEPALA' && p.role !== 'ADMIN') {
      return errResp_(400, 'Setup password hanya untuk Kepala Gudang, Wakil Kepala, atau Admin.');
    }
    if (typeof p.password !== 'string' || p.password.length < 6) {
      return errResp_(400, 'Password minimal harus 6 karakter.');
    }
    if (PropertiesService.getScriptProperties().getProperty(PROP_PREFIX_AUTH + p.role)) {
      return errResp_(409, 'Password jabatan ini sudah dikonfigurasi. Silakan login.');
    }
    saveRolePassword_(p.role, p.password);
    var initRecCode = generateRecoveryCode_();
    saveRecoveryCode_(p.role, initRecCode);
    var defSetup = ROLE_DEFINITIONS[p.role];
    return JSON.stringify({
      token: createSessionToken_(p.role),
      role: defSetup.role,
      label: defSetup.label,
      allowedMenus: defSetup.allowedMenus,
      canChangePassword: true,
      recoveryCode: initRecCode,
    });
  }

  if (action === 'auth:login') {
    var defLogin = ROLE_DEFINITIONS[p.role];
    if (!defLogin) return errResp_(400, 'Jabatan tidak dikenali.');
    if (defLogin.requiresPassword) {
      if (!p.password) return errResp_(400, 'Password wajib diisi untuk jabatan ' + defLogin.label + '.');
      var check = verifyRolePassword_(p.role, p.password);
      if (!check.ok) {
        return errResp_(check.reason === 'not_configured' ? 403 : 401,
          check.reason === 'not_configured'
            ? 'Password ' + defLogin.label + ' belum diatur.'
            : 'Password ' + defLogin.label + ' salah.');
      }
    }
    return JSON.stringify({
      token: createSessionToken_(p.role),
      role: defLogin.role,
      label: defLogin.label,
      allowedMenus: defLogin.allowedMenus,
      canChangePassword: defLogin.requiresPassword,
    });
  }

  if (action === 'auth:forgotPassword') {
    var fRole = p.role;
    var fMethod = p.method;
    var fCode = p.verificationCode;
    var fNewPass = p.newPassword;
    if (fRole !== 'KEPALA_GUDANG' && fRole !== 'WAKIL_KEPALA' && fRole !== 'ADMIN') {
      return errResp_(400, 'Reset password hanya berlaku untuk Kepala Gudang, Wakil Kepala, atau Admin.');
    }
    if (typeof fNewPass !== 'string' || fNewPass.length < 6) {
      return errResp_(400, 'Password baru minimal 6 karakter.');
    }
    if (!fCode || !String(fCode).trim()) {
      return errResp_(400, 'Kode verifikasi wajib diisi.');
    }
    if (!PropertiesService.getScriptProperties().getProperty(PROP_PREFIX_AUTH + fRole)) {
      return errResp_(400, 'Password jabatan ini belum diatur. Klik kartu jabatan untuk membuat password awal.');
    }
    if (fMethod === 'kepala_gudang_auth') {
      if (fRole !== 'ADMIN' && fRole !== 'WAKIL_KEPALA') {
        return errResp_(400, 'Otorisasi Kepala Gudang hanya untuk mereset akun Admin atau Wakil Kepala.');
      }
      var kgRes = verifyRolePassword_('KEPALA_GUDANG', String(fCode));
      if (!kgRes.ok) {
        return errResp_(401, 'Password Kepala Gudang tidak sesuai.');
      }
      saveRolePassword_(fRole, fNewPass);
      return JSON.stringify({ ok: true });
    }
    var recCheck = verifyRecoveryCode_(fRole, fCode);
    if (!recCheck.ok) {
      if (recCheck.reason === 'not_configured') {
        return errResp_(400, fRole !== 'KEPALA_GUDANG'
          ? 'Kode pemulihan belum dibuat. Gunakan opsi Otorisasi Kepala Gudang.'
          : 'Kode pemulihan belum dibuat. Gunakan fungsi resetPasswordJabatan di editor Apps Script.');
      }
      return errResp_(401, 'Kode pemulihan tidak sesuai.');
    }
    saveRolePassword_(fRole, fNewPass);
    var rotatedRec;
    if (!recCheck.usedMaster) {
      rotatedRec = generateRecoveryCode_();
      saveRecoveryCode_(fRole, rotatedRec);
    }
    return JSON.stringify({ ok: true, newRecoveryCode: rotatedRec });
  }

  if (action === 'auth:logout') {
    if (token) PropertiesService.getScriptProperties().deleteProperty(PROP_PREFIX_SESS + token);
    return JSON.stringify({ ok: true });
  }

  // --- Validasi Sesi ---
  var session = getSessionFromToken_(token);
  if (!session) return errResp_(401, 'Sesi login telah berakhir atau tidak valid. Silakan login kembali.');

  var role = session.role;
  var roleLabel = ROLE_DEFINITIONS[role].label;

  if (action === 'auth:changePassword') {
    if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') {
      return errResp_(403, 'Jabatan Anda tidak memiliki izin untuk aksi ini.');
    }
    var isLeader = role === 'KEPALA_GUDANG' || role === 'WAKIL_KEPALA';
    var target = (isLeader && (p.targetRole === 'ADMIN' || p.targetRole === 'WAKIL_KEPALA' || p.targetRole === 'KEPALA_GUDANG'))
      ? p.targetRole
      : role;
    if (typeof p.newPassword !== 'string' || p.newPassword.length < 6) {
      return errResp_(400, 'Password baru minimal 6 karakter.');
    }
    if (target === role) {
      if (!p.currentPassword || !verifyRolePassword_(role, p.currentPassword).ok) {
        return errResp_(401, 'Password lama tidak sesuai.');
      }
    }
    saveRolePassword_(target, p.newPassword);
    return JSON.stringify({ ok: true });
  }

  if (action === 'auth:generateRecoveryCode') {
    if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') {
      return errResp_(403, 'Jabatan Anda tidak memiliki izin untuk aksi ini.');
    }
    var isLeaderRec = role === 'KEPALA_GUDANG' || role === 'WAKIL_KEPALA';
    var recTarget = (isLeaderRec && (p.targetRole === 'ADMIN' || p.targetRole === 'WAKIL_KEPALA' || p.targetRole === 'KEPALA_GUDANG'))
      ? p.targetRole
      : role;
    if (recTarget === role) {
      if (!p.currentPassword || !verifyRolePassword_(role, p.currentPassword).ok) {
        return errResp_(401, 'Password saat ini tidak sesuai.');
      }
    }
    var newCode = generateRecoveryCode_();
    saveRecoveryCode_(recTarget, newCode);
    return JSON.stringify({ recoveryCode: newCode });
  }

  var ss = getAllSheetsPrepared_();

  if (action === 'wms:state') {
    var readOnlyStore = loadStore_(ss);
    syncTransactionsFromInboundOutbound_(readOnlyStore);
    return JSON.stringify(filterStoreForRole_(readOnlyStore, role));
  }

  if (action === 'fifo:recommend') {
    if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
    var stFifo = loadStore_(ss);
    var srcBatches = Array.isArray(p.batches) && p.batches.length > 0 ? p.batches : stFifo.stockBatches;
    return JSON.stringify(
      allocateFifoStock_(srcBatches, p.kodeSku, p.requestedZak, p.mode, Boolean(p.includeRestrictedAreas), p.manualOverrides),
    );
  }

  // --- Operasi Tulis dengan LockService agar Aman Multi-User ---
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var store = loadStore_(ss);

    if (action === 'sku:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      if (p.id) {
        store.skus = store.skus.map(function (s) {
          return s.id === p.id ? { id: s.id, ownerId: 'default', kodeSku: p.kodeSku, namaBarang: p.namaBarang, grade: p.grade, asalPemasok: p.asalPemasok } : s;
        });
      } else {
        store.skus.push({ id: makeId_('sku'), ownerId: 'default', kodeSku: p.kodeSku, namaBarang: p.namaBarang, grade: p.grade, asalPemasok: p.asalPemasok });
      }
      saveStore_(ss, store, ['Master_SKU']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'sku:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      store.skus = store.skus.filter(function (s) { return s.id !== p.id; });
      saveStore_(ss, store, ['Master_SKU']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'location:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      if (p.id) {
        store.locations = store.locations.map(function (l) {
          return l.id === p.id ? { id: l.id, ownerId: 'default', kodeArea: p.kodeArea, area: p.area, kapasitasMaksimalZak: Number(p.kapasitasMaksimalZak) } : l;
        });
      } else {
        store.locations.push({ id: makeId_('loc'), ownerId: 'default', kodeArea: p.kodeArea, area: p.area, kapasitasMaksimalZak: Number(p.kapasitasMaksimalZak) });
      }
      saveStore_(ss, store, ['Master_Lokasi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'location:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      store.locations = store.locations.filter(function (l) { return l.id !== p.id; });
      saveStore_(ss, store, ['Master_Lokasi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'unload:create') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var uKodeSku = String(p.kodeSku || '').trim();
      var uNamaBarang = String(p.namaBarang || '').trim();
      if (!uKodeSku || !uNamaBarang || !String(p.noPoSuratJalan || '').trim()) {
        return errResp_(400, 'Kode SKU, Nama Barang, dan No PO / Surat Jalan wajib diisi.');
      }
      var hasKgUnl = typeof p.jumlahKg === 'number' && !isNaN(p.jumlahKg) && p.jumlahKg > 0;
      var zakIn = roundQty_(hasKgUnl && !(Number(p.jumlahZak) > 0) ? Number(p.jumlahKg) / KG_PER_ZAK : Number(p.jumlahZak) || 0);
      var kgIn = roundQty_(hasKgUnl ? Number(p.jumlahKg) : zakIn * KG_PER_ZAK);
      if (zakIn <= 0) return errResp_(400, 'Jumlah bongkar harus lebih dari 0.');
      var schId = makeId_('unload');
      var qId = makeId_('queue');
      store.dockQueues.push({
        id: qId, ownerId: 'default', tipe: 'Bongkar', referensiId: schId,
        noDokumen: String(p.noPoSuratJalan).trim(), tanggal: p.tanggal, kodeSku: uKodeSku,
        namaBarang: uNamaBarang, pihakTerkait: String(p.asalPemasok || '-').trim(), jumlahZak: zakIn,
        jumlahKg: kgIn, jenis: p.jenis, transporter: p.transporter || '',
        noMobil: p.noMobil || '', namaSopir: p.namaSopir || '', jamMasuk: '', jamKeluar: '',
        petugasSatpam: '', status: 'Menunggu', diisiOlehJabatan: roleLabel,
      });
      store.unloadSchedules.push({
        id: schId, ownerId: 'default', tanggal: p.tanggal, noTransaksiSage: '',
        kodeSku: uKodeSku, namaBarang: uNamaBarang, grade: String(p.grade || 'Standard').trim(),
        asalPemasok: String(p.asalPemasok || '-').trim(), jumlahZak: zakIn, jumlahKg: kgIn,
        noPoSuratJalan: String(p.noPoSuratJalan).trim(), jenis: p.jenis, transporter: p.transporter || '',
        noMobil: p.noMobil || '', namaSopir: p.namaSopir || '', catatan: p.catatan || '',
        status: 'Dalam Antrian', queueId: qId, diisiOlehJabatan: roleLabel,
      });
      saveStore_(ss, store, ['Jadwal_Bongkar', 'Antrian_Bongkar_Muat']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'unload:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var targetUnl = null;
      store.unloadSchedules = store.unloadSchedules.filter(function (u) {
        if (u.id === p.id) { targetUnl = u; return false; }
        return true;
      });
      if (targetUnl && targetUnl.queueId) {
        store.dockQueues = store.dockQueues.filter(function (q) { return q.id !== targetUnl.queueId; });
      }
      saveStore_(ss, store, ['Jadwal_Bongkar', 'Antrian_Bongkar_Muat']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'unload:process') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var sch = null;
      for (var u = 0; u < store.unloadSchedules.length; u++) {
        if (store.unloadSchedules[u].id === p.id) { sch = store.unloadSchedules[u]; break; }
      }
      if (!sch) return errResp_(404, 'Jadwal bongkar tidak ditemukan.');
      if (sch.status === 'Selesai') return errResp_(400, 'Jadwal bongkar ini sudah diproses sebelumnya.');

      var resKodeSku = String(p.kodeSku || '').trim() || sch.kodeSku;
      var resNamaBarang = String(p.namaBarang || '').trim() || sch.namaBarang;
      var matchedSkuUnl = null;
      for (var su = 0; su < store.skus.length; su++) {
        if (String(store.skus[su].kodeSku).toLowerCase() === resKodeSku.toLowerCase()) {
          matchedSkuUnl = store.skus[su];
          break;
        }
      }
      var resGrade = String(p.grade || '').trim() || (matchedSkuUnl && matchedSkuUnl.grade) || sch.grade || 'Standard';
      var resPemasok = String(p.asalPemasok || '').trim() || (matchedSkuUnl && matchedSkuUnl.asalPemasok) || sch.asalPemasok || '-';
      var resTanggalMasuk = String(p.tanggalMasuk || '').trim() || sch.tanggal;

      var resUnl = executeInboundEntry_(store, roleLabel, {
        tanggalMasuk: resTanggalMasuk,
        noTransaksiSage: p.noTransaksiSage || '',
        kodeSku: resKodeSku,
        namaBarang: resNamaBarang,
        grade: resGrade,
        asalPemasok: resPemasok,
        noPoSuratJalan: sch.noPoSuratJalan,
        unloadScheduleId: sch.id,
        jumlahZak: p.jumlahZak || sch.jumlahZak,
        lot: p.lot,
        lokasiKode: p.lokasiKode,
        lokasiArea: p.lokasiArea,
        lotItems: p.lotItems,
        checker: p.checker,
        timbangan: p.timbangan,
        jenis: p.jenis,
        catatan: p.catatan,
        jamMulai: p.jamMulai,
        jamSelesai: p.jamSelesai,
        kerani: p.kerani,
      });
      if (resUnl.error) return errResp_(400, resUnl.error);

      sch.kodeSku = resKodeSku;
      sch.namaBarang = resNamaBarang;
      sch.grade = resGrade;
      sch.asalPemasok = resPemasok;
      sch.status = 'Selesai';
      if (sch.queueId) {
        store.dockQueues = store.dockQueues.map(function (q) {
          if (q.id === sch.queueId) {
            q.kodeSku = resKodeSku;
            q.namaBarang = resNamaBarang;
            q.status = 'Selesai';
          }
          return q;
        });
      }
      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Stok_Batch', 'Barang_Masuk', 'Rincian_Transaksi', 'Jadwal_Bongkar', 'Antrian_Bongkar_Muat']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'inbound:create') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var rawInSku = String(p.kodeSku || '').trim();
      if (!rawInSku) return errResp_(400, 'Kode SKU wajib diisi.');
      var skuFound = null;
      for (var s = 0; s < store.skus.length; s++) {
        if (String(store.skus[s].kodeSku).toLowerCase() === rawInSku.toLowerCase()) { skuFound = store.skus[s]; break; }
      }
      var finalInKode = skuFound ? skuFound.kodeSku : rawInSku;
      var finalInNama = String(p.namaBarang || '').trim() || (skuFound && skuFound.namaBarang) || '';
      if (!finalInNama) return errResp_(400, 'Nama Barang wajib diisi untuk SKU manual.');
      var resDir = executeInboundEntry_(store, roleLabel, {
        tanggalMasuk: p.tanggalMasuk,
        noTransaksiSage: p.noTransaksiSage || '',
        kodeSku: finalInKode,
        namaBarang: finalInNama,
        grade: String(p.grade || '').trim() || (skuFound && skuFound.grade) || 'Standard',
        asalPemasok: String(p.asalPemasok || '').trim() || (skuFound && skuFound.asalPemasok) || '-',
        noPoSuratJalan: p.noPoSuratJalan,
        lotItems: p.lotItems,
        checker: p.checker,
        timbangan: p.timbangan,
        jenis: p.jenis,
        catatan: p.catatan || '',
        jamMulai: p.jamMulai,
        jamSelesai: p.jamSelesai,
        kerani: p.kerani,
      });
      if (resDir.error) return errResp_(400, resDir.error);
      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Stok_Batch', 'Barang_Masuk', 'Rincian_Transaksi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'inbound:updateSage' || action === 'inbound:update') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var inLog = null;
      for (var x = 0; x < store.inboundLogs.length; x++) {
        if (store.inboundLogs[x].id === p.id) { inLog = store.inboundLogs[x]; break; }
      }
      if (!inLog) return errResp_(404, 'Data barang masuk tidak ditemukan.');

      var nextInTanggal = String(p.tanggalMasuk !== undefined ? p.tanggalMasuk : inLog.tanggalMasuk).trim();
      var nextInSage = typeof p.noTransaksiSage === 'string' ? p.noTransaksiSage.trim() : inLog.noTransaksiSage;
      var nextInSku = String(p.kodeSku !== undefined ? p.kodeSku : inLog.kodeSku).trim();
      var nextInNama = String(p.namaBarang !== undefined ? p.namaBarang : inLog.namaBarang).trim();
      var nextInGrade = String(p.grade !== undefined ? p.grade : inLog.grade).trim() || 'Standard';
      var nextInPemasok = String(p.asalPemasok !== undefined ? p.asalPemasok : inLog.asalPemasok).trim() || '-';
      var nextInPoSj = String(p.noPoSuratJalan !== undefined ? p.noPoSuratJalan : inLog.noPoSuratJalan).trim();
      var nextInChecker = String(p.checker !== undefined ? p.checker : inLog.checker).trim();
      var nextInJenis = p.jenis || inLog.jenis;
      var nextInCatatan = typeof p.catatan === 'string' ? p.catatan.trim() : inLog.catatan;
      if (!nextInTanggal || !nextInSku || !nextInNama || !nextInPoSj || !nextInChecker) {
        return errResp_(400, 'Tanggal, Kode SKU, Nama Barang, No PO/SJ, dan Checker wajib diisi.');
      }

      var linked = {};
      if (inLog.batchId) linked[inLog.batchId] = true;
      if (Array.isArray(inLog.batchIds)) {
        for (var bIdx = 0; bIdx < inLog.batchIds.length; bIdx++) linked[inLog.batchIds[bIdx]] = true;
      }

      var linkedBatches = [];
      var pickedZakTotal = 0;
      for (var lb = 0; lb < store.stockBatches.length; lb++) {
        if (linked[store.stockBatches[lb].id]) {
          linkedBatches.push(store.stockBatches[lb]);
          pickedZakTotal += Math.max(0, Number(store.stockBatches[lb].jumlahZakAwal) - Number(store.stockBatches[lb].sisaZak));
        }
      }

      var hasLotEdit = Array.isArray(p.lotItems) && p.lotItems.length > 0;
      if (hasLotEdit && pickedZakTotal > 0) {
        return errResp_(400, 'Lot, lokasi, dan jumlah zak tidak dapat diubah karena ' + pickedZakTotal + ' zak sudah keluar di Barang Keluar.');
      }

      var nextInTimb = (typeof p.timbangan === 'number' && !isNaN(p.timbangan) && p.timbangan >= 0) ? p.timbangan : inLog.timbangan;

      if (hasLotEdit) {
        var normEdit = normalizeLotItems_(p.lotItems);
        if (normEdit.length === 0) return errResp_(400, 'Minimal 1 lot dengan jumlah zak (> 0) dan lokasi valid wajib diisi.');

        var usedEditByLoc = {};
        for (var ub = 0; ub < store.stockBatches.length; ub++) {
          var sbItem = store.stockBatches[ub];
          if (linked[sbItem.id]) continue;
          if (sbItem.sisaZak > 0 && sbItem.status === 'Tersedia') {
            usedEditByLoc[sbItem.lokasiKode] = (usedEditByLoc[sbItem.lokasiKode] || 0) + sbItem.sisaZak;
          }
        }

        var locLookupEdit = {};
        for (var lm = 0; lm < store.locations.length; lm++) {
          locLookupEdit[store.locations[lm].kodeArea.toUpperCase()] = store.locations[lm];
        }
        var incByLoc = {};
        var areaByCode = {};
        var locOrderEdit = [];
        for (var ni = 0; ni < normEdit.length; ni++) {
          var nItem = normEdit[ni];
          var tLoc = locLookupEdit[nItem.lokasiKode.toUpperCase()];
          var fKode = tLoc ? tLoc.kodeArea : nItem.lokasiKode.trim().toUpperCase();
          var fArea = tLoc ? tLoc.area : (nItem.lokasiArea || 'Lokasi Manual');
          areaByCode[fKode] = fArea;
          if (!incByLoc[fKode]) {
            incByLoc[fKode] = [];
            locOrderEdit.push(fKode);
          }
          var editEntryObj = { lot: nItem.lot, jumlahZak: nItem.jumlahZak, lokasiKode: fKode, lokasiArea: fArea };
          if (nItem.isMixedLot) {
            editEntryObj.isMixedLot = true;
            editEntryObj.lotList = nItem.lotList;
          }
          incByLoc[fKode].push(editEntryObj);
        }
        for (var lo = 0; lo < locOrderEdit.length; lo++) {
          var lk = locOrderEdit[lo];
          var lObj = locLookupEdit[lk.toUpperCase()];
          if (lObj) {
            var lItems = incByLoc[lk];
            var incZak = 0;
            for (var li = 0; li < lItems.length; li++) incZak += lItems[li].jumlahZak;
            var exUsed = usedEditByLoc[lk] || 0;
            if (exUsed + incZak > lObj.kapasitasMaksimalZak) {
              return errResp_(400, 'Kapasitas lokasi ' + lk + ' tidak mencukupi untuk ' + incZak + ' zak.');
            }
          }
        }

        var grandZakEdit = 0;
        for (var gz = 0; gz < normEdit.length; gz++) grandZakEdit = roundQty_(grandZakEdit + normEdit[gz].jumlahZak);
        var grandKgEdit = roundQty_(grandZakEdit * KG_PER_ZAK);
        if (!nextInTimb) nextInTimb = grandKgEdit;

        var baseOrder = linkedBatches.length > 0 ? Number(linkedBatches[0].urutanMasuk) || Date.now() : Date.now();
        var keptBatches = store.stockBatches.filter(function (b) { return !linked[b.id]; });
        var recreatedIds = [];
        var flatEditDetails = [];
        for (var ci = 0; ci < locOrderEdit.length; ci++) {
          var cKode = locOrderEdit[ci];
          var cArea = areaByCode[cKode] || 'Lokasi Manual';
          var cItems = incByLoc[cKode];
          var cZak = 0;
          for (var cii = 0; cii < cItems.length; cii++) {
            cZak = roundQty_(cZak + cItems[cii].jumlahZak);
            flatEditDetails.push(cItems[cii]);
          }
          var cKg = roundQty_(cZak * KG_PER_ZAK);
          var cTimb = grandZakEdit > 0 ? Math.round((cZak / grandZakEdit) * nextInTimb * 10) / 10 : cKg;
          var newBId = (linkedBatches[ci] && linkedBatches[ci].id) || makeId_('batch');
          recreatedIds.push(newBId);
          keptBatches.push({
            id: newBId, ownerId: inLog.ownerId || 'default', tanggalMasuk: nextInTanggal,
            urutanMasuk: baseOrder + ci, kodeSku: nextInSku, namaBarang: nextInNama,
            grade: nextInGrade, jumlahZakAwal: cZak, sisaZak: cZak, sisaKg: cKg,
            lot: formatLotSummary_(cItems), lotDetails: cItems, asalPemasok: nextInPemasok,
            noPoSuratJalan: nextInPoSj, lokasiKode: cKode, lokasiArea: cArea,
            checker: nextInChecker, timbanganKg: cTimb, jenis: nextInJenis,
            catatan: nextInCatatan, noTransaksiSage: nextInSage, status: 'Tersedia',
          });
        }
        store.stockBatches = keptBatches;
        inLog.batchId = recreatedIds[0];
        inLog.batchIds = recreatedIds;
        inLog.jumlahZak = grandZakEdit;
        inLog.jumlahKg = grandKgEdit;
        inLog.lot = formatLotSummary_(normEdit);
        inLog.lotDetails = flatEditDetails;
        inLog.lokasi = formatLocationsSummary_(normEdit);
      } else {
        var totalBatchAwal = 0;
        for (var ta = 0; ta < linkedBatches.length; ta++) totalBatchAwal += Number(linkedBatches[ta].jumlahZakAwal) || 0;
        store.stockBatches = store.stockBatches.map(function (b) {
          if (!linked[b.id]) return b;
          b.tanggalMasuk = nextInTanggal;
          b.noTransaksiSage = nextInSage;
          b.kodeSku = nextInSku;
          b.namaBarang = nextInNama;
          b.grade = nextInGrade;
          b.asalPemasok = nextInPemasok;
          b.noPoSuratJalan = nextInPoSj;
          b.checker = nextInChecker;
          if (pickedZakTotal === 0 && totalBatchAwal > 0) {
            b.timbanganKg = Math.round((Number(b.jumlahZakAwal) / totalBatchAwal) * nextInTimb * 10) / 10;
          }
          b.jenis = nextInJenis;
          b.catatan = nextInCatatan;
          return b;
        });
      }

      inLog.tanggalMasuk = nextInTanggal;
      inLog.noTransaksiSage = nextInSage;
      inLog.kodeSku = nextInSku;
      inLog.namaBarang = nextInNama;
      inLog.grade = nextInGrade;
      inLog.asalPemasok = nextInPemasok;
      inLog.noPoSuratJalan = nextInPoSj;
      inLog.checker = nextInChecker;
      inLog.timbangan = nextInTimb;
      inLog.jenis = nextInJenis;
      inLog.catatan = nextInCatatan;
      inLog.diisiOlehJabatan = roleLabel;

      if (inLog.unloadScheduleId) {
        store.unloadSchedules = store.unloadSchedules.map(function (u) {
          if (u.id === inLog.unloadScheduleId) {
            u.noTransaksiSage = nextInSage;
            u.kodeSku = nextInSku;
            u.namaBarang = nextInNama;
            u.grade = nextInGrade;
            u.asalPemasok = nextInPemasok;
            u.noPoSuratJalan = nextInPoSj;
            u.jenis = nextInJenis;
          }
          return u;
        });
      }

      store.transactionDetails = store.transactionDetails.map(function (t) {
        if (t.referensiId === inLog.id || (inLog.unloadScheduleId && t.referensiId === inLog.unloadScheduleId)) {
          t.tanggal = nextInTanggal;
          t.noTransaksiSage = nextInSage;
          t.noDo = nextInPoSj;
          t.kodeSku = nextInSku;
          t.namaBarang = nextInNama;
          t.jumlahZak = inLog.jumlahZak;
          t.jenis = nextInJenis;
          t.manualOverride = false;
        }
        return t;
      });
      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Barang_Masuk', 'Stok_Batch', 'Rincian_Transaksi', 'Jadwal_Bongkar']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'inbound:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var delInLog = null;
      for (var di = 0; di < store.inboundLogs.length; di++) {
        if (store.inboundLogs[di].id === p.id) { delInLog = store.inboundLogs[di]; break; }
      }
      if (!delInLog) return errResp_(404, 'Data barang masuk tidak ditemukan.');

      var delLinked = {};
      if (delInLog.batchId) delLinked[delInLog.batchId] = true;
      if (Array.isArray(delInLog.batchIds)) {
        for (var dl = 0; dl < delInLog.batchIds.length; dl++) delLinked[delInLog.batchIds[dl]] = true;
      }

      store.inboundLogs = store.inboundLogs.filter(function (l) { return l.id !== delInLog.id; });
      store.stockBatches = store.stockBatches.filter(function (b) { return !delLinked[b.id]; });

      var delRefsIn = getDeletedTrxRefs_().filter(function (r) {
        return r !== 'in:' + delInLog.id && (!delInLog.unloadScheduleId || r !== 'in:' + delInLog.unloadScheduleId);
      });
      saveDeletedTrxRefs_(delRefsIn);

      if (delInLog.unloadScheduleId) {
        var targetQId = '';
        store.unloadSchedules = store.unloadSchedules.map(function (u) {
          if (u.id === delInLog.unloadScheduleId) {
            targetQId = u.queueId;
            u.status = 'Dalam Antrian';
          }
          return u;
        });
        if (targetQId) {
          store.dockQueues = store.dockQueues.map(function (q) {
            if (q.id === targetQId) q.status = 'Menunggu';
            return q;
          });
        }
      }

      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Barang_Masuk', 'Stok_Batch', 'Rincian_Transaksi', 'Jadwal_Bongkar', 'Antrian_Bongkar_Muat']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'load:create') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var hasKgLoad = typeof p.jumlahKg === 'number' && !isNaN(p.jumlahKg) && p.jumlahKg > 0;
      var zakOut = roundQty_(hasKgLoad && !(Number(p.jumlahZak) > 0) ? Number(p.jumlahKg) / KG_PER_ZAK : Number(p.jumlahZak) || 0);
      var kgOut = roundQty_(hasKgLoad ? Number(p.jumlahKg) : zakOut * KG_PER_ZAK);
      if (zakOut <= 0) return errResp_(400, 'Jumlah muat harus lebih dari 0.');
      var loadSchId = makeId_('load');
      var loadQId = makeId_('queue');
      store.dockQueues.push({
        id: loadQId, ownerId: 'default', tipe: 'Muat', referensiId: loadSchId,
        noDokumen: p.noDo, tanggal: p.tanggal, kodeSku: p.kodeSku,
        namaBarang: p.namaBarang, pihakTerkait: p.namaCustomer, jumlahZak: zakOut,
        jumlahKg: kgOut, jenis: p.jenis, transporter: p.transporter || '',
        noMobil: p.noMobil || '', namaSopir: p.namaSopir || '', jamMasuk: '', jamKeluar: '',
        petugasSatpam: '', status: 'Menunggu', diisiOlehJabatan: roleLabel,
      });
      store.loadSchedules.push({
        id: loadSchId, ownerId: 'default', tanggal: p.tanggal, noDo: p.noDo,
        kodeSku: p.kodeSku, namaBarang: p.namaBarang, namaCustomer: p.namaCustomer,
        jumlahZak: zakOut, jumlahKg: kgOut, jenis: p.jenis,
        transporter: p.transporter || '', noMobil: p.noMobil || '', namaSopir: p.namaSopir || '',
        catatan: p.catatan || '', status: 'Dalam Antrian', queueId: loadQId,
        diisiOlehJabatan: roleLabel,
      });
      var custAddedLoad = ensureCustomerRegistered_(store, p.namaCustomer, 'Manual');
      saveStore_(
        ss,
        store,
        custAddedLoad ? ['Jadwal_Muatan', 'Antrian_Bongkar_Muat', 'Master_Customer'] : ['Jadwal_Muatan', 'Antrian_Bongkar_Muat'],
      );
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'load:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var targetLoad = null;
      store.loadSchedules = store.loadSchedules.filter(function (l) {
        if (l.id === p.id) { targetLoad = l; return false; }
        return true;
      });
      if (targetLoad && targetLoad.queueId) {
        store.dockQueues = store.dockQueues.filter(function (q) { return q.id !== targetLoad.queueId; });
      }
      saveStore_(ss, store, ['Jadwal_Muatan', 'Antrian_Bongkar_Muat']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'load:process') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var lSch = null;
      for (var ls = 0; ls < store.loadSchedules.length; ls++) {
        if (store.loadSchedules[ls].id === p.id) { lSch = store.loadSchedules[ls]; break; }
      }
      if (!lSch) return errResp_(404, 'Jadwal muatan tidak ditemukan.');
      if (lSch.status === 'Selesai') return errResp_(400, 'Jadwal muatan ini sudah diproses sebelumnya.');

      var selected = (p.allocations || [])
        .map(function (a) { return Object.assign({}, a, { ambilZak: roundQty_(Number(a.ambilZak) || 0) }); })
        .filter(function (a) { return a.ambilZak > 0; });
      if (selected.length === 0) return errResp_(400, 'Pilih minimal 1 lokasi pengambilan dengan jumlah zak > 0.');

      for (var sv = 0; sv < selected.length; sv++) {
        var bCheck = null;
        for (var sb = 0; sb < store.stockBatches.length; sb++) {
          if (store.stockBatches[sb].id === selected[sv].batchId) { bCheck = store.stockBatches[sb]; break; }
        }
        if (!bCheck || bCheck.sisaZak + 0.001 < selected[sv].ambilZak) {
          return errResp_(400, 'Stok di ' + selected[sv].lokasiKode + ' tidak mencukupi.');
        }
      }

      var safeCheckerLoad = String(p.checker || '').trim();
      var startLoad = String(p.jamMulai || '').trim();
      var endLoad = String(p.jamSelesai || '').trim();
      var durLoad = computeDuration_(startLoad, endLoad);
      var totalPicked = 0;
      for (var sp = 0; sp < selected.length; sp++) {
        var sel = selected[sp];
        var batch = null;
        for (var bs = 0; bs < store.stockBatches.length; bs++) {
          if (store.stockBatches[bs].id === sel.batchId) { batch = store.stockBatches[bs]; break; }
        }
        batch.sisaZak = Math.max(0, roundQty_(batch.sisaZak - sel.ambilZak));
        batch.sisaKg = roundQty_(batch.sisaZak * KG_PER_ZAK);
        batch.status = batch.sisaZak <= 0.001 ? 'Habis' : 'Tersedia';
        totalPicked = roundQty_(totalPicked + sel.ambilZak);

        store.outboundLogs.push({
          id: makeId_('out'), ownerId: 'default', tanggalKeluar: p.tanggalKeluar,
          noDo: lSch.noDo, kodeSku: lSch.kodeSku, namaBarang: lSch.namaBarang,
          jumlahZak: sel.ambilZak, jumlahKg: roundQty_(sel.ambilZak * KG_PER_ZAK),
          namaCustomer: lSch.namaCustomer, lokasi: sel.lokasiKode, lot: sel.lot,
          lotDetails: batch.lotDetails, checker: safeCheckerLoad, jenis: lSch.jenis,
          metodePengambilan: p.metodePengambilan, loadScheduleId: lSch.id,
          batchId: sel.batchId,
          jamMulai: startLoad,
          jamSelesai: endLoad,
          transporter: lSch.transporter || '',
          noMobil: lSch.noMobil || '',
          namaSopir: lSch.namaSopir || '',
          diisiOlehJabatan: roleLabel,
        });
      }

      store.transactionDetails.push({
        id: makeId_('trx'), ownerId: 'default', tanggal: p.tanggalKeluar,
        noTransaksiSage: '', noDo: lSch.noDo,
        kodeSku: lSch.kodeSku, namaBarang: lSch.namaBarang, jumlahZak: totalPicked,
        jamMulai: startLoad, jamSelesai: endLoad,
        lamaWaktu: durLoad.lamaWaktu, durasiMenit: durLoad.durasiMenit,
        kerani: String(p.kerani || '').trim() || safeCheckerLoad, jenis: lSch.jenis,
        sumber: 'Barang Keluar', referensiId: lSch.id, diisiOlehJabatan: roleLabel,
      });

      var curRefsLoad = getDeletedTrxRefs_().filter(function (r) { return r !== 'out:' + lSch.id; });
      saveDeletedTrxRefs_(curRefsLoad);

      lSch.status = 'Selesai';
      if (lSch.queueId) {
        store.dockQueues = store.dockQueues.map(function (q) {
          if (q.id === lSch.queueId) q.status = 'Selesai';
          return q;
        });
      }
      var custAddedProc = ensureCustomerRegistered_(store, lSch.namaCustomer, 'Barang Keluar');
      syncTransactionsFromInboundOutbound_(store);
      var procDirtySheets = ['Stok_Batch', 'Barang_Keluar', 'Rincian_Transaksi', 'Jadwal_Muatan', 'Antrian_Bongkar_Muat'];
      if (custAddedProc) procDirtySheets.push('Master_Customer');
      saveStore_(ss, store, procDirtySheets);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'outbound:create') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var crOutTanggal = String(p.tanggalKeluar || '').trim();
      var crOutDo = String(p.noDo || '').trim();
      var crOutSku = String(p.kodeSku || '').trim();
      var crOutNama = String(p.namaBarang || '').trim();
      var crOutCust = String(p.namaCustomer || '').trim();
      var crOutJenis = (p.jenis === 'Alokasi' || p.jenis === 'Tokoplas') ? p.jenis : 'Bukit';
      var crOutMetode = p.metodePengambilan === 'Request Lokasi' ? 'Request Lokasi' : 'FIFO Otomatis';

      if (!crOutTanggal || !crOutDo || !crOutSku || !crOutNama || !crOutCust) {
        return errResp_(400, 'Tanggal Keluar, No DO, Kode SKU, Nama Barang, dan Customer wajib diisi.');
      }

      var rawAllocs = Array.isArray(p.allocations) ? p.allocations : [];
      var selAllocs = [];
      for (var al = 0; al < rawAllocs.length; al++) {
        var ambilVal = roundQty_(Number(rawAllocs[al].ambilZak) || 0);
        if (ambilVal > 0) {
          selAllocs.push({
            batchId: rawAllocs[al].batchId,
            lokasiKode: rawAllocs[al].lokasiKode,
            lot: rawAllocs[al].lot,
            ambilZak: ambilVal,
          });
        }
      }
      if (selAllocs.length === 0) {
        return errResp_(400, 'Pilih minimal 1 lokasi pengambilan stok dengan jumlah > 0.');
      }

      var reqByBatch = {};
      for (var rb = 0; rb < selAllocs.length; rb++) {
        var bidKey = selAllocs[rb].batchId;
        reqByBatch[bidKey] = roundQty_((reqByBatch[bidKey] || 0) + selAllocs[rb].ambilZak);
      }

      for (var checkBid in reqByBatch) {
        if (!Object.prototype.hasOwnProperty.call(reqByBatch, checkBid)) continue;
        var foundBatch = null;
        for (var fb = 0; fb < store.stockBatches.length; fb++) {
          if (store.stockBatches[fb].id === checkBid) { foundBatch = store.stockBatches[fb]; break; }
        }
        if (!foundBatch || roundQty_(foundBatch.sisaZak) + 0.001 < reqByBatch[checkBid]) {
          return errResp_(400, 'Stok batch ' + ((foundBatch && foundBatch.lokasiKode) || checkBid) + ' tidak mencukupi.');
        }
      }

      var crChecker = String(p.checker || '').trim();
      var crStart = String(p.jamMulai || '').trim();
      var crEnd = String(p.jamSelesai || '').trim();
      var crTransporter = String(p.transporter || '').trim();
      var crNoMobil = String(p.noMobil || '').trim();
      var crNamaSopir = String(p.namaSopir || '').trim();

      for (var sa = 0; sa < selAllocs.length; sa++) {
        var curSel = selAllocs[sa];
        var targetB = null;
        for (var tb = 0; tb < store.stockBatches.length; tb++) {
          if (store.stockBatches[tb].id === curSel.batchId) { targetB = store.stockBatches[tb]; break; }
        }
        var takeAmt = roundQty_(Math.min(Number(targetB.sisaZak), curSel.ambilZak));
        targetB.sisaZak = Math.max(0, roundQty_(Number(targetB.sisaZak) - takeAmt));
        targetB.sisaKg = roundQty_(targetB.sisaZak * KG_PER_ZAK);
        targetB.status = targetB.sisaZak <= 0.001 ? 'Habis' : 'Tersedia';

        store.outboundLogs.push({
          id: makeId_('out'),
          ownerId: 'default',
          tanggalKeluar: crOutTanggal,
          noDo: crOutDo,
          kodeSku: crOutSku,
          namaBarang: crOutNama,
          jumlahZak: takeAmt,
          jumlahKg: roundQty_(takeAmt * KG_PER_ZAK),
          namaCustomer: crOutCust,
          lokasi: targetB.lokasiKode || curSel.lokasiKode,
          lot: targetB.lot || curSel.lot,
          lotDetails: targetB.lotDetails,
          checker: crChecker,
          jenis: crOutJenis,
          metodePengambilan: crOutMetode,
          loadScheduleId: '',
          batchId: targetB.id,
          jamMulai: crStart,
          jamSelesai: crEnd,
          transporter: crTransporter,
          noMobil: crNoMobil,
          namaSopir: crNamaSopir,
          diisiOlehJabatan: roleLabel,
        });
      }

      var crGroupKey = crOutDo + '::' + crOutTanggal;
      var crRefs = getDeletedTrxRefs_().filter(function (r) { return r !== 'out:' + crGroupKey; });
      saveDeletedTrxRefs_(crRefs);

      var custAddedDir = ensureCustomerRegistered_(store, crOutCust, 'Barang Keluar');
      syncTransactionsFromInboundOutbound_(store);
      var dirDirtySheets = ['Stok_Batch', 'Barang_Keluar', 'Rincian_Transaksi'];
      if (custAddedDir) dirDirtySheets.push('Master_Customer');
      saveStore_(ss, store, dirDirtySheets);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'outbound:update') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var outLogEdit = null;
      for (var oe = 0; oe < store.outboundLogs.length; oe++) {
        if (store.outboundLogs[oe].id === p.id) { outLogEdit = store.outboundLogs[oe]; break; }
      }
      if (!outLogEdit) return errResp_(404, 'Data barang keluar tidak ditemukan.');

      var nextOutTanggal = String(p.tanggalKeluar !== undefined ? p.tanggalKeluar : outLogEdit.tanggalKeluar).trim();
      var nextOutDo = String(p.noDo !== undefined ? p.noDo : outLogEdit.noDo).trim();
      var nextOutSku = String(p.kodeSku !== undefined ? p.kodeSku : outLogEdit.kodeSku).trim();
      var nextOutNama = String(p.namaBarang !== undefined ? p.namaBarang : outLogEdit.namaBarang).trim();
      var nextOutCust = String(p.namaCustomer !== undefined ? p.namaCustomer : outLogEdit.namaCustomer).trim();
      var nextOutLok = String(p.lokasi !== undefined ? p.lokasi : outLogEdit.lokasi).trim().toUpperCase();
      var nextOutLot = String(p.lot !== undefined ? p.lot : outLogEdit.lot).trim();
      var nextOutChecker = String(p.checker !== undefined ? p.checker : (outLogEdit.checker || '')).trim();
      var nextOutJenis = p.jenis || outLogEdit.jenis;
      var nextOutMetode = p.metodePengambilan || outLogEdit.metodePengambilan;
      var nextOutJamMulai = String(p.jamMulai !== undefined ? p.jamMulai : (outLogEdit.jamMulai || '')).trim();
      var nextOutJamSelesai = String(p.jamSelesai !== undefined ? p.jamSelesai : (outLogEdit.jamSelesai || '')).trim();
      var nextOutTransporter = String(p.transporter !== undefined ? p.transporter : (outLogEdit.transporter || '')).trim();
      var nextOutNoMobil = String(p.noMobil !== undefined ? p.noMobil : (outLogEdit.noMobil || '')).trim();
      var nextOutNamaSopir = String(p.namaSopir !== undefined ? p.namaSopir : (outLogEdit.namaSopir || '')).trim();
      var hasKgOutEdit = typeof p.jumlahKg === 'number' && !isNaN(p.jumlahKg) && p.jumlahKg > 0;
      var hasZakOutEdit = typeof p.jumlahZak === 'number' && !isNaN(p.jumlahZak) && p.jumlahZak > 0;
      var nextOutZak = hasZakOutEdit
        ? roundQty_(p.jumlahZak)
        : hasKgOutEdit
          ? roundQty_(p.jumlahKg / KG_PER_ZAK)
          : outLogEdit.jumlahZak;
      var nextOutKg = hasKgOutEdit ? roundQty_(p.jumlahKg) : roundQty_(nextOutZak * KG_PER_ZAK);

      if (!nextOutTanggal || !nextOutDo || !nextOutSku || !nextOutNama || !nextOutCust) {
        return errResp_(400, 'Tanggal, No DO, Kode SKU, Nama Barang, dan Customer wajib diisi.');
      }

      var deltaOut = roundQty_(nextOutZak - Number(outLogEdit.jumlahZak));
      if (Math.abs(deltaOut) >= 0.001 && outLogEdit.batchId) {
        for (var ob = 0; ob < store.stockBatches.length; ob++) {
          var bOut = store.stockBatches[ob];
          if (bOut.id === outLogEdit.batchId) {
            if (deltaOut > 0 && bOut.sisaZak + 0.001 < deltaOut) {
              return errResp_(400, 'Sisa stok batch ' + bOut.lokasiKode + ' hanya ' + bOut.sisaZak + ' zak.');
            }
            bOut.sisaZak = Math.max(0, roundQty_(Number(bOut.sisaZak) - deltaOut));
            bOut.sisaKg = roundQty_(bOut.sisaZak * KG_PER_ZAK);
            bOut.status = bOut.sisaZak <= 0.001 ? 'Habis' : 'Tersedia';
            break;
          }
        }
      }

      var oldGKey = outLogEdit.loadScheduleId || (outLogEdit.noDo + '::' + outLogEdit.tanggalKeluar);
      outLogEdit.tanggalKeluar = nextOutTanggal;
      outLogEdit.noDo = nextOutDo;
      outLogEdit.kodeSku = nextOutSku;
      outLogEdit.namaBarang = nextOutNama;
      outLogEdit.namaCustomer = nextOutCust;
      outLogEdit.jumlahZak = nextOutZak;
      outLogEdit.jumlahKg = nextOutKg;
      outLogEdit.lokasi = nextOutLok || outLogEdit.lokasi;
      outLogEdit.lot = nextOutLot || outLogEdit.lot;
      outLogEdit.checker = nextOutChecker;
      outLogEdit.jenis = nextOutJenis;
      outLogEdit.metodePengambilan = nextOutMetode;
      outLogEdit.jamMulai = nextOutJamMulai;
      outLogEdit.jamSelesai = nextOutJamSelesai;
      outLogEdit.transporter = nextOutTransporter;
      outLogEdit.noMobil = nextOutNoMobil;
      outLogEdit.namaSopir = nextOutNamaSopir;
      outLogEdit.diisiOlehJabatan = roleLabel;

      if (outLogEdit.loadScheduleId) {
        store.outboundLogs = store.outboundLogs.map(function (ol) {
          if (ol.loadScheduleId === outLogEdit.loadScheduleId && ol.id !== outLogEdit.id) {
            if (nextOutChecker) ol.checker = nextOutChecker;
            ol.jamMulai = nextOutJamMulai;
            ol.jamSelesai = nextOutJamSelesai;
            ol.transporter = nextOutTransporter;
            ol.noMobil = nextOutNoMobil;
            ol.namaSopir = nextOutNamaSopir;
          }
          return ol;
        });
        store.loadSchedules = store.loadSchedules.map(function (lsItem) {
          if (lsItem.id === outLogEdit.loadScheduleId) {
            lsItem.transporter = nextOutTransporter;
            lsItem.noMobil = nextOutNoMobil;
            lsItem.namaSopir = nextOutNamaSopir;
          }
          return lsItem;
        });
        store.dockQueues = store.dockQueues.map(function (dqItem) {
          if (dqItem.referensiId === outLogEdit.loadScheduleId) {
            dqItem.transporter = nextOutTransporter;
            dqItem.noMobil = nextOutNoMobil;
            dqItem.namaSopir = nextOutNamaSopir;
          }
          return dqItem;
        });
      }

      var newGKey = outLogEdit.loadScheduleId || (outLogEdit.noDo + '::' + outLogEdit.tanggalKeluar);
      var durEdit = computeDuration_(nextOutJamMulai, nextOutJamSelesai);
      store.transactionDetails = store.transactionDetails.map(function (t) {
        if ((t.sumber === 'Barang Keluar' || t.sumber === 'Muat') && t.referensiId === oldGKey) {
          t.referensiId = newGKey;
          t.noTransaksiSage = '';
          if (nextOutJamMulai) t.jamMulai = nextOutJamMulai;
          if (nextOutJamSelesai) t.jamSelesai = nextOutJamSelesai;
          if (nextOutJamMulai && nextOutJamSelesai) {
            t.lamaWaktu = durEdit.lamaWaktu;
            t.durasiMenit = durEdit.durasiMenit;
          }
          if (!t.kerani && nextOutChecker) {
            t.kerani = nextOutChecker;
          }
          t.manualOverride = false;
        }
        return t;
      });
      var custAddedUpd = ensureCustomerRegistered_(store, nextOutCust, 'Barang Keluar');
      syncTransactionsFromInboundOutbound_(store);
      var updDirtySheets = ['Barang_Keluar', 'Stok_Batch', 'Rincian_Transaksi', 'Jadwal_Muatan', 'Antrian_Bongkar_Muat'];
      if (custAddedUpd) updDirtySheets.push('Master_Customer');
      saveStore_(ss, store, updDirtySheets);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'outbound:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var outLogDel = null;
      for (var od = 0; od < store.outboundLogs.length; od++) {
        if (store.outboundLogs[od].id === p.id) { outLogDel = store.outboundLogs[od]; break; }
      }
      if (!outLogDel) return errResp_(404, 'Data barang keluar tidak ditemukan.');

      if (outLogDel.batchId) {
        for (var obd = 0; obd < store.stockBatches.length; obd++) {
          var bDel = store.stockBatches[obd];
          if (bDel.id === outLogDel.batchId) {
            bDel.sisaZak = Number(bDel.sisaZak) + Number(outLogDel.jumlahZak);
            bDel.sisaKg = bDel.sisaZak * KG_PER_ZAK;
            bDel.status = bDel.sisaZak > 0 ? 'Tersedia' : 'Habis';
            break;
          }
        }
      }

      store.outboundLogs = store.outboundLogs.filter(function (o) { return o.id !== outLogDel.id; });
      if (outLogDel.loadScheduleId) {
        var stillHasOut = store.outboundLogs.some(function (o) { return o.loadScheduleId === outLogDel.loadScheduleId; });
        if (!stillHasOut) {
          var loadQ = '';
          store.loadSchedules = store.loadSchedules.map(function (l) {
            if (l.id === outLogDel.loadScheduleId) {
              loadQ = l.queueId;
              l.status = 'Dalam Antrian';
            }
            return l;
          });
          if (loadQ) {
            store.dockQueues = store.dockQueues.map(function (q) {
              if (q.id === loadQ) q.status = 'Menunggu';
              return q;
            });
          }
        }
      }

      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Barang_Keluar', 'Stok_Batch', 'Rincian_Transaksi', 'Jadwal_Muatan', 'Antrian_Bongkar_Muat']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'trx:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var existingTrx = null;
      for (var tx = 0; tx < store.transactionDetails.length; tx++) {
        if (store.transactionDetails[tx].id === p.id) { existingTrx = store.transactionDetails[tx]; break; }
      }
      if (!existingTrx) return errResp_(404, 'Data rincian transaksi tidak ditemukan.');

      var trxTanggal = String(p.tanggal !== undefined ? p.tanggal : existingTrx.tanggal).trim();
      var trxNoDo = String(p.noDo !== undefined ? p.noDo : existingTrx.noDo).trim();
      var trxKodeSku = String(p.kodeSku !== undefined ? p.kodeSku : existingTrx.kodeSku).trim();
      var trxNamaBarang = String(p.namaBarang !== undefined ? p.namaBarang : existingTrx.namaBarang).trim();
      var trxZak = (typeof p.jumlahZak === 'number' && !isNaN(p.jumlahZak))
        ? Math.max(0.01, roundQty_(p.jumlahZak))
        : existingTrx.jumlahZak;
      var durT = computeDuration_(p.jamMulai !== undefined ? p.jamMulai : existingTrx.jamMulai, p.jamSelesai !== undefined ? p.jamSelesai : existingTrx.jamSelesai);
      var isOutTrx = existingTrx.sumber === 'Barang Keluar' || existingTrx.sumber === 'Muat';
      var nextSage = isOutTrx ? '' : String(p.noTransaksiSage || '').trim();
      if (!trxTanggal || !trxNamaBarang) return errResp_(400, 'Tanggal dan Nama Barang wajib diisi.');

      existingTrx.tanggal = trxTanggal;
      existingTrx.noTransaksiSage = nextSage;
      existingTrx.noDo = trxNoDo;
      existingTrx.kodeSku = trxKodeSku;
      existingTrx.namaBarang = trxNamaBarang;
      existingTrx.jumlahZak = trxZak;
      existingTrx.jamMulai = String(p.jamMulai !== undefined ? p.jamMulai : existingTrx.jamMulai).trim();
      existingTrx.jamSelesai = String(p.jamSelesai !== undefined ? p.jamSelesai : existingTrx.jamSelesai).trim();
      existingTrx.lamaWaktu = durT.lamaWaktu;
      existingTrx.durasiMenit = durT.durasiMenit;
      existingTrx.kerani = String(p.kerani || '').trim();
      if (p.jenis) existingTrx.jenis = p.jenis;
      existingTrx.manualOverride = true;

      if (existingTrx.sumber === 'Barang Masuk' && existingTrx.referensiId) {
        store.inboundLogs = store.inboundLogs.map(function (l) {
          if (l.id === existingTrx.referensiId) {
            l.noTransaksiSage = nextSage;
            if (p.jenis) l.jenis = p.jenis;
          }
          return l;
        });
      } else if (existingTrx.sumber === 'Barang Keluar' && existingTrx.referensiId && p.jenis) {
        store.outboundLogs = store.outboundLogs.map(function (ol) {
          if ((ol.loadScheduleId || ol.noDo + '::' + ol.tanggalKeluar) === existingTrx.referensiId) {
            ol.jenis = p.jenis;
          }
          return ol;
        });
      }
      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Rincian_Transaksi', 'Barang_Masuk', 'Barang_Keluar']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'trx:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var delTrx = null;
      for (var dt = 0; dt < store.transactionDetails.length; dt++) {
        if (store.transactionDetails[dt].id === p.id) { delTrx = store.transactionDetails[dt]; break; }
      }
      if (!delTrx) return errResp_(404, 'Data rincian transaksi tidak ditemukan.');
      if (delTrx.referensiId) {
        var refs = getDeletedTrxRefs_();
        var supKey = (delTrx.sumber === 'Barang Masuk' || delTrx.sumber === 'Bongkar')
          ? 'in:' + delTrx.referensiId
          : (delTrx.sumber === 'Barang Keluar' || delTrx.sumber === 'Muat')
            ? 'out:' + delTrx.referensiId
            : '';
        if (supKey && refs.indexOf(supKey) === -1) {
          refs.push(supKey);
          saveDeletedTrxRefs_(refs);
        }
      }
      store.transactionDetails = store.transactionDetails.filter(function (t) { return t.id !== p.id; });
      syncTransactionsFromInboundOutbound_(store);
      saveStore_(ss, store, ['Rincian_Transaksi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'queue:update') {
      if (['KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'FORKLIFT', 'KERANI', 'SATPAM'].indexOf(role) === -1) {
        return errResp_(403, 'Izin ditolak.');
      }
      var qObj = null;
      for (var qi = 0; qi < store.dockQueues.length; qi++) {
        if (store.dockQueues[qi].id === p.id) { qObj = store.dockQueues[qi]; break; }
      }
      if (!qObj) return errResp_(404, 'Data antrian tidak ditemukan.');

      qObj.tanggal = p.tanggal;
      qObj.noMobil = p.noMobil;
      qObj.namaSopir = p.namaSopir;
      qObj.jamMasuk = p.jamMasuk;
      qObj.jamKeluar = p.jamKeluar;
      qObj.petugasSatpam = p.petugasSatpam;
      qObj.status = p.status;
      qObj.diisiOlehJabatan = roleLabel;

      if (qObj.referensiId) {
        if (qObj.tipe === 'Bongkar') {
          store.unloadSchedules = store.unloadSchedules.map(function (u) {
            if (u.id === qObj.referensiId) { u.noMobil = p.noMobil; u.namaSopir = p.namaSopir; }
            return u;
          });
        } else {
          store.loadSchedules = store.loadSchedules.map(function (l) {
            if (l.id === qObj.referensiId) { l.noMobil = p.noMobil; l.namaSopir = p.namaSopir; }
            return l;
          });
        }
      }
      saveStore_(ss, store, ['Antrian_Bongkar_Muat', 'Jadwal_Bongkar', 'Jadwal_Muatan']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'inspection:saveAsset') {
      var allowedCats = ROLE_DEFINITIONS[role].allowedInspectionCategories;
      if (allowedCats.indexOf(p.kategori) === -1) return errResp_(403, 'Izin modul inspeksi ditolak.');
      if (p.id) {
        store.inspectionAssets = store.inspectionAssets.map(function (a) {
          if (a.id === p.id) {
            a.kodeUnit = p.kodeUnit;
            a.namaUnit = p.namaUnit;
            a.lokasi = p.lokasi;
            a.spesifikasi = p.spesifikasi;
            a.tanggalKadaluarsa = p.tanggalKadaluarsa || '';
          }
          return a;
        });
      } else {
        store.inspectionAssets.push({
          id: makeId_('asset'), ownerId: 'default', kategori: p.kategori,
          kodeUnit: p.kodeUnit, namaUnit: p.namaUnit, lokasi: p.lokasi,
          spesifikasi: p.spesifikasi, tanggalKadaluarsa: p.tanggalKadaluarsa || '',
          statusKondisi: 'Belum Dicek', tanggalCekTerakhir: '', petugasTerakhir: '', catatanTerakhir: '',
        });
      }
      saveStore_(ss, store, ['Aset_Inspeksi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'inspection:deleteAsset') {
      var allowedDel = ROLE_DEFINITIONS[role].allowedInspectionCategories;
      store.inspectionAssets = store.inspectionAssets.filter(function (a) {
        if (a.id === p.id && allowedDel.indexOf(a.kategori) !== -1) return false;
        return true;
      });
      saveStore_(ss, store, ['Aset_Inspeksi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'inspection:check') {
      var allowedChk = ROLE_DEFINITIONS[role].allowedInspectionCategories;
      var assetObj = null;
      for (var ai = 0; ai < store.inspectionAssets.length; ai++) {
        if (store.inspectionAssets[ai].id === p.id) { assetObj = store.inspectionAssets[ai]; break; }
      }
      if (!assetObj) return errResp_(404, 'Unit inspeksi tidak ditemukan.');
      if (allowedChk.indexOf(assetObj.kategori) === -1) return errResp_(403, 'Izin modul inspeksi ditolak.');

      assetObj.statusKondisi = p.statusKondisi;
      assetObj.tanggalCekTerakhir = p.tanggalCek;
      assetObj.petugasTerakhir = p.petugas;
      assetObj.catatanTerakhir = p.catatan;

      store.inspectionLogs.push({
        id: makeId_('insp'), ownerId: 'default', assetId: assetObj.id,
        kategori: assetObj.kategori, kodeUnit: assetObj.kodeUnit, namaUnit: assetObj.namaUnit,
        tanggalCek: p.tanggalCek, petugas: p.petugas, hasilChecklist: p.hasilChecklist,
        statusKondisi: p.statusKondisi, catatan: p.catatan, diisiOlehJabatan: roleLabel,
      });
      saveStore_(ss, store, ['Aset_Inspeksi', 'Log_Inspeksi']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'fuel:save') {
      if (['KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'FORKLIFT'].indexOf(role) === -1) return errResp_(403, 'Izin ditolak.');
      if (p.id && role === 'FORKLIFT') return errResp_(403, 'Hanya Kepala Gudang, Wakil Kepala, atau Admin yang dapat mengubah data solar.');
      if (p.unitType !== 'FORKLIFT' && p.unitType !== 'GENSET') return errResp_(400, 'Tipe unit tidak valid.');
      if (!p.tanggal || !String(p.operator || '').trim()) return errResp_(400, 'Tanggal dan operator wajib diisi.');
      if (Number(p.hmAkhir) < Number(p.hmAwal)) return errResp_(400, 'HM Akhir tidak boleh < HM Awal.');

      var assetFuel = null;
      for (var af = 0; af < store.inspectionAssets.length; af++) {
        var curA = store.inspectionAssets[af];
        if (curA.id === p.assetId || (curA.kodeUnit === p.kodeUnit && curA.kategori === p.unitType)) {
          assetFuel = curA;
          break;
        }
      }
      var fKode = (assetFuel && assetFuel.kodeUnit) || String(p.kodeUnit || 'UNIT');
      var fNama = (assetFuel && assetFuel.namaUnit) || String(p.namaUnit || fKode);
      var met = computeFuelMetrics_(p.unitType, p.hmAwal, p.hmAkhir, p.solarLiter, p.standarMaxLiterPerJam);

      var exFuel = null;
      if (p.id) {
        for (var ef = 0; ef < store.fuelUsageLogs.length; ef++) {
          if (store.fuelUsageLogs[ef].id === p.id) { exFuel = store.fuelUsageLogs[ef]; break; }
        }
      }
      var fId = (exFuel && exFuel.id) || makeId_('fuel');
      var cId = (exFuel && exFuel.consumableLogId) || '';

      if (met.solarLiter > 0) {
        cId = cId || makeId_('cons');
        var foundCons = false;
        for (var ci = 0; ci < store.consumableStockLogs.length; ci++) {
          if (store.consumableStockLogs[ci].id === cId || store.consumableStockLogs[ci].fuelLogId === fId) {
            store.consumableStockLogs[ci] = {
              id: store.consumableStockLogs[ci].id, ownerId: 'default', kategori: 'SOLAR',
              tanggal: p.tanggal, tipe: 'Keluar', jumlah: met.solarLiter, satuan: 'Liter',
              saldoSetelah: 0, referensiUnit: fKode + ' (' + met.jamJalan + ' jam)',
              pic: String(p.operator).trim(),
              keterangan: 'Pemakaian solar ' + fKode + ' HM ' + met.hmAwal + '-' + met.hmAkhir,
              fuelLogId: fId, diisiOlehJabatan: (exFuel && exFuel.diisiOlehJabatan) || roleLabel,
            };
            cId = store.consumableStockLogs[ci].id;
            foundCons = true;
            break;
          }
        }
        if (!foundCons) {
          store.consumableStockLogs.push({
            id: cId, ownerId: 'default', kategori: 'SOLAR', tanggal: p.tanggal,
            tipe: 'Keluar', jumlah: met.solarLiter, satuan: 'Liter', saldoSetelah: 0,
            referensiUnit: fKode + ' (' + met.jamJalan + ' jam)', pic: String(p.operator).trim(),
            keterangan: 'Pemakaian solar ' + fKode + ' HM ' + met.hmAwal + '-' + met.hmAkhir,
            fuelLogId: fId, diisiOlehJabatan: roleLabel,
          });
        }
      } else if (cId) {
        store.consumableStockLogs = store.consumableStockLogs.filter(function (c) {
          return c.id !== cId && c.fuelLogId !== fId;
        });
        cId = '';
      }

      var nextFuel = {
        id: fId, ownerId: 'default', unitType: p.unitType,
        assetId: (assetFuel && assetFuel.id) || p.assetId || '',
        kodeUnit: fKode, namaUnit: fNama, tanggal: p.tanggal,
        hmAwal: met.hmAwal, hmAkhir: met.hmAkhir, jamJalan: met.jamJalan,
        solarLiter: met.solarLiter, konsumsiPerJam: met.konsumsiPerJam,
        standarMaxLiterPerJam: met.standarMaxLiterPerJam, statusEfisiensi: met.statusEfisiensi,
        operator: String(p.operator).trim(), keterangan: String(p.keterangan || '').trim(),
        consumableLogId: cId, diisiOlehJabatan: (exFuel && exFuel.diisiOlehJabatan) || roleLabel,
      };
      if (exFuel) {
        store.fuelUsageLogs = store.fuelUsageLogs.map(function (fl) { return fl.id === fId ? nextFuel : fl; });
      } else {
        store.fuelUsageLogs.push(nextFuel);
      }
      store.consumableStockLogs = recalculateConsumableBalances_(store.consumableStockLogs);
      saveStore_(ss, store, ['Pemakaian_Solar', 'Kartu_Stok_Operasional']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'fuel:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var fTarget = null;
      store.fuelUsageLogs = store.fuelUsageLogs.filter(function (f) {
        if (f.id === p.id) { fTarget = f; return false; }
        return true;
      });
      if (fTarget) {
        store.consumableStockLogs = recalculateConsumableBalances_(
          store.consumableStockLogs.filter(function (c) {
            return c.id !== fTarget.consumableLogId && c.fuelLogId !== fTarget.id;
          }),
        );
      }
      saveStore_(ss, store, ['Pemakaian_Solar', 'Kartu_Stok_Operasional']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'consumable:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      if (!CONSUMABLE_UNITS_GAS[p.kategori]) return errResp_(400, 'Kategori stok operasional tidak valid.');
      var qty = Math.round((Number(p.jumlah) || 0) * 100) / 100;
      if (!p.tanggal || !String(p.pic || '').trim() || qty <= 0) {
        return errResp_(400, 'Tanggal, PIC, dan jumlah (> 0) wajib diisi.');
      }
      var exCons = null;
      if (p.id) {
        for (var ec = 0; ec < store.consumableStockLogs.length; ec++) {
          if (store.consumableStockLogs[ec].id === p.id) { exCons = store.consumableStockLogs[ec]; break; }
        }
      }
      var nextConsObj = {
        id: (exCons && exCons.id) || makeId_('cons'),
        ownerId: 'default', kategori: p.kategori, tanggal: p.tanggal,
        tipe: p.tipe === 'Keluar' ? 'Keluar' : 'Masuk',
        jumlah: qty, satuan: CONSUMABLE_UNITS_GAS[p.kategori], saldoSetelah: 0,
        referensiUnit: String(p.referensiUnit || '').trim(),
        pic: String(p.pic).trim(),
        keterangan: String(p.keterangan || '').trim(),
        fuelLogId: (exCons && exCons.fuelLogId) || '',
        diisiOlehJabatan: (exCons && exCons.diisiOlehJabatan) || roleLabel,
      };
      if (exCons) {
        store.consumableStockLogs = store.consumableStockLogs.map(function (c) {
          return c.id === nextConsObj.id ? nextConsObj : c;
        });
      } else {
        store.consumableStockLogs.push(nextConsObj);
      }
      store.consumableStockLogs = recalculateConsumableBalances_(store.consumableStockLogs);
      saveStore_(ss, store, ['Kartu_Stok_Operasional']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'consumable:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var cTarget = null;
      store.consumableStockLogs = store.consumableStockLogs.filter(function (c) {
        if (c.id === p.id) { cTarget = c; return false; }
        return true;
      });
      if (cTarget && cTarget.fuelLogId) {
        store.fuelUsageLogs = store.fuelUsageLogs.map(function (fl) {
          if (fl.id === cTarget.fuelLogId) fl.consumableLogId = '';
          return fl;
        });
      }
      store.consumableStockLogs = recalculateConsumableBalances_(store.consumableStockLogs);
      saveStore_(ss, store, ['Kartu_Stok_Operasional', 'Pemakaian_Solar']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'opname:save') {
      if (['KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN', 'KERANI', 'FORKLIFT'].indexOf(role) === -1) return errResp_(403, 'Izin ditolak.');
      var opnDate = String(p.tanggalOpname || '').trim();
      var opnPetugas = String(p.petugas || '').trim();
      var opnAdjust = Boolean(p.sesuaikanStok);
      var opnNote = String(p.catatan || '').trim();
      var opnItems = Array.isArray(p.items) ? p.items : [];
      if (!opnDate || !opnPetugas) return errResp_(400, 'Tanggal opname dan petugas wajib diisi.');
      if (opnItems.length === 0) return errResp_(400, 'Pilih minimal 1 batch barang untuk opname.');

      if (!Array.isArray(store.stockOpnameLogs)) store.stockOpnameLogs = [];
      for (var oi = 0; oi < opnItems.length; oi++) {
        var oItem = opnItems[oi];
        var targetBatch = null;
        for (var bi = 0; bi < store.stockBatches.length; bi++) {
          if (store.stockBatches[bi].id === oItem.batchId) {
            targetBatch = store.stockBatches[bi];
            break;
          }
        }
        if (!targetBatch) return errResp_(404, 'Batch stok (' + oItem.batchId + ') tidak ditemukan.');
        var rawFisik = Number(oItem.stokFisikZak);
        if (isNaN(rawFisik) || rawFisik < 0) return errResp_(400, 'Stok fisik tidak valid.');
        var fisikZak = roundQty_(rawFisik);
        var sistemZak = roundQty_(Number(targetBatch.sisaZak) || 0);
        var diffZak = roundQty_(fisikZak - sistemZak);
        var diffKg = roundQty_(diffZak * KG_PER_ZAK);
        var opnStatus = Math.abs(diffZak) < 0.001 ? 'Sesuai' : (diffZak < 0 ? 'Kurang' : 'Lebih');

        if (opnAdjust && Math.abs(diffZak) >= 0.001) {
          targetBatch.sisaZak = fisikZak;
          targetBatch.sisaKg = roundQty_(fisikZak * KG_PER_ZAK);
          targetBatch.status = fisikZak <= 0.001 ? 'Habis' : 'Tersedia';
        }

        store.stockOpnameLogs.push({
          id: makeId_('opn'),
          ownerId: 'default',
          tanggalOpname: opnDate,
          batchId: targetBatch.id,
          kodeSku: targetBatch.kodeSku,
          namaBarang: targetBatch.namaBarang,
          lot: targetBatch.lot,
          lokasiKode: targetBatch.lokasiKode,
          jenis: targetBatch.jenis,
          stokSistemZak: sistemZak,
          stokFisikZak: fisikZak,
          selisihZak: diffZak,
          selisihKg: diffKg,
          status: opnStatus,
          petugas: opnPetugas,
          sesuaikanStok: opnAdjust,
          catatan: String(oItem.catatan || '').trim() || opnNote,
          diisiOlehJabatan: roleLabel,
        });
      }
      saveStore_(ss, store, ['Stok_Opname', 'Stok_Batch']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'opname:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var opnDelFound = false;
      store.stockOpnameLogs = (store.stockOpnameLogs || []).filter(function (item) {
        if (item.id === p.id) { opnDelFound = true; return false; }
        return true;
      });
      if (!opnDelFound) return errResp_(404, 'Riwayat stok opname tidak ditemukan.');
      saveStore_(ss, store, ['Stok_Opname']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'batch:update') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var editBatch = null;
      for (var eb = 0; eb < store.stockBatches.length; eb++) {
        if (store.stockBatches[eb].id === p.id) { editBatch = store.stockBatches[eb]; break; }
      }
      if (!editBatch) return errResp_(404, 'Batch stok tidak ditemukan.');

      var nextLokKode = String(p.lokasiKode !== undefined ? p.lokasiKode : editBatch.lokasiKode).trim().toUpperCase();
      if (!nextLokKode) return errResp_(400, 'Kode lokasi wajib diisi.');

      var locMatch = null;
      for (var lm2 = 0; lm2 < store.locations.length; lm2++) {
        if (store.locations[lm2].kodeArea.toUpperCase() === nextLokKode) {
          locMatch = store.locations[lm2];
          break;
        }
      }
      var nextLokArea = locMatch
        ? locMatch.area
        : String(p.lokasiArea !== undefined ? p.lokasiArea : editBatch.lokasiArea || 'Lokasi Manual').trim() || 'Lokasi Manual';

      var nextSisaZak = Number(editBatch.sisaZak) || 0;
      var nextSisaKg = Number(editBatch.sisaKg) || roundQty_(nextSisaZak * KG_PER_ZAK);
      if (typeof p.sisaKg === 'number' && !isNaN(p.sisaKg) && p.sisaKg >= 0) {
        nextSisaKg = roundQty_(p.sisaKg);
        nextSisaZak = typeof p.sisaZak === 'number' && !isNaN(p.sisaZak) && p.sisaZak >= 0
          ? roundQty_(p.sisaZak)
          : roundQty_(nextSisaKg / KG_PER_ZAK);
      } else if (typeof p.sisaZak === 'number' && !isNaN(p.sisaZak) && p.sisaZak >= 0) {
        nextSisaZak = roundQty_(p.sisaZak);
        nextSisaKg = roundQty_(nextSisaZak * KG_PER_ZAK);
      }

      if (locMatch && nextSisaZak > 0) {
        var usedAtTarget = 0;
        for (var ut = 0; ut < store.stockBatches.length; ut++) {
          var bUt = store.stockBatches[ut];
          if (bUt.id === editBatch.id) continue;
          if (bUt.sisaZak > 0 && bUt.status === 'Tersedia' && bUt.lokasiKode.toUpperCase() === locMatch.kodeArea.toUpperCase()) {
            usedAtTarget = roundQty_(usedAtTarget + bUt.sisaZak);
          }
        }
        if (usedAtTarget + nextSisaZak > locMatch.kapasitasMaksimalZak + 0.001) {
          var freeRoomB = Math.max(0, roundQty_(locMatch.kapasitasMaksimalZak - usedAtTarget));
          return errResp_(400, 'Kapasitas lokasi ' + locMatch.kodeArea + ' (' + locMatch.kapasitasMaksimalZak + ' zak) tidak cukup untuk ' + nextSisaZak + ' zak. Sisa ruang: ' + freeRoomB + ' zak.');
        }
      }

      editBatch.lokasiKode = locMatch ? locMatch.kodeArea : nextLokKode;
      editBatch.lokasiArea = nextLokArea;
      editBatch.sisaZak = nextSisaZak;
      editBatch.sisaKg = nextSisaKg;
      if (nextSisaZak > editBatch.jumlahZakAwal) {
        editBatch.jumlahZakAwal = nextSisaZak;
      }
      if (typeof p.catatan === 'string') {
        editBatch.catatan = p.catatan.trim();
      }
      editBatch.status = nextSisaZak <= 0.001 ? 'Habis' : 'Tersedia';

      saveStore_(ss, store, ['Stok_Batch']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'overStapel:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var osTgl = String(p.tanggal || '').trim();
      var osNama = String(p.namaBarang || '').trim();
      var osZak = roundQty_(Number(p.jumlahZak) || 0);
      var osNote = String(p.catatan || '').trim();
      if (!osTgl || !osNama || osZak <= 0) {
        return errResp_(400, 'Tanggal, Nama Barang, dan Jumlah Zak (> 0) wajib diisi.');
      }
      if (!Array.isArray(store.overStapelLogs)) store.overStapelLogs = [];
      if (p.id) {
        var foundOs = false;
        store.overStapelLogs = store.overStapelLogs.map(function (item) {
          if (item.id === p.id) {
            foundOs = true;
            return {
              id: item.id, ownerId: item.ownerId || 'default', tanggal: osTgl,
              namaBarang: osNama, jumlahZak: osZak, catatan: osNote, diisiOlehJabatan: roleLabel,
            };
          }
          return item;
        });
        if (!foundOs) return errResp_(404, 'Data over stapel tidak ditemukan.');
      } else {
        store.overStapelLogs.push({
          id: makeId_('ovs'), ownerId: 'default', tanggal: osTgl,
          namaBarang: osNama, jumlahZak: osZak, catatan: osNote, diisiOlehJabatan: roleLabel,
        });
      }
      saveStore_(ss, store, ['Over_Stapel']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'overStapel:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var delOsFound = false;
      store.overStapelLogs = (store.overStapelLogs || []).filter(function (item) {
        if (item.id === p.id) { delOsFound = true; return false; }
        return true;
      });
      if (!delOsFound) return errResp_(404, 'Data over stapel tidak ditemukan.');
      saveStore_(ss, store, ['Over_Stapel']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'customer:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var cleanCust = String(p.namaCustomer || '').trim();
      if (!cleanCust) return errResp_(400, 'Nama customer wajib diisi.');
      if (!Array.isArray(store.customers)) store.customers = [];
      for (var ci = 0; ci < store.customers.length; ci++) {
        if (
          store.customers[ci].id !== p.id &&
          String(store.customers[ci].namaCustomer || '').trim().toLowerCase() === cleanCust.toLowerCase()
        ) {
          return errResp_(409, 'Customer "' + store.customers[ci].namaCustomer + '" sudah ada di Master Customer.');
        }
      }
      if (p.id) {
        var foundCust = false;
        store.customers = store.customers.map(function (c) {
          if (c.id === p.id) {
            foundCust = true;
            return {
              id: c.id,
              ownerId: c.ownerId || 'default',
              namaCustomer: cleanCust,
              catatan: String(p.catatan !== undefined ? p.catatan : (c.catatan || '')).trim(),
              sumber: c.sumber || 'Manual',
            };
          }
          return c;
        });
        if (!foundCust) return errResp_(404, 'Data customer tidak ditemukan.');
      } else {
        store.customers.push({
          id: makeId_('cust'),
          ownerId: 'default',
          namaCustomer: cleanCust,
          catatan: String(p.catatan || '').trim(),
          sumber: 'Manual',
        });
      }
      saveStore_(ss, store, ['Master_Customer']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'customer:sync') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      if (!Array.isArray(store.customers)) store.customers = [];
      for (var si = 0; si < (store.outboundLogs || []).length; si++) {
        ensureCustomerRegistered_(store, store.outboundLogs[si].namaCustomer, 'Barang Keluar');
      }
      saveStore_(ss, store, ['Master_Customer']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'customer:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      store.customers = (store.customers || []).filter(function (c) { return c.id !== p.id; });
      saveStore_(ss, store, ['Master_Customer']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'return:save') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var retTgl = String(p.tanggalRetur || '').trim();
      var retCust = String(p.namaCustomer || '').trim();
      var retDo = String(p.noDo || '').trim();
      var retSku = String(p.kodeSku || '').trim();
      var retBarang = String(p.namaBarang || '').trim();
      var rawRetZak = Number(p.jumlahZak) || 0;
      var rawRetKg = Number(p.jumlahKg) || 0;
      var retZak = rawRetZak > 0 ? roundQty_(rawRetZak) : (rawRetKg > 0 ? roundQty_(rawRetKg / KG_PER_ZAK) : 0);
      var retKg = rawRetKg > 0 ? roundQty_(rawRetKg) : roundQty_(retZak * KG_PER_ZAK);
      var retAlasan = String(p.alasanRetur || '').trim();
      var retStatus = p.statusPenggantian === 'Sudah Diganti' ? 'Sudah Diganti' : 'Belum Diganti';
      var retTglDiganti = retStatus === 'Sudah Diganti' ? String(p.tanggalDiganti || '').trim() : '';
      var retCatatan = String(p.catatan || '').trim();

      if (!retTgl || !retCust || !retBarang || retZak <= 0) {
        return errResp_(400, 'Tanggal retur, nama customer, nama barang, dan jumlah (> 0) wajib diisi.');
      }
      if (retStatus === 'Sudah Diganti' && !retTglDiganti) {
        return errResp_(400, 'Tanggal diganti wajib diisi jika status sudah diganti.');
      }

      if (!retSku) {
        for (var rs = 0; rs < store.skus.length; rs++) {
          if (String(store.skus[rs].namaBarang || '').trim().toLowerCase() === retBarang.toLowerCase()) {
            retSku = store.skus[rs].kodeSku;
            break;
          }
        }
      }

      if (!Array.isArray(store.customerReturns)) store.customerReturns = [];
      if (p.id) {
        var foundRet = false;
        store.customerReturns = store.customerReturns.map(function (r) {
          if (r.id === p.id) {
            foundRet = true;
            return {
              id: r.id,
              ownerId: r.ownerId || 'default',
              tanggalRetur: retTgl,
              namaCustomer: retCust,
              noDo: retDo,
              kodeSku: retSku,
              namaBarang: retBarang,
              jumlahZak: retZak,
              jumlahKg: retKg,
              alasanRetur: retAlasan,
              statusPenggantian: retStatus,
              tanggalDiganti: retTglDiganti,
              catatan: retCatatan,
              diisiOlehJabatan: r.diisiOlehJabatan || roleLabel,
            };
          }
          return r;
        });
        if (!foundRet) return errResp_(404, 'Data retur barang tidak ditemukan.');
      } else {
        store.customerReturns.push({
          id: makeId_('ret'),
          ownerId: 'default',
          tanggalRetur: retTgl,
          namaCustomer: retCust,
          noDo: retDo,
          kodeSku: retSku,
          namaBarang: retBarang,
          jumlahZak: retZak,
          jumlahKg: retKg,
          alasanRetur: retAlasan,
          statusPenggantian: retStatus,
          tanggalDiganti: retTglDiganti,
          catatan: retCatatan,
          diisiOlehJabatan: roleLabel,
        });
      }

      ensureCustomerRegistered_(store, retCust, 'Manual');
      saveStore_(ss, store, ['Retur_Customer', 'Master_Customer']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    if (action === 'return:delete') {
      if (role !== 'KEPALA_GUDANG' && role !== 'WAKIL_KEPALA' && role !== 'ADMIN') return errResp_(403, 'Izin ditolak.');
      var delRetFound = false;
      store.customerReturns = (store.customerReturns || []).filter(function (r) {
        if (r.id === p.id) { delRetFound = true; return false; }
        return true;
      });
      if (!delRetFound) return errResp_(404, 'Data retur barang tidak ditemukan.');
      saveStore_(ss, store, ['Retur_Customer']);
      return JSON.stringify({ ok: true, dataset: filterStoreForRole_(store, role) });
    }

    return errResp_(404, 'Aksi tidak dikenal: ' + action);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengisi data Master Lokasi (125 rak), Master SKU, dan Aset Inspeksi standar jika sheet masih kosong.
 */
function seedInitialDataIfEmpty_(ss) {
  var existingLocs = readSheetObjects_(ss, 'Master_Lokasi');
  if (existingLocs.length === 0) {
    var areaSpecs = [
      ['A', 'Gudang A', 16, 400], ['B', 'Gudang B', 20, 400], ['C', 'Gudang C', 19, 400],
      ['D', 'Gudang D', 16, 400], ['E', 'Gudang E', 16, 400], ['F', 'Gudang F', 11, 350],
      ['G', 'Gudang G', 5, 300], ['H', 'Gudang H', 12, 350], ['PB', 'Perbaikan', 5, 200],
      ['KR', 'Karantina', 5, 200],
    ];
    var locs = [];
    var lIdx = 1;
    for (var s = 0; s < areaSpecs.length; s++) {
      var spec = areaSpecs[s];
      for (var n = 1; n <= spec[2]; n++) {
        locs.push({
          id: 'loc_' + lIdx++,
          ownerId: 'default',
          kodeArea: spec[0] + ('0' + n).slice(-2),
          area: spec[1],
          kapasitasMaksimalZak: spec[3],
        });
      }
    }
    writeSheetObjects_(ss, 'Master_Lokasi', locs);
  }

  var existingSkus = readSheetObjects_(ss, 'Master_SKU');
  if (existingSkus.length === 0) {
    writeSheetObjects_(ss, 'Master_SKU', [
      { id: 'sku_1', ownerId: 'default', kodeSku: 'SKU-PP-HI10', namaBarang: 'Polipropilena Homopolimer HI10', grade: 'Prime A', asalPemasok: 'PT Chandra Asri' },
      { id: 'sku_2', ownerId: 'default', kodeSku: 'SKU-PE-HD52', namaBarang: 'HDPE Injection Molding HD52', grade: 'Prime A', asalPemasok: 'PT Lotte Chemical' },
      { id: 'sku_3', ownerId: 'default', kodeSku: 'SKU-LLDPE-18', namaBarang: 'LLDPE Film Grade 18', grade: 'Standard', asalPemasok: 'PT Bukit Makmur' },
      { id: 'sku_4', ownerId: 'default', kodeSku: 'SKU-PP-COPO', namaBarang: 'Polipropilena Copolymer B01', grade: 'Grade B', asalPemasok: 'Tokoplas Sentral' },
    ]);
  }

  var existingAssets = readSheetObjects_(ss, 'Aset_Inspeksi');
  if (existingAssets.length === 0) {
    var assets = [];
    var aIdx = 1;
    var aparGroups = [
      ['Gudang A', 6], ['Gudang B', 6], ['Gudang C', 6], ['Gudang D', 5], ['Gudang E', 5],
      ['Gudang F', 4], ['Gudang G', 3], ['Gudang H', 5], ['Kantor & Pos Satpam', 4], ['Ruang Genset & Bengkel', 2],
    ];
    var aparNo = 1;
    for (var ag = 0; ag < aparGroups.length; ag++) {
      for (var c = 1; c <= aparGroups[ag][1]; c++) {
        var code = 'APAR-' + ('0' + aparNo).slice(-2);
        assets.push({
          id: 'asset_' + aIdx++, ownerId: 'default', kategori: 'APAR', kodeUnit: code,
          namaUnit: 'APAR ' + code + ' (' + aparGroups[ag][0] + ')',
          lokasi: aparGroups[ag][0] + ' - Titik ' + c,
          spesifikasi: aparNo % 7 === 0 ? 'CO2 5 Kg' : 'Dry Chemical Powder 6 Kg',
          tanggalKadaluarsa: '2027-08-31', statusKondisi: 'Belum Dicek',
          tanggalCekTerakhir: '', petugasTerakhir: '', catatanTerakhir: '',
        });
        aparNo++;
      }
    }
    var fixedAssets = [
      ['FORKLIFT', 'FL-01', 'Forklift Toyota 3 Ton #1', 'Gudang A - D', 'Diesel 3.0 Ton Counterbalance'],
      ['FORKLIFT', 'FL-02', 'Forklift Mitsubishi 3 Ton #2', 'Gudang E - H', 'Diesel 3.0 Ton Counterbalance'],
      ['FORKLIFT', 'FL-03', 'Forklift Electric Reach #3', 'Loading Dock Utama', 'Electric 2.5 Ton Battery'],
      ['GENSET', 'GS-01', 'Genset Utama Perkins 500 kVA', 'Rumah Genset Utama', '500 kVA / 3 Phase / Solar'],
      ['MESIN_WRAPP', 'WRP-01', 'Mesin Wrapping Pallet #1', 'Area Loading Dock 1', 'Semi-Auto Turntable Stretch Wrapper'],
      ['MESIN_WRAPP', 'WRP-02', 'Mesin Wrapping Pallet #2', 'Area Loading Dock 2', 'Semi-Auto Turntable Stretch Wrapper'],
    ];
    for (var f = 0; f < fixedAssets.length; f++) {
      assets.push({
        id: 'asset_' + aIdx++, ownerId: 'default', kategori: fixedAssets[f][0],
        kodeUnit: fixedAssets[f][1], namaUnit: fixedAssets[f][2], lokasi: fixedAssets[f][3],
        spesifikasi: fixedAssets[f][4], tanggalKadaluarsa: '', statusKondisi: 'Belum Dicek',
        tanggalCekTerakhir: '', petugasTerakhir: '', catatanTerakhir: '',
      });
    }
    var bgnNames = ['Gudang A', 'Gudang B', 'Gudang C', 'Gudang D', 'Gudang E', 'Gudang F', 'Gudang G', 'Gudang H', 'Kantor Utama'];
    for (var b = 0; b < bgnNames.length; b++) {
      assets.push({
        id: 'asset_' + aIdx++, ownerId: 'default', kategori: 'BANGUNAN',
        kodeUnit: b < 8 ? 'BGN-' + String.fromCharCode(65 + b) : 'BGN-KTR',
        namaUnit: 'Struktur & Bangunan ' + bgnNames[b], lokasi: bgnNames[b],
        spesifikasi: b < 8 ? 'Bangunan Gudang Penyimpanan Pallet & Zak' : 'Gedung Administrasi & Operasional',
        tanggalKadaluarsa: '', statusKondisi: 'Belum Dicek',
        tanggalCekTerakhir: '', petugasTerakhir: '', catatanTerakhir: '',
      });
    }
    var kbrAreas = [
      'Gudang A', 'Gudang B', 'Gudang C', 'Gudang D', 'Gudang E', 'Gudang F', 'Gudang G', 'Gudang H',
      'Area Perbaikan & Karantina', 'Area Bongkar Muat (Loading Dock)', 'Kantor, Toilet & Pantry', 'Pos Satpam & Halaman Parkir',
    ];
    for (var kb = 0; kb < kbrAreas.length; kb++) {
      assets.push({
        id: 'asset_' + aIdx++, ownerId: 'default', kategori: 'KEBERSIHAN',
        kodeUnit: 'KBR-' + ('0' + (kb + 1)).slice(-2),
        namaUnit: 'Kebersihan ' + kbrAreas[kb], lokasi: kbrAreas[kb],
        spesifikasi: 'Lantai, Pallet, Drainase & Bebas Hama',
        tanggalKadaluarsa: '', statusKondisi: 'Belum Dicek',
        tanggalCekTerakhir: '', petugasTerakhir: '', catatanTerakhir: '',
      });
    }
    writeSheetObjects_(ss, 'Aset_Inspeksi', assets);
  }

  var existingCons = readSheetObjects_(ss, 'Kartu_Stok_Operasional');
  if (existingCons.length === 0) {
    var tzSeed = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
    var todaySeed = Utilities.formatDate(new Date(), tzSeed, 'yyyy-MM-dd');
    var baseSeed = todaySeed.slice(0, 7) + '-01';
    var initCons = recalculateConsumableBalances_([
      {
        id: 'cons_seed_solar_in', ownerId: 'default', kategori: 'SOLAR', tanggal: baseSeed,
        tipe: 'Masuk', jumlah: 1000, satuan: 'Liter', saldoSetelah: 1000,
        referensiUnit: 'Tangki Induk Solar', pic: 'Admin Gudang',
        keterangan: 'Stok awal tangki solar operasional gudang', fuelLogId: '', diisiOlehJabatan: 'Admin Gudang',
      },
      {
        id: 'cons_seed_wrapp_in', ownerId: 'default', kategori: 'PLASTIK_WRAPP', tanggal: baseSeed,
        tipe: 'Masuk', jumlah: 40, satuan: 'Roll', saldoSetelah: 40,
        referensiUnit: 'Gudang Perlengkapan', pic: 'Admin Gudang',
        keterangan: 'Penerimaan plastik wrapping pallet', fuelLogId: '', diisiOlehJabatan: 'Admin Gudang',
      },
      {
        id: 'cons_seed_bil_in', ownerId: 'default', kategori: 'PALLET_BIL', tanggal: baseSeed,
        tipe: 'Masuk', jumlah: 250, satuan: 'Pcs', saldoSetelah: 250,
        referensiUnit: 'Stok Pallet Bil', pic: 'Admin Gudang',
        keterangan: 'Stok awal pallet Bil gudang penyimpanan', fuelLogId: '', diisiOlehJabatan: 'Admin Gudang',
      },
      {
        id: 'cons_seed_ex_in', ownerId: 'default', kategori: 'PALLET_EX_IMPORT', tanggal: baseSeed,
        tipe: 'Masuk', jumlah: 180, satuan: 'Pcs', saldoSetelah: 180,
        referensiUnit: 'Stok Pallet Ex Import', pic: 'Admin Gudang',
        keterangan: 'Stok awal pallet Ex Import siap pakai', fuelLogId: '', diisiOlehJabatan: 'Admin Gudang',
      },
    ]);
    writeSheetObjects_(ss, 'Kartu_Stok_Operasional', initCons);
  }
}
