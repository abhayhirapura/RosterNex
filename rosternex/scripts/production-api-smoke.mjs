const API = process.env.API_BASE || 'https://rosternex-api.onrender.com/api';
const WEB = process.env.WEB_BASE || 'https://rosternex.vercel.app';
const PASSWORD = process.env.ROSTERNEX_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set ROSTERNEX_DEMO_PASSWORD from the public demo credentials in README.md');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`PASS  ${name}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? `: ${detail}` : ''}`);
    console.log(`FAIL  ${name}${detail ? ` -- ${detail}` : ''}`);
  }
}

async function req(path, opts = {}) {
  const { method = 'GET', token, body, headers = {}, rawBody } = opts;
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
    if (!h['Content-Type']) h['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    h['Content-Type'] = 'application/json';
  }
  const res = await fetch(API + path, { method, headers: h, body: payload, signal: AbortSignal.timeout(90_000) });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function login(email) {
  return req('/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
}

function bodyErr(r) {
  return r.json?.error?.code ?? '';
}

const health = await req('/health');
check('health 200', health.status === 200, `status=${health.status}`);
check('health db connected', health.json?.data?.db === 'connected', JSON.stringify(health.json?.data));
check('health env production', health.json?.data?.env === 'production', String(health.json?.data?.env));
check('rate limit headers', health.headers.has('ratelimit-limit'));
check('helmet nosniff', health.headers.get('x-content-type-options') === 'nosniff');

const origin = WEB;
const preflight = await req('/auth/login', {
  method: 'OPTIONS',
  headers: {
    Origin: origin,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type',
  },
});
check('CORS preflight 204', preflight.status === 204, `status=${preflight.status}`);
check(
  'CORS preflight allow-origin',
  preflight.headers.get('access-control-allow-origin') === origin,
  String(preflight.headers.get('access-control-allow-origin'))
);

const evil = await req('/auth/login', {
  method: 'OPTIONS',
  headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
});
check('CORS evil origin blocked', evil.status === 403 && !evil.headers.get('access-control-allow-origin'));

const webRes = await fetch(WEB, { redirect: 'follow' });
const webHtml = await webRes.text();
check('frontend 200', webRes.status === 200, `status=${webRes.status}`);
check('frontend title', /<title>RosterNex<\/title>/.test(webHtml));
const assetPath = webHtml.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
let assetOk = false;
if (assetPath) {
  const asset = await fetch(WEB + assetPath);
  const js = await asset.text();
  assetOk = asset.status === 200 && js.includes(API);
}
check('frontend bundle points to live API', assetOk, assetPath || 'no asset found');

const managerLogin = await login('manager@rosternex.demo');
check('manager login 200', managerLogin.status === 200, `status=${managerLogin.status}`);
check('manager role', managerLogin.json?.data?.user?.role === 'operationsManager', String(managerLogin.json?.data?.user?.role));
const mToken = managerLogin.json?.data?.token;
check('manager token issued', typeof mToken === 'string' && mToken.length > 50);

const dashboard = await req('/dashboard?year=2026&month=12', { token: mToken });
check('dashboard 200', dashboard.status === 200, bodyErr(dashboard));
const d = dashboard.json?.data;
check('dashboard 30 active employees', d?.totals?.activeEmployees === 30, String(d?.totals?.activeEmployees));
check('dashboard 25 active brands', d?.totals?.activeBrands === 25, String(d?.totals?.activeBrands));
check('dashboard coverage 100', d?.coverage?.coveragePct === 100, String(d?.coverage?.coveragePct));
check('dashboard 0 blocking', d?.conflicts?.blocking === 0, String(d?.conflicts?.blocking));
check('dashboard 66 warnings', d?.conflicts?.warning === 66, String(d?.conflicts?.warning));

const pods = await req('/pods', { token: mToken });
check('five active pods in DB', pods.status === 200 && pods.json?.data?.filter((pod) => pod.active).length === 5);
const brands = await req('/brands', { token: mToken });
const calendars = new Set(brands.json?.data?.map((brand) => brand.calendarType));
check('sample brands represent calendars A, B, and C', brands.status === 200
  && ['A', 'B', 'C'].every((calendar) => calendars.has(calendar)));
const assignments = await req('/assignments?type=primary', { token: mToken });
const primaryStaff = new Map();
for (const allocation of assignments.json?.data ?? []) {
  if (!allocation.active || !allocation.brand?._id || !allocation.employee?._id) continue;
  const staff = primaryStaff.get(allocation.brand._id) ?? new Set();
  staff.add(allocation.employee._id);
  primaryStaff.set(allocation.brand._id, staff);
}
const primaryCounts = [...primaryStaff.values()].map((staff) => staff.size);
check('20 single-primary brands and five multi-primary brands', assignments.status === 200
  && primaryCounts.filter((count) => count === 1).length === 20
  && primaryCounts.filter((count) => count === 2 || count === 3).length === 5);
const restrictedUser = await req('/auth/users', { method: 'POST', token: mToken, body: {} });
check('public demo manager cannot provision accounts', restrictedUser.status === 403);
const restrictedDelete = await req('/assignments/000000000000000000000000', { method: 'DELETE', token: mToken });
check('public demo manager cannot delete shared assignments', restrictedDelete.status === 403);

const rosterList = await req('/rosters', { token: mToken });
check('roster list 200', rosterList.status === 200, bodyErr(rosterList));
const rosters = Array.isArray(rosterList.json?.data) ? rosterList.json.data : [];
check('roster list has demo months', rosters.some((r) => r.year === 2026 && r.month === 12) && rosters.some((r) => r.year === 2027 && r.month === 2), `count=${rosters.length}`);

const byMonth0 = await req('/rosters/by-month?year=2026&month=12', { token: mToken });
check('seeded roster read 200', byMonth0.status === 200, bodyErr(byMonth0));
const bm0 = byMonth0.json?.data;
check('seeded entries present', Array.isArray(bm0?.entries) && bm0.entries.length > 900, `entries=${bm0?.entries?.length}`);
check('seeded coverage 100', bm0?.roster?.metrics?.coveragePct === 100, String(bm0?.roster?.metrics?.coveragePct));
check('seeded 0 blocking / 66 warnings', bm0?.blockingConflicts === 0 && bm0?.warningConflicts === 66, `${bm0?.blockingConflicts}/${bm0?.warningConflicts}`);

const rosterId = bm0?.roster?._id;
const bm = bm0;
const feb = await req('/rosters/by-month?year=2027&month=2', { token: mToken });
check('February has an intentional blocking conflict',
  feb.status === 200 && feb.json?.data?.blockingConflicts === 1
    && feb.json?.data?.roster?.metrics?.coveragePct === 99.85);

const blocking = await req(`/rosters/${rosterId}/conflicts?severity=blocking&limit=200`, { token: mToken });
check('blocking conflicts empty', blocking.status === 200 && blocking.json?.meta?.total === 0 && blocking.json?.data?.length === 0, `total=${blocking.json?.meta?.total}`);

const warnings = await req(`/rosters/${rosterId}/conflicts?severity=warning&limit=200`, { token: mToken });
check('warning conflicts 66', warnings.status === 200 && warnings.json?.meta?.total === 66 && warnings.json?.data?.length === 66, `total=${warnings.json?.meta?.total} len=${warnings.json?.data?.length}`);

const csv = await req(`/rosters/${rosterId}/export`, { token: mToken });
check('authenticated export 200', csv.status === 200, `status=${csv.status}`);
check('export content-type csv', String(csv.headers.get('content-type')).includes('text/csv'), String(csv.headers.get('content-type')));
check('export has CSV header + rows', csv.text.length > 1000 && /date/i.test(csv.text.split('\n')[0]), `bytes=${csv.text.length}`);

const noAuthExport = await req(`/rosters/${rosterId}/export`);
check('export without token 401', noAuthExport.status === 401, `status=${noAuthExport.status}`);

const workEntry = (bm?.entries || []).find((e) => e.status === 'working' && e.shiftCode && e.allocations?.length);
let recommendOk = false;
let recommendDetail = 'no suitable working entry';
if (workEntry) {
  const a = workEntry.allocations[0];
  const rec = await req(`/rosters/${rosterId}/recommend?year=2026&month=12`, {
    method: 'POST',
    token: mToken,
    body: { date: workEntry.date, brandId: a.brand, processId: a.process, shiftCode: workEntry.shiftCode },
  });
  const arr = rec.json?.data;
  recommendOk = rec.status === 200 && Array.isArray(arr) && arr.every((c) => typeof c.score === 'number' && Array.isArray(c.reasons));
  recommendDetail = `status=${rec.status} len=${Array.isArray(arr) ? arr.length : 'n/a'}`;
}
check('backup recommendations', recommendOk, recommendDetail);

const audit = await req('/audit?page=1&limit=20&action=roster.generate', { token: mToken });
check('manager audit 200', audit.status === 200, bodyErr(audit));
check('audit records roster.generate', Array.isArray(audit.json?.data) && audit.json.data.some((x) => x.action === 'roster.generate'));

const notif = await req('/notifications', { token: mToken });
check('notifications 200', notif.status === 200, bodyErr(notif));
check('notifications meta.unread', typeof notif.json?.meta?.unread === 'number', JSON.stringify(notif.json?.meta));

const employees = await req('/employees?limit=200', { token: mToken });
check('employees 200', employees.status === 200, bodyErr(employees));
const empList = Array.isArray(employees.json?.data) ? employees.json.data : [];
check('30 active employees in DB', empList.filter((e) => e.status === 'active').length === 30, `count=${empList.length}`);

const empLogin = await login('emp.cx@rosternex.demo');
check('employee login 200', empLogin.status === 200, `status=${empLogin.status}`);
const eUser = empLogin.json?.data?.user;
const eToken = empLogin.json?.data?.token;
check('employee role', eUser?.role === 'employee', String(eUser?.role));
check('employee id linked', /^[a-f0-9]{24}$/.test(String(eUser?.employeeId)), String(eUser?.employeeId));

const me = await req('/auth/me', { token: eToken });
check('employee /auth/me 200', me.status === 200, bodyErr(me));
check('employee /auth/me id matches', String(me.json?.data?.user?.employeeId || me.json?.data?.employeeId) === String(eUser?.employeeId), JSON.stringify(me.json?.data?.user?.employeeId || me.json?.data?.employeeId));

const empRead = await req('/rosters/by-month?year=2026&month=12', { token: eToken });
const ownEntries = empRead.json?.data?.entries;
check('employee roster is self-only', empRead.status === 200 && ownEntries?.length > 0
  && ownEntries.every((entry) => entry.employee === eUser?.employeeId));
const selfEmployees = await req('/employees', { token: eToken });
const selfCode = selfEmployees.json?.data?.[0]?.empCode;
check('employee directory is self-only', selfEmployees.json?.data?.length === 1);
const selfCsv = await req(`/rosters/${rosterId}/export`, { token: eToken });
check('employee CSV is self-only', selfCsv.status === 200 && selfCode
  && selfCsv.text.trim().split('\n').slice(1).length === ownEntries?.length
  && selfCsv.text.trim().split('\n').slice(1).every((row) => row.split(',')[1] === selfCode));
const ownLeaves = await req('/leaves', { token: eToken });
check('employee leave list is self-only', ownLeaves.status === 200
  && ownLeaves.json?.data?.every((leave) => leave.employee?._id === eUser?.employeeId));

const empGen = await req('/rosters/generate', { method: 'POST', token: eToken, body: { year: 2026, month: 12 } });
check('employee cannot generate (403)', empGen.status === 403, `status=${empGen.status}`);

const empAudit = await req('/audit', { token: eToken });
check('employee cannot view audit (403)', empAudit.status === 403, `status=${empAudit.status}`);

const other = empList.find((e) => String(e._id) !== String(eUser?.employeeId));
if (other) {
  const foreignLeave = await req('/leaves', {
    method: 'POST',
    token: eToken,
    body: { employee: String(other._id), type: 'planned', startDate: '2027-07-01', endDate: '2027-07-02', reason: 'smoke' },
  });
  check('employee cannot request leave for others (403)', foreignLeave.status === 403, `status=${foreignLeave.status} ${bodyErr(foreignLeave)}`);
} else {
  check('employee cannot request leave for others (403)', false, 'no other employee found');
}

const leadLogin = await login('lead.cx@rosternex.demo');
check('pod lead login 200', leadLogin.status === 200, `status=${leadLogin.status}`);
const lUser = leadLogin.json?.data?.user;
const lToken = leadLogin.json?.data?.token;
check('pod lead role', lUser?.role === 'podLead', String(lUser?.role));

const leadGen = await req('/rosters/generate', { method: 'POST', token: lToken, body: { year: 2026, month: 12 } });
check('pod lead cannot generate (403)', leadGen.status === 403, `status=${leadGen.status}`);

const leadAudit = await req('/audit', { token: lToken });
check('pod lead cannot view audit (403)', leadAudit.status === 403, `status=${leadAudit.status}`);

const leadRead = await req('/rosters/by-month?year=2026&month=12', { token: lToken });
const leadPod = empList.find((e) => e._id === lUser?.employeeId)?.pod?._id;
const team = new Set(empList.filter((e) => e.pod?._id === leadPod).map((e) => e._id));
const teamEntries = leadRead.json?.data?.entries;
check('pod lead roster is scoped to their team', leadRead.status === 200 && leadPod
  && teamEntries?.length > 0 && teamEntries.every((entry) => team.has(entry.employee)));
const crossPodEntry = bm.entries.find((entry) => !team.has(entry.employee));
const crossPod = await req(`/rosters/${rosterId}/entries/${crossPodEntry._id}`, {
  method: 'PATCH', token: lToken, body: {},
});
check('pod lead cannot edit another pod', crossPod.status === 403);


const badMonth = await req('/rosters/by-month?year=2026&month=13', { token: mToken });
check('invalid month rejected (400)', badMonth.status === 400, `status=${badMonth.status}`);

const malformed = await req('/auth/login', { method: 'POST', rawBody: '{' });
check('malformed JSON rejected (400)', malformed.status === 400, `status=${malformed.status}`);

const huge = await req('/auth/login', { method: 'POST', rawBody: `{"email":"${'a'.repeat(1_100_000)}","password":"x"}` });
check('oversized body rejected (413)', huge.status === 413, `status=${huge.status}`);

// Use a previously unused month. The application retains its roster and audit history.
const writeMonth = process.env.ROSTERNEX_SMOKE_MONTH;
if (writeMonth) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(writeMonth)) throw new Error('Use YYYY-MM for ROSTERNEX_SMOKE_MONTH');
  const [year, month] = writeMonth.split('-').map(Number);
  const listed = await req('/rosters', { token: mToken });
  if (listed.status !== 200 || listed.json.data.some((row) => row.year === year && row.month === month)
      || (year === 2026 && month === 12) || (year === 2027 && month === 2)) {
    throw new Error('Select an unused month outside the demo scenarios');
  }
  // Check the exact month as the list endpoint is capped.
  const monthPath = `/rosters/by-month?year=${year}&month=${month}`;
  const before = await req(monthPath, { token: mToken });
  if (before.status !== 200 || before.json.data.entries.length || before.json.data.versions.length
      || before.json.data.roster.status !== 'draft') {
    throw new Error('Smoke month already contains roster activity');
  }
  const write = (path, token, body, method = 'POST') => req(path, { token, body, method });
  const generated = await write('/rosters/generate', mToken, { year, month });
  const auditRoster = generated.json?.data?.roster?._id;
  check('generate an isolated roster', generated.status === 201 && auditRoster);
  const fresh = await req(monthPath, { token: mToken });
  check('generated roster has full coverage', fresh.json?.data?.roster?.metrics?.coveragePct === 100
    && fresh.json?.data?.blockingConflicts === 0);
  const entry = fresh.json.data.entries.find((item) => team.has(item.employee) && item.status === 'working');
  const entryPath = `/rosters/${auditRoster}/entries/${entry._id}`;
  const scopePath = `/rosters/${auditRoster}`;
  const edit = await write(entryPath, lToken, { notes: 'Production smoke test' }, 'PATCH');
  check('pod lead can edit their own pod', edit.status === 200
    && edit.json?.data?.entry?.notes === 'Production smoke test');
  const lock = await write(entryPath, mToken, { locked: true }, 'PATCH');
  check('manager can lock a roster entry', lock.status === 200 && lock.json?.data?.entry?.locked === true);
  const lockedEdit = await write(entryPath, mToken, { shiftCode: entry.shiftCode }, 'PATCH');
  check('locked assignment rejects changes', lockedEdit.status === 409);
  const unlock = await write(entryPath, mToken, { locked: false, notes: entry.notes ?? '' }, 'PATCH');
  check('manager can unlock a roster entry', unlock.status === 200 && unlock.json?.data?.entry?.locked === false);
  const validation = await write(scopePath + '/validate', mToken);
  check('manual edits preserve coverage', validation.status === 200 && validation.json?.data?.blocking === 0);
  const status = (token, value) => write(scopePath + '/status', token, { status: value, note: 'Production smoke test' });
  check('pod lead can submit roster for review', (await status(lToken, 'underReview')).status === 200);
  check('pod lead cannot approve roster', (await status(lToken, 'approved')).status === 403);
  check('manager can approve roster', (await status(mToken, 'approved')).status === 200);
  check('manager can publish roster', (await status(mToken, 'published')).status === 200);
  check('published roster rejects manual edits', (await write(entryPath, mToken, {}, 'PATCH')).status === 409);
  check('pod lead cannot reopen a published roster', (await status(lToken, 'draft')).status === 403);
  check('manager can reopen a published roster', (await status(mToken, 'draft')).status === 200);

  const workingEntries = fresh.json.data.entries.filter((item) => item.employee === eUser.employeeId
    && item.status === 'working' && item.allocations.length);
  let employeeEntry;
  let target;
  for (const candidate of workingEntries) {
    const allocation = candidate.allocations[0];
    const input = { date: candidate.date, brandId: allocation.brand, processId: allocation.process, shiftCode: candidate.shiftCode };
    const recommend = await write(scopePath + `/recommend?year=${year}&month=${month}`, mToken, input);
    if (recommend.status === 200 && recommend.json?.data?.length) {
      employeeEntry = candidate;
      target = input;
      break;
    }
  }
  if (!employeeEntry) throw new Error('No working employee shift with an eligible backup in the smoke month');
  const leaveInput = {
    employee: eUser.employeeId,
    startDate: employeeEntry.date,
    endDate: employeeEntry.date,
    reason: 'Production smoke test on isolated roster',
  };
  const leave = await write('/leaves', eToken, leaveInput);
  check('employee can request their own leave', leave.status === 201 && leave.json?.data?.status === 'pending');
  const leavePath = `/leaves/${leave.json.data._id}/decision`;
  check('employee cannot approve leave', (await write(leavePath, eToken, { status: 'approved' })).status === 403);
  const decision = await write(leavePath, mToken, { status: 'approved' });
  check('manager can approve leave', decision.status === 200 && decision.json?.data?.status === 'approved');
  const changed = await req(monthPath, { token: mToken });
  check('leave approval revalidates the affected roster', changed.status === 200
    && changed.json?.data?.blockingConflicts > 0);
  check('coverage excludes the employee on leave', changed.json?.data?.roster?.metrics?.coveragePct < 100);
  const conflictsPath = scopePath + `/conflicts?severity=blocking&date=${employeeEntry.date}`;
  const conflicts = await req(conflictsPath, { token: mToken });
  const isTargetGap = (conflict) => conflict.brand?._id === target.brandId
    && conflict.process?._id === target.processId && conflict.shiftCode === target.shiftCode;
  const gap = conflicts.json?.data?.find(isTargetGap);
  check('leave creates a coverage gap with persisted backup recommendations',
    conflicts.status === 200 && gap?.actualStaffing < gap?.requiredStaffing
    && gap?.suggestedBackups?.[0]?.employee && gap.suggestedBackups[0].reasons?.length > 0);
  check('manager can send the affected roster for review', (await status(mToken, 'underReview')).status === 200);
  check('blocking conflicts prevent approval', (await status(mToken, 'approved')).status === 409);
  check('isolated roster returns to draft', (await status(mToken, 'draft')).status === 200);
  const removed = await write(`${scopePath}/entries/${employeeEntry._id}`, mToken,
    { status: 'leave', allocations: [] }, 'PATCH');
  check('manager removes the unavailable assignment', removed.status === 200);
  const applied = await write(scopePath + '/backup', mToken,
    { ...target, employeeId: gap?.suggestedBackups?.[0]?.employee });
  check('manager applies the recommended backup', applied.status === 200);
  const repaired = await req(conflictsPath, { token: mToken });
  check('targeted backup resolves the coverage gap',
    repaired.status === 200 && !repaired.json.data.some(isTargetGap));

}

console.log(`\nRESULT ${pass} passed, ${fail} failed`);
if (fail) {
  console.log('FAILURES:');
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
