export const MIN_PASSWORD_LENGTH = 12;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Pragmatic email check (matches the prototype): local part, `@`, domain with a dot. */
export function isEmail(value: string): boolean {
  return EMAIL_RE.test(value);
}

/** True for a real calendar date in `YYYY-MM-DD` form (rejects e.g. `2026-02-29`, `2026-13-01`). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/**
 * True when `end` is on or after `start`. Both must be `YYYY-MM-DD`; lexical comparison of
 * that fixed-width format matches chronological order.
 */
export function isEndOnOrAfterStart(start: string, end: string): boolean {
  return end >= start;
}

/** Password policy: length only, minimum {@link MIN_PASSWORD_LENGTH} (NIST-aligned). */
export function isValidPassword(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH;
}

/** True for a non-empty array of integers (customer id references; deduped later in the repo). */
export function isNonEmptyIntegerArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every((v) => Number.isInteger(v));
}
