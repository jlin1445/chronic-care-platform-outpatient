import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('patient filters BP trend by medication state', async ({ page, request }) => {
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
  for (const [systolic, state] of [
    [122, 'not_taken'],
    [142, 'not_taken'],
    [152, 'after'],
  ] as const) {
    await request.post(`${API}/me/measurements`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { systolic, diastolic: 82, pulse: 72 },
        context: {
          symptoms: [],
          bpMedicationState: state,
          bpSetting: 'home',
          bpPosition: 'sitting',
          bpArm: 'left',
        },
        clientRequestId: `trend-${state}-${systolic}-${Date.now()}`,
      },
    });
  }

  await page.goto('/login');
  await page.getByLabel('手机号').fill('13800000001');
  await page.getByLabel('密码').fill('Patient123');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await page.getByRole('button', { name: '未服药', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '近 30 天血压 · 未服药' }),
  ).toBeVisible();
  await expect(page.getByText('2 次记录')).toBeVisible();

  await page.getByRole('button', { name: '服药后', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '近 30 天血压 · 服药后' }),
  ).toBeVisible();
  await expect(page.getByText('1 次记录')).toBeVisible();

  await page.getByRole('button', { name: '全部', exact: true }).click();
  await page.locator('.bar-wrap').first().click();
  await expect(page.getByText('测量明细')).toBeVisible();
  await expect(page.getByText('收缩压 / 舒张压')).toBeVisible();
  await expect(page.getByText('服药状态', { exact: true })).toBeVisible();
  const pager = page.getByText(/^\d+ \/ \d+$/).first();
  await expect(pager).toBeVisible();
  const firstPager = await pager.innerText();
  await page.getByRole('button', { name: '下一条' }).click();
  await expect(pager).not.toHaveText(firstPager);
  await page.getByRole('button', { name: '上一条' }).click();
  await expect(pager).toHaveText(firstPager);
});

