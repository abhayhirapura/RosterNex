import type {
  CoverageDemand,
  EngineEntry,
  SchedAssignment,
  SchedAvailability,
  SchedBrand,
  SchedCompOff,
  SchedConfig,
  SchedContext,
  SchedEmployee,
  SchedHoliday,
  SchedLeave,
  SchedProcess,
  SchedShift,
  SchedWeeklyOffRule,
} from '../../scheduling/types.js';
import { listMonthDates } from '../../scheduling/dateUtils.js';

/**
 * Pure in-memory fixtures for scheduling engine unit tests (no database).
 * IDs are plain strings so tests stay readable.
 */

export const SHIFTS: SchedShift[] = [
  { code: 'GEN', name: 'General', start: '09:00', end: '18:00', overnight: false, compatibleWith: ['EVE'] },
  { code: 'EVE', name: 'Evening', start: '18:00', end: '03:00', overnight: true, compatibleWith: ['GEN', 'MOR'] },
  { code: 'MOR', name: 'Morning', start: '06:00', end: '15:00', overnight: false, compatibleWith: ['EVE'] },
];

export function emp(over: Partial<SchedEmployee> & { id: string }): SchedEmployee {
  return {
    code: over.id,
    name: over.id,
    podId: 'POD1',
    status: 'active',
    dailyCapacity: 3,
    weeklyOffType: 'fixed',
    weeklyOffDay: 'sun',
    weeklyOffAnchor: 'sun',
    crossPodEligible: false,
    preferredShift: '',
    maxBrandsPerDay: 3,
    maxProcessesPerDay: 4,
    skillIds: ['S1', 'S2', 'QA'],
    ...over,
  };
}

export function brand(over: Partial<SchedBrand> & { id: string }): SchedBrand {
  return {
    code: over.id,
    name: over.id,
    podId: 'POD1',
    calendarType: 'B',
    customWorkingWeekdays: [],
    dateExceptions: [],
    status: 'active',
    ...over,
  };
}

export function proc(over: Partial<SchedProcess> & { id: string }): SchedProcess {
  return {
    code: over.id,
    name: over.id,
    requiredSkillIds: [],
    requireAllSkills: false,
    defaultShift: 'GEN',
    defaultMinStaffing: 1,
    workloadUnits: 1,
    status: 'active',
    ...over,
  };
}

export function cfg(over: Partial<SchedConfig> & { id: string; brandId: string; processId: string }): SchedConfig {
  return {
    active: true,
    calendarType: '',
    customWorkingWeekdays: [],
    dateExceptions: [],
    defaultMinStaffing: 0,
    minStaffingByWeekday: {},
    shiftRequirements: [],
    ...over,
  };
}

export function asg(over: Partial<SchedAssignment> & { id: string; employeeId: string; brandId: string }): SchedAssignment {
  return {
    processId: null,
    type: 'primary',
    startDate: '2026-01-01',
    endDate: null,
    workloadAllocation: 1,
    active: true,
    ...over,
  };
}

export interface FixtureOverrides {
  year?: number;
  month?: number;
  employees?: SchedEmployee[];
  brands?: SchedBrand[];
  processes?: SchedProcess[];
  assignments?: SchedAssignment[];
  configs?: SchedConfig[];
  leaves?: SchedLeave[];
  compOffs?: SchedCompOff[];
  holidays?: SchedHoliday[];
  availability?: SchedAvailability[];
  weeklyOffRules?: SchedWeeklyOffRule[];
  shifts?: SchedShift[];
}

/**
 * Default scenario:
 *  - Brand B1 (calendar B: open Sundays, closed on holidays) runs P1 and P2.
 *  - Brand B2 (calendar C: closed Sundays and holidays) runs P1.
 *  - Brand B3 (calendar A: 365 days) runs P1.
 *  - Employees E1..E4 with assignments; E1 dedicated to B1, E2 to B2,
 *    E3 to B3 + backup on B1, E4 backup everywhere (cross-pod eligible).
 */
export function makeCtx(over: FixtureOverrides = {}): SchedContext {
  const year = over.year ?? 2026;
  const month = over.month ?? 3; // 31-day month
  const dates = listMonthDates(year, month);

  const employees = over.employees ?? [
    emp({ id: 'E1', code: 'E1', weeklyOffDay: 'sun', skillIds: ['S1', 'S2'] }),
    emp({ id: 'E2', code: 'E2', weeklyOffDay: 'sat', skillIds: ['S1'] }),
    emp({ id: 'E3', code: 'E3', weeklyOffDay: 'sun', skillIds: ['S1', 'S2', 'QA'], crossPodEligible: true }),
    emp({ id: 'E4', code: 'E4', weeklyOffDay: 'mon', skillIds: ['S1', 'S2', 'QA'], crossPodEligible: true, podId: 'POD2' }),
  ];

  const brands = over.brands ?? [
    brand({ id: 'B1', calendarType: 'B' }),
    brand({ id: 'B2', calendarType: 'C', podId: 'POD2' }),
    brand({ id: 'B3', calendarType: 'A' }),
  ];

  const processes = over.processes ?? [
    proc({ id: 'P1', requiredSkillIds: ['S1'] }),
    proc({ id: 'P2', requiredSkillIds: ['S2'] }),
    proc({ id: 'P3', requiredSkillIds: ['QA'], workloadUnits: 0.5 }),
  ];

  const assignments = over.assignments ?? [
    asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
    asg({ id: 'A2', employeeId: 'E2', brandId: 'B2' }),
    asg({ id: 'A3', employeeId: 'E3', brandId: 'B3' }),
    asg({ id: 'A4', employeeId: 'E3', brandId: 'B1', type: 'backup' }),
    asg({ id: 'A5', employeeId: 'E4', brandId: 'B1', type: 'backup' }),
    asg({ id: 'A6', employeeId: 'E4', brandId: 'B2', type: 'backup' }),
    asg({ id: 'A7', employeeId: 'E4', brandId: 'B3', type: 'backup' }),
  ];

  const configs = over.configs ?? [
    cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }),
    cfg({ id: 'C2', brandId: 'B1', processId: 'P2' }),
    cfg({ id: 'C3', brandId: 'B2', processId: 'P1' }),
    cfg({ id: 'C4', brandId: 'B3', processId: 'P1' }),
  ];

  return {
    year,
    month,
    dates,
    employees,
    brands,
    processes,
    assignments,
    configs,
    leaves: over.leaves ?? [],
    compOffs: over.compOffs ?? [],
    holidays: over.holidays ?? [],
    availability: over.availability ?? [],
    weeklyOffRules: over.weeklyOffRules ?? [],
    shifts: over.shifts ?? SHIFTS,
  };
}

export function entriesByDate(entries: EngineEntry[], date: string): EngineEntry[] {
  return entries.filter((e) => e.date === date);
}

export function workingFor(
  entries: EngineEntry[],
  date: string,
  employeeId: string
): EngineEntry[] {
  return entries.filter(
    (e) => e.date === date && e.employeeId === employeeId && e.status === 'working'
  );
}

export function covers(
  entries: EngineEntry[],
  date: string,
  brandId: string,
  processId: string,
  shiftCode = 'GEN'
): number {
  return new Set(
    entries
      .filter(
        (e) =>
          e.date === date &&
          e.status === 'working' &&
          e.shiftCode === shiftCode &&
          e.allocations.some((a) => a.brandId === brandId && a.processId === processId)
      )
      .map((e) => e.employeeId)
  ).size;
}

export function demandFor(
  demands: CoverageDemand[],
  date: string,
  brandId: string,
  processId: string,
  shiftCode = 'GEN'
): CoverageDemand | undefined {
  return demands.find(
    (d) =>
      d.date === date && d.brandId === brandId && d.processId === processId && d.shiftCode === shiftCode
  );
}
