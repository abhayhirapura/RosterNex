import { buildDemands } from './calendar.js';
import {
  checkEligibility,
  isOnApprovedCompOff,
  isOnApprovedLeave,
  isUnavailableOn,
  preferredOffHit,
} from './eligibility.js';
import { shiftsOverlap, type DateString } from './dateUtils.js';
import type {
  Allocation,
  CoverageDemand,
  EngineEntry,
  EngineGap,
  EngineResult,
  SchedContext,
  SchedEmployee,
  SchedShift,
} from './types.js';

/**
 * Deterministic, constraint-aware roster generation engine.
 *
 * Strategy: greedy assignment with difficulty-ordered demands (hardest first),
 * candidate scoring (primary > backup, fairness, preferences), capacity checks,
 * support for multiple compatible shifts per employee-day, and a bounded repair
 * pass for preferred weekly-off days.
 *
 * Complexity: O(D * E) per pass where D = demand units, E = employees, plus a
 * bounded repair pass. This is a HEURISTIC — it does not guarantee a globally
 * optimal roster, but it is deterministic, explainable, and never violates hard
 * constraints (it reports gaps instead of silently overcommitting).
 */

interface DayState {
  /** Working entries — at most one per shift code. */
  working: EngineEntry[];
  /** Non-working entry (leave/weeklyOff/etc.), at most one. */
  off: EngineEntry | null;
  capacityUsed: number;
  brands: Set<string>;
  processes: Set<string>;
}

interface GlobalState {
  days: Map<string, Map<string, DayState>>;
  load: Map<string, number>;
  workingDays: Map<string, number>;
}

function demandKey(d: Pick<CoverageDemand, 'date' | 'brandId' | 'processId' | 'shiftCode'>): string {
  return `${d.date}|${d.brandId}|${d.processId}|${d.shiftCode}`;
}

function getDay(state: GlobalState, empId: string, date: DateString): DayState {
  let byDate = state.days.get(empId);
  if (!byDate) {
    byDate = new Map();
    state.days.set(empId, byDate);
  }
  let day = byDate.get(date);
  if (!day) {
    day = { working: [], off: null, capacityUsed: 0, brands: new Set(), processes: new Set() };
    byDate.set(date, day);
  }
  return day;
}

function shiftCompatible(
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

function scoreCandidate(
  ctx: SchedContext,
  emp: SchedEmployee,
  demand: CoverageDemand,
  day: DayState,
  state: GlobalState
): number {
  const assignment = checkEligibility(ctx, emp, demand).assignment;
  let score = 0;

  if (assignment?.type === 'primary') score += 100;
  else if (assignment?.type === 'backup') score += 60;
  if (assignment && assignment.processId === demand.processId) score += 20;

  if (emp.preferredShiftPref && emp.preferredShiftPref === demand.shiftCode) score += 15;
  if (emp.preferredBrandIds?.includes(demand.brandId)) score += 10;
  if (emp.avoidBrandIds?.includes(demand.brandId)) score -= 30;

  const brand = ctx.brands.find((b) => b.id === demand.brandId);
  if (brand && brand.podId && brand.podId !== emp.podId) score -= 25;

  const load = state.load.get(emp.id) ?? 0;
  score -= load * 8;

  if (preferredOffHit(emp, demand.date)) score -= 40;

  const pending = ctx.leaves.some(
    (l) =>
      l.employeeId === emp.id &&
      l.status === 'pending' &&
      demand.date >= l.startDate &&
      demand.date <= l.endDate
  );
  if (pending) score -= 50;

  score -= day.brands.size * 5;
  return score;
}

type CanTake =
  | { ok: true; appendTo: EngineEntry | null }
  | { ok: false; reason: string };

function canTake(
  emp: SchedEmployee,
  demand: CoverageDemand,
  day: DayState,
  workload: number,
  shifts: Map<string, SchedShift>
): CanTake {
  if (day.off && day.off.locked) return { ok: false, reason: 'Locked off entry for this date' };

  for (const w of day.working) {
    // Same shift + same brand-process would double-count toward one demand
    if (
      w.shiftCode === demand.shiftCode &&
      w.allocations.some((a) => a.brandId === demand.brandId && a.processId === demand.processId)
    ) {
      return { ok: false, reason: 'already-assigned' };
    }
    if (w.locked) return { ok: false, reason: 'Locked entry cannot be modified' };
    if (!shiftCompatible(w.shiftCode, demand.shiftCode, shifts)) {
      return { ok: false, reason: 'Incompatible shift already assigned' };
    }
  }

  if (day.capacityUsed + workload > emp.dailyCapacity + 1e-9) {
    return { ok: false, reason: 'Capacity exceeded' };
  }
  if (!day.brands.has(demand.brandId) && day.brands.size >= emp.maxBrandsPerDay) {
    return { ok: false, reason: 'Max brands per day reached' };
  }
  if (!day.processes.has(demand.processId) && day.processes.size >= emp.maxProcessesPerDay) {
    return { ok: false, reason: 'Max processes per day reached' };
  }

  const appendTo = day.working.find((w) => w.shiftCode === demand.shiftCode) ?? null;
  return { ok: true, appendTo };
}

function assign(
  day: DayState,
  state: GlobalState,
  empId: string,
  date: DateString,
  demand: CoverageDemand,
  alloc: Allocation,
  appendTo: EngineEntry | null
): void {
  // An off entry (unlocked) is replaced by working status
  if (day.off && !day.off.locked) day.off = null;

  if (appendTo) {
    appendTo.allocations.push(alloc);
  } else {
    day.working.push({
      date,
      employeeId: empId,
      status: 'working',
      shiftCode: demand.shiftCode,
      allocations: [alloc],
      locked: false,
      source: 'generated',
    });
  }
  day.capacityUsed += alloc.workloadUnits;
  day.brands.add(alloc.brandId);
  day.processes.add(alloc.processId);
  state.load.set(empId, (state.load.get(empId) ?? 0) + alloc.workloadUnits);
}

function fillNonWorkingStatuses(ctx: SchedContext, state: GlobalState): void {
  const globalHolidayDates = new Set(
    ctx.holidays.filter((h) => h.brandId === null).map((h) => h.date)
  );
  for (const emp of ctx.employees) {
    for (const date of ctx.dates) {
      const day = getDay(state, emp.id, date);
      if (day.working.length > 0) continue;
      if (day.off && day.off.locked) continue;

      let status: EngineEntry['status'] = 'weeklyOff';
      if (isOnApprovedLeave(ctx, emp.id, date)) status = 'leave';
      else if (isOnApprovedCompOff(ctx, emp.id, date)) status = 'compOff';
      else if (isUnavailableOn(ctx, emp.id, date).unavailable) status = 'unavailable';
      else if (globalHolidayDates.has(date)) status = 'holiday';

      day.off = {
        date,
        employeeId: emp.id,
        status,
        shiftCode: null,
        allocations: [],
        locked: false,
        source: 'generated',
      };
    }
  }
}

/**
 * Bounded repair pass: try to free preferred weekly-off days when another
 * eligible employee can absorb the workload without breaking hard constraints.
 */
function repairPreferredOffDays(
  ctx: SchedContext,
  state: GlobalState,
  demandsByKey: Map<string, CoverageDemand>,
  shifts: Map<string, SchedShift>
): number {
  let repairs = 0;
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));
  const candidates = [...ctx.employees].sort((a, b) => a.code.localeCompare(b.code));

  for (const emp of candidates) {
    for (const date of ctx.dates) {
      if (!preferredOffHit(emp, date)) continue;
      const day = getDay(state, emp.id, date);
      if (day.working.length === 0) continue;
      if (day.working.some((w) => w.locked)) continue;

      let movedAny = false;
      const survivors: EngineEntry[] = [];

      for (const entry of day.working) {
        const remaining: Allocation[] = [];
        for (const alloc of entry.allocations) {
          const process = processById.get(alloc.processId);
          if (!process) {
            remaining.push(alloc);
            continue;
          }
          const demand: CoverageDemand = {
            date,
            brandId: alloc.brandId,
            processId: alloc.processId,
            shiftCode: entry.shiftCode || process.defaultShift,
            required: 1,
            difficulty: 0,
          };
          const base = demandsByKey.get(demandKey(demand)) ?? demand;

          let moved = false;
          for (const alt of candidates) {
            if (alt.id === emp.id) continue;
            if (!checkEligibility(ctx, alt, base).eligible) continue;
            const altDay = getDay(state, alt.id, date);
            const can = canTake(alt, base, altDay, alloc.workloadUnits, shifts);
            if (!can.ok) continue;
            assign(altDay, state, alt.id, date, base, { ...alloc }, can.appendTo);
            moved = true;
            break;
          }
          if (moved) movedAny = true;
          else remaining.push(alloc);
        }
        if (remaining.length > 0) {
          entry.allocations = remaining;
          survivors.push(entry);
        }
      }

      if (movedAny) {
        // rebuild day state from surviving entries
        const oldWorking = day.working;
        day.working = survivors;
        day.capacityUsed = 0;
        day.brands.clear();
        day.processes.clear();
        // remove load of removed allocations
        for (const entry of oldWorking) {
          if (survivors.includes(entry)) {
            for (const a of entry.allocations) {
              day.capacityUsed += a.workloadUnits;
              day.brands.add(a.brandId);
              day.processes.add(a.processId);
            }
          } else {
            for (const a of entry.allocations) {
              state.load.set(emp.id, (state.load.get(emp.id) ?? 0) - a.workloadUnits);
            }
          }
        }
        if (day.working.length === 0) {
          day.off = {
            date,
            employeeId: emp.id,
            status: 'weeklyOff',
            shiftCode: null,
            allocations: [],
            locked: false,
            source: 'repair',
          };
        }
        repairs++;
      }
    }
  }
  return repairs;
}

function recountFairness(state: GlobalState): void {
  state.load.clear();
  state.workingDays.clear();
  for (const [, byDate] of state.days) {
    for (const [, day] of byDate) {
      for (const entry of day.working) {
        for (const a of entry.allocations) {
          state.load.set(entry.employeeId, (state.load.get(entry.employeeId) ?? 0) + a.workloadUnits);
        }
        state.workingDays.set(entry.employeeId, (state.workingDays.get(entry.employeeId) ?? 0) + 1);
      }
    }
  }
}

export interface GenerateOptions {
  /** Existing locked entries to preserve during regeneration. */
  existingEntries?: EngineEntry[];
  skipRepair?: boolean;
}

export function generateRoster(ctx: SchedContext, options: GenerateOptions = {}): EngineResult {
  const started = Date.now();
  const shifts = new Map(ctx.shifts.map((s) => [s.code, s]));
  const state: GlobalState = { days: new Map(), load: new Map(), workingDays: new Map() };

  // 1. Preserve locked entries
  const preserved = options.existingEntries ?? [];
  for (const e of preserved) {
    if (!e.locked) continue;
    const day = getDay(state, e.employeeId, e.date);
    const copy: EngineEntry = { ...e, allocations: [...e.allocations] };
    if (e.status === 'working') {
      day.working.push(copy);
      day.capacityUsed += e.allocations.reduce((s, a) => s + a.workloadUnits, 0);
      for (const a of e.allocations) {
        day.brands.add(a.brandId);
        day.processes.add(a.processId);
      }
    } else {
      day.off = copy;
    }
  }
  recountFairness(state);

  // 2. Demands + difficulty
  const demands = buildDemands(ctx);
  for (const d of demands) {
    d.difficulty = ctx.employees.filter((e) => checkEligibility(ctx, e, d).eligible).length;
  }

  const filled = new Map<string, number>();
  for (const e of preserved) {
    if (e.status !== 'working' || e.shiftCode == null) continue;
    for (const a of e.allocations) {
      const key = `${e.date}|${a.brandId}|${a.processId}|${e.shiftCode}`;
      filled.set(key, (filled.get(key) ?? 0) + 1);
    }
  }

  const demandsByKey = new Map<string, CoverageDemand>();
  for (const d of demands) {
    const k = demandKey(d);
    if (!demandsByKey.has(k)) demandsByKey.set(k, d);
  }

  const sorted = [...demands].sort((a, b) => {
    if (a.difficulty !== b.difficulty) return a.difficulty - b.difficulty;
    if (a.required !== b.required) return b.required - a.required;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.brandId !== b.brandId) return a.brandId.localeCompare(b.brandId);
    if (a.processId !== b.processId) return a.processId.localeCompare(b.processId);
    return a.shiftCode.localeCompare(b.shiftCode);
  });

  const gaps: EngineGap[] = [];
  let assignmentsMade = 0;
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));

  // 3. Greedy assignment
  for (const demand of sorted) {
    const process = processById.get(demand.processId);
    const workload = process?.workloadUnits ?? 1;
    const key = demandKey(demand);
    let have = filled.get(key) ?? 0;

    while (have < demand.required) {
      const eligible = ctx.employees.filter((e) => {
        if (!checkEligibility(ctx, e, demand).eligible) return false;
        const day = getDay(state, e.id, demand.date);
        return canTake(e, demand, day, workload, shifts).ok;
      });

      if (eligible.length === 0) break;

      eligible.sort((a, b) => {
        const sa = scoreCandidate(ctx, a, demand, getDay(state, a.id, demand.date), state);
        const sb = scoreCandidate(ctx, b, demand, getDay(state, b.id, demand.date), state);
        if (sa !== sb) return sb - sa;
        return a.code.localeCompare(b.code);
      });

      const chosen = eligible[0];
      const day = getDay(state, chosen.id, demand.date);
      const can = canTake(chosen, demand, day, workload, shifts);
      if (!can.ok) break;

      const assignment = checkEligibility(ctx, chosen, demand).assignment;
      const alloc: Allocation = {
        brandId: demand.brandId,
        processId: demand.processId,
        workloadUnits: workload,
        asBackup: assignment?.type === 'backup',
      };
      assign(day, state, chosen.id, demand.date, demand, alloc, can.appendTo);

      filled.set(key, have + 1);
      have += 1;
      assignmentsMade++;
    }

    if (have < demand.required) {
      gaps.push({
        date: demand.date,
        brandId: demand.brandId,
        processId: demand.processId,
        shiftCode: demand.shiftCode,
        required: demand.required,
        actual: have,
        eligibleCount: demand.difficulty,
      });
    }
  }

  // 4. Non-working statuses
  fillNonWorkingStatuses(ctx, state);

  // 5. Bounded repair for preferred weekly-off days
  let repairPasses = 0;
  if (!options.skipRepair) {
    repairPasses = repairPreferredOffDays(ctx, state, demandsByKey, shifts);
    recountFairness(state);
  }

  // 6. Flatten (deterministic order)
  const entries: EngineEntry[] = [];
  const employeesSorted = [...ctx.employees].sort((a, b) => a.code.localeCompare(b.code));
  for (const emp of employeesSorted) {
    for (const date of ctx.dates) {
      const day = state.days.get(emp.id)?.get(date);
      if (!day) continue;
      for (const w of day.working) {
        entries.push({ ...w, date, employeeId: emp.id, allocations: [...w.allocations] });
      }
      if (day.off && day.working.length === 0) {
        entries.push({ ...day.off, date, employeeId: emp.id, allocations: [] });
      }
    }
  }

  // 7. Metrics
  const totalDemandUnits = demands.reduce((s, d) => s + d.required, 0);
  let filledDemandUnits = 0;
  for (const d of demands) {
    const have = filled.get(demandKey(d)) ?? 0;
    filledDemandUnits += Math.min(have, d.required);
  }
  const coveragePct = totalDemandUnits === 0 ? 100 : (filledDemandUnits / totalDemandUnits) * 100;

  return {
    entries,
    gaps,
    metrics: {
      totalDemandUnits,
      filledDemandUnits,
      coveragePct: Math.round(coveragePct * 100) / 100,
      generationMs: Date.now() - started,
      demandsEvaluated: demands.length,
      assignmentsMade,
      repairPasses,
    },
  };
}
