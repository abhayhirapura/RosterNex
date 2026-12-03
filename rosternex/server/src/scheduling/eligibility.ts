import { shiftsOverlap, weekdayOf, type DateString } from './dateUtils.js';
import type {
  CoverageDemand,
  SchedAssignment,
  SchedContext,
  SchedEmployee,
  SchedProcess,
  SchedShift,
} from './types.js';

export function isOnApprovedLeave(ctx: SchedContext, employeeId: string, date: DateString): boolean {
  return ctx.leaves.some(
    (l) =>
      l.employeeId === employeeId &&
      l.status === 'approved' &&
      date >= l.startDate &&
      date <= l.endDate
  );
}

export function isOnApprovedCompOff(ctx: SchedContext, employeeId: string, date: DateString): boolean {
  return ctx.compOffs.some(
    (c) => c.employeeId === employeeId && c.date === date && c.status === 'approved'
  );
}

export function isOnPendingLeave(ctx: SchedContext, employeeId: string, date: DateString): boolean {
  return ctx.leaves.some(
    (l) =>
      l.employeeId === employeeId &&
      l.status === 'pending' &&
      date >= l.startDate &&
      date <= l.endDate
  );
}

export function isUnavailableOn(
  ctx: SchedContext,
  employeeId: string,
  date: DateString
): { unavailable: boolean; reason: string } {
  const av = ctx.availability.find((a) => a.employeeId === employeeId);
  if (!av) return { unavailable: false, reason: '' };
  for (const ex of av.exceptions) {
    const covers = ex.date ? ex.date === date : date >= ex.startDate && date <= ex.endDate;
    if (covers) {
      if (!ex.available) return { unavailable: true, reason: ex.reason || 'Unavailable' };
      return { unavailable: false, reason: '' }; // explicit availability override
    }
  }
  if (av.availableWeekdays.length > 0 && !av.availableWeekdays.includes(weekdayOf(date))) {
    return { unavailable: true, reason: `Not available on ${weekdayOf(date)}` };
  }
  return { unavailable: false, reason: '' };
}

/** Mandatory (hard) weekly-off rule hit. */
export function mandatoryWeeklyOffHit(
  ctx: SchedContext,
  employee: SchedEmployee,
  date: DateString
): string {
  const wd = weekdayOf(date);
  for (const rule of ctx.weeklyOffRules) {
    if (!rule.active || !rule.mandatory) continue;
    if (rule.scope === 'employee' && rule.employeeId === employee.id && rule.offDay === wd) {
      return `Mandatory weekly off on ${wd}`;
    }
    if (rule.scope === 'global' && rule.offDay === wd && rule.employeeId === null) {
      // Global mandatory day off applies to employees whose weeklyOffDay matches the rule day
      if (employee.weeklyOffDay === wd) return `Mandatory weekly off on ${wd}`;
    }
  }
  return '';
}

/** Preferred (soft) weekly-off day hit. */
export function preferredOffHit(employee: SchedEmployee, date: DateString): boolean {
  const wd = weekdayOf(date);
  const pref = employee.preferredOffDay || employee.weeklyOffDay;
  return pref === wd;
}

export function findAssignment(
  ctx: SchedContext,
  employeeId: string,
  brandId: string,
  processId: string,
  date: DateString
): SchedAssignment | null {
  let best: SchedAssignment | null = null;
  for (const a of ctx.assignments) {
    if (!a.active) continue;
    if (a.employeeId !== employeeId || a.brandId !== brandId) continue;
    if (date < a.startDate) continue;
    if (a.endDate && date > a.endDate) continue;
    if (a.processId !== null && a.processId !== processId) continue;
    // Prefer process-specific over brand-wide
    if (!best || (best.processId === null && a.processId !== null)) best = a;
  }
  return best;
}

export function hasRequiredSkills(process: SchedProcess, employee: SchedEmployee): boolean {
  if (process.requiredSkillIds.length === 0) return true;
  const owned = new Set(employee.skillIds);
  if (process.requireAllSkills) {
    return process.requiredSkillIds.every((s) => owned.has(s));
  }
  return process.requiredSkillIds.some((s) => owned.has(s));
}

export interface Eligibility {
  eligible: boolean;
  reasons: string[];
  assignment: SchedAssignment | null;
  warnings: string[];
}

/** Full hard-constraint eligibility check for covering a demand. */
export function checkEligibility(
  ctx: SchedContext,
  employee: SchedEmployee,
  demand: CoverageDemand
): Eligibility {
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (employee.status !== 'active') reasons.push('Employee inactive');

  const process = ctx.processes.find((p) => p.id === demand.processId);
  const brand = ctx.brands.find((b) => b.id === demand.brandId);
  if (!process || !brand) return { eligible: false, reasons: ['Unknown brand/process'], assignment: null, warnings };
  if (brand.status !== 'active') reasons.push('Brand inactive');
  if (process.status !== 'active') reasons.push('Process inactive');

  if (isOnApprovedLeave(ctx, employee.id, demand.date)) reasons.push('Approved leave');
  if (isOnApprovedCompOff(ctx, employee.id, demand.date)) reasons.push('Approved comp-off');

  const unav = isUnavailableOn(ctx, employee.id, demand.date);
  if (unav.unavailable) reasons.push(unav.reason || 'Unavailable');

  const mandOff = mandatoryWeeklyOffHit(ctx, employee, demand.date);
  if (mandOff) reasons.push(mandOff);

  if (!hasRequiredSkills(process, employee)) {
    reasons.push(`Missing required skill for ${process.code}`);
  }

  // Pod compatibility: cross-brand work outside pod requires crossPodEligible
  const employeePod = employee.podId;
  if (brand.podId && brand.podId !== employeePod && !employee.crossPodEligible) {
    reasons.push('Not cross-pod eligible');
  }

  const assignment = findAssignment(ctx, employee.id, demand.brandId, demand.processId, demand.date);
  if (!assignment) reasons.push('No resource assignment for this brand/process');

  if (preferredOffHit(employee, demand.date)) {
    warnings.push('Working on preferred weekly-off day (soft preference)');
  }
  if (
    assignment &&
    employee.preferredShiftPref &&
    employee.preferredShiftPref !== demand.shiftCode
  ) {
    warnings.push('Non-preferred shift (soft preference)');
  }

  return { eligible: reasons.length === 0, reasons, assignment, warnings };
}

/** Eligible employees sorted deterministically (by code). */
export function eligibleFor(ctx: SchedContext, demand: CoverageDemand): SchedEmployee[] {
  return ctx.employees
    .filter((e) => checkEligibility(ctx, e, demand).eligible)
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function shiftCompatible(
  a: string | null,
  b: string,
  shifts: Map<string, SchedShift>
): boolean {
  if (!a) return true;
  if (a === b) return true;
  const sa = shifts.get(a);
  const sb = shifts.get(b);
  if (!sa || !sb) return false;
  if (sa.compatibleWith.includes(b) || sb.compatibleWith.includes(a)) return true;
  return !shiftsOverlap(sa, sb);
}
