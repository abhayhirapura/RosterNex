import { checkEligibility, findAssignment, isOnApprovedLeave, isOnApprovedCompOff, isUnavailableOn, mandatoryWeeklyOffHit, preferredOffHit, shiftCompatible } from './eligibility.js';
import type { BackupCandidate, CoverageDemand, EngineEntry, SchedContext } from './types.js';

/**
 * Explainable backup recommendation engine.
 * Ranks employees who can legally cover a gap and explains why each is suitable.
 * Unavailable, unqualified or overloaded employees are never recommended.
 */
export function recommendBackups(
  ctx: SchedContext,
  demand: CoverageDemand,
  entries: EngineEntry[],
  limit = 5
): BackupCandidate[] {
  const process = ctx.processes.find((p) => p.id === demand.processId);
  const brand = ctx.brands.find((b) => b.id === demand.brandId);
  const shifts = new Map(ctx.shifts.map((shift) => [shift.code, shift]));
  if (!process || !brand || !shifts.has(demand.shiftCode)) return [];

  const dayEntries = entries.filter(
    (e) => e.date === demand.date && e.status === 'working'
  );
  const loadByEmp = new Map<string, number>();
  for (const e of dayEntries) {
    const w = e.allocations.reduce((s, a) => s + a.workloadUnits, 0);
    loadByEmp.set(e.employeeId, (loadByEmp.get(e.employeeId) ?? 0) + w);
  }
  const monthLoad = new Map<string, number>();
  for (const e of entries) {
    if (e.status !== 'working') continue;
    const w = e.allocations.reduce((s, a) => s + a.workloadUnits, 0);
    monthLoad.set(e.employeeId, (monthLoad.get(e.employeeId) ?? 0) + w);
  }

  const lockedEmployees = new Set(entries.filter((entry) => entry.date === demand.date && entry.locked)
    .map((entry) => entry.employeeId));
  const candidates: BackupCandidate[] = [];

  for (const emp of ctx.employees) {
    const elig = checkEligibility(ctx, emp, demand);
    if (!elig.eligible) continue;

    if (lockedEmployees.has(emp.id)) continue;
    const workingToday = dayEntries.filter((entry) => entry.employeeId === emp.id);
    if (workingToday.some((entry) => !shiftCompatible(entry.shiftCode, demand.shiftCode, shifts))) continue;
    const allocations = workingToday.flatMap((entry) => entry.allocations);
    const brands = new Set(allocations.map((allocation) => allocation.brandId));
    const processes = new Set(allocations.map((allocation) => allocation.processId));
    if (!brands.has(demand.brandId) && brands.size >= emp.maxBrandsPerDay) continue;
    if (!processes.has(demand.processId) && processes.size >= emp.maxProcessesPerDay) continue;

    const used = loadByEmp.get(emp.id) ?? 0;
    if (used + process.workloadUnits > emp.dailyCapacity + 1e-9) continue; // overloaded today

    // Must not already cover this exact demand
    const alreadyCovers = workingToday.some(
      (e) =>
        e.shiftCode === demand.shiftCode &&
        e.allocations.some((a) => a.brandId === demand.brandId && a.processId === demand.processId)
    );
    if (alreadyCovers) continue;

    const assignment = findAssignment(ctx, emp.id, demand.brandId, demand.processId, demand.date);
    const reasons: string[] = [];
    let score = 0;

    if (assignment?.type === 'primary') {
      score += 100;
      reasons.push('Primary assigned resource for this brand');
    } else if (assignment?.type === 'backup') {
      score += 80;
      reasons.push('Designated backup resource for this brand');
    }

    if (assignment?.processId === demand.processId) {
      score += 20;
      reasons.push('Process-specific assignment');
    }

    // Brand familiarity (any assignment to brand)
    const familiar = ctx.assignments.some(
      (a) => a.active && a.employeeId === emp.id && a.brandId === demand.brandId
    );
    if (familiar) {
      score += 15;
      reasons.push('Has prior brand familiarity');
    }

    if (emp.skillIds.some((s) => process.requiredSkillIds.includes(s))) {
      score += 25;
      reasons.push('Holds required process skill');
    }

    if (emp.podId === brand.podId) {
      score += 20;
      reasons.push('Same pod as the brand');
    } else if (emp.crossPodEligible) {
      score += 5;
      reasons.push('Cross-pod eligible');
    }

    const remaining = emp.dailyCapacity - used;
    score += Math.round(remaining * 10);
    reasons.push(`${remaining.toFixed(2)} workload capacity remaining today`);

    if (emp.preferredShiftPref === demand.shiftCode) {
      score += 10;
      reasons.push('Preferred shift matches');
    }

    if (!preferredOffHit(emp, demand.date)) {
      score += 10;
      reasons.push('Not on preferred weekly-off day');
    }

    const month = monthLoad.get(emp.id) ?? 0;
    score -= Math.round(month * 4);
    if (month > 0) reasons.push(`Month-to-date load ${month.toFixed(1)} units (fairness considered)`);

    // Explicitly verify hard constraints (defence in depth)
    if (isOnApprovedLeave(ctx, emp.id, demand.date)) continue;
    if (isOnApprovedCompOff(ctx, emp.id, demand.date)) continue;
    if (isUnavailableOn(ctx, emp.id, demand.date).unavailable) continue;
    if (mandatoryWeeklyOffHit(ctx, emp, demand.date)) continue;

    candidates.push({ employeeId: emp.id, score, reasons });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.employeeId.localeCompare(b.employeeId);
  });

  return candidates.slice(0, limit);
}
