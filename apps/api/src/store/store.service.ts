import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { hashPassword } from '../common/password.util';
import { AppConfigService } from '../config/app-config.service';
import { EXPORT_AUDIT_ACTIONS } from '../common/export-audit';
import { normalizeIdNumber } from '../common/id-number';
import { StoreBackend } from './store.backend';
import { PrismaStore } from './prisma.store';
import {
  Alert,
  AlertEvent,
  AlertSeverity,
  AlertStatus,
  AuditEntry,
  DataImportBatch,
  ExternalPatientIdentifier,
  PatientExportRequest,
  ExportJob,
  ImportJob,
  TaskQueueSnapshot,
  DatabaseStats,
  AuditFilter,
  AuditPage,
  AppNotification,
  DocumentRecord,
  FollowUp,
  FollowUpPatientResponse,
  LabResultRecord,
  LifestyleRecord,
  PatientInvite,
  PatientInvitePathwaySnapshot,
  ServicePackage,
  PatientServiceSubscription,
  CarePlan,
  CarePlanInput,
  Referral,
  ReferralSlot,
  LoginEvent,
  SharingAgreement,
  IntegrationEvent,
  IntegrationApiKey,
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
  PatientTransferRequest,
  PartnerOrganization,
  PartnerServiceRequest,
  PartnerEngagement,
  PartnerEscalation,
  PartnerSuggestion,
  PartnerFollowUpTask,
  FamilyManagementApplication,
  HealthActionCheckin,
  FamilyMember,
  FamilyAlertDeferral,
  FamilyCareTask,
  ServiceAssignment,
  Measurement,
  Medication,
  MeasurementType,
  Patient,
  PatientBaseline,
  PatientTarget,
  PatientConsent,
  Role,
  User,
} from './store.types';

const TENANT_ID = 'guangzhou-tianhe';

export class MemoryStore implements StoreBackend {
  private users: User[] = [];
  private patients: Patient[] = [];
  private measurements: Measurement[] = [];
  private alerts: Alert[] = [];
  private audit: AuditEntry[] = [];
  private documents: DocumentRecord[] = [];
  private documentFiles = new Map<string, Buffer>();
  private labResults: LabResultRecord[] = [];
  private followUps: FollowUp[] = [];
  private followUpResponses = new Map<string, FollowUpPatientResponse>();
  private alertEvents: AlertEvent[] = [];
  private medications: Medication[] = [];
  private baselines: PatientBaseline[] = [];
  private patientTargets = new Map<string, PatientTarget>();
  private lifestyleRecords: LifestyleRecord[] = [];
  private partnerOrganizations: PartnerOrganization[] = [];
  private serviceAssignments: ServiceAssignment[] = [];
  private notifications: AppNotification[] = [];
  private patientInvites: PatientInvite[] = [];
  private servicePackages: ServicePackage[] = [];
  private patientServiceSubscriptions: PatientServiceSubscription[] = [];
  private dataImportBatches: DataImportBatch[] = [];
  private externalPatientIdentifiers: ExternalPatientIdentifier[] = [];
  private patientExportRequests: PatientExportRequest[] = [];
  private exportJobs: ExportJob[] = [];
  private importJobs: ImportJob[] = [];
  private workerLastSeenAt?: string;
  private heavyTaskLeases: Array<{
    id: string;
    scope: string;
    key: string;
    holder: string;
    expiresAt: number;
  }> = [];
  private patientInvitePathways = new Map<string, PatientInvitePathwaySnapshot>();
  private patientIdHashes = new Map<string, string>();
  private managedOrganizations: ManagedOrganization[] = [];
  private organizationProfiles = new Map<string, OrganizationProfile>();
  private organizationProfileChanges: OrganizationProfileChange[] = [];
  private organizationFavorites: OrganizationFavorite[] = [];
  private organizationRecentVisits: OrganizationRecentVisit[] = [];
  private transferRequests: PatientTransferRequest[] = [];
  private patientCareAccess: PatientCareAccess[] = [];
  private patientHandovers: PatientHandover[] = [];
  private breakGlassAccesses: BreakGlassAccess[] = [];
  private breakGlassIncidents: BreakGlassIncident[] = [];
  private organizationOnCall: OrganizationOnCall[] = [];
  private onCallTemplates: OrganizationOnCallTemplate[] = [];
  private tenantHolidays: TenantHoliday[] = [];
  private organizationBranding = new Map<string, OrganizationBranding>();
  private carePlans: CarePlan[] = [];
  private referrals: Referral[] = [];
  private referralSlots: ReferralSlot[] = [];
  private loginEvents: LoginEvent[] = [];
  private adminMfaPolicies = new Map<
    string,
    { required: boolean; firstLoginAt?: string }
  >();
  private sharingAgreements: SharingAgreement[] = [];
  private integrationEvents: IntegrationEvent[] = [];
  private integrationApiKeys: Array<IntegrationApiKey & { keyHash: string }> =
    [];
  private patientSequence = 100;
  private partnerServiceRequests: PartnerServiceRequest[] = [];
  private partnerEngagements: PartnerEngagement[] = [];
  private partnerEscalations: PartnerEscalation[] = [];
  private partnerSuggestions: PartnerSuggestion[] = [];
  private partnerFollowUpTasks: PartnerFollowUpTask[] = [];
  private familyApplications: FamilyManagementApplication[] = [];
  private healthActions: HealthActionCheckin[] = [];
  private familyMembers: FamilyMember[] = [];
  private familyAlertDeferrals: FamilyAlertDeferral[] = [];
  private familyCareTasks: FamilyCareTask[] = [];

  constructor() {
    this.reset();
  }

  reset(): void {
    const now = new Date().toISOString();
    this.patientTargets.clear();
    this.patientHandovers = [];
    this.patientCareAccess = [];
    this.users = [
      {
        id: 'usr-pat-001',
        tenantId: TENANT_ID,
        phone: '13800000001',
        name: '张*',
        role: 'patient',
        patientId: 'pat-001',
      },
      {
        id: 'usr-pat-002',
        tenantId: TENANT_ID,
        phone: '13800000002',
        name: '李*',
        role: 'patient',
        patientId: 'pat-002',
      },
      {
        id: 'usr-gp-001',
        tenantId: TENANT_ID,
        phone: '13900000001',
        name: '李医生',
        role: 'gp',
        organizationId: 'TH-CHC-01',
      },
      {
        id: 'usr-admin-001',
        tenantId: TENANT_ID,
        phone: '13900000002',
        name: '钱管理员',
        role: 'org_admin',
        organizationId: 'TH-JNUH',
      },
      {
        id: 'usr-sys-001',
        tenantId: TENANT_ID,
        phone: '13900000000',
        name: '平台超级管理员',
        role: 'sys_admin',
      },
    ];
    // Memory backend is used by local UAT and browser E2E. Production uses
    // Prisma accounts created through the admin onboarding flow.
    const seedPasswords: Record<string, string> = {
      '13800000001': 'Patient123',
      '13800000002': 'Patient123',
      '13900000001': 'Doctor1234',
      '13900000002': 'AdminPass2026!',
      '13900000000': 'SuperPass2026!',
    };
    for (const user of this.users) {
      const password = seedPasswords[user.phone];
      if (password) user.passwordHash = hashPassword(password);
    }

    this.patients = [
      {
        id: 'pat-001',
        userId: 'usr-pat-001',
        tenantId: TENANT_ID,
        organizationId: 'TH-CHC-01',
        residentOrgId: 'TH-CHC-01',
        name: '张*',
        diseases: ['hypertension', 'type_2_diabetes', 'chronic_kidney_disease'],
        consents: [],
        createdAt: now,
      },
      {
        id: 'pat-002',
        userId: 'usr-pat-002',
        tenantId: TENANT_ID,
        organizationId: 'TH-CHC-01',
        residentOrgId: 'TH-CHC-01',
        name: '李*',
        diseases: ['hypertension'],
        consents: [
          {
            id: 'consent-pat-002-care',
            purpose: 'care',
            version: 'v1-draft',
            scope: { data: ['health'], recipients: ['care-team'] },
            dataScopes: ['all'],
            grantedAt: now,
          },
        ],
        createdAt: now,
      },
    ];

    this.measurements = [];
    this.breakGlassAccesses = [];
    this.breakGlassIncidents = [];
    this.alerts = [];
    this.audit = [];
    this.documents = [];
    this.labResults = [];
    this.followUps = [];
    this.followUpResponses.clear();
    this.alertEvents = [];
    this.medications = [];
    this.baselines = [];
    this.organizationProfiles.clear();
    this.organizationProfileChanges = [];
    this.organizationFavorites = [];
    this.organizationRecentVisits = [];
    this.lifestyleRecords = [];
    this.partnerOrganizations = [];
    this.serviceAssignments = [];
    this.notifications = [];
    this.patientInvites = [];
    this.patientInvitePathways.clear();
    this.patientIdHashes.clear();
    this.carePlans = [];
    this.referrals = [];
    this.loginEvents = [];
    this.adminMfaPolicies.clear();
    this.sharingAgreements = [];
    this.integrationEvents = [];
    this.integrationApiKeys = [];
    this.patientSequence = 100;
    this.dataImportBatches = [];
    this.externalPatientIdentifiers = [];
    this.patientExportRequests = [];
    this.exportJobs = [];
    this.importJobs = [];
    this.partnerServiceRequests = [];
    this.partnerEngagements = [];
    this.partnerEscalations = [];
    this.partnerSuggestions = [];
    this.partnerFollowUpTasks = [];
    this.familyApplications = [];
    this.healthActions = [];
    this.familyMembers = [];
    this.familyAlertDeferrals = [];
    this.familyCareTasks = [];
    this.servicePackages = [];
    this.patientServiceSubscriptions = [];
  }

  databaseStats(): DatabaseStats | null {
    return null;
  }

  findUserByPhone(phone: string): User | undefined {
    return this.users.find((u) => u.phone === phone);
  }

  getProviderProfileId(userId: string): string | undefined {
    return this.users.some((item) => item.id === userId) ? userId : undefined;
  }

  findUserByUsername(username: string): User | undefined {
    const value = String(username ?? '').trim();
    return value ? this.users.find((u) => (u as any).username === value) : undefined;
  }

  findUserByIdNumber(idNumber: string): User | undefined {
    const normalized = normalizeIdNumber(idNumber);
    if (!normalized) return undefined;
    const hash = createHash('sha256').update(normalized).digest('hex');
    const userId = this.patientIdHashes.get(hash);
    return userId ? this.users.find((u) => u.id === userId) : undefined;
  }

  findUserById(id: string): User | undefined {
    return this.users.find((u) => u.id === id);
  }

  listUsers(): User[] {
    return this.users.slice();
  }

  createPartnerMember(input: {
    partnerOrgId: string;
    name: string;
    phone: string;
    partnerRole: string;
  }): User {
    const user: User = {
      id: `usr-partner-${randomUUID()}`,
      tenantId: TENANT_ID,
      phone: input.phone,
      name: input.name,
      role: 'health_manager',
      status: 'active',
      partnerOrgId: input.partnerOrgId,
      partnerRole: input.partnerRole,
    };
    this.users.push(user);
    return user;
  }

  listPartnerMembers(partnerOrgId: string): User[] {
    return this.users.filter((user) => user.partnerOrgId === partnerOrgId);
  }

  createStaff(input: {
    name: string;
    phone: string;
    role: 'gp' | 'specialist' | 'org_admin' | 'district_admin' | 'network_admin' | 'city_admin' | 'auditor' | 'dpo';
    organizationId: string;
    email?: string;
  }): User {
    const user: User = {
      id: `usr-staff-${randomUUID()}`,
      tenantId: TENANT_ID,
      phone: input.phone,
      name: input.name,
      role: input.role,
      status: 'active',
      organizationId: input.organizationId,
      email: input.email,
      accessStatus: input.email ? 'pending' : undefined,
    };
    this.users.push(user);
    return user;
  }

  updateStaffEmail(id: string, email: string): User | undefined {
    const user = this.users.find(
      (item) =>
        item.id === id &&
        ['gp','specialist','org_admin','district_admin','network_admin','city_admin'].includes(item.role),
    );
    if (!user) return undefined;
    user.email = email;
    user.accessStatus = 'pending';
    user.accessSyncedAt = undefined;
    return { ...user };
  }

  updateStaffAccess(
    id: string,
    input: {
      accessStatus: 'pending' | 'added' | 'removed';
      accessNote?: string;
    },
  ): User | undefined {
    const user = this.users.find(
      (item) =>
        item.id === id &&
        ['gp','specialist','org_admin','district_admin','network_admin','city_admin'].includes(item.role),
    );
    if (!user) return undefined;
    user.accessStatus = input.accessStatus;
    user.accessSyncedAt =
      input.accessStatus === 'pending' ? undefined : new Date().toISOString();
    user.accessNote = input.accessNote;
    return { ...user };
  }

  updateStaffStatus(
    id: string,
    status: 'active' | 'disabled',
  ): User | undefined {
    const user = this.users.find(
      (item) =>
        item.id === id &&
        ['gp','specialist','org_admin','district_admin','network_admin','city_admin'].includes(item.role),
    );
    if (!user) return undefined;
    user.status = status;
    return { ...user };
  }

  updateStaffPhone(id: string, phone: string): User | undefined {
    const user = this.users.find((item) => item.id === id);
    if (!user) return undefined;
    user.phone = phone;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    return user;
  }

  updateStaffName(id: string, name: string): User | undefined {
    const user = this.users.find(
      (item) =>
        item.id === id &&
        ['gp', 'specialist', 'org_admin', 'district_admin', 'network_admin', 'city_admin'].includes(
          item.role,
        ),
    );
    if (!user) return undefined;
    user.name = name;
    return { ...user };
  }

  updateStaffOrganization(
    id: string,
    organizationId?: string,
  ): User | undefined {
    const user = this.users.find(
      (item) =>
        item.id === id &&
        (item.role === 'gp' ||
          item.role === 'specialist' ||
          item.role === 'org_admin' ||
          item.role === 'health_manager' ||
          item.role === 'patient'),
    );
    if (!user) return undefined;
    user.organizationId = organizationId;
    return { ...user };
  }

  updatePartnerMemberStatus(
    partnerOrgId: string,
    memberId: string,
    status: 'active' | 'disabled',
  ): User | undefined {
    const user = this.users.find(
      (item) => item.id === memberId && item.partnerOrgId === partnerOrgId,
    );
    if (!user) return undefined;
    user.status = status;
    return { ...user };
  }

  getPatientByUserId(userId: string): Patient | undefined {
    return this.patients.find((p) => p.userId === userId);
  }

  deleteOrphanPatientUser(userId: string): boolean {
    const user = this.users.find((item) => item.id === userId);
    if (
      !user ||
      user.role !== 'patient' ||
      user.passwordHash ||
      this.patients.some((item) => item.userId === userId)
    ) {
      return false;
    }
    this.users = this.users.filter((item) => item.id !== userId);
    return true;
  }

  getPatient(id: string): Patient | undefined {
    return this.patients.find((p) => p.id === id);
  }

  updatePatientOrganization(
    patientId: string,
    organizationId?: string,
  ): Patient | undefined {
    const patient = this.patients.find((p) => p.id === patientId);
    if (!patient) return undefined;
    patient.organizationId = organizationId;
    return patient;
  }

  updatePatientBasicInfo(
    patientId: string,
    input: {
      name?: string;
      phone?: string;
      sex?: string;
      birthDate?: string;
      organizationId?: string;
      idHash?: string;
    },
  ): Patient | undefined {
    const patient = this.patients.find((p) => p.id === patientId);
    if (!patient) return undefined;
    if (input.name) patient.name = input.name;
    if (input.sex) patient.sex = input.sex;
    if (input.birthDate) patient.birthDate = input.birthDate;
    if (input.phone) {
      patient.phone = input.phone;
      patient.phoneMask = input.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
    }
    if (input.organizationId) {
      patient.organizationId = input.organizationId;
      patient.residentOrgId = input.organizationId;
    }
    if (input.idHash) {
      for (const [hash, userId] of this.patientIdHashes) {
        if (userId === patient.userId) this.patientIdHashes.delete(hash);
      }
      this.patientIdHashes.set(input.idHash, patient.userId ?? '');
    }
    const user = this.users.find((item) => item.id === patient.userId);
    if (user) {
      if (input.name) user.name = input.name;
      if (input.phone) user.phone = input.phone;
      if (input.organizationId) user.organizationId = input.organizationId;
    }
    return patient;
  }

  getPatientById(id: string): Patient | undefined {
    return this.patients.find((p) => p.id === id);
  }

  addPatientCondition(
    patientId: string,
    code: string,
    _display: string,
    _onsetDate?: string,
    _source?: string,
  ): Patient | undefined {
    const patient = this.patients.find((item) => item.id === patientId);
    if (!patient) return undefined;
    if (!patient.diseases.includes(code)) patient.diseases.push(code);
    return { ...patient };
  }

  getPatientIdHash(patientId: string): string | undefined {
    const patient = this.patients.find((item) => item.id === patientId);
    if (!patient) return undefined;
    for (const [hash, userId] of this.patientIdHashes) {
      if (userId === patient.userId) return hash;
    }
    return undefined;
  }

  findPatientByIdHash(idHash: string): Patient | undefined {
    const userId = this.patientIdHashes.get(idHash);
    if (!userId) return undefined;
    return this.getPatientByUserId(userId);
  }

  listPatients(): Patient[] {
    return [...this.patients];
  }

  listConsents(patientId: string): PatientConsent[] {
    return this.getPatient(patientId)?.consents ?? [];
  }

  grantConsent(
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
  ): PatientConsent {
    const patient = this.getPatient(patientId);
    if (!patient) {
      throw new Error('patient not found');
    }
    const existing = patient.consents.find(
      (c) =>
        c.purpose === purpose &&
        !c.revokedAt &&
        c.recipientOrgId === options?.recipientOrgId,
    );
    if (existing) {
      existing.version = version;
      existing.scope = scope;
      existing.recipientUserId = options?.recipientUserId;
      existing.dataScopes = options?.dataScopes ?? ['all'];
      existing.expiresAt = options?.expiresAt;
      return existing;
    }
    const consent: PatientConsent = {
      id: randomUUID(),
      purpose,
      version,
      scope,
      recipientOrgId: options?.recipientOrgId,
      recipientUserId: options?.recipientUserId,
      dataScopes: options?.dataScopes ?? ['all'],
      expiresAt: options?.expiresAt,
      grantedAt: new Date().toISOString(),
    };
    patient.consents.push(consent);
    return consent;
  }

  revokeConsent(patientId: string, purpose: string): PatientConsent | undefined {
    const patient = this.getPatient(patientId);
    const consent = patient?.consents.find((c) => c.purpose === purpose && !c.revokedAt);
    if (consent) {
      consent.revokedAt = new Date().toISOString();
    }
    return consent;
  }

  hasConsent(patientId: string, purpose = 'care'): boolean {
    const patient = this.getPatient(patientId);
    return Boolean(
      patient?.consents.some((c) => c.purpose === purpose && !c.revokedAt),
    );
  }

  addMeasurement(input: Omit<Measurement, 'id' | 'createdAt'>): Measurement {
    const measurement: Measurement = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.measurements.push(measurement);
    return measurement;
  }

  findMeasurementByClientRequestId(
    patientId: string,
    clientRequestId?: string,
  ): Measurement | undefined {
    if (!clientRequestId) return undefined;
    return this.measurements.find(
      (m) => m.patientId === patientId && m.clientRequestId === clientRequestId,
    );
  }

  listMeasurements(
    patientId: string,
    type?: MeasurementType,
    limit?: number,
  ): Measurement[] {
    const rows = this.measurements
      .filter((m) => m.patientId === patientId && (!type || m.type === type))
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    return limit ? rows.slice(0, Math.max(0, limit)) : rows;
  }

  pageMeasurements(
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
  ): { items: Measurement[]; total: number } {
    const from = query.from ? new Date(query.from).getTime() : undefined;
    const to = query.to
      ? new Date(
          query.to.length === 10 ? `${query.to}T23:59:59.999` : query.to,
        ).getTime()
      : undefined;
    const rows = this.measurements
      .filter((m) => m.patientId === patientId && (!query.type || m.type === query.type))
      .filter(
        (m) =>
          (from === undefined || new Date(m.measuredAt).getTime() >= from) &&
          (to === undefined || new Date(m.measuredAt).getTime() <= to),
      )
      .filter(
        (m) =>
          !query.medicationState ||
          String(m.context?.bpMedicationState ?? 'unknown') ===
            query.medicationState,
      )
      .filter(
        (m) =>
          !query.timing ||
          String(m.context?.glucoseTiming ?? 'unknown') === query.timing,
      )
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    const start = (query.page - 1) * query.pageSize;
    return { items: rows.slice(start, start + query.pageSize), total: rows.length };
  }

  createAlert(
    input: Omit<Alert, 'id' | 'createdAt' | 'status'> & {
      status?: AlertStatus;
    },
  ): Alert {
    const alert: Alert = {
      ...input,
      id: randomUUID(),
      status: input.status ?? 'open',
      createdAt: new Date().toISOString(),
    };
    this.alerts.push(alert);
    return alert;
  }

  listAlerts(filter?: {
    status?: AlertStatus;
    severity?: AlertSeverity;
    includeArchived?: boolean;
    archivedOnly?: boolean;
  }): Alert[] {
    return this.alerts
      .filter(
        (a) =>
          (filter?.archivedOnly
            ? Boolean(a.archivedAt)
            : filter?.includeArchived || !a.archivedAt) &&
          (!filter?.status || a.status === filter.status) &&
          (!filter?.severity || a.severity === filter.severity),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  archiveAlerts(ids: string[], testData: boolean): number {
    const target = new Set(ids);
    let archived = 0;
    for (const alert of this.alerts) {
      if (!target.has(alert.id) || alert.archivedAt) continue;
      alert.archivedAt = new Date().toISOString();
      alert.testData = testData;
      archived += 1;
    }
    return archived;
  }

  unarchiveAlerts(ids: string[]): number {
    const target = new Set(ids);
    let restored = 0;
    for (const alert of this.alerts) {
      if (!target.has(alert.id) || !alert.archivedAt) continue;
      alert.archivedAt = undefined;
      alert.testData = false;
      restored += 1;
    }
    return restored;
  }

  getAlert(id: string): Alert | undefined {
    return this.alerts.find((a) => a.id === id);
  }

  acknowledgeAlert(id: string, userId: string): Alert | undefined {
    const alert = this.getAlert(id);
    if (!alert || alert.status !== 'open') return undefined;
    alert.status = 'acknowledged';
    alert.assignedTo = userId;
    alert.acknowledgedAt = new Date().toISOString();
    return alert;
  }

  assignAlert(id: string, userId: string): Alert | undefined {
    const alert = this.getAlert(id);
    if (!alert || alert.status === 'closed') return undefined;
    alert.assignedTo = userId;
    return alert;
  }

  snoozeAlert(
    id: string,
    userId: string,
    snoozedUntil: string,
    reason: string,
  ): Alert | undefined {
    const alert = this.getAlert(id);
    if (!alert || alert.status === 'closed') return undefined;
    alert.snoozedUntil = snoozedUntil;
    alert.snoozeReason = reason;
    alert.assignedTo = alert.assignedTo ?? userId;
    return alert;
  }

  unsnoozeAlert(id: string, userId: string): Alert | undefined {
    const alert = this.getAlert(id);
    if (!alert || alert.status === 'closed') return undefined;
    alert.snoozedUntil = undefined;
    alert.snoozeReason = undefined;
    alert.assignedTo = alert.assignedTo ?? userId;
    return alert;
  }

  closeAlert(
    id: string,
    userId: string,
    disposition: string,
    note: string,
  ): Alert | undefined {
    const alert = this.getAlert(id);
    if (!alert || alert.status === 'closed') return undefined;
    alert.status = 'closed';
    alert.assignedTo = alert.assignedTo ?? userId;
    alert.closedAt = new Date().toISOString();
    alert.disposition = disposition;
    alert.closeNote = note;
    return alert;
  }

  addAudit(
    input: Omit<AuditEntry, 'id' | 'occurredAt'>,
  ): AuditEntry {
    const entry: AuditEntry = {
      ...input,
      id: randomUUID(),
      occurredAt: new Date().toISOString(),
    };
    this.audit.push(entry);
    return entry;
  }

  listAudit(limit = 100): AuditEntry[] {
    return [...this.audit]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, limit);
  }

  queryAudit(filter: AuditFilter): AuditPage {
    const q = filter.q?.toLowerCase();
    const from = filter.from ? new Date(filter.from).getTime() : null;
    const to = filter.to ? new Date(filter.to).getTime() : null;
    const filtered = [...this.audit]
      .filter(
        (entry) =>
          (!filter.action || entry.action === filter.action) &&
          (!filter.actorId || entry.actorId === filter.actorId) &&
          (!filter.patientId || entry.patientId === filter.patientId) &&
          (!filter.format ||
            String(entry.reason ?? '')
              .toLowerCase()
              .includes(filter.format.toLowerCase())) &&
          (!filter.exportOnly ||
            (EXPORT_AUDIT_ACTIONS as readonly string[]).includes(
              entry.action,
            )) &&
          (!filter.resourceType || entry.resourceType === filter.resourceType) &&
          (from === null || new Date(entry.occurredAt).getTime() >= from) &&
          (to === null || new Date(entry.occurredAt).getTime() <= to) &&
          (!q ||
            [entry.action, entry.resourceType, entry.actorId, entry.patientId]
              .filter(Boolean)
              .some((value) => String(value).toLowerCase().includes(q))),
      )
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const offset = Math.max(filter.offset ?? 0, 0);
    return {
      total: filtered.length,
      items: filtered.slice(offset, offset + limit),
    };
  }

  addAlertEvent(input: Omit<AlertEvent, 'id' | 'createdAt'>): AlertEvent {
    const event: AlertEvent = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.alertEvents.push(event);
    return event;
  }

  listAlertEvents(alertId: string): AlertEvent[] {
    return this.alertEvents
      .filter((event) => event.alertId === alertId)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  addMedication(input: Omit<Medication, 'id' | 'createdAt'>): Medication {
    const medication: Medication = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.medications.push(medication);
    return medication;
  }

  listMedications(patientId: string): Medication[] {
    return this.medications
      .filter((item) => item.patientId === patientId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  getBaseline(patientId: string): PatientBaseline | undefined {
    return this.baselines.find((item) => item.patientId === patientId);
  }

  getPatientTargets(patientId: string): PatientTarget | undefined {
    const target = this.patientTargets.get(patientId);
    return target ? { ...target } : undefined;
  }

  upsertPatientTargets(input: {
    patientId: string;
    ldlTarget?: number;
    uricAcidTarget?: number;
    note?: string;
    updatedBy: string;
  }): PatientTarget {
    const current = this.patientTargets.get(input.patientId);
    const target: PatientTarget = {
      patientId: input.patientId,
      ldlTarget:
        input.ldlTarget !== undefined ? input.ldlTarget : current?.ldlTarget,
      uricAcidTarget:
        input.uricAcidTarget !== undefined
          ? input.uricAcidTarget
          : current?.uricAcidTarget,
      note: input.note !== undefined ? input.note : current?.note,
      updatedBy: input.updatedBy,
      updatedAt: new Date().toISOString(),
    };
    this.patientTargets.set(input.patientId, target);
    return { ...target };
  }

  clearPatientTargets(patientId: string): void {
    this.patientTargets.delete(patientId);
  }

  upsertBaseline(input: Omit<PatientBaseline, 'updatedAt'>): PatientBaseline {
    const baseline: PatientBaseline = {
      ...input,
      updatedAt: new Date().toISOString(),
    };
    const index = this.baselines.findIndex(
      (item) => item.patientId === input.patientId,
    );
    if (index >= 0) this.baselines[index] = baseline;
    else this.baselines.push(baseline);
    if (
      input.sex &&
      ['male', 'female', 'other', 'unknown'].includes(input.sex)
    ) {
      const patient = this.patients.find(
        (item) => item.id === input.patientId,
      );
      if (patient) patient.sex = input.sex;
    }
    return baseline;
  }

  addLifestyleRecord(
    input: Omit<LifestyleRecord, 'id' | 'createdAt'>,
  ): LifestyleRecord {
    const record: LifestyleRecord = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.lifestyleRecords.push(record);
    return record;
  }

  listLifestyleRecords(patientId: string, limit = 100): LifestyleRecord[] {
    return this.lifestyleRecords
      .filter((record) => record.patientId === patientId)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
      .slice(0, limit);
  }

  createPartnerOrganization(input: {
    name: string;
    apiKeyHash: string;
  }): PartnerOrganization {
    const organization: PartnerOrganization = {
      id: `partner-${randomUUID()}`,
      tenantId: TENANT_ID,
      name: input.name,
      apiKeyHash: input.apiKeyHash,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    this.partnerOrganizations.push(organization);
    return organization;
  }

  listPartnerOrganizations(): PartnerOrganization[] {
    return this.partnerOrganizations.slice();
  }

  findPartnerOrganizationByApiKeyHash(
    apiKeyHash: string,
  ): PartnerOrganization | undefined {
    return this.partnerOrganizations.find(
      (org) => org.apiKeyHash === apiKeyHash && org.status === 'active',
    );
  }

  getPartnerOrganization(id: string): PartnerOrganization | undefined {
    return this.partnerOrganizations.find((org) => org.id === id);
  }

  updatePartnerOrganizationStatus(
    id: string,
    status: string,
  ): PartnerOrganization | undefined {
    const org = this.partnerOrganizations.find((item) => item.id === id);
    if (!org) return undefined;
    org.status = status;
    return { ...org };
  }

  rotatePartnerOrganizationApiKey(
    id: string,
    apiKeyHash: string,
  ): PartnerOrganization | undefined {
    const org = this.partnerOrganizations.find((item) => item.id === id);
    if (!org) return undefined;
    org.apiKeyHash = apiKeyHash;
    return { ...org };
  }

  createServiceAssignment(input: {
    patientId: string;
    partnerOrgId: string;
    memberId?: string;
    scopes: string[];
    startsAt: string;
    endsAt?: string;
    createdBy: string;
  }): ServiceAssignment {
    const patient = this.getPatient(input.patientId);
    const partner = this.getPartnerOrganization(input.partnerOrgId);
    const member = input.memberId
      ? this.users.find(
          (user) =>
            user.id === input.memberId &&
            user.partnerOrgId === input.partnerOrgId,
        )
      : undefined;
    if (!patient) throw new Error('Patient not found');
    if (!partner) throw new Error('Partner organization not found');
    if (input.memberId && !member) throw new Error('Partner member not found');
    const assignment: ServiceAssignment = {
      id: randomUUID(),
      tenantId: TENANT_ID,
      patientId: patient.id,
      patientName: patient.name,
      partnerOrgId: partner.id,
      partnerOrgName: partner.name,
      memberId: input.memberId,
      memberName: member?.name,
      scopes: input.scopes,
      status: 'active',
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString(),
    };
    this.serviceAssignments.push(assignment);
    return assignment;
  }

  listServiceAssignments(partnerOrgId?: string): ServiceAssignment[] {
    return this.serviceAssignments
      .filter((item) => !partnerOrgId || item.partnerOrgId === partnerOrgId)
      .map((item) => ({ ...item }));
  }

  updateServiceAssignmentStatus(
    id: string,
    status: string,
  ): ServiceAssignment | undefined {
    const assignment = this.serviceAssignments.find((item) => item.id === id);
    if (!assignment) return undefined;
    assignment.status = status;
    return { ...assignment };
  }

  listCarePlans(patientId: string): CarePlan[] {
    return this.carePlans
      .filter((plan) => plan.patientId === patientId)
      .sort((a, b) => b.version - a.version)
      .map((plan) => ({ ...plan }));
  }

  getCarePlan(id: string): CarePlan | undefined {
    const plan = this.carePlans.find((item) => item.id === id);
    return plan ? { ...plan } : undefined;
  }

  getActiveCarePlan(patientId: string): CarePlan | undefined {
    const plan = this.carePlans.find(
      (item) => item.patientId === patientId && item.status === 'active',
    );
    return plan ? { ...plan } : undefined;
  }

  createCarePlan(input: {
    patientId: string;
    createdBy: string;
    plan: CarePlanInput;
  }): CarePlan {
    const version =
      Math.max(
        0,
        ...this.carePlans
          .filter((plan) => plan.patientId === input.patientId)
          .map((plan) => plan.version),
      ) + 1;
    const now = new Date().toISOString();
    const plan: CarePlan = {
      id: randomUUID(),
      patientId: input.patientId,
      title: input.plan.title?.trim() || '慢病管理计划',
      version,
      status: 'draft',
      createdBy: input.createdBy,
      goals: input.plan.goals ?? [],
      monitoring: input.plan.monitoring ?? [],
      lifestyle: input.plan.lifestyle ?? [],
      education: input.plan.education ?? [],
      followUp: input.plan.followUp,
      escalation: input.plan.escalation,
      notes: input.plan.notes,
      dietPlan: input.plan.dietPlan,
      createdAt: now,
      updatedAt: now,
    };
    this.carePlans.push(plan);
    return { ...plan };
  }

  updateCarePlan(
    id: string,
    plan: CarePlanInput,
  ): CarePlan | undefined {
    const existing = this.carePlans.find((item) => item.id === id);
    if (!existing || existing.status !== 'draft') return undefined;
    existing.title = plan.title?.trim() || existing.title;
    existing.goals = plan.goals ?? existing.goals;
    existing.monitoring = plan.monitoring ?? existing.monitoring;
    existing.lifestyle = plan.lifestyle ?? existing.lifestyle;
    existing.education = plan.education ?? existing.education;
    existing.followUp = plan.followUp;
    existing.escalation = plan.escalation;
    existing.notes = plan.notes;
    if (plan.dietPlan) existing.dietPlan = plan.dietPlan;
    existing.updatedAt = new Date().toISOString();
    return { ...existing };
  }

  signCarePlan(
    id: string,
    approvedBy: string,
    followUp?: Omit<FollowUp, 'id' | 'createdAt'>,
  ): CarePlan | undefined {
    const existing = this.carePlans.find((item) => item.id === id);
    if (!existing || existing.status !== 'draft') return undefined;
    for (const plan of this.carePlans) {
      if (plan.patientId === existing.patientId && plan.status === 'active') {
        plan.status = 'superseded';
        plan.updatedAt = new Date().toISOString();
      }
    }
    const now = new Date().toISOString();
    existing.status = 'active';
    existing.approvedBy = approvedBy;
    existing.signedAt = now;
    existing.startAt = now;
    existing.updatedAt = now;
    if (followUp) this.addFollowUp(followUp);
    return { ...existing };
  }

  listReferrals(patientId: string): Referral[] {
    return this.referrals
      .filter((item) => item.patientId === patientId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => ({ ...item, events: [...item.events] }));
  }

  getReferral(id: string): Referral | undefined {
    const item = this.referrals.find((referral) => referral.id === id);
    return item ? { ...item, events: [...item.events] } : undefined;
  }

  listReferralInbox(orgId: string): Referral[] {
    return this.referrals
      .filter(
        (item) =>
          item.toOrgId === orgId &&
          (item.status === 'sent' || item.status === 'accepted'),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => ({ ...item, events: [...item.events] }));
  }

  createReferral(input: {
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
  }): Referral {
    const now = new Date().toISOString();
    const referral: Referral = {
      id: randomUUID(),
      patientId: input.patientId,
      fromOrgId: input.fromOrgId,
      toOrgId: input.toOrgId,
      reason: input.reason,
      urgency: input.urgency,
      summary: input.summary,
      status: 'sent',
      direction: input.direction,
      fromOrgLevel: input.fromOrgLevel,
      toOrgLevel: input.toOrgLevel,
      networkId: input.networkId,
      inNetwork: input.inNetwork,
      episodeId: input.episodeId,
      parentReferralId: input.parentReferralId,
      returnPlan: input.returnPlan,
      followUpAt: input.followUpAt,
      createdBy: input.createdBy,
      events: [
        {
          id: randomUUID(),
          action: 'sent',
          actorId: input.createdBy,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    this.referrals.push(referral);
    return { ...referral, events: [...referral.events] };
  }

  acceptReferral(
    id: string,
    acceptedBy: string,
    orgId: string,
  ): Referral | undefined {
    const referral = this.referrals.find(
      (item) =>
        item.id === id &&
        item.toOrgId === orgId &&
        item.status === 'sent',
    );
    if (!referral) return undefined;
    const now = new Date().toISOString();
    referral.status = 'accepted';
    referral.acceptedBy = acceptedBy;
    referral.acceptedAt = now;
    referral.updatedAt = now;
    referral.events.push({
      id: randomUUID(),
      action: 'accepted',
      actorId: acceptedBy,
      createdAt: now,
    });
    return { ...referral, events: [...referral.events] };
  }

  listAllReferrals(): Referral[] {
    return this.referrals.map((item) => ({
      ...item,
      events: [...item.events],
    }));
  }

  listReferralSlots(orgId: string): ReferralSlot[] {
    return this.referralSlots
      .filter((slot) => slot.orgId === orgId)
      .sort(
        (a, b) =>
          new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
      )
      .map((slot) => ({ ...slot }));
  }

  createReferralSlot(input: {
    orgId: string;
    department: string;
    doctorId?: string;
    startsAt: string;
    endsAt?: string;
    capacity: number;
  }): ReferralSlot {
    const slot: ReferralSlot = {
      id: randomUUID(),
      orgId: input.orgId,
      department: input.department,
      doctorId: input.doctorId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      capacity: input.capacity,
      booked: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    this.referralSlots.push(slot);
    return { ...slot };
  }

  reserveReferralSlot(id: string, orgId: string): ReferralSlot | undefined {
    const slot = this.referralSlots.find(
      (item) => item.id === id && item.orgId === orgId,
    );
    if (!slot || slot.status !== 'active' || slot.booked >= slot.capacity) {
      return undefined;
    }
    slot.booked += 1;
    return { ...slot };
  }

  releaseReferralSlot(id: string, orgId: string): ReferralSlot | undefined {
    const slot = this.referralSlots.find(
      (item) => item.id === id && item.orgId === orgId,
    );
    if (!slot || slot.booked <= 0) return undefined;
    slot.booked -= 1;
    return { ...slot };
  }

  updateReferral(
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
  ): Referral | undefined {
    const referral = this.referrals.find((item) => item.id === id);
    if (!referral) return undefined;
    Object.assign(referral, patch);
    referral.updatedAt = new Date().toISOString();
    return { ...referral, events: [...referral.events] };
  }

  scheduleReferral(
    id: string,
    input: {
      appointmentAt: string;
      toDepartment?: string;
      toDoctorId?: string;
      scheduledBy?: string;
    },
    orgId: string,
  ): Referral | undefined {
    const referral = this.referrals.find(
      (item) =>
        item.id === id &&
        item.toOrgId === orgId &&
        ['sent', 'accepted'].includes(item.status),
    );
    if (!referral) return undefined;
    const now = new Date().toISOString();
    referral.status = 'scheduled';
    referral.appointmentAt = input.appointmentAt;
    referral.toDepartment = input.toDepartment;
    referral.toDoctorId = input.toDoctorId;
    referral.appointmentStatus = 'scheduled';
    referral.patientConfirmedAt = undefined;
    referral.appointmentCancelledAt = undefined;
    referral.appointmentCancelReason = undefined;
    referral.appointmentRemindedAt = undefined;
    referral.visitStatus = 'scheduled';
    referral.checkedInAt = undefined;
    referral.visitedAt = undefined;
    referral.noShowAt = undefined;
    referral.updatedAt = now;
    referral.events.push({
      id: randomUUID(),
      action: 'scheduled',
      actorId: input.scheduledBy ?? input.toDoctorId,
      note: JSON.stringify({
        appointmentAt: input.appointmentAt,
        toDepartment: input.toDepartment,
        toDoctorId: input.toDoctorId,
      }),
      createdAt: now,
    });
    return { ...referral, events: [...referral.events] };
  }

  completeReferral(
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
  ): Referral | undefined {
    const referral = this.referrals.find(
      (item) =>
        item.id === id &&
        item.toOrgId === orgId &&
        (item.status === 'accepted' || item.status === 'scheduled'),
    );
    if (!referral) return undefined;
    const now = new Date().toISOString();
    referral.status = 'completed';
    referral.outcome = outcome;
    referral.diagnosis = report?.diagnosis;
    referral.treatment = report?.treatment;
    referral.medicationPlan = report?.medicationPlan;
    referral.returnPlan = report?.returnPlan;
    referral.followUpAt = report?.followUpAt;
    referral.closedAt = now;
    referral.updatedAt = now;
    referral.events.push({
      id: randomUUID(),
      action: 'completed',
      note: outcome,
      createdAt: now,
    });
    return { ...referral, events: [...referral.events] };
  }

  declineReferral(
    id: string,
    reason: string,
    orgId: string,
  ): Referral | undefined {
    const referral = this.referrals.find(
      (item) =>
        item.id === id &&
        item.toOrgId === orgId &&
        item.status === 'sent',
    );
    if (!referral) return undefined;
    const now = new Date().toISOString();
    referral.status = 'declined';
    referral.outcome = reason;
    referral.closedAt = now;
    referral.updatedAt = now;
    referral.events.push({
      id: randomUUID(),
      action: 'declined',
      note: reason,
      createdAt: now,
    });
    return { ...referral, events: [...referral.events] };
  }

  addLoginEvent(input: {
    userId?: string;
    phone: string;
    role?: string;
    result: 'success' | 'failed' | 'blocked';
    reason?: string;
    ip?: string;
    userAgent?: string;
  }): LoginEvent {
    const event: LoginEvent = {
      id: randomUUID(),
      userId: input.userId,
      phoneHash: createHash('sha256').update(input.phone).digest('hex'),
      phoneMask: input.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      role: input.role,
      result: input.result,
      reason: input.reason,
      ip: input.ip,
      userAgent: input.userAgent,
      createdAt: new Date().toISOString(),
    };
    this.loginEvents.push(event);
    return { ...event };
  }

  listLoginEvents(filter: {
    phone?: string;
    result?: string;
    days?: number;
    limit?: number;
  }): LoginEvent[] {
    const since = Date.now() - (filter.days ?? 7) * 86400_000;    const phoneHash = filter.phone
      ? createHash('sha256').update(filter.phone).digest('hex')
      : undefined;
    return this.loginEvents
      .filter(
        (event) =>
          new Date(event.createdAt).getTime() >= since &&
          (!filter.result || event.result === filter.result) &&
          (!phoneHash || event.phoneHash === phoneHash),
      )
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.min(filter.limit ?? 200, 500))
      .map((event) => ({ ...event }));
  }

  getAdminMfaPolicy(userId: string): {
    required: boolean;
    firstLoginAt?: string;
  } {
    return (
      this.adminMfaPolicies.get(userId) ?? {
        required: false,
      }
    );
  }

  setAdminMfaPolicy(
    userId: string,
    input: { required?: boolean; firstLoginAt?: string },
  ): void {
    const current = this.adminMfaPolicies.get(userId) ?? {
      required: false,
    };
    this.adminMfaPolicies.set(userId, {
      required: input.required ?? current.required,
      firstLoginAt: input.firstLoginAt ?? current.firstLoginAt,
    });
  }

  getFirstSuccessfulLogin(userId: string): string | undefined {
    return this.loginEvents
      .filter((event) => event.result === 'success' && event.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]?.createdAt;
  }

  listSharingAgreements(): SharingAgreement[] {
    return this.sharingAgreements
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => ({ ...item }));
  }

  createSharingAgreement(input: {
    fromOrgId: string;
    toOrgId: string;
    agreementType: string;
    validFrom?: string;
    validTo?: string;
    note?: string;
    createdBy: string;
  }): SharingAgreement {
    const now = new Date().toISOString();
    const agreement: SharingAgreement = {
      id: randomUUID(),
      fromOrgId: input.fromOrgId,
      toOrgId: input.toOrgId,
      agreementType: input.agreementType,
      status: 'active',
      validFrom: input.validFrom ?? now,
      validTo: input.validTo,
      note: input.note,
      createdBy: input.createdBy,
      createdAt: now,
    };
    this.sharingAgreements.push(agreement);
    return { ...agreement };
  }

  revokeSharingAgreement(id: string): SharingAgreement | undefined {
    const agreement = this.sharingAgreements.find((item) => item.id === id);
    if (!agreement) return undefined;
    agreement.status = 'revoked';
    return { ...agreement };
  }

  addIntegrationEvent(input: {
    eventType: string;
    resourceType: string;
    resourceId: string;
    payload: Record<string, unknown>;
  }): IntegrationEvent {
    const event: IntegrationEvent = {
      id: randomUUID(),
      eventType: input.eventType,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      payload: input.payload,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.integrationEvents.push(event);
    return { ...event };
  }

  listIntegrationEvents(): IntegrationEvent[] {
    return this.integrationEvents
      .filter((item) => item.status === 'pending')
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => ({ ...item }));
  }

  ackIntegrationEvent(id: string): IntegrationEvent | undefined {
    const event = this.integrationEvents.find((item) => item.id === id);
    if (!event) return undefined;
    event.status = 'delivered';
    event.deliveredAt = new Date().toISOString();
    return { ...event };
  }

  createIntegrationApiKey(input: {
    name: string;
    keyHash: string;
    prefix: string;
    createdBy: string;
  }): IntegrationApiKey {
    const record = {
      id: randomUUID(),
      name: input.name,
      prefix: input.prefix,
      status: 'active',
      createdAt: new Date().toISOString(),
      keyHash: input.keyHash,
    };
    this.integrationApiKeys.push(record);
    const { keyHash: _keyHash, ...view } = record;
    return { ...view };
  }

  listIntegrationApiKeys(): IntegrationApiKey[] {
    return this.integrationApiKeys.map(({ keyHash, ...item }) => ({ ...item }));
  }

  findActiveIntegrationApiKey(
    keyHash: string,
  ): IntegrationApiKey | undefined {
    const record = this.integrationApiKeys.find(
      (item) => item.status === 'active' && item.keyHash === keyHash,
    );
    if (!record) return undefined;
    record.lastUsedAt = new Date().toISOString();
    const { keyHash: _keyHash, ...item } = record;
    return { ...item };
  }

  revokeIntegrationApiKey(id: string): IntegrationApiKey | undefined {
    const record = this.integrationApiKeys.find((item) => item.id === id);
    if (!record) return undefined;
    record.status = 'revoked';
    const { keyHash: _keyHash, ...item } = record;
    return { ...item };
  }

  listOrganizationOnCall(organizationId?: string): OrganizationOnCall[] {
    return this.organizationOnCall.filter(
      (item) => !organizationId || item.organizationId === organizationId,
    );
  }

  upsertOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): OrganizationOnCall {
    const existing = this.organizationOnCall.find(
      (item) =>
        item.organizationId === input.organizationId &&
        item.userId === input.userId &&
        item.active,
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.weekdays = input.weekdays ?? existing.weekdays;
      existing.startMinute = input.startMinute ?? existing.startMinute;
      existing.endMinute = input.endMinute ?? existing.endMinute;
      existing.updatedAt = now;
      return existing;
    }
    const onCall: OrganizationOnCall = {
      id: randomUUID(),
      organizationId: input.organizationId,
      userId: input.userId,
      weekdays: input.weekdays ?? '1,2,3,4,5,6,7',
      startMinute: input.startMinute ?? 0,
      endMinute: input.endMinute ?? 1440,
      active: true,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.organizationOnCall.push(onCall);
    return onCall;
  }

  addOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): OrganizationOnCall {
    const now = new Date().toISOString();
    const onCall: OrganizationOnCall = {
      id: randomUUID(),
      organizationId: input.organizationId,
      userId: input.userId,
      weekdays: input.weekdays ?? '1,2,3,4,5,6,7',
      startMinute: input.startMinute ?? 0,
      endMinute: input.endMinute ?? 1440,
      active: true,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.organizationOnCall.push(onCall);
    return onCall;
  }

  getOrganizationBranding(
    organizationId: string,
  ): OrganizationBranding | undefined {
    return this.organizationBranding.get(organizationId);
  }

  setOrganizationBranding(input: {
    organizationId: string;
    logo: Buffer;
    mimeType: string;
    updatedBy: string;
  }): OrganizationBranding {
    const branding: OrganizationBranding = {
      organizationId: input.organizationId,
      logo: input.logo,
      mimeType: input.mimeType,
      updatedBy: input.updatedBy,
      updatedAt: new Date().toISOString(),
    };
    this.organizationBranding.set(input.organizationId, branding);
    return branding;
  }

  deleteOrganizationBranding(organizationId: string): boolean {
    return this.organizationBranding.delete(organizationId);
  }

  listTenantHolidays(from?: string, to?: string): TenantHoliday[] {
    return this.tenantHolidays
      .filter(
        (item) =>
          (!from || item.date >= from) && (!to || item.date <= to),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  addTenantHoliday(input: {
    date: string;
    name: string;
    kind: 'holiday' | 'workday';
    createdBy: string;
  }): TenantHoliday {
    const existing = this.tenantHolidays.find(
      (item) => item.date === input.date,
    );
    if (existing) {
      existing.name = input.name;
      existing.kind = input.kind;
      return existing;
    }
    const holiday: TenantHoliday = {
      id: randomUUID(),
      date: input.date,
      name: input.name,
      kind: input.kind,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString(),
    };
    this.tenantHolidays.push(holiday);
    return holiday;
  }

  deleteTenantHoliday(id: string): boolean {
    const before = this.tenantHolidays.length;
    this.tenantHolidays = this.tenantHolidays.filter(
      (item) => item.id !== id,
    );
    return this.tenantHolidays.length < before;
  }

  listOnCallTemplates(): OrganizationOnCallTemplate[] {
    return [...this.onCallTemplates];
  }

  createOnCallTemplate(input: {
    name: string;
    shifts: OnCallTemplateShift[];
    createdBy: string;
  }): OrganizationOnCallTemplate {
    const now = new Date().toISOString();
    const template: OrganizationOnCallTemplate = {
      id: randomUUID(),
      name: input.name,
      shifts: input.shifts,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.onCallTemplates.unshift(template);
    return template;
  }

  updateOnCallTemplate(
    id: string,
    input: { name?: string; shifts?: OnCallTemplateShift[] },
  ): OrganizationOnCallTemplate | undefined {
    const item = this.onCallTemplates.find((template) => template.id === id);
    if (!item) return undefined;
    item.name = input.name ?? item.name;
    item.shifts = input.shifts ?? item.shifts;
    item.updatedAt = new Date().toISOString();
    return item;
  }

  deleteOnCallTemplate(id: string): boolean {
    const before = this.onCallTemplates.length;
    this.onCallTemplates = this.onCallTemplates.filter(
      (item) => item.id !== id,
    );
    return this.onCallTemplates.length < before;
  }

  updateOrganizationOnCall(
    id: string,
    input: {
      weekdays?: string;
      startMinute?: number;
      endMinute?: number;
      userId?: string;
    },
  ): OrganizationOnCall | undefined {
    const item = this.organizationOnCall.find((entry) => entry.id === id);
    if (!item) return undefined;
    item.weekdays = input.weekdays ?? item.weekdays;
    item.startMinute = input.startMinute ?? item.startMinute;
    item.endMinute = input.endMinute ?? item.endMinute;
    item.userId = input.userId ?? item.userId;
    item.updatedAt = new Date().toISOString();
    return item;
  }

  deleteOrganizationOnCall(id: string): boolean {
    const before = this.organizationOnCall.length;
    this.organizationOnCall = this.organizationOnCall.filter(
      (item) => item.id !== id,
    );
    return this.organizationOnCall.length < before;
  }

  listPatientCareAccess(patientId?: string): PatientCareAccess[] {
    return this.patientCareAccess.filter(
      (item) => !patientId || item.patientId === patientId,
    );
  }

  addPatientCareAccess(input: {
    patientId: string;
    organizationId: string;
    userId?: string;
    dataScopes?: string[];
    purpose?: string;
    expiresAt?: string;
    grantedBy: string;
  }): PatientCareAccess {
    const access: PatientCareAccess = {
      id: randomUUID(),
      ...input,
      dataScopes: input.dataScopes ?? ['all'],
      purpose: input.purpose ?? 'care',
      role: 'co_manager',
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    this.patientCareAccess.push(access);
    return access;
  }

  revokePatientCareAccess(id: string): PatientCareAccess | undefined {
    const access = this.patientCareAccess.find((item) => item.id === id);
    if (!access) return undefined;
    access.status = 'revoked';
    access.revokedAt = new Date().toISOString();
    return access;
  }

  addBreakGlassAccess(input: {
    patientId: string;
    userId: string;
    organizationId?: string;
    reason: string;
    expiresAt: string;
  }): BreakGlassAccess {
    const access: BreakGlassAccess = {
      id: randomUUID(),
      ...input,
      startsAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    this.breakGlassAccesses.push(access);
    return access;
  }

  listBreakGlassAccess(patientId?: string): BreakGlassAccess[] {
    return this.breakGlassAccesses.filter(
      (item) => !patientId || item.patientId === patientId,
    );
  }

  revokeBreakGlassAccess(id: string): BreakGlassAccess | undefined {
    const access = this.breakGlassAccesses.find((item) => item.id === id);
    if (!access) return undefined;
    access.revokedAt = new Date().toISOString();
    return access;
  }

  addBreakGlassIncident(input: {
    breakGlassAccessId: string;
    patientId: string;
    userId: string;
    organizationId?: string;
    riskLevel: 'high' | 'medium' | 'low';
    flags: string[];
    reason: string;
  }): BreakGlassIncident {
    const incident: BreakGlassIncident = {
      id: randomUUID(),
      ...input,
      status: 'open',
      createdAt: new Date().toISOString(),
      escalationLevel: 0,
    };
    this.breakGlassIncidents.push(incident);
    return incident;
  }

  listBreakGlassIncidents(filter?: {
    status?: string;
    risk?: string;
  }): BreakGlassIncident[] {
    return this.breakGlassIncidents.filter(
      (item) =>
        (!filter?.status || item.status === filter.status) &&
        (!filter?.risk || item.riskLevel === filter.risk),
    );
  }

  updateBreakGlassIncident(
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
  ): BreakGlassIncident | undefined {
    const incident = this.breakGlassIncidents.find((item) => item.id === id);
    if (!incident) return undefined;
    Object.assign(incident, patch);
    return incident;
  }

  revokeConsentById(
    patientId: string,
    id: string,
  ): PatientConsent | undefined {
    const consent = this.getPatient(patientId)?.consents.find(
      (item) => item.id === id,
    );
    if (!consent) return undefined;
    consent.revokedAt = new Date().toISOString();
    return consent;
  }

  revokeCareAccessByConsent(consentReceiptId: string): number {
    let count = 0;
    for (const access of this.patientCareAccess) {
      if (
        access.consentReceiptId === consentReceiptId &&
        access.status === 'active'
      ) {
        access.status = 'revoked';
        access.revokedAt = new Date().toISOString();
        count += 1;
      }
    }
    return count;
  }

  updatePatientAffiliation(
    patientId: string,
    residentOrgId?: string,
    managingOrgId?: string,
  ): Patient | undefined {
    const patient = this.patients.find((item) => item.id === patientId);
    if (!patient) return undefined;
    if (residentOrgId !== undefined) patient.residentOrgId = residentOrgId;
    if (managingOrgId !== undefined) patient.organizationId = managingOrgId;
    return { ...patient };
  }

  listPatientHandovers(patientId?: string): PatientHandover[] {
    return this.patientHandovers.filter(
      (item) => !patientId || item.patientId === patientId,
    );
  }

  createPatientHandover(input: {
    patientId: string;
    fromUserId: string;
    toUserId: string;
    reason?: string;
    summary?: string;
  }): PatientHandover {
    const handover: PatientHandover = {
      id: randomUUID(),
      ...input,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.patientHandovers.push(handover);
    return handover;
  }

  updatePatientHandover(
    id: string,
    patch: Partial<
      Pick<
        PatientHandover,
        'status' | 'acceptedAt' | 'rejectedAt' | 'cancelledAt'
      >
    >,
  ): PatientHandover | undefined {
    const handover = this.patientHandovers.find((item) => item.id === id);
    if (!handover) return undefined;
    Object.assign(handover, patch);
    return handover;
  }

  listTransferRequests(): PatientTransferRequest[] {
    return [...this.transferRequests];
  }

  createTransferRequest(input: {
    patientId: string;
    fromOrgId?: string;
    toOrgId: string;
    reason?: string;
    requestedBy: string;
  }): PatientTransferRequest {
    const now = new Date().toISOString();
    const request: PatientTransferRequest = {
      id: randomUUID(),
      ...input,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.transferRequests.push(request);
    return request;
  }

  updateTransferRequest(
    id: string,
    patch: Partial<PatientTransferRequest>,
  ): PatientTransferRequest | undefined {
    const request = this.transferRequests.find((item) => item.id === id);
    if (!request) return undefined;
    Object.assign(request, patch, { updatedAt: new Date().toISOString() });
    return request;
  }

  listManagedOrganizations(): ManagedOrganization[] {
    return [...this.managedOrganizations];
  }

  listOrganizationProfiles(): OrganizationProfile[] {
    return [...this.organizationProfiles.values()];
  }

  getOrganizationProfile(id: string): OrganizationProfile | undefined {
    return this.organizationProfiles.get(id);
  }

  upsertOrganizationProfile(
    input: Omit<OrganizationProfile, 'updatedAt'>,
  ): OrganizationProfile {
    const existing = this.organizationProfiles.get(input.organizationId);
    const profile: OrganizationProfile = {
      ...existing,
      ...input,
      name:
        input.name !== undefined
          ? input.name
          : existing?.name ?? null,
      updatedAt: new Date().toISOString(),
    };
    this.organizationProfiles.set(input.organizationId, profile);
    return profile;
  }

  createOrganizationProfileChange(input: {
    organizationId: string;
    requestedBy: string;
    payload: OrganizationProfileChangePayload;
  }): OrganizationProfileChange {
    const change: OrganizationProfileChange = {
      id: randomUUID(),
      organizationId: input.organizationId,
      requestedBy: input.requestedBy,
      requestedAt: new Date().toISOString(),
      status: 'pending',
      payload: input.payload,
    };
    this.organizationProfileChanges.push(change);
    return change;
  }

  listOrganizationProfileChanges(status?: string): OrganizationProfileChange[] {
    return this.organizationProfileChanges.filter(
      (change) => !status || change.status === status,
    );
  }

  getOrganizationProfileChange(
    id: string,
  ): OrganizationProfileChange | undefined {
    return this.organizationProfileChanges.find((change) => change.id === id);
  }

  reviewOrganizationProfileChange(input: {
    id: string;
    status: 'approved' | 'rejected';
    reviewedBy: string;
    reviewNote?: string;
  }): OrganizationProfileChange | undefined {
    const change = this.organizationProfileChanges.find(
      (item) => item.id === input.id,
    );
    if (!change) return undefined;
    change.status = input.status;
    change.reviewedBy = input.reviewedBy;
    change.reviewedAt = new Date().toISOString();
    change.reviewNote = input.reviewNote ?? null;
    return change;
  }

  listOrganizationFavorites(userId: string): OrganizationFavorite[] {
    return this.organizationFavorites.filter((item) => item.userId === userId);
  }

  addOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): OrganizationFavorite {
    const existing = this.organizationFavorites.find(
      (item) =>
        item.userId === userId && item.organizationId === organizationId,
    );
    if (existing) return existing;
    const favorite: OrganizationFavorite = {
      userId,
      organizationId,
      createdAt: new Date().toISOString(),
    };
    this.organizationFavorites.push(favorite);
    return favorite;
  }

  removeOrganizationFavorite(userId: string, organizationId: string): void {
    this.organizationFavorites = this.organizationFavorites.filter(
      (item) =>
        !(item.userId === userId && item.organizationId === organizationId),
    );
  }

  listOrganizationRecentVisits(
    userId: string,
    limit = 8,
  ): OrganizationRecentVisit[] {
    return this.organizationRecentVisits
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.visitedAt.localeCompare(a.visitedAt))
      .slice(0, Math.max(1, Math.min(limit, 50)));
  }

  touchOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): OrganizationRecentVisit {
    const now = new Date().toISOString();
    const existing = this.organizationRecentVisits.find(
      (item) =>
        item.userId === userId && item.organizationId === organizationId,
    );
    if (existing) {
      existing.visitedAt = now;
      return existing;
    }
    const visit = { userId, organizationId, visitedAt: now };
    this.organizationRecentVisits.push(visit);
    return visit;
  }

  clearOrganizationRecentVisits(userId: string): void {
    this.organizationRecentVisits = this.organizationRecentVisits.filter(
      (item) => item.userId !== userId,
    );
  }

  removeOrganizationRecentVisit(userId: string, organizationId: string): void {
    this.organizationRecentVisits = this.organizationRecentVisits.filter(
      (item) =>
        !(item.userId === userId && item.organizationId === organizationId),
    );
  }

  touchOrganizationProfileChange(input: {
    id: string;
    lastRemindedAt?: string | null;
    remindedCount?: number;
    escalatedAt?: string | null;
  }): OrganizationProfileChange | undefined {
    const change = this.organizationProfileChanges.find(
      (item) => item.id === input.id,
    );
    if (!change) return undefined;
    if (input.lastRemindedAt !== undefined) {
      change.lastRemindedAt = input.lastRemindedAt;
    }
    if (input.remindedCount !== undefined) {
      change.remindedCount = input.remindedCount;
    }
    if (input.escalatedAt !== undefined) {
      change.escalatedAt = input.escalatedAt;
    }
    return change;
  }

  createManagedOrganization(input: {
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
  }): ManagedOrganization {
    const organization: ManagedOrganization = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.managedOrganizations.push(organization);
    return organization;
  }

  renameManagedOrganization(
    id: string,
    name: string,
  ): ManagedOrganization | undefined {
    const organization = this.managedOrganizations.find((item) => item.id === id);
    if (!organization) return undefined;
    organization.name = name;
    return organization;
  }

  createPatientInvite(input: {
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
  }): PatientInvite {
    const invite: PatientInvite = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.patientInvites.push(invite);
    return { ...invite };
  }

  listPatientInvites(): PatientInvite[] {
    return this.patientInvites
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((invite) => ({ ...invite }));
  }

  savePatientInvitePathway(
    id: string,
    snapshot: PatientInvitePathwaySnapshot,
  ): void {
    this.patientInvitePathways.set(id, snapshot);
  }

  getPatientInvitePathway(
    id: string,
  ): PatientInvitePathwaySnapshot | undefined {
    return this.patientInvitePathways.get(id);
  }

  findActivePatientInvite(
    phone: string,
    codeHash: string,
  ): PatientInvite | undefined {
    const now = Date.now();
    return this.patientInvites.find(
      (invite) =>
        invite.phone === phone &&
        invite.codeHash === codeHash &&
        !invite.usedAt &&
        !invite.revokedAt &&
        new Date(invite.expiresAt).getTime() > now,
    );
  }

  markPatientInviteUsed(
    id: string,
    patientId: string,
  ): PatientInvite | undefined {
    const invite = this.patientInvites.find((item) => item.id === id);
    if (!invite) return undefined;
    invite.usedAt = new Date().toISOString();
    invite.patientId = patientId;
    return { ...invite };
  }

  revokePatientInvite(id: string): PatientInvite | undefined {
    const invite = this.patientInvites.find((item) => item.id === id);
    if (!invite) return undefined;
    invite.revokedAt = new Date().toISOString();
    return { ...invite };
  }

  refreshPatientInvite(
    id: string,
    codeHash: string,
    expiresAt: string,
  ): PatientInvite | undefined {
    const invite = this.patientInvites.find((item) => item.id === id);
    if (!invite) return undefined;
    invite.codeHash = codeHash;
    invite.expiresAt = expiresAt;
    invite.revokedAt = undefined;
    invite.usedAt = undefined;
    return invite;
  }

  createPatientAccount(input: {
    name: string;
    phone: string;
    diseases: string[];
    organizationId: string;
    regionCode: string;
    birthDate?: string;
    sex?: string;
    idHash?: string;
  }): Patient {
    const userId = `usr-${randomUUID()}`;
    const patientId = `pat-${this.patientSequence++}`;
    const user: User = {
      id: userId,
      tenantId: TENANT_ID,
      phone: input.phone,
      name: input.name,
      role: 'patient',
      status: 'active',
      patientId,
      organizationId: input.organizationId,
    };
    const patient: Patient = {
      id: patientId,
      userId,
      tenantId: TENANT_ID,
      organizationId: input.organizationId,
      residentOrgId: input.organizationId,
      name: input.name,
      diseases: input.diseases,
      consents: [],
      createdAt: new Date().toISOString(),
    };
    this.users.push(user);
    this.patients.push(patient);
    if (input.idHash) this.patientIdHashes.set(input.idHash, userId);
    return patient;
  }

  setUserPassword(id: string, passwordHash: string): void {
    const user = this.users.find((item) => item.id === id);
    if (user) user.passwordHash = passwordHash;
  }

  setUserMfa(
    id: string,
    input: {
      enabled?: boolean;
      secretEnc?: string | null;
      recoveryHashes?: string | null;
    },
  ): void {
    const user = this.users.find((item) => item.id === id);
    if (!user) return;
    if (input.enabled !== undefined) user.mfaEnabled = input.enabled;
    if (input.secretEnc !== undefined) {
      user.mfaSecretEnc = input.secretEnc ?? undefined;
    }
    if (input.recoveryHashes !== undefined) {
      user.mfaRecoveryHashes = input.recoveryHashes ?? undefined;
    }
  }

  bumpTokenVersion(id: string): void {
    const user = this.users.find((item) => item.id === id);
    if (user) user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  }

  setPasswordReset(
    id: string,
    resetHash: string,
    expiresAt: string,
  ): void {
    const user = this.users.find((item) => item.id === id);
    if (!user) return;
    user.passwordResetHash = resetHash;
    user.passwordResetExpiresAt = expiresAt;
  }

  clearPasswordReset(id: string): void {
    const user = this.users.find((item) => item.id === id);
    if (!user) return;
    user.passwordResetHash = undefined;
    user.passwordResetExpiresAt = undefined;
  }

  addNotification(input: {
    userId: string;
    title: string;
    body: string;
    patientId?: string;
    followUpId?: string;
    link?: string;
  }): AppNotification {
    const notification: AppNotification = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.notifications.push(notification);
    return notification;
  }

  listNotifications(userId: string, limit = 50): AppNotification[] {
    return this.notifications
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  markNotificationRead(
    id: string,
    userId: string,
  ): AppNotification | undefined {
    const notification = this.notifications.find(
      (item) => item.id === id && item.userId === userId,
    );
    if (!notification) return undefined;
    notification.readAt = new Date().toISOString();
    return { ...notification };
  }

  countUnreadNotifications(userId: string): number {
    return this.notifications.filter(
      (item) => item.userId === userId && !item.readAt,
    ).length;
  }

  markAllNotificationsRead(userId: string): number {
    const now = new Date().toISOString();
    let count = 0;
    for (const item of this.notifications) {
      if (item.userId === userId && !item.readAt) {
        item.readAt = now;
        count += 1;
      }
    }
    return count;
  }

  createPartnerServiceRequest(
    input: Omit<
      PartnerServiceRequest,
      'id' | 'createdAt' | 'status' | 'patientName' | 'partnerOrgName'
    >,
  ): PartnerServiceRequest {
    const patient = this.getPatient(input.patientId);
    const partner = this.getPartnerOrganization(input.partnerOrgId);
    const request: PartnerServiceRequest = {
      ...input,
      patientName: patient?.name,
      partnerOrgName: partner?.name,
      id: randomUUID(),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.partnerServiceRequests.push(request);
    return request;
  }

  listPartnerServiceRequests(filter?: {
    partnerOrgId?: string;
    patientId?: string;
    status?: string;
  }): PartnerServiceRequest[] {
    return this.partnerServiceRequests
      .filter(
        (item) =>
          (!filter?.partnerOrgId || item.partnerOrgId === filter.partnerOrgId) &&
          (!filter?.patientId || item.patientId === filter.patientId) &&
          (!filter?.status || item.status === filter.status),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  acceptPartnerServiceRequest(
    id: string,
    input: { acceptedBy: string; assignmentId: string },
  ): PartnerServiceRequest | undefined {
    const request = this.partnerServiceRequests.find((item) => item.id === id);
    if (!request) return undefined;
    request.status = 'accepted';
    request.acceptedBy = input.acceptedBy;
    request.acceptedAt = new Date().toISOString();
    request.assignmentId = input.assignmentId;
    return { ...request };
  }

  updatePartnerServiceRequestStatus(
    id: string,
    input: {
      status: 'acknowledged' | 'rejected' | 'cancelled' | 'completed';
      actorId: string;
      reason?: string;
    },
  ): PartnerServiceRequest | undefined {
    const request = this.partnerServiceRequests.find((item) => item.id === id);
    if (!request) return undefined;
    const now = new Date().toISOString();
    request.status = input.status;
    if (input.status === 'rejected') {
      request.rejectedBy = input.actorId;
      request.rejectedAt = now;
      request.rejectReason = input.reason;
    } else if (input.status === 'cancelled') {
      request.cancelledBy = input.actorId;
      request.cancelledAt = now;
      request.cancelReason = input.reason;
    } else {
      request.completedAt = now;
    }
    return { ...request };
  }

  listHealthActionCheckins(patientId: string, weekKey: string): HealthActionCheckin[] {
    return this.healthActions
      .filter((item) => item.patientId === patientId && item.weekKey === weekKey)
      .sort((a, b) => a.actionIndex - b.actionIndex);
  }

  upsertHealthActionCheckin(input: {
    tenantId: string;
    patientId: string;
    weekKey: string;
    actionIndex: number;
    domain: string;
    action: string;
    completed: boolean;
  }): HealthActionCheckin {
    const existing = this.healthActions.find(
      (item) =>
        item.patientId === input.patientId &&
        item.weekKey === input.weekKey &&
        item.actionIndex === input.actionIndex,
    );
    const now = new Date().toISOString();
    if (existing) {
      Object.assign(existing, input, {
        completedAt: input.completed ? now : undefined,
        updatedAt: now,
      });
      return { ...existing };
    }
    const item: HealthActionCheckin = {
      ...input,
      id: randomUUID(),
      completedAt: input.completed ? now : undefined,
      updatedAt: now,
    };
    this.healthActions.push(item);
    return item;
  }

  listFamilyApplications(filter?: { patientId?: string; status?: string }): FamilyManagementApplication[] {
    return this.familyApplications
      .filter(
        (item) =>
          (!filter?.patientId || item.patientId === filter.patientId) &&
          (!filter?.status || item.status === filter.status),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getFamilyApplication(id: string): FamilyManagementApplication | undefined {
    return this.familyApplications.find((item) => item.id === id);
  }

  createFamilyApplication(input: {
    tenantId: string;
    patientId: string;
    organizationId?: string;
  }): FamilyManagementApplication {
    const now = new Date().toISOString();
    const item: FamilyManagementApplication = {
      ...input,
      id: randomUUID(),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.familyApplications.push(item);
    return item;
  }

  updateFamilyApplication(
    id: string,
    patch: Partial<{
      status: string;
      familyId: string;
      reviewedBy: string;
      reviewedAt: string;
      rejectReason: string;
    }>,
  ): FamilyManagementApplication | undefined {
    const item = this.familyApplications.find((row) => row.id === id);
    if (!item) return undefined;
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return { ...item };
  }

  listFamilyMembers(filter: { familyId?: string; patientId?: string }): FamilyMember[] {
    return this.familyMembers.filter(
      (item) =>
        item.status === 'active' &&
        (!filter.familyId || item.familyId === filter.familyId) &&
        (!filter.patientId || item.patientId === filter.patientId),
    );
  }

  getFamilyMember(patientId: string): FamilyMember | undefined {
    return this.familyMembers.find(
      (item) => item.patientId === patientId && item.status === 'active',
    );
  }

  createFamilyMember(input: {
    tenantId: string;
    familyId: string;
    ownerPatientId: string;
    patientId: string;
    relationship: string;
    createdBy: string;
  }): FamilyMember {
    const item: FamilyMember = {
      ...input,
      id: randomUUID(),
      status: 'active',
      shareHealth: true,
      weeklyReportEnabled: true,
      quietHoursEnabled: true,
      quietStart: '22:00',
      quietEnd: '07:00',
      createdAt: new Date().toISOString(),
    };
    this.familyMembers.push(item);
    return item;
  }

  updateFamilyMember(
    id: string,
    patch: Partial<{ status: string; relationship: string; shareHealth: boolean; weeklyReportEnabled: boolean; quietHoursEnabled: boolean; quietStart: string; quietEnd: string }>,
  ): FamilyMember | undefined {
    const item = this.familyMembers.find((row) => row.id === id);
    if (!item) return undefined;
    Object.assign(item, patch);
    return { ...item };
  }

  createFamilyAlertDeferral(input: {
    tenantId: string;
    patientId: string;
    recipientUserId: string;
    alertId: string;
    scheduledAt: string;
  }): FamilyAlertDeferral | undefined {
    const existing = this.familyAlertDeferrals.find(
      (item) =>
        item.alertId === input.alertId &&
        item.recipientUserId === input.recipientUserId,
    );
    if (existing) return existing;
    const item: FamilyAlertDeferral = {
      ...input,
      id: randomUUID(),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.familyAlertDeferrals.push(item);
    return item;
  }

  listPendingFamilyAlertDeferrals(now: string): FamilyAlertDeferral[] {
    return this.familyAlertDeferrals.filter(
      (item) =>
        item.status === 'pending' &&
        new Date(item.scheduledAt).getTime() <= new Date(now).getTime(),
    );
  }

  markFamilyAlertDeferralSent(id: string, sentAt: string): void {
    const item = this.familyAlertDeferrals.find((row) => row.id === id);
    if (item) {
      item.status = 'sent';
      item.sentAt = sentAt;
    }
  }

  createFamilyCareTask(input: {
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
  }): FamilyCareTask {
    const now = new Date().toISOString();
    const item: FamilyCareTask = {
      ...input,
      id: randomUUID(),
      status: 'pending',
      reminderCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.familyCareTasks.push(item);
    return item;
  }

  listFamilyCareTasks(filter: {
    familyId?: string;
    status?: string;
  }): FamilyCareTask[] {
    return this.familyCareTasks
      .filter(
        (item) =>
          (!filter.familyId || item.familyId === filter.familyId) &&
          (!filter.status || item.status === filter.status),
      )
      .sort((a, b) => {
        const aDue = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const bDue = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        return aDue - bDue || a.createdAt.localeCompare(b.createdAt);
      });
  }

  getFamilyCareTask(id: string): FamilyCareTask | undefined {
    return this.familyCareTasks.find((item) => item.id === id);
  }

  updateFamilyCareTask(
    id: string,
    patch: Partial<{
      status: string;
      completedAt?: string;
      note?: string;
      reminderCount?: number;
      lastRemindedAt?: string;
      escalatedAt?: string;
    }>,
  ): FamilyCareTask | undefined {
    const item = this.familyCareTasks.find((row) => row.id === id);
    if (!item) return undefined;
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return { ...item };
  }

  listPartnerFollowUpTasks(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    prescriptionId?: string;
    status?: string;
    statuses?: string[];
  }): PartnerFollowUpTask[] {
    return this.partnerFollowUpTasks
      .filter(
        (item) =>
          (!filter.patientId || item.patientId === filter.patientId) &&
          (!filter.partnerOrgId || item.partnerOrgId === filter.partnerOrgId) &&
          (!filter.memberId || item.memberId === filter.memberId) &&
          (!filter.prescriptionId || item.prescriptionId === filter.prescriptionId) &&
          (!filter.status || item.status === filter.status) &&
          (!filter.statuses || filter.statuses.includes(item.status)),
      )
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }

  getPartnerFollowUpTask(id: string): PartnerFollowUpTask | undefined {
    return this.partnerFollowUpTasks.find((item) => item.id === id);
  }

  createPartnerFollowUpTask(input: {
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
  }): PartnerFollowUpTask {
    const now = new Date().toISOString();
    const task: PartnerFollowUpTask = {
      ...input,
      channel: input.channel ?? 'phone',
      patientVisible: input.patientVisible ?? false,
      status: 'pending',
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.partnerFollowUpTasks.push(task);
    return task;
  }

  updatePartnerFollowUpTask(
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
  ): PartnerFollowUpTask | undefined {
    const task = this.partnerFollowUpTasks.find((item) => item.id === id);
    if (!task) return undefined;
    Object.assign(task, patch, { updatedAt: new Date().toISOString() });
    return { ...task };
  }

  listPartnerSuggestions(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    status?: string;
    statuses?: string[];
  }): PartnerSuggestion[] {
    return this.partnerSuggestions
      .filter(
        (item) =>
          (!filter.patientId || item.patientId === filter.patientId) &&
          (!filter.partnerOrgId || item.partnerOrgId === filter.partnerOrgId) &&
          (!filter.memberId || item.memberId === filter.memberId) &&
          (!filter.status || item.status === filter.status) &&
          (!filter.statuses || filter.statuses.includes(item.status)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getPartnerSuggestion(id: string): PartnerSuggestion | undefined {
    return this.partnerSuggestions.find((item) => item.id === id);
  }

  createPartnerSuggestion(input: {
    tenantId: string;
    patientId: string;
    partnerOrgId: string;
    assignmentId: string;
    memberId?: string;
    type: string;
    title: string;
    content: Record<string, unknown>;
    sourceRefs?: string[];
  }): PartnerSuggestion {
    const now = new Date().toISOString();
    const item: PartnerSuggestion = {
      ...input,
      type: input.type === 'education' ? 'education' : 'lifestyle',
      sourceRefs: input.sourceRefs ?? [],
      status: 'draft',
      version: 1,
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.partnerSuggestions.push(item);
    return item;
  }

  updatePartnerSuggestion(
    id: string,
    patch: Partial<
      Pick<
        PartnerSuggestion,
        | 'title'
        | 'content'
        | 'sourceRefs'
        | 'status'
        | 'reviewerId'
        | 'reviewNote'
        | 'submittedAt'
        | 'signedAt'
        | 'sentAt'
        | 'version'
      >
    >,
  ): PartnerSuggestion | undefined {
    const item = this.partnerSuggestions.find((row) => row.id === id);
    if (!item) return undefined;
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return { ...item };
  }

  createPartnerEngagement(
    input: Omit<PartnerEngagement, 'id' | 'createdAt'>,
  ): PartnerEngagement {
    const member = input.memberId
      ? this.users.find((user) => user.id === input.memberId)
      : undefined;
    const item: PartnerEngagement = {
      ...input,
      memberName: member?.name,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.partnerEngagements.push(item);
    return item;
  }

  listPartnerEngagements(partnerOrgId: string): PartnerEngagement[] {
    return this.partnerEngagements
      .filter((item) => item.partnerOrgId === partnerOrgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  createPartnerEscalation(
    input: Omit<PartnerEscalation, 'id' | 'createdAt'>,
  ): PartnerEscalation {
    const patient = this.getPatient(input.patientId);
    const partner = this.getPartnerOrganization(input.partnerOrgId);
    const member = input.memberId
      ? this.users.find((user) => user.id === input.memberId)
      : undefined;
    const item: PartnerEscalation = {
      ...input,
      patientName: patient?.name,
      partnerOrgName: partner?.name,
      memberName: member?.name,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.partnerEscalations.push(item);
    return item;
  }

  listPartnerEscalations(filter?: {
    partnerOrgId?: string;
    status?: string;
  }): PartnerEscalation[] {
    return this.partnerEscalations
      .filter(
        (item) =>
          (!filter?.partnerOrgId || item.partnerOrgId === filter.partnerOrgId) &&
          (!filter?.status || item.status === filter.status),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  resolvePartnerEscalation(
    id: string,
    input: {
      resolution: string;
      resolutionNote: string;
      resolvedBy: string;
      resolvedAt: string;
    },
  ): PartnerEscalation | undefined {
    const item = this.partnerEscalations.find((row) => row.id === id);
    if (!item) return undefined;
    item.status = 'closed';
    item.resolution = input.resolution;
    item.resolutionNote = input.resolutionNote;
    item.resolvedBy = input.resolvedBy;
    item.resolvedAt = input.resolvedAt;
    return { ...item };
  }

  getActiveServiceAssignment(
    patientId: string,
    partnerOrgId: string,
  ): ServiceAssignment | undefined {
    const now = Date.now();
    return this.serviceAssignments.find(
      (item) =>
        item.patientId === patientId &&
        item.partnerOrgId === partnerOrgId &&
        item.status === 'active' &&
        new Date(item.startsAt).getTime() <= now &&
        (!item.endsAt || new Date(item.endsAt).getTime() >= now),
    );
  }

  stopMedication(id: string, patientId: string): Medication | undefined {
    const medication = this.medications.find(
      (item) => item.id === id && item.patientId === patientId,
    );
    if (!medication) return undefined;
    medication.status = 'stopped';
    return medication;
  }

  reopenFollowUp(id: string, note: string): FollowUp | undefined {
    const task = this.followUps.find((item) => item.id === id);
    if (!task) return undefined;
    task.completedAt = undefined;
    task.outcome = undefined;
    task.planChanges = note;
    return { ...task };
  }

  updateFollowUp(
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
  ): FollowUp | undefined {
    const item = this.followUps.find((entry) => entry.id === id);
    if (!item) return undefined;
    Object.assign(item, patch);
    return item;
  }

  addFollowUp(input: Omit<FollowUp, 'id' | 'createdAt'>): FollowUp {
    const followUp: FollowUp = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.followUps.push(followUp);
    return followUp;
  }

  listFollowUps(patientId: string): FollowUp[] {
    return this.followUps
      .filter((item) => item.patientId === patientId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  saveFollowUpResponse(id: string, response: FollowUpPatientResponse): void {
    this.followUpResponses.set(id, response);
  }

  getFollowUpResponse(id: string): FollowUpPatientResponse | undefined {
    return this.followUpResponses.get(id);
  }

  addDocument(input: {
    patientId: string;
    type: string;
    mime: string;
    size: number;
    buffer: Buffer;
    metadata?: Record<string, unknown>;
    uploadedBy: string;
  }): DocumentRecord {
    const sha256 = createHash('sha256').update(input.buffer).digest('hex');
    const doc: DocumentRecord = {
      id: randomUUID(),
      patientId: input.patientId,
      type: input.type,
      mime: input.mime,
      size: input.size,
      sha256,
      objectKey: `tenants/${TENANT_ID}/patients/${input.patientId}/${sha256}`,
      metadata: input.metadata as DocumentRecord['metadata'],
      uploadedBy: input.uploadedBy,
      createdAt: new Date().toISOString(),
    };
    this.documents.push(doc);
    this.documentFiles.set(doc.id, input.buffer);
    return doc;
  }

  listDocuments(patientId: string): DocumentRecord[] {
    return this.documents.filter((d) => d.patientId === patientId);
  }

  getDocument(patientId: string, documentId: string) {
    const doc = this.documents.find(
      (d) => d.patientId === patientId && d.id === documentId,
    );
    const data = this.documentFiles.get(documentId);
    return doc && data ? { ...doc, data } : undefined;
  }

  verifyDocument(patientId: string, documentId: string, verifierId: string) {
    const doc = this.documents.find(
      (d) => d.patientId === patientId && d.id === documentId,
    );
    if (!doc) return undefined;
    doc.verifiedBy = verifierId;
    doc.verifiedAt = new Date().toISOString();
    return { ...doc };
  }

  addLabResult(input: {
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
  }): LabResultRecord {
    const record: LabResultRecord = {
      id: randomUUID(),
      patientId: input.patientId,
      documentId: input.documentId,
      panel: input.panel,
      code: input.code,
      valueNum: input.valueNum,
      unit: input.unit,
      refRange: input.refRange,
      collectedAt: input.collectedAt,
      reportedAt: input.reportedAt,
      labName: input.labName,
      createdAt: new Date().toISOString(),
    };
    this.labResults.push(record);
    return record;
  }

  listLabResults(patientId: string, documentId?: string): LabResultRecord[] {
    return this.labResults.filter(
      (item) =>
        item.patientId === patientId &&
        (!documentId || item.documentId === documentId),
    );
  }

  listServicePackages(): ServicePackage[] {
    return this.servicePackages
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((item) => ({ ...item, benefits: [...item.benefits] }));
  }

  getServicePackage(id: string): ServicePackage | undefined {
    const item = this.servicePackages.find((row) => row.id === id);
    return item ? { ...item, benefits: [...item.benefits] } : undefined;
  }

  createServicePackage(input: {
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
  }): ServicePackage {
    const now = new Date().toISOString();
    const item: ServicePackage = {
      id: randomUUID(),
      tenantId: input.tenantId,
      code: input.code,
      name: input.name,
      durationMonths: input.durationMonths,
      durationOptions: input.durationOptions ?? [3, 6, 12],
      benefits: [...input.benefits],
      customLabel: input.customLabel?.trim() || undefined,
      benefitFrequencies: input.benefitFrequencies ?? {},
      status: input.status ?? 'active',
      sortOrder: input.sortOrder ?? 0,
      createdAt: now,
      updatedAt: now,
    };
    this.servicePackages.push(item);
    return { ...item, benefits: [...item.benefits] };
  }

  updateServicePackage(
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
  ): ServicePackage | undefined {
    const item = this.servicePackages.find((row) => row.id === id);
    if (!item) return undefined;
    if (patch.name !== undefined) item.name = patch.name;
    if (patch.durationMonths !== undefined) item.durationMonths = patch.durationMonths;
    if (patch.benefits !== undefined) item.benefits = [...patch.benefits];
    if (patch.customLabel !== undefined) item.customLabel = patch.customLabel?.trim() || undefined;
    if (patch.benefitFrequencies !== undefined) {
      item.benefitFrequencies = { ...patch.benefitFrequencies };
    }
    if (patch.status !== undefined) item.status = patch.status;
    if (patch.sortOrder !== undefined) item.sortOrder = patch.sortOrder;
    item.updatedAt = new Date().toISOString();
    return { ...item, benefits: [...item.benefits] };
  }

  listPatientServiceSubscriptions(): PatientServiceSubscription[] {
    return this.patientServiceSubscriptions.map((item) => ({ ...item }));
  }

  getPatientServiceSubscription(
    patientId: string,
  ): PatientServiceSubscription | undefined {
    const item = this.patientServiceSubscriptions.find(
      (row) => row.patientId === patientId,
    );
    return item ? { ...item } : undefined;
  }

  upsertPatientServiceSubscription(input: {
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
  }): PatientServiceSubscription {
    const now = new Date().toISOString();
    const existing = this.patientServiceSubscriptions.find(
      (row) => row.patientId === input.patientId,
    );
    if (existing) {
      Object.assign(existing, input, { updatedAt: now });
      return { ...existing };
    }
    const item: PatientServiceSubscription = {
      id: randomUUID(),
      tenantId: TENANT_ID,
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.patientServiceSubscriptions.push(item);
    return { ...item };
  }

  findExternalPatientIdentifier(
    tenantId: string,
    sourceSystem: string,
    externalPatientId: string,
  ): ExternalPatientIdentifier | undefined {
    const item = this.externalPatientIdentifiers.find(
      (row) =>
        row.tenantId === tenantId &&
        row.sourceSystem === sourceSystem &&
        row.externalPatientId === externalPatientId,
    );
    return item ? { ...item } : undefined;
  }

  listExternalPatientIdentifiers(
    tenantId: string,
    patientId?: string,
  ): ExternalPatientIdentifier[] {
    return this.externalPatientIdentifiers
      .filter(
        (row) =>
          row.tenantId === tenantId &&
          (!patientId || row.patientId === patientId),
      )
      .map((row) => ({ ...row }));
  }

  createImportJob(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    requestedByRole: string;
    fileName: string;
    mimeType?: string;
    fileData: Buffer;
  }): ImportJob {
    const item: ImportJob = {
      id: randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      requestedBy: input.requestedBy,
      requestedByRole: input.requestedByRole,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileData: input.fileData,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.importJobs.push(item);
    return { ...item };
  }

  listImportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed'>,
    limit = 20,
  ): ImportJob[] {
    return this.importJobs
      .filter((item) => statuses.includes(item.status))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit)
      .map((item) => ({ ...item }));
  }

  getImportJob(id: string): ImportJob | undefined {
    const row = this.importJobs.find((item) => item.id === id);
    return row ? { ...row } : undefined;
  }

  claimNextImportJob(): ImportJob | undefined {
    const row = this.importJobs.find((item) => item.status === 'pending');
    if (!row) return undefined;
    row.status = 'running';
    row.startedAt = new Date().toISOString();
    return { ...row };
  }

  markImportJobRunning(id: string): void {
    const row = this.importJobs.find((item) => item.id === id);
    if (!row) return;
    row.status = 'running';
    row.startedAt = new Date().toISOString();
  }

  completeImportJob(id: string, input: { result: unknown; batchId?: string }): void {
    const row = this.importJobs.find((item) => item.id === id);
    if (!row) return;
    row.status = 'completed';
    row.fileData = undefined;
    row.result = input.result;
    row.batchId = input.batchId;
    row.completedAt = new Date().toISOString();
  }

  failImportJob(id: string, error: string): void {
    const row = this.importJobs.find((item) => item.id === id);
    if (!row) return;
    row.status = 'failed';
    row.fileData = undefined;
    row.error = error;
    row.completedAt = new Date().toISOString();
  }

  createExportJob(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    requestedByRole: string;
    approvalRequestId?: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): ExportJob {
    const now = new Date().toISOString();
    const item: ExportJob = {
      id: randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      requestedBy: input.requestedBy,
      requestedByRole: input.requestedByRole,
      approvalRequestId: input.approvalRequestId,
      patientIds: [...input.patientIds],
      fromDate: input.fromDate,
      toDate: input.toDate,
      status: 'pending',
      createdAt: now,
    };
    this.exportJobs.push(item);
    return { ...item };
  }

  listExportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed' | 'expired'>,
    limit = 100,
  ): ExportJob[] {
    return this.exportJobs
      .filter((item) => statuses.includes(item.status))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit)
      .map((item) => ({ ...item }));
  }

  markExportJobExpired(id: string): void {
    const row = this.exportJobs.find((item) => item.id === id);
    if (row && row.status === 'completed') {
      row.status = 'expired';
      row.fileData = undefined;
    }
  }

  acquireHeavyTask(
    scope: string,
    key: string,
    holder: string,
    maxScope: number,
    maxKey: number,
    ttlSeconds: number,
  ): string | undefined {
    const now = Date.now();
    this.heavyTaskLeases = this.heavyTaskLeases.filter(
      (item) => item.expiresAt > now,
    );
    if (
      this.heavyTaskLeases.filter((item) => item.scope === scope).length >=
        maxScope ||
      this.heavyTaskLeases.filter((item) => item.key === key).length >= maxKey
    ) {
      return undefined;
    }
    const id = randomUUID();
    this.heavyTaskLeases.push({
      id,
      scope,
      key,
      holder,
      expiresAt: now + ttlSeconds * 1000,
    });
    return id;
  }

  releaseHeavyTask(id: string): void {
    this.heavyTaskLeases = this.heavyTaskLeases.filter((item) => item.id !== id);
  }

  touchWorkerHeartbeat(): void {
    this.workerLastSeenAt = new Date().toISOString();
  }

  getTaskQueueSnapshot(): TaskQueueSnapshot {
    const pendingImport = this.importJobs.filter((item) => item.status === 'pending');
    const pendingExport = this.exportJobs.filter((item) => item.status === 'pending');
    const now = Date.now();
    const oldest = [...pendingImport, ...pendingExport]
      .map((item) => new Date(item.createdAt).getTime())
      .sort((a, b) => a - b)[0];
    return {
      importPending: pendingImport.length,
      importRunning: this.importJobs.filter((item) => item.status === 'running').length,
      exportPending: pendingExport.length,
      exportRunning: this.exportJobs.filter((item) => item.status === 'running').length,
      oldestPendingSeconds: oldest ? Math.max(0, Math.round((now - oldest) / 1000)) : 0,
      workerLastSeenAt: this.workerLastSeenAt,
    };
  }

  countActiveExportJobs(tenantId: string): number {
    return this.exportJobs.filter(
      (item) =>
        item.tenantId === tenantId &&
        (item.status === 'pending' || item.status === 'running'),
    ).length;
  }

  getExportJobFileData(id: string): Buffer | undefined {
    return this.exportJobs.find((item) => item.id === id)?.fileData;
  }

  getExportJob(id: string): ExportJob | undefined {
    const row = this.exportJobs.find((item) => item.id === id);
    return row ? { ...row } : undefined;
  }

  claimNextExportJob(): ExportJob | undefined {
    const row = this.exportJobs.find((item) => item.status === 'pending');
    if (!row) return undefined;
    row.status = 'running';
    row.startedAt = new Date().toISOString();
    return { ...row };
  }

  markExportJobRunning(id: string): void {
    const row = this.exportJobs.find((item) => item.id === id);
    if (!row) return;
    row.status = 'running';
    row.startedAt = new Date().toISOString();
  }

  completeExportJob(
    id: string,
    input: { fileName: string; filePath?: string; fileSize: number; fileData: Buffer; expiresAt: string },
  ): void {
    const row = this.exportJobs.find((item) => item.id === id);
    if (!row) return;
    row.status = 'completed';
    row.fileName = input.fileName;
    row.filePath = input.filePath;
    row.fileSize = input.fileSize;
    row.fileData = input.fileData;
    row.completedAt = new Date().toISOString();
    row.expiresAt = input.expiresAt;
  }

  failExportJob(id: string, error: string): void {
    const row = this.exportJobs.find((item) => item.id === id);
    if (!row) return;
    row.status = 'failed';
    row.fileData = undefined;
    row.error = error;
    row.completedAt = new Date().toISOString();
  }

  createPatientExportRequest(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): PatientExportRequest {
    const now = new Date().toISOString();
    const item: PatientExportRequest = {
      id: randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      requestedBy: input.requestedBy,
      patientIds: [...input.patientIds],
      fromDate: input.fromDate,
      toDate: input.toDate,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.patientExportRequests.push(item);
    return { ...item };
  }

  listPatientExportRequests(
    tenantId: string,
    opts?: { status?: string; requestedBy?: string },
  ): PatientExportRequest[] {
    return this.patientExportRequests
      .filter(
        (row) =>
          row.tenantId === tenantId &&
          (!opts?.status || row.status === opts.status) &&
          (!opts?.requestedBy || row.requestedBy === opts.requestedBy),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((row) => ({ ...row }));
  }

  getPatientExportRequest(id: string): PatientExportRequest | undefined {
    const row = this.patientExportRequests.find((item) => item.id === id);
    return row ? { ...row } : undefined;
  }

  reviewPatientExportRequest(
    id: string,
    status: 'approved' | 'rejected',
    reviewedBy: string,
    note?: string,
  ): PatientExportRequest | undefined {
    const row = this.patientExportRequests.find((item) => item.id === id);
    if (!row || row.status !== 'pending') return undefined;
    row.status = status;
    row.reviewedBy = reviewedBy;
    row.reviewedAt = new Date().toISOString();
    row.reviewNote = note;
    row.updatedAt = row.reviewedAt;
    return { ...row };
  }

  deletePatientExportRequest(id: string, requestedBy: string): boolean {
    const index = this.patientExportRequests.findIndex(
      (row) =>
        row.id === id &&
        row.requestedBy === requestedBy &&
        row.status === 'pending',
    );
    if (index < 0) return false;
    this.patientExportRequests.splice(index, 1);
    return true;
  }

  markPatientExportRequestExported(id: string): void {
    const row = this.patientExportRequests.find((item) => item.id === id);
    if (!row) return;
    row.status = 'exported';
    row.updatedAt = new Date().toISOString();
  }

  deleteExternalPatientIdentifier(id: string, tenantId: string): boolean {
    const index = this.externalPatientIdentifiers.findIndex(
      (row) => row.id === id && row.tenantId === tenantId,
    );
    if (index < 0) return false;
    this.externalPatientIdentifiers.splice(index, 1);
    return true;
  }

  createExternalPatientIdentifier(input: {
    tenantId: string;
    organizationId?: string;
    patientId: string;
    sourceSystem?: string;
    externalPatientId: string;
    createdBy?: string;
  }): ExternalPatientIdentifier {
    const existing = this.findExternalPatientIdentifier(
      input.tenantId,
      input.sourceSystem ?? 'HIS',
      input.externalPatientId,
    );
    if (existing) {
      if (existing.patientId !== input.patientId) {
        throw new Error('external patient identifier already linked');
      }
      return existing;
    }
    const item: ExternalPatientIdentifier = {
      id: randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      patientId: input.patientId,
      sourceSystem: input.sourceSystem ?? 'HIS',
      externalPatientId: input.externalPatientId,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString(),
    };
    this.externalPatientIdentifiers.push(item);
    return { ...item };
  }

  createDataImportBatch(input: {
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
  }): DataImportBatch {
    const item: DataImportBatch = {
      id: input.id ?? randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      uploadedBy: input.uploadedBy,
      fileName: input.fileName,
      sourceType: input.sourceType ?? 'excel',
      status: input.status ?? 'completed',
      totalRows: input.totalRows,
      importedRows: input.importedRows,
      skippedRows: input.skippedRows,
      errorRows: input.errorRows,
      importedIds: input.importedIds,
      createdAt: new Date().toISOString(),
    };
    this.dataImportBatches.push(item);
    return { ...item };
  }

  listDataImportBatches(tenantId: string, organizationId?: string, limit = 20): DataImportBatch[] {
    return this.dataImportBatches
      .filter(
        (item) =>
          item.tenantId === tenantId &&
          (!organizationId || item.organizationId === organizationId),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((item) => ({ ...item }));
  }

  getDataImportBatch(id: string): DataImportBatch | undefined {
    const item = this.dataImportBatches.find((row) => row.id === id);
    return item ? { ...item } : undefined;
  }

  markDataImportBatchRolledBack(id: string, rolledBackAt: string): DataImportBatch | undefined {
    const item = this.dataImportBatches.find((row) => row.id === id);
    if (!item) return undefined;
    item.rolledBackAt = rolledBackAt;
    item.status = 'rolled_back';
    return { ...item };
  }

  deleteMeasurementsByIds(ids: string[]): number {
    const before = this.measurements.length;
    this.measurements = this.measurements.filter((item) => !ids.includes(item.id));
    return before - this.measurements.length;
  }

  deleteLabResultsByIds(ids: string[]): number {
    const before = this.labResults.length;
    this.labResults = this.labResults.filter((item) => !ids.includes(item.id));
    return before - this.labResults.length;
  }

  deleteMedicationsByIds(ids: string[]): number {
    const before = this.medications.length;
    this.medications = this.medications.filter((item) => !ids.includes(item.id));
    return before - this.medications.length;
  }

  getUserRole(id: string): Role | undefined {
    return this.findUserById(id)?.role;
  }
}

/**
 * Async facade over either the in-memory backend (default, tests)
 * or Prisma/PostgreSQL (`PERSISTENCE=prisma`).
 */
@Injectable()
export class StoreService implements StoreBackend, OnModuleDestroy {
  private readonly backend: StoreBackend;

  constructor(config: AppConfigService) {
    this.backend =
      process.env.PERSISTENCE === 'prisma'
        ? new PrismaStore(config)
        : new MemoryStore();
  }

  async onModuleInit(): Promise<void> {
    if (this.backend instanceof PrismaStore) {
      await this.backend.ensureConfigTenant();
      await this.backend.ensureConfigOrganizations();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.backend instanceof PrismaStore) {
      await this.backend.disconnect();
    }
  }

  async reset(): Promise<void> {
    await this.backend.reset();
  }

  async databaseStats(): Promise<DatabaseStats | null> {
    return this.backend.databaseStats();
  }

  async findUserByPhone(phone: string): Promise<User | undefined> {
    return this.backend.findUserByPhone(phone);
  }

  async findUserById(id: string): Promise<User | undefined> {
    return this.backend.findUserById(id);
  }

  async findUserByUsername(username: string): Promise<User | undefined> {
    return this.backend.findUserByUsername(username);
  }

  async findUserByIdNumber(idNumber: string): Promise<User | undefined> {
    return this.backend.findUserByIdNumber(idNumber);
  }

  async listUsers(): Promise<User[]> {
    return this.backend.listUsers();
  }

  async createPartnerMember(input: {
    partnerOrgId: string;
    name: string;
    phone: string;
    partnerRole: string;
  }): Promise<User> {
    return this.backend.createPartnerMember(input);
  }

  async listPartnerMembers(partnerOrgId: string): Promise<User[]> {
    return this.backend.listPartnerMembers(partnerOrgId);
  }

  async createStaff(input: {
    name: string;
    phone: string;
    role: 'gp' | 'specialist' | 'org_admin' | 'district_admin' | 'network_admin' | 'city_admin' | 'auditor' | 'dpo';
    organizationId: string;
    email?: string;
  }): Promise<User> {
    return this.backend.createStaff(input);
  }

  async updateStaffStatus(
    id: string,
    status: 'active' | 'disabled',
  ): Promise<User | undefined> {
    return this.backend.updateStaffStatus(id, status);
  }

  async updateStaffOrganization(
    id: string,
    organizationId?: string,
  ): Promise<User | undefined> {
    return this.backend.updateStaffOrganization(id, organizationId);
  }

  async updateStaffName(id: string, name: string): Promise<User | undefined> {
    return this.backend.updateStaffName(id, name);
  }

  async updateStaffPhone(id: string, phone: string): Promise<User | undefined> {
    return this.backend.updateStaffPhone(id, phone);
  }

  async updateStaffEmail(
    id: string,
    email: string,
  ): Promise<User | undefined> {
    return this.backend.updateStaffEmail(id, email);
  }

  async updateStaffAccess(
    id: string,
    input: {
      accessStatus: 'pending' | 'added' | 'removed';
      accessNote?: string;
    },
  ): Promise<User | undefined> {
    return this.backend.updateStaffAccess(id, input);
  }

  async updatePartnerMemberStatus(
    partnerOrgId: string,
    memberId: string,
    status: 'active' | 'disabled',
  ): Promise<User | undefined> {
    return this.backend.updatePartnerMemberStatus(
      partnerOrgId,
      memberId,
      status,
    );
  }

  async getPatientByUserId(userId: string): Promise<Patient | undefined> {
    return this.backend.getPatientByUserId(userId);
  }

  async deleteOrphanPatientUser(userId: string): Promise<boolean> {
    return this.backend.deleteOrphanPatientUser(userId);
  }

  async getPatient(id: string): Promise<Patient | undefined> {
    return this.backend.getPatient(id);
  }

  async updatePatientOrganization(
    patientId: string,
    organizationId?: string,
  ): Promise<Patient | undefined> {
    return this.backend.updatePatientOrganization(patientId, organizationId);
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
    return this.backend.updatePatientBasicInfo(patientId, input);
  }

  async addPatientCondition(
    patientId: string,
    code: string,
    display: string,
    onsetDate?: string,
    source?: string,
  ): Promise<Patient | undefined> {
    return this.backend.addPatientCondition(patientId, code, display, onsetDate, source);
  }

  async getPatientIdHash(patientId: string): Promise<string | undefined> {
    return this.backend.getPatientIdHash(patientId);
  }

  async findPatientByIdHash(idHash: string): Promise<Patient | undefined> {
    return this.backend.findPatientByIdHash(idHash);
  }

  async getPatientById(id: string): Promise<Patient | undefined> {
    return this.backend.getPatientById(id);
  }

  async listPatients(): Promise<Patient[]> {
    return this.backend.listPatients();
  }

  async listConsents(patientId: string): Promise<PatientConsent[]> {
    return this.backend.listConsents(patientId);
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
    return this.backend.grantConsent(
      patientId,
      purpose,
      version,
      scope,
      options,
    );
  }

  async revokeConsent(
    patientId: string,
    purpose: string,
  ): Promise<PatientConsent | undefined> {
    return this.backend.revokeConsent(patientId, purpose);
  }

  async hasConsent(patientId: string, purpose = 'care'): Promise<boolean> {
    return this.backend.hasConsent(patientId, purpose);
  }

  async addMeasurement(
    input: Omit<Measurement, 'id' | 'createdAt'>,
  ): Promise<Measurement> {
    return this.backend.addMeasurement(input);
  }

  async findMeasurementByClientRequestId(
    patientId: string,
    clientRequestId?: string,
  ): Promise<Measurement | undefined> {
    return this.backend.findMeasurementByClientRequestId(patientId, clientRequestId);
  }

  async listMeasurements(
    patientId: string,
    type?: MeasurementType,
    limit?: number,
  ): Promise<Measurement[]> {
    return this.backend.listMeasurements(patientId, type, limit);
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
    return this.backend.pageMeasurements(patientId, query);
  }

  async createAlert(
    input: Omit<Alert, 'id' | 'createdAt' | 'status'> & { status?: AlertStatus },
  ): Promise<Alert> {
    return this.backend.createAlert(input);
  }

  async listAlerts(filter?: {
    status?: AlertStatus;
    severity?: AlertSeverity;
    includeArchived?: boolean;
    archivedOnly?: boolean;
  }): Promise<Alert[]> {
    return this.backend.listAlerts(filter);
  }

  async archiveAlerts(ids: string[], testData: boolean): Promise<number> {
    return this.backend.archiveAlerts(ids, testData);
  }

  async unarchiveAlerts(ids: string[]): Promise<number> {
    return this.backend.unarchiveAlerts(ids);
  }

  async getAlert(id: string): Promise<Alert | undefined> {
    return this.backend.getAlert(id);
  }

  async acknowledgeAlert(id: string, userId: string): Promise<Alert | undefined> {
    return this.backend.acknowledgeAlert(id, userId);
  }

  async assignAlert(id: string, userId: string): Promise<Alert | undefined> {
    return this.backend.assignAlert(id, userId);
  }

  async snoozeAlert(
    id: string,
    userId: string,
    snoozedUntil: string,
    reason: string,
  ): Promise<Alert | undefined> {
    return this.backend.snoozeAlert(id, userId, snoozedUntil, reason);
  }

  async unsnoozeAlert(
    id: string,
    userId: string,
  ): Promise<Alert | undefined> {
    return this.backend.unsnoozeAlert(id, userId);
  }

  async closeAlert(
    id: string,
    userId: string,
    disposition: string,
    note: string,
  ): Promise<Alert | undefined> {
    return this.backend.closeAlert(id, userId, disposition, note);
  }

  async addAudit(
    input: Omit<AuditEntry, 'id' | 'occurredAt'>,
  ): Promise<AuditEntry> {
    return this.backend.addAudit(input);
  }

  async listAudit(limit = 100): Promise<AuditEntry[]> {
    return this.backend.listAudit(limit);
  }

  async queryAudit(filter: AuditFilter): Promise<AuditPage> {
    return this.backend.queryAudit(filter);
  }

  async addAlertEvent(
    input: Omit<AlertEvent, 'id' | 'createdAt'>,
  ): Promise<AlertEvent> {
    return this.backend.addAlertEvent(input);
  }

  async listAlertEvents(alertId: string): Promise<AlertEvent[]> {
    return this.backend.listAlertEvents(alertId);
  }

  async addMedication(
    input: Omit<Medication, 'id' | 'createdAt'>,
  ): Promise<Medication> {
    return this.backend.addMedication(input);
  }

  async listMedications(patientId: string): Promise<Medication[]> {
    return this.backend.listMedications(patientId);
  }

  async getBaseline(
    patientId: string,
  ): Promise<PatientBaseline | undefined> {
    return this.backend.getBaseline(patientId);
  }

  async getPatientTargets(
    patientId: string,
  ): Promise<PatientTarget | undefined> {
    return this.backend.getPatientTargets(patientId);
  }

  async upsertPatientTargets(input: {
    patientId: string;
    ldlTarget?: number;
    uricAcidTarget?: number;
    note?: string;
    updatedBy: string;
  }): Promise<PatientTarget> {
    return this.backend.upsertPatientTargets(input);
  }

  async clearPatientTargets(patientId: string): Promise<void> {
    return this.backend.clearPatientTargets(patientId);
  }

  async upsertBaseline(
    input: Omit<PatientBaseline, 'updatedAt'>,
  ): Promise<PatientBaseline> {
    return this.backend.upsertBaseline(input);
  }

  async addLifestyleRecord(
    input: Omit<LifestyleRecord, 'id' | 'createdAt'>,
  ): Promise<LifestyleRecord> {
    return this.backend.addLifestyleRecord(input);
  }

  async listLifestyleRecords(
    patientId: string,
    limit = 100,
  ): Promise<LifestyleRecord[]> {
    return this.backend.listLifestyleRecords(patientId, limit);
  }

  async createPartnerOrganization(input: {
    name: string;
    apiKeyHash: string;
  }): Promise<PartnerOrganization> {
    return this.backend.createPartnerOrganization(input);
  }

  async listPartnerOrganizations(): Promise<PartnerOrganization[]> {
    return this.backend.listPartnerOrganizations();
  }

  async findPartnerOrganizationByApiKeyHash(
    apiKeyHash: string,
  ): Promise<PartnerOrganization | undefined> {
    return this.backend.findPartnerOrganizationByApiKeyHash(apiKeyHash);
  }

  async getPartnerOrganization(
    id: string,
  ): Promise<PartnerOrganization | undefined> {
    return this.backend.getPartnerOrganization(id);
  }

  async updatePartnerOrganizationStatus(
    id: string,
    status: string,
  ): Promise<PartnerOrganization | undefined> {
    return this.backend.updatePartnerOrganizationStatus(id, status);
  }

  async rotatePartnerOrganizationApiKey(
    id: string,
    apiKeyHash: string,
  ): Promise<PartnerOrganization | undefined> {
    return this.backend.rotatePartnerOrganizationApiKey(id, apiKeyHash);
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
    return this.backend.createServiceAssignment(input);
  }

  async listServiceAssignments(
    partnerOrgId?: string,
  ): Promise<ServiceAssignment[]> {
    return this.backend.listServiceAssignments(partnerOrgId);
  }

  async getActiveServiceAssignment(
    patientId: string,
    partnerOrgId: string,
  ): Promise<ServiceAssignment | undefined> {
    return this.backend.getActiveServiceAssignment(patientId, partnerOrgId);
  }

  async updateServiceAssignmentStatus(
    id: string,
    status: string,
  ): Promise<ServiceAssignment | undefined> {
    return this.backend.updateServiceAssignmentStatus(id, status);
  }

  async listCarePlans(patientId: string): Promise<CarePlan[]> {
    return this.backend.listCarePlans(patientId);
  }

  async getCarePlan(id: string): Promise<CarePlan | undefined> {
    return this.backend.getCarePlan(id);
  }

  async getActiveCarePlan(
    patientId: string,
  ): Promise<CarePlan | undefined> {
    return this.backend.getActiveCarePlan(patientId);
  }

  async createCarePlan(input: {
    patientId: string;
    createdBy: string;
    plan: CarePlanInput;
  }): Promise<CarePlan> {
    return this.backend.createCarePlan(input);
  }

  async updateCarePlan(
    id: string,
    plan: CarePlanInput,
  ): Promise<CarePlan | undefined> {
    return this.backend.updateCarePlan(id, plan);
  }

  async signCarePlan(
    id: string,
    approvedBy: string,
    followUp?: Omit<FollowUp, 'id' | 'createdAt'>,
  ): Promise<CarePlan | undefined> {
    return this.backend.signCarePlan(id, approvedBy, followUp);
  }

  async listReferrals(patientId: string): Promise<Referral[]> {
    return this.backend.listReferrals(patientId);
  }

  async getReferral(id: string): Promise<Referral | undefined> {
    return this.backend.getReferral(id);
  }

  async listReferralInbox(orgId: string): Promise<Referral[]> {
    return this.backend.listReferralInbox(orgId);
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
    return this.backend.createReferral(input);
  }

  async acceptReferral(
    id: string,
    acceptedBy: string,
    orgId: string,
  ): Promise<Referral | undefined> {
    return this.backend.acceptReferral(id, acceptedBy, orgId);
  }

  async listAllReferrals(): Promise<Referral[]> {
    return this.backend.listAllReferrals();
  }

  async listReferralSlots(orgId: string): Promise<ReferralSlot[]> {
    return this.backend.listReferralSlots(orgId);
  }

  async createReferralSlot(input: {
    orgId: string;
    department: string;
    doctorId?: string;
    startsAt: string;
    endsAt?: string;
    capacity: number;
  }): Promise<ReferralSlot> {
    return this.backend.createReferralSlot(input);
  }

  async reserveReferralSlot(
    id: string,
    orgId: string,
  ): Promise<ReferralSlot | undefined> {
    return this.backend.reserveReferralSlot(id, orgId);
  }

  async releaseReferralSlot(
    id: string,
    orgId: string,
  ): Promise<ReferralSlot | undefined> {
    return this.backend.releaseReferralSlot(id, orgId);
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
    return this.backend.updateReferral(id, patch);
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
    return this.backend.scheduleReferral(id, input, orgId);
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
    return this.backend.completeReferral(id, outcome, orgId, report);
  }

  async declineReferral(
    id: string,
    reason: string,
    orgId: string,
  ): Promise<Referral | undefined> {
    return this.backend.declineReferral(id, reason, orgId);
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
    return this.backend.addLoginEvent(input);
  }

  async listLoginEvents(filter: {
    phone?: string;
    result?: string;
    days?: number;
    limit?: number;
  }): Promise<LoginEvent[]> {
    return this.backend.listLoginEvents(filter);
  }

  async getAdminMfaPolicy(userId: string): Promise<{
    required: boolean;
    firstLoginAt?: string;
  }> {
    return this.backend.getAdminMfaPolicy(userId);
  }

  async setAdminMfaPolicy(
    userId: string,
    input: { required?: boolean; firstLoginAt?: string },
  ): Promise<void> {
    return this.backend.setAdminMfaPolicy(userId, input);
  }

  async getFirstSuccessfulLogin(userId: string): Promise<string | undefined> {
    return this.backend.getFirstSuccessfulLogin(userId);
  }

  async listSharingAgreements(): Promise<SharingAgreement[]> {
    return this.backend.listSharingAgreements();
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
    return this.backend.createSharingAgreement(input);
  }

  async revokeSharingAgreement(id: string): Promise<SharingAgreement | undefined> {
    return this.backend.revokeSharingAgreement(id);
  }

  async addIntegrationEvent(input: {
    eventType: string;
    resourceType: string;
    resourceId: string;
    payload: Record<string, unknown>;
  }): Promise<IntegrationEvent> {
    return this.backend.addIntegrationEvent(input);
  }

  async listIntegrationEvents(): Promise<IntegrationEvent[]> {
    return this.backend.listIntegrationEvents();
  }

  async ackIntegrationEvent(id: string): Promise<IntegrationEvent | undefined> {
    return this.backend.ackIntegrationEvent(id);
  }

  async createIntegrationApiKey(input: {
    name: string;
    keyHash: string;
    prefix: string;
    createdBy: string;
  }): Promise<IntegrationApiKey> {
    return this.backend.createIntegrationApiKey(input);
  }

  async listIntegrationApiKeys(): Promise<IntegrationApiKey[]> {
    return this.backend.listIntegrationApiKeys();
  }

  async findActiveIntegrationApiKey(
    keyHash: string,
  ): Promise<IntegrationApiKey | undefined> {
    return this.backend.findActiveIntegrationApiKey(keyHash);
  }

  async revokeIntegrationApiKey(
    id: string,
  ): Promise<IntegrationApiKey | undefined> {
    return this.backend.revokeIntegrationApiKey(id);
  }

  async listOrganizationOnCall(
    organizationId?: string,
  ): Promise<OrganizationOnCall[]> {
    return this.backend.listOrganizationOnCall(organizationId);
  }

  async upsertOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): Promise<OrganizationOnCall> {
    return this.backend.upsertOrganizationOnCall(input);
  }

  async addOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): Promise<OrganizationOnCall> {
    return this.backend.addOrganizationOnCall(input);
  }

  async getOrganizationBranding(
    organizationId: string,
  ): Promise<OrganizationBranding | undefined> {
    return this.backend.getOrganizationBranding(organizationId);
  }

  async setOrganizationBranding(input: {
    organizationId: string;
    logo: Buffer;
    mimeType: string;
    updatedBy: string;
  }): Promise<OrganizationBranding> {
    return this.backend.setOrganizationBranding(input);
  }

  async deleteOrganizationBranding(organizationId: string): Promise<boolean> {
    return this.backend.deleteOrganizationBranding(organizationId);
  }

  async listTenantHolidays(
    from?: string,
    to?: string,
  ): Promise<TenantHoliday[]> {
    return this.backend.listTenantHolidays(from, to);
  }

  async addTenantHoliday(input: {
    date: string;
    name: string;
    kind: 'holiday' | 'workday';
    createdBy: string;
  }): Promise<TenantHoliday> {
    return this.backend.addTenantHoliday(input);
  }

  async deleteTenantHoliday(id: string): Promise<boolean> {
    return this.backend.deleteTenantHoliday(id);
  }

  async listOnCallTemplates(): Promise<OrganizationOnCallTemplate[]> {
    return this.backend.listOnCallTemplates();
  }

  async createOnCallTemplate(input: {
    name: string;
    shifts: OnCallTemplateShift[];
    createdBy: string;
  }): Promise<OrganizationOnCallTemplate> {
    return this.backend.createOnCallTemplate(input);
  }

  async updateOnCallTemplate(
    id: string,
    input: { name?: string; shifts?: OnCallTemplateShift[] },
  ): Promise<OrganizationOnCallTemplate | undefined> {
    return this.backend.updateOnCallTemplate(id, input);
  }

  async deleteOnCallTemplate(id: string): Promise<boolean> {
    return this.backend.deleteOnCallTemplate(id);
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
    return this.backend.updateOrganizationOnCall(id, input);
  }

  async deleteOrganizationOnCall(id: string): Promise<boolean> {
    return this.backend.deleteOrganizationOnCall(id);
  }

  async listPatientCareAccess(
    patientId?: string,
  ): Promise<PatientCareAccess[]> {
    return this.backend.listPatientCareAccess(patientId);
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
    return this.backend.addPatientCareAccess(input);
  }

  async revokePatientCareAccess(
    id: string,
  ): Promise<PatientCareAccess | undefined> {
    return this.backend.revokePatientCareAccess(id);
  }

  async revokeCareAccessByConsent(
    consentReceiptId: string,
  ): Promise<number> {
    return this.backend.revokeCareAccessByConsent(consentReceiptId);
  }

  async addBreakGlassAccess(input: {
    patientId: string;
    userId: string;
    organizationId?: string;
    reason: string;
    expiresAt: string;
  }): Promise<BreakGlassAccess> {
    return this.backend.addBreakGlassAccess(input);
  }

  async listBreakGlassAccess(
    patientId?: string,
  ): Promise<BreakGlassAccess[]> {
    return this.backend.listBreakGlassAccess(patientId);
  }

  async revokeBreakGlassAccess(
    id: string,
  ): Promise<BreakGlassAccess | undefined> {
    return this.backend.revokeBreakGlassAccess(id);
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
    return this.backend.addBreakGlassIncident(input);
  }

  async listBreakGlassIncidents(filter?: {
    status?: string;
    risk?: string;
  }): Promise<BreakGlassIncident[]> {
    return this.backend.listBreakGlassIncidents(filter);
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
    return this.backend.updateBreakGlassIncident(id, patch);
  }

  async revokeConsentById(
    patientId: string,
    id: string,
  ): Promise<PatientConsent | undefined> {
    return this.backend.revokeConsentById(patientId, id);
  }

  async updatePatientAffiliation(
    patientId: string,
    residentOrgId?: string,
    managingOrgId?: string,
  ): Promise<Patient | undefined> {
    return this.backend.updatePatientAffiliation(
      patientId,
      residentOrgId,
      managingOrgId,
    );
  }

  async listPatientHandovers(patientId?: string): Promise<PatientHandover[]> {
    return this.backend.listPatientHandovers(patientId);
  }

  async createPatientHandover(input: {
    patientId: string;
    fromUserId: string;
    toUserId: string;
    reason?: string;
    summary?: string;
  }): Promise<PatientHandover> {
    return this.backend.createPatientHandover(input);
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
    return this.backend.updatePatientHandover(id, patch);
  }

  async listTransferRequests(): Promise<PatientTransferRequest[]> {
    return this.backend.listTransferRequests();
  }

  async createTransferRequest(input: {
    patientId: string;
    fromOrgId?: string;
    toOrgId: string;
    reason?: string;
    requestedBy: string;
  }): Promise<PatientTransferRequest> {
    return this.backend.createTransferRequest(input);
  }

  async updateTransferRequest(
    id: string,
    patch: Partial<PatientTransferRequest>,
  ): Promise<PatientTransferRequest | undefined> {
    return this.backend.updateTransferRequest(id, patch);
  }

  async listManagedOrganizations(): Promise<ManagedOrganization[]> {
    return this.backend.listManagedOrganizations();
  }

  async listOrganizationProfiles(): Promise<OrganizationProfile[]> {
    return this.backend.listOrganizationProfiles();
  }

  async getOrganizationProfile(
    id: string,
  ): Promise<OrganizationProfile | undefined> {
    return this.backend.getOrganizationProfile(id);
  }

  async upsertOrganizationProfile(
    input: Omit<OrganizationProfile, 'updatedAt'>,
  ): Promise<OrganizationProfile> {
    return this.backend.upsertOrganizationProfile(input);
  }

  async createOrganizationProfileChange(input: {
    organizationId: string;
    requestedBy: string;
    payload: OrganizationProfileChangePayload;
  }): Promise<OrganizationProfileChange> {
    return this.backend.createOrganizationProfileChange(input);
  }

  async listOrganizationProfileChanges(
    status?: string,
  ): Promise<OrganizationProfileChange[]> {
    return this.backend.listOrganizationProfileChanges(status);
  }

  async getOrganizationProfileChange(
    id: string,
  ): Promise<OrganizationProfileChange | undefined> {
    return this.backend.getOrganizationProfileChange(id);
  }

  async reviewOrganizationProfileChange(input: {
    id: string;
    status: 'approved' | 'rejected';
    reviewedBy: string;
    reviewNote?: string;
  }): Promise<OrganizationProfileChange | undefined> {
    return this.backend.reviewOrganizationProfileChange(input);
  }

  async touchOrganizationProfileChange(input: {
    id: string;
    lastRemindedAt?: string | null;
    remindedCount?: number;
    escalatedAt?: string | null;
  }): Promise<OrganizationProfileChange | undefined> {
    return this.backend.touchOrganizationProfileChange(input);
  }

  async listOrganizationFavorites(
    userId: string,
  ): Promise<OrganizationFavorite[]> {
    return this.backend.listOrganizationFavorites(userId);
  }

  async addOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationFavorite> {
    return this.backend.addOrganizationFavorite(userId, organizationId);
  }

  async removeOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    return this.backend.removeOrganizationFavorite(userId, organizationId);
  }

  async listOrganizationRecentVisits(
    userId: string,
    limit = 8,
  ): Promise<OrganizationRecentVisit[]> {
    return this.backend.listOrganizationRecentVisits(userId, limit);
  }

  async touchOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationRecentVisit> {
    return this.backend.touchOrganizationRecentVisit(userId, organizationId);
  }

  async clearOrganizationRecentVisits(userId: string): Promise<void> {
    return this.backend.clearOrganizationRecentVisits(userId);
  }

  async removeOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    return this.backend.removeOrganizationRecentVisit(userId, organizationId);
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
    return this.backend.createManagedOrganization(input);
  }

  async renameManagedOrganization(
    id: string,
    name: string,
  ): Promise<ManagedOrganization | undefined> {
    return this.backend.renameManagedOrganization(id, name);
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
    return this.backend.createPatientInvite(input);
  }

  async listPatientInvites(): Promise<PatientInvite[]> {
    return this.backend.listPatientInvites();
  }

  async savePatientInvitePathway(
    id: string,
    snapshot: PatientInvitePathwaySnapshot,
  ): Promise<void> {
    return this.backend.savePatientInvitePathway(id, snapshot);
  }

  async getPatientInvitePathway(
    id: string,
  ): Promise<PatientInvitePathwaySnapshot | undefined> {
    return this.backend.getPatientInvitePathway(id);
  }

  async findActivePatientInvite(
    phone: string,
    codeHash: string,
  ): Promise<PatientInvite | undefined> {
    return this.backend.findActivePatientInvite(phone, codeHash);
  }

  async markPatientInviteUsed(
    id: string,
    patientId: string,
  ): Promise<PatientInvite | undefined> {
    return this.backend.markPatientInviteUsed(id, patientId);
  }

  async refreshPatientInvite(
    id: string,
    codeHash: string,
    expiresAt: string,
  ): Promise<PatientInvite | undefined> {
    return this.backend.refreshPatientInvite(id, codeHash, expiresAt);
  }

  async listServicePackages(): Promise<ServicePackage[]> {
    return this.backend.listServicePackages();
  }

  async getServicePackage(id: string): Promise<ServicePackage | undefined> {
    return this.backend.getServicePackage(id);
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
    return this.backend.createServicePackage(input);
  }

  async updateServicePackage(
    id: string,
    patch: Partial<{
      name: string;
      durationMonths: number;
      benefits: string[];
      customLabel?: string;
      benefitFrequencies?: Record<string, number>;
      status: string;
      sortOrder: number;
    }>,
  ): Promise<ServicePackage | undefined> {
    return this.backend.updateServicePackage(id, patch);
  }

  async listPatientServiceSubscriptions(): Promise<PatientServiceSubscription[]> {
    return this.backend.listPatientServiceSubscriptions();
  }

  async getPatientServiceSubscription(
    patientId: string,
  ): Promise<PatientServiceSubscription | undefined> {
    return this.backend.getPatientServiceSubscription(patientId);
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
    return this.backend.upsertPatientServiceSubscription(input);
  }

  async revokePatientInvite(id: string): Promise<PatientInvite | undefined> {
    return this.backend.revokePatientInvite(id);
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
    return this.backend.createPatientAccount(input);
  }

  async setUserPassword(id: string, passwordHash: string): Promise<void> {
    return this.backend.setUserPassword(id, passwordHash);
  }

  async setUserMfa(
    id: string,
    input: {
      enabled?: boolean;
      secretEnc?: string | null;
      recoveryHashes?: string | null;
    },
  ): Promise<void> {
    return this.backend.setUserMfa(id, input);
  }

  async bumpTokenVersion(id: string): Promise<void> {
    return this.backend.bumpTokenVersion(id);
  }

  async setPasswordReset(
    id: string,
    resetHash: string,
    expiresAt: string,
  ): Promise<void> {
    return this.backend.setPasswordReset(id, resetHash, expiresAt);
  }

  async clearPasswordReset(id: string): Promise<void> {
    return this.backend.clearPasswordReset(id);
  }

  async addNotification(input: {
    userId: string;
    title: string;
    body: string;
    patientId?: string;
    followUpId?: string;
    link?: string;
  }): Promise<AppNotification> {
    return this.backend.addNotification(input);
  }

  async listNotifications(
    userId: string,
    limit = 50,
  ): Promise<AppNotification[]> {
    return this.backend.listNotifications(userId, limit);
  }

  async markNotificationRead(
    id: string,
    userId: string,
  ): Promise<AppNotification | undefined> {
    return this.backend.markNotificationRead(id, userId);
  }

  async countUnreadNotifications(userId: string): Promise<number> {
    return this.backend.countUnreadNotifications(userId);
  }

  async markAllNotificationsRead(userId: string): Promise<number> {
    return this.backend.markAllNotificationsRead(userId);
  }

  async createPartnerServiceRequest(
    input: Omit<
      PartnerServiceRequest,
      'id' | 'createdAt' | 'status' | 'patientName' | 'partnerOrgName'
    >,
  ): Promise<PartnerServiceRequest> {
    return this.backend.createPartnerServiceRequest(input);
  }

  async listPartnerServiceRequests(filter?: {
    partnerOrgId?: string;
    patientId?: string;
    status?: string;
  }): Promise<PartnerServiceRequest[]> {
    return this.backend.listPartnerServiceRequests(filter);
  }

  async acceptPartnerServiceRequest(
    id: string,
    input: { acceptedBy: string; assignmentId: string },
  ): Promise<PartnerServiceRequest | undefined> {
    return this.backend.acceptPartnerServiceRequest(id, input);
  }

  async updatePartnerServiceRequestStatus(
    id: string,
    input: {
      status: 'acknowledged' | 'rejected' | 'cancelled' | 'completed';
      actorId: string;
      reason?: string;
    },
  ): Promise<PartnerServiceRequest | undefined> {
    return this.backend.updatePartnerServiceRequestStatus(id, input);
  }

  async listHealthActionCheckins(
    patientId: string,
    weekKey: string,
  ): Promise<HealthActionCheckin[]> {
    return this.backend.listHealthActionCheckins(patientId, weekKey);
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
    return this.backend.upsertHealthActionCheckin(input);
  }

  async listFamilyApplications(filter?: {
    patientId?: string;
    status?: string;
  }): Promise<FamilyManagementApplication[]> {
    return this.backend.listFamilyApplications(filter);
  }

  async getFamilyApplication(id: string): Promise<FamilyManagementApplication | undefined> {
    return this.backend.getFamilyApplication(id);
  }

  async createFamilyApplication(input: {
    tenantId: string;
    patientId: string;
    organizationId?: string;
  }): Promise<FamilyManagementApplication> {
    return this.backend.createFamilyApplication(input);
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
    return this.backend.updateFamilyApplication(id, patch);
  }

  async listFamilyMembers(filter: {
    familyId?: string;
    patientId?: string;
  }): Promise<FamilyMember[]> {
    return this.backend.listFamilyMembers(filter);
  }

  async getFamilyMember(patientId: string): Promise<FamilyMember | undefined> {
    return this.backend.getFamilyMember(patientId);
  }

  async createFamilyMember(input: {
    tenantId: string;
    familyId: string;
    ownerPatientId: string;
    patientId: string;
    relationship: string;
    createdBy: string;
  }): Promise<FamilyMember> {
    return this.backend.createFamilyMember(input);
  }

  async updateFamilyMember(
    id: string,
    patch: Partial<{ status: string; relationship: string; shareHealth: boolean; weeklyReportEnabled: boolean; quietHoursEnabled: boolean; quietStart: string; quietEnd: string }>,
  ): Promise<FamilyMember | undefined> {
    return this.backend.updateFamilyMember(id, patch);
  }

  async createFamilyAlertDeferral(input: {
    tenantId: string;
    patientId: string;
    recipientUserId: string;
    alertId: string;
    scheduledAt: string;
  }): Promise<FamilyAlertDeferral | undefined> {
    return this.backend.createFamilyAlertDeferral(input);
  }

  async listPendingFamilyAlertDeferrals(
    now: string,
  ): Promise<FamilyAlertDeferral[]> {
    return this.backend.listPendingFamilyAlertDeferrals(now);
  }

  async markFamilyAlertDeferralSent(id: string, sentAt: string): Promise<void> {
    return this.backend.markFamilyAlertDeferralSent(id, sentAt);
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
    return this.backend.createFamilyCareTask(input);
  }

  async listFamilyCareTasks(filter: {
    familyId?: string;
    status?: string;
  }): Promise<FamilyCareTask[]> {
    return this.backend.listFamilyCareTasks(filter);
  }

  async getFamilyCareTask(id: string): Promise<FamilyCareTask | undefined> {
    return this.backend.getFamilyCareTask(id);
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
    return this.backend.updateFamilyCareTask(id, patch);
  }

  async listPartnerFollowUpTasks(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    prescriptionId?: string;
    status?: string;
    statuses?: string[];
  }): Promise<PartnerFollowUpTask[]> {
    return this.backend.listPartnerFollowUpTasks(filter);
  }

  async getPartnerFollowUpTask(id: string): Promise<PartnerFollowUpTask | undefined> {
    return this.backend.getPartnerFollowUpTask(id);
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
    return this.backend.createPartnerFollowUpTask(input);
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
    return this.backend.updatePartnerFollowUpTask(id, patch);
  }

  async listPartnerSuggestions(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    status?: string;
    statuses?: string[];
  }): Promise<PartnerSuggestion[]> {
    return this.backend.listPartnerSuggestions(filter);
  }

  async getPartnerSuggestion(id: string): Promise<PartnerSuggestion | undefined> {
    return this.backend.getPartnerSuggestion(id);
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
    return this.backend.createPartnerSuggestion(input);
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
    return this.backend.updatePartnerSuggestion(id, patch);
  }

  async createPartnerEngagement(
    input: Omit<PartnerEngagement, 'id' | 'createdAt'>,
  ): Promise<PartnerEngagement> {
    return this.backend.createPartnerEngagement(input);
  }

  async listPartnerEngagements(
    partnerOrgId: string,
  ): Promise<PartnerEngagement[]> {
    return this.backend.listPartnerEngagements(partnerOrgId);
  }

  async createPartnerEscalation(
    input: Omit<PartnerEscalation, 'id' | 'createdAt'>,
  ): Promise<PartnerEscalation> {
    return this.backend.createPartnerEscalation(input);
  }

  async listPartnerEscalations(filter?: {
    partnerOrgId?: string;
    status?: string;
  }): Promise<PartnerEscalation[]> {
    return this.backend.listPartnerEscalations(filter);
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
    return this.backend.resolvePartnerEscalation(id, input);
  }

  async stopMedication(
    id: string,
    patientId: string,
  ): Promise<Medication | undefined> {
    return this.backend.stopMedication(id, patientId);
  }

  async addFollowUp(
    input: Omit<FollowUp, 'id' | 'createdAt'>,
  ): Promise<FollowUp> {
    return this.backend.addFollowUp(input);
  }

  async reopenFollowUp(id: string, note: string): Promise<FollowUp | undefined> {
    return this.backend.reopenFollowUp(id, note);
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
    return this.backend.updateFollowUp(id, patch);
  }

  async getProviderProfileId(userId: string): Promise<string | undefined> {
    return this.backend.getProviderProfileId(userId);
  }

  async listFollowUps(patientId: string): Promise<FollowUp[]> {
    return this.backend.listFollowUps(patientId);
  }

  async saveFollowUpResponse(
    id: string,
    response: FollowUpPatientResponse,
  ): Promise<void> {
    return this.backend.saveFollowUpResponse(id, response);
  }

  async getFollowUpResponse(
    id: string,
  ): Promise<FollowUpPatientResponse | undefined> {
    return this.backend.getFollowUpResponse(id);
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
    return this.backend.addDocument(input);
  }

  async listDocuments(patientId: string): Promise<DocumentRecord[]> {
    return this.backend.listDocuments(patientId);
  }

  async getDocument(patientId: string, documentId: string) {
    return this.backend.getDocument(patientId, documentId);
  }

  async verifyDocument(
    patientId: string,
    documentId: string,
    verifierId: string,
  ) {
    return this.backend.verifyDocument(patientId, documentId, verifierId);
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
    return this.backend.addLabResult(input);
  }

  async listLabResults(
    patientId: string,
    documentId?: string,
  ): Promise<LabResultRecord[]> {
    return this.backend.listLabResults(patientId, documentId);
  }

  async findExternalPatientIdentifier(
    tenantId: string,
    sourceSystem: string,
    externalPatientId: string,
  ): Promise<ExternalPatientIdentifier | undefined> {
    return this.backend.findExternalPatientIdentifier(
      tenantId,
      sourceSystem,
      externalPatientId,
    );
  }

  async listExternalPatientIdentifiers(
    tenantId: string,
    patientId?: string,
  ): Promise<ExternalPatientIdentifier[]> {
    return this.backend.listExternalPatientIdentifiers(tenantId, patientId);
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
    return this.backend.createImportJob(input);
  }

  async listImportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed'>,
    limit = 20,
  ): Promise<ImportJob[]> {
    return this.backend.listImportJobs(statuses, limit);
  }

  async getImportJob(id: string): Promise<ImportJob | undefined> {
    return this.backend.getImportJob(id);
  }

  async claimNextImportJob(): Promise<ImportJob | undefined> {
    return this.backend.claimNextImportJob();
  }

  async markImportJobRunning(id: string): Promise<void> {
    return this.backend.markImportJobRunning(id);
  }

  async completeImportJob(
    id: string,
    input: { result: unknown; batchId?: string },
  ): Promise<void> {
    return this.backend.completeImportJob(id, input);
  }

  async failImportJob(id: string, error: string): Promise<void> {
    return this.backend.failImportJob(id, error);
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
    return this.backend.createExportJob(input);
  }

  async listExportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed' | 'expired'>,
    limit = 100,
  ): Promise<ExportJob[]> {
    return this.backend.listExportJobs(statuses, limit);
  }

  async markExportJobExpired(id: string): Promise<void> {
    return this.backend.markExportJobExpired(id);
  }

  async acquireHeavyTask(
    scope: string,
    key: string,
    holder: string,
    maxScope: number,
    maxKey: number,
    ttlSeconds: number,
  ): Promise<string | undefined> {
    return this.backend.acquireHeavyTask(
      scope,
      key,
      holder,
      maxScope,
      maxKey,
      ttlSeconds,
    );
  }

  async releaseHeavyTask(id: string): Promise<void> {
    return this.backend.releaseHeavyTask(id);
  }

  async touchWorkerHeartbeat(workerId: string): Promise<void> {
    return this.backend.touchWorkerHeartbeat(workerId);
  }

  async getTaskQueueSnapshot(): Promise<TaskQueueSnapshot> {
    return this.backend.getTaskQueueSnapshot();
  }

  async countActiveExportJobs(tenantId: string): Promise<number> {
    return this.backend.countActiveExportJobs(tenantId);
  }

  async getExportJobFileData(id: string): Promise<Buffer | undefined> {
    return this.backend.getExportJobFileData(id);
  }

  async getExportJob(id: string): Promise<ExportJob | undefined> {
    return this.backend.getExportJob(id);
  }

  async claimNextExportJob(): Promise<ExportJob | undefined> {
    return this.backend.claimNextExportJob();
  }

  async markExportJobRunning(id: string): Promise<void> {
    return this.backend.markExportJobRunning(id);
  }

  async completeExportJob(
    id: string,
    input: { fileName: string; filePath?: string; fileSize: number; fileData: Buffer; expiresAt: string },
  ): Promise<void> {
    return this.backend.completeExportJob(id, input);
  }

  async failExportJob(id: string, error: string): Promise<void> {
    return this.backend.failExportJob(id, error);
  }

  async createPatientExportRequest(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): Promise<PatientExportRequest> {
    return this.backend.createPatientExportRequest(input);
  }

  async listPatientExportRequests(
    tenantId: string,
    opts?: { status?: string; requestedBy?: string },
  ): Promise<PatientExportRequest[]> {
    return this.backend.listPatientExportRequests(tenantId, opts);
  }

  async getPatientExportRequest(id: string): Promise<PatientExportRequest | undefined> {
    return this.backend.getPatientExportRequest(id);
  }

  async reviewPatientExportRequest(
    id: string,
    status: 'approved' | 'rejected',
    reviewedBy: string,
    note?: string,
  ): Promise<PatientExportRequest | undefined> {
    return this.backend.reviewPatientExportRequest(id, status, reviewedBy, note);
  }

  async deletePatientExportRequest(id: string, requestedBy: string): Promise<boolean> {
    return this.backend.deletePatientExportRequest(id, requestedBy);
  }

  async markPatientExportRequestExported(id: string): Promise<void> {
    return this.backend.markPatientExportRequestExported(id);
  }

  async deleteExternalPatientIdentifier(id: string, tenantId: string): Promise<boolean> {
    return this.backend.deleteExternalPatientIdentifier(id, tenantId);
  }

  async createExternalPatientIdentifier(input: {
    tenantId: string;
    organizationId?: string;
    patientId: string;
    sourceSystem?: string;
    externalPatientId: string;
    createdBy?: string;
  }): Promise<ExternalPatientIdentifier> {
    return this.backend.createExternalPatientIdentifier(input);
  }

  async createDataImportBatch(input: Parameters<StoreBackend['createDataImportBatch']>[0]): Promise<DataImportBatch> {
    return this.backend.createDataImportBatch(input);
  }

  async listDataImportBatches(tenantId: string, organizationId?: string, limit?: number): Promise<DataImportBatch[]> {
    return this.backend.listDataImportBatches(tenantId, organizationId, limit);
  }

  async getDataImportBatch(id: string): Promise<DataImportBatch | undefined> {
    return this.backend.getDataImportBatch(id);
  }

  async markDataImportBatchRolledBack(id: string, rolledBackAt: string): Promise<DataImportBatch | undefined> {
    return this.backend.markDataImportBatchRolledBack(id, rolledBackAt);
  }

  async deleteMeasurementsByIds(ids: string[]): Promise<number> {
    return this.backend.deleteMeasurementsByIds(ids);
  }

  async deleteLabResultsByIds(ids: string[]): Promise<number> {
    return this.backend.deleteLabResultsByIds(ids);
  }

  async deleteMedicationsByIds(ids: string[]): Promise<number> {
    return this.backend.deleteMedicationsByIds(ids);
  }

  async getUserRole(id: string): Promise<Role | undefined> {
    return this.backend.getUserRole(id);
  }
}
















