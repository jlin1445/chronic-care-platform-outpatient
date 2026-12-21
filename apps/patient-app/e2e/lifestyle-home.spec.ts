import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('patient opens lifestyle check-in from home', async ({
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
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole('heading', { name: '今天的小计划' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: /健康生活方式/ })
    .click();
  await expect(
    page.getByRole('heading', { name: '健康生活', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '每周健康生活打卡' }),
  ).toBeVisible();
});
