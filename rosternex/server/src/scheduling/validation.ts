import { buildDemands } from './calendar.js';
import {
  checkEligibility,
  isOnApprovedCompOff,
  isOnApprovedLeave,
  isUnavailableOn,
  mandatoryWeeklyOffHit,
  preferredOffHit,
} from './eligibility.js';
import { shiftsOverlap } from './dateUtils.js';
import type {
  EngineEntry,
  SchedContext,
  ValidationConflict,
} from './types.js';

/**
 * Independent validation engine.
 * Validates ANY roster (generated or manually edited) against hard constraints
 * and soft preferences. Blocking conflicts prevent publication.
 */

function cid(...parts: (string | null | undefined)[]): string {
  return parts.map((p) => p ?? '-').join(':');
}

function workloadOf(entry: EngineEntry): number {
  return entry.allocations.reduce((s, a) => s + a.workloadUnits, 0);
}

export function assessCoverage(ctx: SchedContext, entries: EngineEntry[]) {
  const working = entries.filter((entry) => entry.status === 'working');
  return buildDemands(ctx).map((demand) => {
    const eligible = new Set(ctx.employees
      .filter((employee) => checkEligibility(ctx, employee, demand).eligible)
      .map((employee) => employee.id));
    const coverers = working.filter((entry) =>
      entry.date === demand.date && entry.shiftCode === demand.shiftCode && eligible.has(entry.employeeId) &&
      entry.allocations.some((allocation) => allocation.brandId === demand.brandId && allocation.processId === demand.processId));
    return { demand, actual: new Set(coverers.map((entry) => entry.employeeId)).size, eligibleCount: eligible.size };
  });
}

export function summarizeCoverage(coverage: ReturnType<typeof assessCoverage>) {
  const totalDemandUnits = coverage.reduce((sum, { demand }) => sum + demand.required, 0);
  const filledDemandUnits = coverage.reduce((sum, { demand, actual }) => sum + Math.min(actual, demand.required), 0);
  const coveragePct = totalDemandUnits === 0 ? 100 : Math.round((filledDemandUnits / totalDemandUnits) * 10000) / 100;
  return { totalDemandUnits, filledDemandUnits, coveragePct };
}

export function validateRoster(
  ctx: SchedContext,
  entries: EngineEntry[],
  coverage = assessCoverage(ctx, entries),
): ValidationConflict[] {
  const conflicts: ValidationConflict[] = [];
  const empById = new Map(ctx.employees.map((e) => [e.id, e]));
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));
  const brandById = new Map(ctx.brands.map((b) => [b.id, b]));
  const working = entries.filter((e) => e.status === 'working');

  // --- 1. Coverage demands ---
  for (const { demand: d, actual, eligibleCount } of coverage) {
    if (actual >= d.required) continue;

    if (actual === 0 && eligibleCount === 0) {
      conflicts.push({
        conflictId: cid('zeroAvailableStaff', d.date, d.brandId, d.processId, d.shiftCode),
        type: 'zeroAvailableStaff',
        severity: 'blocking',
        date: d.date,
        brandId: d.brandId,
        processId: d.processId,
        shiftCode: d.shiftCode,
        requiredStaffing: d.required,
        actualStaffing: 0,
        message: `No eligible employee available to cover ${brandById.get(d.brandId)?.code ?? ''}/${processById.get(d.processId)?.code ?? ''} on ${d.date} (${d.shiftCode}).`,
        resolution: 'Approve additional staffing, relax a mandatory constraint, or authorize an operational change (e.g., temporary calendar exception).',
        detail: `eligibleCount=0; required=${d.required}`,
      });
    } else if (actual === 0) {
      conflicts.push({
        conflictId: cid('uncoveredCoverage', d.date, d.brandId, d.processId, d.shiftCode),
        type: 'uncoveredCoverage',
        severity: 'blocking',
        date: d.date,
        brandId: d.brandId,
        processId: d.processId,
        shiftCode: d.shiftCode,
        requiredStaffing: d.required,
        actualStaffing: 0,
        message: `Uncovered requirement: ${brandById.get(d.brandId)?.code ?? ''}/${processById.get(d.processId)?.code ?? ''} needs ${d.required} on ${d.date} (${d.shiftCode}); 0 assigned.`,
        resolution: 'Assign a qualified employee or apply a backup recommendation from the conflict center.',
        detail: `eligibleCount=${eligibleCount}; required=${d.required}`,
      });
    } else {
      conflicts.push({
        conflictId: cid('insufficientStaffing', d.date, d.brandId, d.processId, d.shiftCode),
        type: 'insufficientStaffing',
        severity: 'blocking',
        date: d.date,
        brandId: d.brandId,
        processId: d.processId,
        shiftCode: d.shiftCode,
        requiredStaffing: d.required,
        actualStaffing: actual,
        message: `Insufficient staffing for ${brandById.get(d.brandId)?.code ?? ''}/${processById.get(d.processId)?.code ?? ''} on ${d.date} (${d.shiftCode}): ${actual}/${d.required}.`,
        resolution: 'Add another eligible employee for this shift or reduce minimum staffing if operationally acceptable.',
        detail: `eligibleCount=${eligibleCount}`,
      });
    }
  }

  // --- 2. Per-entry hard constraint checks ---
  for (const entry of working) {
    const emp = empById.get(entry.employeeId);
    if (!emp) {
      conflicts.push({
        conflictId: cid('inactiveReference', entry.date, null, null, entry.employeeId),
        type: 'inactiveReference',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        requiredStaffing: 0,
        actualStaffing: 0,
        message: 'Roster entry references a missing employee.',
        resolution: 'Remove or reassign the entry.',
      });
      continue;
    }
    if (emp.status !== 'active') {
      conflicts.push({
        conflictId: cid('inactiveReference', entry.date, null, null, entry.employeeId),
        type: 'inactiveReference',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 0,
        message: `${emp.name} is inactive but scheduled to work on ${entry.date}.`,
        resolution: 'Remove the entry or reactivate the employee.',
      });
    }

    if (isOnApprovedLeave(ctx, entry.employeeId, entry.date)) {
      conflicts.push({
        conflictId: cid('assignedOnLeave', entry.date, null, null, entry.employeeId),
        type: 'assignedOnLeave',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 1,
        message: `${emp.name} is assigned work on ${entry.date} during approved leave.`,
        resolution: 'Remove the assignment or cancel the leave (leave cancellation requires explicit approval).',
      });
    }

    if (isOnApprovedCompOff(ctx, entry.employeeId, entry.date)) {
      conflicts.push({
        conflictId: cid('assignedOnCompOff', entry.date, null, null, entry.employeeId),
        type: 'assignedOnCompOff',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 1,
        message: `${emp.name} is assigned work on ${entry.date} during an approved comp-off.`,
        resolution: 'Remove the assignment or reject/cancel the comp-off.',
      });
    }

    const unav = isUnavailableOn(ctx, entry.employeeId, entry.date);
    if (unav.unavailable) {
      conflicts.push({
        conflictId: cid('availabilityViolation', entry.date, null, null, entry.employeeId),
        type: 'availabilityViolation',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 1,
        message: `${emp.name} is scheduled on ${entry.date} but marked unavailable (${unav.reason}).`,
        resolution: 'Reassign the work or update the availability exception if the situation changed.',
      });
    }

    const mandOff = mandatoryWeeklyOffHit(ctx, emp, entry.date);
    if (mandOff) {
      conflicts.push({
        conflictId: cid('weeklyOffViolation', entry.date, null, null, entry.employeeId),
        type: 'weeklyOffViolation',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 1,
        message: `${emp.name} violates a mandatory weekly-off rule on ${entry.date}.`,
        resolution: 'Reassign the work to another employee or change the weekly-off rule explicitly.',
      });
    }

    if (preferredOffHit(emp, entry.date)) {
      conflicts.push({
        conflictId: cid('preferenceViolation', entry.date, null, null, entry.employeeId),
        type: 'preferenceViolation',
        severity: 'warning',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 1,
        message: `${emp.name} works on their preferred weekly-off day (${entry.date}).`,
        resolution: 'Optional: reassign to protect the preferred off day.',
      });
    }

    const cap = workloadOf(entry);
    if (cap > emp.dailyCapacity + 1e-9) {
      conflicts.push({
        conflictId: cid('capacityExceeded', entry.date, null, null, entry.employeeId),
        type: 'capacityExceeded',
        severity: 'blocking',
        date: entry.date,
        employeeId: entry.employeeId,
        podId: emp.podId,
        requiredStaffing: 0,
        actualStaffing: 1,
        message: `${emp.name} is allocated ${cap.toFixed(2)} workload units on ${entry.date}, exceeding capacity ${emp.dailyCapacity}.`,
        resolution: 'Reduce allocations, raise employee capacity, or split work across employees.',
        detail: `allocations=${entry.allocations.length}`,
      });
    }

    // Per-allocation checks
    const seenBrandProcess = new Set<string>();
    for (const alloc of entry.allocations) {
      const process = processById.get(alloc.processId);
      const brand = brandById.get(alloc.brandId);
      const bpKey = `${alloc.brandId}|${alloc.processId}`;
      if (seenBrandProcess.has(bpKey)) {
        conflicts.push({
          conflictId: cid('insufficientStaffing', entry.date, alloc.brandId, alloc.processId, entry.employeeId),
          type: 'insufficientStaffing',
          severity: 'blocking',
          date: entry.date,
          brandId: alloc.brandId,
          processId: alloc.processId,
          employeeId: entry.employeeId,
          requiredStaffing: 1,
          actualStaffing: 2,
          message: `${emp.name} has duplicate allocations for the same brand-process on ${entry.date} (double-count risk).`,
          resolution: 'Remove the duplicate allocation.',
        });
      }
      seenBrandProcess.add(bpKey);

      if (!brand || brand.status !== 'active' || !process || process.status !== 'active') {
        conflicts.push({
          conflictId: cid('inactiveReference', entry.date, alloc.brandId, alloc.processId, entry.employeeId),
          type: 'inactiveReference',
          severity: 'blocking',
          date: entry.date,
          brandId: alloc.brandId,
          processId: alloc.processId,
          employeeId: entry.employeeId,
          requiredStaffing: 0,
          actualStaffing: 1,
          message: `${emp.name} is assigned to an inactive brand/process on ${entry.date}.`,
          resolution: 'Remove the allocation or reactivate the brand/process.',
        });
        continue;
      }

      // Skills
      const owned = new Set(emp.skillIds);
      const required = process.requiredSkillIds;
      const skillOk =
        required.length === 0 ||
        (process.requireAllSkills
          ? required.every((s) => owned.has(s))
          : required.some((s) => owned.has(s)));
      if (!skillOk) {
        conflicts.push({
          conflictId: cid('invalidSkill', entry.date, alloc.brandId, alloc.processId, entry.employeeId),
          type: 'invalidSkill',
          severity: 'blocking',
          date: entry.date,
          brandId: alloc.brandId,
          processId: alloc.processId,
          employeeId: entry.employeeId,
          podId: emp.podId,
          requiredStaffing: 1,
          actualStaffing: 1,
          message: `${emp.name} lacks the required skill for process ${process.code}.`,
          resolution: 'Assign a qualified employee or add the skill to the employee profile.',
        });
      }

      // Resource assignment
      const hasAssignment = ctx.assignments.some(
        (a) =>
          a.active &&
          a.employeeId === entry.employeeId &&
          a.brandId === alloc.brandId &&
          (a.processId === null || a.processId === alloc.processId) &&
          entry.date >= a.startDate &&
          (!a.endDate || entry.date <= a.endDate)
      );
      if (!hasAssignment) {
        conflicts.push({
          conflictId: cid('invalidAssignment', entry.date, alloc.brandId, alloc.processId, entry.employeeId),
          type: 'invalidAssignment',
          severity: 'blocking',
          date: entry.date,
          brandId: alloc.brandId,
          processId: alloc.processId,
          employeeId: entry.employeeId,
          podId: emp.podId,
          requiredStaffing: 1,
          actualStaffing: 1,
          message: `${emp.name} has no valid resource assignment for ${brand.code}/${process.code} on ${entry.date}.`,
          resolution: 'Create a resource assignment (primary or backup) or reassign the work.',
        });
      } else if (
        brand.podId &&
        brand.podId !== emp.podId &&
        !emp.crossPodEligible
      ) {
        conflicts.push({
          conflictId: cid('invalidAssignment', entry.date, alloc.brandId, alloc.processId, entry.employeeId),
          type: 'invalidAssignment',
          severity: 'blocking',
          date: entry.date,
          brandId: alloc.brandId,
          processId: alloc.processId,
          employeeId: entry.employeeId,
          podId: emp.podId,
          requiredStaffing: 1,
          actualStaffing: 1,
          message: `${emp.name} is assigned cross-pod but is not cross-pod eligible.`,
          resolution: 'Enable cross-pod eligibility or reassign.',
        });
      }
    }
  }

  // --- 3. Overlapping incompatible shifts (same employee, same date, >1 working entry) ---
  const byEmpDate = new Map<string, EngineEntry[]>();
  for (const e of working) {
    const k = `${e.employeeId}|${e.date}`;
    const arr = byEmpDate.get(k) ?? [];
    arr.push(e);
    byEmpDate.set(k, arr);
  }
  const shiftByCode = new Map(ctx.shifts.map((s) => [s.code, s]));
  for (const [key, list] of byEmpDate) {
    if (list.length < 2) continue;
    const [empId, date] = key.split('|');
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = shiftByCode.get(list[i].shiftCode || '');
        const b = shiftByCode.get(list[j].shiftCode || '');
        if (!a || !b) continue;
        const compatible =
          a.code === b.code ||
          a.compatibleWith.includes(b.code) ||
          b.compatibleWith.includes(a.code);
        if (compatible) continue;
        if (shiftsOverlap(a, b)) {
          const emp = empById.get(empId);
          conflicts.push({
            conflictId: cid('overlappingShifts', date, null, null, empId),
            type: 'overlappingShifts',
            severity: 'blocking',
            date,
            employeeId: empId,
            shiftCode: `${a.code}+${b.code}`,
            requiredStaffing: 0,
            actualStaffing: 2,
            message: `${emp?.name ?? empId} has overlapping incompatible shifts (${a.code}, ${b.code}) on ${date}.`,
            resolution: 'Keep one shift and remove the other.',
          });
        }
      }
    }
  }

  // Deduplicate by conflictId (keep first)
  const seen = new Set<string>();
  const deduped: ValidationConflict[] = [];
  for (const c of conflicts) {
    if (seen.has(c.conflictId)) continue;
    seen.add(c.conflictId);
    deduped.push(c);
  }
  deduped.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'blocking' ? -1 : 1;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.conflictId.localeCompare(b.conflictId);
  });
  return deduped;
}
