import { expect, test, type Browser, type Page } from '@playwright/test';

const PROFILES = [
  { name: 'desktop', width: 1440, height: 900, ua: undefined },
  { name: 'tablet', width: 820, height: 1180, ua: undefined },
  { name: 'mobile', width: 390, height: 844, ua: undefined },
  {
    name: 'wechat-h5',
    width: 390,
    height: 844,
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36 MicroMessenger/8.0.50',
  },
];

async function newPage(browser: Browser, profile: (typeof PROFILES)[number]) {
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: profile.width, height: profile.height },
    userAgent: profile.ua,
    isMobile: profile.width < 900,
    hasTouch: profile.width < 900,
  });
  return { context, page: await context.newPage() };
}

async function login(page: Page, wechat: boolean) {
  await page.goto(wechat ? '/wechat-login' : '/login');
  await page.getByLabel(wechat ? '医护手机号' : '手机号').fill('13900000001');
  await page.getByLabel('密码').fill('Doctor1234');
  await page.getByRole('button', { name: wechat ? '微信 H5 登录' : '登录', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30000 });
  await expect(page.getByRole('heading', { name: '今日工作' })).toBeVisible({ timeout: 20000 });
}

for (const profile of PROFILES) {
  test(`clinician ${profile.name} login, worklist, patient list and back`, async ({ browser }) => {
    const { context, page } = await newPage(browser, profile);
    try {
      await login(page, profile.name === 'wechat-h5');
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 3);

      await page.goto('/patients');
      await expect(page.getByText('我的患者', { exact: true })).toBeVisible({ timeout: 20000 });
      await page.goBack();
      await expect(page.getByRole('heading', { name: '今日工作' })).toBeVisible({ timeout: 20000 });
    } finally {
      await context.close();
    }
  });
}
