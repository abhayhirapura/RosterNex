import { test, expect, type Page } from '@playwright/test';
import mongoose from 'mongoose';

const roles = ['manager', 'lead.cx', 'emp.cx'] as const;
const notificationEndpoint = /\/api\/notifications$/;

async function login(page: Page, role: typeof roles[number]) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(`${role}@rosternex.demo`);
  await page.getByLabel('Password').fill(process.env.ROSTERNEX_DEMO_PASSWORD || 'Demo@12345');
  const inbox = page.waitForResponse(notificationEndpoint);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  return inbox;
}

async function openInbox(page: Page) {
  await page.locator('header').getByRole('link', { name: 'Notifications' }).click();
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
}

for (const role of roles) {
  test(`${role} opens the inbox from the cached header query and refreshes`, async ({ page }) => {
    const crashes: string[] = [];
    page.on('pageerror', error => crashes.push(error.message));
    const response = await login(page, role);
    expect(response.status()).toBe(200);
    const { data, meta } = await response.json();
    await openInbox(page);
    await expect(page.getByText(`${meta.unread} unread`, { exact: true })).toBeVisible();
    if (data.length === 0) await expect(page.getByText('No notifications', { exact: true })).toBeVisible();
    else await expect(page.getByText(data[0].title, { exact: true }).first()).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await expect(page.getByText(`${meta.unread} unread`, { exact: true })).toBeVisible();
    expect(crashes).toEqual([]);
  });
}

test('slow inbox loading and a malformed response stay visible, with retry on error', async ({ page }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let phase: 'unavailable' | 'invalid' | 'recovered' = 'unavailable';
  await page.route(notificationEndpoint, async route => {
    if (phase === 'unavailable') {
      await gate;
      return route.fulfill({ status: 503, json: { success: false, error: { message: 'Service unavailable' } } });
    }
    if (phase === 'invalid') {
      return route.fulfill({ status: 200, json: { success: true, data: {} } });
    }
    return route.fulfill({ status: 200, json: { success: true, data: [], meta: { unread: 0 } } });
  });
  const loginRequest = login(page, 'manager');
  try {
    await openInbox(page);
    await expect(page.getByRole('status', { name: 'Loading notifications' })).toBeVisible();
  } finally {
    release();
  }
  await loginRequest;
  await expect(page.getByRole('alert')).toContainText('Service unavailable');
  phase = 'invalid';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toContainText('invalid notification list');
  phase = 'recovered';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No notifications', { exact: true })).toBeVisible();
});

test('inbox rejects an expired session and goes to sign-in', async ({ page }) => {
  await page.route(notificationEndpoint, route => route.fulfill({
    status: 401, json: { success: false, error: { message: 'Invalid session' } },
  }));
  expect((await login(page, 'manager')).status()).toBe(401);
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('rosternex_token'))).toBeNull();
});

test('single and bulk read persist in MongoDB, update the header and open a legacy link', async ({ page, baseURL }) => {
  const uri = process.env.MONGODB_URI;
  test.skip(!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)
    || (!process.env.CI && !uri?.includes('/rosternex-audit')) || !uri || !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\//.test(uri), 'Requires a local test MongoDB');
  const db = await mongoose.createConnection(uri!).asPromise();
  try {
    const users = db.collection('users');
    const records = db.collection('notifications');
    const account = await users.findOne({ email: 'emp.cx@rosternex.demo' });
    expect(account).not.toBeNull();
    const ids = await records.insertMany(['First inbox audit item', 'Second inbox audit item'].map((title, index) => ({
      title, user: account!._id, body: 'Disposable browser audit notification', type: 'leave',
      link: index === 0 ? '/leave' : '/my-roster', read: false, createdAt: new Date(), updatedAt: new Date(),
    })));
    try {
      const response = await login(page, 'emp.cx');
      const total = (await response.json()).meta.unread;
      expect(total).toBeGreaterThanOrEqual(2);
      await openInbox(page);
      await expect(page.locator('header').getByRole('link', { name: 'Notifications' })).toContainText(String(total));
      const item = page.locator('div.divide-y > div').filter({ hasText: 'First inbox audit item' });
      await item.getByRole('button', { name: 'Mark as read', exact: true }).click();
      await expect(page.getByText(`${total - 1} unread`, { exact: true })).toBeVisible();
      expect((await records.findOne({ _id: ids.insertedIds[0] }))?.read).toBe(true);
      expect((await records.findOne({ _id: ids.insertedIds[1] }))?.read).toBe(false);
      await item.getByRole('link', { name: /Open/ }).click();
      await expect(page).toHaveURL(/\/leaves$/);
      await openInbox(page);
      await page.getByRole('button', { name: 'Mark all as read' }).click();
      await expect(page.getByText('0 unread', { exact: true })).toBeVisible();
      await expect(page.locator('header').getByRole('link', { name: 'Notifications' })).toHaveText('');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('0 unread', { exact: true })).toBeVisible();
      expect(await records.countDocuments({ _id: { $in: Object.values(ids.insertedIds) }, read: true })).toBe(2);
    } finally {
      await records.deleteMany({ _id: { $in: Object.values(ids.insertedIds) } });
    }
  } finally {
    await db.close();
  }
});

test('a rendering failure displays a page fallback and keeps inbox navigation working', async ({ page }) => {
  await page.route(/\/api\/employees\?limit=200$/, route => route.fulfill({
    status: 200, json: { success: true, data: {} },
  }));
  await login(page, 'manager');
  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This page could not be displayed');
  await openInbox(page);
  await expect(page.getByText(/unread$/).first()).toBeVisible();
});
