import { expect, test, type Page } from '@playwright/test';

const PATIENT_PHONE = '13800000001';
const PATIENT_PASSWORD = 'Patient123';

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('手机号').fill(PATIENT_PHONE);
  await page.getByLabel('密码').fill(PATIENT_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: /您好/ })).toBeVisible({
    timeout: 15_000,
  });
}

test('patient uploads and downloads a report with metadata', async ({
  page,
  request,
}) => {
  const patientLogin = await request.post(
    'http://127.0.0.1:3000/v1/auth/password/login',
    {
      data: { phone: PATIENT_PHONE, password: PATIENT_PASSWORD },
    },
  );
  const token = (await patientLogin.json()).accessToken as string;
  await request.post('http://127.0.0.1:3000/v1/me/consents', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      purpose: 'care',
      version: 'v1-draft',
      scope: { data: ['health'], recipients: ['care_team'] },
    },
  });
  await login(page);
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.locator('summary').filter({ hasText: '健康档案' }).click();
  await page.getByRole('button', { name: '上传/查看' }).click();
  await expect(page).toHaveURL(/\/documents/);

  await page.locator('input[type=file]').nth(1).setInputFiles({
    name: 'blood-test.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 patient report test'),
  });
  await page.getByLabel('报告类型').selectOption('lab_report');
  await page.getByLabel('检查/报告日期').fill('2026-11-01');
  await page.getByLabel('医疗机构').fill('天河区沙河街道社区卫生服务中心');
  await page.getByRole('button', { name: '上传报告' }).click();

  await expect(page.getByText(/报告已上传/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('天河区沙河街道社区卫生服务中心').first()).toBeVisible();

  const clinicianLogin = await request.post(
    'http://127.0.0.1:3000/v1/auth/password/login',
    {
      data: { phone: '13900000001', password: 'Doctor1234' },
    },
  );
  const clinicianToken = (await clinicianLogin.json()).accessToken as string;
  const docs = await request.get('http://127.0.0.1:3000/v1/me/documents', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const docList = (await docs.json()) as Array<{ id: string }>;
  await request.post(
    `http://127.0.0.1:3000/v1/clinician/patients/pat-001/documents/${docList[0].id}/lab-results`,
    {
      headers: { Authorization: `Bearer ${clinicianToken}` },
      data: {
        code: 'HbA1c',
        valueNum: 7.1,
        unit: '%',
        refRange: '4.0-6.0',
        collectedAt: '2026-11-01T00:00:00.000Z',
      },
    },
  );
  await page.reload();
  await expect(page.getByText(/HbA1c/)).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '查看/下载' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
});

