import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('post-meal glucose requires and saves meal start time', async ({
  page,
  request,
}) => {
  const login = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13800000001', password: 'Patient123' },
  });
  const token = (await login.json()).accessToken as string;
  await request.post(`${API}/me/consents`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      purpose: 'care',
      version: 'v1-draft',
      scope: { data: ['health'], recipients: ['care_team'] },
    },
  });

  await page.goto('/login');
  await page.getByLabel('手机号').fill('13800000001');
  await page.getByLabel('密码').fill('Patient123');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/consent');
  if (new URL(page.url()).pathname === '/consent') {
    const boxes = page.getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole('button', { name: '同意并开始' }).click();
  }

  await page.goto('/record?type=glucose');
  await page.getByLabel('血糖测量时点').selectOption('post_meal_2h');
  await expect(
    page.getByText('系统将按测量时间前 2 小时自动计算进餐开始时间。'),
  ).toBeVisible();
  await expect(page.getByLabel('进餐开始时间')).toHaveCount(0);

  await page.getByLabel('测量时间').fill('2026-12-03T09:40');
  await page.getByLabel('血糖值').fill('7.5');
  await page.getByLabel('降糖药使用情况').selectOption('no');
  await page.getByRole('button', { name: '提交记录' }).click();

  await expect(page).toHaveURL(/\/result/, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: '记下了，辛苦了' })).toBeVisible();
});

