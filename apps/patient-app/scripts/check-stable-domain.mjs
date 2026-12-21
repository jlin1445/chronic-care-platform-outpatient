import { chromium } from '@playwright/test';

const base = 'https://care.jlin10254.ccwu.cc';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
const failures = [];
page.on('requestfailed', (request) => {
  failures.push(`${request.method()} ${request.url()} ${request.failure()?.errorText}`);
});

await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
await page.getByLabel('手机号').fill('13800000002');
await page.getByLabel('验证码').fill('123456');
await page.getByRole('button', { name: '登录', exact: true }).click();
await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/consent', {
  timeout: 15000,
});
if (new URL(page.url()).pathname === '/consent') {
  const boxes = page.getByRole('checkbox');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole('button', { name: '同意并开始' }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 15000 });
}

await page.getByRole('link', { name: '我的', exact: true }).click();
await page.getByRole('heading', { name: '我的疾病' }).waitFor({ timeout: 15000 });
const body = await page.locator('body').innerText();
if (body.includes('网络连接失败')) {
  throw new Error('Profile still shows 网络连接失败');
}
await page.screenshot({ path: 'screenshots/09-stable-domain-profile.png', fullPage: true });
console.log(`PROFILE_OK url=${page.url()} failures=${failures.length}`);
if (failures.length) console.log(failures.join('\n'));
await browser.close();
