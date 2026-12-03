import { test, expect, type Page } from '@playwright/test';

const MANAGER = { email: 'manager@rosternex.demo', password: 'Demo@12345' };
const EMPLOYEE = { email: 'emp.cx@rosternex.demo', password: 'Demo@12345' };

async function login(page: Page, account: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
}

test.describe('authentication', () => {
  test('manager can log in and sees the dashboard', async ({ page }) => {
    await login(page, MANAGER);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('Active employees')).toBeVisible();
    await expect(page.getByText('Coverage')).toBeVisible();
    await expect(page.getByText('manager@rosternex.demo').first()).toBeVisible();
  });

  test('invalid credentials show an error', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('manager@rosternex.demo');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
  });

  test('unauthenticated access redirects to login', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('roster views', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, MANAGER);
  });

  test('company-wide roster renders the grid with working entries', async ({ page }) => {
    await page.goto('/roster/company');
    await expect(page.getByRole('heading', { name: /company-wise roster/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Employee' })).toBeVisible();
    // at least one employee row with a working shift label
    await expect(page.getByText('GEN').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Working \/ day/)).toBeVisible();
  });

  test('pod-wise roster filters employees by pod', async ({ page }) => {
    await page.goto('/roster/pod');
    await expect(page.getByRole('heading', { name: /pod-wise roster/i })).toBeVisible();
    await expect(page.getByLabel('Pod')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Employee' })).toBeVisible();
  });

  test('brand-wise roster shows brand allocations', async ({ page }) => {
    await page.goto('/roster/brand');
    await expect(page.getByRole('heading', { name: /brand-wise roster/i })).toBeVisible();
    await expect(page.getByLabel('Brand')).toBeVisible();
  });

  test('process-wise roster renders', async ({ page }) => {
    await page.goto('/roster/process');
    await expect(page.getByRole('heading', { name: /process-wise roster/i })).toBeVisible();
    await expect(page.getByLabel('Process')).toBeVisible();
  });

  test('employee-wise roster shows a single employee', async ({ page }) => {
    await page.goto('/roster/employee');
    await expect(page.getByRole('heading', { name: /employee-wise roster/i })).toBeVisible();
    await expect(page.getByLabel('Employee')).toBeVisible();
  });

  test('roster cell opens the manual edit dialog', async ({ page }) => {
    await page.goto('/roster/company');
    await expect(page.getByText('GEN').first()).toBeVisible({ timeout: 15_000 });
    // click a working cell (has GEN label inside a td with title containing click to edit)
    const cell = page.locator('td[title*="click to edit"]').first();
    await cell.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Allocations').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('conflict center', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, MANAGER);
  });

  test('lists conflicts with severity filters', async ({ page }) => {
    await page.goto('/conflicts');
    await expect(page.getByRole('heading', { name: 'Conflict center' })).toBeVisible();
    await expect(page.getByText('Blocking').first()).toBeVisible();
    await expect(page.getByText('Warnings').first()).toBeVisible();
    // December roster generates preference warnings
    await expect(page.getByText(/warnings/i).first()).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Severity').selectOption('warning');
    await expect(
      page.locator('span').filter({ hasText: /^Preference violation$/ }).first()
    ).toBeVisible({ timeout: 15_000 });
  });

  test('revalidate action recomputes conflicts', async ({ page }) => {
    await page.goto('/conflicts');
    const revalidate = page.getByRole('button', { name: /Revalidate/ });
    await expect(revalidate).toBeVisible({ timeout: 15_000 });
    await revalidate.click();
    await expect(page.getByText('Revalidated').first()).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('leave workflow', () => {
  test('manager can view and decide leave requests', async ({ page }) => {
    await login(page, MANAGER);
    await page.goto('/leaves');
    await expect(page.getByRole('heading', { name: 'Leave & time-off' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Employee' })).toBeVisible();

    await page.getByRole('button', { name: 'New request' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Employee').selectOption({ index: 1 });
    await dialog.getByLabel('Start date').fill('2028-11-10');
    await dialog.getByLabel('End date').fill('2028-11-10');
    await dialog.getByLabel('Reason').fill('Approval regression');
    await dialog.getByRole('button', { name: 'Submit', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: 'Approval regression' });
    await expect(row.getByText('pending', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Approve' }).click();
    await dialog.getByRole('button', { name: 'Confirm' }).click();
    await expect(row.getByText('approved', { exact: true })).toBeVisible();
  });

  test('comp-off tab renders requests', async ({ page }) => {
    await login(page, MANAGER);
    await page.goto('/leaves');
    await page.getByRole('button', { name: 'Comp-offs' }).click();
    await expect(page.getByText('Comp-off requests').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Request comp-off' })).toBeVisible();
  });
});

test.describe('management pages', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, MANAGER);
  });

  test('employees page lists seeded employees', async ({ page }) => {
    await page.goto('/employees');
    await expect(page.getByRole('heading', { name: 'Employees' })).toBeVisible();
    await expect(page.getByText('Aarav Sharma').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('EMP001').first()).toBeVisible();
  });

  test('brands page shows operating rules detail', async ({ page }) => {
    await page.goto('/brands');
    await expect(page.getByRole('heading', { name: 'Brands' })).toBeVisible();
    await page.getByRole('cell', { name: /AeroPack/ }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Operating rules').first()).toBeVisible();
  });

  test('assignments page lists resource allocations', async ({ page }) => {
    await page.goto('/assignments');
    await expect(page.getByRole('heading', { name: 'Resource allocation' })).toBeVisible();
    await expect(page.getByText(/assignments ·/).first()).toBeVisible({ timeout: 15_000 });
  });

  test('settings exposes shifts, holidays and weekly-off rules', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Code' }).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /Public holidays/ }).click();
    await expect(page.getByRole('columnheader', { name: 'Name' })).toBeVisible();
    await page.getByRole('button', { name: /Weekly-off rules/ }).click();
    await expect(page.getByRole('columnheader', { name: 'Off day' })).toBeVisible();
  });

  test('audit log records sign-in activity', async ({ page }) => {
    await page.goto('/audit');
    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    await page.getByLabel('Action').selectOption('login');
    await expect(page.getByRole('cell', { name: 'login', exact: true }).first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('role restrictions', () => {
  test('employee role lands on my-roster without manager nav', async ({ page }) => {
    await login(page, EMPLOYEE);
    await expect(page).toHaveURL(/\/my-roster|\/roster/);
    await expect(page.getByRole('link', { name: 'Employees' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Conflict Center' })).toHaveCount(0);
  });

  test('employee is blocked from manager routes', async ({ page }) => {
    await login(page, EMPLOYEE);
    await page.goto('/employees');
    await expect(page).toHaveURL(/\/my-roster/);
    await expect(page.getByRole('link', { name: 'Audit Log' })).toHaveCount(0);
  });
});

test.describe('responsive layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('mobile: burger navigation works and the page does not overflow', async ({ page }) => {
    await login(page, MANAGER);
    await page.goto('/roster/company');
    await expect(page.getByRole('heading', { name: /company-wise roster/i })).toBeVisible();

    // The roster table scrolls inside its own container; the page itself must not.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);

    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('link', { name: 'Conflict Center' }).click();
    await expect(page.getByRole('heading', { name: 'Conflict center' })).toBeVisible();
  });
});
