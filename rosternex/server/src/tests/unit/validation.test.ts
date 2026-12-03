import { describe, expect, it } from 'vitest';
import { validateRoster } from '../../scheduling/validation.js';
import { generateRoster } from '../../scheduling/engine.js';
import { asg, cfg, emp, makeCtx } from '../helpers/fixture.js';

describe('validateRoster', () => {
  it('returns no blocking conflicts for a freshly generated feasible roster', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    const conflicts = validateRoster(ctx, res.entries);
    expect(conflicts.filter((c) => c.severity === 'blocking')).toEqual([]);
  });

  it('detects uncovered coverage on a manual edit that removes allocations', () => {
    const ctx = makeCtx({
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
    });
    const res = generateRoster(ctx);
    const edited = res.entries.map((e) =>
      e.date === '2026-03-20' && e.employeeId === 'E1'
        ? { ...e, status: 'weeklyOff' as const, shiftCode: null, allocations: [] }
        : e
    );
    const conflicts = validateRoster(ctx, edited);
    const gap = conflicts.find((c) => c.date === '2026-03-20' && c.type === 'uncoveredCoverage');
    expect(gap).toBeDefined();
    expect(gap?.severity).toBe('blocking');
    expect(gap?.requiredStaffing).toBe(1);
    expect(gap?.actualStaffing).toBe(0);
    expect(gap?.resolution.length).toBeGreaterThan(10);
  });

  it('detects assignment during approved leave', () => {
    const ctx = makeCtx({
      leaves: [{ employeeId: 'E1', startDate: '2026-03-10', endDate: '2026-03-10', status: 'approved' }],
    });
    const res = generateRoster(ctx);
    // simulate a bad manual edit: force E1 to work on leave day
    const edited = res.entries.map((e) =>
      e.date === '2026-03-10' && e.employeeId === 'E1'
        ? {
            ...e,
            status: 'working' as const,
            shiftCode: 'GEN',
            allocations: [{ brandId: 'B1', processId: 'P1', workloadUnits: 1, asBackup: false }],
          }
        : e
    );
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'assignedOnLeave' && c.date === '2026-03-10')).toBe(true);
  });

  it('does not count a scheduled employee on approved leave toward staffing', () => {
    const ctx = makeCtx({
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
    });
    const date = '2026-03-20';
    const scheduled = generateRoster(ctx).entries;
    ctx.leaves.push({ employeeId: 'E1', startDate: date, endDate: date, status: 'approved' });
    const conflicts = validateRoster(ctx, scheduled);
    expect(conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ date, type: 'assignedOnLeave' }),
      expect.objectContaining({ date, type: 'zeroAvailableStaff', brandId: 'B1', actualStaffing: 0 }),
    ]));
  });

  it('detects assignment during approved comp-off', () => {
    const ctx = makeCtx({
      compOffs: [{ employeeId: 'E2', date: '2026-03-12', status: 'approved' }],
    });
    const res = generateRoster(ctx);
    const edited = res.entries.map((e) =>
      e.date === '2026-03-12' && e.employeeId === 'E2'
        ? {
            ...e,
            status: 'working' as const,
            shiftCode: 'GEN',
            allocations: [{ brandId: 'B2', processId: 'P1', workloadUnits: 1, asBackup: false }],
          }
        : e
    );
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'assignedOnCompOff')).toBe(true);
  });

  it('detects overlapping incompatible shifts from manual edits', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    const base = res.entries.find((e) => e.date === '2026-03-09' && e.employeeId === 'E1' && e.status === 'working')!;
    const clash = {
      ...base,
      shiftCode: 'MOR', // overlaps GEN 09-18 with 06-15
      allocations: [{ brandId: 'B3', processId: 'P1', workloadUnits: 1, asBackup: false }],
    };
    const conflicts = validateRoster(ctx, [...res.entries, clash]);
    expect(conflicts.some((c) => c.type === 'overlappingShifts')).toBe(true);
  });

  it('detects capacity exceeded from manual over-allocation', () => {
    const ctx = makeCtx({
      employees: [emp({ id: 'E1', skillIds: ['S1', 'S2'], dailyCapacity: 1.0 })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [
        cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }),
        cfg({ id: 'C2', brandId: 'B1', processId: 'P2' }),
      ],
    });
    const res = generateRoster(ctx);
    const edited = res.entries.map((e) =>
      e.date === '2026-03-09' && e.employeeId === 'E1'
        ? {
            ...e,
            status: 'working' as const,
            shiftCode: 'GEN',
            allocations: [
              { brandId: 'B1', processId: 'P1', workloadUnits: 1, asBackup: false },
              { brandId: 'B1', processId: 'P2', workloadUnits: 1, asBackup: false },
            ],
          }
        : e
    );
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'capacityExceeded')).toBe(true);
  });

  it('detects invalid skill assignment', () => {
    const ctx = makeCtx({
      processes: [
        { id: 'PX', code: 'PX', name: 'PX', requiredSkillIds: ['NOPE'], requireAllSkills: false, defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 1, status: 'active' },
      ],
      configs: [cfg({ id: 'CX', brandId: 'B1', processId: 'PX' })],
      assignments: [asg({ id: 'AX', employeeId: 'E1', brandId: 'B1', processId: 'PX' })],
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
    });
    const res = generateRoster(ctx);
    // force an assignment despite missing skill (simulating a bad manual edit)
    const edited = res.entries.map((e) =>
      e.date === '2026-03-09' && e.employeeId === 'E1' && e.status !== 'working'
        ? {
            ...e,
            status: 'working' as const,
            shiftCode: 'GEN',
            allocations: [{ brandId: 'B1', processId: 'PX', workloadUnits: 1, asBackup: false }],
          }
        : e
    );
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'invalidSkill')).toBe(true);
  });

  it('detects assignment without a resource assignment record', () => {
    const ctx = makeCtx({
      assignments: [], // nobody assigned anywhere
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
    });
    const edited = [
      {
        date: '2026-03-09',
        employeeId: 'E1',
        status: 'working' as const,
        shiftCode: 'GEN',
        allocations: [{ brandId: 'B1', processId: 'P1', workloadUnits: 1, asBackup: false }],
        locked: false,
        source: 'manual' as const,
      },
    ];
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'invalidAssignment')).toBe(true);
  });

  it('detects mandatory weekly-off violations', () => {
    const ctx = makeCtx({
      weeklyOffRules: [
        { scope: 'employee', employeeId: 'E1', offDay: 'sun', mandatory: true, minRestDaysPerWeek: 1, active: true },
      ],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B3' })], // 365-day brand
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
      configs: [cfg({ id: 'C4', brandId: 'B3', processId: 'P1' })],
    });
    const edited = [
      {
        date: '2026-03-08', // Sunday
        employeeId: 'E1',
        status: 'working' as const,
        shiftCode: 'GEN',
        allocations: [{ brandId: 'B3', processId: 'P1', workloadUnits: 1, asBackup: false }],
        locked: false,
        source: 'manual' as const,
      },
    ];
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'weeklyOffViolation' && c.severity === 'blocking')).toBe(true);
  });

  it('separates blocking errors from preference warnings', () => {
    const ctx = makeCtx({
      employees: [emp({ id: 'E1', skillIds: ['S1'], weeklyOffDay: 'sun' })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B3' })],
      configs: [cfg({ id: 'C4', brandId: 'B3', processId: 'P1' })],
    });
    const res = generateRoster(ctx);
    const edited = res.entries.map((e) =>
      e.date === '2026-03-08' && e.employeeId === 'E1'
        ? {
            ...e,
            status: 'working' as const,
            shiftCode: 'GEN',
            allocations: [{ brandId: 'B3', processId: 'P1', workloadUnits: 1, asBackup: false }],
          }
        : e.status === 'working' && e.employeeId === 'E1' && e.date === '2026-03-08'
          ? e
          : e
    );
    const conflicts = validateRoster(ctx, edited);
    const pref = conflicts.find((c) => c.type === 'preferenceViolation');
    expect(pref?.severity).toBe('warning');
    expect(conflicts.filter((c) => c.severity === 'blocking')).toEqual([]);
  });

  it('flags inactive employee references', () => {
    const ctx = makeCtx({
      employees: [emp({ id: 'E1', skillIds: ['S1'], status: 'inactive' })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
    });
    const edited = [
      {
        date: '2026-03-09',
        employeeId: 'E1',
        status: 'working' as const,
        shiftCode: 'GEN',
        allocations: [{ brandId: 'B1', processId: 'P1', workloadUnits: 1, asBackup: false }],
        locked: false,
        source: 'manual' as const,
      },
    ];
    const conflicts = validateRoster(ctx, edited);
    expect(conflicts.some((c) => c.type === 'inactiveReference')).toBe(true);
  });

  it('every conflict carries id, message and resolution', () => {
    const ctx = makeCtx({
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1', defaultMinStaffing: 4 })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
    });
    const res = generateRoster(ctx);
    const conflicts = validateRoster(ctx, res.entries);
    expect(conflicts.length).toBeGreaterThan(0);
    for (const c of conflicts) {
      expect(c.conflictId).toBeTruthy();
      expect(c.message).toBeTruthy();
      expect(c.resolution).toBeTruthy();
      expect(['blocking', 'warning']).toContain(c.severity);
      expect(c.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
