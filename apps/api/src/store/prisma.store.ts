import { Prisma, PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';
import { EXPORT_AUDIT_ACTIONS } from '../common/export-audit';
import { normalizeIdNumber } from '../common/id-number';
import {
  Alert,
  AlertEvent,
  AlertSeverity,
  AlertStatus,
  DataImportBatch,
  ExternalPatientIdentifier,
  PatientExportRequest,
  ExportJob,
  ImportJob,
  TaskQueueSnapshot,
  AuditEntry,
  DatabaseStats,
  AuditFilter,
  AuditPage,
  AppNotification,
  DocumentRecord,
  FollowUp,
  FollowUpPatientResponse,
  LabResultRecord,
  LifestyleRecord,
  ManagedOrganization,
  OrganizationFavorite,
  OrganizationRecentVisit,
  OrganizationProfile,
  OrganizationProfileChange,
  OrganizationProfileChangePayload,
  OrganizationOnCall,
  OrganizationBranding,
  TenantHoliday,
  OnCallTemplateShift,
  OrganizationOnCallTemplate,
  BreakGlassAccess,
  BreakGlassIncident,
  PatientCareAccess,
  PatientHandover,
  PatientInvite,
  PatientInvitePathwaySnapshot,
  ServicePackage,
  PatientServiceSubscription,
  PatientTransferRequest,
  CarePlan,
  CarePlanInput,
  Referral,
  ReferralSlot,
  LoginEvent,
  PartnerOrganization,
  PartnerServiceRequest,
  PartnerEngagement,
  PartnerSuggestion,
  PartnerFollowUpTask,
  FamilyManagementApplication,
  HealthActionCheckin,
  FamilyMember,
  FamilyAlertDeferral,
  FamilyCareTask,
  PartnerEscalation,
  ServiceAssignment,
  Measurement,
  Medication,
  MeasurementType,
  PatientBaseline,
  PatientTarget,
  Patient,
  PatientConsent,
  Role,
  SharingAgreement,
  IntegrationEvent,
  IntegrationApiKey,
  User,
} from './store.types';

const USER_PHONES: Record<string, string> = {
  'usr-pat-001': '13800000001',
  'usr-pat-002': '13800000002',
  'usr-gp-001': '13900000001',
  'usr-admin-001': '13900000002',
};

const USER_ROLES: Record<string, Role> = {
  'usr-pat-001': 'patient',
  'usr-pat-002': 'patient',
  'usr-gp-001': 'gp',
  'usr-admin-001': 'org_admin',
};

const DISEASE_CODES: Record<string, string> = {
  HTN: 'hypertension',
  T2DM: 'type_2_diabetes',
  CKD: 'chronic_kidney_disease',
};

/**
 * P2 Prisma/PostgreSQL backend.
 *
 * NOTE: phoneEnc/nameEnc are UTF-8 bytes in this P2 demo, not production
 * envelope encryption. Production must use KMS-backed field encryption.
 */
export class PrismaStore {
  private readonly prisma = new PrismaClient();
  private readonly tenantUuid: string;
  private readonly primaryOrgUuid: string;
  private readonly userExternalById = new Map<string, string>();
  private readonly orgExternalById = new Map<string, string>();
  private readonly patientExternalById = new Map<string, string>();
  private adminMfaPolicyReady?: Promise<void>;
  private sharingAgreementReady?: Promise<void>;
  private integrationOutboxReady?: Promise<void>;
  private integrationApiKeyReady?: Promise<void>;

  constructor(private readonly config: AppConfigService) {
    this.tenantUuid = uuidFromString(`tenant:${config.tenantId}`);
    const center = config.centers.find((c) => c.id === 'TH-CHC-01') ?? config.centers[0];
    if (!center) throw new Error('tenant config has no primary care center');
    this.primaryOrgUuid = uuidFromString(`org:${center.id as string}`);

    // Deterministic reverse map must exist before the first query; otherwise a
    // process restart would expose DB UUIDs instead of stable demo IDs.
    for (const externalId of Object.keys(USER_PHONES)) {
      this.userExternalById.set(uuidFromString(`user:${externalId}`), externalId);
    }
    for (const org of config.organizations) {
      this.orgExternalById.set(uuidFromString(`org:${org.id}`), org.id);
    }
  }

  async disconnect(): Promise<void> {
    await this.prisma.$disconnect();
  }

  async ensureConfigTenant(): Promise<void> {
    const tenant = this.config.tenant ?? {};
    await this.prisma.tenant.upsert({
      where: { id: this.tenantUuid },
      update: {
        name: tenant?.metadata?.name ?? '慢病协同管理平台',
        regionCode: tenant?.region?.regionCode ?? '440106',
        status: 'active',
      },
      create: {
        id: this.tenantUuid,
        name: tenant?.metadata?.name ?? '慢病协同管理平台',
        regionCode: tenant?.region?.regionCode ?? '440106',
        status: 'active',
      },
    });
  }

  async ensureConfigOrganizations(): Promise<void> {
    for (const organization of this.config.organizations) {
      await this.ensureOrganizationRecord(organization.id);
    }
  }

  async reset(): Promise<void> {
    await this.prisma.patientTarget.deleteMany();
    await this.prisma.auditLog.deleteMany();
    await this.prisma.alertEvent.deleteMany();
    await this.prisma.alert.deleteMany();
    await this.prisma.followUp.deleteMany();
    await this.prisma.document.deleteMany();
    await this.prisma.observation.deleteMany();
    await this.prisma.patientConsent.deleteMany();
    await this.prisma.notification.deleteMany();
    await this.prisma.loginEvent.deleteMany();
    await this.prisma.partnerServiceRequest.deleteMany();
    await this.prisma.partnerEngagement.deleteMany();
    await this.prisma.partnerEscalation.deleteMany();
    await this.prisma.serviceAssignment.deleteMany();
    await this.prisma.partnerOrganization.deleteMany();
    await this.prisma.lifestyleRecord.deleteMany();
    await this.prisma.careTask.deleteMany();
    await this.prisma.carePlan.deleteMany();
    await this.prisma.referralEvent.deleteMany();
    await this.prisma.referral.deleteMany();
    await this.prisma.patientBaseline.deleteMany();
    await this.prisma.medication.deleteMany();
    await this.prisma.condition.deleteMany();
    await this.prisma.patient.deleteMany();
    await this.prisma.providerProfile.deleteMany();
    await this.prisma.userRole.deleteMany();
    await this.prisma.user.deleteMany();
    await this.prisma.organization.deleteMany();
    await this.prisma.tenant.deleteMany();

    await this.prisma.tenant.create({
      data: {
        id: this.tenantUuid,
        name: '广州市天河区城市医疗集团',
        regionCode: '440106',
        status: 'active',
      },
    });

    const orgRows = this.config.organizations.map((org) => ({
      id: uuidFromString(`org:${org.id}`),
      tenantId: this.tenantUuid,
      adminParentId: org.adminParentId
        ? uuidFromString(`org:${org.adminParentId}`)
        : null,
      businessParentId: org.businessParentId
        ? uuidFromString(`org:${org.businessParentId}`)
        : null,
      type: org.type as any,
      adminLevel: (org.adminLevel ?? null) as any,
      businessLevel: (org.businessLevel ?? null) as any,
      name: org.name,
      regionCode: org.regionCode ?? '440106',
      isPlaceholder: Boolean(org.isPlaceholder),
      status: 'active' as any,
    }));
    for (const row of orgRows) {
      await this.prisma.organization.create({ data: row });
    }

    this.userExternalById.clear();
    for (const [externalId, phone] of Object.entries(USER_PHONES)) {
      const role = USER_ROLES[externalId];
      const name =
        role === 'patient' ? (externalId.endsWith('001') ? '张*' : '李*') : role === 'gp' ? '李医生' : '钱管理员';
      const userId = uuidFromString(`user:${externalId}`);
      this.userExternalById.set(userId, externalId);
      await this.prisma.user.create({
        data: {
          id: userId,
          tenantId: this.tenantUuid,
          phoneEnc: Buffer.from(phone, 'utf8'),
          phoneHash: sha256(phone),
          nameEnc: Buffer.from(name, 'utf8'),
          status: 'active',
        },
      });
      await this.prisma.userRole.create({
        data: {
          userId,
          roleCode: role as any,
          orgId: role === 'patient' ? null : this.primaryOrgUuid,
        },
      });
    }

    await this.prisma.providerProfile.create({
      data: {
        id: uuidFromString('provider:usr-gp-001'),
        userId: uuidFromString('user:usr-gp-001'),
        orgId: this.primaryOrgUuid,
        licenseNoEnc: Buffer.from('DEMO-LICENSE', 'utf8'),
        status: 'verified',
      },
    });

    await this.seedPatient('pat-001', '张*', '13800000001', 'usr-pat-001', false, [
      'HTN',
      'T2DM',
      'CKD',
    ]);
    await this.seedPatient('pat-002', '李*', '13800000002', 'usr-pat-002', true, ['HTN']);
  }

  private async seedPatient(
    externalId: string,
    name: string,
    phone: string,
    userExternalId: string,
    consent: boolean,
    conditionCodes: string[],
  ): Promise<void> {
    const patientUuid = uuidFromString(`patient:${externalId}`);
    const userUuid = uuidFromString(`user:${userExternalId}`);
    await this.prisma.patient.create({
      data: {
        id: patientUuid,
        tenantId: this.tenantUuid,
        userId: userUuid,
        mrn: externalId,
        nameEnc: Buffer.from(name, 'utf8'),
        nameHash: sha256(name),
        sex: 'unknown',
        birthDate: new Date('1970-01-01T00:00:00.000Z'),
        idHash: sha256(`id:${externalId}`),
        phoneEnc: Buffer.from(phone, 'utf8'),
        regionCode: '440106',
        primaryOrgId: this.primaryOrgUuid,
        status: consent ? 'active' : 'pending_consent',
      },
    });

    for (const code of conditionCodes) {
      await this.prisma.condition.create({
        data: {
          patientId: patientUuid,
          code,
          display: DISEASE_CODES[code] ?? code,
          status: 'active',
          source: 'clinician',
        },
      });
    }

    if (consent) {
      await this.prisma.patientConsent.create({
        data: {
          patientId: patientUuid,
          purpose: 'care',
          scopeJson: { data: ['health'], recipients: ['care-team'] },
          version: 'v1-draft',
          textHash: sha256('v1-draft'),
          grantedAt: new Date(),
        },
      });
    }
  }

  async findUserByPhone(phone: string): Promise<User | undefined> {
    const row = await this.prisma.user.findUnique({
      where: {
        tenantId_phoneHash: {
          tenantId: this.tenantUuid,
          phoneHash: sha256(phone),
        },
      },
      include: { roles: true, patient: { select: { mrn: true } } },
    });
    return row ? this.mapUser(row) : undefined;
  }

  async findUserByUsername(username: string): Promise<User | undefined> {
    const value = String(username ?? '').trim();
    if (!value) return undefined;
    const row = await this.prisma.user.findFirst({
      where: { tenantId: this.tenantUuid, username: value },
      include: { roles: true },
    });
    return row ? this.mapUser(row) : undefined;
  }

  async findUserByIdNumber(idNumber: string): Promise<User | undefined> {
    const normalized = normalizeIdNumber(idNumber);
    if (!normalized) return undefined;
    const row = await this.prisma.patient.findFirst({
      where: {
        tenantId: this.tenantUuid,
        idHash: createHash('sha256').update(normalized).digest('hex'),
      },
      select: { userId: true },
    });
    return row?.userId ? this.findUserById(row.userId) : undefined;
  }

  async findUserById(id: string): Promise<User | undefined> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      );
    const row = await this.prisma.user.findUnique({
      where: { id: isUuid ? id : uuidFromString(`user:${id}`) },
      include: { roles: true, patient: { select: { mrn: true } } },
    });
    return row ? this.mapUser(row) : undefined;
  }

  async listUsers(): Promise<User[]> {
    const rows = await this.prisma.user.findMany({
      where: { tenantId: this.tenantUuid },
      include: { roles: true, patient: { select: { mrn: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.mapUser(row));
  }

  async getPatientByUserId(userId: string): Promise<Patient | undefined> {
    const row = await this.prisma.patient.findUnique({
      where: { userId: this.userUuid(userId) },
      include: { conditions: true, consents: true },
    });
    return row ? this.mapPatient(row) : undefined;
  }

  async deleteOrphanPatientUser(userId: string): Promise<boolean> {
    const userUuid = this.userUuid(userId);
    const user = await this.prisma.user.findUnique({
      where: { id: userUuid },
      include: { roles: true },
    });
    if (
      !user ||
      user.passwordHash ||
      user.roles.some((role) => role.roleCode !== 'patient')
    ) {
      return false;
    }
    const patient = await this.prisma.patient.findUnique({
      where: { userId: userUuid },
    });
    if (patient) return false;
    try {
      await this.prisma.$transaction([
        this.prisma.userRole.deleteMany({ where: { userId: userUuid } }),
        this.prisma.user.delete({ where: { id: userUuid } }),
      ]);
      return true;
    } catch {
      return false;
    }
  }

  async getPatient(id: string): Promise<Patient | undefined> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      );
    const row = await this.prisma.patient.findFirst({
      where: {
        tenantId: this.tenantUuid,
        ...(isUuid ? { OR: [{ id }, { mrn: id }] } : { mrn: id }),
      },
      include: { conditions: true, consents: true },
    });
    return row ? this.mapPatient(row) : undefined;
  }

  async getPatientById(id: string): Promise<Patient | undefined> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return undefined;
    }
    const row = await this.prisma.patient.findFirst({
      where: { tenantId: this.tenantUuid, id },
      include: { conditions: true, consents: true },
    });
    return row ? this.mapPatient(row) : undefined;
  }

  async listPatients(): Promise<Patient[]> {
    const rows = await this.prisma.patient.findMany({
      where: { tenantId: this.tenantUuid },
      include: { conditions: true, consents: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.mapPatient(row));
  }

  async databaseStats(): Promise<DatabaseStats> {
    const [activity] = await this.prisma.$queryRawUnsafe<
      Array<{
        connections: bigint;
        active_connections: bigint;
        idle_connections: bigint;
        max_connections: string;
      }>
    >(`SELECT
        (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())::bigint AS connections,
        (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active')::bigint AS active_connections,
        (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle')::bigint AS idle_connections,
        current_setting('max_connections') AS max_connections`);
    const [database] = await this.prisma.$queryRawUnsafe<
      Array<{
        size_bytes: bigint;
        xact_commit: bigint;
        xact_rollback: bigint;
        blks_read: bigint;
        blks_hit: bigint;
      }>
    >(`SELECT
        pg_database_size(current_database())::bigint AS size_bytes,
        xact_commit::bigint AS xact_commit,
        xact_rollback::bigint AS xact_rollback,
        blks_read::bigint AS blks_read,
        blks_hit::bigint AS blks_hit
      FROM pg_stat_database
      WHERE datname = current_database()`);
    const read = Number(database?.blks_read ?? 0);
    const hit = Number(database?.blks_hit ?? 0);
    return {
      connections: Number(activity?.connections ?? 0),
      activeConnections: Number(activity?.active_connections ?? 0),
      idleConnections: Number(activity?.idle_connections ?? 0),
      maxConnections: Number(activity?.max_connections ?? 0),
      sizeBytes: Number(database?.size_bytes ?? 0),
      xactCommit: Number(database?.xact_commit ?? 0),
      xactRollback: Number(database?.xact_rollback ?? 0),
      cacheHitRate: read + hit > 0 ? hit / (read + hit) : null,
    };
  }

  async listOrganizationOnCall(
    organizationId?: string,
  ): Promise<OrganizationOnCall[]> {
    const rows = await this.prisma.organizationOnCall.findMany({
      where: {
        tenantId: this.tenantUuid,
        active: true,
        ...(organizationId ? { organizationId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.mapOrganizationOnCall(row));
  }

  async upsertOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): Promise<OrganizationOnCall> {
    const userId = this.userUuid(input.userId);
    const existing = await this.prisma.organizationOnCall.findFirst({
      where: {
        tenantId: this.tenantUuid,
        organizationId: input.organizationId,
        userId,
        active: true,
      },
    });
    const row = existing
      ? await this.prisma.organizationOnCall.update({
          where: { id: existing.id },
          data: {
            weekdays: input.weekdays ?? existing.weekdays,
            startMinute: input.startMinute ?? existing.startMinute,
            endMinute: input.endMinute ?? existing.endMinute,
          },
        })
      : await this.prisma.organizationOnCall.create({
          data: {
            tenantId: this.tenantUuid,
            organizationId: input.organizationId,
            userId,
            weekdays: input.weekdays ?? '1,2,3,4,5,6,7',
            startMinute: input.startMinute ?? 0,
            endMinute: input.endMinute ?? 1440,
            createdBy: this.userUuid(input.createdBy),
          },
        });
    return this.mapOrganizationOnCall(row);
  }

  async addOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): Promise<OrganizationOnCall> {
    const row = await this.prisma.organizationOnCall.create({
      data: {
        tenantId: this.tenantUuid,
        organizationId: input.organizationId,
        userId: this.userUuid(input.userId),
        weekdays: input.weekdays ?? '1,2,3,4,5,6,7',
        startMinute: input.startMinute ?? 0,
        endMinute: input.endMinute ?? 1440,
        createdBy: this.userUuid(input.createdBy),
      },
    });
    return this.mapOrganizationOnCall(row);
  }

  async getOrganizationBranding(
    organizationId: string,
  ): Promise<OrganizationBranding | undefined> {
    const row = await this.prisma.organizationBranding.findUnique({
      where: { organizationId },
    });
    return row ? this.mapOrganizationBranding(row) : undefined;
  }

  async setOrganizationBranding(input: {
    organizationId: string;
    logo: Buffer;
    mimeType: string;
    updatedBy: string;
  }): Promise<OrganizationBranding> {
    const row = await this.prisma.organizationBranding.upsert({
      where: { organizationId: input.organizationId },
      update: {
        logo: input.logo as unknown as Uint8Array<ArrayBuffer>,
        mimeType: input.mimeType,
        updatedBy: this.userUuid(input.updatedBy),
      },
      create: {
        tenantId: this.tenantUuid,
        organizationId: input.organizationId,
        logo: input.logo as unknown as Uint8Array<ArrayBuffer>,
        mimeType: input.mimeType,
        updatedBy: this.userUuid(input.updatedBy),
      },
    });
    return this.mapOrganizationBranding(row);
  }

  async deleteOrganizationBranding(
    organizationId: string,
  ): Promise<boolean> {
    const result = await this.prisma.organizationBranding.deleteMany({
      where: { organizationId, tenantId: this.tenantUuid },
    });
    return result.count > 0;
  }

  private mapOrganizationBranding(row: any): OrganizationBranding {
    return {
      organizationId: row.organizationId,
      logo: Buffer.from(row.logo),
      mimeType: row.mimeType,
      updatedBy: this.userExternalById.get(row.updatedBy) ?? row.updatedBy,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listTenantHolidays(
    from?: string,
    to?: string,
  ): Promise<TenantHoliday[]> {
    const rows = await this.prisma.tenantHoliday.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(from || to
          ? {
              date: {
                ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}),
                ...(to ? { lte: new Date(`${to}T00:00:00Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => this.mapTenantHoliday(row));
  }

  async addTenantHoliday(input: {
    date: string;
    name: string;
    kind: 'holiday' | 'workday';
    createdBy: string;
  }): Promise<TenantHoliday> {
    const row = await this.prisma.tenantHoliday.upsert({
      where: {
        tenantId_date: {
          tenantId: this.tenantUuid,
          date: new Date(`${input.date}T00:00:00Z`),
        },
      },
      update: { name: input.name, kind: input.kind },
      create: {
        tenantId: this.tenantUuid,
        date: new Date(`${input.date}T00:00:00Z`),
        name: input.name,
        kind: input.kind,
        createdBy: this.userUuid(input.createdBy),
      },
    });
    return this.mapTenantHoliday(row);
  }

  async deleteTenantHoliday(id: string): Promise<boolean> {
    const result = await this.prisma.tenantHoliday.deleteMany({
      where: { id, tenantId: this.tenantUuid },
    });
    return result.count > 0;
  }

  private mapTenantHoliday(row: any): TenantHoliday {
    return {
      id: row.id,
      date: row.date.toISOString().slice(0, 10),
      name: row.name,
      kind: row.kind === 'workday' ? 'workday' : 'holiday',
      createdBy: this.userExternalById.get(row.createdBy) ?? row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listOnCallTemplates(): Promise<OrganizationOnCallTemplate[]> {
    const rows = await this.prisma.organizationOnCallTemplate.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapOnCallTemplate(row));
  }

  async createOnCallTemplate(input: {
    name: string;
    shifts: OnCallTemplateShift[];
    createdBy: string;
  }): Promise<OrganizationOnCallTemplate> {
    const row = await this.prisma.organizationOnCallTemplate.create({
      data: {
        tenantId: this.tenantUuid,
        name: input.name,
        shiftsJson: input.shifts as unknown as Prisma.InputJsonValue,
        createdBy: this.userUuid(input.createdBy),
      },
    });
    return this.mapOnCallTemplate(row);
  }

  async updateOnCallTemplate(
    id: string,
    input: { name?: string; shifts?: OnCallTemplateShift[] },
  ): Promise<OrganizationOnCallTemplate | undefined> {
    const existing = await this.prisma.organizationOnCallTemplate.findFirst({
      where: { id, tenantId: this.tenantUuid },
    });
    if (!existing) return undefined;
    const row = await this.prisma.organizationOnCallTemplate.update({
      where: { id },
      data: {
        name: input.name ?? existing.name,
        shiftsJson:
          input.shifts !== undefined
            ? (input.shifts as unknown as Prisma.InputJsonValue)
            : (existing.shiftsJson as Prisma.InputJsonValue),
      },
    });
    return this.mapOnCallTemplate(row);
  }

  async deleteOnCallTemplate(id: string): Promise<boolean> {
    const result = await this.prisma.organizationOnCallTemplate.deleteMany({
      where: { id, tenantId: this.tenantUuid },
    });
    return result.count > 0;
  }

  private mapOnCallTemplate(row: any): OrganizationOnCallTemplate {
    const shifts = Array.isArray(row.shiftsJson)
      ? (row.shiftsJson as OnCallTemplateShift[])
      : [];
    return {
      id: row.id,
      name: row.name,
      shifts,
      createdBy: this.userExternalById.get(row.createdBy) ?? row.createdBy,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async updateOrganizationOnCall(
    id: string,
    input: {
      weekdays?: string;
      startMinute?: number;
      endMinute?: number;
      userId?: string;
    },
  ): Promise<OrganizationOnCall | undefined> {
    const existing = await this.prisma.organizationOnCall.findFirst({
      where: { id, tenantId: this.tenantUuid },
    });
    if (!existing) return undefined;
    const row = await this.prisma.organizationOnCall.update({
      where: { id },
      data: {
        weekdays: input.weekdays ?? existing.weekdays,
        startMinute: input.startMinute ?? existing.startMinute,
        endMinute: input.endMinute ?? existing.endMinute,
        userId: input.userId ? this.userUuid(input.userId) : existing.userId,
      },
    });
    return this.mapOrganizationOnCall(row);
  }

  async deleteOrganizationOnCall(id: string): Promise<boolean> {
    const result = await this.prisma.organizationOnCall.deleteMany({
      where: { id, tenantId: this.tenantUuid },
    });
    return result.count > 0;
  }

  private mapOrganizationOnCall(row: any): OrganizationOnCall {
    return {
      id: row.id,
      organizationId: row.organizationId,
      userId: this.userExternalById.get(row.userId) ?? row.userId,
      weekdays: row.weekdays,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
      active: row.active,
      createdBy: this.userExternalById.get(row.createdBy) ?? row.createdBy,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listPatientCareAccess(
    patientId?: string,
  ): Promise<PatientCareAccess[]> {
    const rows = await this.prisma.patientCareAccess.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(patientId
          ? { patientId: await this.patientUuid(patientId) }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPatientCareAccess(row));
  }

  async addPatientCareAccess(input: {
    patientId: string;
    organizationId: string;
    userId?: string;
    dataScopes?: string[];
    purpose?: string;
    expiresAt?: string;
    consentReceiptId?: string;
    consentExceptionReason?: string;
    grantedBy: string;
  }): Promise<PatientCareAccess> {
    const row = await this.prisma.patientCareAccess.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(input.patientId),
        organizationId: input.organizationId,
        userId: input.userId ? this.userUuid(input.userId) : null,
        dataScopes: input.dataScopes ?? ['all'],
        purpose: input.purpose ?? 'care',
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        consentReceiptId: input.consentReceiptId,
        consentExceptionReason: input.consentExceptionReason,
        grantedBy: this.userUuid(input.grantedBy),
      },
    });
    return this.mapPatientCareAccess(row);
  }

  async addBreakGlassAccess(input: {
    patientId: string;
    userId: string;
    organizationId?: string;
    reason: string;
    expiresAt: string;
  }): Promise<BreakGlassAccess> {
    const row = await this.prisma.breakGlassAccess.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(input.patientId),
        userId: this.userUuid(input.userId),
        organizationId: input.organizationId,
        reason: input.reason,
        expiresAt: new Date(input.expiresAt),
      },
    });
    return this.mapBreakGlassAccess(row);
  }

  async listBreakGlassAccess(
    patientId?: string,
  ): Promise<BreakGlassAccess[]> {
    const rows = await this.prisma.breakGlassAccess.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(patientId ? { patientId: await this.patientUuid(patientId) } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapBreakGlassAccess(row));
  }

  async revokeBreakGlassAccess(
    id: string,
  ): Promise<BreakGlassAccess | undefined> {
    const existing = await this.prisma.breakGlassAccess.findFirst({
      where: { id, tenantId: this.tenantUuid },
    });
    if (!existing) return undefined;
    const row = await this.prisma.breakGlassAccess.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return this.mapBreakGlassAccess(row);
  }

  async addBreakGlassIncident(input: {
    breakGlassAccessId: string;
    patientId: string;
    userId: string;
    organizationId?: string;
    riskLevel: 'high' | 'medium' | 'low';
    flags: string[];
    reason: string;
  }): Promise<BreakGlassIncident> {
    const row = await this.prisma.breakGlassIncident.create({
      data: {
        tenantId: this.tenantUuid,
        breakGlassAccessId: input.breakGlassAccessId,
        patientId: await this.patientUuid(input.patientId),
        userId: this.userUuid(input.userId),
        organizationId: input.organizationId,
        riskLevel: input.riskLevel,
        flags: input.flags,
        reason: input.reason,
      },
    });
    return this.mapBreakGlassIncident(row);
  }

  async listBreakGlassIncidents(filter?: {
    status?: string;
    risk?: string;
  }): Promise<BreakGlassIncident[]> {
    const rows = await this.prisma.breakGlassIncident.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.risk ? { riskLevel: filter.risk } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapBreakGlassIncident(row));
  }

  async updateBreakGlassIncident(
    id: string,
    patch: Partial<
      Pick<
        BreakGlassIncident,
        | 'status'
        | 'acknowledgedAt'
        | 'acknowledgedBy'
        | 'resolvedAt'
        | 'resolvedBy'
        | 'resolutionNote'
        | 'escalatedAt'
        | 'escalationLevel'
      >
    >,
  ): Promise<BreakGlassIncident | undefined> {
    const existing = await this.prisma.breakGlassIncident.findFirst({
      where: { id, tenantId: this.tenantUuid },
    });
    if (!existing) return undefined;
    const row = await this.prisma.breakGlassIncident.update({
      where: { id },
      data: {
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.acknowledgedAt
          ? { acknowledgedAt: new Date(patch.acknowledgedAt) }
          : {}),
        ...(patch.acknowledgedBy
          ? { acknowledgedBy: this.userUuid(patch.acknowledgedBy) }
          : {}),
        ...(patch.resolvedAt
          ? { resolvedAt: new Date(patch.resolvedAt) }
          : {}),
        ...(patch.resolvedBy
          ? { resolvedBy: this.userUuid(patch.resolvedBy) }
          : {}),
        ...(patch.resolutionNote
          ? { resolutionNote: patch.resolutionNote }
          : {}),
        ...(patch.escalatedAt
          ? { escalatedAt: new Date(patch.escalatedAt) }
          : {}),
        ...(patch.escalationLevel !== undefined
          ? { escalationLevel: patch.escalationLevel }
          : {}),
      },
    });
    return this.mapBreakGlassIncident(row);
  }

  private mapBreakGlassIncident(row: any): BreakGlassIncident {
    return {
      id: row.id,
      breakGlassAccessId: row.breakGlassAccessId,
      patientId: this.patientExternal(row.patientId),
      userId: this.userExternalById.get(row.userId) ?? row.userId,
      organizationId: row.organizationId ?? undefined,
      riskLevel: row.riskLevel,
      flags: row.flags ?? [],
      reason: row.reason,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      acknowledgedAt: row.acknowledgedAt?.toISOString(),
      acknowledgedBy: row.acknowledgedBy
        ? this.userExternalById.get(row.acknowledgedBy) ?? row.acknowledgedBy
        : undefined,
      resolvedAt: row.resolvedAt?.toISOString(),
      resolvedBy: row.resolvedBy
        ? this.userExternalById.get(row.resolvedBy) ?? row.resolvedBy
        : undefined,
      resolutionNote: row.resolutionNote ?? undefined,
      escalatedAt: row.escalatedAt?.toISOString(),
      escalationLevel: row.escalationLevel ?? 0,
    };
  }

  private mapBreakGlassAccess(row: any): BreakGlassAccess {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      userId: this.userExternalById.get(row.userId) ?? row.userId,
      organizationId: row.organizationId ?? undefined,
      reason: row.reason,
      startsAt: row.startsAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async revokePatientCareAccess(
    id: string,
  ): Promise<PatientCareAccess | undefined> {
    const existing = await this.prisma.patientCareAccess.findFirst({
      where: { id, tenantId: this.tenantUuid },
    });
    if (!existing) return undefined;
    const row = await this.prisma.patientCareAccess.update({
      where: { id },
      data: { status: 'revoked', revokedAt: new Date() },
    });
    return this.mapPatientCareAccess(row);
  }

  async updatePatientAffiliation(
    patientId: string,
    residentOrgId?: string,
    managingOrgId?: string,
  ): Promise<Patient | undefined> {
    const id = await this.patientUuid(patientId);
    const row = await this.prisma.patient.update({
      where: { id },
      data: {
        ...(residentOrgId !== undefined
          ? { residentOrgId: residentOrgId || null }
          : {}),
        ...(managingOrgId !== undefined
          ? { organizationId: managingOrgId || null }
          : {}),
      },
      include: { conditions: true, consents: true },
    });
    return this.mapPatient(row);
  }

  private mapPatientCareAccess(row: any): PatientCareAccess {
    return {
      id: row.id,
      patientId: row.patientId,
      organizationId: row.organizationId,
      userId: row.userId
        ? this.userExternalById.get(row.userId) ?? row.userId
        : undefined,
      role: row.role,
      status: row.status,
      dataScopes: row.dataScopes ?? [],
      purpose: row.purpose ?? 'care',
      expiresAt: row.expiresAt?.toISOString(),
      consentReceiptId: row.consentReceiptId ?? undefined,
      consentExceptionReason: row.consentExceptionReason ?? undefined,
      grantedBy: this.userExternalById.get(row.grantedBy) ?? row.grantedBy,
      createdAt: row.createdAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString(),
    };
  }

  async listPatientHandovers(patientId?: string): Promise<PatientHandover[]> {
    const rows = patientId
      ? await this.prisma.$queryRaw<any[]>`
          SELECT * FROM patient_handovers
          WHERE patient_id = ${await this.patientUuid(patientId)}::uuid
          ORDER BY created_at DESC
        `
      : await this.prisma.$queryRaw<any[]>`
          SELECT * FROM patient_handovers
          ORDER BY created_at DESC
        `;
    await Promise.all([this.listUsers(), this.listPatients()]);
    return rows.map((row) => this.mapPatientHandover(row));
  }

  async createPatientHandover(input: {
    patientId: string;
    fromUserId: string;
    toUserId: string;
    reason?: string;
    summary?: string;
  }): Promise<PatientHandover> {
    const id = randomUUID();
    const now = new Date();
    await this.prisma.$executeRaw`
      INSERT INTO patient_handovers
        (id, patient_id, from_clinician_id, to_clinician_id, status, reason, summary, created_at)
      VALUES
        (${id}::uuid, ${await this.patientUuid(input.patientId)}::uuid,
         ${this.userUuid(input.fromUserId)}::uuid,
         ${this.userUuid(input.toUserId)}::uuid,
         'pending', ${input.reason ?? null}, ${input.summary ?? null}, ${now})
    `;
    return {
      id,
      patientId: input.patientId,
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      status: 'pending',
      reason: input.reason,
      summary: input.summary,
      createdAt: now.toISOString(),
    };
  }

  async updatePatientHandover(
    id: string,
    patch: Partial<
      Pick<
        PatientHandover,
        'status' | 'acceptedAt' | 'rejectedAt' | 'cancelledAt'
      >
    >,
  ): Promise<PatientHandover | undefined> {
    const rows = await this.prisma.$queryRaw<any[]>`
      UPDATE patient_handovers
      SET status = ${patch.status ?? 'pending'},
          accepted_at = ${patch.acceptedAt ? new Date(patch.acceptedAt) : null},
          rejected_at = ${patch.rejectedAt ? new Date(patch.rejectedAt) : null},
          cancelled_at = ${patch.cancelledAt ? new Date(patch.cancelledAt) : null}
      WHERE id = ${id}::uuid
      RETURNING *
    `;
    return rows[0] ? this.mapPatientHandover(rows[0]) : undefined;
  }

  private mapPatientHandover(row: any): PatientHandover {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patient_id),
      fromUserId:
        this.userExternalById.get(row.from_clinician_id) ??
        row.from_clinician_id,
      toUserId:
        this.userExternalById.get(row.to_clinician_id) ?? row.to_clinician_id,
      status: row.status,
      reason: row.reason ?? undefined,
      summary: row.summary ?? undefined,
      createdAt: row.created_at.toISOString(),
      acceptedAt: row.accepted_at?.toISOString(),
      rejectedAt: row.rejected_at?.toISOString(),
      cancelledAt: row.cancelled_at?.toISOString(),
    };
  }

  async getPatientIdHash(patientId: string): Promise<string | undefined> {
    const id = await this.patientUuid(patientId);
    const row = await this.prisma.patient.findUnique({
      where: { id },
      select: { idHash: true },
    });
    return row?.idHash ?? undefined;
  }

  async findPatientByIdHash(idHash: string): Promise<Patient | undefined> {
    const row = await this.prisma.patient.findFirst({
      where: { tenantId: this.tenantUuid, idHash },
      include: { conditions: true, consents: true },
    });
    return row ? this.mapPatient(row) : undefined;
  }

  async addPatientCondition(
    patientId: string,
    code: string,
    display: string,
    onsetDate?: string,
    source = 'clinician',
  ): Promise<Patient | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const existing = await this.prisma.condition.findFirst({
      where: { patientId: patientUuid, code, status: 'active' },
    });
    if (existing) {
      const row = await this.prisma.patient.findUnique({
        where: { id: patientUuid },
        include: { conditions: true, consents: true },
      });
      return row ? this.mapPatient(row) : undefined;
    }
    await this.prisma.condition.create({
      data: {
        patientId: patientUuid,
        code,
        display,
        onsetDate: onsetDate ? new Date(onsetDate) : null,
        status: 'active',
        source,
      },
    });
    const row = await this.prisma.patient.findUnique({
      where: { id: patientUuid },
      include: { conditions: true, consents: true },
    });
    return row ? this.mapPatient(row) : undefined;
  }

  async updatePatientBasicInfo(
    patientId: string,
    input: {
      name?: string;
      phone?: string;
      sex?: string;
      birthDate?: string;
      organizationId?: string;
      idHash?: string;
    },
  ): Promise<Patient | undefined> {
    const id = await this.patientUuid(patientId);
    const existing = await this.prisma.patient.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const patientData: Record<string, unknown> = {};
    const userData: Record<string, unknown> = {};
    if (input.idHash !== undefined) patientData.idHash = input.idHash;
    if (input.name?.trim()) {
      const name = input.name.trim();
      patientData.nameEnc = Buffer.from(name, 'utf8');
      patientData.nameHash = sha256(name);
      userData.nameEnc = Buffer.from(name, 'utf8');
    }
    if (input.phone) {
      userData.phoneEnc = Buffer.from(input.phone, 'utf8');
      userData.phoneHash = sha256(input.phone);
      userData.tokenVersion = { increment: 1 };
    }
    if (input.sex) patientData.sex = input.sex;
    if (input.birthDate) {
      patientData.birthDate = new Date(`${input.birthDate}T00:00:00.000Z`);
    }
    if (input.organizationId) {
      patientData.organizationId = input.organizationId;
      patientData.residentOrgId = input.organizationId;
      userData.organizationId = input.organizationId;
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.patient.update({
        where: { id },
        data: patientData,
        include: { conditions: true, consents: true },
      });
      if (existing.userId) {
        await tx.user.update({ where: { id: existing.userId }, data: userData });
      }
      const baselineData: Record<string, unknown> = {};
      if (input.sex) baselineData.sex = input.sex;
      if (input.phone) baselineData.contactPhone = input.phone;
      if (input.birthDate) {
        const birth = new Date(`${input.birthDate}T00:00:00.000Z`);
        const now = new Date();
        let age = now.getUTCFullYear() - birth.getUTCFullYear();
        if (
          now.getUTCMonth() < birth.getUTCMonth() ||
          (now.getUTCMonth() === birth.getUTCMonth() &&
            now.getUTCDate() < birth.getUTCDate())
        ) {
          age -= 1;
        }
        baselineData.age = Math.max(0, age);
      }
      if (Object.keys(baselineData).length) {
        await tx.patientBaseline.updateMany({
          where: { patientId: id },
          data: baselineData,
        });
      }
      return updated;
    });
    return this.mapPatient(row);
  }

  async updatePatientOrganization(
    patientId: string,
    organizationId?: string,
  ): Promise<Patient | undefined> {
    const id = await this.patientUuid(patientId);
    const row = await this.prisma.patient.update({
      where: { id },
      data: { organizationId: organizationId ?? null },
      include: { conditions: true, consents: true },
    });
    return this.mapPatient(row);
  }

  async listConsents(patientId: string): Promise<PatientConsent[]> {
    const row = await this.patientUuid(patientId);
    const rows = await this.prisma.patientConsent.findMany({
      where: { patientId: row },
      orderBy: { grantedAt: 'asc' },
    });
    return rows.map((c) => this.mapConsent(c));
  }

  async grantConsent(
    patientId: string,
    purpose: string,
    version: string,
    scope: Record<string, unknown>,
    options?: {
      recipientOrgId?: string;
      recipientUserId?: string;
      dataScopes?: string[];
      expiresAt?: string;
    },
  ): Promise<PatientConsent> {
    const patientUuid = await this.patientUuid(patientId);
    const existing = await this.prisma.patientConsent.findFirst({
      where: {
        patientId: patientUuid,
        purpose: purpose as any,
        revokedAt: null,
        recipientOrgId: options?.recipientOrgId ?? null,
      },
    });
    if (existing) {
      const updated = await this.prisma.patientConsent.update({
        where: { id: existing.id },
        data: {
          version,
          scopeJson: scope as any,
          recipientUserId: options?.recipientUserId
            ? this.userUuid(options.recipientUserId)
            : null,
          dataScopes: options?.dataScopes ?? ['all'],
          expiresAt: options?.expiresAt
            ? new Date(options.expiresAt)
            : null,
        },
      });
      return this.mapConsent(updated);
    }
    const created = await this.prisma.patientConsent.create({
      data: {
        patientId: patientUuid,
        purpose: purpose as any,
        version,
        scopeJson: scope as any,
        textHash: sha256(version),
        recipientOrgId: options?.recipientOrgId,
        recipientUserId: options?.recipientUserId
          ? this.userUuid(options.recipientUserId)
          : null,
        dataScopes: options?.dataScopes ?? ['all'],
        expiresAt: options?.expiresAt ? new Date(options.expiresAt) : null,
        grantedAt: new Date(),
      },
    });
    return this.mapConsent(created);
  }

  async revokeConsent(
    patientId: string,
    purpose: string,
  ): Promise<PatientConsent | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const existing = await this.prisma.patientConsent.findFirst({
      where: { patientId: patientUuid, purpose: purpose as any, revokedAt: null },
    });
    if (!existing) return undefined;
    const updated = await this.prisma.patientConsent.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    return this.mapConsent(updated);
  }

  async revokeConsentById(
    patientId: string,
    id: string,
  ): Promise<PatientConsent | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const existing = await this.prisma.patientConsent.findFirst({
      where: { id, patientId: patientUuid },
    });
    if (!existing) return undefined;
    const updated = await this.prisma.patientConsent.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return this.mapConsent(updated);
  }

  async revokeCareAccessByConsent(consentReceiptId: string): Promise<number> {
    const result = await this.prisma.patientCareAccess.updateMany({
      where: {
        tenantId: this.tenantUuid,
        consentReceiptId,
        status: 'active',
      },
      data: { status: 'revoked', revokedAt: new Date() },
    });
    return result.count;
  }

  async hasConsent(patientId: string, purpose = 'care'): Promise<boolean> {
    const patientUuid = await this.patientUuid(patientId);
    const count = await this.prisma.patientConsent.count({
      where: { patientId: patientUuid, purpose: purpose as any, revokedAt: null },
    });
    return count > 0;
  }

  async addMeasurement(
    input: Omit<Measurement, 'id' | 'createdAt'>,
  ): Promise<Measurement> {
    const patientUuid = await this.patientUuid(input.patientId);
    const created = await this.prisma.observation.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: patientUuid,
        type: input.type as any,
        code: input.type,
        valueNum: this.primaryValue(input),
        unit: input.unit ?? null,
        rawValue: {
          values: input.values,
          context: input.context ?? {},
          unit: input.unit ?? null,
          evaluation: input.evaluation,
          clientRequestId: input.clientRequestId ?? null,
        } as any,
        measuredAt: new Date(input.measuredAt),
        timezone: this.config.timezone,
        source: input.source as any,
        quality: 'valid',
        flag: this.flagFor(input.evaluation),
      },
    });
    return this.mapObservation(created);
  }

  async findMeasurementByClientRequestId(
    patientId: string,
    clientRequestId?: string,
  ): Promise<Measurement | undefined> {
    if (!clientRequestId) return undefined;
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.observation.findMany({
      where: { patientId: patientUuid },
      orderBy: { measuredAt: 'desc' },
    });
    const row = rows.find(
      (r) => (r.rawValue as any)?.clientRequestId === clientRequestId,
    );
    return row ? this.mapObservation(row) : undefined;
  }

  async listMeasurements(
    patientId: string,
    type?: MeasurementType,
    limit?: number,
  ): Promise<Measurement[]> {
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.observation.findMany({
      where: {
        patientId: patientUuid,
        ...(type ? { type: type as any } : {}),
      },
      orderBy: { measuredAt: 'desc' },
      ...(limit ? { take: Math.max(1, limit) } : {}),
    });
    return rows.map((row) => this.mapObservation(row));
  }

  async pageMeasurements(
    patientId: string,
    query: {
      type?: MeasurementType;
      from?: string;
      to?: string;
      medicationState?: string;
      timing?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<{ items: Measurement[]; total: number }> {
    const patientUuid = await this.patientUuid(patientId);
    const where: any = {
      patientId: patientUuid,
      ...(query.type ? { type: query.type as any } : {}),
      ...(query.from || query.to
        ? {
            measuredAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to
                ? {
                    lte: new Date(
                      query.to.length === 10
                        ? `${query.to}T23:59:59.999`
                        : query.to,
                    ),
                  }
                : {}),
            },
          }
        : {}),
    };
    const contextFilter = (
      path: string[],
      value?: string,
    ) => {
      if (!value) return;
      where.OR = [
        {
          rawValue: {
            path,
            equals: value,
          },
        },
      ];
    };
    if (query.type === 'blood_pressure') {
      contextFilter(
        ['context', 'bpMedicationState'],
        query.medicationState,
      );
    }
    if (query.type === 'glucose') {
      contextFilter(['context', 'glucoseTiming'], query.timing);
    }
    const [rows, total] = await Promise.all([
      this.prisma.observation.findMany({
        where,
        orderBy: { measuredAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.observation.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.mapObservation(row)),
      total,
    };
  }

  async createAlert(
    input: Omit<Alert, 'id' | 'createdAt' | 'status'> & { status?: AlertStatus },
  ): Promise<Alert> {
    const patientUuid = await this.patientUuid(input.patientId);
    const created = await this.prisma.alert.create({
      data: {
        patientId: patientUuid,
        severity: input.severity as any,
        ruleId: input.ruleId,
        ruleVersion: input.ruleVersion,
        triggerJson: {
          ...input.trigger,
          message: input.message,
          assignedTo: input.assignedTo ?? null,
        } as any,
        dedupKey: sha256(`${input.patientId}:${input.ruleId}:${randomUUID()}`),
        status: (input.status ?? 'open') as any,
        slaDueAt: new Date(input.slaDueAt),
      },
    });
    return this.mapAlert(created);
  }

  async listAlerts(filter?: {
    status?: AlertStatus;
    severity?: AlertSeverity;
    includeArchived?: boolean;
    archivedOnly?: boolean;
  }): Promise<Alert[]> {
    const rows = await this.prisma.alert.findMany({
      where: {
        patient: { tenantId: this.tenantUuid },
        ...(filter?.archivedOnly
          ? { archivedAt: { not: null } }
          : filter?.includeArchived
            ? {}
            : { archivedAt: null }),
        ...(filter?.status ? { status: filter.status as any } : {}),
        ...(filter?.severity ? { severity: filter.severity as any } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapAlert(row));
  }

  async archiveAlerts(ids: string[], testData: boolean): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.prisma.alert.updateMany({
      where: { id: { in: ids }, archivedAt: null },
      data: { archivedAt: new Date(), testData },
    });
    return result.count;
  }

  async unarchiveAlerts(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.prisma.alert.updateMany({
      where: { id: { in: ids }, archivedAt: { not: null } },
      data: { archivedAt: null, testData: false },
    });
    return result.count;
  }

  async getAlert(id: string): Promise<Alert | undefined> {
    const row = await this.prisma.alert.findUnique({ where: { id } });
    return row ? this.mapAlert(row) : undefined;
  }

  async acknowledgeAlert(id: string, userId: string): Promise<Alert | undefined> {
    const row = await this.prisma.alert.findUnique({ where: { id } });
    if (!row || row.status !== 'open') return undefined;
    const updated = await this.prisma.alert.update({
      where: { id },
      data: {
        status: 'acknowledged',
        assignedTo: uuidFromString(`user:${userId}`),
        acknowledgedAt: new Date(),
      },
    });
    return this.mapAlert(updated);
  }

  async assignAlert(id: string, userId: string): Promise<Alert | undefined> {
    const row = await this.prisma.alert.findUnique({ where: { id } });
    if (!row || row.status === 'closed') return undefined;
    const updated = await this.prisma.alert.update({
      where: { id },
      data: { assignedTo: uuidFromString(`user:${userId}`) },
    });
    return this.mapAlert(updated);
  }

  async snoozeAlert(
    id: string,
    userId: string,
    snoozedUntil: string,
    reason: string,
  ): Promise<Alert | undefined> {
    const row = await this.prisma.alert.findUnique({ where: { id } });
    if (!row || row.status === 'closed') return undefined;
    const updated = await this.prisma.alert.update({
      where: { id },
      data: {
        snoozedUntil: new Date(snoozedUntil),
        snoozeReason: reason,
        assignedTo: row.assignedTo ?? uuidFromString(`user:${userId}`),
      },
    });
    return this.mapAlert(updated);
  }

  async unsnoozeAlert(
    id: string,
    userId: string,
  ): Promise<Alert | undefined> {
    const row = await this.prisma.alert.findUnique({ where: { id } });
    if (!row || row.status === 'closed') return undefined;
    const updated = await this.prisma.alert.update({
      where: { id },
      data: {
        snoozedUntil: null,
        snoozeReason: null,
        assignedTo: row.assignedTo ?? uuidFromString(`user:${userId}`),
      },
    });
    return this.mapAlert(updated);
  }

  async closeAlert(
    id: string,
    userId: string,
    disposition: string,
    note: string,
  ): Promise<Alert | undefined> {
    const row = await this.prisma.alert.findUnique({ where: { id } });
    if (!row || row.status === 'closed') return undefined;
    const updated = await this.prisma.alert.update({
      where: { id },
      data: {
        status: 'closed',
        assignedTo: row.assignedTo ?? uuidFromString(`user:${userId}`),
        closedBy: uuidFromString(`user:${userId}`),
        closedAt: new Date(),
        disposition: disposition as any,
        closeNote: note,
      },
    });
    return this.mapAlert(updated);
  }

  async addAudit(input: Omit<AuditEntry, 'id' | 'occurredAt'>): Promise<AuditEntry> {
    const action = auditAction(input.action);
    const requestId = randomUUID();
    const created = await this.prisma.auditLog.create({
      data: {
        tenantId: this.tenantUuid,
        actorId: uuidFromString(`user:${input.actorId}`),
        actorRole: input.actorRole,
        action: action as any,
        resourceType: input.action.includes('.') ? input.action : input.resourceType,
        resourceId: input.resourceId
          ? input.resourceId.startsWith('usr-')
            ? uuidFromString(`user:${input.resourceId}`)
            : input.resourceId
          : null,
        patientId: input.patientId ? await this.patientUuid(input.patientId) : null,
        purpose: (input.purpose === 'admin' ? 'admin' : input.purpose) as any,
        reason: input.reason,
        requestId,
        result: input.result as any,
        hashPrev: null,
        hash: sha256(JSON.stringify({ ...input, requestId })),
      },
    });
    return this.mapAudit(created);
  }

  async listAudit(limit = 100): Promise<AuditEntry[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { occurredAt: 'desc' },
      take: limit,
    });
    return rows.map((row) => this.mapAudit(row));
  }

  async queryAudit(filter: AuditFilter): Promise<AuditPage> {
    const where: any = { tenantId: this.tenantUuid };
    if (filter.action) where.action = filter.action;
    if (filter.actorId) {
      where.actorId = /^[0-9a-f-]{36}$/i.test(filter.actorId)
        ? filter.actorId
        : uuidFromString(`user:${filter.actorId}`);
    }
    if (filter.patientId) {
      where.patientId = await this.patientUuid(filter.patientId);
    }
    if (filter.format) {
      where.reason = {
        contains: `"format":"${filter.format}"`,
        mode: 'insensitive',
      };
    }
    if (filter.exportOnly) {
      where.resourceType = { in: [...EXPORT_AUDIT_ACTIONS] };
    }
    if (filter.resourceType) where.resourceType = filter.resourceType;
    if (filter.from || filter.to) {
      where.occurredAt = {
        ...(filter.from ? { gte: new Date(filter.from) } : {}),
        ...(filter.to ? { lte: new Date(filter.to) } : {}),
      };
    }
    if (filter.q) {
      // AuditLog.action is an enum; free-text search is limited to the
      // resource type string. Exact action filters should use ?action=.
      where.OR = [
        { resourceType: { contains: filter.q, mode: 'insensitive' } },
      ];
    }
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const offset = Math.max(filter.offset ?? 0, 0);
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items: rows.map((row) => this.mapAudit(row)), total };
  }

  async addAlertEvent(input: Omit<AlertEvent, 'id' | 'createdAt'>): Promise<AlertEvent> {
    const created = await this.prisma.alertEvent.create({
      data: {
        alertId: input.alertId,
        action: input.action,
        actorId: input.actorId ? uuidFromString(`user:${input.actorId}`) : null,
        note: input.note ?? null,
      },
    });
    return this.mapAlertEvent(created);
  }

  async listAlertEvents(alertId: string): Promise<AlertEvent[]> {
    const rows = await this.prisma.alertEvent.findMany({
      where: { alertId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.mapAlertEvent(row));
  }

  async getBaseline(
    patientId: string,
  ): Promise<PatientBaseline | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const row = await this.prisma.patientBaseline.findUnique({
      where: { patientId: patientUuid },
    });
    return row ? this.mapBaseline(row) : undefined;
  }

  async upsertBaseline(
    input: Omit<PatientBaseline, 'updatedAt'>,
  ): Promise<PatientBaseline> {
    const patientUuid = await this.patientUuid(input.patientId);
    const row = await this.prisma.patientBaseline.upsert({
      where: { patientId: patientUuid },
      create: {
        patientId: patientUuid,
        age: input.age ?? null,
        contactPhone: input.contactPhone ?? null,
        currentAddress: input.currentAddress ?? null,
        heightCm: input.heightCm ?? null,
        weightKg: input.weightKg ?? null,
        waistCm: input.waistCm ?? null,
        sex: input.sex ?? null,
        smokingStatus: input.smokingStatus ?? null,
        alcoholUse: input.alcoholUse ?? null,
        allergiesJson: input.allergies,
        familyHistoryJson: input.familyHistory,
        characteristicsJson: input.characteristics,
        managementCategoriesJson: input.managementCategories,
      },
      update: {
        age: input.age ?? null,
        contactPhone: input.contactPhone ?? null,
        currentAddress: input.currentAddress ?? null,
        heightCm: input.heightCm ?? null,
        weightKg: input.weightKg ?? null,
        waistCm: input.waistCm ?? null,
        sex: input.sex ?? null,
        smokingStatus: input.smokingStatus ?? null,
        alcoholUse: input.alcoholUse ?? null,
        allergiesJson: input.allergies,
        familyHistoryJson: input.familyHistory,
        characteristicsJson: input.characteristics,
        managementCategoriesJson: input.managementCategories,
      },
    });
    if (
      input.sex &&
      ['male', 'female', 'other', 'unknown'].includes(input.sex)
    ) {
      await this.prisma.patient.update({
        where: { id: patientUuid },
        data: { sex: input.sex as 'male' | 'female' | 'other' | 'unknown' },
      });
    }
    return this.mapBaseline(row);
  }

  async getPatientTargets(
    patientId: string,
  ): Promise<PatientTarget | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const row = await this.prisma.patientTarget.findUnique({
      where: { patientId: patientUuid },
    });
    return row ? this.mapPatientTarget(row) : undefined;
  }

  async upsertPatientTargets(input: {
    patientId: string;
    ldlTarget?: number;
    uricAcidTarget?: number;
    note?: string;
    updatedBy: string;
  }): Promise<PatientTarget> {
    const patientUuid = await this.patientUuid(input.patientId);
    const current = await this.prisma.patientTarget.findUnique({
      where: { patientId: patientUuid },
    });
    const row = await this.prisma.patientTarget.upsert({
      where: { patientId: patientUuid },
      create: {
        patientId: patientUuid,
        ldlTarget: input.ldlTarget ?? null,
        uricAcidTarget: input.uricAcidTarget ?? null,
        note: input.note ?? null,
        updatedBy: uuidFromString(`user:${input.updatedBy}`),
      },
      update: {
        ldlTarget:
          input.ldlTarget !== undefined
            ? input.ldlTarget
            : (current?.ldlTarget ?? null),
        uricAcidTarget:
          input.uricAcidTarget !== undefined
            ? input.uricAcidTarget
            : (current?.uricAcidTarget ?? null),
        note: input.note !== undefined ? input.note : (current?.note ?? null),
        updatedBy: uuidFromString(`user:${input.updatedBy}`),
      },
    });
    return this.mapPatientTarget(row);
  }

  async clearPatientTargets(patientId: string): Promise<void> {
    const patientUuid = await this.patientUuid(patientId);
    await this.prisma.patientTarget.deleteMany({
      where: { patientId: patientUuid },
    });
  }

  private mapPatientTarget(row: any): PatientTarget {
    return {
      patientId: this.patientExternal(row.patientId),
      ldlTarget: row.ldlTarget ? Number(row.ldlTarget) : undefined,
      uricAcidTarget: row.uricAcidTarget
        ? Number(row.uricAcidTarget)
        : undefined,
      note: row.note ?? undefined,
      updatedBy: row.updatedBy
        ? this.userExternalById.get(row.updatedBy) ?? row.updatedBy
        : undefined,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async createPartnerOrganization(input: {
    name: string;
    apiKeyHash: string;
  }): Promise<PartnerOrganization> {
    const row = await this.prisma.partnerOrganization.create({
      data: {
        tenantId: this.tenantUuid,
        name: input.name,
        apiKeyHash: input.apiKeyHash,
      },
    });
    return this.mapPartnerOrganization(row);
  }

  async listPartnerOrganizations(): Promise<PartnerOrganization[]> {
    const rows = await this.prisma.partnerOrganization.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPartnerOrganization(row));
  }

  async findPartnerOrganizationByApiKeyHash(
    apiKeyHash: string,
  ): Promise<PartnerOrganization | undefined> {
    const row = await this.prisma.partnerOrganization.findFirst({
      where: {
        tenantId: this.tenantUuid,
        apiKeyHash,
        status: 'active',
      },
    });
    return row ? this.mapPartnerOrganization(row) : undefined;
  }

  async getPartnerOrganization(
    id: string,
  ): Promise<PartnerOrganization | undefined> {
    const row = await this.prisma.partnerOrganization.findUnique({
      where: { id },
    });
    return row ? this.mapPartnerOrganization(row) : undefined;
  }

  async updatePartnerOrganizationStatus(
    id: string,
    status: string,
  ): Promise<PartnerOrganization | undefined> {
    const existing = await this.prisma.partnerOrganization.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.partnerOrganization.update({
      where: { id },
      data: { status },
    });
    return this.mapPartnerOrganization(row);
  }

  async rotatePartnerOrganizationApiKey(
    id: string,
    apiKeyHash: string,
  ): Promise<PartnerOrganization | undefined> {
    const existing = await this.prisma.partnerOrganization.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.partnerOrganization.update({
      where: { id },
      data: { apiKeyHash },
    });
    return this.mapPartnerOrganization(row);
  }

  async createServiceAssignment(input: {
    patientId: string;
    partnerOrgId: string;
    memberId?: string;
    scopes: string[];
    startsAt: string;
    endsAt?: string;
    createdBy: string;
  }): Promise<ServiceAssignment> {
    const patientUuid = await this.patientUuid(input.patientId);
    const partner = await this.prisma.partnerOrganization.findUnique({
      where: { id: input.partnerOrgId },
    });
    if (!partner) throw new Error('Partner organization not found');
    const row = await this.prisma.serviceAssignment.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: patientUuid,
        partnerOrgId: input.partnerOrgId,
        memberId: input.memberId,
        scopesJson: input.scopes,
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        createdBy: uuidFromString(`user:${input.createdBy}`),
      },
      include: { patient: true, partnerOrg: true },
    });
    return this.mapServiceAssignment(row);
  }

  async listServiceAssignments(
    partnerOrgId?: string,
  ): Promise<ServiceAssignment[]> {
    const rows = await this.prisma.serviceAssignment.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(partnerOrgId ? { partnerOrgId } : {}),
      },
      include: { patient: true, partnerOrg: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapServiceAssignment(row));
  }

  async getActiveServiceAssignment(
    patientId: string,
    partnerOrgId: string,
  ): Promise<ServiceAssignment | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const now = new Date();
    const row = await this.prisma.serviceAssignment.findFirst({
      where: {
        tenantId: this.tenantUuid,
        patientId: patientUuid,
        partnerOrgId,
        status: 'active',
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      include: { patient: true, partnerOrg: true },
    });
    return row ? this.mapServiceAssignment(row) : undefined;
  }

  async updateServiceAssignmentStatus(
    id: string,
    status: string,
  ): Promise<ServiceAssignment | undefined> {
    const existing = await this.prisma.serviceAssignment.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.serviceAssignment.update({
      where: { id },
      data: { status },
      include: { patient: true, partnerOrg: true },
    });
    return this.mapServiceAssignment(row);
  }

  private userUuid(userId: string): string {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      userId,
    )
      ? userId
      : uuidFromString(`user:${userId}`);
  }

  async listCarePlans(patientId: string): Promise<CarePlan[]> {
    const rows = await this.prisma.carePlan.findMany({
      where: { patientId: await this.patientUuid(patientId) },
      orderBy: { version: 'desc' },
    });
    return rows.map((row) => this.mapCarePlan(row));
  }

  async getCarePlan(id: string): Promise<CarePlan | undefined> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return undefined;
    }
    const row = await this.prisma.carePlan.findUnique({ where: { id } });
    return row ? this.mapCarePlan(row) : undefined;
  }

  async getActiveCarePlan(
    patientId: string,
  ): Promise<CarePlan | undefined> {
    const row = await this.prisma.carePlan.findFirst({
      where: {
        patientId: await this.patientUuid(patientId),
        status: 'active',
      },
      orderBy: { version: 'desc' },
    });
    return row ? this.mapCarePlan(row) : undefined;
  }

  async createCarePlan(input: {
    patientId: string;
    createdBy: string;
    plan: CarePlanInput;
  }): Promise<CarePlan> {
    const patientId = await this.patientUuid(input.patientId);
    const latest = await this.prisma.carePlan.aggregate({
      where: { patientId },
      _max: { version: true },
    });
    const row = await this.prisma.carePlan.create({
      data: {
        patientId,
        title: input.plan.title?.trim() || '慢病管理计划',
        version: (latest._max.version ?? 0) + 1,
        status: 'draft',
        createdBy: this.userUuid(input.createdBy),
        goalsJson: input.plan.goals ?? [],
        monitoringJson: input.plan.monitoring ?? [],
        lifestyleJson: input.plan.lifestyle ?? [],
        educationJson: input.plan.education ?? [],
        followUpJson: input.plan.followUp
          ? { text: input.plan.followUp }
          : undefined,
        escalationJson: input.plan.escalation
          ? { text: input.plan.escalation }
          : undefined,
        notes: input.plan.notes,
        dietPlanJson: (input.plan.dietPlan ?? undefined) as any,
      },
    });
    return this.mapCarePlan(row);
  }

  async updateCarePlan(
    id: string,
    plan: CarePlanInput,
  ): Promise<CarePlan | undefined> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return undefined;
    }
    const existing = await this.prisma.carePlan.findUnique({
      where: { id },
    });
    if (!existing || existing.status !== 'draft') return undefined;
    const row = await this.prisma.carePlan.update({
      where: { id },
      data: {
        title: plan.title?.trim() || existing.title,
        goalsJson: plan.goals ?? existing.goalsJson,
        monitoringJson: plan.monitoring ?? existing.monitoringJson ?? [],
        lifestyleJson: plan.lifestyle ?? existing.lifestyleJson ?? [],
        educationJson: plan.education ?? existing.educationJson ?? [],
        followUpJson: plan.followUp
          ? { text: plan.followUp }
          : existing.followUpJson ?? undefined,
        escalationJson: plan.escalation
          ? { text: plan.escalation }
          : existing.escalationJson ?? undefined,
        notes: plan.notes ?? existing.notes,
        dietPlanJson: (plan.dietPlan ?? existing.dietPlanJson ?? undefined) as any,
      },
    });
    return this.mapCarePlan(row);
  }

  async signCarePlan(
    id: string,
    approvedBy: string,
    followUp?: Omit<FollowUp, 'id' | 'createdAt'>,
  ): Promise<CarePlan | undefined> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return undefined;
    }
    const existing = await this.prisma.carePlan.findUnique({
      where: { id },
    });
    if (!existing || existing.status !== 'draft') return undefined;
    const now = new Date();
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.carePlan.updateMany({
        where: {
          patientId: existing.patientId,
          status: 'active',
        },
        data: { status: 'superseded' },
      });
      const signed = await tx.carePlan.update({
        where: { id },
        data: {
          status: 'active',
          approvedBy: this.userUuid(approvedBy),
          signedAt: now,
          startAt: now,
        },
      });
      if (followUp) {
        const createdFollowUp = await tx.followUp.create({
          data: {
            patientId: existing.patientId,
            type: followUp.type as any,
            scheduledAt: followUp.scheduledAt
              ? new Date(followUp.scheduledAt)
              : null,
            completedAt: followUp.completedAt
              ? new Date(followUp.completedAt)
              : null,
            channel: followUp.channel ?? null,
            outcome: (followUp.outcome ?? null) as any,
            assessment: followUp.assessment ?? null,
            planChanges: followUp.planChanges ?? null,
            nextAt: followUp.nextAt ? new Date(followUp.nextAt) : null,
            providerId: uuidFromString(`provider:${followUp.providerId}`),
            signedAt: followUp.completedAt
              ? new Date(followUp.completedAt)
              : null,
          },
        });
        if (followUp.meta) {
          await tx.$executeRawUnsafe(
            `UPDATE "follow_ups" SET "taskMetaJson" = $1::jsonb WHERE "id" = $2::uuid`,
            JSON.stringify(followUp.meta),
            createdFollowUp.id,
          );
        }
      }
      return signed;
    });
    return this.mapCarePlan(row);
  }

  private mapCarePlan(row: any): CarePlan {
    const textItems = (value: any): string[] =>
      Array.isArray(value)
        ? value.map((item) => String(item))
        : value?.text
          ? [String(value.text)]
          : [];
    return {
      id: row.id,
      patientId: row.patientId,
      title: row.title,
      version: row.version,
      status: row.status,
      createdBy: this.userExternalById.get(row.createdBy) ?? row.createdBy,
      approvedBy: row.approvedBy ?? undefined,
      signedAt: row.signedAt?.toISOString(),
      startAt: row.startAt?.toISOString(),
      goals: textItems(row.goalsJson),
      monitoring: textItems(row.monitoringJson),
      lifestyle: textItems(row.lifestyleJson),
      education: textItems(row.educationJson),
      followUp: row.followUpJson?.text
        ? String(row.followUpJson.text)
        : undefined,
      escalation: row.escalationJson?.text
        ? String(row.escalationJson.text)
        : undefined,
      notes: row.notes ?? undefined,
      dietPlan: (row.dietPlanJson ?? undefined) as Record<string, unknown> | undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listReferrals(patientId: string): Promise<Referral[]> {
    const rows = await this.prisma.referral.findMany({
      where: { patientId: await this.patientUuid(patientId) },
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapReferral(row));
  }

  async getReferral(id: string): Promise<Referral | undefined> {
    if (!this.isUuid(id)) return undefined;
    const row = await this.prisma.referral.findUnique({
      where: { id },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return row ? this.mapReferral(row) : undefined;
  }

  async listReferralInbox(orgId: string): Promise<Referral[]> {
    const toOrgId = uuidFromString(`org:${orgId}`);
    const rows = await this.prisma.referral.findMany({
      where: {
        toOrgId,
        status: { in: ['sent', 'accepted'] },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapReferral(row));
  }

  async createReferral(input: {
    patientId: string;
    fromOrgId: string;
    toOrgId: string;
    reason: string;
    urgency: 'routine' | 'urgent' | 'emergency';
    summary: Referral['summary'];
    createdBy: string;
    direction?: 'up' | 'down' | 'peer';
    fromOrgLevel?: string;
    toOrgLevel?: string;
    networkId?: string;
    inNetwork?: boolean;
    episodeId?: string;
    parentReferralId?: string;
    returnPlan?: string;
    followUpAt?: string;
  }): Promise<Referral> {
    const now = new Date();
    const row = await this.prisma.referral.create({
      data: {
        patientId: await this.patientUuid(input.patientId),
        fromOrgId: uuidFromString(`org:${input.fromOrgId}`),
        toOrgId: uuidFromString(`org:${input.toOrgId}`),
        reason: input.reason,
        urgency: input.urgency,
        summaryJson: input.summary,
        status: 'sent',
        direction: input.direction ?? null,
        fromOrgLevel: input.fromOrgLevel ?? null,
        toOrgLevel: input.toOrgLevel ?? null,
        networkId: input.networkId ?? null,
        inNetwork: input.inNetwork ?? null,
        episodeId: input.episodeId ?? null,
        parentReferralId: input.parentReferralId ?? null,
        returnPlan: input.returnPlan ?? null,
        followUpAt: input.followUpAt ? new Date(input.followUpAt) : null,
        createdBy: this.userUuid(input.createdBy),
        events: {
          create: {
            action: 'sent',
            actorId: this.userUuid(input.createdBy),
            createdAt: now,
          },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return this.mapReferral(row);
  }

  async acceptReferral(
    id: string,
    acceptedBy: string,
    orgId: string,
  ): Promise<Referral | undefined> {
    if (!this.isUuid(id)) return undefined;
    const referral = await this.prisma.referral.findUnique({ where: { id } });
    if (
      !referral ||
      referral.toOrgId !== uuidFromString(`org:${orgId}`) ||
      referral.status !== 'sent'
    ) {
      return undefined;
    }
    const now = new Date();
    const row = await this.prisma.referral.update({
      where: { id },
      data: {
        status: 'accepted',
        acceptedBy: this.userUuid(acceptedBy),
        acceptedAt: now,
        events: {
          create: {
            action: 'accepted',
            actorId: this.userUuid(acceptedBy),
            createdAt: now,
          },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return this.mapReferral(row);
  }

  async listAllReferrals(): Promise<Referral[]> {
    const rows = await this.prisma.referral.findMany({
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapReferral(row));
  }

  async listReferralSlots(orgId: string): Promise<ReferralSlot[]> {
    const rows = await this.prisma.referralSlot.findMany({
      where: { orgId: uuidFromString(`org:${orgId}`) },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map((row) => this.mapReferralSlot(row));
  }

  async createReferralSlot(input: {
    orgId: string;
    department: string;
    doctorId?: string;
    startsAt: string;
    endsAt?: string;
    capacity: number;
  }): Promise<ReferralSlot> {
    const row = await this.prisma.referralSlot.create({
      data: {
        orgId: uuidFromString(`org:${input.orgId}`),
        department: input.department,
        doctorId: input.doctorId ?? null,
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        capacity: input.capacity,
      },
    });
    return this.mapReferralSlot(row);
  }

  async reserveReferralSlot(
    id: string,
    orgId: string,
  ): Promise<ReferralSlot | undefined> {
    if (!this.isUuid(id)) return undefined;
    const existing = await this.prisma.referralSlot.findUnique({ where: { id } });
    if (
      !existing ||
      existing.orgId !== uuidFromString(`org:${orgId}`) ||
      existing.status !== 'active' ||
      existing.booked >= existing.capacity
    ) {
      return undefined;
    }
    const result = await this.prisma.referralSlot.updateMany({
      where: {
        id,
        status: 'active',
        booked: { lt: existing.capacity },
      },
      data: { booked: { increment: 1 } },
    });
    if (result.count === 0) return undefined;
    const row = await this.prisma.referralSlot.findUnique({ where: { id } });
    return row ? this.mapReferralSlot(row) : undefined;
  }

  async releaseReferralSlot(
    id: string,
    orgId: string,
  ): Promise<ReferralSlot | undefined> {
    if (!this.isUuid(id)) return undefined;
    const existing = await this.prisma.referralSlot.findUnique({ where: { id } });
    if (
      !existing ||
      existing.orgId !== uuidFromString(`org:${orgId}`) ||
      existing.booked <= 0
    ) {
      return undefined;
    }
    const row = await this.prisma.referralSlot.update({
      where: { id },
      data: { booked: { decrement: 1 } },
    });
    return this.mapReferralSlot(row);
  }

  private mapReferralSlot(row: any): ReferralSlot {
    return {
      id: row.id,
      orgId: this.orgExternalById.get(row.orgId) ?? row.orgId,
      department: row.department,
      doctorId: row.doctorId ?? undefined,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString(),
      capacity: row.capacity,
      booked: row.booked,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async updateReferral(
    id: string,
    patch: Partial<
      Pick<
        Referral,
        | 'appointmentAt'
        | 'toDepartment'
        | 'toDoctorId'
        | 'appointmentStatus'
        | 'patientConfirmedAt'
        | 'appointmentCancelledAt'
        | 'appointmentCancelReason'
        | 'appointmentRemindedAt'
        | 'visitStatus'
        | 'checkedInAt'
        | 'visitedAt'
        | 'noShowAt'
        | 'noShowReason'
        | 'rebookStatus'
        | 'rebookPreferredAt'
        | 'rebookNote'
        | 'rebookRequestedAt'
        | 'rebookDecidedAt'
        | 'rebookDeclineReason'
        | 'rebookRemindedAt'
        | 'slotId'
      >
    >,
  ): Promise<Referral | undefined> {
    if (!this.isUuid(id)) return undefined;
    const existing = await this.prisma.referral.findUnique({ where: { id } });
    if (!existing) return undefined;
    const row = await this.prisma.referral.update({
      where: { id },
      data: {
        ...(patch.appointmentAt
          ? { appointmentAt: new Date(patch.appointmentAt) }
          : {}),
        ...(patch.toDepartment !== undefined
          ? { toDepartment: patch.toDepartment }
          : {}),
        ...(patch.toDoctorId !== undefined
          ? { toDoctorId: patch.toDoctorId }
          : {}),
        ...(patch.appointmentStatus !== undefined
          ? { appointmentStatus: patch.appointmentStatus }
          : {}),
        ...(patch.patientConfirmedAt
          ? { patientConfirmedAt: new Date(patch.patientConfirmedAt) }
          : {}),
        ...(patch.appointmentCancelledAt
          ? {
              appointmentCancelledAt: new Date(
                patch.appointmentCancelledAt,
              ),
            }
          : {}),
        ...(patch.appointmentCancelReason !== undefined
          ? { appointmentCancelReason: patch.appointmentCancelReason }
          : {}),
        ...(patch.appointmentRemindedAt
          ? { appointmentRemindedAt: new Date(patch.appointmentRemindedAt) }
          : {}),
        ...(patch.visitStatus !== undefined
          ? { visitStatus: patch.visitStatus }
          : {}),
        ...(patch.checkedInAt
          ? { checkedInAt: new Date(patch.checkedInAt) }
          : {}),
        ...(patch.visitedAt
          ? { visitedAt: new Date(patch.visitedAt) }
          : {}),
        ...(patch.noShowAt
          ? { noShowAt: new Date(patch.noShowAt) }
          : {}),
        ...(patch.noShowReason !== undefined
          ? { noShowReason: patch.noShowReason }
          : {}),
        ...(patch.rebookStatus !== undefined
          ? { rebookStatus: patch.rebookStatus }
          : {}),
        ...(patch.rebookPreferredAt
          ? { rebookPreferredAt: new Date(patch.rebookPreferredAt) }
          : {}),
        ...(patch.rebookNote !== undefined
          ? { rebookNote: patch.rebookNote }
          : {}),
        ...(patch.rebookRequestedAt
          ? { rebookRequestedAt: new Date(patch.rebookRequestedAt) }
          : {}),
        ...(patch.rebookDecidedAt
          ? { rebookDecidedAt: new Date(patch.rebookDecidedAt) }
          : {}),
        ...(patch.rebookDeclineReason !== undefined
          ? { rebookDeclineReason: patch.rebookDeclineReason }
          : {}),
        ...(patch.rebookRemindedAt
          ? { rebookRemindedAt: new Date(patch.rebookRemindedAt) }
          : {}),
        ...(patch.slotId !== undefined ? { slotId: patch.slotId } : {}),
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return this.mapReferral(row);
  }

  async scheduleReferral(
    id: string,
    input: {
      appointmentAt: string;
      toDepartment?: string;
      toDoctorId?: string;
      scheduledBy?: string;
    },
    orgId: string,
  ): Promise<Referral | undefined> {
    if (!this.isUuid(id)) return undefined;
    const referral = await this.prisma.referral.findUnique({ where: { id } });
    if (
      !referral ||
      referral.toOrgId !== uuidFromString(`org:${orgId}`) ||
      !['sent', 'accepted'].includes(referral.status)
    ) {
      return undefined;
    }
    const now = new Date();
    const row = await this.prisma.referral.update({
      where: { id },
      data: {
        status: 'scheduled',
        appointmentAt: new Date(input.appointmentAt),
        toDepartment: input.toDepartment ?? null,
        toDoctorId: input.toDoctorId ?? null,
        appointmentStatus: 'scheduled',
        patientConfirmedAt: null,
        appointmentCancelledAt: null,
        appointmentCancelReason: null,
        appointmentRemindedAt: null,
        visitStatus: 'scheduled',
        checkedInAt: null,
        visitedAt: null,
        noShowAt: null,
        events: {
          create: {
            action: 'scheduled',
            actorId: input.scheduledBy
              ? this.userUuid(input.scheduledBy)
              : null,
            note: JSON.stringify({
              appointmentAt: input.appointmentAt,
              toDepartment: input.toDepartment,
              toDoctorId: input.toDoctorId,
            }),
            createdAt: now,
          },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return this.mapReferral(row);
  }

  async completeReferral(
    id: string,
    outcome: string,
    orgId: string,
    report?: {
      diagnosis?: string;
      treatment?: string;
      medicationPlan?: string;
      returnPlan?: string;
      followUpAt?: string;
    },
  ): Promise<Referral | undefined> {
    if (!this.isUuid(id)) return undefined;
    const referral = await this.prisma.referral.findUnique({ where: { id } });
    if (
      !referral ||
      referral.toOrgId !== uuidFromString(`org:${orgId}`) ||
      !['accepted', 'scheduled'].includes(referral.status)
    ) {
      return undefined;
    }
    const now = new Date();
    const row = await this.prisma.referral.update({
      where: { id },
      data: {
        status: 'completed',
        outcome,
        diagnosis: report?.diagnosis ?? null,
        treatment: report?.treatment ?? null,
        medicationPlan: report?.medicationPlan ?? null,
        returnPlan: report?.returnPlan ?? null,
        followUpAt: report?.followUpAt ? new Date(report.followUpAt) : null,
        closedAt: now,
        events: {
          create: { action: 'completed', note: outcome, createdAt: now },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return this.mapReferral(row);
  }

  async declineReferral(
    id: string,
    reason: string,
    orgId: string,
  ): Promise<Referral | undefined> {
    if (!this.isUuid(id)) return undefined;
    const referral = await this.prisma.referral.findUnique({ where: { id } });
    if (
      !referral ||
      referral.toOrgId !== uuidFromString(`org:${orgId}`) ||
      referral.status !== 'sent'
    ) {
      return undefined;
    }
    const now = new Date();
    const row = await this.prisma.referral.update({
      where: { id },
      data: {
        status: 'declined',
        outcome: reason,
        closedAt: now,
        events: {
          create: { action: 'declined', note: reason, createdAt: now },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    return this.mapReferral(row);
  }

  private mapReferral(row: any): Referral {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      fromOrgId: this.orgExternalById.get(row.fromOrgId) ?? row.fromOrgId,
      toOrgId: this.orgExternalById.get(row.toOrgId) ?? row.toOrgId,
      reason: row.reason,
      urgency: row.urgency,
      summary: row.summaryJson ?? {},
      status: row.status,
      direction: row.direction ?? undefined,
      fromOrgLevel: row.fromOrgLevel ?? undefined,
      toOrgLevel: row.toOrgLevel ?? undefined,
      networkId: row.networkId ?? undefined,
      inNetwork: row.inNetwork ?? undefined,
      episodeId: row.episodeId ?? undefined,
      parentReferralId: row.parentReferralId ?? undefined,
      toDepartment: row.toDepartment ?? undefined,
      toDoctorId: row.toDoctorId ?? undefined,
      appointmentAt: row.appointmentAt?.toISOString(),
      diagnosis: row.diagnosis ?? undefined,
      treatment: row.treatment ?? undefined,
      medicationPlan: row.medicationPlan ?? undefined,
      returnPlan: row.returnPlan ?? undefined,
      followUpAt: row.followUpAt?.toISOString(),
      appointmentStatus: row.appointmentStatus ?? undefined,
      patientConfirmedAt: row.patientConfirmedAt?.toISOString(),
      appointmentCancelledAt: row.appointmentCancelledAt?.toISOString(),
      appointmentCancelReason: row.appointmentCancelReason ?? undefined,
      appointmentRemindedAt: row.appointmentRemindedAt?.toISOString(),
      visitStatus: row.visitStatus ?? undefined,
      checkedInAt: row.checkedInAt?.toISOString(),
      visitedAt: row.visitedAt?.toISOString(),
      noShowAt: row.noShowAt?.toISOString(),
      noShowReason: row.noShowReason ?? undefined,
      rebookStatus: row.rebookStatus ?? undefined,
      rebookPreferredAt: row.rebookPreferredAt?.toISOString(),
      rebookNote: row.rebookNote ?? undefined,
      rebookRequestedAt: row.rebookRequestedAt?.toISOString(),
      rebookDecidedAt: row.rebookDecidedAt?.toISOString(),
      rebookDeclineReason: row.rebookDeclineReason ?? undefined,
      rebookRemindedAt: row.rebookRemindedAt?.toISOString(),
      slotId: row.slotId ?? undefined,
      createdBy: this.userExternalById.get(row.createdBy) ?? row.createdBy,
      acceptedBy: row.acceptedBy
        ? this.userExternalById.get(row.acceptedBy) ?? row.acceptedBy
        : undefined,
      acceptedAt: row.acceptedAt?.toISOString(),
      closedAt: row.closedAt?.toISOString(),
      outcome: row.outcome ?? undefined,
      events: (row.events ?? []).map((event: any) => ({
        id: event.id,
        action: event.action,
        actorId: event.actorId
          ? this.userExternalById.get(event.actorId) ?? event.actorId
          : undefined,
        note: event.note ?? undefined,
        createdAt: event.createdAt.toISOString(),
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }

  async addLoginEvent(input: {
    userId?: string;
    phone: string;
    role?: string;
    result: 'success' | 'failed' | 'blocked';
    reason?: string;
    ip?: string;
    userAgent?: string;
  }): Promise<LoginEvent> {
    const row = await this.prisma.loginEvent.create({
      data: {
        tenantId: this.tenantUuid,
        userId: input.userId ? this.userUuid(input.userId) : null,
        phoneHash: sha256(input.phone),
        phoneMask: input.phone
          .replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
          .slice(0, 20),
        role: input.role?.slice(0, 30),
        result: input.result,
        reason: input.reason?.slice(0, 100),
        ip: input.ip?.slice(0, 64),
        userAgent: input.userAgent?.slice(0, 300),
      },
    });
    return this.mapLoginEvent(row);
  }

  async listLoginEvents(filter: {
    phone?: string;
    result?: string;
    days?: number;
    limit?: number;
  }): Promise<LoginEvent[]> {
    const since = new Date(
      Date.now() - (filter.days ?? 7) * 86400_000,
    );
    const rows = await this.prisma.loginEvent.findMany({
      where: {
        tenantId: this.tenantUuid,
        createdAt: { gte: since },
        ...(filter.result ? { result: filter.result } : {}),
        ...(filter.phone ? { phoneHash: sha256(filter.phone) } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(filter.limit ?? 200, 500),
    });
    return rows.map((row) => this.mapLoginEvent(row));
  }

  private mapLoginEvent(row: any): LoginEvent {
    return {
      id: row.id,
      userId: row.userId ?? undefined,
      phoneHash: row.phoneHash,
      phoneMask: row.phoneMask,
      role: row.role ?? undefined,
      result: row.result,
      reason: row.reason ?? undefined,
      ip: row.ip ?? undefined,
      userAgent: row.userAgent ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async ensureAdminMfaPolicyTable(): Promise<void> {
    if (!this.adminMfaPolicyReady) {
      this.adminMfaPolicyReady = this.prisma
        .$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS admin_mfa_policies (
            user_id UUID PRIMARY KEY,
            required BOOLEAN NOT NULL DEFAULT false,
            first_login_at TIMESTAMPTZ,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )`,
        )
        .then(() => undefined)
        .catch(() => undefined);
    }
    await this.adminMfaPolicyReady;
  }

  async getAdminMfaPolicy(userId: string): Promise<{
    required: boolean;
    firstLoginAt?: string;
  }> {
    await this.ensureAdminMfaPolicyTable();
    try {
      const rows = await this.prisma.$queryRawUnsafe<
        Array<{ required: boolean; first_login_at: Date | null }>
      >(
        'SELECT required, first_login_at FROM admin_mfa_policies WHERE user_id = $1::uuid',
        this.userUuid(userId),
      );
      return {
        required: rows[0]?.required ?? false,
        firstLoginAt: rows[0]?.first_login_at?.toISOString(),
      };
    } catch {
      return { required: false };
    }
  }

  async setAdminMfaPolicy(
    userId: string,
    input: { required?: boolean; firstLoginAt?: string },
  ): Promise<void> {
    await this.ensureAdminMfaPolicyTable();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO admin_mfa_policies (user_id, required, first_login_at)
       VALUES ($1::uuid, COALESCE($2, false), $3::timestamptz)
       ON CONFLICT (user_id) DO UPDATE SET
         required = COALESCE($2, admin_mfa_policies.required),
         first_login_at = COALESCE(EXCLUDED.first_login_at, admin_mfa_policies.first_login_at),
         updated_at = now()`,
      this.userUuid(userId),
      input.required ?? null,
      input.firstLoginAt ?? null,
    );
  }

  async getFirstSuccessfulLogin(userId: string): Promise<string | undefined> {
    const row = await this.prisma.loginEvent.findFirst({
      where: {
        tenantId: this.tenantUuid,
        userId: this.userUuid(userId),
        result: 'success',
      },
      orderBy: { createdAt: 'asc' },
    });
    return row?.createdAt.toISOString();
  }

  private async ensureSharingAgreementTable(): Promise<void> {
    if (!this.sharingAgreementReady) {
      this.sharingAgreementReady = this.prisma
        .$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS organization_sharing_agreements (
            id UUID PRIMARY KEY,
            tenant_id UUID NOT NULL,
            from_org_id VARCHAR(80) NOT NULL,
            to_org_id VARCHAR(80) NOT NULL,
            agreement_type VARCHAR(30) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
            valid_to TIMESTAMPTZ,
            note VARCHAR(500),
            created_by UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )`,
        )
        .then(() => undefined)
        .catch(() => undefined);
    }
    await this.sharingAgreementReady;
  }

  private mapSharingAgreement(row: any): SharingAgreement {
    return {
      id: row.id,
      fromOrgId: row.from_org_id,
      toOrgId: row.to_org_id,
      agreementType: row.agreement_type,
      status: row.status,
      validFrom: new Date(row.valid_from).toISOString(),
      validTo: row.valid_to
        ? new Date(row.valid_to).toISOString()
        : undefined,
      note: row.note ?? undefined,
      createdBy: row.created_by ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async listSharingAgreements(): Promise<SharingAgreement[]> {
    await this.ensureSharingAgreementTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM organization_sharing_agreements
       WHERE tenant_id = $1::uuid
       ORDER BY created_at DESC`,
      this.tenantUuid,
    );
    return rows.map((row) => this.mapSharingAgreement(row));
  }

  async createSharingAgreement(input: {
    fromOrgId: string;
    toOrgId: string;
    agreementType: string;
    validFrom?: string;
    validTo?: string;
    note?: string;
    createdBy: string;
  }): Promise<SharingAgreement> {
    await this.ensureSharingAgreementTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO organization_sharing_agreements
        (id, tenant_id, from_org_id, to_org_id, agreement_type, status,
         valid_from, valid_to, note, created_by)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, 'active',
         COALESCE($6::timestamptz, now()), $7::timestamptz, $8, $9::uuid)
       RETURNING *`,
      randomUUID(),
      this.tenantUuid,
      input.fromOrgId,
      input.toOrgId,
      input.agreementType,
      input.validFrom ?? null,
      input.validTo ?? null,
      input.note ?? null,
      this.userUuid(input.createdBy),
    );
    return this.mapSharingAgreement(rows[0]);
  }

  async revokeSharingAgreement(
    id: string,
  ): Promise<SharingAgreement | undefined> {
    await this.ensureSharingAgreementTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `UPDATE organization_sharing_agreements
       SET status = 'revoked', updated_at = now()
       WHERE id = $1::uuid AND tenant_id = $2::uuid
       RETURNING *`,
      id,
      this.tenantUuid,
    );
    return rows[0] ? this.mapSharingAgreement(rows[0]) : undefined;
  }

  private async ensureIntegrationOutboxTable(): Promise<void> {
    if (!this.integrationOutboxReady) {
      this.integrationOutboxReady = this.prisma
        .$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS integration_outbox (
            id UUID PRIMARY KEY,
            tenant_id UUID NOT NULL,
            event_type VARCHAR(80) NOT NULL,
            resource_type VARCHAR(50) NOT NULL,
            resource_id VARCHAR(80) NOT NULL,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            delivered_at TIMESTAMPTZ
          )`,
        )
        .then(() => undefined)
        .catch(() => undefined);
    }
    await this.integrationOutboxReady;
  }

  private mapIntegrationEvent(row: any): IntegrationEvent {
    return {
      id: row.id,
      eventType: row.event_type,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      payload: row.payload ?? {},
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
      deliveredAt: row.delivered_at
        ? new Date(row.delivered_at).toISOString()
        : undefined,
    };
  }

  async addIntegrationEvent(input: {
    eventType: string;
    resourceType: string;
    resourceId: string;
    payload: Record<string, unknown>;
  }): Promise<IntegrationEvent> {
    await this.ensureIntegrationOutboxTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO integration_outbox
        (id, tenant_id, event_type, resource_type, resource_id, payload)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      randomUUID(),
      this.tenantUuid,
      input.eventType,
      input.resourceType,
      input.resourceId,
      JSON.stringify(input.payload),
    );
    return this.mapIntegrationEvent(rows[0]);
  }

  async listIntegrationEvents(): Promise<IntegrationEvent[]> {
    await this.ensureIntegrationOutboxTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM integration_outbox
       WHERE tenant_id = $1::uuid AND status = 'pending'
       ORDER BY created_at ASC
       LIMIT 200`,
      this.tenantUuid,
    );
    return rows.map((row) => this.mapIntegrationEvent(row));
  }

  async ackIntegrationEvent(id: string): Promise<IntegrationEvent | undefined> {
    await this.ensureIntegrationOutboxTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `UPDATE integration_outbox
       SET status = 'delivered', delivered_at = now()
       WHERE id = $1::uuid AND tenant_id = $2::uuid
       RETURNING *`,
      id,
      this.tenantUuid,
    );
    return rows[0] ? this.mapIntegrationEvent(rows[0]) : undefined;
  }

  private async ensureIntegrationApiKeyTable(): Promise<void> {
    if (!this.integrationApiKeyReady) {
      this.integrationApiKeyReady = this.prisma
        .$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS integration_api_keys (
            id UUID PRIMARY KEY,
            tenant_id UUID NOT NULL,
            name VARCHAR(100) NOT NULL,
            key_hash CHAR(64) NOT NULL UNIQUE,
            prefix VARCHAR(20) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            created_by UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_used_at TIMESTAMPTZ,
            revoked_at TIMESTAMPTZ
          )`,
        )
        .then(() => undefined)
        .catch(() => undefined);
    }
    await this.integrationApiKeyReady;
  }

  private mapIntegrationApiKey(row: any): IntegrationApiKey {
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
      lastUsedAt: row.last_used_at
        ? new Date(row.last_used_at).toISOString()
        : undefined,
    };
  }

  async createIntegrationApiKey(input: {
    name: string;
    keyHash: string;
    prefix: string;
    createdBy: string;
  }): Promise<IntegrationApiKey> {
    await this.ensureIntegrationApiKeyTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO integration_api_keys
        (id, tenant_id, name, key_hash, prefix, created_by)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid)
       RETURNING *`,
      randomUUID(),
      this.tenantUuid,
      input.name,
      input.keyHash,
      input.prefix,
      this.userUuid(input.createdBy),
    );
    return this.mapIntegrationApiKey(rows[0]);
  }

  async listIntegrationApiKeys(): Promise<IntegrationApiKey[]> {
    await this.ensureIntegrationApiKeyTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM integration_api_keys
       WHERE tenant_id = $1::uuid
       ORDER BY created_at DESC`,
      this.tenantUuid,
    );
    return rows.map((row) => this.mapIntegrationApiKey(row));
  }

  async findActiveIntegrationApiKey(
    keyHash: string,
  ): Promise<IntegrationApiKey | undefined> {
    await this.ensureIntegrationApiKeyTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `UPDATE integration_api_keys
       SET last_used_at = now()
       WHERE tenant_id = $1::uuid AND key_hash = $2 AND status = 'active'
       RETURNING *`,
      this.tenantUuid,
      keyHash,
    );
    return rows[0] ? this.mapIntegrationApiKey(rows[0]) : undefined;
  }

  async revokeIntegrationApiKey(
    id: string,
  ): Promise<IntegrationApiKey | undefined> {
    await this.ensureIntegrationApiKeyTable();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `UPDATE integration_api_keys
       SET status = 'revoked', revoked_at = now()
       WHERE id = $1::uuid AND tenant_id = $2::uuid
       RETURNING *`,
      id,
      this.tenantUuid,
    );
    return rows[0] ? this.mapIntegrationApiKey(rows[0]) : undefined;
  }

  async listTransferRequests(): Promise<PatientTransferRequest[]> {
    const rows = await this.prisma.patientTransferRequest.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapTransferRequest(row));
  }

  async createTransferRequest(input: {
    patientId: string;
    fromOrgId?: string;
    toOrgId: string;
    reason?: string;
    requestedBy: string;
  }): Promise<PatientTransferRequest> {
    const row = await this.prisma.patientTransferRequest.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(input.patientId),
        fromOrgId: input.fromOrgId,
        toOrgId: input.toOrgId,
        reason: input.reason,
        requestedBy: this.userUuid(input.requestedBy),
      },
    });
    return this.mapTransferRequest(row);
  }

  async updateTransferRequest(
    id: string,
    patch: Partial<PatientTransferRequest>,
  ): Promise<PatientTransferRequest | undefined> {
    const data: Record<string, unknown> = {};
    for (const key of [
      'fromOrgId',
      'toOrgId',
      'reason',
      'status',
      'releasedAt',
      'releasedBy',
      'acceptedAt',
      'acceptedBy',
      'rejectedAt',
      'rejectedBy',
      'rejectedReason',
      'followUpAssignedTo',
      'followUpAssignedAt',
      'followUpEscalatedAt',
      'followUpEscalationCount',
      'handoverJson',
      'handoverSignedAt',
      'handoverSignedBy',
      'handoverAcknowledgedAt',
      'handoverAcknowledgedBy',
    ]) {
      if ((patch as any)[key] !== undefined) data[key] = (patch as any)[key];
    }
    if (data.releasedBy) data.releasedBy = this.userUuid(String(data.releasedBy));
    if (data.acceptedBy) data.acceptedBy = this.userUuid(String(data.acceptedBy));
    if (data.rejectedBy) data.rejectedBy = this.userUuid(String(data.rejectedBy));
    if (data.followUpAssignedTo) {
      data.followUpAssignedTo = this.userUuid(String(data.followUpAssignedTo));
    }
    if (data.handoverSignedBy) {
      data.handoverSignedBy = this.userUuid(String(data.handoverSignedBy));
    }
    if (data.handoverAcknowledgedBy) {
      data.handoverAcknowledgedBy = this.userUuid(
        String(data.handoverAcknowledgedBy),
      );
    }
    const row = await this.prisma.patientTransferRequest.update({
      where: { id },
      data,
    });
    return this.mapTransferRequest(row);
  }

  private mapTransferRequest(row: any): PatientTransferRequest {
    return {
      id: row.id,
      patientId: row.patientId,
      fromOrgId: row.fromOrgId ?? undefined,
      toOrgId: row.toOrgId,
      status: row.status,
      reason: row.reason ?? undefined,
      requestedBy: this.userExternalById.get(row.requestedBy) ?? row.requestedBy,
      releasedAt: row.releasedAt?.toISOString(),
      releasedBy: row.releasedBy
        ? this.userExternalById.get(row.releasedBy) ?? row.releasedBy
        : undefined,
      acceptedAt: row.acceptedAt?.toISOString(),
      acceptedBy: row.acceptedBy
        ? this.userExternalById.get(row.acceptedBy) ?? row.acceptedBy
        : undefined,
      rejectedAt: row.rejectedAt?.toISOString(),
      rejectedBy: row.rejectedBy
        ? this.userExternalById.get(row.rejectedBy) ?? row.rejectedBy
        : undefined,
      rejectedReason: row.rejectedReason ?? undefined,
      followUpAssignedTo: row.followUpAssignedTo
        ? this.userExternalById.get(row.followUpAssignedTo) ??
          row.followUpAssignedTo
        : undefined,
      followUpAssignedAt: row.followUpAssignedAt?.toISOString(),
      followUpEscalatedAt: row.followUpEscalatedAt?.toISOString(),
      followUpEscalationCount: row.followUpEscalationCount ?? 0,
      handoverJson: (row.handoverJson as Record<string, unknown> | null) ?? undefined,
      handoverSignedAt: row.handoverSignedAt?.toISOString(),
      handoverSignedBy: row.handoverSignedBy
        ? this.userExternalById.get(row.handoverSignedBy) ?? row.handoverSignedBy
        : undefined,
      handoverAcknowledgedAt: row.handoverAcknowledgedAt?.toISOString(),
      handoverAcknowledgedBy: row.handoverAcknowledgedBy
        ? this.userExternalById.get(row.handoverAcknowledgedBy) ??
          row.handoverAcknowledgedBy
        : undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listOrganizationProfiles(): Promise<OrganizationProfile[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        organizationId: string;
        name: string | null;
        address: string | null;
        phone: string | null;
        phoneStatus: string | null;
        serviceArea: string | null;
        directoryNote: string | null;
        verifiedAt: Date | null;
        verifiedBy: string | null;
        updatedAt: Date | null;
      }>
    >`
      SELECT "organizationId", name, address, phone, "phoneStatus", "serviceArea",
             "directoryNote", "verifiedAt", "verifiedBy", "updatedAt"
      FROM organization_profiles
      WHERE "tenantId" = ${this.tenantUuid}::uuid
    `;
    return rows.map((row) => ({
      organizationId: row.organizationId,
      name: row.name,
      address: row.address,
      phone: row.phone,
      phoneStatus: row.phoneStatus,
      serviceArea: row.serviceArea,
      directoryNote: row.directoryNote,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      verifiedBy: row.verifiedBy,
      updatedAt: row.updatedAt?.toISOString(),
    }));
  }

  async getOrganizationProfile(
    id: string,
  ): Promise<OrganizationProfile | undefined> {
    const rows = await this.listOrganizationProfiles();
    return rows.find((row) => row.organizationId === id);
  }

  async upsertOrganizationProfile(
    input: Omit<OrganizationProfile, 'updatedAt'>,
  ): Promise<OrganizationProfile> {
    const verifiedAt = input.verifiedAt ? new Date(input.verifiedAt) : null;
    const updatedAt = new Date();
    await this.prisma.$executeRaw`
      INSERT INTO organization_profiles
        ("tenantId", "organizationId", name, address, phone, "phoneStatus",
         "serviceArea", "directoryNote", "verifiedAt", "verifiedBy", "updatedAt")
      VALUES
        (${this.tenantUuid}::uuid, ${input.organizationId}, ${input.name ?? null},
         ${input.address}, ${input.phone}, ${input.phoneStatus}, ${input.serviceArea},
         ${input.directoryNote}, ${verifiedAt}, ${input.verifiedBy}, ${updatedAt})
      ON CONFLICT ("tenantId", "organizationId") DO UPDATE SET
        name = CASE
          WHEN ${input.name === undefined} THEN organization_profiles.name
          ELSE EXCLUDED.name
        END,
        address = EXCLUDED.address,
        phone = EXCLUDED.phone,
        "phoneStatus" = EXCLUDED."phoneStatus",
        "serviceArea" = EXCLUDED."serviceArea",
        "directoryNote" = EXCLUDED."directoryNote",
        "verifiedAt" = EXCLUDED."verifiedAt",
        "verifiedBy" = EXCLUDED."verifiedBy",
        "updatedAt" = EXCLUDED."updatedAt"
    `;
    return { ...input, updatedAt: updatedAt.toISOString() };
  }

  private mapOrganizationProfileChange(row: {
    id: string;
    organizationId: string;
    requestedBy: string;
    requestedAt: Date;
    status: string;
    payload: OrganizationProfileChangePayload;
    reviewedBy: string | null;
    reviewedAt: Date | null;
    reviewNote: string | null;
    lastRemindedAt: Date | null;
    remindedCount: number;
    escalatedAt: Date | null;
  }): OrganizationProfileChange {
    return {
      id: row.id,
      organizationId: row.organizationId,
      requestedBy: row.requestedBy,
      requestedAt: row.requestedAt.toISOString(),
      status: row.status as OrganizationProfileChange['status'],
      payload: row.payload,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      reviewNote: row.reviewNote,
      lastRemindedAt: row.lastRemindedAt?.toISOString() ?? null,
      remindedCount: row.remindedCount ?? 0,
      escalatedAt: row.escalatedAt?.toISOString() ?? null,
    };
  }

  async createOrganizationProfileChange(input: {
    organizationId: string;
    requestedBy: string;
    payload: OrganizationProfileChangePayload;
  }): Promise<OrganizationProfileChange> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        organizationId: string;
        requestedBy: string;
        requestedAt: Date;
        status: string;
        payload: OrganizationProfileChangePayload;
        reviewedBy: string | null;
        reviewedAt: Date | null;
        reviewNote: string | null;
        lastRemindedAt: Date | null;
        remindedCount: number;
        escalatedAt: Date | null;
      }>
    >`
      INSERT INTO organization_profile_changes
        ("tenantId", "organizationId", "requestedBy", "payload")
      VALUES
        (${this.tenantUuid}::uuid, ${input.organizationId}, ${input.requestedBy},
         ${JSON.stringify(input.payload)}::jsonb)
      RETURNING id, "organizationId", "requestedBy", "requestedAt", status,
                payload, "reviewedBy", "reviewedAt", "reviewNote",
                "lastRemindedAt", "remindedCount", "escalatedAt"
    `;
    return this.mapOrganizationProfileChange(rows[0]);
  }

  async listOrganizationProfileChanges(
    status?: string,
  ): Promise<OrganizationProfileChange[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        organizationId: string;
        requestedBy: string;
        requestedAt: Date;
        status: string;
        payload: OrganizationProfileChangePayload;
        reviewedBy: string | null;
        reviewedAt: Date | null;
        reviewNote: string | null;
        lastRemindedAt: Date | null;
        remindedCount: number;
        escalatedAt: Date | null;
      }>
    >`
      SELECT id, "organizationId", "requestedBy", "requestedAt", status,
             payload, "reviewedBy", "reviewedAt", "reviewNote",
                "lastRemindedAt", "remindedCount", "escalatedAt"
      FROM organization_profile_changes
      WHERE "tenantId" = ${this.tenantUuid}::uuid
        AND (${status ?? null}::text IS NULL OR status = ${status ?? null})
      ORDER BY "requestedAt" DESC
      LIMIT 200
    `;
    return rows.map((row) => this.mapOrganizationProfileChange(row));
  }

  async getOrganizationProfileChange(
    id: string,
  ): Promise<OrganizationProfileChange | undefined> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        organizationId: string;
        requestedBy: string;
        requestedAt: Date;
        status: string;
        payload: OrganizationProfileChangePayload;
        reviewedBy: string | null;
        reviewedAt: Date | null;
        reviewNote: string | null;
        lastRemindedAt: Date | null;
        remindedCount: number;
        escalatedAt: Date | null;
      }>
    >`
      SELECT id, "organizationId", "requestedBy", "requestedAt", status,
             payload, "reviewedBy", "reviewedAt", "reviewNote",
                "lastRemindedAt", "remindedCount", "escalatedAt"
      FROM organization_profile_changes
      WHERE "tenantId" = ${this.tenantUuid}::uuid AND id = ${id}::uuid
      LIMIT 1
    `;
    return rows[0] ? this.mapOrganizationProfileChange(rows[0]) : undefined;
  }

  async reviewOrganizationProfileChange(input: {
    id: string;
    status: 'approved' | 'rejected';
    reviewedBy: string;
    reviewNote?: string;
  }): Promise<OrganizationProfileChange | undefined> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        organizationId: string;
        requestedBy: string;
        requestedAt: Date;
        status: string;
        payload: OrganizationProfileChangePayload;
        reviewedBy: string | null;
        reviewedAt: Date | null;
        reviewNote: string | null;
        lastRemindedAt: Date | null;
        remindedCount: number;
        escalatedAt: Date | null;
      }>
    >`
      UPDATE organization_profile_changes
      SET status = ${input.status},
          "reviewedBy" = ${input.reviewedBy},
          "reviewedAt" = now(),
          "reviewNote" = ${input.reviewNote ?? null}
      WHERE "tenantId" = ${this.tenantUuid}::uuid
        AND id = ${input.id}::uuid
        AND status = 'pending'
      RETURNING id, "organizationId", "requestedBy", "requestedAt", status,
                payload, "reviewedBy", "reviewedAt", "reviewNote",
                "lastRemindedAt", "remindedCount", "escalatedAt"
    `;
    return rows[0] ? this.mapOrganizationProfileChange(rows[0]) : undefined;
  }

  async touchOrganizationProfileChange(input: {
    id: string;
    lastRemindedAt?: string | null;
    remindedCount?: number;
    escalatedAt?: string | null;
  }): Promise<OrganizationProfileChange | undefined> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        organizationId: string;
        requestedBy: string;
        requestedAt: Date;
        status: string;
        payload: OrganizationProfileChangePayload;
        reviewedBy: string | null;
        reviewedAt: Date | null;
        reviewNote: string | null;
        lastRemindedAt: Date | null;
        remindedCount: number;
        escalatedAt: Date | null;
      }>
    >`
      UPDATE organization_profile_changes
      SET "lastRemindedAt" = COALESCE(${input.lastRemindedAt ? new Date(input.lastRemindedAt) : null}, "lastRemindedAt"),
          "remindedCount" = COALESCE(${input.remindedCount ?? null}, "remindedCount"),
          "escalatedAt" = COALESCE(${input.escalatedAt ? new Date(input.escalatedAt) : null}, "escalatedAt")
      WHERE "tenantId" = ${this.tenantUuid}::uuid AND id = ${input.id}::uuid
      RETURNING id, "organizationId", "requestedBy", "requestedAt", status,
                payload, "reviewedBy", "reviewedAt", "reviewNote",
                "lastRemindedAt", "remindedCount", "escalatedAt"
    `;
    return rows[0] ? this.mapOrganizationProfileChange(rows[0]) : undefined;
  }

  async listOrganizationFavorites(
    userId: string,
  ): Promise<OrganizationFavorite[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{ organizationId: string; createdAt: Date }>
    >`
      SELECT "organizationId", "createdAt"
      FROM organization_favorites
      WHERE "tenantId" = ${this.tenantUuid}::uuid AND "userId" = ${userId}
      ORDER BY "createdAt" ASC
    `;
    return rows.map((row) => ({
      userId,
      organizationId: row.organizationId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async addOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationFavorite> {
    const rows = await this.prisma.$queryRaw<
      Array<{ organizationId: string; createdAt: Date }>
    >`
      INSERT INTO organization_favorites
        ("tenantId", "userId", "organizationId")
      VALUES (${this.tenantUuid}::uuid, ${userId}, ${organizationId})
      ON CONFLICT ("tenantId", "userId", "organizationId")
      DO UPDATE SET "organizationId" = EXCLUDED."organizationId"
      RETURNING "organizationId", "createdAt"
    `;
    return {
      userId,
      organizationId: rows[0].organizationId,
      createdAt: rows[0].createdAt.toISOString(),
    };
  }

  async removeOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    await this.prisma.$executeRaw`
      DELETE FROM organization_favorites
      WHERE "tenantId" = ${this.tenantUuid}::uuid
        AND "userId" = ${userId}
        AND "organizationId" = ${organizationId}
    `;
  }

  async listOrganizationRecentVisits(
    userId: string,
    limit = 8,
  ): Promise<OrganizationRecentVisit[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{ organizationId: string; visitedAt: Date }>
    >`
      SELECT "organizationId", "visitedAt"
      FROM organization_recent_visits
      WHERE "tenantId" = ${this.tenantUuid}::uuid AND "userId" = ${userId}
      ORDER BY "visitedAt" DESC
      LIMIT ${Math.max(1, Math.min(limit, 50))}
    `;
    return rows.map((row) => ({
      userId,
      organizationId: row.organizationId,
      visitedAt: row.visitedAt.toISOString(),
    }));
  }

  async touchOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationRecentVisit> {
    const rows = await this.prisma.$queryRaw<
      Array<{ organizationId: string; visitedAt: Date }>
    >`
      INSERT INTO organization_recent_visits
        ("tenantId", "userId", "organizationId")
      VALUES (${this.tenantUuid}::uuid, ${userId}, ${organizationId})
      ON CONFLICT ("tenantId", "userId", "organizationId")
      DO UPDATE SET "visitedAt" = now()
      RETURNING "organizationId", "visitedAt"
    `;
    return {
      userId,
      organizationId: rows[0].organizationId,
      visitedAt: rows[0].visitedAt.toISOString(),
    };
  }

  async clearOrganizationRecentVisits(userId: string): Promise<void> {
    await this.prisma.$executeRaw`
      DELETE FROM organization_recent_visits
      WHERE "tenantId" = ${this.tenantUuid}::uuid AND "userId" = ${userId}
    `;
  }

  async removeOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    await this.prisma.$executeRaw`
      DELETE FROM organization_recent_visits
      WHERE "tenantId" = ${this.tenantUuid}::uuid
        AND "userId" = ${userId}
        AND "organizationId" = ${organizationId}
    `;
  }

  async listManagedOrganizations(): Promise<ManagedOrganization[]> {
    const rows = await this.prisma.managedOrganization.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      adminLevel: row.adminLevel ?? undefined,
      serviceLevel: row.serviceLevel ?? undefined,
      networkId: row.networkId ?? undefined,
      adminParentId: row.adminParentId ?? undefined,
      path: row.path ?? undefined,
      depth: row.depth ?? undefined,
      regionCode: row.regionCode,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * Patient.primaryOrgId is a foreign key to organizations(id). Managed
   * organizations are stored by their external code, so mirror them into the
   * core organizations table with the same deterministic UUID mapping used by
   * the rest of the Prisma store. This also repairs managed organizations
   * created before the mirror existed.
   */
  private async ensureOrganizationRecord(
    externalId: string,
    seen = new Set<string>(),
  ): Promise<string> {
    const organizationUuid = uuidFromString(`org:${externalId}`);
    this.orgExternalById.set(organizationUuid, externalId);
    const existing = await this.prisma.organization.findUnique({
      where: { id: organizationUuid },
    });
    if (existing) return organizationUuid;
    if (seen.has(externalId)) {
      throw new Error(`Organization hierarchy cycle at ${externalId}`);
    }
    seen.add(externalId);

    const managed = await this.prisma.managedOrganization.findFirst({
      where: { tenantId: this.tenantUuid, id: externalId },
    });
    const configured = this.config.organizations.find(
      (organization) => organization.id === externalId,
    );
    if (!managed && !configured) {
      throw new Error(`Organization ${externalId} not found`);
    }
    const source = managed ?? configured!;
    const parentExternalId = source.adminParentId ?? undefined;
    const parentId = parentExternalId
      ? await this.ensureOrganizationRecord(parentExternalId, seen)
      : null;
    await this.prisma.organization.upsert({
      where: { id: organizationUuid },
      create: {
        id: organizationUuid,
        tenantId: this.tenantUuid,
        adminParentId: parentId,
        type: source.type as any,
        adminLevel: (source.adminLevel as any) ?? null,
        serviceLevel: (source.serviceLevel as any) ?? null,
        networkId: source.networkId ?? null,
        name: source.name,
        path: source.path ?? externalId,
        depth: source.depth ?? 0,
        regionCode: source.regionCode ?? '440106',
        status: 'active',
      },
      update: {
        adminParentId: parentId,
        type: source.type as any,
        adminLevel: (source.adminLevel as any) ?? null,
        serviceLevel: (source.serviceLevel as any) ?? null,
        networkId: source.networkId ?? null,
        name: source.name,
        path: source.path ?? externalId,
        depth: source.depth ?? 0,
        regionCode: source.regionCode ?? '440106',
      },
    });
    return organizationUuid;
  }

  async createManagedOrganization(input: {
    id: string;
    name: string;
    type: string;
    adminLevel?: string;
    serviceLevel?: string;
    networkId?: string;
    adminParentId?: string;
    path?: string;
    depth?: number;
    regionCode: string;
    createdBy: string;
  }): Promise<ManagedOrganization> {
    const row = await this.prisma.managedOrganization.create({
      data: {
        id: input.id,
        tenantId: this.tenantUuid,
        name: input.name,
        type: input.type,
        adminLevel: input.adminLevel,
        serviceLevel: input.serviceLevel,
        networkId: input.networkId,
        adminParentId: input.adminParentId,
        path: input.path,
        depth: input.depth,
        regionCode: input.regionCode,
        createdBy: this.userUuid(input.createdBy),
      },
    });
    await this.ensureOrganizationRecord(row.id);
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      adminLevel: row.adminLevel ?? undefined,
      serviceLevel: row.serviceLevel ?? undefined,
      networkId: row.networkId ?? undefined,
      adminParentId: row.adminParentId ?? undefined,
      path: row.path ?? undefined,
      depth: row.depth ?? undefined,
      regionCode: row.regionCode,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async renameManagedOrganization(
    id: string,
    name: string,
  ): Promise<ManagedOrganization | undefined> {
    const existing = await this.prisma.managedOrganization.findFirst({
      where: { tenantId: this.tenantUuid, id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.managedOrganization.update({
      where: { id },
      data: { name },
    });
    await this.prisma.organization.updateMany({
      where: { id: uuidFromString(`org:${id}`) },
      data: { name },
    });
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      adminLevel: row.adminLevel ?? undefined,
      serviceLevel: row.serviceLevel ?? undefined,
      networkId: row.networkId ?? undefined,
      adminParentId: row.adminParentId ?? undefined,
      path: row.path ?? undefined,
      depth: row.depth ?? undefined,
      regionCode: row.regionCode,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listServicePackages(): Promise<ServicePackage[]> {    const rows = await this.prisma.servicePackage.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map((row) => this.mapServicePackage(row));
  }

  async getServicePackage(id: string): Promise<ServicePackage | undefined> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return undefined;
    const row = await this.prisma.servicePackage.findFirst({
      where: { tenantId: this.tenantUuid, id },
    });
    return row ? this.mapServicePackage(row) : undefined;
  }

  async createServicePackage(input: {
    tenantId: string;
    code: string;
    name: string;
    durationMonths: number;
    durationOptions?: number[];
    benefits: string[];
    customLabel?: string;
    benefitFrequencies?: Record<string, number>;
    status?: string;
    sortOrder?: number;
  }): Promise<ServicePackage> {
    const row = await this.prisma.servicePackage.create({
      data: {
        tenantId: this.tenantUuid,
        code: input.code,
        name: input.name,
        durationMonths: input.durationMonths,
        durationOptionsJson: input.durationOptions ?? [3, 6, 12],
        benefitsJson: input.benefits,
        customLabel: input.customLabel?.trim() || null,
        benefitFrequenciesJson: input.benefitFrequencies ?? {},
        status: input.status ?? 'active',
        sortOrder: input.sortOrder ?? 0,
      },
    });
    return this.mapServicePackage(row);
  }

  async updateServicePackage(
    id: string,
    patch: Partial<{
      name: string;
      durationMonths: number;
      durationOptions: number[];
      benefits: string[];
      customLabel?: string;
      benefitFrequencies?: Record<string, number>;
      status: string;
      sortOrder: number;
    }>,
  ): Promise<ServicePackage | undefined> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return undefined;
    const data: any = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.durationMonths !== undefined) data.durationMonths = patch.durationMonths;
    if (patch.durationOptions !== undefined) data.durationOptionsJson = patch.durationOptions;
    if (patch.benefits !== undefined) data.benefitsJson = patch.benefits;
    if (patch.customLabel !== undefined) data.customLabel = patch.customLabel?.trim() || null;
    if (patch.benefitFrequencies !== undefined) {
      data.benefitFrequenciesJson = patch.benefitFrequencies;
    }
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.sortOrder !== undefined) data.sortOrder = patch.sortOrder;
    const row = await this.prisma.servicePackage.update({ where: { id }, data });
    return this.mapServicePackage(row);
  }

  async listPatientServiceSubscriptions(): Promise<PatientServiceSubscription[]> {
    const rows = await this.prisma.patientServiceSubscription.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPatientServiceSubscription(row));
  }

  async getPatientServiceSubscription(
    patientId: string,
  ): Promise<PatientServiceSubscription | undefined> {
    const patientUuid = await this.patientUuid(patientId).catch(() => undefined);
    if (!patientUuid) return undefined;
    const row = await this.prisma.patientServiceSubscription.findUnique({
      where: { patientId: patientUuid },
    });
    return row ? this.mapPatientServiceSubscription(row) : undefined;
  }

  async upsertPatientServiceSubscription(input: {
    patientId: string;
    tier: 'free' | 'paid';
    packageId?: string;
    packageCode?: string;
    packageName?: string;
    startAt: string;
    endAt?: string;
    status: 'free' | 'active' | 'expired';
    benefitFrequencies?: Record<string, number>;
    renewalReminderAt?: string;
  }): Promise<PatientServiceSubscription> {
    const patientUuid = await this.patientUuid(input.patientId);
    const data = {
      tier: input.tier,
      packageId: input.packageId ?? null,
      packageCode: input.packageCode ?? null,
      packageName: input.packageName ?? null,
      startAt: new Date(input.startAt),
      endAt: input.endAt ? new Date(input.endAt) : null,
      status: input.status,
      benefitFrequenciesJson: input.benefitFrequencies ?? {},
      renewalReminderAt: input.renewalReminderAt
        ? new Date(input.renewalReminderAt)
        : null,
    };
    const row = await this.prisma.patientServiceSubscription.upsert({
      where: { patientId: patientUuid },
      create: { tenantId: this.tenantUuid, patientId: patientUuid, ...data },
      update: data,
    });
    return this.mapPatientServiceSubscription(row);
  }

  private mapServicePackage(row: any): ServicePackage {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      durationMonths: row.durationMonths,
      durationOptions: Array.isArray(row.durationOptionsJson)
        ? row.durationOptionsJson.map(Number)
        : [3, 6, 12],
      benefits: Array.isArray(row.benefitsJson)
        ? row.benefitsJson.map(String)
        : [],
      customLabel: row.customLabel ?? undefined,
      benefitFrequencies: row.benefitFrequenciesJson ?? {},
      status: row.status,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapPatientServiceSubscription(
    row: any,
  ): PatientServiceSubscription {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      tier: row.tier as 'free' | 'paid',
      packageId: row.packageId ?? undefined,
      packageCode: row.packageCode ?? undefined,
      packageName: row.packageName ?? undefined,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt?.toISOString(),
      status: row.status as 'free' | 'active' | 'expired',
      benefitFrequencies: row.benefitFrequenciesJson ?? {},
      renewalReminderAt: row.renewalReminderAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async createPatientInvite(input: {
    name: string;
    phone: string;
    organizationId: string;
    diseases: string[];
    characteristics: string[];
    managementCategories: string[];
    serviceTier?: string;
    servicePackageId?: string;
    servicePackageCode?: string;
    servicePackageName?: string;
    serviceDurationMonths?: number;
    birthDate?: string;
    sex?: string;
    idHash?: string;
    codeHash: string;
    expiresAt: string;
    createdBy: string;
  }): Promise<PatientInvite> {
    const row = await this.prisma.patientInvite.create({
      data: {
        tenantId: this.tenantUuid,
        name: input.name,
        phoneEnc: Buffer.from(input.phone, 'utf8'),
        phoneHash: sha256(input.phone),
        organizationId: input.organizationId,
        diseasesJson: input.diseases,
        characteristicsJson: input.characteristics,
        managementCategoriesJson: input.managementCategories,
        serviceTier: input.serviceTier ?? 'free',
        servicePackageId: input.servicePackageId ?? null,
        servicePackageCode: input.servicePackageCode ?? null,
        servicePackageName: input.servicePackageName ?? null,
        serviceDurationMonths: input.serviceDurationMonths ?? null,
        birthDate: input.birthDate ? new Date(input.birthDate) : null,
        sex: input.sex,
        idHash: input.idHash,
        codeHash: input.codeHash,
        expiresAt: new Date(input.expiresAt),
        createdBy: this.userUuid(input.createdBy),
      },
    });
    return this.mapPatientInvite(row);
  }

  async savePatientInvitePathway(
    id: string,
    snapshot: PatientInvitePathwaySnapshot,
  ): Promise<void> {
    await this.prisma.$executeRawUnsafe(
      `UPDATE "patient_invites" SET "pathwayJson" = $1::jsonb, "pathwayVersion" = $2 WHERE "id" = $3::uuid`,
      JSON.stringify(snapshot.pathway),
      snapshot.version,
      id,
    );
  }

  async getPatientInvitePathway(
    id: string,
  ): Promise<PatientInvitePathwaySnapshot | undefined> {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ pathwayJson: unknown; pathwayVersion: string | null }>
    >(
      `SELECT "pathwayJson", "pathwayVersion" FROM "patient_invites" WHERE "id" = $1::uuid LIMIT 1`,
      id,
    );
    const row = rows[0];
    if (!row?.pathwayJson || typeof row.pathwayJson !== 'object') {
      return undefined;
    }
    return {
      version: row.pathwayVersion ?? 'unknown',
      pathway: row.pathwayJson as Record<string, unknown>,
    };
  }

  async listPatientInvites(): Promise<PatientInvite[]> {
    const rows = await this.prisma.patientInvite.findMany({
      where: { tenantId: this.tenantUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPatientInvite(row));
  }

  async findActivePatientInvite(
    phone: string,
    codeHash: string,
  ): Promise<PatientInvite | undefined> {
    const row = await this.prisma.patientInvite.findFirst({
      where: {
        tenantId: this.tenantUuid,
        phoneHash: sha256(phone),
        codeHash,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.mapPatientInvite(row) : undefined;
  }

  async markPatientInviteUsed(
    id: string,
    patientId: string,
  ): Promise<PatientInvite | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const row = await this.prisma.patientInvite.update({
      where: { id },
      data: { usedAt: new Date(), patientId: patientUuid },
    });
    return this.mapPatientInvite(row);
  }

  async revokePatientInvite(id: string): Promise<PatientInvite | undefined> {
    const existing = await this.prisma.patientInvite.findUnique({ where: { id } });
    if (!existing) return undefined;
    const row = await this.prisma.patientInvite.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return this.mapPatientInvite(row);
  }

  async refreshPatientInvite(
    id: string,
    codeHash: string,
    expiresAt: string,
  ): Promise<PatientInvite | undefined> {
    const existing = await this.prisma.patientInvite.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.patientInvite.update({
      where: { id },
      data: {
        codeHash,
        expiresAt: new Date(expiresAt),
        revokedAt: null,
        usedAt: null,
      },
    });
    return this.mapPatientInvite(row);
  }

  async createPatientAccount(input: {
    name: string;
    phone: string;
    diseases: string[];
    organizationId: string;
    regionCode: string;
    birthDate?: string;
    sex?: string;
    idHash?: string;
  }): Promise<Patient> {
    const primaryOrgId = await this.ensureOrganizationRecord(
      input.organizationId,
    );
    const mrn = `pat-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`;
    const patient = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId: this.tenantUuid,
          phoneEnc: Buffer.from(input.phone, 'utf8'),
          phoneHash: sha256(input.phone),
          nameEnc: Buffer.from(input.name, 'utf8'),
          organizationId: input.organizationId,
          roles: { create: { roleCode: 'patient' } },
        },
      });
      return tx.patient.create({
        data: {
          tenantId: this.tenantUuid,
          userId: user.id,
          mrn,
          nameEnc: Buffer.from(input.name, 'utf8'),
          nameHash: sha256(input.name),
          sex: (input.sex as any) ?? 'unknown',
          birthDate: input.birthDate
            ? new Date(input.birthDate)
            : new Date('1970-01-01'),
          idHash: input.idHash ?? sha256(input.phone),
          phoneEnc: Buffer.from(input.phone, 'utf8'),
          regionCode: input.regionCode,
          organizationId: input.organizationId,
          residentOrgId: input.organizationId,
          primaryOrgId,
          status: 'active',
          conditions: {
            create: input.diseases.map((code) => ({
              code,
              display: DISEASE_CODES[code] ?? code,
              status: 'active',
              source: 'patient',
            })),
          },
        },
        include: { conditions: true, consents: true },
      });
    });
    if (patient.userId) {
      this.userExternalById.set(patient.userId, patient.userId);
    }
    return this.mapPatient(patient);
  }

  private mapPatientInvite(row: any): PatientInvite {
    return {
      id: row.id,
      name: row.name,
      phone: Buffer.from(row.phoneEnc ?? []).toString('utf8'),
      organizationId: row.organizationId,
      diseases: Array.isArray(row.diseasesJson)
        ? row.diseasesJson.map(String)
        : [],
      characteristics: Array.isArray(row.characteristicsJson)
        ? row.characteristicsJson.map(String)
        : [],
      managementCategories: Array.isArray(row.managementCategoriesJson)
        ? row.managementCategoriesJson.map(String)
        : [],
      serviceTier: row.serviceTier ?? 'free',
      servicePackageId: row.servicePackageId ?? undefined,
      servicePackageCode: row.servicePackageCode ?? undefined,
      servicePackageName: row.servicePackageName ?? undefined,
      serviceDurationMonths: row.serviceDurationMonths ?? undefined,
      createdBy: row.createdBy,
      codeHash: row.codeHash,
      expiresAt: row.expiresAt.toISOString(),
      usedAt: row.usedAt?.toISOString(),
      revokedAt: row.revokedAt?.toISOString(),
      patientId: row.patientId ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async addNotification(input: {
    userId: string;
    title: string;
    body: string;
    patientId?: string;
    followUpId?: string;
    link?: string;
  }): Promise<AppNotification> {
    const row = await this.prisma.notification.create({
      data: {
        userId: this.userUuid(input.userId),
        channel: 'in_app',
        template: 'in_app',
        payloadJson: {
          title: input.title,
          body: input.body,
          patientId: input.patientId,
          followUpId: input.followUpId,
          link: input.link,
        },
        status: 'sent',
        sentAt: new Date(),
      },
    });
    return this.mapNotification(row);
  }

  async listNotifications(
    userId: string,
    limit = 50,
  ): Promise<AppNotification[]> {
    const rows = await this.prisma.notification.findMany({
      where: { userId: this.userUuid(userId), channel: 'in_app' },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
    return rows.map((row) => this.mapNotification(row));
  }

  async markNotificationRead(
    id: string,
    userId: string,
  ): Promise<AppNotification | undefined> {
    const existing = await this.prisma.notification.findFirst({
      where: { id, userId: this.userUuid(userId) },
    });
    if (!existing) return undefined;
    const row = await this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date(), status: 'read' },
    });
    return this.mapNotification(row);
  }

  async countUnreadNotifications(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: {
        userId: this.userUuid(userId),
        channel: 'in_app',
        readAt: null,
      },
    });
  }

  async markAllNotificationsRead(userId: string): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: {
        userId: this.userUuid(userId),
        channel: 'in_app',
        readAt: null,
      },
      data: { readAt: new Date(), status: 'read' },
    });
    return result.count;
  }

  private mapNotification(row: any): AppNotification {
    const payload = (row.payloadJson ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      userId: this.userExternalById.get(row.userId) ?? row.userId,
      title: String(payload.title ?? ''),
      body: String(payload.body ?? ''),
      patientId: payload.patientId ? String(payload.patientId) : undefined,
      followUpId: payload.followUpId ? String(payload.followUpId) : undefined,
      link: payload.link ? String(payload.link) : undefined,
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt?.toISOString(),
    };
  }

  async createPartnerServiceRequest(
    input: Omit<
      PartnerServiceRequest,
      'id' | 'createdAt' | 'status' | 'patientName' | 'partnerOrgName'
    >,
  ): Promise<PartnerServiceRequest> {
    const patientUuid = await this.patientUuid(input.patientId);
    const row = await this.prisma.partnerServiceRequest.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: patientUuid,
        partnerOrgId: input.partnerOrgId,
        requestedBy: uuidFromString(`user:${input.requestedBy}`),
        scopesJson: input.scopes,
        note: input.note,
      },
      include: { patient: true, partnerOrg: true },
    });
    return this.mapPartnerServiceRequest(row);
  }

  async listPartnerServiceRequests(filter?: {
    partnerOrgId?: string;
    patientId?: string;
    status?: string;
  }): Promise<PartnerServiceRequest[]> {
    const patientUuid = filter?.patientId
      ? await this.patientUuid(filter.patientId)
      : undefined;
    const rows = await this.prisma.partnerServiceRequest.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter?.partnerOrgId ? { partnerOrgId: filter.partnerOrgId } : {}),
        ...(patientUuid ? { patientId: patientUuid } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
      },
      include: { patient: true, partnerOrg: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPartnerServiceRequest(row));
  }

  async acceptPartnerServiceRequest(
    id: string,
    input: { acceptedBy: string; assignmentId: string },
  ): Promise<PartnerServiceRequest | undefined> {
    const existing = await this.prisma.partnerServiceRequest.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.partnerServiceRequest.update({
      where: { id },
      data: {
        status: 'accepted',
        acceptedBy: uuidFromString(`user:${input.acceptedBy}`),
        acceptedAt: new Date(),
        assignmentId: input.assignmentId,
      },
      include: { patient: true, partnerOrg: true },
    });
    return this.mapPartnerServiceRequest(row);
  }

  async updatePartnerServiceRequestStatus(
    id: string,
    input: {
      status: 'acknowledged' | 'rejected' | 'cancelled' | 'completed';
      actorId: string;
      reason?: string;
    },
  ): Promise<PartnerServiceRequest | undefined> {
    const existing = await this.prisma.partnerServiceRequest.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const actorUuid = uuidFromString(`user:${input.actorId}`);
    const now = new Date();
    const data: any = { status: input.status };
    if (input.status === 'rejected') {
      data.rejectedBy = actorUuid;
      data.rejectedAt = now;
      data.rejectReason = input.reason;
    } else if (input.status === 'cancelled') {
      data.cancelledBy = actorUuid;
      data.cancelledAt = now;
      data.cancelReason = input.reason;
    } else {
      data.completedAt = now;
    }
    const row = await this.prisma.partnerServiceRequest.update({
      where: { id },
      data,
      include: { patient: true, partnerOrg: true },
    });
    return this.mapPartnerServiceRequest(row);
  }

  async listHealthActionCheckins(
    patientId: string,
    weekKey: string,
  ): Promise<HealthActionCheckin[]> {
    const rows = await this.prisma.patientHealthAction.findMany({
      where: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(patientId),
        weekKey,
      },
      orderBy: { actionIndex: 'asc' },
    });
    return rows.map((row) => this.mapHealthActionCheckin(row));
  }

  async upsertHealthActionCheckin(input: {
    tenantId: string;
    patientId: string;
    weekKey: string;
    actionIndex: number;
    domain: string;
    action: string;
    completed: boolean;
  }): Promise<HealthActionCheckin> {
    const patientId = await this.patientUuid(input.patientId);
    const row = await this.prisma.patientHealthAction.upsert({
      where: {
        patientId_weekKey_actionIndex: {
          patientId,
          weekKey: input.weekKey,
          actionIndex: input.actionIndex,
        },
      },
      create: {
        tenantId: this.tenantUuid,
        patientId,
        weekKey: input.weekKey,
        actionIndex: input.actionIndex,
        domain: input.domain,
        action: input.action,
        completed: input.completed,
        completedAt: input.completed ? new Date() : null,
      },
      update: {
        domain: input.domain,
        action: input.action,
        completed: input.completed,
        completedAt: input.completed ? new Date() : null,
      },
    });
    return this.mapHealthActionCheckin(row);
  }

  private mapHealthActionCheckin(row: any): HealthActionCheckin {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      weekKey: row.weekKey,
      actionIndex: row.actionIndex,
      domain: row.domain,
      action: row.action,
      completed: row.completed,
      completedAt: row.completedAt?.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listFamilyApplications(filter?: {
    patientId?: string;
    status?: string;
  }): Promise<FamilyManagementApplication[]> {
    const rows = await this.prisma.familyManagementApplication.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter?.patientId
          ? { patientId: await this.patientUuid(filter.patientId) }
          : {}),
        ...(filter?.status ? { status: filter.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapFamilyApplication(row));
  }

  async getFamilyApplication(id: string): Promise<FamilyManagementApplication | undefined> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return undefined;
    const row = await this.prisma.familyManagementApplication.findUnique({ where: { id } });
    return row ? this.mapFamilyApplication(row) : undefined;
  }

  async createFamilyApplication(input: {
    tenantId: string;
    patientId: string;
    organizationId?: string;
  }): Promise<FamilyManagementApplication> {
    const row = await this.prisma.familyManagementApplication.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(input.patientId),
        organizationId: input.organizationId,
        status: 'pending',
      },
    });
    return this.mapFamilyApplication(row);
  }

  async updateFamilyApplication(
    id: string,
    patch: Partial<{
      status: string;
      familyId: string;
      reviewedBy: string;
      reviewedAt: string;
      rejectReason: string;
    }>,
  ): Promise<FamilyManagementApplication | undefined> {
    const data: any = {};
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.familyId !== undefined) data.familyId = patch.familyId;
    if (patch.reviewedBy !== undefined) data.reviewedBy = this.userUuid(patch.reviewedBy);
    if (patch.reviewedAt !== undefined) data.reviewedAt = new Date(patch.reviewedAt);
    if (patch.rejectReason !== undefined) data.rejectReason = patch.rejectReason;
    const row = await this.prisma.familyManagementApplication.update({ where: { id }, data });
    return this.mapFamilyApplication(row);
  }

  async listFamilyMembers(filter: {
    familyId?: string;
    patientId?: string;
  }): Promise<FamilyMember[]> {
    const rows = await this.prisma.familyMember.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter.familyId ? { familyId: filter.familyId } : {}),
        ...(filter.patientId
          ? { patientId: await this.patientUuid(filter.patientId) }
          : {}),
        status: 'active',
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.mapFamilyMember(row));
  }

  async getFamilyMember(patientId: string): Promise<FamilyMember | undefined> {
    const row = await this.prisma.familyMember.findUnique({
      where: { patientId: await this.patientUuid(patientId) },
    });
    return row ? this.mapFamilyMember(row) : undefined;
  }

  async createFamilyMember(input: {
    tenantId: string;
    familyId: string;
    ownerPatientId: string;
    patientId: string;
    relationship: string;
    createdBy: string;
  }): Promise<FamilyMember> {
    const row = await this.prisma.familyMember.create({
      data: {
        tenantId: this.tenantUuid,
        familyId: input.familyId,
        ownerPatientId: await this.patientUuid(input.ownerPatientId),
        patientId: await this.patientUuid(input.patientId),
        relationship: input.relationship,
        status: 'active',
        createdBy: this.userUuid(input.createdBy),
      },
    });
    return this.mapFamilyMember(row);
  }

  async updateFamilyMember(
    id: string,
    patch: Partial<{ status: string; relationship: string; shareHealth: boolean; weeklyReportEnabled: boolean; quietHoursEnabled: boolean; quietStart: string; quietEnd: string }>,
  ): Promise<FamilyMember | undefined> {
    const data: any = {};
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.relationship !== undefined) data.relationship = patch.relationship;
    if (patch.shareHealth !== undefined) data.shareHealth = patch.shareHealth;
    if (patch.weeklyReportEnabled !== undefined) {
      data.weeklyReportEnabled = patch.weeklyReportEnabled;
    }
    if (patch.quietHoursEnabled !== undefined) {
      data.quietHoursEnabled = patch.quietHoursEnabled;
    }
    if (patch.quietStart !== undefined) data.quietStart = patch.quietStart;
    if (patch.quietEnd !== undefined) data.quietEnd = patch.quietEnd;
    const row = await this.prisma.familyMember.update({ where: { id }, data });
    return this.mapFamilyMember(row);
  }

  async createFamilyAlertDeferral(input: {
    tenantId: string;
    patientId: string;
    recipientUserId: string;
    alertId: string;
    scheduledAt: string;
  }): Promise<FamilyAlertDeferral | undefined> {
    const recipientUserId = this.userUuid(input.recipientUserId);
    const existing = await this.prisma.familyAlertDeferral.findUnique({
      where: {
        alertId_recipientUserId: {
          alertId: input.alertId,
          recipientUserId,
        },
      },
    });
    if (existing) return this.mapFamilyAlertDeferral(existing);
    const row = await this.prisma.familyAlertDeferral.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(input.patientId),
        recipientUserId,
        alertId: input.alertId,
        scheduledAt: new Date(input.scheduledAt),
      },
    });
    return this.mapFamilyAlertDeferral(row);
  }

  async listPendingFamilyAlertDeferrals(
    now: string,
  ): Promise<FamilyAlertDeferral[]> {
    const rows = await this.prisma.familyAlertDeferral.findMany({
      where: { status: 'pending', scheduledAt: { lte: new Date(now) } },
      orderBy: { scheduledAt: 'asc' },
    });
    return rows.map((row) => this.mapFamilyAlertDeferral(row));
  }

  async markFamilyAlertDeferralSent(id: string, sentAt: string): Promise<void> {
    await this.prisma.familyAlertDeferral.update({
      where: { id },
      data: { status: 'sent', sentAt: new Date(sentAt) },
    });
  }

  private mapFamilyAlertDeferral(row: any): FamilyAlertDeferral {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      recipientUserId: this.providerExternal(row.recipientUserId),
      alertId: row.alertId,
      scheduledAt: row.scheduledAt.toISOString(),
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString(),
    };
  }

  async createFamilyCareTask(input: {
    tenantId: string;
    familyId: string;
    patientId: string;
    assignedToPatientId: string;
    createdByUserId: string;
    createdByPatientId: string;
    type: string;
    sourceType?: string;
    sourceId?: string;
    title: string;
    note?: string;
    dueAt?: string;
  }): Promise<FamilyCareTask> {
    const row = await this.prisma.familyCareTask.create({
      data: {
        tenantId: this.tenantUuid,
        familyId: input.familyId,
        patientId: await this.patientUuid(input.patientId),
        assignedToPatientId: await this.patientUuid(input.assignedToPatientId),
        createdByUserId: this.userUuid(input.createdByUserId),
        createdByPatientId: await this.patientUuid(input.createdByPatientId),
        type: input.type,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        title: input.title,
        note: input.note,
        dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
      },
    });
    return this.mapFamilyCareTask(row);
  }

  async listFamilyCareTasks(filter: {
    familyId?: string;
    status?: string;
  }): Promise<FamilyCareTask[]> {
    const rows = await this.prisma.familyCareTask.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter.familyId ? { familyId: filter.familyId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => this.mapFamilyCareTask(row));
  }

  async getFamilyCareTask(id: string): Promise<FamilyCareTask | undefined> {
    const row = await this.prisma.familyCareTask.findUnique({ where: { id } });
    return row ? this.mapFamilyCareTask(row) : undefined;
  }

  async updateFamilyCareTask(
    id: string,
    patch: Partial<{
      status: string;
      completedAt?: string;
      note?: string;
      reminderCount?: number;
      lastRemindedAt?: string;
      escalatedAt?: string;
    }>,
  ): Promise<FamilyCareTask | undefined> {
    const data: any = {};
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.completedAt !== undefined) {
      data.completedAt = new Date(patch.completedAt);
    }
    if (patch.note !== undefined) data.note = patch.note;
    if (patch.reminderCount !== undefined) data.reminderCount = patch.reminderCount;
    if (patch.lastRemindedAt !== undefined) {
      data.lastRemindedAt = new Date(patch.lastRemindedAt);
    }
    if (patch.escalatedAt !== undefined) {
      data.escalatedAt = new Date(patch.escalatedAt);
    }
    const row = await this.prisma.familyCareTask.update({ where: { id }, data });
    return this.mapFamilyCareTask(row);
  }

  private mapFamilyCareTask(row: any): FamilyCareTask {
    return {
      id: row.id,
      tenantId: row.tenantId,
      familyId: row.familyId,
      patientId: this.patientExternal(row.patientId),
      assignedToPatientId: this.patientExternal(row.assignedToPatientId),
      createdByUserId: this.providerExternal(row.createdByUserId),
      createdByPatientId: this.patientExternal(row.createdByPatientId),
      type: row.type,
      sourceType: row.sourceType ?? undefined,
      sourceId: row.sourceId ?? undefined,
      title: row.title,
      note: row.note ?? undefined,
      dueAt: row.dueAt?.toISOString(),
      status: row.status,
      completedAt: row.completedAt?.toISOString(),
      reminderCount: row.reminderCount ?? 0,
      lastRemindedAt: row.lastRemindedAt?.toISOString(),
      escalatedAt: row.escalatedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapFamilyApplication(row: any): FamilyManagementApplication {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      organizationId: row.organizationId ?? undefined,
      familyId: row.familyId ?? undefined,
      status: row.status as FamilyManagementApplication['status'],
      reviewedBy: row.reviewedBy ?? undefined,
      reviewedAt: row.reviewedAt?.toISOString(),
      rejectReason: row.rejectReason ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapFamilyMember(row: any): FamilyMember {
    return {
      id: row.id,
      tenantId: row.tenantId,
      familyId: row.familyId,
      ownerPatientId: this.patientExternal(row.ownerPatientId),
      patientId: this.patientExternal(row.patientId),
      relationship: row.relationship,
      status: row.status,
      shareHealth: row.shareHealth !== false,
      weeklyReportEnabled: row.weeklyReportEnabled !== false,
      quietHoursEnabled: row.quietHoursEnabled !== false,
      quietStart: row.quietStart ?? '22:00',
      quietEnd: row.quietEnd ?? '07:00',
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listPartnerFollowUpTasks(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    prescriptionId?: string;
    status?: string;
    statuses?: string[];
  }): Promise<PartnerFollowUpTask[]> {
    const rows = await this.prisma.partnerFollowUpTask.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter.patientId
          ? { patientId: await this.patientUuid(filter.patientId) }
          : {}),
        ...(filter.partnerOrgId ? { partnerOrgId: filter.partnerOrgId } : {}),
        ...(filter.memberId ? { memberId: filter.memberId } : {}),
        ...(filter.prescriptionId ? { prescriptionId: filter.prescriptionId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.statuses?.length ? { status: { in: filter.statuses } } : {}),
      },
      orderBy: { dueAt: 'asc' },
    });
    return rows.map((row) => this.mapPartnerFollowUpTask(row));
  }

  async getPartnerFollowUpTask(id: string): Promise<PartnerFollowUpTask | undefined> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return undefined;
    }
    const row = await this.prisma.partnerFollowUpTask.findUnique({ where: { id } });
    return row ? this.mapPartnerFollowUpTask(row) : undefined;
  }

  async createPartnerFollowUpTask(input: {
    tenantId: string;
    patientId: string;
    partnerOrgId: string;
    assignmentId?: string;
    memberId?: string;
    prescriptionId?: string;
    serviceTaskId?: string;
    source: string;
    title: string;
    note: string;
    channel?: string;
    patientVisible?: boolean;
    dueAt: string;
    createdBy: string;
  }): Promise<PartnerFollowUpTask> {
    const row = await this.prisma.partnerFollowUpTask.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: await this.patientUuid(input.patientId),
        partnerOrgId: input.partnerOrgId,
        assignmentId: input.assignmentId,
        memberId: input.memberId,
        prescriptionId: input.prescriptionId,
        serviceTaskId: input.serviceTaskId,
        source: input.source,
        title: input.title,
        note: input.note,
        channel: input.channel ?? 'phone',
        patientVisible: input.patientVisible ?? false,
        dueAt: new Date(input.dueAt),
        status: 'pending',
        createdBy: input.createdBy,
      },
    });
    return this.mapPartnerFollowUpTask(row);
  }

  async updatePartnerFollowUpTask(
    id: string,
    patch: Partial<{
      status: string;
      dueAt: string | null;
      outcome: string | null;
      completionNote: string | null;
      patientResponse: string | null;
      patientRespondedAt: string | null;
      patientNote: string | null;
      patientPreferredAt: string | null;
      serviceSummary: string | null;
      nextContactAt: string | null;
      patientRating: number | null;
      patientFeedback: string | null;
      ratedAt: string | null;
      clinicianAttention: string | null;
      clinicianId: string | null;
      clinicianNote: string | null;
      clinicianReviewedAt: string | null;
      completedAt: string | null;
    }>,
  ): Promise<PartnerFollowUpTask | undefined> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return undefined;
    }
    const data: any = {};
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.dueAt !== undefined)
      data.dueAt = patch.dueAt ? new Date(patch.dueAt) : new Date();
    if (patch.outcome !== undefined) data.outcome = patch.outcome;
    if (patch.completionNote !== undefined) data.completionNote = patch.completionNote;
    if (patch.patientResponse !== undefined) data.patientResponse = patch.patientResponse;
    if (patch.patientRespondedAt !== undefined)
      data.patientRespondedAt = patch.patientRespondedAt
        ? new Date(patch.patientRespondedAt)
        : null;
    if (patch.patientNote !== undefined) data.patientNote = patch.patientNote;
    if (patch.patientPreferredAt !== undefined)
      data.patientPreferredAt = patch.patientPreferredAt
        ? new Date(patch.patientPreferredAt)
        : null;
    if (patch.serviceSummary !== undefined) data.serviceSummary = patch.serviceSummary;
    if (patch.nextContactAt !== undefined)
      data.nextContactAt = patch.nextContactAt ? new Date(patch.nextContactAt) : null;
    if (patch.patientRating !== undefined) data.patientRating = patch.patientRating;
    if (patch.patientFeedback !== undefined) data.patientFeedback = patch.patientFeedback;
    if (patch.ratedAt !== undefined)
      data.ratedAt = patch.ratedAt ? new Date(patch.ratedAt) : null;
    if (patch.clinicianAttention !== undefined)
      data.clinicianAttention = patch.clinicianAttention;
    if (patch.clinicianId !== undefined) data.clinicianId = patch.clinicianId;
    if (patch.clinicianNote !== undefined) data.clinicianNote = patch.clinicianNote;
    if (patch.clinicianReviewedAt !== undefined)
      data.clinicianReviewedAt = patch.clinicianReviewedAt
        ? new Date(patch.clinicianReviewedAt)
        : null;
    if (patch.completedAt !== undefined)
      data.completedAt = patch.completedAt ? new Date(patch.completedAt) : null;
    const row = await this.prisma.partnerFollowUpTask.update({ where: { id }, data });
    return this.mapPartnerFollowUpTask(row);
  }

  private mapPartnerFollowUpTask(row: any): PartnerFollowUpTask {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      partnerOrgId: row.partnerOrgId,
      assignmentId: row.assignmentId ?? undefined,
      memberId: row.memberId ?? undefined,
      prescriptionId: row.prescriptionId ?? undefined,
      serviceTaskId: row.serviceTaskId ?? undefined,
      source: row.source,
      title: row.title,
      note: row.note,
      channel: row.channel ?? 'phone',
      patientVisible: Boolean(row.patientVisible),
      patientResponse: row.patientResponse ?? undefined,
      patientRespondedAt: row.patientRespondedAt?.toISOString(),
      patientNote: row.patientNote ?? undefined,
      patientPreferredAt: row.patientPreferredAt?.toISOString(),
      serviceSummary: row.serviceSummary ?? undefined,
      nextContactAt: row.nextContactAt?.toISOString(),
      patientRating: row.patientRating ?? undefined,
      patientFeedback: row.patientFeedback ?? undefined,
      ratedAt: row.ratedAt?.toISOString(),
      clinicianAttention: row.clinicianAttention ?? undefined,
      clinicianId: row.clinicianId ?? undefined,
      clinicianNote: row.clinicianNote ?? undefined,
      clinicianReviewedAt: row.clinicianReviewedAt?.toISOString(),
      dueAt: row.dueAt.toISOString(),
      status: row.status as PartnerFollowUpTask['status'],
      outcome: row.outcome ?? undefined,
      completionNote: row.completionNote ?? undefined,
      completedAt: row.completedAt?.toISOString(),
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listPartnerSuggestions(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    status?: string;
    statuses?: string[];
  }): Promise<PartnerSuggestion[]> {
    const rows = await this.prisma.partnerSuggestion.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter.patientId
          ? { patientId: await this.patientUuid(filter.patientId) }
          : {}),
        ...(filter.partnerOrgId ? { partnerOrgId: filter.partnerOrgId } : {}),
        ...(filter.memberId ? { memberId: filter.memberId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.statuses?.length ? { status: { in: filter.statuses } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPartnerSuggestion(row));
  }

  async getPartnerSuggestion(
    id: string,
  ): Promise<PartnerSuggestion | undefined> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return undefined;
    }
    const row = await this.prisma.partnerSuggestion.findUnique({
      where: { id },
    });
    return row ? this.mapPartnerSuggestion(row) : undefined;
  }

  async createPartnerSuggestion(input: {
    tenantId: string;
    patientId: string;
    partnerOrgId: string;
    assignmentId: string;
    memberId?: string;
    type: string;
    title: string;
    content: Record<string, unknown>;
    sourceRefs?: string[];
  }): Promise<PartnerSuggestion> {
    const patientId = await this.patientUuid(input.patientId);
    const row = await this.prisma.partnerSuggestion.create({
      data: {
        tenantId: this.tenantUuid,
        patientId,
        partnerOrgId: input.partnerOrgId,
        assignmentId: input.assignmentId,
        memberId: input.memberId,
        type: input.type,
        title: input.title,
        contentJson: input.content as any,
        sourceRefsJson: (input.sourceRefs ?? []) as any,
        status: 'draft',
        version: 1,
      },
    });
    return this.mapPartnerSuggestion(row);
  }

  async updatePartnerSuggestion(
    id: string,
    patch: Partial<{
      title: string;
      content: Record<string, unknown>;
      sourceRefs: string[];
      status: string;
      reviewerId: string | null;
      reviewNote: string | null;
      submittedAt: string | null;
      signedAt: string | null;
      sentAt: string | null;
      version: number;
    }>,
  ): Promise<PartnerSuggestion | undefined> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return undefined;
    }
    const data: any = {};
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.content !== undefined) data.contentJson = patch.content;
    if (patch.sourceRefs !== undefined) data.sourceRefsJson = patch.sourceRefs;
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.reviewerId !== undefined) data.reviewerId = patch.reviewerId;
    if (patch.reviewNote !== undefined) data.reviewNote = patch.reviewNote;
    if (patch.submittedAt !== undefined)
      data.submittedAt = patch.submittedAt ? new Date(patch.submittedAt) : null;
    if (patch.signedAt !== undefined)
      data.signedAt = patch.signedAt ? new Date(patch.signedAt) : null;
    if (patch.sentAt !== undefined)
      data.sentAt = patch.sentAt ? new Date(patch.sentAt) : null;
    if (patch.version !== undefined) data.version = patch.version;
    const row = await this.prisma.partnerSuggestion.update({
      where: { id },
      data,
    });
    return this.mapPartnerSuggestion(row);
  }

  private mapPartnerSuggestion(row: any): PartnerSuggestion {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      partnerOrgId: row.partnerOrgId,
      assignmentId: row.assignmentId,
      memberId: row.memberId ?? undefined,
      type: row.type === 'education' ? 'education' : 'lifestyle',
      title: row.title,
      content: (row.contentJson ?? {}) as Record<string, unknown>,
      sourceRefs: Array.isArray(row.sourceRefsJson)
        ? row.sourceRefsJson.map(String)
        : [],
      status: row.status as PartnerSuggestion['status'],
      reviewerId: row.reviewerId ?? undefined,
      reviewNote: row.reviewNote ?? undefined,
      submittedAt: row.submittedAt?.toISOString(),
      signedAt: row.signedAt?.toISOString(),
      sentAt: row.sentAt?.toISOString(),
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async createPartnerEngagement(
    input: Omit<PartnerEngagement, 'id' | 'createdAt'>,
  ): Promise<PartnerEngagement> {
    const patientUuid = await this.patientUuid(input.patientId);
    const row = await this.prisma.partnerEngagement.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: patientUuid,
        partnerOrgId: input.partnerOrgId,
        assignmentId: input.assignmentId,
        memberId: input.memberId,
        type: input.type,
        outcome: input.outcome,
        note: input.note,
        nextAt: input.nextAt ? new Date(input.nextAt) : null,
      },
    });
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      partnerOrgId: row.partnerOrgId,
      assignmentId: row.assignmentId,
      memberId: row.memberId ?? undefined,
      type: row.type,
      outcome: row.outcome,
      note: row.note,
      nextAt: row.nextAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listPartnerEngagements(
    partnerOrgId: string,
  ): Promise<PartnerEngagement[]> {
    const rows = await this.prisma.partnerEngagement.findMany({
      where: { partnerOrgId, tenantId: this.tenantUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      partnerOrgId: row.partnerOrgId,
      assignmentId: row.assignmentId,
      memberId: row.memberId ?? undefined,
      type: row.type,
      outcome: row.outcome,
      note: row.note,
      nextAt: row.nextAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createPartnerEscalation(
    input: Omit<PartnerEscalation, 'id' | 'createdAt'>,
  ): Promise<PartnerEscalation> {
    const patientUuid = await this.patientUuid(input.patientId);
    const row = await this.prisma.partnerEscalation.create({
      data: {
        tenantId: this.tenantUuid,
        patientId: patientUuid,
        partnerOrgId: input.partnerOrgId,
        assignmentId: input.assignmentId,
        memberId: input.memberId,
        reason: input.reason,
        urgency: input.urgency,
        note: input.note,
        status: input.status,
      },
      include: { patient: true, partnerOrg: true },
    });
    return this.mapPartnerEscalation(row);
  }

  async listPartnerEscalations(filter?: {
    partnerOrgId?: string;
    status?: string;
  }): Promise<PartnerEscalation[]> {
    const rows = await this.prisma.partnerEscalation.findMany({
      where: {
        tenantId: this.tenantUuid,
        ...(filter?.partnerOrgId ? { partnerOrgId: filter.partnerOrgId } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
      },
      include: { patient: true, partnerOrg: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapPartnerEscalation(row));
  }

  async resolvePartnerEscalation(
    id: string,
    input: {
      resolution: string;
      resolutionNote: string;
      resolvedBy: string;
      resolvedAt: string;
    },
  ): Promise<PartnerEscalation | undefined> {
    const existing = await this.prisma.partnerEscalation.findUnique({
      where: { id },
    });
    if (!existing) return undefined;
    const row = await this.prisma.partnerEscalation.update({
      where: { id },
      data: {
        status: 'closed',
        resolution: input.resolution,
        resolutionNote: input.resolutionNote,
        resolvedBy: uuidFromString(`user:${input.resolvedBy}`),
        resolvedAt: new Date(input.resolvedAt),
      },
      include: { patient: true, partnerOrg: true },
    });
    return this.mapPartnerEscalation(row);
  }

  async addLifestyleRecord(
    input: Omit<LifestyleRecord, 'id' | 'createdAt'>,
  ): Promise<LifestyleRecord> {
    const patientUuid = await this.patientUuid(input.patientId);
    const row = await this.prisma.lifestyleRecord.create({
      data: {
        patientId: patientUuid,
        domain: input.domain,
        dataJson: input.data as any,
        recordedAt: new Date(input.recordedAt),
        source: input.source,
      },
    });
    return this.mapLifestyleRecord(row);
  }

  async listLifestyleRecords(
    patientId: string,
    limit = 100,
  ): Promise<LifestyleRecord[]> {
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.lifestyleRecord.findMany({
      where: { patientId: patientUuid },
      orderBy: { recordedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 500),
    });
    return rows.map((row) => this.mapLifestyleRecord(row));
  }

  async addMedication(
    input: Omit<Medication, 'id' | 'createdAt'>,
  ): Promise<Medication> {
    const patientUuid = await this.patientUuid(input.patientId);
    const created = await this.prisma.medication.create({
      data: {
        patientId: patientUuid,
        name: input.name,
        dose: input.dose ?? null,
        doseUnit: input.doseUnit ?? null,
        frequency: input.frequency ?? null,
        route: input.route ?? null,
        startDate: input.startDate ? new Date(input.startDate) : null,
        source: input.source,
        status: input.status,
      },
    });
    return this.mapMedication(created);
  }

  async listMedications(patientId: string): Promise<Medication[]> {
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.medication.findMany({
      where: { patientId: patientUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapMedication(row));
  }

  async stopMedication(
    id: string,
    patientId: string,
  ): Promise<Medication | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const existing = await this.prisma.medication.findFirst({
      where: { id, patientId: patientUuid },
    });
    if (!existing) return undefined;
    const updated = await this.prisma.medication.update({
      where: { id: existing.id },
      data: { status: 'stopped' },
    });
    return this.mapMedication(updated);
  }

  async getProviderProfileId(userId: string): Promise<string | undefined> {
    const userUuid = this.userUuid(userId);
    const row = await this.prisma.providerProfile.findFirst({
      where: { userId: userUuid },
      select: { id: true },
    });
    if (row) return row.id;

    // Staff accounts created from the admin console do not always carry a
    // ProviderProfile row yet. Clinical roles still need one so that follow-up
    // tasks and care-team actions can reference a provider. Create a pending
    // profile lazily; license verification remains a separate admin workflow.
    const user = await this.prisma.user.findUnique({
      where: { id: userUuid },
      include: { roles: true },
    });
    const role = user?.roles?.[0]?.roleCode;
    if (
      !user?.organizationId ||
      !['gp', 'specialist', 'health_manager'].includes(String(role))
    ) {
      return undefined;
    }
    const orgUuid = uuidFromString(`org:${user.organizationId}`);
    const org = await this.prisma.organization.findUnique({
      where: { id: orgUuid },
      select: { id: true },
    });
    if (!org) return undefined;
    try {
      const created = await this.prisma.providerProfile.create({
        data: {
          userId: userUuid,
          orgId: org.id,
          licenseNoEnc: Buffer.from('PENDING-PROFILE', 'utf8'),
          status: 'pending',
        },
        select: { id: true },
      });
      return created.id;
    } catch {
      const raced = await this.prisma.providerProfile.findFirst({
        where: { userId: userUuid },
        select: { id: true },
      });
      return raced?.id;
    }
  }

  async addFollowUp(input: Omit<FollowUp, 'id' | 'createdAt'>): Promise<FollowUp> {
    const patientUuid = await this.patientUuid(input.patientId);
    const created = await this.prisma.followUp.create({
      data: {
        patientId: patientUuid,
        type: input.type as any,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        completedAt: input.completedAt ? new Date(input.completedAt) : null,
        channel: input.channel ?? null,
        outcome: (input.outcome ?? null) as any,
        assessment: input.assessment ?? null,
        planChanges: input.planChanges ?? null,
        nextAt: input.nextAt ? new Date(input.nextAt) : null,
        providerId: this.userUuid(input.providerId),
        signedAt: input.completedAt ? new Date(input.completedAt) : null,
      },
    });
    if (input.meta) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE "follow_ups" SET "taskMetaJson" = $1::jsonb WHERE "id" = $2::uuid`,
        JSON.stringify(input.meta),
        created.id,
      );
    }
    return { ...this.mapFollowUp(created), meta: input.meta };
  }

  async reopenFollowUp(id: string, note: string): Promise<FollowUp | undefined> {
    const existing = await this.prisma.followUp.findUnique({ where: { id } });
    if (!existing) return undefined;
    const row = await this.prisma.followUp.update({
      where: { id },
      data: {
        completedAt: null,
        outcome: null,
        signedAt: null,
        planChanges: note,
      },
    });
    return this.mapFollowUp(row);
  }

  async updateFollowUp(
    id: string,
    patch: Partial<
      Pick<
        FollowUp,
        | 'scheduledAt'
        | 'completedAt'
        | 'outcome'
        | 'assessment'
        | 'planChanges'
        | 'reminderCount'
        | 'lastRemindedAt'
        | 'providerId'
      >
    >,
  ): Promise<FollowUp | undefined> {
    const existing = await this.prisma.followUp.findUnique({ where: { id } });
    if (!existing) return undefined;
    const row = await this.prisma.followUp.update({
      where: { id },
      data: {
        ...(patch.scheduledAt
          ? { scheduledAt: new Date(patch.scheduledAt) }
          : {}),
        ...(patch.completedAt
          ? { completedAt: new Date(patch.completedAt) }
          : {}),
        ...(patch.outcome ? { outcome: patch.outcome as any } : {}),
        ...(patch.assessment !== undefined
          ? { assessment: patch.assessment }
          : {}),
        ...(patch.planChanges !== undefined
          ? { planChanges: patch.planChanges }
          : {}),
        ...(patch.reminderCount !== undefined
          ? { reminderCount: patch.reminderCount }
          : {}),
        ...(patch.lastRemindedAt
          ? { lastRemindedAt: new Date(patch.lastRemindedAt) }
          : {}),
        ...(patch.providerId
          ? { providerId: this.userUuid(patch.providerId) }
          : {}),
      },
    });
    return this.mapFollowUp(row);
  }

  async listFollowUps(patientId: string): Promise<FollowUp[]> {
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.followUp.findMany({
      where: { patientId: patientUuid },
      orderBy: { createdAt: 'desc' },
    });
    const metaRows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; taskMetaJson: unknown }>
    >(
      `SELECT "id", "taskMetaJson" FROM "follow_ups" WHERE "patientId" = $1::uuid`,
      patientUuid,
    );
    const metaById = new Map(
      metaRows.map((row) => [row.id, row.taskMetaJson]),
    );
    return rows.map((row) => ({
      ...this.mapFollowUp(row),
      meta: this.parseTaskMeta(metaById.get(row.id)),
    }));
  }

  private parseTaskMeta(value: unknown): FollowUp['meta'] {
    if (!value || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    if (typeof record.taskType !== 'string') return undefined;
    const knowledgeRef =
      record.knowledgeRef && typeof record.knowledgeRef === 'object'
        ? (record.knowledgeRef as NonNullable<
            NonNullable<FollowUp['meta']>['knowledgeRef']
          >)
        : undefined;
    return {
      taskType: record.taskType as NonNullable<FollowUp['meta']>['taskType'],
      source: String(record.source ?? 'clinician') as NonNullable<
        FollowUp['meta']
      >['source'],
      planId:
        typeof record.planId === 'string' ? record.planId : undefined,
      gapId: typeof record.gapId === 'string' ? record.gapId : undefined,
      diseaseId:
        typeof record.diseaseId === 'string' ? record.diseaseId : undefined,
      knowledgeRef,
    };
  }

  async saveFollowUpResponse(
    id: string,
    response: FollowUpPatientResponse,
  ): Promise<void> {
    await this.prisma.$executeRawUnsafe(
      `UPDATE "follow_ups" SET "patientResponseJson" = $1::jsonb WHERE "id" = $2::uuid`,
      JSON.stringify(response),
      id,
    );
  }

  async getFollowUpResponse(
    id: string,
  ): Promise<FollowUpPatientResponse | undefined> {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ patientResponseJson: unknown }>
    >(
      `SELECT "patientResponseJson" FROM "follow_ups" WHERE "id" = $1::uuid LIMIT 1`,
      id,
    );
    const value = rows[0]?.patientResponseJson;
    if (!value || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    if (
      record.response !== 'acknowledged' &&
      record.response !== 'reschedule' &&
      record.response !== 'unavailable'
    ) {
      return undefined;
    }
    return {
      response: record.response,
      note: typeof record.note === 'string' ? record.note : undefined,
      respondedAt:
        typeof record.respondedAt === 'string'
          ? record.respondedAt
          : new Date().toISOString(),
    };
  }

  async addDocument(input: {
    patientId: string;
    type: string;
    mime: string;
    size: number;
    buffer: Buffer;
    metadata?: Record<string, unknown>;
    uploadedBy: string;
  }): Promise<DocumentRecord> {
    const patientUuid = await this.patientUuid(input.patientId);
    const sha256Value = sha256(input.buffer);
    const created = await this.prisma.document.create({
      data: {
        patientId: patientUuid,
        type: input.type as any,
        objectKey: `tenants/${this.config.tenantId}/patients/${input.patientId}/${sha256Value}`,
        mime: input.mime,
        size: input.size,
        sha256: sha256Value,
        metadata: (input.metadata ?? {}) as any,
        data: new Uint8Array(input.buffer),
        uploadedBy: uuidFromString(`user:${input.uploadedBy}`),
        ocrStatus: 'pending',
      },
    });
    return {
      id: created.id,
      patientId: input.patientId,
      type: created.type,
      mime: created.mime,
      size: created.size,
      sha256: created.sha256,
      objectKey: created.objectKey,
      metadata: (created.metadata ?? {}) as DocumentRecord['metadata'],
      uploadedBy: input.uploadedBy,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async listDocuments(patientId: string): Promise<DocumentRecord[]> {
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.document.findMany({
      where: { patientId: patientUuid },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      patientId,
      type: row.type,
      mime: row.mime,
      size: row.size,
      sha256: row.sha256,
      objectKey: row.objectKey,
      metadata: (row.metadata ?? {}) as DocumentRecord['metadata'],
      uploadedBy: this.userExternalById.get(row.uploadedBy) ?? row.uploadedBy,
      verifiedBy: row.verifiedBy
        ? this.userExternalById.get(row.verifiedBy) ?? row.verifiedBy
        : undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async verifyDocument(
    patientId: string,
    documentId: string,
    verifierId: string,
  ): Promise<DocumentRecord | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const row = await this.prisma.document.findFirst({
      where: { id: documentId, patientId: patientUuid },
    });
    if (!row) return undefined;
    const updated = await this.prisma.document.update({
      where: { id: row.id },
      data: { verifiedBy: uuidFromString(`user:${verifierId}`) },
    });
    return {
      id: updated.id,
      patientId,
      type: updated.type,
      mime: updated.mime,
      size: updated.size,
      sha256: updated.sha256,
      objectKey: updated.objectKey,
      metadata: (updated.metadata ?? {}) as DocumentRecord['metadata'],
      uploadedBy: this.userExternalById.get(updated.uploadedBy) ?? updated.uploadedBy,
      verifiedBy: verifierId,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async addLabResult(input: {
    patientId: string;
    documentId?: string;
    panel?: string;
    code: string;
    valueNum: number;
    unit: string;
    refRange?: string;
    collectedAt: string;
    reportedAt?: string;
    labName?: string;
  }): Promise<LabResultRecord> {
    const patientUuid = await this.patientUuid(input.patientId);
    const created = await this.prisma.labResult.create({
      data: {
        patientId: patientUuid,
        ...(input.documentId
          ? { documentId: input.documentId }
          : {}),
        panel: input.panel,
        code: input.code,
        valueNum: input.valueNum,
        unit: input.unit,
        refRange: input.refRange,
        collectedAt: new Date(input.collectedAt),
        ...(input.reportedAt ? { reportedAt: new Date(input.reportedAt) } : {}),
        labName: input.labName,
      },
    });
    return {
      id: created.id,
      patientId: input.patientId,
      documentId: created.documentId ?? undefined,
      panel: created.panel ?? undefined,
      code: created.code,
      valueNum: Number(created.valueNum),
      unit: created.unit,
      refRange: created.refRange ?? undefined,
      collectedAt: created.collectedAt.toISOString(),
      reportedAt: created.reportedAt?.toISOString(),
      labName: created.labName ?? undefined,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async listLabResults(
    patientId: string,
    documentId?: string,
  ): Promise<LabResultRecord[]> {
    const patientUuid = await this.patientUuid(patientId);
    const rows = await this.prisma.labResult.findMany({
      where: {
        patientId: patientUuid,
        ...(documentId ? { documentId } : {}),
      },
      orderBy: { collectedAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      patientId,
      documentId: row.documentId ?? undefined,
      panel: row.panel ?? undefined,
      code: row.code,
      valueNum: Number(row.valueNum),
      unit: row.unit,
      refRange: row.refRange ?? undefined,
      collectedAt: row.collectedAt.toISOString(),
      reportedAt: row.reportedAt?.toISOString(),
      labName: row.labName ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async getDocument(
    patientId: string,
    documentId: string,
  ): Promise<(DocumentRecord & { data: Buffer }) | undefined> {
    const patientUuid = await this.patientUuid(patientId);
    const row = await this.prisma.document.findFirst({
      where: { id: documentId, patientId: patientUuid },
    });
    if (!row || !row.data) return undefined;
    return {
      id: row.id,
      patientId,
      type: row.type,
      mime: row.mime,
      size: row.size,
      sha256: row.sha256,
      objectKey: row.objectKey,
      metadata: (row.metadata ?? {}) as DocumentRecord['metadata'],
      uploadedBy: this.userExternalById.get(row.uploadedBy) ?? row.uploadedBy,
      verifiedBy: row.verifiedBy
        ? this.userExternalById.get(row.verifiedBy) ?? row.verifiedBy
        : undefined,
      createdAt: row.createdAt.toISOString(),
      data: Buffer.from(row.data),
    };
  }

  async setUserPassword(id: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: this.userUuid(id) },
      data: { passwordHash },
    });
  }

  async setUserMfa(
    id: string,
    input: {
      enabled?: boolean;
      secretEnc?: string | null;
      recoveryHashes?: string | null;
    },
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: this.userUuid(id) },
      data: {
        ...(input.enabled !== undefined ? { mfaEnabled: input.enabled } : {}),
        ...(input.secretEnc !== undefined
          ? {
              mfaSecretEnc:
                input.secretEnc === null
                  ? null
                  : Buffer.from(input.secretEnc, 'utf8'),
            }
          : {}),
        ...(input.recoveryHashes !== undefined
          ? { mfaRecoveryHashes: input.recoveryHashes }
          : {}),
      },
    });
  }

  async bumpTokenVersion(id: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: this.userUuid(id) },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  async setPasswordReset(
    id: string,
    resetHash: string,
    expiresAt: string,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: this.userUuid(id) },
      data: {
        passwordResetHash: resetHash,
        passwordResetExpiresAt: new Date(expiresAt),
      },
    });
  }

  async clearPasswordReset(id: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: this.userUuid(id) },
      data: { passwordResetHash: null, passwordResetExpiresAt: null },
    });
  }

  async createPartnerMember(input: {
    partnerOrgId: string;
    name: string;
    phone: string;
    partnerRole: string;
  }): Promise<User> {
    const row = await this.prisma.user.create({
      data: {
        tenantId: this.tenantUuid,
        phoneEnc: Buffer.from(input.phone, 'utf8'),
        phoneHash: sha256(input.phone),
        nameEnc: Buffer.from(input.name, 'utf8'),
        partnerOrgId: input.partnerOrgId,
        partnerRole: input.partnerRole,
        roles: {
          create: {
            roleCode: 'health_manager',
          },
        },
      },
      include: { roles: true },
    });
    return this.mapUser(row);
  }

  async listPartnerMembers(partnerOrgId: string): Promise<User[]> {
    const rows = await this.prisma.user.findMany({
      where: { tenantId: this.tenantUuid, partnerOrgId },
      include: { roles: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.mapUser(row));
  }

  async createStaff(input: {
    name: string;
    phone: string;
    role: 'gp' | 'specialist' | 'org_admin' | 'district_admin' | 'network_admin' | 'city_admin' | 'auditor' | 'dpo';
    organizationId: string;
    email?: string;
  }): Promise<User> {
    const row = await this.prisma.user.create({
      data: {
        tenantId: this.tenantUuid,
        phoneEnc: Buffer.from(input.phone, 'utf8'),
        phoneHash: sha256(input.phone),
        nameEnc: Buffer.from(input.name, 'utf8'),
        organizationId: input.organizationId,
        email: input.email,
        accessStatus: input.email ? 'pending' : null,
        roles: { create: { roleCode: input.role } },
      },
      include: { roles: true },
    });
    return this.mapUser(row);
  }

  async updateStaffEmail(
    id: string,
    email: string,
  ): Promise<User | undefined> {
    const row = await this.prisma.user.findFirst({
      where: {
        id: this.userUuid(id),
        roles: {
          some: { roleCode: { in: ['gp', 'specialist', 'org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin', 'health_manager', 'auditor', 'dpo'] } },
        },
      },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: { email, accessStatus: 'pending', accessSyncedAt: null },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async updateStaffAccess(
    id: string,
    input: {
      accessStatus: 'pending' | 'added' | 'removed';
      accessNote?: string;
    },
  ): Promise<User | undefined> {
    const row = await this.prisma.user.findFirst({
      where: {
        id: this.userUuid(id),
        roles: {
          some: { roleCode: { in: ['gp', 'specialist', 'org_admin', 'district_admin', 'network_admin', 'city_admin'] } },
        },
      },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: {
        accessStatus: input.accessStatus,
        accessSyncedAt:
          input.accessStatus === 'pending' ? null : new Date(),
        accessNote: input.accessNote,
      },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async updateStaffName(id: string, name: string): Promise<User | undefined> {
    const row = await this.prisma.user.findFirst({
      where: {
        id: this.userUuid(id),
        roles: {
          some: {
            roleCode: {
              in: [
                'gp',
                'specialist',
                'org_admin',
                'district_admin',
                'network_admin',
                'city_admin',
              ],
            },
          },
        },
      },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: { nameEnc: Buffer.from(name, 'utf8') },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async updateStaffPhone(id: string, phone: string): Promise<User | undefined> {
    const row = await this.prisma.user.findUnique({
      where: { id: this.userUuid(id) },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: {
        phoneEnc: Buffer.from(phone, 'utf8'),
        phoneHash: sha256(phone),
        tokenVersion: { increment: 1 },
      },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async updateStaffOrganization(
    id: string,
    organizationId?: string,
  ): Promise<User | undefined> {
    const row = await this.prisma.user.findFirst({
      where: {
        id: this.userUuid(id),
        roles: {
          some: {
            roleCode: {
              in: ['gp', 'specialist', 'org_admin', 'health_manager', 'patient', 'district_admin', 'network_admin', 'city_admin'],
            },
          },
        },
      },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: { organizationId: organizationId ?? null },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async updateStaffStatus(
    id: string,
    status: 'active' | 'disabled',
  ): Promise<User | undefined> {
    const row = await this.prisma.user.findFirst({
      where: {
        id: this.userUuid(id),
        roles: {
          some: {
            roleCode: { in: ['gp', 'specialist', 'org_admin', 'district_admin', 'network_admin', 'city_admin'] },
          },
        },
      },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: { status },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async updatePartnerMemberStatus(
    partnerOrgId: string,
    memberId: string,
    status: 'active' | 'disabled',
  ): Promise<User | undefined> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        memberId,
      );
    const row = await this.prisma.user.findFirst({
      where: {
        id: isUuid ? memberId : uuidFromString(`user:${memberId}`),
        partnerOrgId,
      },
      include: { roles: true },
    });
    if (!row) return undefined;
    const updated = await this.prisma.user.update({
      where: { id: row.id },
      data: { status },
      include: { roles: true },
    });
    return this.mapUser(updated);
  }

  async findExternalPatientIdentifier(
    tenantId: string,
    sourceSystem: string,
    externalPatientId: string,
  ): Promise<ExternalPatientIdentifier | undefined> {
    const row = await this.prisma.externalPatientIdentifier.findUnique({
      where: {
        tenantId_sourceSystem_externalPatientId: {
          tenantId,
          sourceSystem,
          externalPatientId,
        },
      },
    });
    return row ? this.mapExternalPatientIdentifier(row) : undefined;
  }

  async listExternalPatientIdentifiers(
    tenantId: string,
    patientId?: string,
  ): Promise<ExternalPatientIdentifier[]> {
    const rows = await this.prisma.externalPatientIdentifier.findMany({
      where: { tenantId, ...(patientId ? { patientId } : {}) },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapExternalPatientIdentifier(row));
  }

  async createImportJob(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    requestedByRole: string;
    fileName: string;
    mimeType?: string;
    fileData: Buffer;
  }): Promise<ImportJob> {
    const row = await this.prisma.importJob.create({
      data: {
        tenantId: input.tenantId,
        organizationId: input.organizationId ?? null,
        requestedBy: input.requestedBy,
        requestedByRole: input.requestedByRole,
        fileName: input.fileName,
        mimeType: input.mimeType ?? null,
        fileData: new Uint8Array(input.fileData),
      },
    });
    return this.mapImportJob(row);
  }

  async listImportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed'>,
    limit = 20,
  ): Promise<ImportJob[]> {
    const rows = await this.prisma.importJob.findMany({
      where: { status: { in: statuses } },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
    return rows.map((row) => this.mapImportJob(row));
  }

  async getImportJob(id: string): Promise<ImportJob | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const row = await this.prisma.importJob.findUnique({ where: { id } });
    return row ? this.mapImportJob(row) : undefined;
  }

  async claimNextImportJob(): Promise<ImportJob | undefined> {
    const rows = await this.prisma.$queryRaw<any[]>`
      WITH next_job AS (
        SELECT id
        FROM "import_jobs"
        WHERE status = 'pending'
        ORDER BY "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE "import_jobs" AS job
      SET status = 'running', "startedAt" = now()
      FROM next_job
      WHERE job.id = next_job.id
      RETURNING job.*
    `;
    return rows[0] ? this.mapImportJob(rows[0]) : undefined;
  }

  async markImportJobRunning(id: string): Promise<void> {
    await this.prisma.importJob.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'running', startedAt: new Date() },
    });
  }

  async completeImportJob(
    id: string,
    input: { result: unknown; batchId?: string },
  ): Promise<void> {
    await this.prisma.importJob.update({
      where: { id },
      data: {
        status: 'completed',
        fileData: null,
        resultJson: input.result as any,
        batchId: input.batchId ?? null,
        completedAt: new Date(),
      },
    });
  }

  async failImportJob(id: string, error: string): Promise<void> {
    await this.prisma.importJob.updateMany({
      where: { id, status: { in: ['pending', 'running'] } },
      data: { status: 'failed', fileData: null, error, completedAt: new Date() },
    });
  }

  private mapImportJob(row: any): ImportJob {
    return {
      id: row.id,
      tenantId: row.tenantId,
      organizationId: row.organizationId ?? undefined,
      requestedBy: row.requestedBy,
      requestedByRole: row.requestedByRole,
      fileName: row.fileName,
      mimeType: row.mimeType ?? undefined,
      fileData: row.fileData ? Buffer.from(row.fileData) : undefined,
      status: row.status,
      result: row.resultJson ?? undefined,
      batchId: row.batchId ?? undefined,
      error: row.error ?? undefined,
      createdAt: row.createdAt.toISOString(),
      startedAt: row.startedAt?.toISOString(),
      completedAt: row.completedAt?.toISOString(),
    };
  }

  async createExportJob(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    requestedByRole: string;
    approvalRequestId?: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): Promise<ExportJob> {
    const row = await this.prisma.exportJob.create({
      data: {
        tenantId: input.tenantId,
        organizationId: input.organizationId ?? null,
        requestedBy: input.requestedBy,
        requestedByRole: input.requestedByRole,
        approvalRequestId: input.approvalRequestId ?? null,
        patientIds: input.patientIds,
        fromDate: input.fromDate ? new Date(`${input.fromDate}T00:00:00.000Z`) : null,
        toDate: input.toDate ? new Date(`${input.toDate}T00:00:00.000Z`) : null,
      },
    });
    return this.mapExportJob(row);
  }

  async listExportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed' | 'expired'>,
    limit = 100,
  ): Promise<ExportJob[]> {
    const rows = await this.prisma.exportJob.findMany({
      where: { status: { in: statuses } },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    return rows.map((row) => this.mapExportJob(row));
  }

  async markExportJobExpired(id: string): Promise<void> {
    await this.prisma.exportJob.updateMany({
      where: { id, status: 'completed' },
      data: { status: 'expired' },
    });
  }

  async acquireHeavyTask(
    scope: string,
    key: string,
    holder: string,
    maxScope: number,
    maxKey: number,
    ttlSeconds: number,
  ): Promise<string | undefined> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize acquisition for this scope across API instances.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${scope}))`;
      const now = new Date();
      await tx.heavyTaskLease.deleteMany({
        where: { expiresAt: { lte: now } },
      });
      const [scopeCount, keyCount] = await Promise.all([
        tx.heavyTaskLease.count({
          where: { scope, expiresAt: { gt: now } },
        }),
        tx.heavyTaskLease.count({
          where: { key, expiresAt: { gt: now } },
        }),
      ]);
      if (scopeCount >= maxScope || keyCount >= maxKey) return undefined;
      const lease = await tx.heavyTaskLease.create({
        data: {
          scope,
          key,
          holder,
          expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
        },
      });
      return lease.id;
    });
  }

  async releaseHeavyTask(id: string): Promise<void> {
    await this.prisma.heavyTaskLease.deleteMany({ where: { id } });
  }

  async touchWorkerHeartbeat(workerId: string): Promise<void> {
    const now = new Date();
    await this.prisma.workerHeartbeat.upsert({
      where: { workerId },
      update: { lastSeenAt: now },
      create: { workerId, lastSeenAt: now, startedAt: now },
    });
  }

  async getTaskQueueSnapshot(): Promise<TaskQueueSnapshot> {
    const [
      importPending,
      importRunning,
      exportPending,
      exportRunning,
      oldestImport,
      oldestExport,
      heartbeat,
    ] = await Promise.all([
      this.prisma.importJob.count({ where: { status: 'pending' } }),
      this.prisma.importJob.count({ where: { status: 'running' } }),
      this.prisma.exportJob.count({ where: { status: 'pending' } }),
      this.prisma.exportJob.count({ where: { status: 'running' } }),
      this.prisma.importJob.findFirst({
        where: { status: 'pending' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.prisma.exportJob.findFirst({
        where: { status: 'pending' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.prisma.workerHeartbeat.findFirst({
        orderBy: { lastSeenAt: 'desc' },
        select: { lastSeenAt: true },
      }),
    ]);
    const oldest = [oldestImport?.createdAt, oldestExport?.createdAt]
      .filter((value): value is Date => Boolean(value))
      .sort((a, b) => a.getTime() - b.getTime())[0];
    return {
      importPending,
      importRunning,
      exportPending,
      exportRunning,
      oldestPendingSeconds: oldest
        ? Math.max(0, Math.round((Date.now() - oldest.getTime()) / 1000))
        : 0,
      workerLastSeenAt: heartbeat?.lastSeenAt.toISOString(),
    };
  }

  async countActiveExportJobs(tenantId: string): Promise<number> {
    return this.prisma.exportJob.count({
      where: { tenantId, status: { in: ['pending', 'running'] } },
    });
  }

  async getExportJobFileData(id: string): Promise<Buffer | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const row = await this.prisma.exportJob.findUnique({
      where: { id },
      select: { fileData: true },
    });
    return row?.fileData ? Buffer.from(row.fileData) : undefined;
  }

  async getExportJob(id: string): Promise<ExportJob | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const row = await this.prisma.exportJob.findUnique({ where: { id } });
    return row ? this.mapExportJob(row) : undefined;
  }

  async claimNextExportJob(): Promise<ExportJob | undefined> {
    const rows = await this.prisma.$queryRaw<any[]>`
      WITH next_job AS (
        SELECT id
        FROM "export_jobs"
        WHERE status = 'pending'
        ORDER BY "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE "export_jobs" AS job
      SET status = 'running', "startedAt" = now()
      FROM next_job
      WHERE job.id = next_job.id
      RETURNING job.*
    `;
    return rows[0] ? this.mapExportJob(rows[0]) : undefined;
  }

  async markExportJobRunning(id: string): Promise<void> {
    await this.prisma.exportJob.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'running', startedAt: new Date() },
    });
  }

  async completeExportJob(
    id: string,
    input: { fileName: string; filePath?: string; fileSize: number; fileData: Buffer; expiresAt: string },
  ): Promise<void> {
    await this.prisma.exportJob.update({
      where: { id },
      data: {
        status: 'completed',
        fileName: input.fileName,
        filePath: input.filePath ?? null,
        fileSize: input.fileSize,
        fileData: new Uint8Array(input.fileData),
        completedAt: new Date(),
        expiresAt: new Date(input.expiresAt),
      },
    });
  }

  async failExportJob(id: string, error: string): Promise<void> {
    await this.prisma.exportJob.updateMany({
      where: { id, status: { in: ['pending', 'running'] } },
      data: { status: 'failed', fileData: null, error, completedAt: new Date() },
    });
  }

  private mapExportJob(row: any): ExportJob {
    return {
      id: row.id,
      tenantId: row.tenantId,
      organizationId: row.organizationId ?? undefined,
      requestedBy: row.requestedBy,
      requestedByRole: row.requestedByRole,
      approvalRequestId: row.approvalRequestId ?? undefined,
      patientIds: Array.isArray(row.patientIds) ? row.patientIds : [],
      fromDate: row.fromDate ? row.fromDate.toISOString().slice(0, 10) : undefined,
      toDate: row.toDate ? row.toDate.toISOString().slice(0, 10) : undefined,
      status: row.status,
      fileName: row.fileName ?? undefined,
      filePath: row.filePath ?? undefined,
      fileSize: row.fileSize ?? undefined,
      error: row.error ?? undefined,
      createdAt: row.createdAt.toISOString(),
      startedAt: row.startedAt?.toISOString(),
      completedAt: row.completedAt?.toISOString(),
      expiresAt: row.expiresAt?.toISOString(),
    };
  }

  async createPatientExportRequest(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): Promise<PatientExportRequest> {
    const row = await this.prisma.patientExportRequest.create({
      data: {
        tenantId: input.tenantId,
        organizationId: input.organizationId ?? null,
        requestedBy: input.requestedBy,
        patientIds: input.patientIds,
        fromDate: input.fromDate ? new Date(`${input.fromDate}T00:00:00.000Z`) : null,
        toDate: input.toDate ? new Date(`${input.toDate}T00:00:00.000Z`) : null,
      },
    });
    return this.mapPatientExportRequest(row);
  }

  async listPatientExportRequests(
    tenantId: string,
    opts?: { status?: string; requestedBy?: string },
  ): Promise<PatientExportRequest[]> {
    const rows = await this.prisma.patientExportRequest.findMany({
      where: {
        tenantId,
        ...(opts?.status ? { status: opts.status } : {}),
        ...(opts?.requestedBy ? { requestedBy: opts.requestedBy } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => this.mapPatientExportRequest(row));
  }

  async getPatientExportRequest(id: string): Promise<PatientExportRequest | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const row = await this.prisma.patientExportRequest.findUnique({ where: { id } });
    return row ? this.mapPatientExportRequest(row) : undefined;
  }

  async reviewPatientExportRequest(
    id: string,
    status: 'approved' | 'rejected',
    reviewedBy: string,
    note?: string,
  ): Promise<PatientExportRequest | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const existing = await this.prisma.patientExportRequest.findUnique({ where: { id } });
    if (!existing || existing.status !== 'pending') return undefined;
    const row = await this.prisma.patientExportRequest.update({
      where: { id },
      data: {
        status,
        reviewedBy,
        reviewedAt: new Date(),
        reviewNote: note ?? null,
      },
    });
    return this.mapPatientExportRequest(row);
  }

  async deletePatientExportRequest(id: string, requestedBy: string): Promise<boolean> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    const result = await this.prisma.patientExportRequest.deleteMany({
      where: { id, requestedBy, status: 'pending' },
    });
    return result.count > 0;
  }

  async markPatientExportRequestExported(id: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    await this.prisma.patientExportRequest.updateMany({
      where: { id, status: 'approved' },
      data: { status: 'exported' },
    });
  }

  private mapPatientExportRequest(row: any): PatientExportRequest {
    return {
      id: row.id,
      tenantId: row.tenantId,
      organizationId: row.organizationId ?? undefined,
      requestedBy: row.requestedBy,
      patientIds: Array.isArray(row.patientIds) ? row.patientIds : [],
      fromDate: row.fromDate ? row.fromDate.toISOString().slice(0, 10) : undefined,
      toDate: row.toDate ? row.toDate.toISOString().slice(0, 10) : undefined,
      status: row.status,
      reviewedBy: row.reviewedBy ?? undefined,
      reviewedAt: row.reviewedAt?.toISOString(),
      reviewNote: row.reviewNote ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async deleteExternalPatientIdentifier(id: string, tenantId: string): Promise<boolean> {
    const result = await this.prisma.externalPatientIdentifier.deleteMany({
      where: { id, tenantId },
    });
    return result.count > 0;
  }

  async createExternalPatientIdentifier(input: {
    tenantId: string;
    organizationId?: string;
    patientId: string;
    sourceSystem?: string;
    externalPatientId: string;
    createdBy?: string;
  }): Promise<ExternalPatientIdentifier> {
    const sourceSystem = input.sourceSystem ?? 'HIS';
    const existing = await this.findExternalPatientIdentifier(
      input.tenantId,
      sourceSystem,
      input.externalPatientId,
    );
    if (existing) {
      if (existing.patientId !== input.patientId) {
        throw new Error('external patient identifier already linked');
      }
      return existing;
    }
    const row = await this.prisma.externalPatientIdentifier.create({
      data: {
        tenantId: input.tenantId,
        organizationId: input.organizationId ?? null,
        patientId: input.patientId,
        sourceSystem,
        externalPatientId: input.externalPatientId,
        createdBy: input.createdBy ?? null,
      },
    });
    return this.mapExternalPatientIdentifier(row);
  }

  private mapExternalPatientIdentifier(row: any): ExternalPatientIdentifier {
    return {
      id: row.id,
      tenantId: row.tenantId,
      organizationId: row.organizationId ?? undefined,
      patientId: row.patientId,
      sourceSystem: row.sourceSystem,
      externalPatientId: row.externalPatientId,
      createdBy: row.createdBy ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createDataImportBatch(input: {
    id?: string;
    tenantId: string;
    organizationId?: string;
    uploadedBy: string;
    fileName: string;
    sourceType?: string;
    status?: string;
    totalRows: number;
    importedRows: number;
    skippedRows: number;
    errorRows: number;
    importedIds: DataImportBatch['importedIds'];
  }): Promise<DataImportBatch> {
    const row = await this.prisma.dataImportBatch.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        tenantId: input.tenantId,
        organizationId: input.organizationId ?? null,
        uploadedBy: input.uploadedBy,
        fileName: input.fileName,
        sourceType: input.sourceType ?? 'excel',
        status: input.status ?? 'completed',
        totalRows: input.totalRows,
        importedRows: input.importedRows,
        skippedRows: input.skippedRows,
        errorRows: input.errorRows,
        importedIds: input.importedIds as Prisma.InputJsonValue,
      },
    });
    return this.mapDataImportBatch(row);
  }

  async listDataImportBatches(tenantId: string, organizationId?: string, limit = 20): Promise<DataImportBatch[]> {
    const rows = await this.prisma.dataImportBatch.findMany({
      where: {
        tenantId,
        ...(organizationId ? { organizationId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
    return rows.map((row) => this.mapDataImportBatch(row));
  }

  async getDataImportBatch(id: string): Promise<DataImportBatch | undefined> {
    const row = await this.prisma.dataImportBatch.findUnique({ where: { id } });
    return row ? this.mapDataImportBatch(row) : undefined;
  }

  async markDataImportBatchRolledBack(id: string, rolledBackAt: string): Promise<DataImportBatch | undefined> {
    const row = await this.prisma.dataImportBatch.update({
      where: { id },
      data: { rolledBackAt: new Date(rolledBackAt), status: 'rolled_back' },
    }).catch(() => null);
    return row ? this.mapDataImportBatch(row) : undefined;
  }

  async deleteMeasurementsByIds(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    const result = await this.prisma.observation.deleteMany({ where: { id: { in: ids } } });
    return result.count;
  }

  async deleteLabResultsByIds(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    const result = await this.prisma.labResult.deleteMany({ where: { id: { in: ids } } });
    return result.count;
  }

  async deleteMedicationsByIds(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    const result = await this.prisma.medication.deleteMany({ where: { id: { in: ids } } });
    return result.count;
  }

  private mapDataImportBatch(row: any): DataImportBatch {
    return {
      id: row.id,
      tenantId: row.tenantId,
      organizationId: row.organizationId ?? undefined,
      uploadedBy: row.uploadedBy,
      fileName: row.fileName,
      sourceType: row.sourceType,
      status: row.status,
      totalRows: row.totalRows,
      importedRows: row.importedRows,
      skippedRows: row.skippedRows,
      errorRows: row.errorRows,
      importedIds: row.importedIds as DataImportBatch['importedIds'],
      rolledBackAt: row.rolledBackAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getUserRole(id: string): Promise<Role | undefined> {
    const row = await this.prisma.user.findUnique({
      where: { id: uuidFromString(`user:${id}`) },
      include: { roles: true },
    });
    return row ? this.mapUser(row).role : undefined;
  }

  private providerExternal(providerUuid: string): string {
    const direct = this.userExternalById.get(providerUuid);
    if (direct) return direct;
    for (const [uuid, external] of this.userExternalById) {
      if (uuidFromString(`provider:${external}`) === providerUuid) {
        return external;
      }
    }
    return providerUuid;
  }

  private async patientUuid(externalId: string): Promise<string> {
    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        externalId,
      )
    ) {
      const byId = await this.prisma.patient.findUnique({
        where: { id: externalId },
        select: { id: true },
      });
      if (byId) return byId.id;
    }
    const row = await this.prisma.patient.findFirst({
      where: { tenantId: this.tenantUuid, mrn: externalId },
      select: { id: true },
    });
    if (!row) throw new Error(`patient not found: ${externalId}`);
    return row.id;
  }

  private mapUser(row: any): User {
    const externalId = this.userExternalById.get(row.id) ?? row.id;
    const roleRow = row.roles?.[0];
    return {
      id: externalId,
      tenantId: this.config.tenantId,
      phone:
        Buffer.from(row.phoneEnc ?? []).toString('utf8') ||
        USER_PHONES[externalId] ||
        '',
      username: row.username ?? undefined,
      name: Buffer.from(row.nameEnc).toString('utf8'),
      role: (roleRow?.roleCode ?? 'patient') as Role,
      status: row.status === 'disabled' ? 'disabled' : 'active',
      patientId:
        row.patient?.mrn ??
        (externalId === 'usr-pat-001'
          ? 'pat-001'
          : externalId === 'usr-pat-002'
            ? 'pat-002'
            : undefined),
      partnerOrgId: row.partnerOrgId ?? undefined,
      partnerRole: row.partnerRole ?? undefined,
      organizationId: row.organizationId ?? undefined,
      email: row.email ?? undefined,
      passwordHash: row.passwordHash ?? undefined,
      mfaEnabled: row.mfaEnabled ?? false,
      mfaSecretEnc: row.mfaSecretEnc
        ? Buffer.from(row.mfaSecretEnc).toString('utf8')
        : undefined,
      mfaRecoveryHashes: row.mfaRecoveryHashes ?? undefined,
      tokenVersion: row.tokenVersion ?? 0,
      passwordResetHash: row.passwordResetHash ?? undefined,
      passwordResetExpiresAt: row.passwordResetExpiresAt?.toISOString(),
      accessStatus: row.accessStatus ?? undefined,
      accessSyncedAt: row.accessSyncedAt?.toISOString(),
      accessNote: row.accessNote ?? undefined,
    };
  }

  private mapPatient(row: any): Patient {
    if (row.mrn) this.patientExternalById.set(row.id, row.mrn);
    return {
      id: row.mrn ?? row.id,
      userId: this.userExternalById.get(row.userId ?? '') ?? row.userId ?? '',
      tenantId: this.config.tenantId,
      organizationId:
        row.organizationId ??
        this.orgExternalById.get(row.primaryOrgId) ??
        row.primaryOrgId,
      residentOrgId:
        row.residentOrgId ??
        row.organizationId ??
        this.orgExternalById.get(row.primaryOrgId) ??
        row.primaryOrgId,
      name: Buffer.from(row.nameEnc).toString('utf8'),
      sex: row.sex ?? undefined,
      birthDate: row.birthDate
        ? new Date(row.birthDate).toISOString().slice(0, 10)
        : undefined,
      phone: row.phoneEnc
        ? Buffer.from(row.phoneEnc).toString('utf8')
        : undefined,
      phoneMask: row.phoneEnc
        ? Buffer.from(row.phoneEnc)
            .toString('utf8')
            .replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
        : undefined,
      diseases: (row.conditions ?? [])
        .map((c: any) => DISEASE_CODES[c.code] ?? c.code)
        .filter(Boolean),
      consents: (row.consents ?? []).map((c: any) => this.mapConsent(c)),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapConsent(row: any): PatientConsent {
    return {
      id: row.id,
      purpose: row.purpose,
      version: row.version,
      scope: row.scopeJson ?? {},
      recipientOrgId: row.recipientOrgId ?? undefined,
      recipientUserId: row.recipientUserId
        ? this.userExternalById.get(row.recipientUserId) ??
          row.recipientUserId
        : undefined,
      dataScopes: row.dataScopes ?? [],
      expiresAt: row.expiresAt?.toISOString(),
      grantedAt: row.grantedAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString(),
    };
  }

  private mapObservation(row: any): Measurement {
    const raw = (row.rawValue ?? {}) as any;
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      type: row.type,
      measuredAt: row.measuredAt.toISOString(),
      source: row.source,
      values: raw.values ?? { value: Number(row.valueNum) },
      context: raw.context ?? {},
      unit: row.unit ?? undefined,
      clientRequestId: raw.clientRequestId ?? undefined,
      evaluation: raw.evaluation ?? {
        status: 'unknown',
        message: '',
        nextAction: 'none',
      },
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapPartnerOrganization(row: any): PartnerOrganization {
    return {
      id: row.id,
      tenantId: row.tenantId,
      name: row.name,
      apiKeyHash: row.apiKeyHash,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private patientDisplayName(patient: any): string | undefined {
    if (!patient) return undefined;
    if (patient.nameEnc) {
      return Buffer.from(patient.nameEnc).toString('utf8');
    }
    return patient.name ?? undefined;
  }

  private mapServiceAssignment(row: any): ServiceAssignment {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      patientName: this.patientDisplayName(row.patient),
      partnerOrgId: row.partnerOrgId,
      partnerOrgName: row.partnerOrg?.name ?? undefined,
      memberId: row.memberId ?? undefined,
      scopes: Array.isArray(row.scopesJson) ? row.scopesJson.map(String) : [],
      status: row.status,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString(),
      createdBy: this.userExternalById.get(row.createdBy) ?? row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapPartnerServiceRequest(row: any): PartnerServiceRequest {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      patientName: this.patientDisplayName(row.patient),
      partnerOrgId: row.partnerOrgId,
      partnerOrgName: row.partnerOrg?.name ?? undefined,
      requestedBy: this.userExternalById.get(row.requestedBy) ?? row.requestedBy,
      scopes: Array.isArray(row.scopesJson) ? row.scopesJson.map(String) : [],
      note: row.note,
      status: row.status,
      acceptedBy: row.acceptedBy
        ? (this.userExternalById.get(row.acceptedBy) ?? row.acceptedBy)
        : undefined,
      acceptedAt: row.acceptedAt?.toISOString(),
      assignmentId: row.assignmentId ?? undefined,
      rejectedBy: row.rejectedBy
        ? (this.userExternalById.get(row.rejectedBy) ?? row.rejectedBy)
        : undefined,
      rejectedAt: row.rejectedAt?.toISOString(),
      rejectReason: row.rejectReason ?? undefined,
      cancelledBy: row.cancelledBy
        ? (this.userExternalById.get(row.cancelledBy) ?? row.cancelledBy)
        : undefined,
      cancelledAt: row.cancelledAt?.toISOString(),
      cancelReason: row.cancelReason ?? undefined,
      completedAt: row.completedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapPartnerEscalation(row: any): PartnerEscalation {
    return {
      id: row.id,
      tenantId: row.tenantId,
      patientId: this.patientExternal(row.patientId),
      patientName: this.patientDisplayName(row.patient),
      partnerOrgId: row.partnerOrgId,
      partnerOrgName: row.partnerOrg?.name ?? undefined,
      assignmentId: row.assignmentId,
      memberId: row.memberId ?? undefined,
      reason: row.reason,
      urgency: row.urgency,
      note: row.note,
      status: row.status,
      resolution: row.resolution ?? undefined,
      resolutionNote: row.resolutionNote ?? undefined,
      resolvedBy: row.resolvedBy
        ? (this.userExternalById.get(row.resolvedBy) ?? row.resolvedBy)
        : undefined,
      resolvedAt: row.resolvedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapLifestyleRecord(row: any): LifestyleRecord {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      domain: row.domain,
      data: row.dataJson ?? {},
      recordedAt: row.recordedAt.toISOString(),
      source: row.source,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapBaseline(row: any): PatientBaseline {
    return {
      patientId: this.patientExternal(row.patientId),
      age: row.age ?? undefined,
      contactPhone: row.contactPhone ?? undefined,
      currentAddress: row.currentAddress ?? undefined,
      heightCm: row.heightCm === null ? undefined : Number(row.heightCm),
      weightKg: row.weightKg === null ? undefined : Number(row.weightKg),
      waistCm: row.waistCm === null ? undefined : Number(row.waistCm),
      sex: row.sex ?? undefined,
      smokingStatus: row.smokingStatus ?? undefined,
      alcoholUse: row.alcoholUse ?? undefined,
      allergies: Array.isArray(row.allergiesJson) ? row.allergiesJson.map(String) : [],
      familyHistory: Array.isArray(row.familyHistoryJson)
        ? row.familyHistoryJson.map(String)
        : [],
      characteristics: Array.isArray(row.characteristicsJson)
        ? row.characteristicsJson.map(String)
        : [],
      managementCategories: Array.isArray(row.managementCategoriesJson)
        ? row.managementCategoriesJson.map(String)
        : [],
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapMedication(row: any): Medication {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      name: row.name,
      dose: row.dose === null || row.dose === undefined ? undefined : Number(row.dose),
      doseUnit: row.doseUnit ?? undefined,
      frequency: row.frequency ?? undefined,
      route: row.route ?? undefined,
      startDate: row.startDate?.toISOString(),
      status: row.status === 'stopped' ? 'stopped' : 'active',
      source: row.source,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapAlertEvent(row: any): AlertEvent {
    return {
      id: row.id,
      alertId: row.alertId,
      action: row.action,
      actorId: row.actorId
        ? row.actorId === uuidFromString('user:system')
          ? 'system'
          : this.userExternalById.get(row.actorId) ?? row.actorId
        : undefined,
      note: row.note ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapFollowUp(row: any): FollowUp {
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      type: row.type,
      scheduledAt: row.scheduledAt?.toISOString(),
      completedAt: row.completedAt?.toISOString(),
      channel: row.channel ?? undefined,
      outcome: row.outcome ?? undefined,
      assessment: row.assessment ?? undefined,
      planChanges: row.planChanges ?? undefined,
      nextAt: row.nextAt?.toISOString(),
      providerId: this.providerExternal(row.providerId),
      reminderCount: row.reminderCount ?? 0,
      lastRemindedAt: row.lastRemindedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapAlert(row: any): Alert {
    const trigger = (row.triggerJson ?? {}) as any;
    return {
      id: row.id,
      patientId: this.patientExternal(row.patientId),
      severity: row.severity,
      ruleId: row.ruleId,
      ruleVersion: row.ruleVersion,
      status: row.status,
      message: trigger.message ?? '',
      trigger,
      slaDueAt: row.slaDueAt.toISOString(),
      assignedTo: row.assignedTo
        ? this.userExternalById.get(row.assignedTo) ?? row.assignedTo
        : undefined,
      acknowledgedAt: row.acknowledgedAt?.toISOString(),
      closedAt: row.closedAt?.toISOString(),
      disposition: row.disposition ?? undefined,
      closeNote: row.closeNote ?? undefined,
      snoozedUntil: row.snoozedUntil?.toISOString(),
      snoozeReason: row.snoozeReason ?? undefined,
      archivedAt: row.archivedAt?.toISOString(),
      testData: row.testData ?? false,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapAudit(row: any): AuditEntry {
    return {
      id: row.id,
      tenantId: this.config.tenantId,
      actorId: this.userExternalById.get(row.actorId) ?? row.actorId,
      actorRole: row.actorRole as Role,
      action: row.resourceType?.includes('.') ? row.resourceType : row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId ?? undefined,
      patientId: row.patientId ? this.patientExternal(row.patientId) : undefined,
      purpose: row.purpose,
      reason: row.reason ?? undefined,
      result: row.result,
      occurredAt: row.occurredAt.toISOString(),
    };
  }

  private patientExternal(patientUuid: string): string {
    const mapped = this.patientExternalById.get(patientUuid);
    if (mapped) return mapped;
    // Deterministic seed fallback for rows mapped before listPatients runs.
    for (const external of ['pat-001', 'pat-002']) {
      if (uuidFromString(`patient:${external}`) === patientUuid) return external;
    }
    return patientUuid;
  }

  private primaryValue(input: Omit<Measurement, 'id' | 'createdAt'>): number | null {
    const value =
      input.type === 'blood_pressure'
        ? input.values.systolic
        : input.type === 'glucose'
          ? input.values.value
          : input.type === 'weight'
            ? input.values.weightKg
            : input.type === 'spo2'
              ? input.values.spo2
              : null;
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  private flagFor(evaluation: any): any {
    if (evaluation.severity === 'S0') return 'critical';
    if (evaluation.status === 'above_target') return 'high';
    if (evaluation.status === 'within_target') return 'normal';
    return null;
  }
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function uuidFromString(value: string): string {
  const bytes = createHash('sha256').update(value).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function auditAction(action: string): string {
  if (action === 'login') return 'login';
  if (action.includes('.export')) return 'export';
  if (action.includes('.ack') || action.includes('.close')) return 'update';
  if (action.includes('.create') || action.includes('.grant') || action.includes('.upload')) {
    return 'create';
  }
  return 'update';
}














