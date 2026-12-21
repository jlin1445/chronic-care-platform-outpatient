import { expect, test, type Page } from '@playwright/test';

const PHONE = '13800000001';
const PASSWORD = 'Patient123';

async function login(page: Page): Promise<void> {
  await page.getByLabel('手机号').fill(PHONE);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(
    (url) => url.pathname === '/' || url.pathname === '/consent',
    { timeout: 60_000 },
  );
  await page
    .waitForURL((url) => url.pathname === '/consent', { timeout: 5000 })
    .catch(() => {});
  if (new URL(page.url()).pathname === '/consent') {
    const boxes = page.getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole('button', { name: '同意并开始' }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 });
  }
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 30_000,
  });
}

test('patient can log in on a slow 3G profile', async ({ page, context }) => {
  test.setTimeout(120_000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  });

  const started = Date.now();
  await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await expect(
    page.getByRole('heading', { name: '登录', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  const shellMs = Date.now() - started;

  await login(page);
  const totalMs = Date.now() - started;

  // Generous budgets for a 400 kbps / 400 ms RTT emulation on a dev server.
  expect(shellMs).toBeLessThan(20_000);
  expect(totalMs).toBeLessThan(60_000);
  console.log(`slow-3g shell=${shellMs}ms total=${totalMs}ms`);
});
