import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysInMonth,
  isLeapYear,
  listMonthDates,
  shiftsOverlap,
  weekdayOf,
} from '../../scheduling/dateUtils.js';

describe('dateUtils', () => {
  it('detects leap years', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2028)).toBe(true);
  });

  it('returns correct day counts for each month length', () => {
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29); // leap
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('lists all dates of 28/29/30/31-day months', () => {
    expect(listMonthDates(2026, 2)).toHaveLength(28);
    expect(listMonthDates(2028, 2)).toHaveLength(29);
    expect(listMonthDates(2026, 4)).toHaveLength(30);
    expect(listMonthDates(2026, 3)).toHaveLength(31);
    expect(listMonthDates(2026, 2)[0]).toBe('2026-02-01');
    expect(listMonthDates(2026, 2)[27]).toBe('2026-02-28');
    expect(listMonthDates(2028, 2)[28]).toBe('2028-02-29');
  });

  it('maps weekdays correctly including month boundaries', () => {
    expect(weekdayOf('2026-12-03')).toBe('thu');
    expect(weekdayOf('2026-12-06')).toBe('sun');
    expect(weekdayOf('2027-01-01')).toBe('fri');
    expect(weekdayOf('2026-02-28')).toBe('sat');
    expect(weekdayOf('2028-02-29')).toBe('tue');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('detects overlapping shifts', () => {
    const gen = { start: '09:00', end: '18:00' };
    const eve = { start: '18:00', end: '03:00', overnight: true };
    const mor = { start: '06:00', end: '15:00' };
    const mid = { start: '10:00', end: '19:00' };
    expect(shiftsOverlap(gen, mor)).toBe(true);
    expect(shiftsOverlap(gen, mid)).toBe(true);
    expect(shiftsOverlap(gen, eve)).toBe(false); // adjacent, no overlap
    expect(shiftsOverlap(mor, eve)).toBe(false);
    expect(shiftsOverlap(mid, eve)).toBe(true); // 18:00-19:00
  });
});
