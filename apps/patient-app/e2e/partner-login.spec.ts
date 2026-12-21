import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';

test('partner member signs in with a phone and password', async ({
  page,
  request,
}) => {
  const login = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13900000002', password: 'AdminPass2026!' },
  });
  expect(login.ok()).toBeTruthy();
  const token = (await login.json()).accessToken as string;
  const org = await request.post(`${API}/admin/partner/organizations`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: `E2E 人员合作方 ${Date.now()}` },
  });
  expect(org.ok()).toBeTruthy();
  const organization = (await org.json()).organization as { id: string };
  const phone = `139${String(Date.now()).slice(-8)}`;
  const member = await request.post(
    `${API}/admin/partner/organizations/${organization.id}/members`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: 'E2E 合作方健康管理师',
        phone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      },
    },
  );
  expect(member.ok()).toBeTruthy();
  const memberBody = (await member.json()) as { id: string };
  const assignment = await request.post(`${API}/admin/partner/assignments`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      patientId: 'pat-001',
      partnerOrgId: organization.id,
      memberId: memberBody.id,
      scopes: ['lifestyle', 'education', 'follow_up'],
    },
  });
  expect(assignment.ok()).toBeTruthy();

  await page.goto('http://127.0.0.1:5176/');
  await page.locator('#member-phone').fill(phone);
  await page.locator('#member-password').fill('Partner1234');
  await page.locator('#member-login-form button[type="submit"]').click();

  await expect(page.locator('#app-view')).toBeVisible();
  await page.reload();
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '我的服务对象' }),
  ).toBeVisible();
  await expect(page.locator('#account-toggle')).toBeVisible();
  await page.locator('[data-patient="pat-001"]').first().click();
  await expect(page.locator('#toast')).not.toContainText('loadHistory');
});

test('partner member resets a password with an admin code', async ({
  page,
  request,
}) => {
  const login = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13900000002', password: 'AdminPass2026!' },
  });
  expect(login.ok()).toBeTruthy();
  const token = (await login.json()).accessToken as string;
  const org = await request.post(`${API}/admin/partner/organizations`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: `E2E 重置合作方 ${Date.now()}` },
  });
  expect(org.ok()).toBeTruthy();
  const organization = (await org.json()).organization as { id: string };
  const phone = `138${String(Date.now()).slice(-8)}`;
  const member = await request.post(
    `${API}/admin/partner/organizations/${organization.id}/members`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: 'E2E 重置管理师',
        phone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      },
    },
  );
  expect(member.ok()).toBeTruthy();
  const memberBody = (await member.json()) as { id: string };
  const reset = await request.post(
    `${API}/admin/partner/organizations/${organization.id}/members/${memberBody.id}/password-reset-code`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  expect(reset.ok()).toBeTruthy();
  const code = (await reset.json()).code as string;

  await page.goto('http://127.0.0.1:5176/');
  await page.locator('#mode-reset').click();
  await page.locator('#reset-phone').fill(phone);
  await page.locator('#reset-code').fill(code);
  await page.locator('#reset-password').fill('Partner9012');
  await page.locator('#reset-confirm').fill('Partner9012');
  await page.locator('#reset-form button[type="submit"]').click();

  await expect(page.locator('#login-error')).toContainText('密码已重置');
  await page.locator('#member-phone').fill(phone);
  await page.locator('#member-password').fill('Partner9012');
  await page.locator('#member-login-form button[type="submit"]').click();
  await expect(page.locator('#app-view')).toBeVisible();
});
