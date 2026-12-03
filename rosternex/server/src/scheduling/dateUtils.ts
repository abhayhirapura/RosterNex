/** Date helpers used across scheduling engine and APIs. All dates are 'YYYY-MM-DD' strings (UTC). */

export type DateString = string;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  // month: 1-12
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function toDateString(year: number, month: number, day: number): DateString {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseDateString(ds: DateString): { year: number; month: number; day: number } {
  const [y, m, d] = ds.split('-').map(Number);
  return { year: y, month: m, day: d };
}

/** True only for a real calendar date in strict `YYYY-MM-DD` form. */
export function isValidDateString(ds: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return false;
  const { year, month, day } = parseDateString(ds);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  return true;
}

export function listMonthDates(year: number, month: number): DateString[] {
  const total = daysInMonth(year, month);
  const out: DateString[] = [];
  for (let d = 1; d <= total; d++) out.push(toDateString(year, month, d));
  return out;
}

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const WEEKDAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function weekdayOf(ds: DateString): Weekday {
  const { year, month, day } = parseDateString(ds);
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun
  const map: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[jsDay];
}

export function isSunday(ds: DateString): boolean {
  return weekdayOf(ds) === 'sun';
}

export function addDays(ds: DateString, n: number): DateString {
  const { year, month, day } = parseDateString(ds);
  const dt = new Date(Date.UTC(year, month - 1, day + n));
  return toDateString(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function compareDates(a: DateString, b: DateString): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function dateInRange(ds: DateString, start?: DateString | null, end?: DateString | null): boolean {
  if (start && ds < start) return false;
  if (end && ds > end) return false;
  return true;
}

/** 'HH:MM' -> minutes since midnight (handles overnight end < start by adding 24h) */
export function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export interface ShiftWindow {
  start: string;
  end: string;
  overnight?: boolean;
}

/** Two shifts overlap if their [start,end) windows intersect on the same day. */
export function shiftsOverlap(a: ShiftWindow, b: ShiftWindow): boolean {
  const aStart = timeToMinutes(a.start);
  let aEnd = timeToMinutes(a.end);
  if (a.overnight || aEnd <= aStart) aEnd += 24 * 60;
  const bStart = timeToMinutes(b.start);
  let bEnd = timeToMinutes(b.end);
  if (b.overnight || bEnd <= bStart) bEnd += 24 * 60;
  return aStart < bEnd && bStart < aEnd;
}
