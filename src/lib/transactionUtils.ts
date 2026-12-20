export function computeDuration(
  jamMulai: string,
  jamSelesai: string,
): { lamaWaktu: string; durasiMenit: number } {
  const m1 = /^(\d{1,2}):(\d{2})$/.exec(jamMulai.trim());
  const m2 = /^(\d{1,2}):(\d{2})$/.exec(jamSelesai.trim());
  if (!m1 || !m2) {
    return { lamaWaktu: '-', durasiMenit: 0 };
  }
  const startMin = Number(m1[1]) * 60 + Number(m1[2]);
  const endMin = Number(m2[1]) * 60 + Number(m2[2]);
  const diff = endMin >= startMin ? endMin - startMin : 24 * 60 - startMin + endMin;
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hours === 0) {
    return { lamaWaktu: `${mins} menit`, durasiMenit: diff };
  }
  if (mins === 0) {
    return { lamaWaktu: `${hours} jam`, durasiMenit: diff };
  }
  return { lamaWaktu: `${hours} jam ${mins} menit`, durasiMenit: diff };
}

export function formatRupiah(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}
