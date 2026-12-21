import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';
const PATIENT_1 = '13800000001';
const PATIENT_2 = '13800000002';
const PASSWORD = 'Patient123';

async function login(page: Page, phone: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('手机号').fill(phone);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();

  await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/consent');

  // Login lands on `/` first; Home then redirects to `/consent` after `/me`.
  await page.waitForURL((url) => url.pathname === '/consent', { timeout: 5000 }).catch(() => {});

  if (new URL(page.url()).pathname === '/consent') {
    const boxes = page.getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole('button', { name: '同意并开始' }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 8000 });
  }

  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();

  // A stored session must survive a reload without asking for the password again.
  await page.reload();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();
}

async function goRecord(page: Page, type: 'blood_pressure' | 'glucose'): Promise<void> {
  await page.getByRole('link', { name: '记录', exact: true }).click();
  await expect(page).toHaveURL(/\/record/);
  if (type === 'glucose') {
    await page.getByRole('tab', { name: '血糖' }).click();
  }
}

async function fillBp(
  page: Page,
  systolic: string,
  diastolic: string,
  pulse = '',
  symptom?: string,
): Promise<void> {
  await page.getByRole('tab', { name: '血压', exact: true }).click();
  await page.getByLabel('收缩压（高压）').fill(systolic);
  await page.getByLabel('舒张压（低压）').fill(diastolic);
  if (pulse) await page.getByLabel('脉搏（可选）', { exact: true }).fill(pulse);
  if (await page.getByLabel('第 2 次收缩压').isVisible().catch(() => false)) {
    await page.getByLabel('第 2 次收缩压').fill(String(Number(systolic) + 2));
    await page.getByLabel('第 2 次舒张压').fill(String(Number(diastolic) + 1));
    await page.getByLabel('第 2 次脉搏（可选）').fill(pulse || '72');
    await page.getByLabel('我已按 2 分钟间隔完成后续测量').check();
  }
  await page.getByLabel('服药状态').selectOption('unknown');
  await page.getByLabel('测量场景').selectOption('home');
  if (symptom) await page.getByRole('button', { name: symptom }).click();
}

test.describe.configure({ mode: 'serial' });

test('patient sees the signed care plan on home', async ({ page, request }) => {
  const clinician = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13900000001', password: 'Doctor1234' },
  });
  expect(clinician.ok()).toBeTruthy();
  const clinicianToken = (await clinician.json()).accessToken as string;
  const plan = await request.post(
    `${API}/clinician/patients/pat-001/care-plans`,
    {
      headers: { Authorization: `Bearer ${clinicianToken}` },
      data: {
        title: 'E2E 患者可见计划',
        goals: ['家庭血压 < 140/90', '每天记录一次'],
        monitoring: ['每日晨起测血压'],
        lifestyle: ['限盐 < 5g/日'],
        followUp: '2 周后复诊',
        escalation: '胸痛立即拨打 120',
      },
    },
  );
  expect(plan.ok()).toBeTruthy();
  const planId = (await plan.json()).id as string;
  const sign = await request.post(
    `${API}/clinician/care-plans/${planId}/sign`,
    { headers: { Authorization: `Bearer ${clinicianToken}` } },
  );
  expect(sign.ok()).toBeTruthy();

  await login(page, PATIENT_1);
  await expect(page.getByText('© 2026 顺心健康 版权所有')).toBeVisible();
  await page.getByRole('button', { name: '展开更多健康管理' }).click();
  await expect(
    page.getByRole('heading', { name: '我的管理计划' }),
  ).toBeVisible();
  await expect(page.getByText('家庭血压 < 140/90')).toBeVisible();
  await expect(page.getByText('胸痛立即拨打 120')).toBeVisible();
});

test('patient records other labs and symptoms from home', async ({ page }) => {
  await login(page, PATIENT_2);
  await page.getByRole('button', { name: /其他，/ }).click();
  await expect(page).toHaveURL(/\/other/);
  await page.getByLabel('总胆固醇 TC（mmol/L）').fill('5.6');
  await page.getByLabel('甘油三酯 TG（mmol/L）').fill('2.1');
  await page.getByLabel('血尿酸 UA（μmol/L）').fill('468');
  await page.getByRole('button', { name: '头晕', exact: true }).click();
  await page.getByRole('button', { name: '关节红肿热痛', exact: true }).click();
  await page.getByLabel('其他症状（可自主输入）').fill('夜间脚趾疼痛');
  await page.getByRole('button', { name: '保存其他记录' }).click();
  await expect(page.getByText('其他健康记录已保存。')).toBeVisible();
  await expect(page.getByText(/尿酸 468/)).toBeVisible();
  await expect(page.getByText(/夜间脚趾疼痛/)).toBeVisible();
  await page.getByRole('button', { name: '返回' }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();
  await expect(page.getByText('去记录').first()).toBeVisible();
});

test('patient app runs the complete flow, including S0, offline sync and account isolation', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);

  await login(page, PATIENT_1);

  // Normal BP: result should be a normal acknowledgement.
  await goRecord(page, 'blood_pressure');
  await fillBp(page, '128', '78', '72');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page).toHaveURL(/\/result/);
  await expect(page.getByRole('heading', { name: '记下了，辛苦了' })).toBeVisible();
  await page.getByRole('button', { name: '返回首页' }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();

  // S0: severe BP plus chest pain must expose a real tel:120 link.
  await goRecord(page, 'blood_pressure');
  await fillBp(page, '185', '115', '88', '胸痛/胸闷');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page).toHaveURL(/\/result/);
  await expect(page.getByRole('heading', { name: '请立即拨打 120' })).toBeVisible();
  const tel = page.getByRole('link', { name: /拨打 120/ });
  await expect(tel).toHaveAttribute('href', 'tel:120');
  await page.getByRole('button', { name: '返回首页' }).click();

  // S1: low glucose should be a same-day action, not a 120 screen.
  await goRecord(page, 'glucose');
  await page.getByLabel('血糖测量时点').selectOption('random');
  await page.getByLabel('降糖药使用情况').selectOption('unknown');
  await page.getByLabel('血糖值').fill('3.2');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page).toHaveURL(/\/result/);
  await expect(page.getByRole('heading', { name: '今天建议联系医护' })).toBeVisible();
  await page.getByRole('button', { name: '返回首页' }).click();

  // Trends and messages reflect the records.
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.getByRole('heading', { name: '近 30 天血压' })).toBeVisible();
  await page.getByRole('link', { name: '消息', exact: true }).click();
  await expect(page.getByText('已经记下了').first()).toBeVisible();
  await expect(page.getByText('已记录异常，医护端已生成预警').first()).toBeVisible();

  // Offline: save locally, then sync after reconnect.
  await context.setOffline(true);
  await goRecord(page, 'blood_pressure');
  await fillBp(page, '132', '82');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page).toHaveURL(/\/result/);
  await expect(page.getByText(/这条记录已离线保存/)).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: '返回首页' }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();
  await expect(page.getByText(/离线记录待同步/)).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole('link', { name: '消息', exact: true }).click();
  await expect(page.getByText('离线记录已同步').first()).toBeVisible({ timeout: 15_000 });

  // Logout and log in as another patient; local caches must not leak.
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.locator('summary').filter({ hasText: '健康档案' }).click();
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator('#phone')).toHaveValue(PATIENT_1);

  await login(page, PATIENT_2);
  await expect(page.getByRole('heading', { name: /您好，李\*/ })).toBeVisible();
  await expect(page.getByText('张*')).toHaveCount(0);
});

test('capture patient app screen evidence', async ({ page }) => {
  test.setTimeout(60_000);
  const outputDir = path.resolve(process.cwd(), 'screenshots');
  fs.mkdirSync(outputDir, { recursive: true });

  await login(page, PATIENT_1);

  // Seed one normal BP so the home screenshot has real content.
  await goRecord(page, 'blood_pressure');
  await fillBp(page, '128', '78', '72');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page.getByRole('heading', { name: '记下了，辛苦了' })).toBeVisible();
  await page.getByRole('button', { name: '返回首页' }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '01-home.png') });

  await goRecord(page, 'blood_pressure');
  await page.screenshot({ path: path.join(outputDir, '02-record.png') });

  await fillBp(page, '185', '115', '88', '胸痛/胸闷');
  await page.getByRole('button', { name: '提交记录' }).click();
  await expect(page.getByRole('heading', { name: '请立即拨打 120' })).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '03-s0-result.png') });

  await page.getByRole('button', { name: '返回首页' }).click();
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.getByRole('heading', { name: '近 30 天血压' })).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '04-trends.png') });

  await page.getByRole('link', { name: '消息', exact: true }).click();
  await page.screenshot({ path: path.join(outputDir, '05-messages.png') });

  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.locator('summary').filter({ hasText: '健康档案' }).click();
  await expect(
    page.getByRole('heading', { name: '管理分类', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '06-profile.png') });
});





