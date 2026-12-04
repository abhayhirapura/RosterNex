import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Express } from 'express';

let mongod: MongoMemoryServer;
let app: Express;
let managerToken = '';
let employeeToken = '';
let leadToken = '';
let rosterId = '';

async function login(email: string, password = 'Demo@12345'): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.token as string;
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret';
  const { connectDb } = await import('../../config/db.js');
  await connectDb(mongod.getUri());
  const { seed } = await import('../../seed/run.js');
  await seed();
  const { createApp } = await import('../../app.js');
  app = createApp();
  managerToken = await login('manager@rosternex.demo');
  employeeToken = await login('emp.cx@rosternex.demo');
  leadToken = await login('lead.cx@rosternex.demo');
}, 120_000);

afterAll(async () => {
  await mongoose.connection.dropDatabase().catch(() => undefined);
  await mongoose.disconnect().catch(() => undefined);
  await mongod?.stop();
});

describe('health & auth', () => {
  it('reports healthy status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });

  it('rejects bad credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'manager@rosternex.demo', password: 'wrong' });
    expect(res.status).toBe(401);
  });

  it('returns session for valid token', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('operationsManager');
  });

  it('blocks unauthenticated API access', async () => {
    const res = await request(app).get('/api/employees');
    expect(res.status).toBe(401);
  });
});

describe('reference data', () => {
  it('lists seeded employees with pod and skills', async () => {
    const res = await request(app)
      .get('/api/employees?limit=200&status=active')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(30);
    expect(res.body.data[0].pod).toBeTruthy();
    expect(res.body.data[0].skills.length).toBeGreaterThan(0);
  });

  it('lists brands, processes, pods and shifts', async () => {
    const brands = await request(app).get('/api/brands').set('Authorization', `Bearer ${managerToken}`);
    const procs = await request(app).get('/api/processes').set('Authorization', `Bearer ${managerToken}`);
    const pods = await request(app).get('/api/pods').set('Authorization', `Bearer ${managerToken}`);
    const shifts = await request(app).get('/api/shifts').set('Authorization', `Bearer ${managerToken}`);
    expect(brands.body.data.length).toBe(25);
    expect(procs.body.data.length).toBeGreaterThan(0);
    expect(pods.body.data.length).toBe(5);
    expect(shifts.body.data.length).toBeGreaterThanOrEqual(3);
  });

  it('reconciles dashboard totals, coverage, conflicts and workload to persisted December data', async () => {
    const headers = { Authorization: `Bearer ${managerToken}` };
    const [dashboard, roster, employees, brands, pods, leaves] = await Promise.all([
      request(app).get('/api/dashboard?year=2026&month=12').set(headers),
      request(app).get('/api/rosters/by-month?year=2026&month=12').set(headers),
      request(app).get('/api/employees?limit=200&status=active').set(headers),
      request(app).get('/api/brands?limit=200&status=active').set(headers),
      request(app).get('/api/pods').set(headers),
      request(app).get('/api/leaves?limit=200').set(headers),
    ]);
    expect(dashboard.status).toBe(200);
    expect(roster.status).toBe(200);
    const { entries, blockingConflicts, warningConflicts } = roster.body.data;
    const working = entries.filter((entry: { status: string }) => entry.status === 'working');
    const weeklyOffs = entries.filter((entry: { status: string }) => entry.status === 'weeklyOff');
    const leaveEntries = entries.filter((entry: { status: string }) => entry.status === 'leave');
    const pendingLeaves = leaves.body.data.filter((leave: { status: string }) => leave.status === 'pending');
    const today = new Date().toISOString().slice(0, 10);
    const approvedLeaveToday = leaves.body.data.filter((leave: { status: string; startDate: string; endDate: string }) =>
      leave.status === 'approved' && leave.startDate <= today && leave.endDate >= today);
    const rosterLeaveToday = entries.filter((entry: { date: string; status: string }) =>
      entry.date === today && (entry.status === 'leave' || entry.status === 'compOff'));
    const onLeaveIds = approvedLeaveToday.length
      ? new Set(approvedLeaveToday.map((leave: { employee: string | { _id: string } }) =>
        typeof leave.employee === 'string' ? leave.employee : leave.employee._id))
      : new Set(rosterLeaveToday.map((entry: { employee: string }) => entry.employee));
    expect(dashboard.body.data.totals).toMatchObject({
      activeEmployees: employees.body.data.length,
      activeBrands: brands.body.data.length,
      activePods: pods.body.data.filter((pod: { active: boolean }) => pod.active).length,
      pendingLeaves: pendingLeaves.length,
      employeesOnLeave: onLeaveIds.size,
      workingEntries: working.length,
      weeklyOffs: weeklyOffs.length,
      leaveEntries: leaveEntries.length,
    });
    expect(dashboard.body.data.coverage).toMatchObject({
      totalDemandUnits: roster.body.data.roster.metrics.totalDemandUnits,
      filledDemandUnits: roster.body.data.roster.metrics.filledDemandUnits,
      coveragePct: roster.body.data.roster.metrics.coveragePct,
      month: '2026-12',
      hasRoster: true,
    });
    expect(dashboard.body.data.conflicts).toEqual({
      blocking: blockingConflicts,
      warning: warningConflicts,
    });

    const activeEmployeeIds = new Set(employees.body.data.map((employee: { _id: string }) => employee._id));
    const expectedWorkload = new Map<string, { units: number; days: Set<string> }>();
    for (const entry of working) {
      if (!activeEmployeeIds.has(entry.employee)) continue;
      const current = expectedWorkload.get(entry.employee) ?? { units: 0, days: new Set<string>() };
      current.units += entry.allocations.reduce((sum: number, allocation: { workloadUnits: number }) =>
        sum + allocation.workloadUnits, 0);
      current.days.add(entry.date);
      expectedWorkload.set(entry.employee, current);
    }
    expect(expectedWorkload.size).toBeGreaterThan(0);
    expect(dashboard.body.data.workload.length).toBe(Math.min(15, expectedWorkload.size));
    for (const item of dashboard.body.data.workload) {
      const expected = expectedWorkload.get(item.employeeId);
      expect(expected).toBeDefined();
      expect(item.units).toBeCloseTo(expected!.units);
      expect(item.days).toBe(expected!.days.size);
    }
    expect(dashboard.body.data.workload.every((item: { units: number }, index: number, rows: { units: number }[]) =>
      index === 0 || rows[index - 1].units >= item.units)).toBe(true);
  });
});

describe('roster generation & workflow', () => {
  it('generates a full-coverage roster for 2026-12', async () => {
    const res = await request(app)
      .post('/api/rosters/generate')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ year: 2026, month: 12 });
    expect(res.status).toBe(201);
    expect(res.body.data.roster.metrics.coveragePct).toBe(100);
    expect(res.body.data.roster.status).toBe('draft');
    rosterId = res.body.data.roster._id;
  }, 60_000);

  it('exposes the generated roster with entries', async () => {
    const res = await request(app)
      .get('/api/rosters/by-month?year=2026&month=12')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.entries.length).toBeGreaterThan(500);
    expect(res.body.data.roster.metrics.coveragePct).toBe(100);
    expect(res.body.data.blockingConflicts).toBe(0);
  });

  it('lists warnings without blocking conflicts', async () => {
    const res = await request(app)
      .get(`/api/rosters/${rosterId}/conflicts?limit=200`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBeGreaterThan(0);
    const blocking = res.body.data.filter((c: { severity: string }) => c.severity === 'blocking');
    expect(blocking).toHaveLength(0);
    expect(res.body.data[0]).toHaveProperty('message');
    expect(res.body.data[0]).toHaveProperty('type');
  });

  it('detects the intentional infeasible date in 2027-02', async () => {
    const res = await request(app)
      .post('/api/rosters/generate')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ year: 2027, month: 2 });
    expect(res.status).toBe(201);
    expect(res.body.data.roster.metrics.coveragePct).toBeLessThan(100);
    const conflicts = await request(app)
      .get(`/api/rosters/${res.body.data.roster._id}/conflicts?severity=blocking`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(conflicts.body.meta.total).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('enforces workflow transitions draft → review → approved → published → draft', async () => {
    const to = async (status: string, expectStatus = 200) => {
      const res = await request(app)
        .post(`/api/rosters/${rosterId}/status`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ status });
      expect(res.status).toBe(expectStatus);
      return res;
    };
    let res = await to('underReview');
    expect(res.body.data.status).toBe('underReview');
    res = await to('approved');
    expect(res.body.data.status).toBe('approved');
    res = await to('published');
    expect(res.body.data.status).toBe('published');
    // published rosters cannot be edited
    const entries = await request(app)
      .get('/api/rosters/by-month?year=2026&month=12')
      .set('Authorization', `Bearer ${managerToken}`);
    const entry = entries.body.data.entries[0];
    const patch = await request(app)
      .patch(`/api/rosters/${rosterId}/entries/${entry._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'weeklyOff' });
    expect(patch.status).toBe(409);
    const leadReopen = await request(app)
      .post(`/api/rosters/${rosterId}/status`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ status: 'draft' });
    expect(leadReopen.status).toBe(403);
    res = await to('draft');
    expect(res.body.data.status).toBe('draft');
  });

  it('records version history for generate and status changes', async () => {
    const res = await request(app)
      .get('/api/rosters/by-month?year=2026&month=12')
      .set('Authorization', `Bearer ${managerToken}`);
    const versions = res.body.data.versions as { action: string; version: number }[];
    expect(versions.length).toBeGreaterThanOrEqual(2);
    expect(versions.some((v) => v.action === 'generated')).toBe(true);
    expect(versions.some((v) => v.action.includes('status') || v.action.includes('publish'))).toBe(true);
  });

  it('exports roster as CSV', async () => {
    const res = await request(app)
      .get(`/api/rosters/${rosterId}/export`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.split('\n')[0]).toContain('date');
  });

  it('rejects generation from employee role', async () => {
    const res = await request(app)
      .post('/api/rosters/generate')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ year: 2026, month: 11 });
    expect(res.status).toBe(403);
  });
});

describe('manual entry editing', () => {
  it('patches a working entry to weeklyOff and back', async () => {
    const list = await request(app)
      .get('/api/rosters/by-month?year=2026&month=12')
      .set('Authorization', `Bearer ${managerToken}`);
    const entry = (list.body.data.entries as Array<Record<string, unknown>>).find(
      (e) => e.status === 'working'
    )!;
    expect(entry).toBeTruthy();

    const patch = await request(app)
      .patch(`/api/rosters/${rosterId}/entries/${entry._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'weeklyOff', locked: true });
    expect(patch.status).toBe(200);

    const verify = await request(app)
      .get('/api/rosters/by-month?year=2026&month=12')
      .set('Authorization', `Bearer ${managerToken}`);
    const updated = (verify.body.data.entries as Array<Record<string, unknown>>).find(
      (e) => e._id === entry._id
    )!;
    expect(updated.status).toBe('weeklyOff');
    expect(updated.locked).toBe(true);

    // locked entries must be unlocked before editing status
    const unlock = await request(app)
      .patch(`/api/rosters/${rosterId}/entries/${entry._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ locked: false });
    expect(unlock.status).toBe(200);

    const restore = await request(app)
      .patch(`/api/rosters/${rosterId}/entries/${entry._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'working', shiftCode: 'GEN' });
    expect(restore.status).toBe(200);
  });

  it('revalidates after edits and keeps zero blocking conflicts', async () => {
    const res = await request(app)
      .post(`/api/rosters/${rosterId}/revalidate`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.blocking).toBe(0);
  });
});

it('reports a pod dashboard scoped to six employees and their five brands', async () => {
  const response = await request(app).get('/api/dashboard?year=2026&month=12').set('Authorization', `Bearer ${leadToken}`);
  expect(response.status).toBe(200);
  expect(response.body.data.totals).toMatchObject({ activeEmployees: 6, activeBrands: 5, activePods: 1 });
  expect(response.body.data.employees).toHaveLength(6);
  expect(response.body.data.coverage.coveragePct).toBe(100);
});

describe('leave workflow', () => {
  it('keeps leave cancellation scoped to its owner and notifies the account on approval', async () => {
    const employee = { Authorization: `Bearer ${employeeToken}` };
    const manager = { Authorization: `Bearer ${managerToken}` };
    const me = await request(app).get('/api/auth/me').set(employee);
    const input = { employee: me.body.data.employeeId, startDate: '2031-01-10', endDate: '2031-01-10' };
    const pending = await request(app).post('/api/leaves').set(employee).send(input);
    expect(pending.status).toBe(201);
    const path = `/api/leaves/${pending.body.data._id}`;
    expect((await request(app).post(path + '/cancel').set(manager)).status).toBe(404);
    const cancelled = await request(app).post(path + '/cancel').set(employee);
    expect(cancelled.body.data.status).toBe('cancelled');

    const second = await request(app).post('/api/leaves').set(employee).send({ ...input, startDate: '2031-02-10', endDate: '2031-02-10' });
    expect(second.status).toBe(201);
    const approved = await request(app).post(`/api/leaves/${second.body.data._id}/decision`).set(manager).send({ status: 'approved' });
    expect(approved.status).toBe(200);
    const notifications = await request(app).get('/api/notifications').set(employee);
    expect(notifications.body.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Leave approved', link: '/leaves', body: expect.stringContaining('2031-02-10') }),
    ]));
    const notice = notifications.body.data.find((item: { body: string }) => item.body.includes('2031-02-10'));
    const noticePath = `/api/notifications/${notice._id}/read`;
    expect((await request(app).post(noticePath).set(manager)).status).toBe(404);
    expect((await request(app).post(noticePath)).status).toBe(401);
    expect((await request(app).post(noticePath).set(employee)).body.data.read).toBe(true);
    const refreshed = await request(app).get('/api/notifications').set(employee);
    expect(refreshed.body.meta.unread).toBe(notifications.body.meta.unread - 1);

  });

  it('approves the pending leave request', async () => {
    const list = await request(app)
      .get('/api/leaves?status=pending')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(list.body.data.length).toBeGreaterThanOrEqual(1);
    const leave = list.body.data[0];

    const res = await request(app)
      .post(`/api/leaves/${leave._id}/decision`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'approved', note: 'Approved in integration test' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('approved');

    const again = await request(app)
      .post(`/api/leaves/${leave._id}/decision`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'rejected' });
    expect(again.status).toBe(409);
  });

  it('creates and decides a comp-off', async () => {
    const employees = await request(app)
      .get('/api/employees?limit=1')
      .set('Authorization', `Bearer ${managerToken}`);
    const empId = employees.body.data[0]._id;

    const created = await request(app)
      .post('/api/comp-offs')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ employee: empId, date: '2026-12-20', reason: 'Weekend coverage' });
    expect(created.status).toBe(201);

    const decided = await request(app)
      .post(`/api/comp-offs/${created.body.data._id}/decision`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'approved' });
    expect(decided.status).toBe(200);
    expect(decided.body.data.status).toBe('approved');
  });
});

describe('resource allocation & recommendations', () => {
  it('lists assignments with brand and employee context', async () => {
    const res = await request(app)
      .get('/api/assignments?limit=500')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(30);
    expect(res.body.data[0].employee).toHaveProperty('name');
    expect(res.body.data[0]).toHaveProperty('type');
  });

  it('returns explainable backup recommendations for a demand', async () => {
    const assignments = await request(app)
      .get('/api/assignments?limit=500')
      .set('Authorization', `Bearer ${managerToken}`);
    const counts = new Map<string, number>();
    for (const a of assignments.body.data as Array<{ brand: { _id: string } | null }>) {
      if (a.brand) counts.set(a.brand._id, (counts.get(a.brand._id) ?? 0) + 1);
    }
    const brandId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];

    const configs = await request(app)
      .get('/api/brand-processes')
      .set('Authorization', `Bearer ${managerToken}`);
    const cfg = (configs.body.data as Array<{ brand: { _id: string }; process: { _id: string } }>).find(
      (c) => c.brand._id === brandId
    )!;
    const res = await request(app)
      .post(`/api/rosters/${rosterId}/recommend?year=2026&month=12`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ date: '2026-12-10', brandId, processId: cfg.process._id, shiftCode: 'GEN' });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data[0]).toHaveProperty('score');
    expect(res.body.data[0].reasons.length).toBeGreaterThan(0);
  });
});

describe('audit trail', () => {
  it('records roster and leave actions', async () => {
    const res = await request(app)
      .get('/api/audit?limit=100')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
    const actions = (res.body.data as Array<{ action: string }>).map((a) => a.action);
    expect(actions).toContain('roster.status');
    expect(actions.some((a) => a.startsWith('leave.'))).toBe(true);
  });

  it('blocks audit access for employees', async () => {
    const res = await request(app).get('/api/audit').set('Authorization', `Bearer ${employeeToken}`);
    expect(res.status).toBe(403);
  });
});

describe('audit hardening', () => {
  it('rejects query-string tokens for CSV exports', async () => {
    const res = await request(app).get(
      `/api/rosters/${rosterId}/export?token=${encodeURIComponent(managerToken)}`
    );
    expect(res.status).toBe(401);
  });

  it('scopes employee roster entries, CSV, and leave reads', async () => {
    const auth = { Authorization: `Bearer ${employeeToken}` };
    const me = await request(app).get('/api/auth/me').set(auth);
    const roster = await request(app).get('/api/rosters/by-month?year=2026&month=12').set(auth);
    expect(roster.status).toBe(200);
    expect(roster.body.data.entries.length).toBeGreaterThan(0);
    expect(new Set(roster.body.data.entries.map((entry: { employee: string }) => entry.employee)))
      .toEqual(new Set([me.body.data.employeeId]));
    expect(roster.body.data.versions).toEqual([]);
    const csv = await request(app).get(`/api/rosters/${rosterId}/export`).set(auth);
    expect(csv.status).toBe(200);
    expect(new Set(csv.text.trim().split('\n').slice(1).map((line: string) => line.split(',')[1])))
      .toEqual(new Set([me.body.data.employee.empCode]));
    const leaves = await request(app).get('/api/leaves').set(auth);
    expect(leaves.status).toBe(200);
    expect(leaves.body.data.every((leave: { employee: { _id: string } }) => leave.employee._id === me.body.data.employeeId))
      .toBe(true);
  });

  it('blocks public demo managers from deleting shared data or creating users', async () => {
    const auth = { Authorization: `Bearer ${managerToken}` };
    for (const resource of ['assignments', 'brand-processes', 'weekly-off-rules', 'pods']) {
      const response = await request(app).delete(`/api/${resource}/000000000000000000000000`).set(auth);
      expect(response.status).toBe(403);
    }
    const user = await request(app).post('/api/auth/users').set(auth).send({});
    expect(user.status).toBe(403);
  });

  it('rejects out-of-range month requests', async () => {
    const res = await request(app)
      .get('/api/rosters/by-month?year=2026&month=13')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(400);
  });

  it('regenerates a roster while preserving locked entries (no duplicate keys)', async () => {
    const gen = await request(app)
      .post('/api/rosters/generate')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ year: 2026, month: 11 });
    expect(gen.status).toBe(201);
    const id = gen.body.data.roster._id as string;

    const list = await request(app)
      .get('/api/rosters/by-month?year=2026&month=11')
      .set('Authorization', `Bearer ${managerToken}`);
    const entry = (list.body.data.entries as Array<Record<string, unknown>>).find(
      (e) => e.status === 'working'
    )!;
    expect(entry).toBeTruthy();

    const lock = await request(app)
      .patch(`/api/rosters/${id}/entries/${entry._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ locked: true });
    expect(lock.status).toBe(200);

    const regen = await request(app)
      .post('/api/rosters/generate')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ year: 2026, month: 11 });
    expect(regen.status).toBe(201);

    const after = await request(app)
      .get('/api/rosters/by-month?year=2026&month=11')
      .set('Authorization', `Bearer ${managerToken}`);
    const preserved = (after.body.data.entries as Array<Record<string, unknown>>).filter(
      (e) => e._id === entry._id
    );
    expect(preserved).toHaveLength(1);
    expect(preserved[0].locked).toBe(true);
  }, 120_000);

  it('prevents employees from requesting leave for someone else', async () => {
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${employeeToken}`);
    const selfId = me.body.data.employeeId as string;
    const employees = await request(app)
      .get('/api/employees?limit=200&status=active')
      .set('Authorization', `Bearer ${managerToken}`);
    const other = (employees.body.data as Array<{ _id: string }>).find((e) => e._id !== selfId)!;

    const forbidden = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ employee: other._id, startDate: '2026-12-28', endDate: '2026-12-29' });
    expect(forbidden.status).toBe(403);

    const own = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ employee: selfId, startDate: '2026-12-28', endDate: '2026-12-29' });
    expect(own.status).toBe(201);

    const badDate = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ employee: selfId, startDate: '2026-02-30', endDate: '2026-03-02' });
    expect(badDate.status).toBe(400);
  });

  it('scopes pod-lead entry edits to their own pod', async () => {
    const leadMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${leadToken}`);
    const leadPod = String(leadMe.body.data.employee?.pod);
    expect(leadPod).toBeTruthy();

    const employees = await request(app)
      .get('/api/employees?limit=200&status=active')
      .set('Authorization', `Bearer ${managerToken}`);
    const rows = employees.body.data as Array<{ _id: string; pod: { _id: string } }>;
    const roster = await request(app)
      .get('/api/rosters/by-month?year=2026&month=12')
      .set('Authorization', `Bearer ${managerToken}`);
    const entries = roster.body.data.entries as Array<{ _id: string; employee: string }>;
    const entryFor = (predicate: (pod: string) => boolean) => {
      for (const e of entries) {
        const emp = rows.find((r) => r._id === e.employee);
        if (emp && predicate(String(emp.pod._id))) return e;
      }
      return undefined;
    };

    const foreign = entryFor((pod) => pod !== leadPod);
    const own = entryFor((pod) => pod === leadPod);
    expect(foreign).toBeTruthy();
    expect(own).toBeTruthy();

    const denied = await request(app)
      .patch(`/api/rosters/${rosterId}/entries/${foreign!._id}`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ notes: 'cross-pod attempt' });
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .patch(`/api/rosters/${rosterId}/entries/${own!._id}`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ notes: 'same-pod note' });
    expect(allowed.status).toBe(200);
  });

  it('prevents a pod lead from approving their own leave', async () => {
    const leadMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${leadToken}`);
    const leadEmployeeId = leadMe.body.data.employeeId as string;

    const created = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ employee: leadEmployeeId, startDate: '2027-01-05', endDate: '2027-01-06' });
    expect(created.status).toBe(201);

    const selfApprove = await request(app)
      .post(`/api/leaves/${created.body.data._id}/decision`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ status: 'approved' });
    expect(selfApprove.status).toBe(403);
  });
});
