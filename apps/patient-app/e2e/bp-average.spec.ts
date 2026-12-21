import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('patient records one BP reading without duplicate entries', async ({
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
  await page.getByRole('link', { name: '记录', exact: true }).click();
  await page.getByLabel('收缩压（高压）').fill('128');
  await page.getByLabel('舒张压（低压）').fill('80');
  await page.getByLabel('脉搏（可选）', { exact: true }).fill('70');
  await page.getByLabel('服药状态').selectOption('before');
  await page.getByLabel('测量场景').selectOption('home');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page).toHaveURL(/\/result/);
  await expect(page.getByRole('heading', { name: '记下了，辛苦了' })).toBeVisible();

  const list = await request.get(`${API}/me/measurements?type=blood_pressure`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await list.json();
  const latest = body[0] as {
    values: { systolic: number; diastolic: number; pulse: number };
  };
  expect(latest.values).toMatchObject({ systolic: 128, diastolic: 80, pulse: 70 });
});

