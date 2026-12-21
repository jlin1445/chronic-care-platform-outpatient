import { expect, test } from '@playwright/test';

test('admin signs in with a password and opens login audit', async ({ page }) => {
  await page.goto('http://127.0.0.1:5175/');
  await expect(page.getByText('演示管理员')).toHaveCount(0);
  await page.locator('#phone').fill('13900000000');
  await page.locator('#password').fill('SuperPass2026!');
  await page.getByRole('button', { name: '登录', exact: true }).click();

  await expect(page.locator('#app-view')).toBeVisible();
  await page.reload();
  await expect(page.locator('#app-view')).toBeVisible();
  await page.locator('#tab-overview').click();
  await expect(page.locator('#dash-title')).toContainText('慢病管理系统平台');
  await expect(page.getByRole('button', { name: '全域总览' })).toBeVisible();
  await expect(page.locator('#dash-orgs')).toBeVisible();
  await expect(page.locator('#notification-toggle')).toBeVisible();
  await page.getByRole('button', { name: '登录审计' }).click();
  await expect(page.getByRole('heading', { name: '登录审计' })).toBeVisible();
});

test('admin creates an invite with patient characteristics', async ({ page }) => {
  const invitePhone = `139${String(Date.now()).slice(-8)}`;
  await page.goto('http://127.0.0.1:5175/');
  await page.locator('#phone').fill('13900000002');
  await page.locator('#password').fill('AdminPass2026!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.locator('#app-view')).toBeVisible();
  await page.locator('#tab-invites').click();
  await page.locator('#invite-org').selectOption({ index: 0 });
  await page.locator('#invite-name').fill('多病共存测试患者');
  await page.locator('#invite-phone').fill(invitePhone);
  await page.getByRole('button', { name: '脑卒中', exact: true }).click();
  await page.getByRole('button', { name: '吸烟', exact: true }).click();
  await page.locator('#invite-diseases input[value="HTN"]').check();
  await page.locator('#invite-categories').selectOption(['hypertension', 'diabetes']);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('#invite-code')).toContainText('默认密码');
  await expect(page.locator('#invite-table')).toContainText('多病共存测试患者');
  await expect(page.locator('#invite-table')).not.toContainText('脑卒中、吸烟');
});

test('org admin does not see top-level organization creation', async ({
  page,
}) => {
  await page.goto('http://127.0.0.1:5175/');
  await page.locator('#phone').fill('13900000002');
  await page.locator('#password').fill('AdminPass2026!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.locator('#app-view')).toBeVisible();
  await page.getByRole('button', { name: '机构与人员' }).click();
  await expect(page.locator('#organization-create-panel')).toBeHidden();
});

test('super admin creates top-level and child institutions', async ({ page }) => {
  await page.goto('http://127.0.0.1:5175/');
  await page.locator('#phone').fill('13900000000');
  await page.locator('#password').fill('SuperPass2026!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.locator('#app-view')).toBeVisible();
  await page.getByRole('button', { name: '机构与人员' }).click();
  await expect(page.locator('#organization-create-panel')).toBeVisible();
  await page.locator('#org-name').fill('E2E 顶级医院');
  await page.locator('#org-type').selectOption('hospital');
  await page.locator('#org-level').selectOption('secondary');
  await page.getByRole('button', { name: '新增机构' }).click();
  await expect(page.getByText(/机构已创建/)).toBeVisible();

  await page.locator('#org-parent').selectOption({ label: 'E2E 顶级医院' });
  await page.locator('#org-name').fill('E2E 顶级医院下属社区');
  await page.locator('#org-type').selectOption('primary_care');
  await page.locator('#org-level').selectOption('primary');
  await page.getByRole('button', { name: '新增机构' }).click();
  await expect(page.getByText(/机构已创建/)).toBeVisible();
});






test('admin opens patient invite list without a date formatting error', async ({ page }) => {
  await page.goto('http://127.0.0.1:5175/');
  await page.locator('#phone').fill('13900000002');
  await page.locator('#password').fill('AdminPass2026!');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.locator('#app-view')).toBeVisible();
  await page.locator('#tab-invites').click();
  await expect(page.locator('#invite-patients-details')).toBeVisible();
  await expect(page.locator('#global-error')).toBeHidden();
  await page.locator('#invite-patients-details summary').click();
  await expect(page.locator('#invite-table')).toBeVisible();
});
