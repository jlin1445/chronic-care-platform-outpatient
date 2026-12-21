import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const ADMIN_PHONE = '13900000002';
const PASSWORD = 'AdminPass2026!';

test('admin sees the safe archive maintenance page', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('手机号').fill(ADMIN_PHONE);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/maintenance');

  await expect(page.getByRole('heading', { name: '数据维护' })).toBeVisible();
  await expect(page.getByText('历史数据归档')).toBeVisible();
  await expect(page.getByText('只做软归档，不物理删除')).toBeVisible();
  await expect(page.getByRole('button', { name: '重新预览' })).toBeVisible();
  await expect(page.getByRole('button', { name: '导出审计 CSV' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '已归档记录' }),
  ).toBeVisible();

  const outputDir = path.resolve(process.cwd(), 'screenshots');
  fs.mkdirSync(outputDir, { recursive: true });
  await page.screenshot({ path: path.join(outputDir, '07-maintenance.png') });
});
