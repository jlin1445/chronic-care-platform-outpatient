import { expect, test, type Browser, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';
const PATIENT = { phone: '13800000001', password: 'Patient123' };
const ADMIN = { phone: '13900000000', password: 'SuperPass2026!' };
const PROFILES = [
  { name: 'desktop', width: 1440, height: 900, ua: undefined },
  { name: 'tablet', width: 820, height: 1180, ua: undefined },
  { name: 'mobile', width: 390, height: 844, ua: undefined },
  {
    name: 'wechat-h5',
    width: 390,
    height: 844,
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36 MicroMessenger/8.0.50',
  },
];

async function newPage(browser: Browser, baseURL: string, profile: (typeof PROFILES)[number]) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: profile.width, height: profile.height },
    userAgent: profile.ua,
    isMobile: profile.width < 900,
    hasTouch: profile.width < 900,
  });
  return { context, page: await context.newPage() };
}

async function loginPatient(page: Page, wechat = false) {
  await page.goto(wechat ? '/wechat-login' : '/login');
  await page.getByLabel('手机号').fill(PATIENT.phone);
  await page.getByLabel('密码').fill(PATIENT.password);
  await page
    .getByRole('button', {
      name: wechat ? '微信 H5 登录' : '登录',
      exact: true,
    })
    .click();
  await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/consent', { timeout: 30000 });
  await page.waitForURL((url) => url.pathname === '/consent', { timeout: 5000 }).catch(() => {});
  if (new URL(page.url()).pathname === '/consent') {
    await page.getByRole('checkbox').nth(0).check();
    await page.getByRole('checkbox').nth(1).check();
    await page.getByRole('button', { name: '同意并开始' }).click();
  }
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({ timeout: 20000 });
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 3);
}

async function assertHomeBack(page: Page) {
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page).toHaveURL(/\/trends/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 20000,
  });
}

for (const profile of PROFILES) {
  test(`patient ${profile.name} login, display and back`, async ({ browser }) => {
    const { context, page } = await newPage(browser, 'http://127.0.0.1:5173', profile);
    try {
      await loginPatient(page, profile.name === 'wechat-h5');
      await assertNoHorizontalOverflow(page);
      await assertHomeBack(page);
    } finally {
      await context.close();
    }
  });

  test(`admin ${profile.name} login and overview display`, async ({ browser }) => {
    const { context, page } = await newPage(browser, 'http://127.0.0.1:5175', profile);
    try {
      await page.goto('/');
      await page.locator('#phone').fill(ADMIN.phone);
      await page.locator('#password').fill(ADMIN.password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await expect(page.locator('#app-view')).toBeVisible({ timeout: 20000 });
      await expect(page.locator('#dash-title')).toContainText('慢病管理系统平台');
      await assertNoHorizontalOverflow(page);
    } finally {
      await context.close();
    }
  });
}

test('partner desktop/tablet/mobile login and patient display', async ({ browser, request }) => {
  const adminLogin = await request.post(`${API}/auth/password/login`, {
    data: ADMIN,
  });
  expect(adminLogin.ok()).toBeTruthy();
  const adminToken = (await adminLogin.json()).accessToken as string;
  const stamp = Date.now();
  const org = await request.post(`${API}/admin/partner/organizations`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: { name: `稳定性合作方 ${stamp}` },
  });
  expect(org.ok()).toBeTruthy();
  const organization = (await org.json()).organization as { id: string };
  const phone = `139${String(stamp).slice(-8)}`;
  const member = await request.post(
    `${API}/admin/partner/organizations/${organization.id}/members`,
    {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        name: '稳定性健康管理师',
        phone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      },
    },
  );
  expect(member.ok()).toBeTruthy();
  const memberId = (await member.json()).id as string;
  const assignment = await request.post(`${API}/admin/partner/assignments`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      patientId: 'pat-001',
      partnerOrgId: organization.id,
      memberId,
      scopes: ['lifestyle', 'education', 'follow_up'],
    },
  });
  expect(assignment.ok()).toBeTruthy();

  for (const profile of PROFILES.filter((item) => item.name !== 'wechat-h5')) {
    const { context, page } = await newPage(browser, 'http://127.0.0.1:5176', profile);
    try {
      await page.goto('/');
      await page.locator('#member-phone').fill(phone);
      await page.locator('#member-password').fill('Partner1234');
      await page.locator('#member-login-form button[type="submit"]').click();
      await expect(page.locator('#app-view')).toBeVisible({ timeout: 20000 });
      await expect(page.getByRole('heading', { name: '我的服务对象' })).toBeVisible();
      await page.locator('[data-patient="pat-001"]').first().click();
      await expect(page.locator('#patient-view')).toBeVisible();
      await assertNoHorizontalOverflow(page);
    } finally {
      await context.close();
    }
  }

  const wechat = PROFILES.find((item) => item.name === 'wechat-h5');
  if (wechat) {
    const { context, page } = await newPage(browser, 'http://127.0.0.1:5176', wechat);
    try {
      await page.goto('/wechat-login.html');
      await page.locator('#wx-phone').fill(phone);
      await page.locator('#wx-password').fill('Partner1234');
      await page.locator('#wx-submit').click();
      await expect(page.locator('#app-view')).toBeVisible({ timeout: 20000 });
      await expect(page.getByRole('heading', { name: '我的服务对象' })).toBeVisible();
      await assertNoHorizontalOverflow(page);
    } finally {
      await context.close();
    }
  }
});
