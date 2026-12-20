export function formatDateShort(value?: string | null): string {
  if (!value) return '-';
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === '-') return '-';
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${dd}/${mm}/${yyyy.slice(-2)}`;
  }
  const slashMatch = /^(\d{2,4})\/(\d{2})\/(\d{2})$/.exec(trimmed);
  if (slashMatch) {
    const [, y, mm, dd] = slashMatch;
    return `${dd}/${mm}/${y.slice(-2)}`;
  }
  return trimmed;
}

export function formatMonthShort(ym?: string | null): string {
  if (!ym) return '-';
  const trimmed = String(ym).trim();
  const match = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (match) {
    const [, yyyy, mm] = match;
    return `${mm}/${yyyy.slice(-2)}`;
  }
  return trimmed;
}

export function getLocalTodayIso(): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
