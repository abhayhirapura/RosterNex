import { describe, expect, it } from 'vitest';
import { generateRoster } from '../../scheduling/engine.js';
import { validateRoster } from '../../scheduling/validation.js';
import {
  asg,
  brand,
  cfg,
  covers,
  emp,
  makeCtx,
  proc,
  workingFor,
} from '../helpers/fixture.js';

describe('generateRoster — month boundaries', () => {
  it('creates one entry per employee per day for 28, 30 and 31-day months', () => {
    for (const [year, month, days] of [
      [2026, 2, 28],
      [2026, 4, 30],
      [2026, 3, 31],
    ] as const) {
      const ctx = makeCtx({ year, month });
      const res = generateRoster(ctx);
      expect(res.entries).toHaveLength(ctx.employees.length * days);
      expect(res.entries.filter((e) => e.date === `${year}-${String(month).padStart(2, '0')}-01`)).toHaveLength(
        ctx.employees.length
      );
    }
  });

  it('handles leap-year February', () => {
    const ctx = makeCtx({ year: 2028, month: 2 });
    const res = generateRoster(ctx);
    const feb29 = res.entries.filter((e) => e.date === '2028-02-29');
    expect(feb29).toHaveLength(ctx.employees.length);
  });
});

describe('generateRoster — coverage and calendars', () => {
  it('covers all demands for a feasible month with 100% coverage', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    expect(res.gaps).toHaveLength(0);
    expect(res.metrics.coveragePct).toBe(100);
    const blocking = validateRoster(ctx, res.entries).filter((c) => c.severity === 'blocking');
    expect(blocking).toEqual([]);
  });

  it('does not require coverage on calendar-C Sundays', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    expect(covers(res.entries, '2026-03-08', 'B2', 'P1')).toBe(0);
    // but calendar-B brand B1 is open on Sunday
    expect(covers(res.entries, '2026-03-08', 'B1', 'P1')).toBe(1);
  });

  it('does not require coverage on public holidays for calendar B/C', () => {
    const ctx = makeCtx({ holidays: [{ date: '2026-03-10', brandId: null, name: 'Holiday' }] });
    const res = generateRoster(ctx);
    expect(covers(res.entries, '2026-03-10', 'B1', 'P1')).toBe(0);
    expect(covers(res.entries, '2026-03-10', 'B3', 'P1')).toBe(1); // 365-day brand
  });

  it('satisfies minimum staffing greater than one', () => {
    const ctx = makeCtx({
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1', defaultMinStaffing: 2 })],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A4', employeeId: 'E3', brandId: 'B1', type: 'backup' }),
        asg({ id: 'A5', employeeId: 'E4', brandId: 'B1', type: 'backup' }),
      ],
    });
    const res = generateRoster(ctx);
    expect(covers(res.entries, '2026-03-09', 'B1', 'P1')).toBe(2);
    expect(res.gaps).toHaveLength(0);
  });

  it('never counts the same employee twice for one demand', () => {
    const ctx = makeCtx({
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1', defaultMinStaffing: 3 })],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A4', employeeId: 'E3', brandId: 'B1', type: 'backup' }),
      ],
    });
    const res = generateRoster(ctx);
    // only 2 eligible -> gap of 1, but distinct coverers max 2
    expect(covers(res.entries, '2026-03-09', 'B1', 'P1')).toBeLessThanOrEqual(2);
    expect(res.gaps.length).toBeGreaterThan(0);
    const blocking = validateRoster(ctx, res.entries).filter((c) => c.severity === 'blocking');
    expect(blocking.some((c) => c.type === 'insufficientStaffing')).toBe(true);
  });
});

describe('generateRoster — hard constraints', () => {
  it('does not schedule employees on approved leave', () => {
    const ctx = makeCtx({
      leaves: [{ employeeId: 'E1', startDate: '2026-03-10', endDate: '2026-03-12', status: 'approved' }],
    });
    const res = generateRoster(ctx);
    for (const date of ['2026-03-10', '2026-03-11', '2026-03-12']) {
      expect(workingFor(res.entries, date, 'E1')).toHaveLength(0);
      const off = res.entries.find((e) => e.date === date && e.employeeId === 'E1');
      expect(off?.status).toBe('leave');
    }
    // backup covers B1 while E1 is away
    expect(covers(res.entries, '2026-03-10', 'B1', 'P1')).toBe(1);
  });

  it('treats approved comp-off as a mandatory constraint', () => {
    const ctx = makeCtx({
      compOffs: [{ employeeId: 'E2', date: '2026-03-16', status: 'approved' }],
    });
    const res = generateRoster(ctx);
    expect(workingFor(res.entries, '2026-03-16', 'E2')).toHaveLength(0);
    const entry = res.entries.find((e) => e.date === '2026-03-16' && e.employeeId === 'E2');
    expect(entry?.status).toBe('compOff');
    expect(covers(res.entries, '2026-03-16', 'B2', 'P1')).toBe(1); // backup E4
  });

  it('does NOT treat pending leave as approved', () => {
    const ctx = makeCtx({
      leaves: [{ employeeId: 'E2', startDate: '2026-03-10', endDate: '2026-03-11', status: 'pending' }],
    });
    const res = generateRoster(ctx);
    const entry = res.entries.find((e) => e.date === '2026-03-10' && e.employeeId === 'E2');
    expect(entry?.status).not.toBe('leave'); // pending leave is never auto-approved
    expect(covers(res.entries, '2026-03-10', 'B2', 'P1')).toBe(1);
    // E2 may still be scheduled (penalised but allowed)
    expect(['working', 'weeklyOff']).toContain(entry?.status);
  });

  it('respects mandatory weekly-off rules (hard)', () => {
    // E2 has mandatory Saturday off
    const ctx = makeCtx({
      weeklyOffRules: [
        { scope: 'employee', employeeId: 'E2', offDay: 'sat', mandatory: true, minRestDaysPerWeek: 1, active: true },
      ],
      // give E2 a dedicated brand open on Saturdays so the rule could bite
      assignments: [asg({ id: 'A2', employeeId: 'E2', brandId: 'B2' })],
    });
    const res = generateRoster(ctx);
    // 2026-03-07 and 2026-03-14 are Saturdays; B2 is calendar C (open Saturday)
    expect(workingFor(res.entries, '2026-03-07', 'E2')).toHaveLength(0);
    expect(workingFor(res.entries, '2026-03-14', 'E2')).toHaveLength(0);
    const violations = validateRoster(ctx, res.entries).filter(
      (c) => c.type === 'weeklyOffViolation'
    );
    expect(violations).toEqual([]);
  });

  it('respects employee availability exceptions (hard)', () => {
    const ctx = makeCtx({
      availability: [
        {
          employeeId: 'E1',
          availableWeekdays: [],
          exceptions: [{ date: '2026-03-11', startDate: '', endDate: '', available: false, reason: 'Unavailable' }],
        },
      ],
    });
    const res = generateRoster(ctx);
    expect(workingFor(res.entries, '2026-03-11', 'E1')).toHaveLength(0);
    const entry = res.entries.find((e) => e.date === '2026-03-11' && e.employeeId === 'E1');
    expect(entry?.status).toBe('unavailable');
  });

  it('enforces skill requirements', () => {
    const ctx = makeCtx({
      processes: [proc({ id: 'P9', requiredSkillIds: ['MISSING'] })],
      configs: [cfg({ id: 'C9', brandId: 'B1', processId: 'P9' })],
      assignments: [asg({ id: 'A9', employeeId: 'E1', brandId: 'B1', processId: 'P9' })],
    });
    const res = generateRoster(ctx);
    expect(res.gaps.length).toBeGreaterThan(0); // nobody has MISSING skill
    const conflicts = validateRoster(ctx, res.entries);
    expect(conflicts.some((c) => c.type === 'zeroAvailableStaff')).toBe(true);
  });

  it('enforces employee daily capacity (workload units)', () => {
    const ctx = makeCtx({
      employees: [
        emp({ id: 'E1', skillIds: ['S1', 'S2', 'QA'], dailyCapacity: 1.0 }),
        emp({ id: 'E2', skillIds: ['S1', 'S2'], crossPodEligible: true }),
      ],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A2', employeeId: 'E2', brandId: 'B1', type: 'backup' }),
      ],
      configs: [
        cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }),
        cfg({ id: 'C2', brandId: 'B1', processId: 'P2' }),
        cfg({ id: 'C3', brandId: 'B1', processId: 'P3' }), // workload 0.5
      ],
    });
    const res = generateRoster(ctx);
    const e1 = workingFor(res.entries, '2026-03-09', 'E1');
    const load = e1.reduce((s, x) => s + x.allocations.reduce((t, a) => t + a.workloadUnits, 0), 0);
    expect(load).toBeLessThanOrEqual(1.0);
    // overflow went to the backup
    const e2 = workingFor(res.entries, '2026-03-09', 'E2');
    expect(e2.length).toBeGreaterThan(0);
    const conflicts = validateRoster(ctx, res.entries).filter((c) => c.severity === 'blocking');
    expect(conflicts).toEqual([]);
  });

  it('prevents incompatible overlapping shifts for the same employee-day', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    const byEmpDate = new Map<string, string[]>();
    for (const e of res.entries.filter((x) => x.status === 'working')) {
      const k = `${e.employeeId}|${e.date}`;
      byEmpDate.set(k, [...(byEmpDate.get(k) ?? []), e.shiftCode!]);
    }
    // GEN + MOR overlap and are incompatible — must never co-occur
    for (const [, shifts] of byEmpDate) {
      if (shifts.includes('GEN')) {
        expect(shifts.includes('MOR')).toBe(false);
      }
    }
  });

  it('supports compatible multi-shift days (GEN + EVE on same employee)', () => {
    const ctx = makeCtx({
      configs: [
        cfg({
          id: 'C1',
          brandId: 'B1',
          processId: 'P1',
          shiftRequirements: [
            { shiftCode: 'GEN', minStaffing: 1 },
            { shiftCode: 'EVE', minStaffing: 1 },
          ],
        }),
      ],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
    });
    const res = generateRoster(ctx);
    const day = workingFor(res.entries, '2026-03-09', 'E1');
    // E1 is the only eligible employee -> works both compatible shifts
    expect(day.map((d) => d.shiftCode).sort()).toEqual(['EVE', 'GEN']);
    const conflicts = validateRoster(ctx, res.entries).filter((c) => c.severity === 'blocking');
    expect(conflicts).toEqual([]);
  });
});

describe('generateRoster — single vs multi resource brands', () => {
  it('single-resource brand uses its dedicated employee when available', () => {
    const ctx = makeCtx({
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
    });
    const res = generateRoster(ctx);
    expect(covers(res.entries, '2026-03-09', 'B1', 'P1')).toBe(1);
    const coverer = res.entries.find(
      (e) =>
        e.date === '2026-03-09' &&
        e.status === 'working' &&
        e.allocations.some((a) => a.brandId === 'B1' && a.processId === 'P1')
    );
    expect(coverer?.employeeId).toBe('E1');
  });

  it('single-resource gap appears when the only resource is on leave and no backup exists', () => {
    const ctx = makeCtx({
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
      leaves: [{ employeeId: 'E1', startDate: '2026-03-10', endDate: '2026-03-10', status: 'approved' }],
    });
    const res = generateRoster(ctx);
    expect(covers(res.entries, '2026-03-10', 'B1', 'P1')).toBe(0);
    expect(res.gaps.some((g) => g.date === '2026-03-10')).toBe(true);
    const conflicts = validateRoster(ctx, res.entries);
    expect(
      conflicts.some(
        (c) => c.severity === 'blocking' && c.date === '2026-03-10' && c.brandId === 'B1'
      )
    ).toBe(true);
  });

  it('multi-resource brand splits processes across employees', () => {
    const ctx = makeCtx({
      employees: [
        emp({ id: 'E1', skillIds: ['S1'] }),
        emp({ id: 'E2', skillIds: ['S2'] }),
      ],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1', processId: 'P1' }),
        asg({ id: 'A2', employeeId: 'E2', brandId: 'B1', processId: 'P2' }),
      ],
      configs: [
        cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }),
        cfg({ id: 'C2', brandId: 'B1', processId: 'P2' }),
      ],
    });
    const res = generateRoster(ctx);
    const p1Cover = res.entries.find(
      (e) => e.date === '2026-03-09' && e.status === 'working' && e.allocations.some((a) => a.processId === 'P1')
    );
    const p2Cover = res.entries.find(
      (e) => e.date === '2026-03-09' && e.status === 'working' && e.allocations.some((a) => a.processId === 'P2')
    );
    expect(p1Cover?.employeeId).toBe('E1');
    expect(p2Cover?.employeeId).toBe('E2');
  });

  it('one employee can carry multiple compatible processes for one brand within capacity', () => {
    const ctx = makeCtx({
      employees: [emp({ id: 'E1', skillIds: ['S1', 'S2', 'QA'], dailyCapacity: 3 })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [
        cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }),
        cfg({ id: 'C2', brandId: 'B1', processId: 'P2' }),
        cfg({ id: 'C3', brandId: 'B1', processId: 'P3' }),
      ],
    });
    const res = generateRoster(ctx);
    const entry = workingFor(res.entries, '2026-03-09', 'E1')[0];
    expect(entry.allocations).toHaveLength(3);
    expect(res.gaps).toHaveLength(0);
  });

  it('supports cross-brand employees covering multiple brands', () => {
    const ctx = makeCtx({
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A2', employeeId: 'E1', brandId: 'B3', type: 'backup' }),
      ],
      configs: [
        cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }),
        cfg({ id: 'C4', brandId: 'B3', processId: 'P1' }),
      ],
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
    });
    const res = generateRoster(ctx);
    expect(covers(res.entries, '2026-03-09', 'B1', 'P1')).toBe(1);
    expect(covers(res.entries, '2026-03-09', 'B3', 'P1')).toBe(1);
  });
});

describe('generateRoster — impossible requirements', () => {
  it('produces an explicitly incomplete roster with gaps, never a false-valid one', () => {
    const ctx = makeCtx({
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1', defaultMinStaffing: 5 })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
    });
    const res = generateRoster(ctx);
    expect(res.gaps.length).toBeGreaterThan(0);
    expect(res.metrics.coveragePct).toBeLessThan(100);
    const blocking = validateRoster(ctx, res.entries).filter((c) => c.severity === 'blocking');
    expect(blocking.length).toBeGreaterThan(0);
    expect(blocking.every((c) => c.message.length > 10)).toBe(true);
  });
});

describe('generateRoster — soft preferences and fairness', () => {
  it('flags preferred weekly-off work as a warning, not an error', () => {
    const ctx = makeCtx({
      employees: [emp({ id: 'E1', skillIds: ['S1'], weeklyOffDay: 'sun' })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B3' })], // 365-day brand: works Sundays
      configs: [cfg({ id: 'C4', brandId: 'B3', processId: 'P1' })],
    });
    const res = generateRoster(ctx);
    const conflicts = validateRoster(ctx, res.entries);
    const prefWarnings = conflicts.filter((c) => c.type === 'preferenceViolation');
    expect(prefWarnings.length).toBeGreaterThan(0);
    expect(prefWarnings.every((c) => c.severity === 'warning')).toBe(true);
    expect(conflicts.filter((c) => c.severity === 'blocking')).toEqual([]);
  });

  it('respects preferred weekly-off when the brand does not need the employee that day', () => {
    const ctx = makeCtx({
      employees: [
        emp({ id: 'E1', skillIds: ['S1'], weeklyOffDay: 'sun' }),
        emp({ id: 'E3', skillIds: ['S1'], crossPodEligible: true }),
      ],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A4', employeeId: 'E3', brandId: 'B1', type: 'backup' }),
      ],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
    });
    const res = generateRoster(ctx);
    const sunday = res.entries.filter((e) => e.date === '2026-03-08' && e.employeeId === 'E1');
    // Sunday off preference may be honoured via backup — either way it is only a soft rule
    if (sunday[0]?.status === 'working') {
      const conflicts = validateRoster(ctx, res.entries);
      expect(conflicts.filter((c) => c.severity === 'blocking')).toEqual([]);
    } else {
      expect(['weeklyOff', 'leave', 'holiday', 'compOff', 'unavailable']).toContain(sunday[0]?.status);
    }
  });

  it('prefers primary assigned employees over backups', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    const coverer = res.entries.find(
      (e) =>
        e.date === '2026-03-09' &&
        e.status === 'working' &&
        e.allocations.some((a) => a.brandId === 'B1' && a.processId === 'P1')
    );
    expect(coverer?.employeeId).toBe('E1'); // primary, not E3/E4 backups
  });
});

describe('generateRoster — locked entries and regeneration', () => {
  it('preserves locked entries during regeneration', () => {
    const ctx = makeCtx();
    const lockedDate = '2026-03-15';
    const res1 = generateRoster(ctx);
    const original = res1.entries.find((e) => e.date === lockedDate && e.employeeId === 'E1')!;
    const locked = { ...original, locked: true, source: 'manual' as const };

    const res2 = generateRoster(ctx, { existingEntries: [locked] });
    const after = res2.entries.find((e) => e.date === lockedDate && e.employeeId === 'E1')!;
    expect(after.locked).toBe(true);
    expect(after.status).toBe(original.status);
    expect(after.allocations).toEqual(original.allocations);
  });

  it('does not reassign work onto an employee with a locked off entry', () => {
    const ctx = makeCtx({
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A4', employeeId: 'E3', brandId: 'B1', type: 'backup' }),
      ],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
      employees: [emp({ id: 'E1', skillIds: ['S1'] }), emp({ id: 'E3', skillIds: ['S1'], crossPodEligible: true })],
    });
    const lockedOff = {
      date: '2026-03-16',
      employeeId: 'E1',
      status: 'weeklyOff' as const,
      shiftCode: null,
      allocations: [],
      locked: true,
      source: 'manual' as const,
    };
    const res = generateRoster(ctx, { existingEntries: [lockedOff] });
    expect(workingFor(res.entries, '2026-03-16', 'E1')).toHaveLength(0);
    // coverage still satisfied by the backup
    expect(covers(res.entries, '2026-03-16', 'B1', 'P1')).toBe(1);
  });
});

describe('generateRoster — determinism', () => {
  it('produces identical results across runs for the same context', () => {
    const ctx = makeCtx();
    const a = generateRoster(ctx);
    const b = generateRoster(ctx);
    expect(a.entries).toEqual(b.entries);
    expect(a.gaps).toEqual(b.gaps);
  });
});
