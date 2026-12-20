# Panduan Deploy ke Google Apps Script & Daftar Kolom Google Sheets

Aplikasi **Sistem WMS dan Operasional** sudah dilengkapi adapter otomatis untuk `google.script.run` di `src/services/wmsService.ts` dan konfigurasi `vite-plugin-singlefile` di `vite.config.ts`.

---

## 1. Langkah Build & Deploy ke Google Apps Script

1. **Build Single-File HTML untuk Apps Script**
   Jalankan perintah berikut di terminal proyek:
   ```bash
   npm run build:gas
   ```
   Hasil build berupa **satu file tunggal** siap pakai di: `dist-gas/index.html`.

2. **Siapkan Google Spreadsheet & Apps Script**
   - Buka **Google Sheets** baru di Google Drive (mis. beri nama `WMS & Operasional Gudang`).
   - Klik menu **Extensions → Apps Script**.
   - Buka file `Code.gs` di editor Apps Script, hapus isinya, lalu salin seluruh kode dari `/google-apps-script/Code.gs`.
   - Klik ikon **`+` (Add a file) → HTML**, beri nama tepat **`index`** (menjadi `index.html`), lalu tempel seluruh isi file `dist-gas/index.html`.

3. **Inisialisasi Sheet & Data Awal**
   - Di toolbar atas editor Apps Script, pilih fungsi **`setupDatabaseSheets`** lalu klik **Run**.
   - Berikan izin (Authorize access) saat diminta Google.
   - Otomatis ke-13 tab database berikut beserta header kolom & data standar (125 Lokasi, 4 SKU, 46 APAR, 3 Forklift, 1 Genset, 2 Mesin Wrapp, 9 Bangunan, 12 Kebersihan, serta saldo awal Solar, Plastik Wrapp, Pallet Bil & Pallet Ex Import) akan langsung terbuat di Spreadsheet.

4. **Deploy sebagai Web App**
   - Klik **Deploy → New deployment → Select type: Web app**.
   - **Execute as**: `Me` (akun pemilik Spreadsheet).
   - **Who has access**: `Anyone` atau `Anyone with Google account`.
   - Klik **Deploy**, lalu salin **Web app URL** untuk dibuka di HP maupun PC.

---

## 2. Daftar Lengkap Sheet & Kolom Google Sheets

Semua tab di bawah ini otomatis dibuat oleh fungsi `setupDatabaseSheets()` di `Code.gs`:

### 1. `Master_SKU`
| Kolom | Keterangan |
|---|---|
| `id` | ID unik SKU |
| `ownerId` | Default (`default`) |
| `kodeSku` | Kode SKU barang |
| `namaBarang` | Nama barang |
| `grade` | Grade kualitas |
| `asalPemasok` | Nama pemasok |

### 2. `Master_Lokasi`
| Kolom | Keterangan |
|---|---|
| `id` | ID unik lokasi |
| `ownerId` | Default (`default`) |
| `kodeArea` | Kode rak (`A01`..`KR05`) |
| `area` | Area gudang (`Gudang A`..`Karantina`) |
| `kapasitasMaksimalZak` | Kapasitas maksimal (zak) |

### 3. `Stok_Batch`
| Kolom | Keterangan |
|---|---|
| `id` | ID unik batch |
| `ownerId` | Default (`default`) |
| `tanggalMasuk` | Tanggal masuk FIFO (`YYYY-MM-DD`) |
| `urutanMasuk` | Urutan epoch masuk FIFO |
| `kodeSku` | Kode SKU |
| `namaBarang` | Nama barang |
| `grade` | Grade |
| `jumlahZakAwal` | Jumlah zak awal masuk |
| `sisaZak` | Sisa zak tersedia |
| `sisaKg` | Sisa kg tersedia (zak × 25) |
| `lot` | Ringkasan nomor lot |
| `lotDetails` | JSON rincian Lot Multi Gabungan |
| `asalPemasok` | Asal pemasok |
| `noPoSuratJalan` | No PO / Surat Jalan |
| `lokasiKode` | Kode rak simpan |
| `lokasiArea` | Nama area rak |
| `checker` | Nama petugas checker |
| `timbanganKg` | Berat timbangan aktual (kg) |
| `jenis` | `Bukit` / `Alokasi` / `Tokoplas` |
| `catatan` | Catatan tambahan |
| `noTransaksiSage` | No Transaksi Sage (diinput dari Barang Masuk) |
| `status` | `Tersedia` / `Habis` |

### 4. `Jadwal_Bongkar`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tanggal`, `noTransaksiSage`, `kodeSku`, `namaBarang`, `grade`, `asalPemasok`, `jumlahZak`, `jumlahKg`, `noPoSuratJalan`, `jenis`, `transporter`, `noMobil`, `namaSopir`, `catatan`, `status`, `queueId`, `diisiOlehJabatan` |

### 5. `Barang_Masuk`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tanggalMasuk`, `noTransaksiSage`, `kodeSku`, `namaBarang`, `grade`, `jumlahZak`, `jumlahKg`, `lot`, `lotDetails` *(JSON Multi-Lot)*, `asalPemasok`, `noPoSuratJalan`, `lokasi`, `checker`, `timbangan`, `jenis`, `catatan`, `unloadScheduleId`, `batchId`, `batchIds` *(JSON)*, `diisiOlehJabatan` |

### 6. `Jadwal_Muatan`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tanggal`, `noDo`, `kodeSku`, `namaBarang`, `namaCustomer`, `jumlahZak`, `jumlahKg`, `jenis`, `transporter`, `noMobil`, `namaSopir`, `catatan`, `status`, `queueId`, `diisiOlehJabatan` |

### 7. `Barang_Keluar`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tanggalKeluar`, `noDo`, `kodeSku`, `namaBarang`, `jumlahZak`, `jumlahKg`, `namaCustomer`, `lokasi`, `lot`, `lotDetails` *(JSON Multi-Lot)*, `checker`, `jenis`, `metodePengambilan`, `loadScheduleId`, `batchId`, `jamMulai`, `jamSelesai`, `transporter`, `noMobil`, `namaSopir`, `diisiOlehJabatan` |

### 8. `Antrian_Bongkar_Muat`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tipe` (`Bongkar`/`Muat`), `referensiId`, `noDokumen`, `tanggal`, `kodeSku`, `namaBarang`, `pihakTerkait`, `jumlahZak`, `jumlahKg`, `jenis`, `transporter`, `noMobil`, `namaSopir`, `jamMasuk`, `jamKeluar`, `petugasSatpam`, `status`, `diisiOlehJabatan` |

### 9. `Rincian_Transaksi` *(Sumber Menu Rincian Transaksi & Menu Pembayaran Rp 130/zak)*
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tanggal`, `noTransaksiSage`, `noDo`, `kodeSku`, `namaBarang`, `jumlahZak`, `jamMulai`, `jamSelesai`, `lamaWaktu`, `durasiMenit`, `kerani`, `jenis` (`Bukit`/`Alokasi`/`Tokoplas`), `sumber` (`Barang Masuk`/`Barang Keluar`), `referensiId`, `diisiOlehJabatan` |

### 10. `Aset_Inspeksi`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `kategori` (`APAR`/`FORKLIFT`/`GENSET`/`MESIN_WRAPP`/`BANGUNAN`/`KEBERSIHAN`), `kodeUnit`, `namaUnit`, `lokasi`, `spesifikasi`, `tanggalKadaluarsa`, `statusKondisi`, `tanggalCekTerakhir`, `petugasTerakhir`, `catatanTerakhir` |

### 11. `Log_Inspeksi`
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `assetId`, `kategori`, `kodeUnit`, `namaUnit`, `tanggalCek`, `petugas`, `hasilChecklist`, `statusKondisi`, `catatan`, `diisiOlehJabatan` |

### 12. `Pemakaian_Solar` *(Report Solar & HM Forklift dan Genset)*
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `unitType` (`FORKLIFT`/`GENSET`), `assetId`, `kodeUnit`, `namaUnit`, `tanggal`, `hmAwal`, `hmAkhir`, `jamJalan` *(selisih HM)*, `solarLiter`, `konsumsiPerJam` *(Liter/Jam)*, `standarMaxLiterPerJam`, `statusEfisiensi` (`Irit`/`Normal`/`Boros`), `operator`, `keterangan`, `consumableLogId`, `diisiOlehJabatan` |

### 13. `Kartu_Stok_Operasional` *(Solar, Plastik Wrapp, Pallet Bil & Pallet Ex Import)*
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `kategori` (`SOLAR`/`PLASTIK_WRAPP`/`PALLET_BIL`/`PALLET_EX_IMPORT`), `tanggal`, `tipe` (`Masuk`/`Keluar`), `jumlah`, `satuan` (`Liter`/`Roll`/`Pcs`), `saldoSetelah`, `referensiUnit`, `pic`, `keterangan`, `fuelLogId`, `diisiOlehJabatan` |

### 14. `Stok_Opname` *(Audit Fisik Stok Gudang)*
| Kolom | Keterangan |
|---|---|
| `id`, `ownerId`, `tanggalOpname`, `batchId`, `kodeSku`, `namaBarang`, `lot`, `lokasiKode`, `jenis`, `stokSistemZak`, `stokFisikZak`, `selisihZak`, `selisihKg`, `status` (`Sesuai`/`Kurang`/`Lebih`), `petugas`, `sesuaikanStok`, `catatan`, `diisiOlehJabatan` |
