import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('patient opens a waist retest task from the task page', async ({
  page,
  request,
}) => {
  const login = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13800000001', password: 'Patient123' },
  });
  const token = (await login.json()).accessToken as string;
  const headers = { Authorization: `Bearer ${token}` };
  await request.post(`${API}/me/consents`, {
    headers,
    data: {
      purpose: 'care',
      version: 'v1-draft',
      scope: { data: ['health'], recipients: ['care_team'] },
    },
  });
  await request.put(`${API}/me/baseline`, {
    headers,
    data: { heightCm: 170, weightKg: 70, waistCm: 95, sex: 'male' },
  });
  await request.post(`${API}/me/measurements`, {
    headers,
    data: {
      type: 'weight',
      measuredAt: new Date().toISOString(),
      source: 'patient',
      values: { weightKg: 75 },
      context: { waistCm: 96 },
    },
  });

  await page.goto('/login');
  await page.getByLabel('手机号').fill('13800000001');
  await page.getByLabel('密码').fill('Patient123');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('button', { name: '查看全部待办' }).click();
  await expect(page.getByRole('heading', { name: '待办任务' })).toBeVisible();
  await expect(page.getByText('腰围复测', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '去记录体重和腰围' }).click();
  await expect(page).toHaveURL(/\/record\?type=weight/);
  await expect(
    page.getByRole('heading', { name: '记录一次体重' }),
  ).toBeVisible();
});
