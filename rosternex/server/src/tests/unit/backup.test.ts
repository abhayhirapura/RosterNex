import { describe, expect, it } from 'vitest';
import { recommendBackups } from '../../scheduling/backup.js';
import { generateRoster } from '../../scheduling/engine.js';
import { asg, cfg, emp, makeCtx } from '../helpers/fixture.js';

describe('recommendBackups', () => {
  it('recommends only eligible, available, qualified employees', () => {
    const ctx = makeCtx();
    const res = generateRoster(ctx);
    const demand = {
      date: '2026-03-10',
      brandId: 'B1',
      processId: 'P1',
      shiftCode: 'GEN',
      required: 1,
      difficulty: 0,
    };
    const candidates = recommendBackups(ctx, demand, res.entries);
    expect(candidates.length).toBeGreaterThan(0);
    // E1 already covers -> excluded; E3/E4 are backups -> included
    const ids = candidates.map((c) => c.employeeId);
    expect(ids).not.toContain('E1');
    expect(ids).toContain('E3');
    for (const c of candidates) {
      expect(c.reasons.length).toBeGreaterThan(0);
      expect(Number.isFinite(c.score)).toBe(true);
    }
    // ranked descending
    const scores = candidates.map((c) => c.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('excludes backups on incompatible shifts or at their daily brand limit', () => {
    const ctx = makeCtx();
    const date = '2026-03-10';
    const demand = { date, brandId: 'B1', processId: 'P1', shiftCode: 'GEN', required: 1, difficulty: 0 };
    const blocked = ctx.employees.find((employee) => employee.id === 'E4')!;
    blocked.maxBrandsPerDay = 1;
    const entry = {
      date, employeeId: 'E3', status: 'working' as const, shiftCode: 'MOR',
      allocations: [{ brandId: 'B3', processId: 'P1', workloadUnits: 1, asBackup: false }],
      locked: false, source: 'generated' as const,
    };
    const candidates = recommendBackups(ctx, demand, [entry, { ...entry, employeeId: 'E4', shiftCode: 'GEN' }]);
    expect(candidates.map((candidate) => candidate.employeeId)).toEqual(['E1']);
  });

  it('excludes employees on approved leave', () => {
    const ctx = makeCtx({
      leaves: [{ employeeId: 'E3', startDate: '2026-03-10', endDate: '2026-03-10', status: 'approved' }],
    });
    const res = generateRoster(ctx);
    const candidates = recommendBackups(
      ctx,
      { date: '2026-03-10', brandId: 'B1', processId: 'P1', shiftCode: 'GEN', required: 1, difficulty: 0 },
      res.entries
    );
    expect(candidates.map((c) => c.employeeId)).not.toContain('E3');
    expect(candidates.map((c) => c.employeeId)).toContain('E4');
  });

  it('excludes employees without the required skill', () => {
    const ctx = makeCtx({
      processes: [
        { id: 'PZ', code: 'PZ', name: 'PZ', requiredSkillIds: ['SPECIALIST'], requireAllSkills: false, defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 1, status: 'active' },
      ],
      configs: [cfg({ id: 'CZ', brandId: 'B1', processId: 'PZ' })],
      employees: [
        emp({ id: 'E1', skillIds: ['SPECIALIST'] }),
        emp({ id: 'E2', skillIds: ['S1'] }),
        emp({ id: 'E3', skillIds: ['S1'], crossPodEligible: true }),
      ],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1', processId: 'PZ' }),
        asg({ id: 'A2', employeeId: 'E2', brandId: 'B1', processId: 'PZ', type: 'backup' }),
        asg({ id: 'A3', employeeId: 'E3', brandId: 'B1', processId: 'PZ', type: 'backup' }),
      ],
    });
    const candidates = recommendBackups(
      ctx,
      { date: '2026-03-09', brandId: 'B1', processId: 'PZ', shiftCode: 'GEN', required: 1, difficulty: 0 },
      []
    );
    const ids = candidates.map((c) => c.employeeId);
    expect(ids).toContain('E1');
    expect(ids).not.toContain('E2'); // no SPECIALIST skill
    expect(ids).not.toContain('E3');
  });

  it('excludes employees who are already at capacity today', () => {
    const ctx = makeCtx({
      employees: [
        emp({ id: 'E1', skillIds: ['S1'], dailyCapacity: 3 }),
        emp({ id: 'E3', skillIds: ['S1'], crossPodEligible: true, dailyCapacity: 1 }),
      ],
      assignments: [
        asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' }),
        asg({ id: 'A3', employeeId: 'E3', brandId: 'B1', type: 'backup' }),
        asg({ id: 'A4', employeeId: 'E3', brandId: 'B3', type: 'backup' }),
      ],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' }), cfg({ id: 'C4', brandId: 'B3', processId: 'P1' })],
    });
    // E3 already fully loaded on 2026-03-09 (capacity 1, both brands need coverage)
    const entries = [
      {
        date: '2026-03-09',
        employeeId: 'E3',
        status: 'working' as const,
        shiftCode: 'GEN',
        allocations: [{ brandId: 'B3', processId: 'P1', workloadUnits: 1, asBackup: false }],
        locked: false,
        source: 'generated' as const,
      },
    ];
    const candidates = recommendBackups(
      ctx,
      { date: '2026-03-09', brandId: 'B1', processId: 'P1', shiftCode: 'GEN', required: 1, difficulty: 0 },
      entries
    );
    expect(candidates.map((c) => c.employeeId)).not.toContain('E3');
    expect(candidates.map((c) => c.employeeId)).toContain('E1');
  });

  it('returns an empty list when no valid backup exists', () => {
    const ctx = makeCtx({
      employees: [emp({ id: 'E1', skillIds: ['S1'] })],
      assignments: [asg({ id: 'A1', employeeId: 'E1', brandId: 'B1' })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
      leaves: [{ employeeId: 'E1', startDate: '2026-03-10', endDate: '2026-03-10', status: 'approved' }],
    });
    const candidates = recommendBackups(
      ctx,
      { date: '2026-03-10', brandId: 'B1', processId: 'P1', shiftCode: 'GEN', required: 1, difficulty: 0 },
      []
    );
    expect(candidates).toEqual([]);
  });

  it('prefers primary assigned resources and same-pod employees', () => {
    const ctx = makeCtx();
    const candidates = recommendBackups(
      ctx,
      { date: '2026-03-11', brandId: 'B1', processId: 'P1', shiftCode: 'GEN', required: 1, difficulty: 0 },
      []
    );
    // E3 is a designated backup (higher than random); no primary is free (E1 is primary but
    // without an existing entry E1 would rank first)
    expect(candidates[0].employeeId).toBe('E1');
    expect(candidates[0].reasons.join(' ')).toMatch(/Primary assigned resource/);
  });
});
