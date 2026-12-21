import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3000/v1';
const DEMO_PHONE = '13900000001';
const PASSWORD = 'Doctor1234';

async function seedS0Alert(
  request: APIRequestContext,
): Promise<{
  alertId: string;
  medicationName: string;
  baselineAllergy: string;
}> {
  const login = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13800000002', password: 'Patient123' },
  });
  expect(login.ok()).toBeTruthy();
  const token = (await login.json()).accessToken as string;

  const medicationName = `E2E 氨氯地平 ${Date.now()}`;
  const medication = await request.post(`${API}/me/medications`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      name: medicationName,
      dose: 5,
      doseUnit: 'mg',
      frequency: '每日 1 次',
    },
  });
  expect(medication.ok()).toBeTruthy();

  const baselineAllergy = `E2E-青霉素-${Date.now()}`;
  const baseline = await request.put(`${API}/me/baseline`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      heightCm: 170,
      weightKg: 68,
      smokingStatus: 'never',
      alcoholUse: 'none',
      allergies: [baselineAllergy],
      familyHistory: ['高血压'],
    },
  });
  expect(baseline.ok()).toBeTruthy();

  const measurement = await request.post(`${API}/me/measurements`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      type: 'blood_pressure',
      measuredAt: new Date().toISOString(),
      source: 'patient',
      values: { systolic: 185, diastolic: 115, pulse: 88 },
      context: { symptoms: ['chest_pain'] },
      clientRequestId: `clinician-e2e-${Date.now()}`,
    },
  });
  expect(measurement.ok()).toBeTruthy();
  const body = await measurement.json();
  expect(body.alert?.id).toBeTruthy();
  return {
    alertId: body.alert.id as string,
    medicationName,
    baselineAllergy,
  };
}

async function loginClinician(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('手机号').fill(DEMO_PHONE);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('heading', { name: '今日工作' })).toBeVisible();
}

test('clinician sees and downloads a patient report', async ({
  page,
  request,
}) => {
  const patientLogin = await request.post(`${API}/auth/password/login`, {
    data: { phone: '13800000001', password: 'Patient123' },
  });
  const token = (await patientLogin.json()).accessToken as string;
  await request.post(`${API}/me/consents`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      purpose: 'care',
      version: 'v1-draft',
      scope: { data: ['health'], recipients: ['care_team'] },
    },
  });
  await request.post(`${API}/me/measurements`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      type: 'blood_pressure',
      measuredAt: new Date().toISOString(),
      source: 'patient',
      values: { systolic: 128, diastolic: 78, pulse: 72 },
      context: {
        symptoms: [],
        bpMedicationState: 'after',
        bpSetting: 'home',
        bpPosition: 'sitting',
        bpArm: 'left',
        doseInterval: '2_6h',
      },
      clientRequestId: `manual-bp-${Date.now()}`,
    },
  });
  await request.post(`${API}/me/measurements`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      type: 'glucose',
      measuredAt: new Date().toISOString(),
      source: 'patient',
      values: { value: 6.1, unit: 'mmol/L' },
      context: {
        symptoms: [],
        glucoseTiming: 'fasting',
        medicationTaken: 'no',
      },
      clientRequestId: `manual-glucose-${Date.now()}`,
    },
  });
  const upload = await request.post(`${API}/me/documents`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: {
      type: 'lab_report',
      examDate: '2026-11-01',
      institution: '天河区沙河街道社区卫生服务中心',
      source: 'patient_pdf',
      file: {
        name: 'lab-report.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 clinician report test'),
      },
    },
  });
  expect(upload.ok()).toBeTruthy();

  await loginClinician(page);
  await page.goto('/patients/pat-001');
  await expect(page.getByRole('heading', { name: '患者 360' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '健康报告' })).toBeVisible();
  await expect(
    page.getByText('天河区沙河街道社区卫生服务中心').first(),
  ).toBeVisible();
  await page.getByRole('button', { name: '标记已核对' }).click();
  await expect(page.getByText(/已核对/).first()).toBeVisible();
  await page.getByRole('button', { name: '录入检验指标' }).click();
  await page.getByLabel('项目').fill('HbA1c');
  await page.getByLabel('结果').fill('7.1');
  await page.getByLabel('单位').fill('%');
  await page.getByLabel('参考范围（可选）').fill('4.0-6.0');
  await page.getByRole('button', { name: '保存检验指标' }).click();
  await expect(page.getByText(/HbA1c 7.1 %/).first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.resolve(__dirname, '../../../docs/manual-images/clinician-patient-360.png'),
    fullPage: true,
  });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '查看/下载' }).first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
});

test('clinician creates and signs a patient care plan', async ({ page }) => {
  await loginClinician(page);
  await page.goto('/patients/pat-002');
  await expect(page.getByRole('heading', { name: '患者 360' })).toBeVisible();

  await page.getByRole('button', { name: '新建计划' }).click();
  await page
    .getByLabel('管理目标（每行一条，至少一条）')
    .fill('家庭血压稳定在 140/90 mmHg 以下\n每周记录 5 天');
  await page
    .getByLabel('监测计划（每行一条）')
    .fill('每日晨起测血压');
  await page
    .getByLabel('随访安排')
    .fill('2 周后电话随访');
  await page.getByRole('button', { name: '保存草稿' }).click();
  await expect(page.getByText('草稿 v1 尚未发布')).toBeVisible();

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: '签名发布' }).click();
  await expect(page.getByText('已生效')).toBeVisible();
  await expect(page.getByText('v1 · 慢病管理计划')).toBeVisible();
});

test('clinician sends a referral from patient 360', async ({ page }) => {
  await loginClinician(page);
  await page.goto('/patients/pat-002');
  await expect(page.getByRole('heading', { name: '患者 360' })).toBeVisible();
  await page.getByRole('button', { name: '发起转诊' }).click();
  await page
    .getByLabel('转诊理由')
    .fill('E2E：血压控制不佳，请专科评估');
  await page.getByRole('button', { name: '发送转诊' }).click();
  await expect(page.getByText('转诊已发出')).toBeVisible();
  await expect(page.locator('.badge', { hasText: '待接收' })).toBeVisible();
});

test('clinician handles a new S0 alert and views patient 360', async ({ page, request }) => {
  const { alertId, medicationName, baselineAllergy } =
    await seedS0Alert(request);
  const followUpMarker = `E2E-${Date.now()}`;
  const outputDir = path.resolve(process.cwd(), 'screenshots');
  fs.mkdirSync(outputDir, { recursive: true });

  await loginClinician(page);
  await page.screenshot({ path: path.join(outputDir, '01-worklist.png') });

  // Open the freshly seeded S0 alert.
  await page.goto(`/alerts/${alertId}`);
  await expect(page.getByRole('heading', { name: 'S0 急症：先确保患者安全' })).toBeVisible();
  await expect(page.getByText('HTN-BP-001')).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '02-s0-alert.png') });

  await page
    .getByPlaceholder('例如：S0 5 分钟未认领，升级值班负责人。')
    .fill('E2E：S0 未及时认领，升级值班负责人。');
  await page.getByRole('button', { name: '升级并通知值班' }).click();
  await expect(page.getByText('已升级').first()).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '05-escalation.png') });

  await page
    .getByPlaceholder('例如：已电话联系患者，复测 178/104，安排今日门诊。')
    .fill('E2E：已电话联系患者，建议立即拨打 120 并安排急救。');
  await page.getByRole('button', { name: '认领并记录' }).click();
  await expect(page.getByText('已认领').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '关闭预警' })).toBeVisible();

  await page.getByPlaceholder('记录复测结果、转诊/就诊安排、患者反馈。').fill(
    'E2E：患者已由家属陪同前往急诊，预警关闭。',
  );
  await page.getByRole('button', { name: '关闭预警' }).click();
  await expect(page.getByText('已关闭').first()).toBeVisible();
  await expect(page.getByText('结果：已解决')).toBeVisible();
  await expect(page.getByText('预警记录：已关闭')).toBeVisible();
  await expect(page.getByText('S0 急症：先确保患者安全')).toHaveCount(0);
  await expect(page.getByText('不要仅靠站内消息')).toHaveCount(0);

  // Patient 360 should show the triggering measurement and alert.
  await page.getByRole('link', { name: '查看患者 360' }).click();
  await expect(page.getByRole('heading', { name: '患者 360' })).toBeVisible();
  await expect(page.getByRole('button', { name: '记录随访' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: '管理计划' }).first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: '转诊', exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText('185/115 mmHg').first()).toBeVisible();
  await expect(page.getByText('用药清单')).toBeVisible();
  await expect(page.getByText(medicationName)).toBeVisible();
  await expect(page.getByText('基础档案')).toBeVisible();
  await expect(page.getByText(baselineAllergy)).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '03-patient-360.png') });

  // P4.5: record a follow-up and next review date.
  await page.getByRole('button', { name: '新增随访' }).click();
  await page
    .getByPlaceholder('症状、复测值、依从性、障碍。')
    .fill(`E2E：电话随访，患者已在急诊复测，症状缓解。${followUpMarker}`);
  await page
    .getByPlaceholder('例如：维持原方案，1 周后复测。')
    .fill('E2E：维持原方案，1 周后社区复诊。');
  await page.getByLabel('下次随访（可选）').fill('2026-11-07T09:00');
  await page.getByRole('button', { name: '保存随访' }).click();
  await expect(
    page
      .locator('.followup-item')
      .filter({ hasText: `E2E：电话随访，患者已在急诊复测，症状缓解。${followUpMarker}` }),
  ).toBeVisible();
  await expect(page.getByText('下次随访：').last()).toBeVisible();
  await page.screenshot({ path: path.join(outputDir, '04-followup.png') });

  // History is searchable and exportable after the alert is closed.
  await page.getByText('更多工作台').click();
  await page.getByRole('link', { name: '历史' }).click();
  await expect(page.getByRole('heading', { name: '历史预警' })).toBeVisible();
  await expect(page.getByText('已关闭预警')).toBeVisible();
  await expect(page.getByRole('button', { name: '导出 CSV' })).toBeEnabled();
  await page.screenshot({ path: path.join(outputDir, '06-history.png') });
});



