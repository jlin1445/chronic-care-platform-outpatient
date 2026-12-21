import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('other record adds HbA1c and C-peptide references and status colors', async ({
  page,
  request,
}) => {
  const login = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13800000001', password: 'Patient123' },
  });
  expect(login.ok()).toBeTruthy();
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

  await page.goto('/other');
  await expect(
    page.getByRole('heading', { name: '血脂、尿酸、糖化血红蛋白与 C 肽' }),
  ).toBeVisible();

  const hba1cField = page.locator('label.lab-field', {
    hasText: '糖化血红蛋白 HbA1c',
  });
  const hba1c = hba1cField.getByRole('textbox');
  await expect(hba1cField).toContainText('正常参考：4.0–5.6 %');
  await hba1c.fill('7.1');
  await expect(hba1cField).toHaveClass(/is-high/);
  await expect(hba1cField).toContainText('高于参考');

  await hba1c.fill('3.5');
  await expect(hba1cField).toHaveClass(/is-low/);
  await expect(hba1cField).toContainText('低于参考');

  await hba1c.fill('5.5');
  await expect(hba1cField).toHaveClass(/is-normal/);
  await expect(hba1cField).toContainText('在参考范围内');

  const cPeptideField = page.locator('label.lab-field', {
    hasText: 'C 肽 C-Peptide',
  });
  const cPeptide = cPeptideField.getByRole('textbox');
  await expect(cPeptideField).toContainText('正常参考：0.8–3.0 ng/mL');
  await cPeptide.fill('3.6');
  await expect(cPeptideField).toHaveClass(/is-high/);

  await page.screenshot({
    path: 'test-results/other-record-lab-status.png',
    fullPage: true,
  });
});
