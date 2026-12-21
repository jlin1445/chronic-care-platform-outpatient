import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('patient sees BMI while recording weight and weight/BMI trend', async ({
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

  await page.goto('/login');
  await page.getByLabel('手机号').fill('13800000001');
  await page.getByLabel('密码').fill('Patient123');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole('link', { name: '记录', exact: true }).click();
  await page.getByRole('tab', { name: '体重', exact: true }).click();
  await page.getByText('如何正确测量腰围？').click();
  await expect(page.getByText(/肚脐水平/).first()).toBeVisible();
  await expect(page.getByText(/呼气末/).first()).toBeVisible();
  await page.getByLabel('体重（kg）').fill('75');
  await page.getByLabel('腰围（cm，可选）').fill('96');
  await page.getByLabel('空腹并排空膀胱').check();
  await page.getByLabel('正常呼气末测量，未收腹屏气').check();
  await page.getByLabel('软尺贴合皮肤但不勒紧').check();
  await expect(page.getByText('标准测量', { exact: true })).toBeVisible();
  const bmiCell = page.locator('.metric-cell').filter({ hasText: 'BMI' });
  await expect(bmiCell.locator('strong')).toHaveText('26');
  await expect(page.getByText('超重', { exact: true })).toBeVisible();
  await expect(page.getByText('中心性肥胖', { exact: true })).toBeVisible();
  await expect(page.getByText('0.565', { exact: true })).toBeVisible();
  await expect(page.getByText('风险升高', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page).toHaveURL(/\/result/);

  await page.goto('/trends');
  await page.getByRole('tab', { name: '体重 / BMI' }).click();
  await expect(
    page.getByRole('heading', { name: '近 30 天体重与 BMI' }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: '近 30 天体重与 BMI 双折线图' }),
  ).toBeVisible();
  await expect(page.getByText('最新 BMI')).toBeVisible();
});
