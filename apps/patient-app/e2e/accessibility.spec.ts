import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PHONE = '13800000001';
const PASSWORD = 'Patient123';

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('手机号').fill(PHONE);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(
    (url) => url.pathname === '/' || url.pathname === '/consent',
  );
  await page
    .waitForURL((url) => url.pathname === '/consent', { timeout: 5000 })
    .catch(() => {});
  if (new URL(page.url()).pathname === '/consent') {
    const boxes = page.getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole('button', { name: '同意并开始' }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 8000 });
  }
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();
}

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations
    .filter((item) => item.impact === 'critical' || item.impact === 'serious')
    .map((item) => ({
      id: item.id,
      impact: item.impact,
      help: item.help,
      targets: item.nodes.flatMap((node) => node.target),
    }));
}

test('login page has no serious accessibility violations', async ({ page }) => {
  await page.goto('/login');
  await expect(
    page.getByRole('heading', { name: '登录', exact: true }),
  ).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test('home and record pages pass mobile accessibility scan', async ({ page }) => {
  await login(page);
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('link', { name: '记录', exact: true }).click();
  await expect(page).toHaveURL(/\/record/);
  expect(await seriousViolations(page)).toEqual([]);
});

test('home does not overflow on a 320px-wide device', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);
});

test('home does not overflow at 200% text size', async ({ page }) => {
  await login(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);
});
