import { test, expect, type Page } from '@playwright/test';

const browserFailures = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const failures: string[] = [];
  browserFailures.set(page, failures);
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/api/') && response.status() >= 500) {
      failures.push(`${response.status()} ${response.request().method()} ${path}`);
    }
  });
});
test.afterEach(({ page }) => {
  expect(browserFailures.get(page), 'browser exceptions and API 5xx responses').toEqual([]);
});

async function signIn(page: Page, role = 'manager') {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(`${role}@rosternex.demo`);
  await page.getByLabel('Password').fill(process.env.ROSTERNEX_DEMO_PASSWORD || 'Demo@12345');
  const login = page.waitForResponse((response) => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in' }).click();
  expect((await login).status(), 'login response').toBe(200);
  await expect(page).not.toHaveURL(/\/login/);
}

async function decision(page: Page, action: string) {
  await page.getByRole('button', { name: action, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
}

async function checkDecemberCoverage(page: Page, baseURL: string | undefined) {
  const api = process.env.ROSTERNEX_AUDIT_API || new URL('/api', baseURL).href;
  const token = await page.evaluate(() => localStorage.getItem('rosternex_token'));
  const read = async (path: string) => {
    const response = await page.request.get(api + path, { headers: { Authorization: `Bearer ${token}` } });
    expect(response.ok()).toBe(true);
    return (await response.json()).data;
  };
  const [roster, brands, configs, holidays, excludedLeaves, excludedCompOffs] = await Promise.all([
    read('/rosters/by-month?year=2026&month=12'), read('/brands?limit=200&status=active'),
    read('/brand-processes'), read('/holidays'), read('/leaves?status=approved'), read('/comp-offs?status=approved'),
  ]);
  const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  let required = 0;
  let covered = 0;
  for (let day = 1; day <= 31; day++) {
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    const weekday = weekdays[new Date(date + 'T12:00:00Z').getUTCDay()];
    const off = new Set([
      ...excludedLeaves.filter((leave) => leave.startDate <= date && date <= leave.endDate).map((leave) => leave.employee._id),
      ...excludedCompOffs.filter((comp) => comp.date === date).map((comp) => comp.employee._id),
    ]);
    const workers = roster.entries.filter((entry) => entry.date === date && entry.status === 'working' && !off.has(entry.employee));
    for (const config of configs) {
      const brand = brands.find((row) => row._id === config.brand?._id);
      if (!config.active || !brand || !config.process) continue;
      const rule = config.dateExceptions.find((item) => item.date === date);
      const override = rule?.closed || rule?.open ? rule : brand.dateExceptions.find((item) => item.date === date);
      const calendar = config.calendarType || brand.calendarType;
      const allowed = config.customWorkingWeekdays.length ? config.customWorkingWeekdays : brand.customWorkingWeekdays;
      const holiday = holidays.some((item) => item.active && item.date === date && (!item.brand || item.brand === brand._id));
      const regular = calendar === 'A' || (
        !holiday && (calendar !== 'C' || weekday !== 'sun') && (!allowed.length || allowed.includes(weekday))
      );
      if (override?.closed || (!override?.open && !regular)) continue;
      const shifts = config.shiftRequirements.length ? config.shiftRequirements : [{
        shiftCode: config.process.defaultShift,
        minStaffing: rule?.minStaffing ?? config.minStaffingByWeekday?.[weekday] ??
          (config.defaultMinStaffing || config.process.defaultMinStaffing),
      }];
      for (const shift of shifts) {
        const matches = new Set(workers.filter((entry) => entry.shiftCode === shift.shiftCode &&
          entry.allocations.some((allocation) => allocation.brand === brand._id && allocation.process === config.process._id))
          .map((entry) => entry.employee));
        required += shift.minStaffing;
        covered += Math.min(matches.size, shift.minStaffing);
      }
    }
  }
  expect(required).toBeGreaterThan(0);
  expect(covered).toBe(required);
  expect(roster.roster.metrics.totalDemandUnits).toBe(required);
  expect(roster.roster.metrics.filledDemandUnits).toBe(covered);
}

test('SPA links preserve December warnings and the February staffing conflict', async ({ page, baseURL }) => {
  await signIn(page);
  await page.goto('/roster/company?y=2026&m=12', { waitUntil: 'domcontentloaded' });
  if (baseURL && ['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
    const generated = page.waitForResponse((response) => response.url().endsWith('/rosters/generate') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    expect((await generated).status()).toBe(201);
    await expect(page.getByText('Roster generated', { exact: true })).toBeVisible();
  }
  await expect(page.getByText(/December 2026 · 100% coverage/)).toBeVisible();
  await checkDecemberCoverage(page, baseURL);
  await page.getByRole('link', { name: 'View conflicts' }).click();
  await expect(page.getByText(/0 blocking · 66 warnings/)).toBeVisible();
  await page.getByLabel('Severity').selectOption('warning');
  await expect(page.locator('span').getByText('Preference violation', { exact: true }).first()).toBeVisible();
  await page.getByLabel('Year').selectOption('2027');
  await page.getByLabel('Month').selectOption('2');
  await page.getByLabel('Severity').selectOption('blocking');
  await expect(page.getByText(/1 blocking ·/)).toBeVisible();
  await expect(page.getByText('required 4 · actual 2')).toBeVisible();
  await page.getByRole('button', { name: 'Recommend backup' }).click();
  await expect(page.getByRole('dialog').getByText('No eligible backups found for this demand.')).toBeVisible();
});

const writeMonth = process.env.ROSTERNEX_AUDIT_WRITE_MONTH;
test('browser repairs an approved leave conflict in an isolated roster period', async ({ page, baseURL }) => {
  const local = baseURL ? ['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname) : false;
  test.skip(!local && !writeMonth, 'An explicit unused month is required for production writes');
  test.setTimeout(180_000);
  const [year, month] = (writeMonth || '2028-06').split('-').map(Number);
  expect(year).toBeGreaterThanOrEqual(2028);
  expect(month).toBeGreaterThanOrEqual(1);
  expect(month).toBeLessThanOrEqual(12);
  const openRoster = () => page.goto(`/roster/company?y=${year}&m=${month}`, {
    waitUntil: 'domcontentloaded', timeout: 60_000,
  });
  await signIn(page);
  const api = process.env.ROSTERNEX_AUDIT_API || new URL('/api', baseURL).href;
  const token = await page.evaluate(() => localStorage.getItem('rosternex_token'));
  const headers = { Authorization: `Bearer ${token}` };
  const list = await page.request.get(`${api}/rosters`, { headers });
  expect(list.ok()).toBe(true);
  expect((await list.json()).data.some((roster: { year: number; month: number }) => roster.year === year && roster.month === month)).toBe(false);

  await openRoster();
  const preflight = await page.request.get(`${api}/rosters/by-month?year=${year}&month=${month}`, { headers });
  expect(preflight.ok()).toBe(true);
  const empty = (await preflight.json()).data;
  expect(empty.roster.status).toBe('draft');
  expect(empty.entries).toHaveLength(0);
  expect(empty.versions).toHaveLength(0);
  const generation = page.waitForResponse((r) => r.url().endsWith('/rosters/generate') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  expect((await generation).status()).toBe(201);
  await expect(page.getByText(/100% coverage · 0 blocking/)).toBeVisible();
  const dataPath = `${api}/rosters/by-month?year=${year}&month=${month}`;
  const readRoster = async () => {
    const response = await page.request.get(dataPath, { headers });
    expect(response.status(), 'read persisted roster').toBe(200);
    return (await response.json()).data;
  };
  const roster = await readRoster();
  expect(roster.entries.length).toBeGreaterThan(800);
  const employees = (await (await page.request.get(`${api}/employees?limit=200`, { headers })).json()).data;
  let target;
  for (const entry of roster.entries) {
    if (entry.status !== 'working' || entry.allocations.length !== 1 ||
        roster.entries.filter((row: { date: string; employee: string }) => row.date === entry.date && row.employee === entry.employee).length !== 1) continue;
    const [allocation] = entry.allocations;
    const recommendation = await page.request.post(`${api}/rosters/${roster.roster._id}/recommend?year=${year}&month=${month}`, {
      headers,
      data: { date: entry.date, shiftCode: entry.shiftCode, brandId: allocation.brand, processId: allocation.process },
    });
    const candidates = (await recommendation.json()).data;
    if (candidates?.length) {
      target = { entry, employee: employees.find((e: { _id: string }) => e._id === entry.employee) };
      break;
    }
  }
  expect(target, 'fixture must contain an eligible backup').toBeDefined();
  const { entry, employee } = target!;
  const name = employee.name as string;
  const date = entry.date as string;
  const reason = `Browser functional audit ${year}-${month}`;
  console.log(`Demo allocation: ${employee.empCode} · ${name} · ${date} · ${entry.shiftCode}`);
  const cell = () => page.locator('td[title]').filter({ has: page.getByText(entry.shiftCode, { exact: true }) })
    .and(page.locator(`td[title^="${name} · ${date}"]`));
  await cell().click();
  await page.getByRole('checkbox', { name: 'Unlocked' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await cell().click();
  await expect(page.getByRole('checkbox', { name: 'Locked', exact: true })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Locked', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('link', { name: 'Leave & Time-off' }).click();
  await page.getByRole('button', { name: 'New request' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Employee').selectOption(employee._id);
  await form.getByLabel('Start date').fill(date);
  await form.getByLabel('End date').fill(date);
  await form.getByLabel('Reason').fill(reason);
  await form.getByRole('button', { name: 'Submit', exact: true }).click();
  const leave = page.getByRole('row').filter({ hasText: reason });
  await expect(leave.getByText('pending', { exact: true })).toBeVisible();
  await leave.getByRole('button', { name: 'Approve' }).click();
  await form.getByRole('button', { name: 'Confirm' }).click();
  await expect(leave.getByText('approved', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(leave.getByText('approved', { exact: true })).toBeVisible();

  await openRoster();
  expect((await readRoster()).roster.metrics.coveragePct).toBeLessThan(100);
  await decision(page, 'Submit for review');
  await expect(page.getByText('underReview', { exact: true })).toBeVisible();
  await decision(page, 'Approve');
  await expect(page.getByText('Status change failed')).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await decision(page, 'Request changes');
  await expect(page.getByText('draft', { exact: true })).toBeVisible();

  await cell().click();
  await expect(form.getByRole('button', { name: 'Remove allocation' })).toBeVisible();
  await form.getByRole('button', { name: 'Remove allocation' }).click();
  await form.getByLabel('Status').selectOption('leave');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await page.getByRole('link', { name: 'View conflicts' }).click();
  await page.getByLabel('Severity').selectOption('blocking');
  await page.locator('input[type=date]').fill(date);
  await page.getByRole('button', { name: 'Recommend backup' }).first().click();
  await form.getByRole('button', { name: 'Apply', exact: true }).first().click();
  await form.getByRole('button', { name: 'Apply backup', exact: true }).click();
  await expect(page.getByText('Backup applied', { exact: true })).toBeVisible();
  await openRoster();
  await expect(page.getByText(/100% coverage · 0 blocking/)).toBeVisible();
  await decision(page, 'Submit for review');
  await expect(page.getByText('underReview', { exact: true })).toBeVisible();
  await decision(page, 'Approve');
  await expect(page.getByText('approved', { exact: true })).toBeVisible();
  await decision(page, 'Publish');
  await expect(page.getByText('published', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('published', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await expect(form).toBeVisible();
  await form.getByRole('button', { name: 'Close dialog' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toBe(`roster-${year}-${month}.csv`);
});

test('pod lead can reload their dashboard, inspect permitted pages, and sign out on tablet', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await signIn(page, 'lead.cx');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View full audit log' })).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(2);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login/);
});

test('employee can open their dashboard and cancel a pending leave after refreshing', async ({ page, baseURL }) => {
  const local = baseURL && ['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname);
  await signIn(page, 'emp.cx');
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Employee dashboard' })).toBeVisible();
  await page.getByRole('link', { name: /Pending leave requests/ }).click();
  await expect(page.getByRole('heading', { name: 'Leave & time-off' })).toBeVisible();
  if (!local) return;
  await page.getByRole('button', { name: 'New request' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Start date').fill('2030-01-10');
  await dialog.getByLabel('End date').fill('2030-01-10');
  await dialog.getByLabel('Reason').fill('Employee cancellation audit');
  await dialog.getByRole('button', { name: 'Submit', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: 'Employee cancellation audit' });
  await expect(row.getByText('pending', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await row.getByRole('button', { name: 'Cancel request' }).click();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(row.getByText('cancelled', { exact: true })).toBeVisible();
});

test('manager creates a pod and persists an employee allocation and capacity edit', async ({ page, baseURL }) => {
  test.skip(!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Reference data edits require disposable MongoDB');
  await signIn(page);
  await page.getByRole('link', { name: 'Pods', exact: true }).click();
  await page.getByRole('button', { name: 'New pod' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill('AUDIT-POD');
  await dialog.getByLabel('Name').fill('Browser Audit Pod');
  await dialog.getByRole('button', { name: 'Save pod' }).click();
  await expect(page.getByRole('heading', { name: 'Browser Audit Pod' })).toBeVisible();

  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await page.getByRole('button', { name: 'New employee' }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Audit Employee');
  await dialog.getByLabel('Email').fill('audit-employee@example.test');
  await dialog.getByLabel('Employee code').fill('AUDIT-EMP');
  await dialog.getByLabel('Pod').selectOption({ label: 'Browser Audit Pod' });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const search = page.getByPlaceholder('Search name, code, email…');
  await search.fill('AUDIT-EMP');
  const row = page.getByRole('row').filter({ hasText: 'AUDIT-EMP' });
  await expect(row.getByText('Browser Audit Pod')).toBeVisible();
  await row.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Daily capacity (units)').fill('2.5');
  await dialog.getByLabel('Status').selectOption('inactive');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row.getByText('inactive')).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await search.fill('AUDIT-EMP');
  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(dialog.getByLabel('Daily capacity (units)')).toHaveValue('2.5');
  await expect(dialog.getByLabel('Status')).toHaveValue('inactive');
});

test('manager saves a brand calendar with its pod and configures process coverage', async ({ page, baseURL }) => {
  test.skip(!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Reference data edits require disposable MongoDB');
  await signIn(page);
  await page.getByRole('link', { name: 'Processes', exact: true }).click();
  await page.getByRole('button', { name: 'New process' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Audit response process');
  await dialog.getByLabel('Code', { exact: true }).fill('AUDIT-CS');
  await dialog.getByLabel('Default shift').selectOption('MOR');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'AUDIT-CS' }).getByText('MOR')).toBeVisible();
  await page.getByRole('link', { name: 'Brands', exact: true }).click();
  await page.getByRole('button', { name: 'New brand' }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Audit calendar brand');
  await dialog.getByLabel('Code', { exact: true }).fill('AUDIT-B');
  await dialog.getByLabel('Calendar type').selectOption('B');
  await dialog.getByLabel('Pod').selectOption({ label: 'Customer Experience Pod' });
  await dialog.getByLabel('Brand working weekday mon').check();
  await dialog.getByLabel('Brand working weekday tue').check();
  await dialog.getByRole('button', { name: 'Add date' }).click();
  await dialog.getByLabel('Exception date').fill('2026-12-06');
  await dialog.getByLabel('Exception action').selectOption('open');
  await dialog.getByLabel('Exception reason').fill('Browser-audited Sunday opening');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  const brandRow = page.getByRole('row').filter({ hasText: 'Audit calendar brand' });
  await brandRow.getByRole('button', { name: 'Edit' }).click();
  await expect(dialog.getByLabel('Brand working weekday mon')).toBeChecked();
  await expect(dialog.getByLabel('Brand working weekday tue')).toBeChecked();
  await expect(dialog.getByLabel('Brand working weekday sun')).not.toBeChecked();
  await expect(dialog.getByLabel('Exception date')).toHaveValue('2026-12-06');
  await expect(dialog.getByLabel('Exception action')).toHaveValue('open');
  await expect(dialog.getByLabel('Exception reason')).toHaveValue('Browser-audited Sunday opening');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('cell', { name: 'Audit calendar brand' }).click();
  await expect(dialog.getByText('Customer Experience Pod')).toBeVisible();
  await dialog.getByLabel('Rule process').selectOption({ label: 'Audit response process' });
  await dialog.getByLabel('Rule minimum staffing').fill('2');
  await dialog.getByLabel('Calendar override').selectOption('C');
  await dialog.getByLabel('Working weekday mon').check();
  await dialog.getByLabel('Working weekday tue').check();
  await dialog.getByLabel('Monday', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Add date' }).click();
  await dialog.getByLabel('Date', { exact: true }).fill('2026-12-06');
  await dialog.getByLabel('Action', { exact: true }).selectOption('open');
  await dialog.getByLabel('Minimum', { exact: true }).fill('3');
  await dialog.getByLabel('Reason', { exact: true }).fill('Browser-audited Sunday opening');
  await dialog.getByRole('button', { name: 'Save coverage rule' }).click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('cell', { name: 'Audit calendar brand' }).click();
  const rule = dialog.getByRole('row').filter({ hasText: 'Audit response process' });
  await expect(rule.getByRole('cell', { name: '2', exact: true })).toBeVisible();
  await expect(rule.getByRole('cell', { name: 'C', exact: true })).toBeVisible();
  await rule.getByRole('button', { name: 'Edit rule' }).click();
  await expect(dialog.getByLabel('Working weekday mon')).toBeChecked();
  await expect(dialog.getByLabel('Working weekday tue')).toBeChecked();
  await expect(dialog.getByLabel('Working weekday sun')).not.toBeChecked();
  await expect(dialog.getByLabel('Monday', { exact: true })).toHaveValue('2');
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue('2026-12-06');
  await expect(dialog.getByLabel('Action', { exact: true })).toHaveValue('open');
  await expect(dialog.getByLabel('Minimum', { exact: true })).toHaveValue('3');
  await expect(dialog.getByLabel('Reason', { exact: true })).toHaveValue('Browser-audited Sunday opening');
});

test('manager requests and approves comp-off and rejection persists after reload', async ({ page, baseURL }) => {
  test.skip(!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Leave decisions require disposable MongoDB');
  await signIn(page);
  await page.getByRole('link', { name: 'Leave & Time-off' }).click();
  await page.getByRole('button', { name: 'New request' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Employee').selectOption({ index: 1 });
  await dialog.getByLabel('Start date').fill('2030-02-04');
  await dialog.getByLabel('End date').fill('2030-02-04');
  await dialog.getByLabel('Reason').fill('Rejected browser request');
  await dialog.getByRole('button', { name: 'Submit', exact: true }).click();
  const leave = page.getByRole('row').filter({ hasText: 'Rejected browser request' });
  await leave.getByRole('button', { name: 'Reject' }).click();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(leave.getByText('rejected', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(leave.getByText('rejected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Comp-offs' }).click();
  await page.getByLabel('Employee').selectOption({ index: 1 });
  await page.getByLabel('Date').fill('2030-02-05');
  await page.getByLabel('Reason').fill('Audit comp-off approval');
  await page.getByRole('button', { name: 'Submit request' }).click();
  const comp = page.getByRole('row').filter({ hasText: 'Audit comp-off approval' });
  await comp.getByRole('button', { name: 'Approve' }).click();
  await expect(comp.getByText('approved', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Comp-offs' }).click();
  await expect(comp.getByText('approved', { exact: true })).toBeVisible();
});

test('manager creates and filters persisted primary and backup assignments', async ({ page, baseURL }) => {
  test.skip(!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Reference data edits require disposable MongoDB');
  await signIn(page);
  await page.getByRole('link', { name: 'Resource Allocation' }).click();
  for (const [type, date] of [['primary', '2031-01-01'], ['backup', '2031-01-02']]) {
    await page.getByRole('button', { name: 'New assignment' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Employee').selectOption({ index: 1 });
    await dialog.getByLabel('Brand', { exact: true }).selectOption({ index: 1 });
    await dialog.getByLabel('Type', { exact: true }).selectOption(type);
    await dialog.getByLabel('Start date').fill(date);
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: date });
    await expect(row.getByText(type, { exact: true })).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await row.getByRole('button', { name: 'Edit assignment' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit resource assignment' });
    await editDialog.getByLabel('End date').fill('2031-02-01');
    await editDialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(row.getByText('2031-02-01', { exact: true })).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByLabel('Assignment type').selectOption(type);
    await expect(row.getByText(type, { exact: true })).toBeVisible();
    await expect(row.getByText('2031-02-01', { exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Delete assignment' })).toHaveCount(0);
    await page.getByLabel('Assignment type').selectOption('');
  }
});

test('manager creates operating settings and persists a weekday availability change', async ({ page, baseURL }) => {
  test.skip(!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Settings writes require disposable MongoDB');
  await signIn(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'New shift' }).click();
  await dialog.getByLabel('Code', { exact: true }).fill('AUD-S');
  await dialog.getByLabel('Name', { exact: true }).fill('Audit shift');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Audit shift' })).toBeVisible();

  await page.getByRole('button', { name: 'Public holidays' }).click();
  await page.getByRole('button', { name: 'New holiday' }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Audit holiday');
  await dialog.getByLabel('Date', { exact: true }).fill('2032-01-01');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Audit holiday' })).toBeVisible();

  await page.getByRole('button', { name: 'Weekly-off rules' }).click();
  await page.getByRole('button', { name: 'New rule' }).click();
  await dialog.getByLabel('Scope').selectOption('employee');
  await dialog.getByLabel('Employee').selectOption({ index: 1 });
  await dialog.getByLabel('Off day').selectOption('mon');
  await dialog.getByLabel('Notes').fill('Browser audit weekly-off rule');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText('Rule created', { exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Skills', exact: true }).click();
  await page.getByRole('button', { name: 'New skill' }).click();
  await dialog.getByLabel('Code', { exact: true }).fill('AUD-SKILL');
  await dialog.getByLabel('Name', { exact: true }).fill('Audit skill');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Audit skill' })).toBeVisible();
  await page.getByRole('button', { name: 'Availability', exact: true }).click();
  const weekday = page.getByRole('checkbox', { name: / sat$/ }).first();
  await expect(weekday).toBeVisible();
  const before = await weekday.isChecked();
  const label = await weekday.getAttribute('aria-label');
  await weekday.click();
  await expect(page.getByText('Availability updated', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Availability', exact: true }).click();
  const saved = page.getByRole('checkbox', { name: label!, exact: true });
  if (before) await expect(saved).not.toBeChecked();
  else await expect(saved).toBeChecked();
});
