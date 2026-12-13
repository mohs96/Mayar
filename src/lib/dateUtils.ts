export function parseSafeDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function toSafeMillis(value: unknown): number {
  const d = parseSafeDate(value);
  return d ? d.getTime() : 0;
}

export function formatSafeDate(value: unknown, locale = 'ar-IQ', fallback = '—'): string {
  const d = parseSafeDate(value);
  return d ? d.toLocaleDateString(locale) : fallback;
}

export function formatSafeDateTime(value: unknown, locale = 'ar-IQ', fallback = '—'): string {
  const d = parseSafeDate(value);
  return d ? d.toLocaleString(locale) : fallback;
}
