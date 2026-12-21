import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('patient records multimorbidity characteristics', async ({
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
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.locator('summary').filter({ hasText: '健康档案' }).click();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('button', { name: '脑卒中', exact: true }).click();
  await page.getByRole('button', { name: '吸烟', exact: true }).click();
  await page.getByRole('button', { name: '高血压', exact: true }).click();
  await page
    .getByRole('button', { name: '亚健康状态', exact: true })
    .click();
  await page.getByRole('button', { name: '健康管理', exact: true }).click();
  await page.getByRole('button', { name: '保存基础档案' }).click();
  await expect(
    page.getByRole('heading', { name: '管理分类', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/患者特点：.*脑卒中/)).toBeVisible();
  await expect(page.getByText(/管理分类：.*高血压/)).toBeVisible();
  await expect(page.getByText(/管理分类：.*亚健康状态/)).toBeVisible();
  await expect(page.getByText(/管理分类：.*健康管理/)).toBeVisible();
  await expect(
    page.locator('.chip', { hasText: '亚健康状态' }).first(),
  ).toBeVisible();
});

