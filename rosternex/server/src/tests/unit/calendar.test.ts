import { describe, expect, it } from 'vitest';
import { buildDemands, resolveMinStaffing, resolveOpen } from '../../scheduling/calendar.js';
import { makeCtx, cfg, brand, proc } from '../helpers/fixture.js';

describe('operating calendars', () => {
  const ctx = makeCtx();

  it('calendar A works on Sundays and public holidays', () => {
    const b = ctx.brands.find((x) => x.id === 'B3')!;
    const c = ctx.configs.find((x) => x.brandId === 'B3')!;
    // 2026-03-08 is a Sunday; 2026-03-25 is a seeded holiday? use explicit holiday
    const withHoliday = { ...ctx, holidays: [{ date: '2026-03-10', brandId: null, name: 'Test Day' }] };
    expect(resolveOpen(withHoliday, b, c, '2026-03-08').open).toBe(true); // Sunday
    expect(resolveOpen(withHoliday, b, c, '2026-03-10').open).toBe(true); // holiday
  });

  it('calendar B works Sundays but closes on public holidays', () => {
    const b = ctx.brands.find((x) => x.id === 'B1')!;
    const c = ctx.configs.find((x) => x.brandId === 'B1')!;
    const withHoliday = { ...ctx, holidays: [{ date: '2026-03-10', brandId: null, name: 'Test Day' }] };
    expect(resolveOpen(withHoliday, b, c, '2026-03-08').open).toBe(true); // Sunday open
    expect(resolveOpen(withHoliday, b, c, '2026-03-10').open).toBe(false); // holiday closed
    expect(resolveOpen(withHoliday, b, c, '2026-03-11').open).toBe(true); // normal day
  });

  it('calendar B closes when a public holiday falls on Sunday', () => {
    const b = ctx.brands.find((brand) => brand.id === 'B1')!;
    const c = ctx.configs.find((config) => config.brandId === 'B1')!;
    const date = '2026-03-08';
    const withHoliday = { ...ctx, holidays: [{ date, brandId: null, name: 'Sunday holiday' }] };
    expect(resolveOpen(withHoliday, b, c, date).open).toBe(false);
  });

  it('calendar C closes on Sundays and public holidays', () => {
    const b = ctx.brands.find((x) => x.id === 'B2')!;
    const c = ctx.configs.find((x) => x.brandId === 'B2')!;
    const withHoliday = { ...ctx, holidays: [{ date: '2026-03-10', brandId: null, name: 'Test Day' }] };
    expect(resolveOpen(withHoliday, b, c, '2026-03-08').open).toBe(false); // Sunday closed
    expect(resolveOpen(withHoliday, b, c, '2026-03-10').open).toBe(false); // holiday closed
    expect(resolveOpen(withHoliday, b, c, '2026-03-11').open).toBe(true);
  });

  it('process-level calendar override beats brand calendar', () => {
    // B2 is calendar C (closed Sunday) but its P1 process override is calendar A
    const ctx2 = makeCtx({
      brands: [brand({ id: 'B2', calendarType: 'C' })],
      processes: [proc({ id: 'P1' })],
      configs: [cfg({ id: 'C', brandId: 'B2', processId: 'P1', calendarType: 'A' })],
      assignments: [],
      employees: [],
    });
    const b = ctx2.brands[0];
    const c = ctx2.configs[0];
    expect(resolveOpen(ctx2, b, c, '2026-03-08').open).toBe(true); // Sunday open due to override
  });

  it('brand date exceptions force open/closed', () => {
    const ctx2 = makeCtx({
      brands: [
        brand({
          id: 'B1',
          calendarType: 'B',
          dateExceptions: [
            { date: '2026-03-14', closed: true, open: false, reason: 'shutdown' },
            { date: '2026-03-15', closed: false, open: true, reason: 'special' },
          ],
        }),
      ],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
    });
    const b = ctx2.brands[0];
    const c = ctx2.configs[0];
    expect(resolveOpen(ctx2, b, c, '2026-03-14').open).toBe(false);
    expect(resolveOpen(ctx2, b, c, '2026-03-15').open).toBe(true); // Sunday forced open
  });

  it('custom working weekdays restrict open days', () => {
    const ctx2 = makeCtx({
      brands: [brand({ id: 'B1', calendarType: 'B', customWorkingWeekdays: ['mon', 'tue', 'wed', 'thu', 'fri'] })],
      configs: [cfg({ id: 'C1', brandId: 'B1', processId: 'P1' })],
    });
    expect(resolveOpen(ctx2, ctx2.brands[0], ctx2.configs[0], '2026-03-07').open).toBe(false); // Sat
    expect(resolveOpen(ctx2, ctx2.brands[0], ctx2.configs[0], '2026-03-09').open).toBe(true); // Mon
  });
});

describe('minimum staffing resolution', () => {
  it('prefers date override, then weekday, then config, then process default', () => {
    const process = proc({ id: 'P1', defaultMinStaffing: 1 });
    const config = cfg({
      id: 'C',
      brandId: 'B1',
      processId: 'P1',
      defaultMinStaffing: 2,
      minStaffingByWeekday: { tue: 3 },
      dateExceptions: [{ date: '2026-03-10', closed: false, open: false, minStaffing: 5, reason: '' }],
    });
    expect(resolveMinStaffing(config, process, '2026-03-10')).toBe(5); // date override (Tuesday)
    expect(resolveMinStaffing(config, process, '2026-03-03')).toBe(3); // Tuesday weekday rule
    expect(resolveMinStaffing(config, process, '2026-03-04')).toBe(2); // config default
    const noDefault = cfg({ id: 'C2', brandId: 'B1', processId: 'P1', defaultMinStaffing: 0 });
    expect(resolveMinStaffing(noDefault, process, '2026-03-04')).toBe(1); // process default
  });

  it('builds demands only for open dates with required staffing > 0', () => {
    const ctx = makeCtx({
      holidays: [{ date: '2026-03-10', brandId: null, name: 'Holiday' }],
    });
    const demands = buildDemands(ctx);
    // B2 (calendar C) closed on Sundays; March 2026 Sundays: 1,8,15,22,29
    const b2 = demands.filter((d) => d.brandId === 'B2' && d.date.endsWith('-08'));
    expect(b2).toHaveLength(0);
    // B1 (calendar B) open on Sunday
    const b1 = demands.filter((d) => d.brandId === 'B1' && d.date === '2026-03-08');
    expect(b1.length).toBe(2); // P1 + P2
    // holiday closes B1 and B2 but not B3
    expect(demands.filter((d) => d.date === '2026-03-10' && d.brandId !== 'B3')).toHaveLength(0);
    expect(demands.filter((d) => d.date === '2026-03-10' && d.brandId === 'B3').length).toBeGreaterThan(0);
  });

  it('supports shift-level requirements producing separate demands', () => {
    const ctx = makeCtx({
      configs: [
        cfg({
          id: 'C1',
          brandId: 'B1',
          processId: 'P1',
          shiftRequirements: [
            { shiftCode: 'GEN', minStaffing: 1 },
            { shiftCode: 'EVE', minStaffing: 2 },
          ],
        }),
        cfg({ id: 'C2', brandId: 'B1', processId: 'P2' }),
      ],
    });
    const demands = buildDemands(ctx);
    const d = demands.find((x) => x.date === '2026-03-09' && x.brandId === 'B1' && x.processId === 'P1');
    const eve = demands.find((x) => x.date === '2026-03-09' && x.shiftCode === 'EVE');
    expect(d).toBeDefined();
    expect(eve?.required).toBe(2);
  });
});
