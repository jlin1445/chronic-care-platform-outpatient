import { expect, test } from '@playwright/test';

test('clinician signs in with a password and can open the worklist', async ({
  page,
}) => {
  await page.goto('/login');
  await expect(page.getByText('演示账号')).toHaveCount(0);
  await expect(page.getByText('开发演示')).toHaveCount(0);

  await page.getByLabel('手机号').fill('13900000001');
  await page.getByLabel('密码').fill('Doctor1234');
  await page.getByRole('button', { name: '登录', exact: true }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '今日工作' })).toBeVisible();
  await expect(page.getByText('临床工作台', { exact: true })).toBeVisible();
  await expect(page.getByText('今天先处理谁')).toBeVisible();
  await expect(page.getByText('待处理事项')).toBeVisible();
  await expect(page.getByRole('button', { name: '刷新任务' })).toBeVisible();

  // Reload should restore the last clinician session without a password prompt.
  await page.reload();
  await expect(page.getByRole('heading', { name: '今日工作' })).toBeVisible();
});


