import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { unzipSync } from 'fflate';
import * as XLSX from 'xlsx';
import { AppModule } from '../src/app.module';
import { StoreService } from '../src/store/store.service';
import { FamilyWeeklyReportWorker } from '../src/family/family-weekly-report.worker';
import { FamilyAlertDigestWorker } from '../src/family/family-alert-digest.worker';
import { FamilyCareTaskReminderWorker } from '../src/family/family-care-task-reminder.worker';
import { WaistRetestWorker } from '../src/patient/waist-retest.worker';
import { PlanFollowUpReminderWorker } from '../src/patient/plan-followup-reminder.worker';
import { ReferralAppointmentWorker } from '../src/clinician/referral-appointment.worker';
import { ReferralNoShowWorker } from '../src/clinician/referral-no-show.worker';
import { ReferralRebookWorker } from '../src/clinician/referral-rebook.worker';
import {
  OrganizationNode,
  scopedOrganizationIds,
} from '../src/common/org-scope';
import { AuthUser } from '../src/common/auth.types';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import {
  resetSecurityRateLimits,
  securityMiddleware,
} from '../src/common/security.middleware';

const PATIENT_PHONE = '13800000001';
const PATIENT2_PHONE = '13800000002';
const CLINICIAN_PHONE = '13900000001';
const ADMIN_PHONE = '13900000002';
const OTP = '123456';
process.env.BREAK_GLASS_ESCALATION_WORKER = 'false';
process.env.WAIST_RETEST_WORKER = 'false';
process.env.PLAN_FOLLOWUP_REMINDER_WORKER = 'false';
process.env.REFERRAL_APPOINTMENT_WORKER = 'false';
process.env.REFERRAL_NO_SHOW_WORKER = 'false';
process.env.REFERRAL_REBOOK_WORKER = 'false';
process.env.FAMILY_WEEKLY_REPORT_WORKER = 'false';
process.env.FAMILY_ALERT_DIGEST_WORKER = 'false';
process.env.FAMILY_CARE_TASK_WORKER = 'false';

describe('P2 API vertical slice (e2e)', () => {
  let app: INestApplication;
  let server: any;
  let store: StoreService;
  let jwt: JwtService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(securityMiddleware);
    await app.init();
    server = app.getHttpServer();
    store = app.get(StoreService);
    jwt = app.get(JwtService);
  });

  beforeEach(async () => {
    resetSecurityRateLimits();
    await store.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  async function login(phone: string): Promise<string> {
    await request(server).post('/v1/auth/otp/request').send({ phone }).expect(202);
    const res = await request(server)
      .post('/v1/auth/otp/verify')
      .send({ phone, code: OTP })
      .expect(200);
    return res.body.accessToken;
  }

  async function patientToken(): Promise<string> {
    return login(PATIENT_PHONE);
  }

  async function consentAndToken(): Promise<string> {
    const token = await patientToken();
    await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        purpose: 'care',
        version: 'v1-draft',
        scope: { data: ['health'], recipients: ['care-team'] },
      })
      .expect(201);
    return token;
  }

  function createBp(
    token: string,
    systolic: number,
    diastolic: number,
    symptoms: string[] = [],
    clientRequestId?: string,
  ) {
    return request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { systolic, diastolic, pulse: 78 },
        context: { symptoms },
        clientRequestId,
      });
  }

  it('resolves city, district, network and organization scopes', () => {
    const nodes: OrganizationNode[] = [
      {
        id: 'city',
        name: '广州市卫健委',
        type: 'health_authority',
        adminLevel: 'city_health',
        regionCode: '440100',
        source: 'managed',
      },
      {
        id: 'district',
        name: '天河区卫健局',
        type: 'health_authority',
        adminLevel: 'district_health',
        adminParentId: 'city',
        regionCode: '440106',
        source: 'managed',
      },
      {
        id: 'network',
        name: '天河区城市医疗集团',
        type: 'network',
        adminLevel: 'district_health',
        adminParentId: 'district',
        networkId: 'GZ-TH-01',
        regionCode: '440106',
        source: 'managed',
      },
      {
        id: 'hospital',
        name: '暨南大学附属第一医院',
        type: 'hospital',
        adminLevel: 'district_health',
        serviceLevel: 'tertiary',
        adminParentId: 'network',
        networkId: 'GZ-TH-01',
        regionCode: '440106',
        source: 'managed',
      },
      {
        id: 'chc',
        name: '沙河街道社区卫生服务中心',
        type: 'primary_care',
        adminLevel: 'street',
        serviceLevel: 'primary',
        adminParentId: 'network',
        networkId: 'GZ-TH-01',
        regionCode: '440106',
        source: 'managed',
      },
      {
        id: 'site',
        name: '沙河社区服务站',
        type: 'site',
        adminLevel: 'community',
        serviceLevel: 'primary',
        adminParentId: 'chc',
        networkId: 'GZ-TH-01',
        regionCode: '440106',
        source: 'managed',
      },
      {
        id: 'other-network',
        name: '其他医疗集团',
        type: 'network',
        adminLevel: 'district_health',
        adminParentId: 'district',
        networkId: 'GZ-TH-02',
        regionCode: '440106',
        source: 'managed',
      },
    ];
    const user = (role: AuthUser['role'], organizationId?: string): AuthUser => ({
      sub: 'test-user',
      userId: 'test-user',
      tenantId: 'test-tenant',
      name: '测试管理员',
      role,
      organizationId,
    });
    expect(scopedOrganizationIds(nodes, user('city_admin', 'city'))).toBeNull();
    expect(scopedOrganizationIds(nodes, user('district_admin', 'district'))).toEqual(
      new Set(['district', 'network', 'hospital', 'chc', 'site', 'other-network']),
    );
    expect(scopedOrganizationIds(nodes, user('network_admin', 'network'))).toEqual(
      new Set(['network', 'hospital', 'chc', 'site']),
    );
    expect(scopedOrganizationIds(nodes, user('org_admin', 'hospital'))).toEqual(
      new Set(['hospital']),
    );
    expect(scopedOrganizationIds(nodes, user('org_admin', 'chc'))).toEqual(
      new Set(['chc', 'site']),
    );
  });

  it('creates a city admin bound to the city health authority', async () => {
    const sys = await login('13900000000');
    const created = await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 市管理员',
        phone: '13900000077',
        role: 'city_admin',
        organizationId: 'TH-CITY-HEALTH',
        password: 'Sx!CityE2E#C7v2',
      })
      .expect(201);
    expect(created.body.role).toBe('city_admin');
    const loginResult = await request(server)
      .post('/v1/auth/password/login')
      .send({
        phone: '13900000077',
        password: 'Sx!CityE2E#C7v2',
      })
      .expect(200);
    const token = loginResult.body.accessToken;
    const directory = await request(server)
      .get('/v1/admin/maintenance/directory')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(directory.body.organizations.length).toBeGreaterThanOrEqual(301);
    expect(
      directory.body.organizations.some(
        (org: { id: string }) => org.id === 'ZH-CITY-HEALTH',
      ),
    ).toBe(true);
    expect(
      directory.body.organizations.some(
        (org: { id: string }) => org.id === 'ZH-XZ-CUIXIANG-KANGNING',
      ),
    ).toBe(true);
    const redCross = directory.body.organizations.find(
      (org: { id: string }) => org.id === 'HZ-RCH',
    );
    expect(redCross.address).toContain('同福中路');
    expect(redCross.directoryOnly).toBe(true);

    await request(server)
      .post('/v1/admin/maintenance/organizations/HZ-RCH/favorite')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    const favorites = await request(server)
      .get('/v1/admin/maintenance/organization-favorites')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(favorites.body.organizationIds).toContain('HZ-RCH');
    await request(server)
      .delete('/v1/admin/maintenance/organizations/HZ-RCH/favorite')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(server)
      .post('/v1/admin/maintenance/organizations/HZ-RCH/visit')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    const recent = await request(server)
      .get('/v1/admin/maintenance/organization-recent-visits')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(recent.body.organizationIds).toContain('HZ-RCH');
    expect(
      recent.body.visits.some(
        (item: { organizationId: string }) =>
          item.organizationId === 'HZ-RCH',
      ),
    ).toBe(true);
    await request(server)
      .delete('/v1/admin/maintenance/organization-recent-visits/HZ-RCH')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const afterRemove = await request(server)
      .get('/v1/admin/maintenance/organization-recent-visits')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(afterRemove.body.organizationIds).not.toContain('HZ-RCH');
    await request(server)
      .post('/v1/admin/maintenance/organizations/HZ-RCH/visit')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    await request(server)
      .delete('/v1/admin/maintenance/organization-recent-visits')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const updated = await request(server)
      .put('/v1/admin/maintenance/organizations/HZ-RCH/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        address: '广州市海珠区同福中路396号（核验）',
        phone: '020-34403830',
        verified: true,
      })
      .expect(200);
    expect(updated.body.address).toContain('核验');
    expect(updated.body.phoneStatus).toBe('verified');
    expect(updated.body.verifiedAt).toBeTruthy();

    const refreshed = await request(server)
      .get('/v1/admin/maintenance/directory')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const refreshedRedCross = refreshed.body.organizations.find(
      (org: { id: string }) => org.id === 'HZ-RCH',
    );
    expect(refreshedRedCross.address).toContain('核验');
    expect(refreshedRedCross.verifiedAt).toBeTruthy();

    const submitted = await request(server)
      .post('/v1/admin/maintenance/organizations/HZ-RCH/profile-changes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        address: '广州市海珠区同福中路396号（复核通过）',
        phone: '020-34403831',
        verified: true,
        directoryNote: 'E2E 复核',
      })
      .expect(201);
    expect(submitted.body.status).toBe('pending');

    const pending = await request(server)
      .get('/v1/admin/maintenance/organization-profile-changes?status=pending')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const pendingChange = pending.body.requests.find(
      (item: { id: string }) => item.id === submitted.body.id,
    );
    expect(pendingChange.ageHours).toBeGreaterThanOrEqual(0);
    expect(pendingChange.sla).toBe('normal');

    const reminded = await request(server)
      .post(
        `/v1/admin/maintenance/organization-profile-changes/${submitted.body.id}/remind`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(reminded.body.remindedCount).toBe(1);

    await request(server)
      .post(
        `/v1/admin/maintenance/organization-profile-changes/${submitted.body.id}/approve`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ note: '自己审核' })
      .expect(403);

    const reviewer = await login('13900000000');
    const reviewerNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${reviewer}`)
      .expect(200);
    expect(
      reviewerNotifications.body.some(
        (item: { title: string }) =>
          item.title === '新的机构资料变更待审核',
      ),
    ).toBe(true);
    const approved = await request(server)
      .post(
        `/v1/admin/maintenance/organization-profile-changes/${submitted.body.id}/approve`,
      )
      .set('Authorization', `Bearer ${reviewer}`)
      .send({ note: '同意' })
      .expect(201);
    expect(approved.body.status).toBe('approved');

    const requesterNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      requesterNotifications.body.some(
        (item: { title: string }) =>
          item.title === '机构资料变更已通过',
      ),
    ).toBe(true);

    const finalDirectory = await request(server)
      .get('/v1/admin/maintenance/directory')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const finalRedCross = finalDirectory.body.organizations.find(
      (org: { id: string }) => org.id === 'HZ-RCH',
    );
    expect(finalRedCross.address).toContain('复核通过');
  });

  it('health endpoint is public and reports the organization directory', async () => {
    const res = await request(server).get('/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.organizations).toBeGreaterThanOrEqual(301);
    expect(res.body.centers).toBe(13);
    expect(res.body.tenantId).toBe('guangzhou-tianhe');
  });

  it('includes Haizhu district institutions by tier in the organization directory', async () => {
    const admin = await login('13900000000');
    const res = await request(server)
      .get('/v1/admin/staff/organizations')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const haizhu = res.body.filter((org: { id: string }) =>
      org.id.startsWith('HZ-'),
    );
    expect(haizhu).toHaveLength(33);
    expect(
      haizhu.filter(
        (org: { adminLevel: string }) => org.adminLevel === 'tertiary',
      ),
    ).toHaveLength(7);
    expect(
      haizhu.filter(
        (org: { adminLevel: string }) => org.adminLevel === 'secondary',
      ),
    ).toHaveLength(8);
    expect(
      haizhu.filter(
        (org: { adminLevel: string }) => org.adminLevel === 'primary',
      ),
    ).toHaveLength(18);
    expect(
      haizhu.every(
        (org: { parentId: string }) =>
          org.parentId === 'GZ-DISTRICT-HAIZHU',
      ),
    ).toBe(true);
  });

  it('sets security headers and blocks repeated auth failures', async () => {
    const health = await request(server).get('/v1/health').expect(200);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['referrer-policy']).toBe('no-referrer');
    expect(health.headers['cache-control']).toContain('no-store');

    const admin = await login(ADMIN_PHONE);
    await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${admin}`)
      .expect(403);
    const patient = await patientToken();
    await request(server)
      .get('/v1/admin/analytics/overview')
      .set('Authorization', `Bearer ${patient}`)
      .expect(403);

    const ip = '203.0.113.77';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(server)
        .post('/v1/auth/password/login')
        .set('CF-Connecting-IP', ip)
        .send({ phone: '13800009999', password: 'WrongPass123' })
        .expect(401);
    }
    const blocked = await request(server)
      .post('/v1/auth/password/login')
      .set('CF-Connecting-IP', ip)
      .send({ phone: '13800009999', password: 'WrongPass123' })
      .expect(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
  });

  it('rejects OTP request with invalid phone', async () => {
    await request(server)
      .post('/v1/auth/otp/request')
      .send({ phone: '123' })
      .expect(400);
  });

  it('accepts OTP request for a known phone', async () => {
    const res = await request(server)
      .post('/v1/auth/otp/request')
      .send({ phone: PATIENT_PHONE })
      .expect(202);
    expect(res.body.requestId).toBeTruthy();
  });

  it('rejects wrong OTP', async () => {
    await request(server)
      .post('/v1/auth/otp/verify')
      .send({ phone: PATIENT_PHONE, code: '000000' })
      .expect(401);
  });

  it('rejects unknown phone even with correct OTP', async () => {
    await request(server)
      .post('/v1/auth/otp/verify')
      .send({ phone: '13800009999', code: OTP })
      .expect(401);
  });

  it('logs in a patient and returns a bearer token', async () => {
    const res = await request(server)
      .post('/v1/auth/otp/verify')
      .send({ phone: PATIENT_PHONE, code: OTP })
      .expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.role).toBe('patient');
    expect(res.body.user.patientId).toBe('pat-001');
  });

  it('refreshes an expired session without re-login', async () => {
    const token = await patientToken();
    const refresh = await request(server)
      .post('/v1/auth/refresh')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(refresh.body.accessToken).toBeTruthy();
    expect(refresh.body.expiresIn).toBe(900);
    await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${refresh.body.accessToken}`)
      .expect(200);

    const payload = jwt.decode(token) as Record<string, unknown>;
    const { iat: _iat, exp: _exp, ...claims } = payload;
    const expired = await jwt.signAsync(claims, { expiresIn: -10 });
    const renewed = await request(server)
      .post('/v1/auth/refresh')
      .set('Authorization', `Bearer ${expired}`)
      .expect(200);
    await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${renewed.body.accessToken}`)
      .expect(200);

    await request(server).post('/v1/auth/refresh').expect(401);
  });

  it('rejects /me without a token', async () => {
    await request(server).get('/v1/me').expect(401);
  });

  it('returns the patient profile', async () => {
    const token = await patientToken();
    const res = await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.id).toBe('pat-001');
    expect(res.body.diseases).toContain('hypertension');
    expect(res.body.consentActive).toBe(false);
    expect(res.body.managingOrganization.name).toBe(
      '广州市天河区沙河街道社区卫生服务中心',
    );
    expect(res.body.managingOrganization.adminParentName).toBe(
      '天河区城市医疗集团',
    );
  });

  it('blocks measurement without care consent', async () => {
    const token = await patientToken();
    const res = await createBp(token, 120, 80).expect(403);
    expect(res.body.code).toBe('CONSENT_REQUIRED');
  });

  it('grants care consent and lists it', async () => {
    const token = await patientToken();
    await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ purpose: 'care', version: 'v1-draft', scope: { data: ['health'] } })
      .expect(201);
    const res = await request(server)
      .get('/v1/me/consents')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].purpose).toBe('care');
  });

  it('creates a normal blood pressure record after consent', async () => {
    const token = await consentAndToken();
    const res = await createBp(token, 120, 80).expect(201);
    expect(res.body.evaluation.status).toBe('within_target');
    expect(res.body.alert).toBeNull();
  });

  it('records other health results and symptoms', async () => {
    const token = await consentAndToken();
    const created = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: {
          totalCholesterol: 5.6,
          triglycerides: 2.1,
          ldl: 3.4,
          hdl: 1.1,
          uricAcid: 468,
          hba1c: 7.1,
          cPeptide: 3.6,
          symptoms: ['头晕', '关节红肿热痛'],
          otherSymptom: '夜间脚趾疼痛',
        },
      })
      .expect(201);
    expect(created.body.measurement.type).toBe('other');
    expect(created.body.measurement.values.uricAcid).toBe(468);
    expect(created.body.measurement.values.hba1c).toBe(7.1);
    expect(created.body.measurement.values.cPeptide).toBe(3.6);
    expect(created.body.measurement.values.symptoms).toContain('关节红肿热痛');
    expect(created.body.alert?.ruleId).toBe('OTHER-A1C-001');
    const listed = await request(server)
      .get('/v1/me/measurements?type=other')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].values.otherSymptom).toBe('夜间脚趾疼痛');
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { hba1c: 99 },
      })
      .expect(400);
    const clinician = await login(CLINICIAN_PHONE);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      detail.body.measurements.some(
        (item: { type: string }) => item.type === 'other',
      ),
    ).toBe(true);
    const high = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: {
          triglycerides: 6.2,
          uricAcid: 560,
          symptoms: ['胸痛'],
        },
      })
      .expect(201);
    expect(high.body.evaluation.severity).toBe('S1');
    expect(high.body.evaluation.ruleId).toBe('OTHER-SYMPTOM-001');
    expect(high.body.alert).not.toBeNull();
    const ldlHigh = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { ldl: 3.8 },
      })
      .expect(201);
    expect(ldlHigh.body.evaluation.ruleId).toBe('OTHER-LDL-001');
    expect(ldlHigh.body.evaluation.message).toContain('<3.6');
    expect(ldlHigh.body.alert).not.toBeNull();
    const snoozed = await request(server)
      .post(`/v1/clinician/alerts/${ldlHigh.body.alert.id}/snooze`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ days: 7, reason: '等待复查血脂' })
      .expect(201);
    expect(snoozed.body.snoozedUntil).toBeTruthy();
    expect(snoozed.body.snoozeReason).toBe('等待复查血脂');
    const unsnoozed = await request(server)
      .post(`/v1/clinician/alerts/${ldlHigh.body.alert.id}/unsnooze`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ reason: '提前恢复处置' })
      .expect(201);
    expect(unsnoozed.body.snoozedUntil).toBeUndefined();
    const ldlRepeat = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { ldl: 3.9 },
      })
      .expect(201);
    expect(ldlRepeat.body.evaluation.ruleId).toBe('OTHER-LDL-001');
    expect(ldlRepeat.body.alert).toBeNull();
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: {},
      })
      .expect(400);
  });

  it('uses patient-specific lipid and uric acid targets', async () => {
    const token = await consentAndToken();
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .put('/v1/clinician/patients/pat-001/targets')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        ldlTarget: 2.2,
        uricAcidTarget: 300,
        note: 'E2E 个体化目标',
      })
      .expect(200);
    const targets = await request(server)
      .get('/v1/clinician/patients/pat-001/targets')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(targets.body.ldlTarget).toBe(2.2);
    expect(targets.body.uricAcidTarget).toBe(300);
    const measured = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { ldl: 2.5 },
      })
      .expect(201);
    expect(measured.body.evaluation.ruleId).toBe('OTHER-LDL-001');
    expect(measured.body.evaluation.message).toContain('<2.2');
    expect(measured.body.alert).not.toBeNull();
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.targets.ldlTarget).toBe(2.2);
    await request(server)
      .delete('/v1/clinician/patients/pat-001/targets')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
  });

  it('does not create an alert for normal blood pressure', async () => {
    const token = await consentAndToken();
    await createBp(token, 125, 82).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const alerts = await request(server)
      .get('/v1/clinician/alerts')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(alerts.body).toHaveLength(0);
  });

  it('normalizes legacy BP context to unknown without fabricating medication timing', async () => {
    const token = await consentAndToken();
    const res = await createBp(token, 128, 78).expect(201);
    expect(res.body.measurement.context.bpMedicationState).toBe('unknown');
    expect(res.body.measurement.context.bpSetting).toBe('unknown');
    expect(res.body.measurement.context.contextIncomplete).toBe(true);
  });

  it('stores detailed BP medication and measurement context', async () => {
    const token = await consentAndToken();
    const res = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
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
      })
      .expect(201);
    expect(res.body.measurement.context.bpMedicationState).toBe('after');
    expect(res.body.measurement.context.bpSetting).toBe('home');
    expect(res.body.measurement.context.doseInterval).toBe('2_6h');
    expect(res.body.measurement.context.contextIncomplete).toBe(false);
  });

  it('averages 2–3 BP readings and preserves raw readings', async () => {
    const token = await consentAndToken();
    const res = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { systolic: 130, diastolic: 82, pulse: 72 },
        context: {
          symptoms: [],
          bpMedicationState: 'before',
          bpSetting: 'home',
          bpPosition: 'sitting',
          bpArm: 'left',
          readings: [
            { systolic: 128, diastolic: 80, pulse: 70 },
            { systolic: 132, diastolic: 84, pulse: 74 },
          ],
          intervalConfirmed: true,
        },
      })
      .expect(201);
    expect(res.body.measurement.values).toMatchObject({
      systolic: 130,
      diastolic: 82,
      pulse: 72,
    });
    expect(res.body.measurement.context.readingCount).toBe(2);
    expect(res.body.measurement.context.readings).toHaveLength(2);

    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { systolic: 130, diastolic: 82 },
        context: {
          symptoms: [],
          bpMedicationState: 'before',
          bpSetting: 'home',
          readings: [{ systolic: 128, diastolic: 80 }],
        },
      })
      .expect(400);
  });

  it('requires meal start time for post-meal 2h glucose', async () => {
    const token = await consentAndToken();
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'glucose',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { value: 7.2, unit: 'mmol/L' },
        context: {
          glucoseTiming: 'post_meal_2h',
          medicationTaken: 'yes',
        },
      })
      .expect(400);
  });

  it('creates S1 alert for severe BP without symptoms', async () => {
    const token = await consentAndToken();
    const res = await createBp(token, 182, 108).expect(201);
    expect(res.body.evaluation.severity).toBe('S1');
    expect(res.body.alert.severity).toBe('S1');
    expect(res.body.evaluation.nextAction).toBe('recheck');
    const trend = await request(server)
      .get('/v1/me/trends?metric=blood_pressure&days=30')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(trend.body.series[0].alert.id).toBe(res.body.alert.id);
    expect(trend.body.series[0].alert.status).toBe('open');
  });

  it('creates S0 alert for severe BP with chest pain', async () => {
    const token = await consentAndToken();
    const res = await createBp(token, 185, 115, ['chest_pain']).expect(201);
    expect(res.body.evaluation.severity).toBe('S0');
    expect(res.body.evaluation.nextAction).toBe('emergency_120');
    expect(res.body.alert.slaDueAt).toBeTruthy();
  });

  it('notifies organization clinicians for S0 without care access', async () => {
    const token = await login(PATIENT2_PHONE);
    const created = await createBp(
      token,
      188,
      118,
      ['chest_pain'],
      's0-no-care-access',
    ).expect(201);
    const notifications = await store.listNotifications('usr-gp-001');
    expect(
      notifications.some(
        (item) =>
          item.title.includes('S0') && item.patientId === 'pat-002',
      ),
    ).toBe(true);
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/ack`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'contact_patient', note: 'S0 fallback test' })
      .expect(201);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/close`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ disposition: 'false_positive', note: 'S0 fallback test cleanup' })
      .expect(201);
  });

  it('creates S1 alert for hypoglycemia with insulin', async () => {
    const token = await consentAndToken();
    const res = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'glucose',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { value: 3.2, unit: 'mmol/L', kind: 'fasting' },
        context: { medications: ['insulin'], symptoms: ['hypoglycemia_symptoms'] },
      })
      .expect(201);
    expect(res.body.evaluation.severity).toBe('S1');
    expect(res.body.alert.ruleId).toBe('DM-GLU-001');
  });

  it('creates S0 alert for severe hypoglycemia with unconsciousness', async () => {
    const token = await consentAndToken();
    const res = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'glucose',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { value: 2.6, unit: 'mmol/L' },
        context: { conscious: false },
      })
      .expect(201);
    expect(res.body.evaluation.severity).toBe('S0');
    expect(res.body.alert.ruleId).toBe('DM-GLU-002');
  });

  it('rejects out-of-range blood pressure', async () => {
    const token = await consentAndToken();
    await createBp(token, 301, 120).expect(400);
  });

  it('rejects systolic <= diastolic', async () => {
    const token = await consentAndToken();
    await createBp(token, 80, 120).expect(400);
  });

  it('rejects unknown measurement fields', async () => {
    const token = await consentAndToken();
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { systolic: 120, diastolic: 80 },
        unexpected: true,
      })
      .expect(400);
  });

  it('is idempotent for the same clientRequestId', async () => {
    const token = await consentAndToken();
    const first = await createBp(token, 145, 92, [], 'req-001').expect(201);
    const second = await createBp(token, 145, 92, [], 'req-001').expect(201);
    expect(second.body.measurement.id).toBe(first.body.measurement.id);
    expect(await store.listMeasurements('pat-001')).toHaveLength(1);
  });

  it('lists patient measurements', async () => {
    const token = await consentAndToken();
    await createBp(token, 128, 78).expect(201);
    const res = await request(server)
      .get('/v1/me/measurements?type=blood_pressure')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].type).toBe('blood_pressure');
  });

  it('exports patient measurements as audited CSV', async () => {
    const token = await consentAndToken();
    await createBp(token, 126, 76).expect(201);
    const exported = await request(server)
      .get('/v1/me/measurements/export.csv?type=blood_pressure&days=90')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    expect(exported.headers['content-disposition']).toContain(
      'trend-blood_pressure-90d.csv',
    );
    expect(exported.text.startsWith('\ufeff')).toBe(true);
    expect(exported.text).toContain('"时间","指标","结果","情况","评价"');
    expect(exported.text).toContain('126/76 mmHg');
    const audit = (await store.listAudit(500)).find(
      (item) => item.action === 'patient.measurements.export',
    );
    expect(audit).toBeTruthy();
    expect(audit?.patientId).toBe('pat-001');
    expect(JSON.parse(String(audit?.reason))).toMatchObject({
      type: 'blood_pressure',
      days: 90,
    });
    await request(server)
      .get('/v1/me/measurements/export.csv')
      .expect(401);
  });

  it('paginates patient measurements on the server', async () => {
    const token = await consentAndToken();
    await createBp(token, 124, 74).expect(201);
    await createBp(token, 130, 80).expect(201);
    const first = await request(server)
      .get('/v1/me/measurements/page?type=blood_pressure&page=1&pageSize=1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(first.body.page).toBe(1);
    expect(first.body.pageSize).toBe(1);
    expect(first.body.items).toHaveLength(1);
    expect(first.body.total).toBeGreaterThanOrEqual(2);
    const second = await request(server)
      .get('/v1/me/measurements/page?type=blood_pressure&page=2&pageSize=1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(second.body.page).toBe(2);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);
    await request(server)
      .get('/v1/me/measurements/page')
      .expect(401);
  });

  it('returns a trend for blood pressure', async () => {
    const token = await consentAndToken();
    await createBp(token, 128, 78).expect(201);
    await createBp(token, 142, 90).expect(201);
    const res = await request(server)
      .get('/v1/me/trends?metric=blood_pressure&days=30')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.count).toBe(2);
    expect(res.body.average).toBe(135);
    expect(res.body.targetRate).toBe(0.5);
    expect(
      res.body.series.every(
        (item: { secondaryValue?: number }) =>
          item.secondaryValue !== undefined,
      ),
    ).toBe(true);
  });

  it('filters BP trend by medication context', async () => {
    const token = await consentAndToken();
    for (const [systolic, diastolic, state] of [
      [120, 80, 'before'],
      [140, 90, 'before'],
      [150, 95, 'after'],
    ] as const) {
      await request(server)
        .post('/v1/me/measurements')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'blood_pressure',
          measuredAt: new Date().toISOString(),
          source: 'patient',
          values: { systolic, diastolic, pulse: 72 },
          context: {
            symptoms: [],
            bpMedicationState: state,
            bpSetting: 'home',
            bpPosition: 'sitting',
            bpArm: 'left',
          },
        })
        .expect(201);
    }
    const before = await request(server)
      .get('/v1/me/trends?metric=blood_pressure&days=30&medicationState=before')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(before.body.count).toBe(2);
    expect(before.body.average).toBe(130);
    expect(before.body.filter.medicationState).toBe('before');

    await request(server)
      .get('/v1/me/trends?metric=blood_pressure&days=30&medicationState=bad')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('blocks a patient from clinician worklist', async () => {
    const token = await patientToken();
    await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('shows alerts in clinician worklist', async () => {
    const token = await consentAndToken();
    await createBp(token, 185, 115, ['chest_pain']).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const res = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(res.body.counts.s0).toBe(1);
    expect(res.body.urgent).toHaveLength(1);
    expect(res.body.urgent[0].patientName).toBe('张*');
    expect(res.body.workbench).toBeDefined();
    expect(res.body.workbench.dueFollowUps.count).toBe(0);
    expect(res.body.workbench.waistRetests.count).toBe(0);
    expect(res.body.workbench.unsignedCarePlans).toBe(0);
    expect(res.body.workbench.pendingReferrals).toBe(0);
    expect(res.body.workbench.unverifiedDocuments).toBe(0);
    const batch = await request(server)
      .post('/v1/clinician/alerts/batch-claim')
      .set('Authorization', `Bearer ${clinician}`)
      .send({ alertIds: [res.body.urgent[0].id] })
      .expect(201);
    expect(batch.body.claimed).toBe(1);
    expect(batch.body.skipped).toBe(0);
    const assignable = await request(server)
      .get('/v1/clinician/assignable-users')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(assignable.body.length).toBeGreaterThan(0);
    const reassigned = await request(server)
      .post('/v1/clinician/alerts/batch-assign')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        alertIds: [res.body.urgent[0].id],
        assigneeId: assignable.body[0].id,
      })
      .expect(201);
    expect(reassigned.body.assigned).toBe(1);
    expect(reassigned.body.assigneeName).toBeTruthy();
  });

  it('returns care gap overview for the clinician scope', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const res = await request(server)
      .get('/v1/clinician/care-gaps/overview')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(res.body.generatedAt).toBeTruthy();
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        patients: expect.any(Number),
        total: expect.any(Number),
        high: expect.any(Number),
        medium: expect.any(Number),
        low: expect.any(Number),
        openTasks: expect.any(Number),
      }),
    );
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.meta.patientScanned).toEqual(expect.any(Number));
  });

  it('moves a patient to another organization and scopes clinician access', async () => {
    const sys = await login('13900000000');
    const clinician = await login(CLINICIAN_PHONE);
    const before = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(before.body.some((p: any) => p.id === 'pat-001')).toBe(true);
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001')
      .set('Authorization', `Bearer ${sys}`)
      .send({ organizationId: 'TH-CHC-02' })
      .expect(200)
      .expect((res) => {
        expect(res.body.organizationId).toBe('TH-CHC-02');
      });
    const after = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(after.body.some((p: any) => p.id === 'pat-001')).toBe(false);
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001')
      .set('Authorization', `Bearer ${sys}`)
      .send({ organizationId: 'TH-CHC-01' })
      .expect(200);
  });

  it('completes patient transfer through release and accept', async () => {
    const patient = await consentAndToken();
    const sys = await login('13900000000');
    const created = await request(server)
      .post('/v1/me/transfer-requests')
      .set('Authorization', `Bearer ${patient}`)
      .send({ toOrgId: 'TH-CHC-02', reason: 'E2E 转机构' })
      .expect(201);
    expect(created.body.slaDueAt).toBeTruthy();
    expect(created.body.overdue).toBe(false);
    await request(server)
      .post(`/v1/me/transfer-requests/${created.body.id}/documents`)
      .set('Authorization', `Bearer ${patient}`)
      .field('type', 'other')
      .attach('file', Buffer.from('%PDF-1.4 transfer material'), {
        filename: 'transfer.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    await request(server)
      .post(`/v1/admin/patient-transfer-requests/${created.body.id}/release`)
      .set('Authorization', `Bearer ${sys}`)
      .expect(201);
    const accepted = await request(server)
      .post(`/v1/admin/patient-transfer-requests/${created.body.id}/accept`)
      .set('Authorization', `Bearer ${sys}`)
      .expect(201);
    expect(accepted.body.status).toBe('accepted');
    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(
      notifications.body.some((item: any) =>
        String(item.title).includes('转机构申请已接收'),
      ),
    ).toBe(true);
    const moved = await store.getPatient('pat-001');
    expect(moved?.organizationId).toBe('TH-CHC-02');
    await request(server)
      .put('/v1/admin/staff/usr-gp-001/organization')
      .set('Authorization', `Bearer ${sys}`)
      .send({ organizationId: 'TH-CHC-02' })
      .expect(200);
    const newOrgClinician = await login(CLINICIAN_PHONE);
    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(200);
    const task = worklist.body.transferFollowUps.find(
      (item: any) => item.patientId === 'pat-001',
    );
    expect(task).toBeTruthy();
    expect(task.assignedToMe).toBe(false);
    await request(server)
      .post(`/v1/clinician/transfer-follow-ups/${task.requestId}/claim`)
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(201);
    const claimed = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(200);
    expect(
      claimed.body.transferFollowUps.find(
        (item: any) => item.patientId === 'pat-001',
      )?.assignedToMe,
    ).toBe(true);
    await request(server)
      .post(
        `/v1/admin/patient-transfer-requests/${task.requestId}/assign-followup`,
      )
      .set('Authorization', `Bearer ${sys}`)
      .send({ clinicianId: 'usr-gp-001' })
      .expect(201);
    await store.updateTransferRequest(task.requestId, {
      acceptedAt: new Date(Date.now() - 8 * 86_400_000).toISOString(),
    });
    const escalation = await request(server)
      .post('/v1/admin/patient-transfer-requests/escalate-overdue')
      .set('Authorization', `Bearer ${sys}`)
      .expect(201);
    expect(escalation.body.escalated).toBeGreaterThanOrEqual(1);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(200);
    expect(
      detail.body.transferTimeline.some(
        (item: any) => item.type === 'accepted',
      ),
    ).toBe(true);
    expect(detail.body.transferDocuments).toHaveLength(1);
    expect(detail.body.transferDocuments[0].metadata.transferRequestId).toBe(
      created.body.id,
    );
    await request(server)
      .post('/v1/clinician/patients/pat-001/follow-ups')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .send({
        type: 'phone',
        completedAt: new Date().toISOString(),
        outcome: 'completed',
        assessment: '转机构首次随访：血压稳定。',
        planChanges: '继续原方案，两周后复诊。',
        nextAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      })
      .expect(201);
    const handover = await request(server)
      .get('/v1/clinician/patients/pat-001/transfer-handover')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(200);
    expect(handover.body.status).toBe('draft');
    const signed = await request(server)
      .post('/v1/clinician/patients/pat-001/transfer-handover/sign')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .send({})
      .expect(201);
    expect(signed.body.status).toBe('signed');
    const archived = await request(server)
      .post('/v1/clinician/patients/pat-001/transfer-handover/pdf')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(201);
    expect(archived.body.mime).toBe('application/pdf');
    expect(archived.body.size).toBeGreaterThan(1000);
    const archivedAgain = await request(server)
      .post('/v1/clinician/patients/pat-001/transfer-handover/pdf')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(201);
    expect(archivedAgain.body.id).toBe(archived.body.id);
    expect(archivedAgain.body.existing).toBe(true);
    const pdf = await request(server)
      .get(
        `/v1/clinician/patients/pat-001/documents/${archived.body.id}/download`,
      )
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(
      (await store.listAudit(1000)).some(
        (item) =>
          item.action === 'document.download' &&
          item.resourceId === archived.body.id,
      ),
    ).toBe(true);
    const packageFile = await request(server)
      .get('/v1/clinician/patients/pat-001/transfer-handover/package')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .buffer(true)
      .parse((res, callback) => {
        res.setEncoding('binary');
        let data = '';
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => callback(null, Buffer.from(data, 'binary')));
      })
      .expect(200);
    expect(packageFile.headers['content-type']).toContain('application/zip');
    expect(packageFile.body.subarray(0, 2).toString()).toBe('PK');
    const packageEntries = unzipSync(new Uint8Array(packageFile.body));
    expect(packageEntries['manifest.json']).toBeTruthy();
    expect(packageEntries['交接小结.pdf']).toBeTruthy();
    expect(
      packageEntries['转诊材料/01-other.pdf'],
    ).toBeTruthy();
    const manifest = JSON.parse(
      Buffer.from(packageEntries['manifest.json']).toString('utf8'),
    );
    expect(manifest.files).toHaveLength(2);
    for (const file of manifest.files) {
      expect(
        createHash('sha256')
          .update(Buffer.from(packageEntries[file.name]))
          .digest('hex'),
      ).toBe(file.sha256);
    }
    const archivedPackage = await request(server)
      .post('/v1/clinician/patients/pat-001/transfer-handover/package/archive')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(201);
    expect(archivedPackage.body.mime).toBe('application/zip');
    expect(archivedPackage.body.sha256).toHaveLength(64);
    expect(archivedPackage.body.metadata.archiveSha256).toBe(
      archivedPackage.body.sha256,
    );
    const archivedPackageAgain = await request(server)
      .post('/v1/clinician/patients/pat-001/transfer-handover/package/archive')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(201);
    expect(archivedPackageAgain.body.id).toBe(archivedPackage.body.id);
    expect(archivedPackageAgain.body.existing).toBe(true);
    const archivedZip = await request(server)
      .get(
        `/v1/clinician/patients/pat-001/documents/${archivedPackage.body.id}/download`,
      )
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .buffer(true)
      .parse((res, callback) => {
        res.setEncoding('binary');
        let data = '';
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => callback(null, Buffer.from(data, 'binary')));
      })
      .expect(200);
    expect(archivedZip.body.subarray(0, 2).toString()).toBe('PK');
    const mine = await request(server)
      .get('/v1/me/transfer-requests')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    const mineRequest = mine.body.find(
      (item: any) => item.id === created.body.id,
    );
    expect(mineRequest.package.id).toBe(archivedPackage.body.id);
    expect(mineRequest.package.sha256).toBe(archivedPackage.body.sha256);
    expect(mineRequest.handover.id).toBe(archived.body.id);
    expect(mineRequest.handover.sha256).toBe(archived.body.sha256);
    const patientHandoverPdf = await request(server)
      .get(`/v1/me/documents/${mineRequest.handover.id}/download`)
      .set('Authorization', `Bearer ${patient}`)
      .buffer(true)
      .parse((res, callback) => {
        res.setEncoding('binary');
        let data = '';
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => callback(null, Buffer.from(data, 'binary')));
      })
      .expect(200);
    expect(patientHandoverPdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(
      mineRequest.documents.some(
        (item: any) => item.id === archivedPackage.body.id,
      ),
    ).toBe(false);
    const patientZip = await request(server)
      .get(`/v1/me/documents/${archivedPackage.body.id}/download`)
      .set('Authorization', `Bearer ${patient}`)
      .buffer(true)
      .parse((res, callback) => {
        res.setEncoding('binary');
        let data = '';
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => callback(null, Buffer.from(data, 'binary')));
      })
      .expect(200);
    expect(patientZip.body.subarray(0, 2).toString()).toBe('PK');
    const acknowledged = await request(server)
      .post(
        `/v1/me/transfer-requests/${created.body.id}/handover/acknowledge`,
      )
      .set('Authorization', `Bearer ${patient}`)
      .expect(201);
    expect(acknowledged.body.handoverAcknowledgedAt).toBeTruthy();
    const clinicianDetail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${newOrgClinician}`)
      .expect(200);
    expect(
      clinicianDetail.body.transferHandover.acknowledgedAt,
    ).toBeTruthy();
    expect(
      clinicianDetail.body.transferTimeline.some(
        (item: any) => item.type === 'handover_acknowledged',
      ),
    ).toBe(true);
    await request(server)
      .put('/v1/admin/staff/usr-gp-001/organization')
      .set('Authorization', `Bearer ${sys}`)
      .send({ organizationId: 'TH-CHC-01' })
      .expect(200);
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001')
      .set('Authorization', `Bearer ${sys}`)
      .send({ organizationId: 'TH-CHC-01' })
      .expect(200);
  });

  it('scopes clinicians by resident and co-managed organizations', async () => {
    const sys = await login('13900000000');
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001/affiliations')
      .set('Authorization', `Bearer ${sys}`)
      .send({ residentOrgId: 'TH-CHC-01', managingOrgId: 'TH-CHC-02' })
      .expect(200);
    const byResident = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const residentPatient = byResident.body.find(
      (item: any) => item.id === 'pat-001',
    );
    expect(residentPatient.accessTypes).toContain('resident');
    expect(residentPatient.accessTypes).not.toContain('managing');

    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001/affiliations')
      .set('Authorization', `Bearer ${sys}`)
      .send({ residentOrgId: 'TH-CHC-02', managingOrgId: 'TH-CHC-02' })
      .expect(200);
    const noAccess = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(noAccess.body.some((item: any) => item.id === 'pat-001')).toBe(false);

    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-01',
        userId: 'usr-gp-001',
        legacyException: true,
        legacyReason: 'E2E fixture',
      })
      .expect(201);
    const byAccess = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const accessPatient = byAccess.body.find(
      (item: any) => item.id === 'pat-001',
    );
    expect(accessPatient.accessTypes).toContain('co_managed');
    expect(accessPatient.coManagedOrgNames).toContain(
      '广州市天河区沙河街道社区卫生服务中心',
    );

    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001/affiliations')
      .set('Authorization', `Bearer ${sys}`)
      .send({ residentOrgId: 'TH-CHC-01', managingOrgId: 'TH-CHC-01' })
      .expect(200);
  });

  it('acknowledges an alert and records assignment', async () => {
    const token = await consentAndToken();
    const created = await createBp(token, 182, 108).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const res = await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/ack`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'contact_patient', note: 'Called patient' })
      .expect(201);
    expect(res.body.status).toBe('acknowledged');
    expect(res.body.assignedTo).toBe('usr-gp-001');
  });

  it('closes an alert with disposition', async () => {
    const token = await consentAndToken();
    const created = await createBp(token, 182, 108).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const ack = await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/ack`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'contact_patient' })
      .expect(201);
    const res = await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/close`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ disposition: 'resolved', note: 'Rechecked and stable' })
      .expect(201);
    expect(ack.body.id).toBe(created.body.alert.id);
    expect(res.body.status).toBe('closed');
    expect(res.body.disposition).toBe('resolved');

    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const closed = worklist.body.recentClosed.find(
      (item: { id: string }) => item.id === created.body.alert.id,
    );
    expect(closed?.patientName).toBe('张*');
  });

  it('rejects closing an already closed alert', async () => {
    const token = await consentAndToken();
    const created = await createBp(token, 182, 108).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/ack`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'contact_patient' })
      .expect(201);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/close`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ disposition: 'resolved', note: 'ok' })
      .expect(201);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/close`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ disposition: 'resolved', note: 'again' })
      .expect(409);
  });

  it('lists clinician patients with open alert count', async () => {
    const token = await consentAndToken();
    await createBp(token, 182, 108).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const res = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const patient = res.body.find((p: any) => p.id === 'pat-001');
    expect(patient.openAlerts).toBe(1);
  });

  it('returns patient 360 detail for clinician', async () => {
    const token = await consentAndToken();
    await createBp(token, 128, 78).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const res = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(res.body.id).toBe('pat-001');
    expect(res.body.healthDataConsent).toBe(true);
    expect(res.body.measurements.length).toBeGreaterThan(0);
    expect(res.body.measurements).toHaveLength(1);
  });

  it('exposes the S0 escalation policy and records an escalation event', async () => {
    const token = await consentAndToken();
    const created = await createBp(token, 185, 115, ['chest_pain']).expect(201);
    const clinician = await login(CLINICIAN_PHONE);

    const policy = await request(server)
      .get('/v1/clinician/escalation-policy')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(policy.body.ackSlaMinutes).toBe(5);
    expect(policy.body.steps).toHaveLength(3);

    const escalated = await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/escalate`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ reason: 'S0 5 分钟未认领，升级值班负责人' })
      .expect(201);
    expect(escalated.body.event.action).toBe('escalated');
    expect(escalated.body.event.actorId).toBe('usr-gp-001');

    const events = await request(server)
      .get(`/v1/clinician/alerts/${created.body.alert.id}/events`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(events.body).toHaveLength(1);
    expect(events.body[0].note).toContain('值班负责人');
  });

  it('auto-escalates overdue open S0 alerts', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const overdue = await store.createAlert({
      patientId: 'pat-001',
      severity: 'S0',
      ruleId: 'TEST-S0',
      ruleVersion: '1.0.0',
      message: 'test overdue S0',
      trigger: {},
      slaDueAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const run = await request(server)
      .post('/v1/clinician/escalations/run')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(
      run.body.notified.some(
        (item: { alertId: string; status: string }) =>
          item.alertId === overdue.id && item.status === 'simulated',
      ),
    ).toBe(true);

    const events = await request(server)
      .get(`/v1/clinician/alerts/${overdue.id}/events`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(events.body.some((event: { action: string }) => event.action === 'escalated')).toBe(
      true,
    );
    const sent = events.body.find(
      (event: { action: string }) => event.action === 'notify_simulated',
    );
    expect(sent).toBeTruthy();
    expect(JSON.parse(sent.note).simulated).toBe(true);
    expect(sent.actorName).toBe('系统');

    // The same policy step must not be dispatched twice.
    const again = await request(server)
      .post('/v1/clinician/escalations/run')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(again.body.notified).toHaveLength(0);
  });

  it('saves a patient baseline and exposes it in clinician 360', async () => {
    const token = await consentAndToken();
    const empty = await request(server)
      .get('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(empty.body.allergies).toEqual([]);

    const saved = await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .send({
        age: 66,
        contactPhone: '13800000002',
        heightCm: 170,
        weightKg: 68,
        smokingStatus: 'never',
        alcoholUse: 'none',
        allergies: ['青霉素'],
        familyHistory: ['高血压'],
        characteristics: ['脑卒中', '吸烟', '运动量过少'],
        managementCategories: [
          'hypertension',
          'diabetes',
          'suboptimal_health',
          'health_management',
        ],
      })
      .expect(200);
    expect(saved.body.characteristics).toEqual([
      '脑卒中',
      '吸烟',
      '运动量过少',
    ]);
    expect(saved.body.managementCategories).toEqual([
      'hypertension',
      'diabetes',
      'suboptimal_health',
      'health_management',
    ]);
    expect(saved.body.age).toBe(66);
    expect(saved.body.contactPhone).toBe('13800000002');
    expect(saved.body.heightCm).toBe(170);
    expect(saved.body.allergies).toEqual(['青霉素']);
    expect(saved.body.bmi).toBeCloseTo(23.5, 1);
    expect(saved.body.weightAdvice).toBeTruthy();

    const bmi = await request(server)
      .get('/v1/me/bmi-trend?days=90')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(bmi.body.count).toBe(1);
    expect(bmi.body.series[0].bmi).toBeCloseTo(23.5, 1);

    const clinician = await login(CLINICIAN_PHONE);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.baseline.heightCm).toBe(170);
    expect(detail.body.baseline.familyHistory).toEqual(['高血压']);
  });

  it('stores an identity number hash for family matching without exposing the number', async () => {
    const token = await consentAndToken();
    const saved = await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .send({ idNumber: '110101199001019999' })
      .expect(200);
    expect(saved.body.hasIdNumber).toBe(true);
    expect(saved.body.idNumber).toBeUndefined();

    const fetched = await request(server)
      .get('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(fetched.body.hasIdNumber).toBe(true);
    expect(fetched.body.idNumber).toBeUndefined();

    await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .send({ idNumber: '123' })
      .expect(400);
  });

  it('calculates BMI from baseline height and syncs weight to 360', async () => {
    const patient = await consentAndToken();
    await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${patient}`)
      .send({
        heightCm: 170,
        weightKg: 70,
        waistCm: 95,
        sex: 'male',
      })
      .expect(200);
    const recorded = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${patient}`)
      .send({
        type: 'weight',
        measuredAt: new Date(Date.now() + 60_000).toISOString(),
        source: 'patient',
        clientRequestId: `e2e-bmi-weight-${Date.now()}`,
        values: { weightKg: 75 },
        context: {
          waistCm: 96,
          waistContext: {
            fasting: true,
            endExpiration: true,
            tapeSnug: true,
          },
        },
      })
      .expect(201);
    expect(recorded.body.measurement.type).toBe('weight');
    const bmi = await request(server)
      .get('/v1/me/bmi-trend?days=30')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(bmi.body.bmi).toBe(26);
    const bmiDetail = await request(server)
      .get('/v1/me/measurements/page?type=weight&page=1&pageSize=10')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(bmiDetail.body.items[0].values.bmi).toBe(26);
    expect(bmi.body.series.at(-1).weightKg).toBe(75);
    expect(bmi.body.waistCm).toBe(96);
    expect(bmi.body.centralObesity).toBe(true);
    expect(bmi.body.waistThreshold).toBe(90);
    expect(bmi.body.waistHeightRatio).toBe(0.565);
    expect(bmi.body.waistHeightStatus).toBe('increased');
    expect(bmi.body.waistQuality).toBe('standard');
    expect(bmi.body.waistRetestSuggested).toBe(false);
    const baseline = await request(server)
      .get('/v1/me/baseline')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(baseline.body.weightKg).toBe(75);
    const clinician = await login(CLINICIAN_PHONE);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.bmiTrend.latestWeight).toBe(75);
    expect(detail.body.bmiTrend.latestBmi).toBe(26);
    expect(detail.body.bmiTrend.latestWaist).toBe(96);
    expect(detail.body.bmiTrend.centralObesity).toBe(true);
    expect(detail.body.bmiTrend.waistHeightRatio).toBe(0.565);
    expect(detail.body.bmiTrend.waistQuality).toBe('standard');
    expect(detail.body.bmiTrend.waistRetestSuggested).toBe(false);
    expect(detail.body.bmiTrend.series.length).toBeGreaterThanOrEqual(2);
  });

  it('creates one waist retest follow-up for non-standard measurement', async () => {
    const patientTokenValue = await consentAndToken();
    await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({ heightCm: 170, weightKg: 70, waistCm: 95, sex: 'male' })
      .expect(200);
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        type: 'weight',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { weightKg: 75 },
        context: { waistCm: 96 },
      })
      .expect(201);
    const tasks = (await store.listFollowUps('pat-001')).filter((item) =>
      String(item.assessment ?? '').startsWith('腰围复测'),
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].scheduledAt).toBeTruthy();
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        type: 'weight',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { weightKg: 76 },
        context: {
          waistCm: 97,
          waistContext: {
            fasting: true,
            endExpiration: true,
            tapeSnug: true,
          },
        },
      })
      .expect(201);
    const completedTask = (
      await store.listFollowUps('pat-001')
    ).find((item) => item.id === tasks[0].id)!;
    expect(completedTask.completedAt).toBeTruthy();
    expect(completedTask.outcome).toBe('completed');
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        type: 'weight',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { weightKg: 76 },
        context: {
          waistCm: 97,
          waistContext: {
            fasting: true,
            endExpiration: false,
            tapeSnug: false,
          },
        },
      })
      .expect(201);
    const allTasks = (await store.listFollowUps('pat-001')).filter((item) =>
      String(item.assessment ?? '').startsWith('腰围复测'),
    );
    expect(allTasks).toHaveLength(2);
    const openTask = allTasks.find((item) => !item.completedAt)!;
    expect(openTask).toBeDefined();
    openTask.scheduledAt = new Date(Date.now() - 3_600_000).toISOString();
    const worker = app.get(WaistRetestWorker);
    const reminder = await worker.run();
    expect(reminder.reminded).toBeGreaterThanOrEqual(1);
    expect(
      (await store.listFollowUps('pat-001')).find(
        (item) => item.id === openTask.id,
      )?.reminderCount,
    ).toBe(1);
    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(
      notifications.body.some(
        (item: { title: string }) => item.title === '请复测腰围',
      ),
    ).toBe(true);
    expect(
      notifications.body.some(
        (item: { title: string }) =>
          item.title === '腰围复测任务待完成',
      ),
    ).toBe(true);
    expect(
      notifications.body.some(
        (item: { title: string }) => item.title === '腰围复测已完成',
      ),
    ).toBe(true);
    const patientTasks = await request(server)
      .get('/v1/me/tasks')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(
      patientTasks.body.some(
        (item: { id: string; title: string }) =>
          item.id === openTask.id && item.title === '腰围复测',
      ),
    ).toBe(true);
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .post(
        `/v1/clinician/patients/pat-001/follow-ups/${openTask.id}/action`,
      )
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'complete' })
      .expect(201);
    const closed = (
      await store.listFollowUps('pat-001')
    ).find((item) => item.id === openTask.id);
    expect(closed?.completedAt).toBeTruthy();
    expect(
      (await request(server)
        .get('/v1/me/tasks')
        .set('Authorization', `Bearer ${patientTokenValue}`)
        .expect(200)).body,
    ).toHaveLength(0);
    expect(
      (await request(server)
        .get('/v1/me/tasks?status=completed')
        .set('Authorization', `Bearer ${patientTokenValue}`)
        .expect(200)).body,
    ).toHaveLength(2);
    const sys = await login('13900000000');
    const stats = await request(server)
      .get('/v1/admin/analytics/waist-retest')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(stats.body.summary.total).toBe(2);
    expect(stats.body.summary.completed).toBe(2);
    expect(stats.body.summary.completionRate).toBe(100);
    expect(stats.body.trend).toHaveLength(8);
    expect(
      stats.body.trend.some(
        (item: { total: number; completed: number }) =>
          item.total >= 2 && item.completed >= 2,
      ),
    ).toBe(true);
    expect(
      stats.body.byOrganization.some(
        (item: { completionRate: number }) => item.completionRate === 100,
      ),
    ).toBe(true);
    expect(stats.body.boundary).toContain('不含患者姓名');
  });

  it('creates one weight-change follow-up alert for a 5% change', async () => {
    const token = await consentAndToken();
    await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .send({ heightCm: 170, weightKg: 80 })
      .expect(200);

    const first = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'weight',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { weightKg: 70 },
        context: {},
        clientRequestId: `weight-change-${Date.now()}`,
      })
      .expect(201);
    expect(first.body.evaluation.severity).toBe('S2');
    expect(first.body.evaluation.ruleId).toBe('WEIGHT-CHANGE-001');
    expect(first.body.alert.severity).toBe('S2');
    expect(
      new Date(first.body.alert.slaDueAt).getTime() - Date.now(),
    ).toBeGreaterThan(71 * 60 * 60 * 1000);

    const second = await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'weight',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { weightKg: 69.5 },
        context: {},
        clientRequestId: `weight-change-2-${Date.now()}`,
      })
      .expect(201);
    expect(second.body.evaluation.severity).toBe('S2');
    expect(second.body.alert).toBeNull();

    const clinician = await login(CLINICIAN_PHONE);
    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const weightAlerts = worklist.body.followUps.filter(
      (item: { ruleId: string }) => item.ruleId === 'WEIGHT-CHANGE-001',
    );
    expect(weightAlerts).toHaveLength(1);

    const completed = await request(server)
      .post(`/v1/clinician/alerts/${weightAlerts[0].id}/follow-up`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        type: 'phone',
        outcome: 'completed',
        note: '已电话联系，确认近期饮食变化，建议复测并预约门诊。',
        nextAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      })
      .expect(201);
    expect(completed.body.alert.status).toBe('closed');
    expect(completed.body.followUp.type).toBe('phone');
    expect(completed.body.followUp.outcome).toBe('completed');

    const after = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(after.body.counts.s2).toBe(0);
    expect(after.body.followUps).toHaveLength(0);
  });

  it('auto-assigns an overdue S2 follow-up once', async () => {
    const alert = await store.createAlert({
      patientId: 'pat-001',
      severity: 'S2',
      ruleId: 'WEIGHT-CHANGE-001',
      ruleVersion: '1.0.0',
      message: 'test overdue follow-up',
      trigger: { values: { weightKg: 70 } },
      slaDueAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const clinician = await login(CLINICIAN_PHONE);

    const first = await request(server)
      .post('/v1/clinician/follow-ups/run')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(first.body.overdue).toBe(1);
    expect(first.body.escalated).toHaveLength(1);
    expect(first.body.escalated[0].assignedTo).toBe('usr-gp-001');

    const updated = await store.getAlert(alert.id);
    expect(updated?.assignedTo).toBe('usr-gp-001');
    const events = await store.listAlertEvents(alert.id);
    expect(events.map((event) => event.action)).toContain(
      'follow_up_escalated',
    );

    const second = await request(server)
      .post('/v1/clinician/follow-ups/run')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(second.body.escalated).toHaveLength(0);

    await request(server)
      .post(`/v1/clinician/alerts/${alert.id}/ack`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'contact_patient', note: '已电话联系，准备随访。' })
      .expect(201);
    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      worklist.body.followUps.filter(
        (item: { id: string }) => item.id === alert.id,
      ),
    ).toHaveLength(1);
  });

  it('records a lifestyle check-in and exposes it in clinician 360', async () => {
    const token = await consentAndToken();
    const created = await request(server)
      .post('/v1/me/lifestyle')
      .set('Authorization', `Bearer ${token}`)
      .send({
        diet: { saltLevel: 'high', vegetablesServings: 2 },
        activity: { daysPerWeek: 3, minutesPerDay: 30 },
        sleep: { hours: 7, quality: 'fair' },
        goals: ['reduce_salt', 'walk_more'],
      })
      .expect(201);
    expect(created.body.domain).toBe('weekly_checkin');
    expect(created.body.data.diet.saltLevel).toBe('high');

    const list = await request(server)
      .get('/v1/me/lifestyle')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(list.body.latest.id).toBe(created.body.id);

    const clinician = await login(CLINICIAN_PHONE);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.lifestyle.data.activity.daysPerWeek).toBe(3);
  });

  it('scopes a partner server to consented lifestyle data only', async () => {
    const token = await consentAndToken();
    await createBp(token, 128, 78).expect(201);
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'glucose',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { value: 6.2, unit: 'mmol/L' },
        context: { glucoseTiming: 'fasting', medicationTaken: 'no' },
      })
      .expect(201);
    await request(server)
      .post('/v1/me/lifestyle')
      .set('Authorization', `Bearer ${token}`)
      .send({ diet: { saltLevel: 'high' }, goals: ['reduce_salt'] })
      .expect(201);

    const admin = await login(ADMIN_PHONE);
    const createdOrg = await request(server)
      .post('/v1/admin/partner/organizations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'E2E 健康管理合作方' })
      .expect(201);
    let partnerKey = createdOrg.body.apiKey as string;
    const partnerOrgId = createdOrg.body.organization.id as string;
    expect(partnerKey).toMatch(/^ccp_/);
    const memberPhone = '13900000009';
    const createdMember = await request(server)
      .post(`/v1/admin/partner/organizations/${partnerOrgId}/members`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 健康管理师',
        phone: memberPhone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      })
      .expect(201);
    expect(createdMember.body.phone).toContain('****');

    const assignment = await request(server)
      .post('/v1/admin/partner/assignments')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        patientId: 'pat-001',
        partnerOrgId,
        memberId: createdMember.body.id,
        scopes: ['lifestyle', 'education', 'follow_up'],
      })
      .expect(201);

    const wrongKey = await request(server)
      .get('/v1/partner/assignments')
      .set('x-partner-key', 'ccp_wrong')
      .expect(401);
    expect(wrongKey.body.message).toBeTruthy();

    const assignments = await request(server)
      .get('/v1/partner/assignments')
      .set('x-partner-key', partnerKey)
      .expect(200);
    expect(assignments.body).toHaveLength(1);
    expect(assignments.body[0].consentActive).toBe(false);
    expect(assignments.body[0].patientName).toBe('待授权患者');

    await request(server)
      .get('/v1/partner/patients/pat-001/lifestyle')
      .set('x-partner-key', partnerKey)
      .expect(403);

    await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        purpose: 'partner_service',
        version: 'v1-draft',
        scope: { data: ['profile', 'contact', 'lifestyle'], recipients: ['partner'] },
      })
      .expect(201);

    const lifestyle = await request(server)
      .get('/v1/partner/patients/pat-001/lifestyle')
      .set('x-partner-key', partnerKey)
      .expect(200);
    expect(lifestyle.body.latest.data.diet.saltLevel).toBe('high');

    let memberToken = await login(memberPhone);
    const memberAssignments = await request(server)
      .get('/v1/partner/me/assignments')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(memberAssignments.body).toHaveLength(1);
    expect(memberAssignments.body[0].consentActive).toBe(true);
    expect(memberAssignments.body[0].patientName).not.toBe('待授权患者');

    const healthTrends = await request(server)
      .get('/v1/partner/me/patients/pat-001/health-trends')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(healthTrends.body.consent).toBe(true);
    expect(healthTrends.body.bloodPressure.length).toBeGreaterThan(0);
    expect(healthTrends.body.glucose[0].value).toBe(6.2);
    expect(
      (await store.listAudit(2000)).some(
        (item) => item.action === 'partner.health_trends.view',
      ),
    ).toBe(true);

    await request(server)
      .post(
        `/v1/admin/partner/organizations/${partnerOrgId}/members/${createdMember.body.id}/status`,
      )
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'disabled' })
      .expect(201);
    await request(server)
      .get('/v1/partner/me/assignments')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(401);
    await request(server)
      .post('/v1/auth/otp/verify')
      .send({ phone: memberPhone, code: '123456' })
      .expect(401);
    await request(server)
      .post(
        `/v1/admin/partner/organizations/${partnerOrgId}/members/${createdMember.body.id}/status`,
      )
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'active' })
      .expect(201);
    memberToken = await login(memberPhone);

    const engagement = await request(server)
      .post('/v1/partner/engagements')
      .set('x-partner-key', partnerKey)
      .send({
        patientId: 'pat-001',
        type: 'call',
        outcome: 'completed',
        note: 'E2E 合作方电话提醒减盐，患者同意继续打卡。',
        nextAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      })
      .expect(201);
    expect(engagement.body.type).toBe('call');

    const memberEngagement = await request(server)
      .post('/v1/partner/me/engagements')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        patientId: 'pat-001',
        type: 'message',
        outcome: 'completed',
        note: 'E2E 健康管理师发送减盐提醒。',
      })
      .expect(201);
    expect(memberEngagement.body.memberId).toBe(createdMember.body.id);

    const outsider = await store.createStaff({
      name: 'E2E 无关机构医生',
      phone: '13900000022',
      role: 'gp',
      organizationId: 'TH-JNUH',
    });
    const escalation = await request(server)
      .post('/v1/partner/escalations')
      .set('x-partner-key', partnerKey)
      .send({
        patientId: 'pat-001',
        reason: '患者连续两周未完成生活方式打卡',
        urgency: 'routine',
        note: '建议医护电话确认近期情况和目标。',
      })
      .expect(201);
    expect(escalation.body.status).toBe('open');
    const outsiderNotifications = await store.listNotifications(outsider.id);
    expect(
      outsiderNotifications.some(
        (item) => item.title === '合作方升级医护',
      ),
    ).toBe(false);
    const careTeamNotifications = await store.listNotifications('usr-gp-001');
    expect(
      careTeamNotifications.some(
        (item) =>
          item.title === '合作方升级医护' &&
          String(item.body ?? '').includes('连续两周'),
      ),
    ).toBe(true);
    await store.updateStaffStatus(outsider.id, 'disabled');

    const clinician = await login(CLINICIAN_PHONE);
    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      worklist.body.partnerEscalations.some(
        (item: { id: string }) => item.id === escalation.body.id,
      ),
    ).toBe(true);

    const resolved = await request(server)
      .post(`/v1/clinician/partner-escalations/${escalation.body.id}/resolve`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        disposition: 'follow_up',
        note: '已电话联系患者，安排下周随访。',
      })
      .expect(201);
    expect(resolved.body.escalation.status).toBe('closed');
    expect(resolved.body.followUp.id).toBeTruthy();

    const worklistAfter = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(worklistAfter.body.partnerEscalations).toHaveLength(0);

    const partnerAfter = await request(server)
      .get('/v1/partner/escalations')
      .set('x-partner-key', partnerKey)
      .expect(200);
    expect(partnerAfter.body[0].status).toBe('closed');

    const report = await request(server)
      .get('/v1/partner/report/monthly')
      .set('x-partner-key', partnerKey)
      .expect(200);
    expect(report.body.servicePatients).toBe(1);
    expect(report.body.engagements.total).toBe(2);
    expect(report.body.escalations.total).toBe(1);
    expect(report.body.escalations.closed).toBe(1);
    expect(report.body.members).toHaveLength(1);
    expect(report.body.members[0].engagements).toBe(1);
    expect(report.body.unattributedEngagements).toBe(1);

    const personalReport = await request(server)
      .get('/v1/partner/me/report/monthly')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(personalReport.body.engagements.total).toBe(1);
    expect(personalReport.body.members).toHaveLength(1);
    expect(personalReport.body.unattributedEngagements).toBe(0);

    const adminReport = await request(server)
      .get(`/v1/admin/partner/report/monthly?partnerOrgId=${partnerOrgId}`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(adminReport.body.organizations).toHaveLength(1);

    const csv = await request(server)
      .get('/v1/partner/report/monthly.csv')
      .set('x-partner-key', partnerKey)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('服务记录明细');
    expect(csv.text).toContain('E2E 健康管理师');
    expect(
      (await store.listAudit(1000)).some(
        (item) => item.action === 'partner.monthly_report.export',
      ),
    ).toBe(true);

    const adminCsv = await request(server)
      .get(`/v1/admin/partner/report/monthly.csv?partnerOrgId=${partnerOrgId}`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(adminCsv.text).toContain('合作方服务月报');
    expect(
      (await store.listAudit(1000)).some(
        (item) => item.action === 'admin.partner_report.export',
      ),
    ).toBe(true);

    const oldKey = partnerKey;
    const rotated = await request(server)
      .post(`/v1/admin/partner/organizations/${partnerOrgId}/rotate-key`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    partnerKey = rotated.body.apiKey as string;
    expect(partnerKey).not.toBe(oldKey);
    await request(server)
      .get('/v1/partner/assignments')
      .set('x-partner-key', oldKey)
      .expect(401);
    await request(server)
      .get('/v1/partner/assignments')
      .set('x-partner-key', partnerKey)
      .expect(200);

    await request(server)
      .post(`/v1/admin/partner/organizations/${partnerOrgId}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'disabled' })
      .expect(201);
    await request(server)
      .get('/v1/partner/assignments')
      .set('x-partner-key', partnerKey)
      .expect(401);
    await request(server)
      .post(`/v1/admin/partner/organizations/${partnerOrgId}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'active' })
      .expect(201);
    await request(server)
      .get('/v1/partner/assignments')
      .set('x-partner-key', partnerKey)
      .expect(200);

    await request(server)
      .post(`/v1/admin/partner/assignments/${assignment.body.id}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'paused' })
      .expect(201);
    await request(server)
      .get('/v1/partner/patients/pat-001/lifestyle')
      .set('x-partner-key', partnerKey)
      .expect(403);
    await request(server)
      .post(`/v1/admin/partner/assignments/${assignment.body.id}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'active' })
      .expect(201);
    await request(server)
      .get('/v1/partner/patients/pat-001/lifestyle')
      .set('x-partner-key', partnerKey)
      .expect(200);

    await request(server)
      .delete('/v1/me/consents/partner_service')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(server)
      .get('/v1/partner/patients/pat-001/lifestyle')
      .set('x-partner-key', partnerKey)
      .expect(403);

    const terminated = await request(server)
      .post(`/v1/admin/partner/assignments/${assignment.body.id}/terminate`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    expect(terminated.body.status).toBe('terminated');
  });

  it('lets an admin reset a partner member password', async () => {
    const admin = await login(ADMIN_PHONE);
    const org = await request(server)
      .post('/v1/admin/partner/organizations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'E2E 密码合作方' })
      .expect(201);
    const member = await request(server)
      .post(
        `/v1/admin/partner/organizations/${org.body.organization.id}/members`,
      )
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 密码管理师',
        phone: '13900000033',
        partnerRole: 'health_manager',
        password: 'Partner1234',
      })
      .expect(201);
    await request(server)
      .post(
        `/v1/admin/partner/organizations/${org.body.organization.id}/members/${member.body.id}/password`,
      )
      .set('Authorization', `Bearer ${admin}`)
      .send({ password: 'Partner5678' })
      .expect(201);
    await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000033', password: 'Partner5678' })
      .expect(200);
    const resetCode = await request(server)
      .post(
        `/v1/admin/partner/organizations/${org.body.organization.id}/members/${member.body.id}/password-reset-code`,
      )
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    expect(resetCode.body.code).toMatch(/^\d{8}$/);
    await request(server)
      .post('/v1/auth/partner/reset-password')
      .send({
        phone: '13900000033',
        code: resetCode.body.code,
        newPassword: 'Partner9012',
      })
      .expect(200);
    await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000033', password: 'Partner9012' })
      .expect(200)
      .then((response) => {
        expect(response.body.user.partnerOrgName).toBeTruthy();
      });
  });

  it('lets a partner organization admin assign patients to its members', async () => {
    const admin = await login(ADMIN_PHONE);
    const org = await request(server)
      .post('/v1/admin/partner/organizations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'E2E 机构管理员合作方' })
      .expect(201);
    const orgId = org.body.organization.id as string;
    const orgAdminPhone = '13900000010';
    const coachPhone = '13900000011';
    await request(server)
      .post(`/v1/admin/partner/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 机构管理员',
        phone: orgAdminPhone,
        partnerRole: 'admin',
        password: 'Partner1234',
      })
      .expect(201);
    const coach = await request(server)
      .post(`/v1/admin/partner/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 机构健康管理师',
        phone: coachPhone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      })
      .expect(201);

    const orgAdminToken = await login(orgAdminPhone);
    const members = await request(server)
      .get('/v1/partner/org/members')
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .expect(200);
    expect(members.body).toHaveLength(2);
    const clinician = await login(CLINICIAN_PHONE);
    const requestCreated = await request(server)
      .post('/v1/clinician/patients/pat-001/partner-requests')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        partnerOrgId: orgId,
        scopes: ['lifestyle', 'education', 'follow_up'],
        note: '请协助生活方式提醒和健康教育。',
      })
      .expect(201);
    expect(requestCreated.body.status).toBe('pending');
    const orgAdminNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .expect(200);
    expect(orgAdminNotifications.body).toHaveLength(1);
    expect(orgAdminNotifications.body[0].title).toContain('新的合作方服务申请');
    expect(
      (await store.listNotifications(coach.body.id)).some((item) =>
        item.title.includes('新的合作方服务申请'),
      ),
    ).toBe(true);
    const unreadBefore = await request(server)
      .get('/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .expect(200);
    expect(unreadBefore.body.count).toBe(1);
    const readAll = await request(server)
      .post('/v1/notifications/read-all')
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .expect(201);
    expect(readAll.body.count).toBe(1);
    const unreadAfter = await request(server)
      .get('/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .expect(200);
    expect(unreadAfter.body.count).toBe(0);

    const pending = await request(server)
      .get('/v1/partner/org/requests')
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .expect(200);
    expect(
      pending.body.some(
        (item: { id: string }) => item.id === requestCreated.body.id,
      ),
    ).toBe(true);
    const accepted = await request(server)
      .post(`/v1/partner/org/requests/${requestCreated.body.id}/accept`)
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .send({ memberId: coach.body.id })
      .expect(201);
    expect(accepted.body.request.status).toBe('accepted');
    expect(accepted.body.assignment.memberId).toBe(coach.body.id);
    const clinicianNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      clinicianNotifications.body.some((item: { title: string }) =>
        item.title.includes('合作方已接单'),
      ),
    ).toBe(true);
    await request(server)
      .post(`/v1/notifications/${clinicianNotifications.body[0].id}/read`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    const coachToken = await login(coachPhone);
    const coachNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${coachToken}`)
      .expect(200);
    expect(
      coachNotifications.body.some((item: { title: string }) =>
        item.title.includes('新的服务对象'),
      ),
    ).toBe(true);
    const acknowledged = await request(server)
      .post(
        `/v1/clinician/patients/pat-001/partner-requests/${requestCreated.body.id}/acknowledge`,
      )
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(acknowledged.body.status).toBe('acknowledged');
    const patientRequests = await request(server)
      .get('/v1/clinician/patients/pat-001/partner-requests')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const acknowledgedRow = patientRequests.body.find(
      (item: { id: string }) => item.id === requestCreated.body.id,
    );
    expect(acknowledgedRow.status).toBe('acknowledged');
    expect(acknowledgedRow.assignedMemberName).toBe('E2E 机构健康管理师');
    expect(
      (await store.listNotifications(coach.body.id)).some(
        (item) =>
          item.title === '医护已确认合作方接单',
      ),
    ).toBe(true);

    const assignment = accepted.body.assignment;

    await request(server)
      .get('/v1/partner/org/members')
      .set('Authorization', `Bearer ${coachToken}`)
      .expect(403);
    const coachAssignments = await request(server)
      .get('/v1/partner/me/assignments')
      .set('Authorization', `Bearer ${coachToken}`)
      .expect(200);
    expect(coachAssignments.body).toHaveLength(1);

    const rejectRequest = await request(server)
      .post('/v1/clinician/patients/pat-001/partner-requests')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        partnerOrgId: orgId,
        scopes: ['education'],
        note: 'E2E 拒绝流程',
      })
      .expect(201);
    const rejected = await request(server)
      .post(`/v1/partner/org/requests/${rejectRequest.body.id}/reject`)
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .send({ reason: '当前服务排期已满' })
      .expect(201);
    expect(rejected.body.status).toBe('rejected');

    const cancelRequest = await request(server)
      .post('/v1/clinician/patients/pat-001/partner-requests')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        partnerOrgId: orgId,
        scopes: ['education'],
        note: 'E2E 撤回流程',
      })
      .expect(201);
    const cancelled = await request(server)
      .post(
        `/v1/clinician/patients/pat-001/partner-requests/${cancelRequest.body.id}/cancel`,
      )
      .set('Authorization', `Bearer ${clinician}`)
      .send({ reason: '患者暂不需要' })
      .expect(201);
    expect(cancelled.body.status).toBe('cancelled');

    const completeRequest = await request(server)
      .post('/v1/clinician/patients/pat-001/partner-requests')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        partnerOrgId: orgId,
        scopes: ['education'],
        note: 'E2E 完成流程',
      })
      .expect(201);
    await request(server)
      .post(`/v1/partner/org/requests/${completeRequest.body.id}/accept`)
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .send({ memberId: coach.body.id })
      .expect(201);
    const completed = await request(server)
      .post(
        `/v1/clinician/patients/pat-001/partner-requests/${completeRequest.body.id}/complete`,
      )
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(completed.body.status).toBe('completed');

    const paused = await request(server)
      .post(`/v1/partner/org/assignments/${assignment.id}/status`)
      .set('Authorization', `Bearer ${orgAdminToken}`)
      .send({ status: 'paused' })
      .expect(201);
    expect(paused.body.status).toBe('paused');
  });

  it('records and reconciles a patient medication', async () => {
    const token = await consentAndToken();
    await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${token}`)
      .send({
        heightCm: 170,
        weightKg: 68,
        allergies: ['青霉素'],
      })
      .expect(200);
    const created = await request(server)
      .post('/v1/me/medications')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: '青霉素 V 钾片',
        dose: 5,
        doseUnit: 'mg',
        frequency: '每日 1 次',
      })
      .expect(201);
    expect(created.body.name).toBe('青霉素 V 钾片');
    expect(created.body.status).toBe('active');
    expect(created.body.allergyWarning).toContain('过敏史');

    const list = await request(server)
      .get('/v1/me/medications')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(list.body).toHaveLength(1);

    const clinician = await login(CLINICIAN_PHONE);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.medications).toHaveLength(1);
    expect(detail.body.medications[0].name).toBe('青霉素 V 钾片');
    expect(detail.body.medications[0].allergyWarning).toContain('过敏史');

    const stopped = await request(server)
      .post(`/v1/me/medications/${created.body.id}/stop`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(stopped.body.status).toBe('stopped');
  });

  it('records a follow-up for a patient', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const completedAt = new Date().toISOString();
    const nextAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const created = await request(server)
      .post('/v1/clinician/patients/pat-001/follow-ups')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        type: 'phone',
        completedAt,
        outcome: 'completed',
        assessment: '血压复测 132/82，无胸痛。',
        planChanges: '维持原方案，1 周后复测。',
        nextAt,
      })
      .expect(201);

    expect(created.body.type).toBe('phone');
    expect(created.body.outcome).toBe('completed');
    expect(created.body.providerId).toBe('usr-gp-001');

    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.followUps).toHaveLength(2);
    expect(
      detail.body.followUps.some((item: { assessment?: string }) =>
        String(item.assessment ?? '').includes('132/82'),
      ),
    ).toBe(true);
    expect(
      detail.body.followUps.some(
        (item: { completedAt?: string }) => !item.completedAt,
      ),
    ).toBe(true);

    const list = await request(server)
      .get('/v1/clinician/patients/pat-001/follow-ups')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(list.body).toHaveLength(2);
  });

  it('previews and archives marked test alerts without deleting them', async () => {
    const token = await consentAndToken();
    const created = await createBp(token, 182, 108).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/ack`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ action: 'contact_patient' })
      .expect(201);
    await request(server)
      .post(`/v1/clinician/alerts/${created.body.alert.id}/close`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ disposition: 'false_positive', note: 'UAT TEST cleanup' })
      .expect(201);

    const admin = await login(ADMIN_PHONE);
    const sysAdmin = await login('13900000000');
    const config = await request(server)
      .get('/v1/admin/maintenance/configuration')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(config.body.followUp.weightChange.thresholdPercent).toBe(5);
    const directory = await request(server)
      .get('/v1/admin/maintenance/directory')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(directory.body.counts.organizations).toBe(5);
    expect(directory.body.counts.users).toBeGreaterThanOrEqual(1);
    expect(directory.body.users[0].phoneMasked).toContain('****');
    const auditPage = await request(server)
      .get('/v1/admin/audit-logs/page?page=1&pageSize=2&q=alert')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(auditPage.body.pageSize).toBe(2);
    expect(auditPage.body.items.length).toBeLessThanOrEqual(2);
    expect(auditPage.body.total).toBe(0);
    const allAuditPage = await request(server)
      .get('/v1/admin/audit-logs/page?page=1&pageSize=2&q=alert')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(allAuditPage.body.pageSize).toBe(2);
    expect(allAuditPage.body.items.length).toBeLessThanOrEqual(2);
    expect(allAuditPage.body.total).toBeGreaterThanOrEqual(1);

    const preview = await request(server)
      .get('/v1/admin/maintenance/archive-preview?mode=test')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(preview.body.total).toBeGreaterThanOrEqual(1);

    const applied = await request(server)
      .post('/v1/admin/maintenance/archive')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .send({ mode: 'test', dryRun: false })
      .expect(201);
    expect(applied.body.archived).toBeGreaterThanOrEqual(1);

    const archived = await store.getAlert(created.body.alert.id);
    expect(archived?.archivedAt).toBeTruthy();
    expect(archived?.testData).toBe(true);

    const archivedList = await request(server)
      .get('/v1/admin/maintenance/archived')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(
      archivedList.body.alerts.some(
        (item: { id: string }) => item.id === created.body.alert.id,
      ),
    ).toBe(true);

    const restored = await request(server)
      .post('/v1/admin/maintenance/restore')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .send({ ids: [created.body.alert.id] })
      .expect(201);
    expect(restored.body.restored).toBe(1);
    const restoredAlert = await store.getAlert(created.body.alert.id);
    expect(restoredAlert?.archivedAt).toBeUndefined();
  });

  it('returns an actionable activation error for a bad invite', async () => {
    const res = await request(server)
      .post('/v1/auth/patient/activate')
      .send({
        phone: '13800009999',
        code: '99999999',
        consentVersion: 'v1-draft',
        password: 'Patient123',
      })
      .expect(400);
    expect(res.body.message).toContain('邀请码无效');
  });

  it('creates a pre-registered patient account with default password', async () => {
    const admin = await login(ADMIN_PHONE);
    const pathway = await request(server)
      .post('/v1/admin/patient-invites/pathway-preview')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        diseases: ['HTN', 'T2DM', 'coronary_heart_disease'],
        characteristics: ['吸烟'],
        managementCategories: ['hypertension', 'diabetes'],
      })
      .expect(201);
    expect(pathway.body.version).toBeTruthy();
    expect(pathway.body.riskLevel).toBe('high');
    expect(pathway.body.riskLabel).toBe('强化管理');
    expect(pathway.body.goals.length).toBeGreaterThan(2);
    expect(pathway.body.monitoring.length).toBeGreaterThan(2);
    expect(pathway.body.guidelineRefs.join('')).toContain('高血压');
    expect(pathway.body.disclaimer).toContain('不替代医生');

    const created = await request(server)
      .post('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 新患者',
        phone: '13800000003',
        organizationId: 'TH-JNUH',
        diseases: ['HTN', 'T2DM', 'dyslipidemia'],
        characteristics: ['脑卒中', '吸烟'],
        managementCategories: ['suboptimal_health'],
      })
      .expect(201);
    expect(created.body.defaultPassword).toBe('12345678');
    expect(created.body.patientId).toBeTruthy();
    expect(created.body.invite.status).toBe('used');
    const inviteId = created.body.invite.id;
    expect(created.body.invite.phone).toContain('****');
    const invitePathway = await store.getPatientInvitePathway(inviteId);
    expect(invitePathway?.version).toBe(pathway.body.version);
    expect(invitePathway?.pathway.riskLevel).toBeTruthy();
    expect(invitePathway?.pathway.diseases).toEqual([
      'HTN',
      'T2DM',
      'dyslipidemia',
    ]);
    const list = await request(server)
      .get('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(list.body.some((item: { id: string }) => item.id === inviteId)).toBe(
      true,
    );

    const patientLogin = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13800000003', password: '12345678' })
      .expect(200);
    const patientTokenValue = patientLogin.body.accessToken as string;
    const me = await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(me.body.displayName).toBe('E2E 新患者');
    expect(me.body.consentActive).toBe(false);
    const baseline = await request(server)
      .get('/v1/me/baseline')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(baseline.body.characteristics).toEqual(['脑卒中', '吸烟']);
    expect(baseline.body.managementCategories).toEqual([
      'suboptimal_health',
    ]);

    const patientId = created.body.patientId as string;
    const profileBefore = await request(server)
      .get(`/v1/admin/patient-invites/patients/${patientId}/profile`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(profileBefore.body.phone).toBe('13800000003');
    const profileUpdated = await request(server)
      .patch(`/v1/admin/patient-invites/patients/${patientId}/profile`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 新患者改',
        sex: 'male',
        birthDate: '1980-01-02',
        organizationId: 'TH-JNUH',
      })
      .expect(200);
    expect(profileUpdated.body.name).toBe('E2E 新患者改');
    expect(profileUpdated.body.sex).toBe('male');
    expect(profileUpdated.body.birthDate).toBe('1980-01-02');

    const meUpdated = await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(meUpdated.body.displayName).toBe('E2E 新患者改');

    await request(server)
      .post('/v1/account/password')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        currentPassword: '12345678',
        newPassword: 'Patient789',
      })
      .expect(201);
    await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(401);
    const changedLogin = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13800000003', password: 'Patient789' })
      .expect(200);
    await request(server)
      .post('/v1/account/logout-all')
      .set('Authorization', `Bearer ${changedLogin.body.accessToken}`)
      .expect(201);
    await request(server)
      .get('/v1/me')
      .set('Authorization', `Bearer ${changedLogin.body.accessToken}`)
      .expect(401);

    const afterCreate = await request(server)
      .get('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const createdInvite = afterCreate.body.find(
      (item: { id: string }) => item.id === inviteId,
    );
    expect(createdInvite.name).toBe('E2E 新患者改');
    const reset = await request(server)
      .post(
        `/v1/admin/patient-invites/patients/${createdInvite.patientId}/password-reset`,
      )
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    expect(reset.body.password).toBe('12345678');
    await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13800000003', password: '12345678' })
      .expect(200);
  });

  it('lists a managed hospital for its own org admin patient invites', async () => {
    const superAdmin = await login('13900000000');
    const org = await request(server)
      .post('/v1/admin/staff/organizations')
      .set('Authorization', `Bearer ${superAdmin}`)
      .send({
        id: 'E2E-HOSP',
        name: '广州市红十字会医院（E2E）',
        type: 'hospital',
        adminLevel: 'secondary',
      })
      .expect(201);
    await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${superAdmin}`)
      .send({
        name: 'E2E 机构管理员',
        phone: '13900000014',
        role: 'org_admin',
        organizationId: org.body.id,
        password: 'Admin1234',
      })
      .expect(201);
    const loginResult = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000014', password: 'Admin1234' })
      .expect(200);
    const token = loginResult.body.accessToken;
    const organizations = await request(server)
      .get('/v1/admin/patient-invites/organizations')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      organizations.body.some(
        (item: { id: string; name: string }) =>
          item.id === org.body.id &&
          item.name === '广州市红十字会医院（E2E）',
      ),
    ).toBe(true);
    const invite = await request(server)
      .post('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'E2E 机构患者',
        phone: '13800000004',
        organizationId: org.body.id,
        diseases: ['HTN'],
      })
      .expect(201);
    expect(invite.body.invite.organizationName).toBe(
      '广州市红十字会医院（E2E）',
    );
  });

  it('imports patient pre-registrations from an Excel-compatible sheet', async () => {
    const admin = await login(ADMIN_PHONE);
    const csv = [
      '姓名,手机号,性别,出生日期,病种',
      '批量患者,13800000005,女,1965-02-03,高血压',
      '错误行,,男,1970-01-01,糖尿病',
    ].join('\n');
    const result = await request(server)
      .post('/v1/admin/patient-invites/import')
      .set('Authorization', `Bearer ${admin}`)
      .field('organizationId', 'TH-JNUH')
      .attach('file', Buffer.from(csv, 'utf8'), 'patients.csv')
      .expect(201);
    expect(result.body.imported).toBe(1);
    expect(result.body.failed).toBe(1);
    expect(result.body.rows[0].defaultPassword).toBe('12345678');
  });

  it('separates administrative directory from clinical data', async () => {
    const sys = await login('13900000000');
    const orgAdmin = await login('13900000002');
    await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 市管理员',
        phone: '13900000078',
        role: 'city_admin',
        organizationId: 'TH-CITY-HEALTH',
        password: 'Sx!CityE2E#C7v2',
      })
      .expect(201);
    const cityLogin = await request(server)
      .post('/v1/auth/password/login')
      .send({
        phone: '13900000078',
        password: 'Sx!CityE2E#C7v2',
      })
      .expect(200);
    const cityAdmin = cityLogin.body.accessToken;
    const invite = await request(server)
      .post('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: '行政平面测试',
        phone: '13800000098',
        organizationId: 'TH-CHC-13',
        diseases: ['HTN'],
      })
      .expect(201);
    expect(invite.body).not.toHaveProperty('diseases');
    expect(invite.body).not.toHaveProperty('characteristics');
    const orgList = await request(server)
      .get('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${orgAdmin}`)
      .expect(200);
    expect(
      orgList.body.some(
        (item: { id: string }) => item.id === invite.body.id,
      ),
    ).toBe(false);
    expect(
      orgList.body.every(
        (item: object) =>
          !('diseases' in item) && !('characteristics' in item),
      ),
    ).toBe(true);
    await request(server)
      .get('/v1/admin/patient-invites')
      .set('Authorization', `Bearer ${cityAdmin}`)
      .expect(403);
    await request(server)
      .get('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${cityAdmin}`)
      .expect(403);
    const directory = await request(server)
      .get('/v1/admin/maintenance/directory')
      .set('Authorization', `Bearer ${cityAdmin}`)
      .expect(200);
    expect(
      directory.body.users.every(
        (user: { role: string }) => user.role !== 'patient',
      ),
    ).toBe(true);
  });

  it('lets an admin create and disable a hospital staff account', async () => {
    const admin = await login(ADMIN_PHONE);
    const created = await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 全科医师',
        phone: '13900000013',
        role: 'gp',
        organizationId: 'TH-JNUH',
        email: 'e2e.gp@example.com',
        password: 'Staff1234',
      })
      .expect(201);
    expect(created.body.phone).toContain('****');
    expect(created.body.organizationName).toContain('暨南大学');
    expect(created.body.email).toBe('e2e.gp@example.com');
    const createdProfile = await request(server)
      .get(`/v1/admin/staff/${created.body.id}/profile`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(createdProfile.body.phone).toBe('13900000013');
    const editedProfile = await request(server)
      .put(`/v1/admin/staff/${created.body.id}/profile`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 全科医师改',
        email: 'e2e.gp.edited@example.com',
      })
      .expect(200);
    expect(editedProfile.body.name).toBe('E2E 全科医师改');
    expect(editedProfile.body.email).toBe('e2e.gp.edited@example.com');

    const adminUser = await store.findUserByPhone(ADMIN_PHONE);
    await request(server)
      .put(`/v1/admin/staff/${adminUser?.id}/profile`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: adminUser?.name })
      .expect(403);
    const sysAdmin = await login('13900000000');
    await request(server)
      .put(`/v1/admin/staff/${adminUser?.id}/profile`)
      .set('Authorization', `Bearer ${sysAdmin}`)
      .send({ name: adminUser?.name })
      .expect(200);
    const accessList = await request(server)
      .get('/v1/admin/staff/access-onboarding')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(
      accessList.body.some(
        (item: { email: string }) => item.email === 'e2e.gp.edited@example.com',
      ),
    ).toBe(true);
    await request(server)
      .post(`/v1/admin/staff/${created.body.id}/email`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ email: 'e2e.gp.updated@example.com' })
      .expect(201);
    const accessAdded = await request(server)
      .post(`/v1/admin/staff/${created.body.id}/access-status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'added' })
      .expect(201);
    expect(accessAdded.body.accessStatus).toBe('added');
    const accessRemoved = await request(server)
      .post(`/v1/admin/staff/${created.body.id}/access-status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'removed', note: '离职' })
      .expect(201);
    expect(accessRemoved.body.accessStatus).toBe('removed');

    const staffLogin = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000013', password: 'Staff1234' })
      .expect(200);
    expect(staffLogin.body.user.role).toBe('gp');
    expect(staffLogin.body.user.organizationName).toBeTruthy();
    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${staffLogin.body.accessToken}`)
      .expect(200);
    expect(worklist.body.counts).toBeTruthy();

    await request(server)
      .post(`/v1/admin/staff/${created.body.id}/password`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ password: 'Staff5678' })
      .expect(201);
    const staffAfterReset = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000013', password: 'Staff5678' })
      .expect(200);
    await request(server)
      .post('/v1/account/password')
      .set('Authorization', `Bearer ${staffAfterReset.body.accessToken}`)
      .send({
        currentPassword: 'Staff5678',
        newPassword: 'Staff9012',
      })
      .expect(201);
    await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${staffAfterReset.body.accessToken}`)
      .expect(401);
    await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000013', password: 'Staff9012' })
      .expect(200);

    await request(server)
      .post(`/v1/admin/staff/${created.body.id}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'disabled' })
      .expect(201);
    await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: '13900000013', password: 'Staff5678' })
      .expect(401);
    await request(server)
      .post(`/v1/admin/staff/${created.body.id}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'active' })
      .expect(201);
  });

  it('sends, accepts and completes a referral across organizations', async () => {
    const admin = await login(ADMIN_PHONE);
    const gp = await login(CLINICIAN_PHONE);
    const specialistPhone = '13900000099';
    await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 专科医生',
        phone: specialistPhone,
        role: 'specialist',
        organizationId: 'TH-JNUH',
        password: 'ReferralDoc2026',
      })
      .expect(201);
    const specialist = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: specialistPhone, password: 'ReferralDoc2026' })
      .expect(200);
    const referral = await request(server)
      .post('/v1/clinician/patients/pat-001/referrals')
      .set('Authorization', `Bearer ${gp}`)
      .send({
        toOrgId: 'TH-JNUH',
        reason: 'E2E：血压控制不佳，请专科评估',
        urgency: 'urgent',
        notes: '请评估用药与继发性高血压',
      })
      .expect(201);
    expect(referral.body.status).toBe('sent');
    expect(referral.body.fromOrgId).toBe('TH-CHC-01');
    expect(referral.body.toOrgName).toContain('暨南大学');
    expect(referral.body.direction).toBe('up');
    expect(referral.body.fromOrgLevel).toBe('primary');
    expect(referral.body.toOrgLevel).toBe('tertiary');
    expect(referral.body.episodeId).toBeTruthy();

    const inbox = await request(server)
      .get('/v1/clinician/referrals/inbox')
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .expect(200);
    expect(inbox.body.some((item: { id: string }) => item.id === referral.body.id)).toBe(true);

    const accepted = await request(server)
      .post(`/v1/clinician/referrals/${referral.body.id}/accept`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .expect(201);
    expect(accepted.body.status).toBe('accepted');
    const scheduled = await request(server)
      .post(`/v1/clinician/referrals/${referral.body.id}/schedule`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .send({
        appointmentAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
        toDepartment: '心内科门诊',
        toDoctorId: specialist.body.user.id,
      })
      .expect(201);
    expect(scheduled.body.status).toBe('scheduled');
    expect(scheduled.body.toDepartment).toBe('心内科门诊');
    expect(scheduled.body.appointmentAt).toBeTruthy();
    const scheduledPatientToken = await patientToken();
    const confirmed = await request(server)
      .post(`/v1/me/referrals/${referral.body.id}/confirm`)
      .set('Authorization', `Bearer ${scheduledPatientToken}`)
      .expect(201);
    expect(confirmed.body.appointmentStatus).toBe('confirmed');
    const rescheduled = await request(server)
      .post(`/v1/clinician/referrals/${referral.body.id}/reschedule`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .send({
        appointmentAt: new Date(Date.now() + 18 * 3_600_000).toISOString(),
        toDepartment: '心内科门诊',
      })
      .expect(201);
    expect(rescheduled.body.appointmentStatus).toBe('scheduled');
    const reminderWorker = app.get(ReferralAppointmentWorker);
    expect((await reminderWorker.run()).reminded).toBeGreaterThanOrEqual(1);
    const checkedIn = await request(server)
      .post(`/v1/clinician/referrals/${referral.body.id}/check-in`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .expect(201);
    expect(checkedIn.body.visitStatus).toBe('checked_in');
    const scheduledNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${scheduledPatientToken}`)
      .expect(200);
    expect(
      scheduledNotifications.body.some(
        (item: { title: string }) => item.title === '转诊预约已安排',
      ),
    ).toBe(true);
    expect(
      scheduledNotifications.body.some(
        (item: { title: string }) => item.title === '转诊预约提醒',
      ),
    ).toBe(true);
    const completed = await request(server)
      .post(`/v1/clinician/referrals/${referral.body.id}/complete`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .send({
        outcome: '已完成专科评估，转回社区随访',
        diagnosis: '原发性高血压 3 级',
        treatment: '调整降压方案，2 周后复诊',
        medicationPlan: '氨氯地平 5mg 每日一次',
        returnPlan: '社区每周随访血压，4 周后复查',
        followUpAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      })
      .expect(201);
    expect(completed.body.status).toBe('completed');
    expect(completed.body.visitStatus).toBe('visited');
    expect(completed.body.diagnosis).toBe('原发性高血压 3 级');
    const referralStats = await request(server)
      .get('/v1/admin/analytics/referrals')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(referralStats.body.summary.total).toBeGreaterThanOrEqual(1);
    expect(referralStats.body.summary.up).toBeGreaterThanOrEqual(1);
    expect(completed.body.returnPlan).toContain('社区每周随访');
    expect(completed.body.events.map((item: { action: string }) => item.action)).toEqual([
      'sent',
      'accepted',
      'scheduled',
      'completed',
    ]);
    const patientReferrals = await request(server)
      .get('/v1/clinician/patients/pat-001/referrals')
      .set('Authorization', `Bearer ${gp}`)
      .expect(200);
    expect(patientReferrals.body[0].status).toBe('completed');

    const second = await request(server)
      .post('/v1/clinician/patients/pat-001/referrals')
      .set('Authorization', `Bearer ${gp}`)
      .send({
        toOrgId: 'TH-JNUH',
        reason: 'E2E：完成专科评估后转回社区',
        urgency: 'routine',
      })
      .expect(201);
    await request(server)
      .post(`/v1/clinician/referrals/${second.body.id}/accept`)
      .set('Authorization', `Bearer ${gp}`)
      .expect(400);
    await request(server)
      .post(`/v1/clinician/referrals/${second.body.id}/accept`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .expect(201);
    const returned = await request(server)
      .post(`/v1/clinician/referrals/${second.body.id}/return`)
      .set('Authorization', `Bearer ${specialist.body.accessToken}`)
      .send({
        outcome: '已稳定，转回社区继续随访',
        diagnosis: '高血压控制稳定',
        returnPlan: '社区 3 天内首次随访，继续家庭血压监测',
        followUpAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      })
      .expect(201);
    expect(returned.body.completed.status).toBe('completed');
    expect(returned.body.returned.status).toBe('sent');
    expect(returned.body.returned.toOrgId).toBe('TH-CHC-01');
    expect(returned.body.returned.parentReferralId).toBe(second.body.id);
    expect(returned.body.returned.episodeId).toBe(second.body.episodeId);
    await request(server)
      .post(`/v1/clinician/referrals/${returned.body.returned.id}/accept`)
      .set('Authorization', `Bearer ${gp}`)
      .expect(201);
    expect(
      (await store.listFollowUps('pat-001')).some((item) =>
        String(item.assessment ?? '').startsWith('下转随访'),
      ),
    ).toBe(true);
    const patientAccessToken = await patientToken();
    const patientReferrals2 = await request(server)
      .get('/v1/me/referrals')
      .set('Authorization', `Bearer ${patientAccessToken}`)
      .expect(200);
    expect(
      patientReferrals2.body.some(
        (item: { status: string; toOrgId: string }) =>
          item.status === 'accepted' && item.toOrgId === 'TH-CHC-01',
      ),
    ).toBe(true);
  });

  it('auto marks referral no-show and creates a rebooking task', async () => {
    const created = await store.createReferral({
      patientId: 'pat-001',
      fromOrgId: 'TH-JNUH',
      toOrgId: 'TH-CHC-01',
      reason: 'E2E：自动爽约测试',
      urgency: 'routine',
      summary: {},
      createdBy: 'usr-gp-001',
      direction: 'down',
      fromOrgLevel: 'tertiary',
      toOrgLevel: 'primary',
      episodeId: 'e2e-no-show',
    });
    await store.acceptReferral(created.id, 'usr-gp-001', 'TH-CHC-01');
    await store.updateReferral(created.id, {
      appointmentAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      appointmentStatus: 'scheduled',
      visitStatus: 'scheduled',
      toDepartment: '心内科门诊',
      toDoctorId: 'usr-gp-001',
    });
    const worker = app.get(ReferralNoShowWorker);
    const result = await worker.run();
    expect(result.noShow).toBeGreaterThanOrEqual(1);
    expect(
      (await store.getReferral(created.id))?.visitStatus,
    ).toBe('no_show');
    expect(
      (await store.listFollowUps('pat-001')).some((item) =>
        String(item.assessment ?? '').startsWith('转诊复约'),
      ),
    ).toBe(true);
    expect(
      (await store.getReferral(created.id))?.noShowReason,
    ).toContain('自动标记');
    const patientTokenValue = await patientToken();
    const rebooked = await request(server)
      .post(`/v1/me/referrals/${created.id}/rebook`)
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        preferredAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        note: '希望上午就诊',
      })
      .expect(201);
    expect(rebooked.body.rebookStatus).toBe('pending');
    expect(rebooked.body.rebookNote).toBe('希望上午就诊');
    await store.updateReferral(created.id, {
      rebookRequestedAt: new Date(
        Date.now() - 25 * 3_600_000,
      ).toISOString(),
    });
    const rebookWorker = app.get(ReferralRebookWorker);
    expect((await rebookWorker.run()).reminded).toBeGreaterThanOrEqual(1);
    const clinician = await login(CLINICIAN_PHONE);
    const declined = await request(server)
      .post(`/v1/clinician/referrals/${created.id}/rebook/decline`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ reason: '该时段号源已满，请改约其他时间' })
      .expect(201);
    expect(declined.body.rebookStatus).toBe('declined');
    expect(declined.body.rebookDeclineReason).toContain('号源已满');
  });

  it('books a referral slot and reserves capacity', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const createdSlot = await request(server)
      .post('/v1/clinician/referral-slots')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        department: '心内科门诊',
        startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        capacity: 2,
      })
      .expect(201);
    const created = await store.createReferral({
      patientId: 'pat-001',
      fromOrgId: 'TH-JNUH',
      toOrgId: 'TH-CHC-01',
      reason: 'E2E：号源预约测试',
      urgency: 'routine',
      summary: {},
      createdBy: 'usr-gp-001',
      direction: 'down',
    });
    await store.acceptReferral(created.id, 'usr-gp-001', 'TH-CHC-01');
    await store.updateReferral(created.id, {
      visitStatus: 'no_show',
      appointmentStatus: 'cancelled',
    });
    const patientTokenValue = await patientToken();
    const slots = await request(server)
      .get(`/v1/me/referrals/${created.id}/slots`)
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(
      slots.body.some(
        (item: { id: string }) => item.id === createdSlot.body.id,
      ),
    ).toBe(true);
    const booked = await request(server)
      .post(`/v1/me/referrals/${created.id}/rebook`)
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({ slotId: createdSlot.body.id, note: '选择该号源' })
      .expect(201);
    expect(booked.body.rebookStatus).toBe('accepted');
    expect(booked.body.appointmentAt).toBe(createdSlot.body.startsAt);
    const slotsAfter = await store.listReferralSlots('TH-CHC-01');
    expect(slotsAfter.find((item) => item.id === createdSlot.body.id)?.booked).toBe(1);
    expect((await store.getReferral(created.id))?.slotId).toBe(
      createdSlot.body.id,
    );
    await request(server)
      .post(`/v1/me/referrals/${created.id}/cancel`)
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({ reason: '临时有事' })
      .expect(201);
    expect(
      (await store.listReferralSlots('TH-CHC-01')).find(
        (item) => item.id === createdSlot.body.id,
      )?.booked,
    ).toBe(0);
  });

  it('creates, signs and versions a patient care plan', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const patient = await patientToken();
    const created = await request(server)
      .post('/v1/clinician/patients/pat-001/care-plans')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        title: 'E2E 高血压管理计划',
        goals: ['家庭血压 < 140/90', '每周记录 5 天'],
        monitoring: ['每日晨起血压'],
        lifestyle: ['限盐 < 5g/日'],
        education: ['识别脑卒中征象'],
        followUp: '2 周后复诊',
        escalation: '胸痛或意识改变立即拨打 120',
      })
      .expect(201);
    expect(created.body.status).toBe('draft');
    expect(created.body.version).toBe(1);

    const beforeSign = await request(server)
      .get('/v1/me/care-plan')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(beforeSign.body.plan).toBeNull();

    const signed = await request(server)
      .post(`/v1/clinician/care-plans/${created.body.id}/sign`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(signed.body.status).toBe('active');
    expect(signed.body.signedAt).toBeTruthy();

    const patientView = await request(server)
      .get('/v1/me/care-plan')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(patientView.body.plan.title).toBe('E2E 高血压管理计划');
    expect(patientView.body.plan.goals).toContain('家庭血压 < 140/90');

    await request(server)
      .put(`/v1/clinician/care-plans/${created.body.id}`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ goals: ['不应允许修改已签名计划'] })
      .expect(400);

    const second = await request(server)
      .post('/v1/clinician/patients/pat-001/care-plans')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        title: 'E2E 管理计划 v2',
        goals: ['家庭血压 < 135/85'],
      })
      .expect(201);
    expect(second.body.version).toBe(2);
    await request(server)
      .post(`/v1/clinician/care-plans/${second.body.id}/sign`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    const plans = await request(server)
      .get('/v1/clinician/patients/pat-001/care-plans')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(plans.body.active.title).toBe('E2E 管理计划 v2');
    expect(plans.body.items[0].version).toBe(2);
    expect(
      plans.body.items.some(
        (item: { id: string; status: string }) =>
          item.id === created.body.id && item.status === 'superseded',
      ),
    ).toBe(true);
  });

  it('requires pathway acknowledgment before signing a guideline plan', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const created = await request(server)
      .post('/v1/clinician/patients/pat-001/care-plans')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        title: '指南建议路径测试计划',
        goals: ['血压个体化达标'],
        notes: '指南依据：测试指南',
      })
      .expect(201);
    const denied = await request(server)
      .post(`/v1/clinician/care-plans/${created.body.id}/sign`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({})
      .expect(400);
    expect(denied.body.message).toContain('核对指南路径');
    const signed = await request(server)
      .post(`/v1/clinician/care-plans/${created.body.id}/sign`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ pathwayReviewed: true })
      .expect(201);
    expect(signed.body.status).toBe('active');
    const followUps = await store.listFollowUps('pat-001');
    const planFollowUp = followUps.find((item) =>
      String(item.assessment ?? '').startsWith('管理计划随访：'),
    );
    expect(planFollowUp).toBeTruthy();
    expect(planFollowUp?.scheduledAt).toBeTruthy();
    expect(planFollowUp?.meta?.taskType).toBe('plan_follow_up');
    expect(planFollowUp?.meta?.source).toBe('care_plan');
    expect(planFollowUp?.meta?.planId).toBe(created.body.id);
  });

  it('schedules the next follow-up when a completed follow-up has nextAt', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const nextAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await request(server)
      .post('/v1/clinician/patients/pat-001/follow-ups')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        type: 'phone',
        outcome: 'completed',
        completedAt: new Date().toISOString(),
        assessment: '电话随访：血压稳定',
        nextAt,
      })
      .expect(201);
    const followUps = await store.listFollowUps('pat-001');
    const scheduled = followUps.find((item) =>
      String(item.assessment ?? '').startsWith('后续随访：'),
    );
    expect(scheduled).toBeTruthy();
    expect(scheduled?.completedAt).toBeFalsy();
    expect(new Date(scheduled!.scheduledAt!).toISOString()).toBe(nextAt);
  });

  it('derives the next follow-up from the active plan when nextAt is missing', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const plan = await request(server)
      .post('/v1/clinician/patients/pat-001/care-plans')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        title: '指南建议自动推算随访计划',
        goals: ['血压稳定'],
        followUp: '2 周后复诊',
        notes: '指南依据：测试指南',
      })
      .expect(201);
    await request(server)
      .post(`/v1/clinician/care-plans/${plan.body.id}/sign`)
      .set('Authorization', `Bearer ${clinician}`)
      .send({ pathwayReviewed: true })
      .expect(201);
    await request(server)
      .post('/v1/clinician/patients/pat-001/follow-ups')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        type: 'phone',
        outcome: 'completed',
        completedAt: new Date().toISOString(),
        assessment: '计划随访完成，继续观察',
      })
      .expect(201);
    const followUps = await store.listFollowUps('pat-001');
    const pending = followUps.find(
      (item) =>
        !item.completedAt &&
        String(item.assessment ?? '').startsWith('后续随访：'),
    );
    expect(pending).toBeTruthy();
    expect(new Date(pending!.scheduledAt!).getTime()).toBeGreaterThan(Date.now());
  });

  it('reminds patients about due plan follow-ups', async () => {
    const dueAt = new Date(Date.now() - 3_600_000).toISOString();
    const task = await store.addFollowUp({
      patientId: 'pat-001',
      type: 'phone',
      scheduledAt: dueAt,
      assessment: '管理计划随访：提醒测试（v1）',
      providerId: 'usr-gp-001',
    });
    const worker = app.get(PlanFollowUpReminderWorker);
    const result = await worker.run();
    expect(result.reminded).toBeGreaterThanOrEqual(1);
    const updated = (await store.listFollowUps('pat-001')).find(
      (item) => item.id === task.id,
    );
    expect(updated?.reminderCount).toBe(1);
    expect(updated?.lastRemindedAt).toBeTruthy();
    const patientUser = await store.findUserByPhone(PATIENT_PHONE);
    const notifications = await store.listNotifications(patientUser!.id);
    expect(
      notifications.some((item) => item.title === '随访任务提醒'),
    ).toBe(true);
  });

  it('lets a clinician manually remind a patient once per hour', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const task = await store.addFollowUp({
      patientId: 'pat-001',
      type: 'phone',
      scheduledAt: new Date(Date.now() - 3_600_000).toISOString(),
      assessment: '管理计划随访：人工催办测试',
      providerId: 'usr-gp-001',
    });
    const reminded = await request(server)
      .post(`/v1/clinician/patients/pat-001/follow-ups/${task.id}/remind`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(reminded.body.reminderCount).toBe(1);
    expect(reminded.body.lastRemindedAt).toBeTruthy();
    const patientUser = await store.findUserByPhone(PATIENT_PHONE);
    const notifications = await store.listNotifications(patientUser!.id);
    expect(
      notifications.some(
        (item) =>
          item.title === '医护随访提醒' && item.followUpId === task.id,
      ),
    ).toBe(true);
    await request(server)
      .post(`/v1/clinician/patients/pat-001/follow-ups/${task.id}/remind`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(400);
  });

  it('escalates the clinician after two unanswered reminders', async () => {
    const task = await store.addFollowUp({
      patientId: 'pat-001',
      type: 'phone',
      scheduledAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      assessment: '管理计划随访：升级测试',
      providerId: 'usr-gp-001',
      reminderCount: 1,
      lastRemindedAt: new Date(Date.now() - 48 * 3_600_000).toISOString(),
    });
    const worker = app.get(PlanFollowUpReminderWorker);
    const result = await worker.run();
    expect(result.escalated).toBeGreaterThanOrEqual(1);
    const updated = (await store.listFollowUps('pat-001')).find(
      (item) => item.id === task.id,
    );
    expect(updated?.reminderCount).toBe(2);
    const notifications = await store.listNotifications('usr-gp-001');
    expect(
      notifications.some(
        (item) =>
          item.title === '随访任务超时未完成' &&
          String(item.body ?? '').includes('升级测试'),
      ),
    ).toBe(true);
  });

  it('shows reminder read receipts to clinicians', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    const patient = await patientToken();
    const user = await store.findUserByPhone(PATIENT_PHONE);
    await store.addNotification({
      userId: user!.id,
      title: '随访任务提醒',
      body: '请完成随访',
      patientId: 'pat-001',
    });
    const before = await request(server)
      .get('/v1/clinician/patients/pat-001/reminder-receipts')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(before.body.some((item: { readAt?: string }) => !item.readAt)).toBe(
      true,
    );
    await request(server)
      .post('/v1/notifications/read-all')
      .set('Authorization', `Bearer ${patient}`)
      .expect(201);
    const after = await request(server)
      .get('/v1/clinician/patients/pat-001/reminder-receipts')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(after.body.every((item: { readAt?: string }) => item.readAt)).toBe(
      true,
    );
  });

  it('lets a patient respond to a follow-up task', async () => {
    const patient = await patientToken();
    const task = await store.addFollowUp({
      patientId: 'pat-001',
      type: 'phone',
      scheduledAt: new Date(Date.now() - 3_600_000).toISOString(),
      assessment: '管理计划随访：患者反馈测试',
      providerId: 'usr-gp-001',
    });
    const response = await request(server)
      .post(`/v1/me/tasks/${task.id}/response`)
      .set('Authorization', `Bearer ${patient}`)
      .send({ response: 'reschedule', note: '本周出差，希望改到下周' })
      .expect(201);
    expect(response.body.response).toBe('reschedule');
    const patientTasks = await request(server)
      .get('/v1/me/tasks?status=open')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    const respondedTask = patientTasks.body.find(
      (item: { id: string }) => item.id === task.id,
    );
    expect(respondedTask.patientResponse.response).toBe('reschedule');
    expect(respondedTask.patientResponse.note).toContain('本周出差');
    const storedResponse = await store.getFollowUpResponse(task.id);
    expect(storedResponse?.response).toBe('reschedule');
    const clinician = await login(CLINICIAN_PHONE);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      detail.body.followUps.find(
        (item: { id: string }) => item.id === task.id,
      )?.patientResponse?.response,
    ).toBe('reschedule');
    const reminderWorker = app.get(PlanFollowUpReminderWorker);
    const beforeReminder = (await store.listFollowUps('pat-001')).find(
      (item) => item.id === task.id,
    )?.reminderCount;
    await reminderWorker.run();
    expect(
      (await store.listFollowUps('pat-001')).find(
        (item) => item.id === task.id,
      )?.reminderCount,
    ).toBe(beforeReminder);
    const notifications = await store.listNotifications('usr-gp-001');
    expect(
      notifications.some(
        (item) =>
          item.title === '患者随访反馈：需要改约' &&
          item.followUpId === task.id &&
          String(item.body ?? '').includes('本周出差'),
      ),
    ).toBe(true);
    await request(server)
      .post(`/v1/me/tasks/${task.id}/response`)
      .set('Authorization', `Bearer ${patient}`)
      .send({ response: 'invalid' })
      .expect(400);
  });

  it('scopes the command-center dashboard to an org admin', async () => {
    const admin = await login(ADMIN_PHONE);
    const res = await request(server)
      .get('/v1/admin/analytics/dashboard')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(res.body.scope.tenantWide).toBe(false);
    expect(res.body.scope.organizationId).toBe('TH-JNUH');
    expect(res.body.scope.title).toContain('暨南大学附属第一医院');
    expect(res.body.organizations).toBe(0);
    expect(res.body.networkOrganizations).toBe(1);
    expect(res.body.patients).toBe(0);
    expect(res.body.alerts.total).toBe(0);
    const overview = await request(server)
      .get('/v1/admin/analytics/overview')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(overview.body.scope.tenantWide).toBe(false);
    expect(overview.body.managedPatients).toBeNull();
    await request(server)
      .get('/v1/admin/analytics/overview?orgId=TH-CHC-01')
      .set('Authorization', `Bearer ${admin}`)
      .expect(403);
  });

  it('reports backup status without leaking patient data', async () => {
    const admin = await login('13900000000');
    const clinician = await login(CLINICIAN_PHONE);
    const status = await request(server)
      .get('/v1/admin/maintenance/backup-status')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(status.body.local).toBeNull();
    expect(status.body.offsite).toBeNull();
    expect(status.body.stale).toBe(true);
    expect(JSON.stringify(status.body)).not.toContain('138000000');
    await request(server)
      .get('/v1/admin/maintenance/backup-status')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
  });

  it('returns suppressed regional analytics without patient identifiers', async () => {
    const admin = await login('13900000000');
    const clinician = await login(CLINICIAN_PHONE);
    const overview = await request(server)
      .get('/v1/admin/analytics/overview')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(overview.body.metrics).toHaveLength(4);
    expect(overview.body.suppression.minCellSize).toBe(10);
    expect(overview.body.managedPatients).toBeNull();
    expect(
      overview.body.metrics.every(
        (metric: { suppressed: boolean; value: number | null }) =>
          metric.suppressed && metric.value === null,
      ),
    ).toBe(true);
    expect(JSON.stringify(overview.body)).not.toContain('138000000');
    const byOrg = await request(server)
      .get('/v1/admin/analytics/overview?orgId=TH-CHC-01')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(byOrg.body.filters.orgId).toBe('TH-CHC-01');
    await request(server)
      .get('/v1/admin/analytics/overview.csv')
      .set('Authorization', `Bearer ${admin}`)
      .expect(400);
    const csv = await request(server)
      .get(
        '/v1/admin/analytics/overview.csv?from=2026-10-01&to=2026-11-04&reason=年度质量控制复盘',
      )
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('区域总览导出');
    expect(csv.text).toContain('样本不足');
    expect(csv.text).not.toContain('138000000');
    const auditRows = await request(server)
      .get('/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(
      auditRows.body.some(
        (row: { action: string; reason?: string }) =>
          row.action === 'analytics.export' &&
          row.reason === '年度质量控制复盘',
      ),
    ).toBe(true);
    await request(server)
      .get('/v1/admin/analytics/overview')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
  });

  it('returns a de-identified command-center dashboard', async () => {
    const admin = await login('13900000000');
    const res = await request(server)
      .get('/v1/admin/analytics/dashboard')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(res.body.organizations).toBe(13);
    expect(res.body.scope.tenantWide).toBe(true);
    expect(res.body.patients).toBeGreaterThan(0);
    expect(res.body.measurements.series).toHaveLength(7);
    expect(res.body.funnel).toHaveLength(4);
    expect(Array.isArray(res.body.diseases)).toBe(true);
    expect(JSON.stringify(res.body.alerts.recent)).not.toContain('patientName');
    expect(res.body.boundary).toContain('不展示患者姓名');
  });

  it('filters patient measurements to the requested recent window', async () => {
    const patient = await patientToken();
    const response = await request(server)
      .get('/v1/me/measurements?days=90')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    expect(
      response.body.every(
        (item: { measuredAt: string }) =>
          new Date(item.measuredAt).getTime() >= cutoff,
      ),
    ).toBe(true);
    const from = new Date(cutoff).toISOString().slice(0, 10);
    const to = new Date().toISOString().slice(0, 10);
    const range = await request(server)
      .get(`/v1/me/measurements?from=${from}&to=${to}`)
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(
      range.body.every(
        (item: { measuredAt: string }) =>
          new Date(item.measuredAt).getTime() >=
            new Date(`${from}T00:00:00`).getTime() &&
          new Date(item.measuredAt).getTime() <=
            new Date(`${to}T23:59:59.999`).getTime(),
      ),
    ).toBe(true);
    await request(server)
      .get(`/v1/me/measurements?from=${to}&to=${from}`)
      .set('Authorization', `Bearer ${patient}`)
      .expect(400);
  });

  it('returns the signed-in account and organization profile', async () => {
    const admin = await login(ADMIN_PHONE);
    const profile = await request(server)
      .get('/v1/account/profile')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(profile.body.name).toBeTruthy();
    expect(profile.body.role).toBe('org_admin');
    expect(profile.body.organization.name).toContain('暨南大学');
    expect(profile.body.phone).toContain('****');
    expect(profile.body.lastLoginAt).toBeTruthy();
    expect(profile.body.recentLoginCount).toBeGreaterThanOrEqual(1);
  });

  it('lets an admin bootstrap and use a password', async () => {
    process.env.ADMIN_SETUP_TOKEN = 'test-admin-setup-token';
    await request(server)
      .post('/v1/auth/admin/setup')
      .send({
        phone: ADMIN_PHONE,
        setupToken: 'test-admin-setup-token',
        password: 'AdminPass2026',
      })
      .expect(201);
    const login = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: ADMIN_PHONE, password: 'AdminPass2026' })
      .expect(200);
    expect(login.body.user.role).toBe('org_admin');
    expect(login.body.user.organizationName).toBeTruthy();
    await request(server)
      .post('/v1/auth/admin/setup')
      .send({
        phone: ADMIN_PHONE,
        setupToken: 'wrong-token',
        password: 'AdminPass2026',
      })
      .expect(401);
  });

  it('records login events and flags repeated failures', async () => {
    const admin = await login(ADMIN_PHONE);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(server)
        .post('/v1/auth/password/login')
        .set('CF-Connecting-IP', '203.0.113.9')
        .send({ phone: '13800000003', password: 'WrongPass123' })
        .expect(401);
    }
    const orgAdminView = await request(server)
      .get('/v1/admin/login-events?days=7&phone=13800000003')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(orgAdminView.body.items).toHaveLength(0);
    const sysAdmin = await login('13900000000');
    const result = await request(server)
      .get('/v1/admin/login-events?days=7&phone=13800000003')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(result.body.summary.failed).toBeGreaterThanOrEqual(5);
    expect(result.body.summary.suspicious).toBeGreaterThanOrEqual(1);
    expect(result.body.items[0].phoneHash).toBeUndefined();
    expect(result.body.items[0].phoneMask).toContain('****');
    expect(result.body.items[0].ip).toBe('203.0.113.9');
    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(
      notifications.body.some(
        (item: { title: string }) => item.title === '可疑登录失败',
      ),
    ).toBe(true);
    const csv = await request(server)
      .get('/v1/admin/login-events/export.csv?days=7')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(csv.text).toContain('手机号');
    expect(csv.headers['content-type']).toContain('text/csv');
    const audit = (await store.listAudit(1000)).find(
      (item) => item.action === 'login_events.export',
    );
    expect(audit).toBeTruthy();
    expect(JSON.parse(String(audit?.reason))).toMatchObject({
      format: 'csv',
      days: '7',
    });
  });

  it('filters audit logs to export events', async () => {
    const sysAdmin = await login('13900000000');
    await request(server)
      .get('/v1/admin/login-events/export.csv?days=7')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    const result = await request(server)
      .get('/v1/admin/audit-logs/page?exportOnly=1&pageSize=200')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(result.body.total).toBeGreaterThan(0);
    const exportActions = [
      'analytics.export',
      'login_events.export',
      'on_call.export',
      'document.download',
      'consent.receipt_pdf',
      'partner.monthly_report.export',
      'admin.partner_report.export',
      'patient.measurements.export',
      'patient.transfer_handover_package',
    ];
    expect(
      result.body.items.every((item: { action: string }) =>
        exportActions.includes(item.action),
      ),
    ).toBe(true);

    const sysUser = await store.findUserByPhone('13900000000');
    const byActor = await request(server)
      .get(
        `/v1/admin/audit-logs/page?exportOnly=1&actorId=${sysUser!.id}&format=csv`,
      )
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(byActor.body.total).toBeGreaterThan(0);
    expect(
      byActor.body.items.every(
        (item: { actorId: string }) => item.actorId === sysUser!.id,
      ),
    ).toBe(true);

    const patient = await consentAndToken();
    await createBp(patient, 122, 72).expect(201);
    await request(server)
      .get('/v1/me/measurements/export.csv?type=blood_pressure&days=90')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    const byPatient = await request(server)
      .get(
        '/v1/admin/audit-logs/page?exportOnly=1&patientId=pat-001&format=csv',
      )
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(byPatient.body.total).toBeGreaterThan(0);
    expect(
      byPatient.body.items.every(
        (item: { patientId: string }) => item.patientId === 'pat-001',
      ),
    ).toBe(true);
  });

  it('scopes the staff directory to the org admin organization', async () => {
    const admin = await login(ADMIN_PHONE);
    const res = await request(server)
      .get('/v1/admin/staff')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(
      res.body.every(
        (item: { organizationId: string }) =>
          item.organizationId === 'TH-JNUH',
      ),
    ).toBe(true);
  });

  it('lets org admin read audit logs', async () => {
    const token = await consentAndToken();
    await createBp(token, 182, 108).expect(201);
    const admin = await login(ADMIN_PHONE);
    const res = await request(server)
      .get('/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(res.body.some((e: any) => e.action === 'measurement.create')).toBe(
      false,
    );
    expect(res.body.some((e: any) => e.action === 'alert.create')).toBe(false);
    const sysAdmin = await login('13900000000');
    const all = await request(server)
      .get('/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${sysAdmin}`)
      .expect(200);
    expect(all.body.some((e: any) => e.action === 'measurement.create')).toBe(
      true,
    );
    expect(all.body.some((e: any) => e.action === 'alert.create')).toBe(true);
  });

  it('blocks a patient from audit logs', async () => {
    const token = await patientToken();
    await request(server)
      .get('/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('rejects a token from another tenant', async () => {
    const foreign = await jwt.signAsync({
      sub: 'usr-gp-001',
      tenantId: 'other-tenant',
      role: 'gp',
      name: 'Foreign',
    });
    await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${foreign}`)
      .expect(403);
  });

  it('rejects document upload without file', async () => {
    const token = await consentAndToken();
    await request(server)
      .post('/v1/me/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'lab_report')
      .expect(400);
  });

  it('accepts a small PDF document and returns sha256', async () => {
    const token = await consentAndToken();
    const res = await request(server)
      .post('/v1/me/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'lab_report')
      .field('examDate', '2026-11-01')
      .field('institution', '天河区沙河街道社区卫生服务中心')
      .field('source', 'patient_pdf')
      .attach('file', Buffer.from('%PDF-1.4 test'), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    expect(res.body.mime).toBe('application/pdf');
    expect(res.body.sha256).toHaveLength(64);
    expect(res.body.scanStatus).toBe('signature_only');
    expect(res.body.metadata.fileSignature).toBe('application/pdf');
    expect(res.body.metadata.examDate).toBe('2026-11-01');
    expect(res.body.metadata.institution).toBe(
      '天河区沙河街道社区卫生服务中心',
    );
    expect(res.body.metadata.metadataIncomplete).toBe(false);

    const download = await request(server)
      .get(res.body.downloadUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(download.headers['content-type']).toContain('application/pdf');
    expect(download.headers['cache-control']).toContain('no-store');
  });

  it('lets a clinician verify an uploaded patient report', async () => {
    const token = await consentAndToken();
    const upload = await request(server)
      .post('/v1/me/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'lab_report')
      .field('examDate', '2026-11-01')
      .field('institution', '天河区沙河街道社区卫生服务中心')
      .attach('file', Buffer.from('%PDF-1.4 verify test'), {
        filename: 'verify.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const verified = await request(server)
      .post(`/v1/clinician/patients/pat-001/documents/${upload.body.id}/verify`)
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(verified.body.verifiedBy).toBeTruthy();
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    const doc = detail.body.documents.find(
      (item: { id: string }) => item.id === upload.body.id,
    );
    expect(doc.verifiedBy).toBeTruthy();
  });

  it('lets a clinician add a structured lab result to a report', async () => {
    const token = await consentAndToken();
    const upload = await request(server)
      .post('/v1/me/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'lab_report')
      .field('examDate', '2026-11-01')
      .field('institution', '天河区沙河街道社区卫生服务中心')
      .attach('file', Buffer.from('%PDF-1.4 lab test'), {
        filename: 'lab.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const lab = await request(server)
      .post(
        `/v1/clinician/patients/pat-001/documents/${upload.body.id}/lab-results`,
      )
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        code: 'HbA1c',
        valueNum: 7.1,
        unit: '%',
        refRange: '4.0-6.0',
        collectedAt: '2026-11-01T00:00:00.000Z',
      })
      .expect(201);
    expect(lab.body.code).toBe('HbA1c');
    expect(lab.body.valueNum).toBe(7.1);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      detail.body.labResults.some(
        (item: { id: string }) => item.id === lab.body.id,
      ),
    ).toBe(true);
    const patientLabs = await request(server)
      .get('/v1/me/lab-results')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      patientLabs.body.some((item: { id: string }) => item.id === lab.body.id),
    ).toBe(true);
  });

  it('rejects a spoofed PDF whose content is not a PDF', async () => {
    const token = await consentAndToken();
    await request(server)
      .post('/v1/me/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'lab_report')
      .attach('file', Buffer.from('<html>not a pdf</html>'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
  });

  it('rejects an unsupported document type', async () => {
    const token = await consentAndToken();
    await request(server)
      .post('/v1/me/documents')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('<html>no</html>'), {
        filename: 'x.html',
        contentType: 'text/html',
      })
      .expect(400);
  });

  it('notifies a co-managing clinician about an S0/S1 alert', async () => {
    const patient = await consentAndToken();
    const sys = await login('13900000000');
    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-01',
        userId: 'usr-gp-001',
        legacyException: true,
        legacyReason: 'E2E fixture',
      })
      .expect(201);
    const createdAlert = await createBp(patient, 190, 115).expect(201);
    const clinician = await login(CLINICIAN_PHONE);
    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      notifications.body.some(
        (item: any) =>
          String(item.title).includes('共管患者') &&
          item.patientId === 'pat-001',
      ),
    ).toBe(true);
    const worklist = await request(server)
      .get('/v1/clinician/worklist')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      worklist.body.coManagedAlerts.some(
        (item: any) => item.patientId === 'pat-001',
      ),
    ).toBe(true);
    expect(
      worklist.body.coManagedPatients.some(
        (item: any) => item.id === 'pat-001',
      ),
    ).toBe(true);
    const targetAlert = (await store.listAlerts()).find(
      (item) => item.id === createdAlert.body.alert.id,
    );
    expect(targetAlert).toBeTruthy();
    targetAlert!.slaDueAt = new Date(Date.now() - 60_000).toISOString();
    const escalation = await request(server)
      .post('/v1/clinician/escalations/run')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(escalation.body.coManaged.escalated).toBeGreaterThanOrEqual(1);
    const sysNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      sysNotifications.body.some((item: any) =>
        String(item.title).includes('共管患者'),
      ),
    ).toBe(true);
  });

  it('stores a weekly on-call schedule', async () => {
    const sys = await login('13900000000');
    const saved = await request(server)
      .put('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        userId: 'usr-gp-001',
        weekdays: '1,2,3',
        startMinute: '480',
        endMinute: '600',
      })
      .expect(200);
    expect(saved.body.weekdays).toBe('1,2,3');
    expect(saved.body.startMinute).toBe(480);
    const list = await request(server)
      .get('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(list.body[0].weekdays).toBe('1,2,3');
    await request(server)
      .delete(
        `/v1/admin/staff/organizations/TH-CHC-01/on-call/${saved.body.id}`,
      )
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
  });

  it('adds multiple on-call shifts for one clinician', async () => {
    const sys = await login('13900000000');
    const morning = await request(server)
      .post('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        userId: 'usr-gp-001',
        weekdays: '1,3,5',
        startMinute: '480',
        endMinute: '720',
      })
      .expect(201);
    const afternoon = await request(server)
      .post('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        userId: 'usr-gp-001',
        weekdays: '1,3,5',
        startMinute: '840',
        endMinute: '1080',
      })
      .expect(201);
    const list = await request(server)
      .get('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      list.body.filter((item: any) => item.userId === 'usr-gp-001').length,
    ).toBeGreaterThanOrEqual(2);
    await request(server)
      .post('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        userId: 'usr-gp-001',
        weekdays: '1,3,5',
        startMinute: '600',
        endMinute: '900',
      })
      .expect(409);
    const updated = await request(server)
      .put(
        `/v1/admin/staff/organizations/TH-CHC-01/on-call/${morning.body.id}`,
      )
      .set('Authorization', `Bearer ${sys}`)
      .send({
        weekdays: '2,4',
        startMinute: '500',
        endMinute: '600',
      })
      .expect(200);
    expect(updated.body.weekdays).toBe('2,4');
    expect(updated.body.startMinute).toBe(500);
    for (const id of [morning.body.id, afternoon.body.id]) {
      await request(server)
        .delete(`/v1/admin/staff/organizations/TH-CHC-01/on-call/${id}`)
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
  });

  it('escalates a co-managed alert to the on-call clinician', async () => {
    const sys = await login('13900000000');
    await request(server)
      .put('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .send({ userId: 'usr-gp-001' })
      .expect(200);
    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-01',
        userId: 'usr-gp-001',
        legacyException: true,
        legacyReason: 'E2E fixture',
      })
      .expect(201);
    const patient = await consentAndToken();
    const created = await createBp(patient, 195, 120).expect(201);
    const target = (await store.listAlerts()).find(
      (item) => item.id === created.body.alert.id,
    );
    target!.slaDueAt = new Date(Date.now() - 60_000).toISOString();
    const clinician = await login(CLINICIAN_PHONE);
    const run = await request(server)
      .post('/v1/clinician/escalations/run')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(201);
    expect(run.body.coManaged.escalated).toBeGreaterThanOrEqual(1);
    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(
      notifications.body.some(
        (item: any) =>
          String(item.title).includes('共管患者') &&
          item.patientId === 'pat-001',
      ),
    ).toBe(true);
  });

  it('copies on-call shifts by mapping roles between organizations', async () => {
    const sys = await login('13900000000');
    const targetUser = await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 复制目标医生',
        phone: '13900000014',
        role: 'gp',
        organizationId: 'TH-CHC-02',
        password: 'CopyTarget2026',
      })
      .expect(201);
    await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 复制备选医生',
        phone: '13900000015',
        role: 'gp',
        organizationId: 'TH-CHC-02',
        password: 'CopyTarget2026',
      })
      .expect(201);
    const existingSource = await request(server)
      .get('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    for (const item of existingSource.body) {
      await request(server)
        .delete(
          `/v1/admin/staff/organizations/TH-CHC-01/on-call/${item.id}`,
        )
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
    await request(server)
      .post('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        userId: 'usr-gp-001',
        weekdays: '1,2,3,4,5',
        startMinute: '480',
        endMinute: '600',
      })
      .expect(201);
    const copied = await request(server)
      .post('/v1/admin/staff/organizations/TH-CHC-01/on-call/copy')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        targetOrganizationId: 'TH-CHC-02',
        mappings: { 'usr-gp-001': targetUser.body.id },
      })
      .expect(201);
    expect(copied.body.copied).toBeGreaterThanOrEqual(1);
    const target = await request(server)
      .get('/v1/admin/staff/organizations/TH-CHC-02/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      target.body.some((item: any) => item.userId === targetUser.body.id),
    ).toBe(true);
  });

  it('saves and applies an on-call template', async () => {
    const sys = await login('13900000000');
    const targetUser = await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 模板目标医生',
        phone: '13900000016',
        role: 'gp',
        organizationId: 'TH-CHC-03',
        password: 'TemplateTarget2026',
      })
      .expect(201);
    await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 模板备选医生',
        phone: '13900000017',
        role: 'gp',
        organizationId: 'TH-CHC-03',
        password: 'TemplateTarget2026',
      })
      .expect(201);
    const sourceShifts = await request(server)
      .get('/v1/admin/staff/organizations/TH-CHC-01/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    if (!sourceShifts.body.length) {
      await request(server)
        .post('/v1/admin/staff/organizations/TH-CHC-01/on-call')
        .set('Authorization', `Bearer ${sys}`)
        .send({
          userId: 'usr-gp-001',
          weekdays: '1,2,3,4,5',
          startMinute: '480',
          endMinute: '600',
        })
        .expect(201);
    }
    const template = await request(server)
      .post('/v1/admin/staff/on-call-templates')
      .set('Authorization', `Bearer ${sys}`)
      .send({ name: 'E2E 社区标准班', sourceOrganizationId: 'TH-CHC-01' })
      .expect(201);
    expect(template.body.shifts.length).toBeGreaterThanOrEqual(1);
    const applied = await request(server)
      .post(
        '/v1/admin/staff/organizations/TH-CHC-03/on-call/apply-template',
      )
      .set('Authorization', `Bearer ${sys}`)
      .send({
        templateId: template.body.id,
        mappings: { gp: targetUser.body.id },
      })
      .expect(201);
    expect(applied.body.applied).toBeGreaterThanOrEqual(1);
    const target = await request(server)
      .get('/v1/admin/staff/organizations/TH-CHC-03/on-call')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      target.body.some((item: any) => item.userId === targetUser.body.id),
    ).toBe(true);
    const renamed = await request(server)
      .put(`/v1/admin/staff/on-call-templates/${template.body.id}`)
      .set('Authorization', `Bearer ${sys}`)
      .send({ name: 'E2E 社区标准班 V2' })
      .expect(200);
    expect(renamed.body.name).toBe('E2E 社区标准班 V2');
    const edited = await request(server)
      .put(`/v1/admin/staff/on-call-templates/${template.body.id}`)
      .set('Authorization', `Bearer ${sys}`)
      .send({
        shifts: [
          {
            role: 'gp',
            weekdays: '1,2',
            startMinute: 480,
            endMinute: 600,
          },
        ],
      })
      .expect(200);
    expect(edited.body.shifts).toHaveLength(1);
    expect(edited.body.shifts[0].weekdays).toBe('1,2');
    await request(server)
      .put(`/v1/admin/staff/on-call-templates/${template.body.id}`)
      .set('Authorization', `Bearer ${sys}`)
      .send({
        shifts: [
          {
            role: 'gp',
            weekdays: '1',
            startMinute: 480,
            endMinute: 600,
          },
          {
            role: 'specialist',
            weekdays: '1',
            startMinute: 500,
            endMinute: 700,
          },
        ],
      })
      .expect(400);
    await request(server)
      .delete(`/v1/admin/staff/on-call-templates/${template.body.id}`)
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    const templates = await request(server)
      .get('/v1/admin/staff/on-call-templates')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      templates.body.some((item: any) => item.id === template.body.id),
    ).toBe(false);
  });

  it('limits co-managed patient data by scope and expiry', async () => {
    const sys = await login('13900000000');
    const clinician = await login(CLINICIAN_PHONE);
    const existing = await request(server)
      .get('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    for (const item of existing.body.filter(
      (entry: any) => entry.status === 'active',
    )) {
      await request(server)
        .delete(
          `/v1/admin/patient-bindings/usr-pat-001/care-access/${item.id}`,
        )
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001/affiliations')
      .set('Authorization', `Bearer ${sys}`)
      .send({ residentOrgId: 'TH-CHC-02', managingOrgId: 'TH-CHC-02' })
      .expect(200);
    const patientTokenValue = await consentAndToken();
    await createBp(patientTokenValue, 130, 80).expect(201);
    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-01',
        userId: 'usr-gp-001',
        dataScopes: ['vitals'],
        purpose: 'co_management',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        legacyException: true,
        legacyReason: 'E2E fixture',
      })
      .expect(201);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.accessScopes).toEqual(['vitals']);
    expect(detail.body.measurements.length).toBeGreaterThan(0);
    expect(detail.body.medications).toHaveLength(0);
    await request(server)
      .get('/v1/clinician/patients/pat-001/lab-results')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
    await request(server)
      .get('/v1/clinician/patients/pat-001/documents')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
    await request(server)
      .get('/v1/clinician/patients/pat-001/follow-ups')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-02',
        dataScopes: ['vitals'],
        expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
        legacyException: true,
        legacyReason: 'E2E fixture',
      })
      .expect(400);
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001/affiliations')
      .set('Authorization', `Bearer ${sys}`)
      .send({ residentOrgId: 'TH-CHC-01', managingOrgId: 'TH-CHC-01' })
      .expect(200);
  });

  it('links care access to a patient consent receipt and revokes it', async () => {
    const patientTokenValue = await consentAndToken();
    const sys = await login('13900000000');
    const existingAccess = await request(server)
      .get('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    for (const item of existingAccess.body.filter(
      (entry: any) => entry.status === 'active',
    )) {
      await request(server)
        .delete(
          `/v1/admin/patient-bindings/usr-pat-001/care-access/${item.id}`,
        )
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
    const organizations = await request(server)
      .get('/v1/me/organizations')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    const organizationIds = organizations.body.map((item: any) => item.id);
    expect(organizationIds).toContain('TH-CHC-01');
    expect(organizationIds).not.toContain('TH-CHC-03');
    await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        purpose: 'care',
        version: 'v2-consent-receipt',
        scope: { data: ['vitals'], recipients: ['TH-CHC-03'] },
        recipientOrgId: 'TH-CHC-03',
        dataScopes: ['vitals'],
      })
      .expect(400);
    const consent = await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .send({
        purpose: 'care',
        version: 'v2-consent-receipt',
        scope: { data: ['vitals'], recipients: ['TH-CHC-01'] },
        recipientOrgId: 'TH-CHC-01',
        dataScopes: ['vitals'],
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      })
      .expect(201);
    const receiptPdf = await request(server)
      .get(`/v1/me/consents/${consent.body.id}/pdf`)
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    expect(receiptPdf.headers['content-type']).toContain('application/pdf');
    expect(Number(receiptPdf.headers['content-length'])).toBeGreaterThan(1000);
    expect(
      (await store.listAudit(1000)).some(
        (item) =>
          item.action === 'consent.receipt_pdf' &&
          item.resourceId === consent.body.id,
      ),
    ).toBe(true);
    const consents = await request(server)
      .get('/v1/admin/patient-bindings/usr-pat-001/consents')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      consents.body.some(
        (item: any) => item.id === consent.body.id && item.active,
      ),
    ).toBe(true);
    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-03',
        dataScopes: ['vitals'],
        purpose: 'co_management',
      })
      .expect(400);
    await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-03',
        dataScopes: ['vitals'],
        legacyException: true,
      })
      .expect(400);
    const access = await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        organizationId: 'TH-CHC-01',
        dataScopes: ['vitals'],
        purpose: 'co_management',
        consentReceiptId: consent.body.id,
      })
      .expect(201);
    expect(access.body.consentReceiptId).toBe(consent.body.id);
    await request(server)
      .delete(`/v1/me/consents/id/${consent.body.id}`)
      .set('Authorization', `Bearer ${patientTokenValue}`)
      .expect(200);
    const revokedAccess = await request(server)
      .get('/v1/admin/patient-bindings/usr-pat-001/care-access')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      revokedAccess.body.find((item: any) => item.id === access.body.id)
        .status,
    ).toBe('revoked');
  });

  it('grants time-limited break-glass access with audit and notification', async () => {
    const sys = await login('13900000000');
    await request(server)
      .put('/v1/admin/patient-bindings/usr-pat-001')
      .set('Authorization', `Bearer ${sys}`)
      .send({ organizationId: 'TH-CHC-02' })
      .expect(200);
    const clinician = await login(CLINICIAN_PHONE);
    await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
    await request(server)
      .post('/v1/clinician/break-glass')
      .set('Authorization', `Bearer ${clinician}`)
      .send({ patientId: 'pat-001', reason: 'too short' })
      .expect(400);
    const grant = await request(server)
      .post('/v1/clinician/break-glass')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        patientId: 'pat-001',
        reason: 'Emergency review of chest pain and medication history',
        minutes: 30,
      })
      .expect(201);
    const detail = await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(200);
    expect(detail.body.accessScopes).toEqual(['all']);
    const patient = await login(PATIENT_PHONE);
    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(
      notifications.body.some(
        (item: { title: string }) => item.title === '健康档案被紧急调阅',
      ),
    ).toBe(true);
    const audit = await request(server)
      .get('/v1/admin/audit-logs?limit=100')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      (audit.body.items ?? audit.body).some(
        (item: { action: string }) => item.action === 'break_glass.grant',
      ),
    ).toBe(true);
    const active = (await store.listBreakGlassAccess('pat-001')).find(
      (item) => item.id === grant.body.id,
    );
    expect(active).toBeDefined();
    active!.expiresAt = new Date(Date.now() - 1000).toISOString();
    await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${clinician}`)
      .expect(403);
  });

  it('flags anomalous break-glass access and hides details from city admins', async () => {
    const now = Date.now();
    for (let index = 0; index < 5; index += 1) {
      await store.addBreakGlassAccess({
        patientId: 'pat-001',
        userId: 'usr-gp-001',
        organizationId: 'TH-CHC-01',
        reason: '紧急会诊',
        expiresAt: new Date(now + 3_600_000).toISOString(),
      });
    }
    const sys = await login('13900000000');
    const audit = await request(server)
      .get('/v1/admin/break-glass')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(audit.body.summary.total).toBeGreaterThanOrEqual(5);
    expect(audit.body.summary.highRisk).toBeGreaterThanOrEqual(1);
    expect(
      audit.body.items.some(
        (item: { flags: string[] }) =>
          item.flags.includes('高频调阅') ||
          item.flags.includes('同一患者反复调阅'),
      ),
    ).toBe(true);
    await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 审计市管理员',
        phone: '13900000079',
        role: 'city_admin',
        organizationId: 'TH-CITY-HEALTH',
        password: 'Sx!CityAudit#C7v2',
      })
      .expect(201);
    const cityLogin = await request(server)
      .post('/v1/auth/password/login')
      .send({
        phone: '13900000079',
        password: 'Sx!CityAudit#C7v2',
      })
      .expect(200);
    const city = cityLogin.body.accessToken;
    await request(server)
      .get('/v1/admin/break-glass')
      .set('Authorization', `Bearer ${city}`)
      .expect(403);
    const summary = await request(server)
      .get('/v1/admin/break-glass/summary')
      .set('Authorization', `Bearer ${city}`)
      .expect(200);
    expect(summary.body.summary.total).toBeGreaterThanOrEqual(5);
    expect(summary.body).not.toHaveProperty('items');
    expect(JSON.stringify(summary.body)).not.toContain('张*');
  });

  it('opens and resolves a security incident for high-frequency break-glass', async () => {
    const clinician = await login(CLINICIAN_PHONE);
    let lastGrant: any;
    for (let index = 0; index < 5; index += 1) {
      lastGrant = await request(server)
        .post('/v1/clinician/break-glass')
        .set('Authorization', `Bearer ${clinician}`)
        .send({
          patientId: 'pat-001',
          reason: 'Emergency review of repeated chest pain and medication history',
          minutes: 15,
        })
        .expect(201);
      await request(server)
        .delete(`/v1/clinician/break-glass/${lastGrant.body.id}`)
        .set('Authorization', `Bearer ${clinician}`)
        .expect(200);
    }
    expect(lastGrant.body.risk).toBe('high');
    expect(lastGrant.body.incidentId).toBeTruthy();
    const sys = await login('13900000000');
    const incidents = await request(server)
      .get('/v1/admin/break-glass/incidents')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(incidents.body.summary.open).toBeGreaterThanOrEqual(1);
    expect(incidents.body.summary.high).toBeGreaterThanOrEqual(1);
    const incident = incidents.body.items.find(
      (item: { status: string }) => item.status === 'open',
    );
    const storedIncident = (
      await store.listBreakGlassIncidents()
    ).find((item) => item.id === incident.id)!;
    storedIncident.createdAt = new Date(
      Date.now() - 2 * 3_600_000,
    ).toISOString();
    const escalation = await request(server)
      .post('/v1/admin/break-glass/incidents/escalate-overdue')
      .set('Authorization', `Bearer ${sys}`)
      .expect(201);
    expect(escalation.body.escalated).toBeGreaterThanOrEqual(1);
    const escalatedList = await request(server)
      .get('/v1/admin/break-glass/incidents')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      escalatedList.body.items.find(
        (item: { id: string }) => item.id === incident.id,
      ).escalatedAt,
    ).toBeTruthy();
    await request(server)
      .post(`/v1/admin/break-glass/incidents/${incident.id}/acknowledge`)
      .set('Authorization', `Bearer ${sys}`)
      .expect(201);
    const resolved = await request(server)
      .post(`/v1/admin/break-glass/incidents/${incident.id}/resolve`)
      .set('Authorization', `Bearer ${sys}`)
      .send({ note: '已核实为真实急诊会诊，完成复核' })
      .expect(201);
    expect(resolved.body.status).toBe('resolved');
    expect(resolved.body.resolutionNote).toContain('真实急诊');
  });

  it('stores tenant holidays used by schedule exports', async () => {
    const sys = await login('13900000000');
    const saved = await request(server)
      .post('/v1/admin/staff/holidays')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        date: '2026-11-09',
        name: 'E2E 测试节假日',
        kind: 'holiday',
      })
      .expect(201);
    const list = await request(server)
      .get('/v1/admin/staff/holidays?from=2026-11-09&to=2026-11-15')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(
      list.body.some((item: any) => item.id === saved.body.id),
    ).toBe(true);
    await request(server)
      .delete(`/v1/admin/staff/holidays/${saved.body.id}`)
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    const imported = await request(server)
      .post('/v1/admin/staff/holidays/import')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        items: [
          { date: '2026-12-24', name: 'E2E 导入节假日', kind: 'holiday' },
          { date: '2026-12-25', name: 'E2E 导入调休', kind: 'workday' },
        ],
      })
      .expect(201);
    expect(imported.body.imported).toBe(2);
    const importedList = await request(server)
      .get('/v1/admin/staff/holidays?from=2026-12-24&to=2026-12-25')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(importedList.body).toHaveLength(2);
    for (const item of importedList.body) {
      await request(server)
        .delete(`/v1/admin/staff/holidays/${item.id}`)
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
    const uploaded = await request(server)
      .post('/v1/admin/staff/holidays/import-file')
      .set('Authorization', `Bearer ${sys}`)
      .attach(
        'file',
        Buffer.from(
          '日期,名称,类型\n2026-12-31,年末盘点,holiday\n2027-01-01,元旦,holiday\n',
        ),
        { filename: 'holidays.csv', contentType: 'text/csv' },
      )
      .expect(201);
    expect(uploaded.body.imported).toBe(2);
    const uploadedList = await request(server)
      .get('/v1/admin/staff/holidays?from=2026-12-31&to=2027-01-01')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    for (const item of uploadedList.body) {
      await request(server)
        .delete(`/v1/admin/staff/holidays/${item.id}`)
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
    const preview = await request(server)
      .post('/v1/admin/staff/holidays/import-preview')
      .set('Authorization', `Bearer ${sys}`)
      .attach(
        'file',
        Buffer.from(
          '日期,名称,类型\n2027-01-02,预览有效,holiday\n2027-99-99,错误日期,holiday\n',
        ),
        { filename: 'preview.csv', contentType: 'text/csv' },
      )
      .expect(201);
    expect(preview.body.items).toHaveLength(1);
    expect(preview.body.errors).toHaveLength(1);
    expect(preview.body.items[0].date).toBe('2027-01-02');
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['日期', '名称', '类型'],
        ['2027-01-03', '旧版 Excel 节假日', 'holiday'],
      ]),
      '节假日',
    );
    const xls = XLSX.write(workbook, {
      bookType: 'biff8',
      type: 'buffer',
    }) as Buffer;
    const importedXls = await request(server)
      .post('/v1/admin/staff/holidays/import-file')
      .set('Authorization', `Bearer ${sys}`)
      .attach('file', Buffer.from(xls), {
        filename: 'holidays.xls',
        contentType: 'application/vnd.ms-excel',
      })
      .expect(201);
    expect(importedXls.body.imported).toBe(1);
    const xlsList = await request(server)
      .get('/v1/admin/staff/holidays?from=2027-01-03&to=2027-01-03')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    for (const item of xlsList.body) {
      await request(server)
        .delete(`/v1/admin/staff/holidays/${item.id}`)
        .set('Authorization', `Bearer ${sys}`)
        .expect(200);
    }
  });

  it('uploads and serves an organization logo', async () => {
    const sys = await login('13900000000');
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const uploaded = await request(server)
      .post('/v1/admin/staff/organizations/TH-JNUH/logo')
      .set('Authorization', `Bearer ${sys}`)
      .attach('file', png, {
        filename: 'logo.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(uploaded.body.mimeType).toBe('image/png');
    expect(uploaded.body.width).toBe(1);
    expect(uploaded.body.height).toBe(1);
    expect(uploaded.body.warnings.length).toBeGreaterThan(0);
    const logo = await request(server)
      .get('/v1/admin/staff/organizations/TH-JNUH/logo')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(logo.headers['content-type']).toContain('image/png');
    await request(server)
      .delete('/v1/admin/staff/organizations/TH-JNUH/logo')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
  });

  it('accepts an SVG organization logo and renders it in PDF', async () => {
    const sys = await login('13900000000');
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#0f766e"/><circle cx="32" cy="32" r="20" fill="#ffffff"/></svg>',
    );
    const uploaded = await request(server)
      .post('/v1/admin/staff/organizations/TH-JNUH/logo')
      .set('Authorization', `Bearer ${sys}`)
      .attach('file', svg, {
        filename: 'logo.svg',
        contentType: 'image/svg+xml',
      })
      .expect(201);
    expect(uploaded.body.mimeType).toBe('image/svg+xml');
    expect(uploaded.body.width).toBe(64);
    expect(uploaded.body.aspectRatio).toBe(1);
    const pdf = await request(server)
      .get(
        '/v1/admin/staff/organizations/TH-JNUH/on-call/export?format=pdf&weekStart=2026-11-09',
      )
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(Number(pdf.headers['content-length'])).toBeGreaterThan(1000);
    expect(
      (await store.listAudit(1000)).some(
        (item) => item.action === 'on_call.export',
      ),
    ).toBe(true);
    await request(server)
      .delete('/v1/admin/staff/organizations/TH-JNUH/logo')
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
  });

  it('exports the on-call schedule as xlsx and pdf', async () => {
    const sys = await login('13900000000');
    const xlsx = await request(server)
      .get(
        '/v1/admin/staff/organizations/TH-CHC-01/on-call/export?format=xlsx&weekStart=2026-11-09',
      )
      .set('Authorization', `Bearer ${sys}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    expect(Number(xlsx.headers['content-length'])).toBeGreaterThan(1000);
    const xlsxBuffer = Buffer.isBuffer(xlsx.body)
      ? xlsx.body
      : Buffer.from(xlsx.body?.data ?? []);
    const xlsxFiles = unzipSync(xlsxBuffer);
    expect(
      Buffer.from(xlsxFiles['xl/worksheets/sheet1.xml']).toString('utf8'),
    ).toContain('浙江大学CN112397173 A专利架构进行研发');
    const pdf = await request(server)
      .get(
        '/v1/admin/staff/organizations/TH-CHC-01/on-call/export?format=pdf&weekStart=2026-11-09',
      )
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(Number(pdf.headers['content-length'])).toBeGreaterThan(1000);
    await request(server)
      .get(
        '/v1/admin/staff/organizations/TH-CHC-01/on-call/export?format=xlsx&weekStart=2026-11-11',
      )
      .set('Authorization', `Bearer ${sys}`)
      .expect(200);
    await request(server)
      .get(
        '/v1/admin/staff/organizations/TH-CHC-01/on-call/export?format=xlsx&weekStart=2026-99-99',
      )
      .set('Authorization', `Bearer ${sys}`)
      .expect(400);
  });
  it('hands over a patient to another clinician and accepts', async () => {
    const sys = await login('13900000000');
    const targetPhone = '13900000031';
    const created = await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 接收医生',
        phone: targetPhone,
        role: 'gp',
        organizationId: 'TH-CHC-01',
        password: 'HandoverDoc2026',
      })
      .expect(201);
    const target = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: targetPhone, password: 'HandoverDoc2026' })
      .expect(200);
    const targetToken = target.body.accessToken;
    const gp = await login(CLINICIAN_PHONE);

    const candidates = await request(server)
      .get('/v1/clinician/handovers/candidates?patientId=pat-002')
      .set('Authorization', `Bearer ${gp}`)
      .expect(200);
    expect(
      candidates.body.some(
        (item: { id: string }) => item.id === created.body.id,
      ),
    ).toBe(true);

    await store.createAlert({
      patientId: 'pat-002',
      severity: 'S2',
      ruleId: 'E2E-HANDOVER',
      ruleVersion: '1.0',
      message: '移交前待处理预警',
      trigger: { reason: 'handover' },
      slaDueAt: new Date(Date.now() + 3600_000).toISOString(),
      assignedTo: 'usr-gp-001',
    });
    const pendingFollowUp = await store.addFollowUp({
      patientId: 'pat-002',
      type: 'phone',
      scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
      providerId: 'usr-gp-001',
    });

    const handover = await request(server)
      .post('/v1/clinician/patients/pat-002/handovers')
      .set('Authorization', `Bearer ${gp}`)
      .send({
        toUserId: created.body.id,
        reason: '岗位调整，移交责任',
        summary: '近期血压稳定，继续每月随访。',
      })
      .expect(201);
    expect(handover.body.status).toBe('pending');

    const incoming = await request(server)
      .get('/v1/clinician/handovers')
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(200);
    expect(
      incoming.body.some(
        (item: { id: string; direction: string }) =>
          item.id === handover.body.id && item.direction === 'incoming',
      ),
    ).toBe(true);

    const accepted = await request(server)
      .post(`/v1/clinician/handovers/${handover.body.id}/accept`)
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(201);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.reassigned.alerts).toBeGreaterThanOrEqual(1);
    expect(accepted.body.reassigned.followUps).toBeGreaterThanOrEqual(1);
    const reassignedAlert = (await store.listAlerts()).find(
      (item) => item.ruleId === 'E2E-HANDOVER',
    );
    expect(reassignedAlert?.assignedTo).toBe(created.body.id);
    const reassignedFollowUp = (await store.listFollowUps('pat-002')).find(
      (item) => item.id === pendingFollowUp.id,
    );
    expect(reassignedFollowUp?.providerId).toBe(created.body.id);

    const targetPatients = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(200);
    const targetPatient = targetPatients.body.find(
      (item: { id: string }) => item.id === 'pat-002',
    );
    expect(targetPatient.responsibleForMe).toBe(true);
    expect(targetPatient.primaryClinicianName).toBe('E2E 接收医生');

    const gpPatients = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${gp}`)
      .expect(200);
    expect(
      gpPatients.body.some((item: { id: string }) => item.id === 'pat-002'),
    ).toBe(false);
    await request(server)
      .get('/v1/clinician/patients/pat-002')
      .set('Authorization', `Bearer ${gp}`)
      .expect(403);
    await request(server)
      .get('/v1/clinician/patients/pat-002')
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(200);

    await request(server)
      .post('/v1/clinician/patients/pat-002/handovers')
      .set('Authorization', `Bearer ${gp}`)
      .send({
        toUserId: created.body.id,
        reason: '非责任医护尝试再次移交',
      })
      .expect(403);

    const second = await request(server)
      .post('/v1/clinician/patients/pat-002/handovers')
      .set('Authorization', `Bearer ${targetToken}`)
      .send({
        toUserId: 'usr-gp-001',
        reason: '接收方再次转交测试',
      })
      .expect(201);
    const rejected = await request(server)
      .post(`/v1/clinician/handovers/${second.body.id}/reject`)
      .set('Authorization', `Bearer ${gp}`)
      .send({ reason: '暂不接收' })
      .expect(201);
    expect(rejected.body.status).toBe('rejected');

    const third = await request(server)
      .post('/v1/clinician/patients/pat-002/handovers')
      .set('Authorization', `Bearer ${targetToken}`)
      .send({
        toUserId: 'usr-gp-001',
        reason: '撤回流程测试',
      })
      .expect(201);
    const cancelled = await request(server)
      .post(`/v1/clinician/handovers/${third.body.id}/cancel`)
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(201);
    expect(cancelled.body.status).toBe('cancelled');

    await store.updateStaffStatus(created.body.id, 'disabled');
  });

  it('lets an admin directly assign and reassign a responsible clinician', async () => {
    const sys = await login('13900000000');
    const phone = '13900000032';
    const created = await request(server)
      .post('/v1/admin/staff')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        name: 'E2E 管理员分配医生',
        phone,
        role: 'gp',
        organizationId: 'TH-CHC-01',
        password: 'AdminAssign2026',
      })
      .expect(201);
    const assigned = await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/responsibility')
      .set('Authorization', `Bearer ${sys}`)
      .send({
        clinicianId: created.body.id,
        reason: '管理员批量调整前测试',
      })
      .expect(201);
    expect(assigned.body.primaryClinicianId).toBe(created.body.id);
    expect(assigned.body.primaryClinicianName).toBe('E2E 管理员分配医生');

    const target = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone, password: 'AdminAssign2026' })
      .expect(200);
    const targetToken = target.body.accessToken;
    const targetPatients = await request(server)
      .get('/v1/clinician/patients')
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(200);
    expect(
      targetPatients.body.find((item: { id: string }) => item.id === 'pat-001')
        ?.responsibleForMe,
    ).toBe(true);

    const reassigned = await request(server)
      .post('/v1/admin/patient-bindings/usr-pat-001/responsibility')
      .set('Authorization', `Bearer ${sys}`)
      .send({ clinicianId: 'usr-gp-001', reason: '再次调整责任医护' })
      .expect(201);
    expect(reassigned.body.primaryClinicianId).toBe('usr-gp-001');
    await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${targetToken}`)
      .expect(403);
    const gp = await login(CLINICIAN_PHONE);
    await request(server)
      .get('/v1/clinician/patients/pat-001')
      .set('Authorization', `Bearer ${gp}`)
      .expect(200);

    await store.updateStaffStatus(created.body.id, 'disabled');
  });

  it('notifies a health manager and lets them accept a partner request', async () => {
    const admin = await login(ADMIN_PHONE);
    const org = await request(server)
      .post('/v1/admin/partner/organizations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'E2E 健康管理师接单合作方' })
      .expect(201);
    const orgId = org.body.organization.id as string;
    const phone = '13900000034';
    const member = await request(server)
      .post(`/v1/admin/partner/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 接单健康管理师',
        phone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      })
      .expect(201);
    const memberToken = await login(phone);
    const clinician = await login(CLINICIAN_PHONE);
    const created = await request(server)
      .post('/v1/clinician/patients/pat-001/partner-requests')
      .set('Authorization', `Bearer ${clinician}`)
      .send({
        partnerOrgId: orgId,
        scopes: ['lifestyle', 'education'],
        note: '请协助生活方式教育。',
      })
      .expect(201);

    const notifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(
      notifications.body.some((item: { title: string }) =>
        item.title.includes('新的合作方服务申请'),
      ),
    ).toBe(true);
    const pending = await request(server)
      .get('/v1/partner/org/requests')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(
      pending.body.some(
        (item: { id: string }) => item.id === created.body.id,
      ),
    ).toBe(true);
    const accepted = await request(server)
      .post(`/v1/partner/org/requests/${created.body.id}/accept`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({})
      .expect(201);
    expect(accepted.body.request.status).toBe('accepted');
    expect(accepted.body.assignment.memberId).toBe(member.body.id);
    const repeated = await request(server)
      .post(`/v1/partner/org/requests/${created.body.id}/accept`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({})
      .expect(201);
    expect(repeated.body.idempotent).toBe(true);
    expect(repeated.body.assignment.id).toBe(accepted.body.assignment.id);
    const workbench = await request(server)
      .get('/v1/partner/me/workbench')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(workbench.body.categories).toEqual(
      expect.objectContaining({
        follow_up: expect.objectContaining({ count: expect.any(Number) }),
        education: expect.objectContaining({ count: expect.any(Number) }),
        psych: expect.objectContaining({ count: expect.any(Number) }),
        care: expect.objectContaining({ count: expect.any(Number) }),
      }),
    );
    await store.updateStaffStatus(member.body.id, 'disabled');
  });

  it('lets a partner health manager and patient exchange messages', async () => {
    const admin = await login(ADMIN_PHONE);
    const org = await request(server)
      .post('/v1/admin/partner/organizations')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'E2E 消息合作方' })
      .expect(201);
    const orgId = org.body.organization.id as string;
    const phone = '13900000035';
    const member = await request(server)
      .post(`/v1/admin/partner/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${admin}`)
      .send({
        name: 'E2E 消息健康管理师',
        phone,
        partnerRole: 'health_manager',
        password: 'Partner1234',
      })
      .expect(201);
    const patient = await consentAndToken();
    await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${patient}`)
      .send({
        purpose: 'partner_service',
        version: 'v1-draft',
        scope: { data: ['profile', 'contact', 'lifestyle'], recipients: ['partner'] },
      })
      .expect(201);
    await request(server)
      .post('/v1/admin/partner/assignments')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        patientId: 'pat-001',
        partnerOrgId: orgId,
        memberId: member.body.id,
        scopes: ['lifestyle', 'education', 'follow_up'],
      })
      .expect(201);
    await request(server)
      .put('/v1/me/baseline')
      .set('Authorization', `Bearer ${patient}`)
      .send({
        age: 75,
        contactPhone: '13800000006',
        heightCm: 172,
        weightKg: 65,
        waistCm: 85,
        sex: 'male',
        smokingStatus: 'never',
        alcoholUse: 'none',
        allergies: ['青霉素'],
        familyHistory: ['高血压'],
      })
      .expect(200);
    const memberToken = await login(phone);
    const partnerProfile = await request(server)
      .get('/v1/partner/me/patients/pat-001/profile')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(partnerProfile.body.name).toBe('张*');
    expect(partnerProfile.body.age).toBe(75);
    expect(partnerProfile.body.contactPhone).toBe('13800000006');
    expect(partnerProfile.body.heightCm).toBe(172);
    expect(partnerProfile.body.bmi).toBeCloseTo(22, 0);
    expect(partnerProfile.body.allergies).toContain('青霉素');
    const sent = await request(server)
      .post('/v1/partner/me/patients/pat-001/messages')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ body: '请继续注意低盐饮食，有不适及时联系医护。' })
      .expect(201);
    expect(sent.body.messages.some((item: { direction: string }) => item.direction === 'outbound')).toBe(true);

    const patientThread = await request(server)
      .get('/v1/me/partner-messages')
      .set('Authorization', `Bearer ${patient}`)
      .expect(200);
    expect(patientThread.body.available).toBe(true);
    expect(
      patientThread.body.messages.some(
        (item: { body: string }) =>
          item.body.includes('低盐饮食'),
      ),
    ).toBe(true);
    const inbound = patientThread.body.messages.find(
      (item: { direction: string }) => item.direction === 'inbound',
    );
    await request(server)
      .post(`/v1/notifications/${inbound.id}/read`)
      .set('Authorization', `Bearer ${patient}`)
      .expect(201);
    const receiptThread = await request(server)
      .get('/v1/partner/me/patients/pat-001/messages')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(
      receiptThread.body.messages.some(
        (item: { kind: string }) => item.kind === 'receipt',
      ),
    ).toBe(true);

    await request(server)
      .post('/v1/me/partner-messages')
      .set('Authorization', `Bearer ${patient}`)
      .send({ body: '收到，我会继续记录。' })
      .expect(201);
    const partnerThread = await request(server)
      .get('/v1/partner/me/patients/pat-001/messages')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(
      partnerThread.body.messages.some(
        (item: { direction: string; body: string }) =>
          item.direction === 'inbound' && item.body.includes('继续记录'),
      ),
    ).toBe(true);
    await store.updateStaffStatus(member.body.id, 'disabled');
  });

  it('shares family health data and encouragement between members', async () => {
    const owner = await consentAndToken();
    const application = await request(server)
      .post('/v1/me/family/application')
      .set('Authorization', `Bearer ${owner}`)
      .expect(201);
    expect(application.body.application.status).toBe('pending');

    const admin = await login('13900000000');
    const pending = await request(server)
      .get('/v1/admin/family-applications?status=pending')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const pendingApplication = pending.body.find(
      (item: { id: string }) =>
        item.id === application.body.application.id,
    );
    expect(pendingApplication).toBeTruthy();
    await request(server)
      .post(`/v1/admin/family-applications/${pendingApplication.id}/review`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ approve: true })
      .expect(201);

    const ownerFamily = await request(server)
      .get('/v1/me/family')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(ownerFamily.body.approved).toBe(true);

    const idNumber = '440106199001011234';
    const added = await request(server)
      .post('/v1/me/family/members')
      .set('Authorization', `Bearer ${owner}`)
      .send({
        name: '家属健康共享测试',
        idNumber,
        relationship: '配偶',
        sex: 'female',
        birthDate: '1990-01-01',
        managementCategories: ['hypertension'],
      })
      .expect(201);
    const member = added.body.members.find(
      (item: { relationship: string }) => item.relationship === '配偶',
    );
    expect(member).toBeTruthy();

    const memberLogin = await request(server)
      .post('/v1/auth/password/login')
      .send({ phone: idNumber, password: '12345678' })
      .expect(200);
    const memberToken = memberLogin.body.accessToken as string;
    await request(server)
      .post('/v1/me/consents')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        purpose: 'care',
        version: 'v1-draft',
        scope: { data: ['health'], recipients: ['care-team'] },
      })
      .expect(201);

    const taskCreated = await request(server)
      .post('/v1/me/family/tasks')
      .set('Authorization', `Bearer ${owner}`)
      .send({
        patientId: member.patientId,
        assignedToPatientId: ownerFamily.body.currentPatientId,
        type: 'accompany_visit',
        title: '陪同复诊',
        note: '周六上午',
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      })
      .expect(201);
    expect(taskCreated.body.status).toBe('pending');
    expect(taskCreated.body.typeLabel).toBe('陪诊');

    const openTasks = await request(server)
      .get('/v1/me/family/tasks')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      openTasks.body.tasks.some(
        (item: { id: string }) => item.id === taskCreated.body.id,
      ),
    ).toBe(true);
    await request(server)
      .patch(`/v1/me/family/tasks/${taskCreated.body.id}`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ status: 'completed' })
      .expect(200);
    const suggestions = await request(server)
      .get('/v1/me/family/tasks/suggestions?days=30')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(Array.isArray(suggestions.body.suggestions)).toBe(true);

    const completedTasks = await request(server)
      .get('/v1/me/family/tasks?status=completed')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      completedTasks.body.tasks.find(
        (item: { id: string }) => item.id === taskCreated.body.id,
      ).status,
    ).toBe('completed');

    const memberTask = await request(server)
      .post('/v1/me/family/tasks')
      .set('Authorization', `Bearer ${owner}`)
      .send({
        patientId: member.patientId,
        assignedToPatientId: member.patientId,
        type: 'remind_measurement',
        title: '提醒测量血压',
      })
      .expect(201);
    await request(server)
      .patch(`/v1/me/family/tasks/${memberTask.body.id}`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ status: 'completed' })
      .expect(200);
    const memberTaskAudit = await store.queryAudit({
      patientId: member.patientId,
      limit: 100,
    });
    expect(
      memberTaskAudit.items.some(
        (entry) =>
          entry.action === 'family.encourage' &&
          entry.reason === `care_task:${memberTask.body.id}`,
      ),
    ).toBe(true);
    const familyAfterTask = await request(server)
      .get('/v1/me/family')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      familyAfterTask.body.members.find(
        (item: { patientId: string }) => item.patientId === member.patientId,
      ).encouragementCount,
    ).toBeGreaterThanOrEqual(1);

    await request(server)
      .post('/v1/me/family/tasks')
      .set('Authorization', `Bearer ${owner}`)
      .send({
        patientId: member.patientId,
        assignedToPatientId: ownerFamily.body.currentPatientId,
        type: 'pick_up_medicine',
        title: '取药（已逾期测试）',
        dueAt: new Date(Date.now() - 86_400_000).toISOString(),
      })
      .expect(201);
    const taskWorker = app.get(FamilyCareTaskReminderWorker);
    const taskReminder = await taskWorker.run(new Date());
    expect(taskReminder.escalated).toBeGreaterThanOrEqual(1);
    const taskNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      taskNotifications.body.some(
        (item: { title: string }) => item.title === '照护任务已逾期',
      ),
    ).toBe(true);

    const proxyMeasurement = await request(server)
      .post(`/v1/me/family/members/${member.patientId}/measurements`)
      .set('Authorization', `Bearer ${owner}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        values: { systolic: 185, diastolic: 110, pulse: 88 },
      })
      .expect(201);
    expect(proxyMeasurement.body.measurement.source).toBe('family_proxy');
    expect(proxyMeasurement.body.evaluation.severity).toBe('S1');
    const memberMeasurements = await request(server)
      .get('/v1/me/measurements?type=blood_pressure')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(
      memberMeasurements.body.some(
        (item: { source: string }) => item.source === 'family_proxy',
      ),
    ).toBe(true);

    const memberFamily = await request(server)
      .get('/v1/me/family')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(memberFamily.body.approved).toBe(true);
    expect(memberFamily.body.canManage).toBe(false);
    expect(memberFamily.body.members.length).toBeGreaterThanOrEqual(2);

    await request(server)
      .patch('/v1/me/family/preferences')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ weeklyReportEnabled: false })
      .expect(200);
    const disabledWeekly = await request(server)
      .get('/v1/me/family')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(
      disabledWeekly.body.members.find(
        (item: { patientId: string }) => item.patientId === member.patientId,
      ).weeklyReportEnabled,
    ).toBe(false);
    await request(server)
      .patch('/v1/me/family/preferences')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ weeklyReportEnabled: true })
      .expect(200);

    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { systolic: 128, diastolic: 78, pulse: 70 },
      })
      .expect(201);

    const overview = await request(server)
      .get('/v1/me/family/overview')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    const shared = overview.body.members.find(
      (item: { patientId: string }) => item.patientId === member.patientId,
    );
    expect(shared.latestBp.systolic).toBe(128);
    expect(shared.latestOther).toBeTruthy();

    const timeline = await request(server)
      .get(`/v1/me/family/members/${member.patientId}/timeline?days=90`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(timeline.body.days).toBe(90);
    expect(timeline.body.bp.length).toBeGreaterThanOrEqual(1);

    const weekly = await request(server)
      .get('/v1/me/family/weekly-report')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(weekly.body.week.label).toBe('近 7 天');
    expect(weekly.body.summary.records).toBeGreaterThanOrEqual(1);
    expect(weekly.body.summary.tasksCompleted).toBeGreaterThanOrEqual(1);
    const weeklyMember = weekly.body.members.find(
      (item: { patientId: string }) => item.patientId === member.patientId,
    );
    expect(weeklyMember.bpCount).toBeGreaterThanOrEqual(1);

    await request(server)
      .patch('/v1/me/family/preferences')
      .set('Authorization', `Bearer ${owner}`)
      .send({ quietHoursEnabled: false })
      .expect(200);
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { hba1c: 7.1 },
      })
      .expect(201);
    const familyNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      familyNotifications.body.some(
        (item: { title: string }) => item.title === '家属健康提醒',
      ),
    ).toBe(true);
    const familyAlertCount = familyNotifications.body.filter(
      (item: { title: string }) => item.title === '家属健康提醒',
    ).length;
    const familyAlerts = await request(server)
      .get('/v1/me/family/alerts?days=7')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    const targetAlert = familyAlerts.body.alerts.find(
      (item: { patientId: string }) => item.patientId === member.patientId,
    );
    expect(targetAlert).toBeTruthy();
    expect(targetAlert.statusLabel).toBe('待家属跟进');
    await request(server)
      .post(`/v1/me/family/alerts/${targetAlert.id}/respond`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ action: 'contacted' })
      .expect(201);
    const afterResponse = await request(server)
      .get('/v1/me/family/alerts?days=7')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      afterResponse.body.alerts.find(
        (item: { id: string }) => item.id === targetAlert.id,
      ).statusLabel,
    ).toBe('已联系患者');
    const timelineLabs = await request(server)
      .get(`/v1/me/family/members/${member.patientId}/timeline?days=90`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(timelineLabs.body.labs.length).toBeGreaterThanOrEqual(1);

    await request(server)
      .patch('/v1/me/family/preferences')
      .set('Authorization', `Bearer ${owner}`)
      .send({
        quietHoursEnabled: true,
        quietStart: '22:00',
        quietEnd: '07:00',
      })
      .expect(200);
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { cPeptide: 3.6 },
      })
      .expect(201);
    const quietNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      quietNotifications.body.filter(
        (item: { title: string }) => item.title === '家属健康提醒',
      ).length,
    ).toBe(familyAlertCount);

    const digestWorker = app.get(FamilyAlertDigestWorker);
    const digest = await digestWorker.run(
      new Date('2026-12-01T00:00:00.000Z'),
    );
    expect(digest.delivered).toBeGreaterThanOrEqual(1);
    const digestNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      digestNotifications.body.some(
        (item: { title: string }) => item.title === '夜间健康提醒汇总',
      ),
    ).toBe(true);

    await request(server)
      .patch('/v1/me/family/preferences')
      .set('Authorization', `Bearer ${owner}`)
      .send({ quietHoursEnabled: false })
      .expect(200);
    await request(server)
      .post('/v1/me/measurements')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        type: 'other',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { totalCholesterol: 7.3 },
      })
      .expect(201);
    const loudNotifications = await request(server)
      .get('/v1/notifications')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(
      loudNotifications.body.filter(
        (item: { title: string }) => item.title === '家属健康提醒',
      ).length,
    ).toBeGreaterThan(familyAlertCount);

    await request(server)
      .post(`/v1/me/family/members/${member.patientId}/encourage`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(201);
    const after = await request(server)
      .get('/v1/me/family')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    const encouraged = after.body.members.find(
      (item: { patientId: string }) => item.patientId === member.patientId,
    );
    expect(encouraged.encouragementCount).toBeGreaterThanOrEqual(1);
    expect(encouraged.encouragementStreak).toBeGreaterThanOrEqual(1);

    const worker = app.get(FamilyWeeklyReportWorker);
    const workerResult = await worker.run(
      new Date('2026-12-07T00:00:00.000Z'),
    );
    expect(workerResult.notified).toBeGreaterThanOrEqual(2);

    await request(server)
      .patch('/v1/me/family/sharing')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ shareHealth: false })
      .expect(200);
    const hiddenOverview = await request(server)
      .get('/v1/me/family/overview')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    const hidden = hiddenOverview.body.members.find(
      (item: { patientId: string }) => item.patientId === member.patientId,
    );
    expect(hidden.shared).toBe(false);
    expect(hidden.latestBp).toBeNull();
    await request(server)
      .get(`/v1/me/family/members/${member.patientId}/timeline?days=90`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(403);
    await request(server)
      .post(`/v1/me/family/alerts/${targetAlert.id}/respond`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ action: 'follow_up' })
      .expect(403);
    await request(server)
      .post(`/v1/me/family/members/${member.patientId}/measurements`)
      .set('Authorization', `Bearer ${owner}`)
      .send({
        type: 'blood_pressure',
        measuredAt: new Date().toISOString(),
        values: { systolic: 130, diastolic: 80 },
      })
      .expect(403);

    await request(server)
      .patch('/v1/me/family/sharing')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ shareHealth: true })
      .expect(200);
    const visibleOverview = await request(server)
      .get('/v1/me/family/overview')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    const visible = visibleOverview.body.members.find(
      (item: { patientId: string }) => item.patientId === member.patientId,
    );
    expect(visible.shared).toBe(true);
    expect(visible.latestBp.systolic).toBe(128);
  });


});









