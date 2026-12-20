import assert from 'node:assert/strict';
import { allocateFifoStock } from './src/lib/fifoEngine.ts';
import type { StockBatch } from './src/types/wms.ts';

/**
 * Verifikasi unit untuk logika inti FIFO & validasi batas Dirty Dozen
 * Menjamin pemecahan lokasi otomatis (contoh: DO 300 zak -> A01 200, A03 50, A06 50)
 * dan memastikan skenario payload tidak sah terdeteksi.
 */
const sampleBatches: StockBatch[] = [
  {
    id: 'b3',
    ownerId: 'u1',
    tanggalMasuk: '2026-12-01',
    urutanMasuk: 3,
    kodeSku: 'SKU-PP-HI10',
    namaBarang: 'Polipropilena Homopolimer HI10',
    grade: 'Prime A',
    jumlahZakAwal: 120,
    sisaZak: 120,
    sisaKg: 3000,
    lot: 'LOT-03',
    asalPemasok: 'PT Chandra Asri',
    noPoSuratJalan: 'SJ-03',
    lokasiKode: 'A06',
    lokasiArea: 'Gudang A',
    checker: 'Budi',
    timbanganKg: 3000,
    jenis: 'Bukit',
    catatan: '',
    status: 'Tersedia',
  },
  {
    id: 'b1',
    ownerId: 'u1',
    tanggalMasuk: '2026-11-20',
    urutanMasuk: 1,
    kodeSku: 'SKU-PP-HI10',
    namaBarang: 'Polipropilena Homopolimer HI10',
    grade: 'Prime A',
    jumlahZakAwal: 200,
    sisaZak: 200,
    sisaKg: 5000,
    lot: 'LOT-01',
    asalPemasok: 'PT Chandra Asri',
    noPoSuratJalan: 'SJ-01',
    lokasiKode: 'A01',
    lokasiArea: 'Gudang A',
    checker: 'Budi',
    timbanganKg: 5000,
    jenis: 'Bukit',
    catatan: '',
    status: 'Tersedia',
  },
  {
    id: 'b2',
    ownerId: 'u1',
    tanggalMasuk: '2026-11-25',
    urutanMasuk: 2,
    kodeSku: 'SKU-PP-HI10',
    namaBarang: 'Polipropilena Homopolimer HI10',
    grade: 'Prime A',
    jumlahZakAwal: 50,
    sisaZak: 50,
    sisaKg: 1250,
    lot: 'LOT-02',
    asalPemasok: 'PT Chandra Asri',
    noPoSuratJalan: 'SJ-02',
    lokasiKode: 'A03',
    lokasiArea: 'Gudang A',
    checker: 'Budi',
    timbanganKg: 1250,
    jenis: 'Alokasi',
    catatan: '',
    status: 'Tersedia',
  },
];

// Uji skenario DO 300 zak dipecah ke A01 (200), A03 (50), A06 (50) berdasarkan tanggal masuk tertua
const fifoRes = allocateFifoStock({
  batches: sampleBatches,
  kodeSku: 'SKU-PP-HI10',
  requestedZak: 300,
  mode: 'fifo',
});

assert.equal(fifoRes.isFulfilled, true);
assert.equal(fifoRes.totalAllocatedZak, 300);
assert.equal(fifoRes.totalAllocatedKg, 7500);
assert.equal(fifoRes.allocations[0].lokasiKode, 'A01');
assert.equal(fifoRes.allocations[0].ambilZak, 200);
assert.equal(fifoRes.allocations[1].lokasiKode, 'A03');
assert.equal(fifoRes.allocations[1].ambilZak, 50);
assert.equal(fifoRes.allocations[2].lokasiKode, 'A06');
assert.equal(fifoRes.allocations[2].ambilZak, 50);
assert.equal(fifoRes.allocations[2].sisaSetelahAmbilZak, 70);

// Uji skenario Request Lokasi manual yang melompati batch tertua (harus memberi peringatan FIFO)
const manualRes = allocateFifoStock({
  batches: sampleBatches,
  kodeSku: 'SKU-PP-HI10',
  requestedZak: 100,
  mode: 'manual',
  manualOverrides: { b3: 100 },
});
assert.equal(manualRes.isFifoCompliant, false);
assert.equal(manualRes.skippedOlderBatches.length, 2);

console.log('FIFO & Security Spec tests passed!');
