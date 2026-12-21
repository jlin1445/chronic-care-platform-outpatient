import { expect, test } from '@playwright/test';
const API = 'http://127.0.0.1:3000/v1';

test('clinician imports hospital csv through the UI', async ({ page, request }) => {
  const patientLogin = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13800000001', password: 'Patient123' },
  });
  const patientToken = (await patientLogin.json()).accessToken as string;
  await request.post(`${API}/me/consents`, {
    headers: { Authorization: `Bearer ${patientToken}` },
    data: { purpose: 'care', version: 'v1-draft', scope: { data: ['health'], recipients: ['care_team'] } },
  });
  await page.goto('/login');
  await page.getByLabel('手机号').fill('13900000001');
  await page.getByLabel('密码').fill('Doctor1234');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '今日工作' })).toBeVisible();
  await page.getByText('更多工作台').click();
  await page.getByRole('link', { name: '数据导入' }).click();
  await expect(page.getByRole('heading', { name: '医院数据导入', level: 1 })).toBeVisible();
  const csv = [
    '患者手机号,患者ID,测量时间,类型,收缩压,舒张压,血糖值,体重kg,血氧%,脉搏,单位,时点/场景,来源记录号',
    ['13800000001', '', '2026-12-02 08:30', '血压', '145', '92', '', '', '', '72', 'mmHg', '家庭/服药前', `UI-IMP-${Date.now()}`].join(','),
  ].join('\n');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'his-ui.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  await expect(page.getByRole('button', { name: /确认导入 1 条/ })).toBeVisible();
  await page.getByRole('button', { name: /确认导入/ }).click();
  await expect(page.getByRole('heading', { name: '导入完成' })).toBeVisible();
});




