import { expect, test } from '@playwright/test';

test('admin fullscreen dashboard fits without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('http://127.0.0.1:5175/');
  await page.locator('#phone').fill('13900000000');
  await page.locator('#password').fill('SuperPass2026!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.locator('#app-view')).toBeVisible();
  await page.locator('#tab-overview').click();
  await expect(page.locator('#dash-title')).toContainText('慢病管理系统平台');

  await page.locator('#dash-fullscreen').click();
  await expect(page.locator('body')).toHaveClass(/dashboard-fullscreen/);
  await page.waitForTimeout(700);

  const metrics = await page.evaluate(() => {
    const dashboard = document.querySelector('.dashboard');
    if (!dashboard) throw new Error('dashboard missing');
    const rect = dashboard.getBoundingClientRect();
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
    };
  });
  console.log('FULLSCREEN_METRICS', JSON.stringify(metrics));
  expect(metrics.rect.left).toBeGreaterThanOrEqual(-2);
  expect(metrics.rect.right).toBeLessThanOrEqual(metrics.innerWidth + 2);
  expect(metrics.rect.top).toBeGreaterThanOrEqual(-2);
  expect(metrics.rect.bottom).toBeLessThanOrEqual(metrics.innerHeight + 2);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 2);

  await page.screenshot({ path: 'test-results/admin-fullscreen.png', fullPage: false });
  await page.locator('#dash-fullscreen').click();
  await expect(page.locator('body')).not.toHaveClass(/dashboard-fullscreen/);
});

