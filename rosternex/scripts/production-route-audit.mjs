import { chromium } from '@playwright/test';

const base = process.env.WEB_BASE || 'https://rosternex.vercel.app';
const password = process.env.ROSTERNEX_DEMO_PASSWORD;
if (!password) throw new Error('Set ROSTERNEX_DEMO_PASSWORD to the public demo password.');
const browser = await chromium.launch();
const common = [['/notifications', 'Notifications'], ['/leaves', 'Leave & time-off']];
const rosterViews = ['company', 'pod', 'brand', 'process', 'employee']
  .map(view => [`/roster/${view}?y=2026&m=12`, `${view}-wise roster`]);
const managerPages = [
  ['/','Dashboard'], ['/employees','Employees'], ['/brands','Brands'], ['/processes','Processes'],
  ['/pods','Pods'], ['/assignments','Resource allocation'], ['/settings','Settings'], ['/audit','Audit log'],
  ['/conflicts?y=2026&m=12','Conflict center'], ...rosterViews, ...common,
];
const profiles = [
  ['manager', managerPages],
  ['lead.cx', managerPages.filter(([path]) => !['/settings', '/audit'].includes(path)).concat([['/my-roster?y=2026&m=12','Employee-wise roster']])],
  ['emp.cx', [['/employee-dashboard','Employee dashboard'], ['/my-roster?y=2026&m=12','Employee-wise roster'], ...common]],
];
let failures = 0;
try {
  const guest = await browser.newPage();
  await guest.goto(base + '/notifications', { waitUntil: 'domcontentloaded' });
  await guest.waitForURL(url => url.pathname === '/login');
  console.log('PASS guest inbox redirects to sign-in');
  await guest.close();
  for (const [role, paths] of profiles) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/api/') && response.status() >= 500) errors.push(`${response.status()} ${path}`);
    });
    try {
      await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
      await page.getByLabel('Email').fill(role + '@rosternex.demo');
      await page.getByLabel('Password').fill(password);
      const inbox = page.waitForResponse(response => new URL(response.url()).pathname === '/api/notifications');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForURL(url => url.pathname !== '/login');
      await page.locator('header').getByRole('link', { name: 'Notifications' }).click();
      const result = await inbox;
      if (!result.ok()) throw new Error(`Inbox API returned ${result.status()}`);
      const { data, meta } = await result.json();
      await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
      await page.getByText(`${meta.unread} unread`, { exact: true }).waitFor();
      console.log(`PASS ${role} toolbar → inbox (${data.length} notifications, ${meta.unread} unread)`);
      for (const [path, title] of paths) {
        try {
          await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 30_000 });
          await page.getByRole('heading', { name: new RegExp(`^${title}$`, 'i') }).waitFor({ timeout: 20_000 });
          console.log(`PASS ${role} ${path}`);
        } catch (error) {
          failures++;
          console.log(`FAIL ${role} ${path} ${error.message.split('\n')[0]}`);
        }
      }
      if (errors.length) { failures++; console.log(`FAIL ${role} ${errors.join(' | ')}`); }
    } catch (error) {
      failures++;
      console.log(`FAIL ${role} ${error.message.split('\n')[0]}`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
console.log(`Route audit failures: ${failures}`);
process.exitCode = failures ? 1 : 0;
