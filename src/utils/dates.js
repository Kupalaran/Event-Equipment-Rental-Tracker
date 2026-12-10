// Date helpers. Rental dates are plain calendar dates stored as "YYYY-MM-DD" strings.
// All math is done in UTC so daylight-saving or server time zone never shifts a day.

export const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Returns a Date for a valid "YYYY-MM-DD" string, or null (e.g. "2026-02-30" is rejected). */
export function parseISODate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

export const isISODate = (value) => parseISODate(value) !== null;

export const toISODate = (date) => date.toISOString().slice(0, 10);

export function addDays(isoDate, days) {
  const date = parseISODate(isoDate);
  if (!date) throw new Error(`Invalid date: ${isoDate}`);
  return toISODate(new Date(date.getTime() + days * DAY_MS));
}

/** Number of calendar days from start to end, counting both ends (same day = 1). */
export function daysInclusive(start, end) {
  const a = parseISODate(start);
  const b = parseISODate(end);
  if (!a || !b) throw new Error('Invalid date range');
  return Math.round((b - a) / DAY_MS) + 1;
}

/** Every date from start to end (inclusive). ISO strings compare correctly as text. */
export function eachDay(start, end) {
  const days = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

/** Two inclusive date ranges overlap when each one starts on/before the other one ends. */
export const rangesOverlap = (aStart, aEnd, bStart, bEnd) => aStart <= bEnd && bStart <= aEnd;

/** Days of [start, end] that fall inside [from, to]; 0 when they do not overlap. */
export function overlapDays(start, end, from, to) {
  const s = start > from ? start : from;
  const e = end < to ? end : to;
  return s > e ? 0 : daysInclusive(s, e);
}

/** Today's date in the Philippines (the shop's time zone), as "YYYY-MM-DD". */
export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);
}
