import { chromium } from '@playwright/test';

const BASE = process.env.WEB_BASE || 'https://rosternex.vercel.app';
const API = process.env.API_BASE || 'https://rosternex-api.onrender.com/api';
const PASSWORD = process.env.ROSTERNEX_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set ROSTERNEX_DEMO_PASSWORD from the public demo credentials in README.md');
let failures = 0;
let passes = 0;
function check(name, cond, extra = '') {
  if (!cond) failures++;
  else passes++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
}

async function login(page, email = 'manager@rosternex.demo') {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const apiFailures = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('response', (r) => {
  if (r.url().startsWith(API + '/') && r.status() >= 500) {
    apiFailures.push(`${r.status()} ${r.url()}`);
  }
});

try {
  await login(page);
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 30000 });
  check('production login reaches dashboard', true);
  check('dashboard shows Active employees', await page.getByText('Active employees').first().isVisible());

  await page.goto(`${BASE}/roster/company?y=2026&m=12`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: /company-wise roster/i }).waitFor({ timeout: 30000 });
  await page.getByText('GEN').first().waitFor({ timeout: 45000 });
  check('company roster loads working entries', true);
  await page.getByText(/Working \/ day/).first().waitFor({ timeout: 30000 });
  check('roster shows Working / day', true);

  for (const [view, label] of [['pod', 'Pod'], ['brand', 'Brand'], ['process', 'Process'], ['employee', 'Employee']]) {
    await page.goto(`${BASE}/roster/${view}?y=2026&m=12`);
    await page.getByRole('heading', { name: new RegExp(`${view}-wise roster`, 'i') }).waitFor();
    const filter = page.getByLabel(label, { exact: true });
    await filter.locator('option').nth(1).waitFor({ state: 'attached' });
    await filter.selectOption({ index: view === 'employee' ? 1 : 0 });
    await page.getByRole('columnheader', { name: 'Employee' }).waitFor();
    check(`${view} roster displays filtered rows`, await page.getByRole('row').count() > 1);
  }

  await page.goto(`${BASE}/conflicts`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Conflict center' }).waitFor({ timeout: 30000 });
  check('conflict center loads', true);
  await page.getByRole('combobox').filter({ has: page.getByRole('option', { name: 'December' }) }).selectOption('12');
  await page.getByRole('combobox').filter({ has: page.getByRole('option', { name: '2026' }) }).selectOption('2026');
  await page.getByLabel('Severity').selectOption('warning');
  await page
    .locator('span')
    .filter({ hasText: /^Preference violation$/ })
    .first()
    .waitFor({ timeout: 30000 });
  check('warning filter returns preference conflicts', true);

  await page.goto(`${BASE}/audit`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Audit log' }).waitFor({ timeout: 30000 });
  await page.getByLabel('Action').selectOption('roster.generate');
  await page.getByRole('cell', { name: 'roster.generate' }).first().waitFor({ timeout: 30000 });
  check('audit log shows roster.generate', true);

  await page.goto(`${BASE}/roster/company?y=2026&m=12`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  check('browser downloads a CSV', (await download).suggestedFilename().endsWith('.csv'));

  check('no client-side exceptions', pageErrors.length === 0, pageErrors.join('; '));
  check('no 5xx API responses', apiFailures.length === 0, apiFailures.join('; '));
} catch (err) {
  failures++;
  console.log('FAIL  desktop flow:', err.message);
}

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mpage = await mobile.newPage();
const mobileErrors = [];
mpage.on('pageerror', (e) => mobileErrors.push(e.message));
try {
  await login(mpage);
  await mpage.goto(`${BASE}/roster/company?y=2026&m=12`, { waitUntil: 'domcontentloaded' });
  await mpage.getByRole('heading', { name: /company-wise roster/i }).waitFor({ timeout: 30000 });
  const overflow = await mpage.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  check('mobile page has no horizontal overflow', overflow <= 2, String(overflow));
  await mpage.getByRole('button', { name: 'Open navigation' }).click();
  await mpage.getByRole('link', { name: 'Conflict Center' }).click();
  await mpage.getByRole('heading', { name: 'Conflict center' }).waitFor({ timeout: 30000 });
  check('mobile burger navigation works', true);
  check('mobile has no client-side exceptions', mobileErrors.length === 0, mobileErrors.join('; '));
} catch (err) {
  failures++;
  console.log('FAIL  mobile flow:', err.message);
}

for (const [email, url] of [['lead.cx@rosternex.demo', '/roster/company'], ['emp.cx@rosternex.demo', '/my-roster']]) {
  const roleContext = await browser.newContext();
  const rolePage = await roleContext.newPage();
  try {
    await login(rolePage, email);
    await rolePage.goto(`${BASE}/audit`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await rolePage.waitForURL((location) => location.pathname === url);
    await rolePage.getByRole('heading', { name: /roster/i }).first().waitFor();
    check(`${email} signs in and is redirected from Audit`, true);
    check(`${email} has no Generate control`, await rolePage.getByRole('button', { name: 'Generate', exact: true }).count() === 0);
  } catch (error) {
    check(`${email} browser role flow`, false, error.message);
  } finally {
    await roleContext.close();
  }
}

await browser.close();
console.log(`\nRESULT ${passes} passed, ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);

