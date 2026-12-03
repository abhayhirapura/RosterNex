import type { CalendarType } from '../models/Brand.js';
import {
  WEEKDAYS,
  isSunday,
  weekdayOf,
  type DateString,
  type Weekday,
} from './dateUtils.js';
import type { CoverageDemand, SchedBrand, SchedConfig, SchedContext, SchedProcess } from './types.js';

export interface ResolvedCalendar {
  open: boolean;
  reason: string;
}

function holidayFor(ctx: SchedContext, date: DateString, brandId: string): string | null {
  for (const h of ctx.holidays) {
    if (h.date !== date) continue;
    if (h.brandId === null || h.brandId === brandId) return h.name;
  }
  return null;
}

function inException(
  exceptions: { date: string; closed: boolean; open: boolean }[],
  date: DateString
): { closed: boolean; open: boolean } | null {
  for (const e of exceptions) if (e.date === date) return e;
  return null;
}

/**
 * Effective calendar for a brand-process on a date.
 * Precedence: process date-exception > brand date-exception > process calendar override >
 * brand calendar > custom weekdays > holiday/Sunday rules.
 */
export function resolveOpen(
  ctx: SchedContext,
  brand: SchedBrand,
  config: SchedConfig | null,
  date: DateString
): ResolvedCalendar {
  const procEx = config ? inException(config.dateExceptions, date) : null;
  if (procEx?.closed) return { open: false, reason: 'Process closed on this date' };
  if (procEx?.open) return { open: true, reason: 'Process explicitly open on this date' };

  const brandEx = inException(brand.dateExceptions, date);
  if (brandEx?.closed) return { open: false, reason: 'Brand closed on this date' };
  if (brandEx?.open) return { open: true, reason: 'Brand explicitly open on this date' };

  const calType: CalendarType =
    config && config.calendarType ? config.calendarType : brand.calendarType;

  const customDays: Weekday[] =
    config && config.customWorkingWeekdays.length > 0
      ? config.customWorkingWeekdays
      : brand.customWorkingWeekdays;

  const holidayName = holidayFor(ctx, date, brand.id);
  const wd = weekdayOf(date);

  if (customDays.length > 0) {
    const wdOpen = customDays.includes(wd);
    if (calType === 'A') return { open: true, reason: '365-day calendar (custom weekdays ignored for closure)' };
    if (!wdOpen) return { open: false, reason: `Not a working weekday (${wd})` };
    if (calType === 'B') {
      return holidayName
        ? { open: false, reason: `Closed on public holiday: ${holidayName}` }
        : { open: true, reason: 'Working weekday' };
    }
    // C
    if (wd === 'sun') return { open: false, reason: 'Closed on Sunday' };
    return holidayName
      ? { open: false, reason: `Closed on public holiday: ${holidayName}` }
      : { open: true, reason: 'Working weekday' };
  }

  if (calType === 'A') return { open: true, reason: '365-day operations' };

  if (calType === 'B') {
    if (isSunday(date)) return { open: true, reason: 'Open on Sunday (calendar B)' };
    if (holidayName) return { open: false, reason: `Closed on public holiday: ${holidayName}` };
    return { open: true, reason: 'Daily operations' };
  }

  // Calendar C
  if (isSunday(date)) return { open: false, reason: 'Closed on Sunday (calendar C)' };
  if (holidayName) return { open: false, reason: `Closed on public holiday: ${holidayName}` };
  return { open: true, reason: 'Daily operations' };
}

export function resolveMinStaffing(
  config: SchedConfig,
  process: SchedProcess,
  date: DateString
): number {
  const ex = config.dateExceptions.find((e) => e.date === date);
  if (ex && ex.minStaffing !== null && ex.minStaffing !== undefined) return ex.minStaffing;
  const wd = weekdayOf(date) as Weekday;
  const byDay = config.minStaffingByWeekday?.[wd];
  if (byDay !== null && byDay !== undefined) return byDay;
  if (config.defaultMinStaffing > 0) return config.defaultMinStaffing;
  return process.defaultMinStaffing;
}

/** Build per-date coverage demands for the whole month. */
export function buildDemands(ctx: SchedContext): CoverageDemand[] {
  const demands: CoverageDemand[] = [];
  const activeConfigs = ctx.configs.filter((c) => c.active);
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));
  const brandById = new Map(ctx.brands.map((b) => [b.id, b]));

  for (const date of ctx.dates) {
    for (const config of activeConfigs) {
      const brand = brandById.get(config.brandId);
      const process = processById.get(config.processId);
      if (!brand || !process) continue;
      if (brand.status !== 'active' || process.status !== 'active') continue;

      const cal = resolveOpen(ctx, brand, config, date);
      if (!cal.open) continue;

      const shifts =
        config.shiftRequirements.length > 0
          ? config.shiftRequirements
          : [{ shiftCode: process.defaultShift, minStaffing: resolveMinStaffing(config, process, date) }];

      for (const s of shifts) {
        if (s.minStaffing <= 0) continue;
        demands.push({
          date,
          brandId: brand.id,
          processId: process.id,
          shiftCode: s.shiftCode,
          required: s.minStaffing,
          difficulty: 0,
        });
      }
    }
  }
  return demands;
}

export { WEEKDAYS };
