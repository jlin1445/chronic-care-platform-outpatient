import {
  DatabaseStats,
  Alert,
  AlertEvent,
  AlertSeverity,
  AlertStatus,
  AuditEntry,
  AuditFilter,
  AuditPage,
  DocumentFile,
  DocumentMetadata,
  DocumentRecord,
  FollowUp,
  FollowUpPatientResponse,
  DataImportBatch,
  ExternalPatientIdentifier,
  PatientExportRequest,
  ExportJob,
  ImportJob,
  TaskQueueSnapshot,
  LabResultRecord,
  Medication,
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
  PatientCareAccess,
  PatientHandover,
  PatientTransferRequest,
  ReferralSlot,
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
  PatientBaseline,
  PatientTarget,
  PatientInvite,
  PatientInvitePathwaySnapshot,
  ServicePackage,
  PatientServiceSubscription,
  CarePlan,
  CarePlanInput,
  Referral,
  LoginEvent,
  AppNotification,
  BreakGlassAccess,
  BreakGlassIncident,
  LifestyleRecord,
  Measurement,
  MeasurementType,
  Patient,
  PatientConsent,
  Role,
  SharingAgreement,
  IntegrationEvent,
  IntegrationApiKey,
  User,
} from './store.types';

export type MaybePromise<T> = T | Promise<T>;

export interface StoreBackend {
  reset(): MaybePromise<void>;

  databaseStats(): MaybePromise<DatabaseStats | null>;

  findUserByPhone(phone: string): MaybePromise<User | undefined>;
  findUserByUsername(username: string): MaybePromise<User | undefined>;
  findUserById(id: string): MaybePromise<User | undefined>;
  findUserByIdNumber(idNumber: string): MaybePromise<User | undefined>;
  getProviderProfileId(userId: string): MaybePromise<string | undefined>;

  getPatientByUserId(userId: string): MaybePromise<Patient | undefined>;
  deleteOrphanPatientUser(userId: string): MaybePromise<boolean>;
  getPatient(id: string): MaybePromise<Patient | undefined>;
  getPatientById(id: string): MaybePromise<Patient | undefined>;
  listPatients(): MaybePromise<Patient[]>;
  updatePatientOrganization(
    patientId: string,
    organizationId?: string,
  ): MaybePromise<Patient | undefined>;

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
  ): MaybePromise<Patient | undefined>;

  addPatientCondition(
    patientId: string,
    code: string,
    display: string,
    onsetDate?: string,
    source?: string,
  ): MaybePromise<Patient | undefined>;
  getPatientIdHash(patientId: string): MaybePromise<string | undefined>;

  findPatientByIdHash(idHash: string): MaybePromise<Patient | undefined>;

  listConsents(patientId: string): MaybePromise<PatientConsent[]>;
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
  ): MaybePromise<PatientConsent>;
  revokeConsent(patientId: string, purpose: string): MaybePromise<PatientConsent | undefined>;
  revokeConsentById(patientId: string, id: string): MaybePromise<PatientConsent | undefined>;
  hasConsent(patientId: string, purpose?: string): MaybePromise<boolean>;

  addMeasurement(input: Omit<Measurement, 'id' | 'createdAt'>): MaybePromise<Measurement>;
  findMeasurementByClientRequestId(
    patientId: string,
    clientRequestId?: string,
  ): MaybePromise<Measurement | undefined>;
  listMeasurements(
    patientId: string,
    type?: MeasurementType,
    limit?: number,
  ): MaybePromise<Measurement[]>;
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
  ): MaybePromise<{ items: Measurement[]; total: number }>;

  createAlert(
    input: Omit<Alert, 'id' | 'createdAt' | 'status'> & { status?: AlertStatus },
  ): MaybePromise<Alert>;
  listAlerts(filter?: {
    status?: AlertStatus;
    severity?: AlertSeverity;
    includeArchived?: boolean;
    archivedOnly?: boolean;
  }): MaybePromise<Alert[]>;
  archiveAlerts(ids: string[], testData: boolean): MaybePromise<number>;
  unarchiveAlerts(ids: string[]): MaybePromise<number>;
  getAlert(id: string): MaybePromise<Alert | undefined>;
  acknowledgeAlert(id: string, userId: string): MaybePromise<Alert | undefined>;
  assignAlert(id: string, userId: string): MaybePromise<Alert | undefined>;
  snoozeAlert(
    id: string,
    userId: string,
    snoozedUntil: string,
    reason: string,
  ): MaybePromise<Alert | undefined>;
  unsnoozeAlert(id: string, userId: string): MaybePromise<Alert | undefined>;
  closeAlert(
    id: string,
    userId: string,
    disposition: string,
    note: string,
  ): MaybePromise<Alert | undefined>;

  addAlertEvent(input: Omit<AlertEvent, 'id' | 'createdAt'>): MaybePromise<AlertEvent>;
  listAlertEvents(alertId: string): MaybePromise<AlertEvent[]>;

  addAudit(input: Omit<AuditEntry, 'id' | 'occurredAt'>): MaybePromise<AuditEntry>;
  listAudit(limit?: number): MaybePromise<AuditEntry[]>;
  queryAudit(filter: AuditFilter): MaybePromise<AuditPage>;

  addFollowUp(
    input: Omit<FollowUp, 'id' | 'createdAt'>,
  ): MaybePromise<FollowUp>;
  reopenFollowUp(id: string, note: string): MaybePromise<FollowUp | undefined>;
  listFollowUps(patientId: string): MaybePromise<FollowUp[]>;
  saveFollowUpResponse(
    id: string,
    response: FollowUpPatientResponse,
  ): MaybePromise<void>;
  getFollowUpResponse(
    id: string,
  ): MaybePromise<FollowUpPatientResponse | undefined>;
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
  ): MaybePromise<FollowUp | undefined>;

  addMedication(
    input: Omit<Medication, 'id' | 'createdAt'>,
  ): MaybePromise<Medication>;
  listMedications(patientId: string): MaybePromise<Medication[]>;
  stopMedication(id: string, patientId: string): MaybePromise<Medication | undefined>;

  getBaseline(patientId: string): MaybePromise<PatientBaseline | undefined>;
  getPatientTargets(patientId: string): MaybePromise<PatientTarget | undefined>;
  upsertPatientTargets(input: {
    patientId: string;
    ldlTarget?: number;
    uricAcidTarget?: number;
    note?: string;
    updatedBy: string;
  }): MaybePromise<PatientTarget>;
  clearPatientTargets(patientId: string): MaybePromise<void>;
  upsertBaseline(
    input: Omit<PatientBaseline, 'updatedAt'>,
  ): MaybePromise<PatientBaseline>;

  addLifestyleRecord(
    input: Omit<LifestyleRecord, 'id' | 'createdAt'>,
  ): MaybePromise<LifestyleRecord>;
  listLifestyleRecords(
    patientId: string,
    limit?: number,
  ): MaybePromise<LifestyleRecord[]>;

  createPartnerOrganization(input: {
    name: string;
    apiKeyHash: string;
  }): MaybePromise<PartnerOrganization>;
  listPartnerOrganizations(): MaybePromise<PartnerOrganization[]>;
  findPartnerOrganizationByApiKeyHash(
    apiKeyHash: string,
  ): MaybePromise<PartnerOrganization | undefined>;
  getPartnerOrganization(id: string): MaybePromise<PartnerOrganization | undefined>;
  updatePartnerOrganizationStatus(
    id: string,
    status: string,
  ): MaybePromise<PartnerOrganization | undefined>;
  rotatePartnerOrganizationApiKey(
    id: string,
    apiKeyHash: string,
  ): MaybePromise<PartnerOrganization | undefined>;
  createServiceAssignment(input: {
    patientId: string;
    partnerOrgId: string;
    memberId?: string;
    scopes: string[];
    startsAt: string;
    endsAt?: string;
    createdBy: string;
  }): MaybePromise<ServiceAssignment>;
  listServiceAssignments(partnerOrgId?: string): MaybePromise<ServiceAssignment[]>;
  getActiveServiceAssignment(
    patientId: string,
    partnerOrgId: string,
  ): MaybePromise<ServiceAssignment | undefined>;
  updateServiceAssignmentStatus(
    id: string,
    status: string,
  ): MaybePromise<ServiceAssignment | undefined>;

  listCarePlans(patientId: string): MaybePromise<CarePlan[]>;
  getCarePlan(id: string): MaybePromise<CarePlan | undefined>;
  getActiveCarePlan(
    patientId: string,
  ): MaybePromise<CarePlan | undefined>;
  createCarePlan(input: {
    patientId: string;
    createdBy: string;
    plan: CarePlanInput;
  }): MaybePromise<CarePlan>;
  updateCarePlan(
    id: string,
    plan: CarePlanInput,
  ): MaybePromise<CarePlan | undefined>;
  signCarePlan(
    id: string,
    approvedBy: string,
    followUp?: Omit<FollowUp, 'id' | 'createdAt'>,
  ): MaybePromise<CarePlan | undefined>;
  listReferrals(patientId: string): MaybePromise<Referral[]>;
  getReferral(id: string): MaybePromise<Referral | undefined>;
  listReferralInbox(orgId: string): MaybePromise<Referral[]>;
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
  }): MaybePromise<Referral>;
  acceptReferral(
    id: string,
    acceptedBy: string,
    orgId: string,
  ): MaybePromise<Referral | undefined>;
  listAllReferrals(): MaybePromise<Referral[]>;
  listReferralSlots(orgId: string): MaybePromise<ReferralSlot[]>;
  createReferralSlot(input: {
    orgId: string;
    department: string;
    doctorId?: string;
    startsAt: string;
    endsAt?: string;
    capacity: number;
  }): MaybePromise<ReferralSlot>;
  reserveReferralSlot(id: string, orgId: string): MaybePromise<ReferralSlot | undefined>;
  releaseReferralSlot(id: string, orgId: string): MaybePromise<ReferralSlot | undefined>;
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
  ): MaybePromise<Referral | undefined>;
  scheduleReferral(
    id: string,
    input: {
      appointmentAt: string;
      toDepartment?: string;
      toDoctorId?: string;
      scheduledBy?: string;
    },
    orgId: string,
  ): MaybePromise<Referral | undefined>;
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
  ): MaybePromise<Referral | undefined>;
  declineReferral(
    id: string,
    reason: string,
    orgId: string,
  ): MaybePromise<Referral | undefined>;

  addLoginEvent(input: {
    userId?: string;
    phone: string;
    role?: string;
    result: 'success' | 'failed' | 'blocked';
    reason?: string;
    ip?: string;
    userAgent?: string;
  }): MaybePromise<LoginEvent>;
  listLoginEvents(filter: {
    phone?: string;
    result?: string;
    days?: number;
    limit?: number;
  }): MaybePromise<LoginEvent[]>;

  getAdminMfaPolicy(userId: string): MaybePromise<{
    required: boolean;
    firstLoginAt?: string;
  }>;

  setAdminMfaPolicy(
    userId: string,
    input: { required?: boolean; firstLoginAt?: string },
  ): MaybePromise<void>;

  getFirstSuccessfulLogin(userId: string): MaybePromise<string | undefined>;

  listSharingAgreements(): MaybePromise<SharingAgreement[]>;

  createSharingAgreement(input: {
    fromOrgId: string;
    toOrgId: string;
    agreementType: string;
    validFrom?: string;
    validTo?: string;
    note?: string;
    createdBy: string;
  }): MaybePromise<SharingAgreement>;

  revokeSharingAgreement(id: string): MaybePromise<SharingAgreement | undefined>;

  addIntegrationEvent(input: {
    eventType: string;
    resourceType: string;
    resourceId: string;
    payload: Record<string, unknown>;
  }): MaybePromise<IntegrationEvent>;

  listIntegrationEvents(): MaybePromise<IntegrationEvent[]>;

  ackIntegrationEvent(id: string): MaybePromise<IntegrationEvent | undefined>;

  createIntegrationApiKey(input: {
    name: string;
    keyHash: string;
    prefix: string;
    createdBy: string;
  }): MaybePromise<IntegrationApiKey>;

  listIntegrationApiKeys(): MaybePromise<IntegrationApiKey[]>;

  findActiveIntegrationApiKey(
    keyHash: string,
  ): MaybePromise<IntegrationApiKey | undefined>;

  revokeIntegrationApiKey(
    id: string,
  ): MaybePromise<IntegrationApiKey | undefined>;

  listOrganizationOnCall(
    organizationId?: string,
  ): MaybePromise<OrganizationOnCall[]>;
  upsertOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): MaybePromise<OrganizationOnCall>;
  addOrganizationOnCall(input: {
    organizationId: string;
    userId: string;
    weekdays?: string;
    startMinute?: number;
    endMinute?: number;
    createdBy: string;
  }): MaybePromise<OrganizationOnCall>;
  getOrganizationBranding(
    organizationId: string,
  ): MaybePromise<OrganizationBranding | undefined>;
  setOrganizationBranding(input: {
    organizationId: string;
    logo: Buffer;
    mimeType: string;
    updatedBy: string;
  }): MaybePromise<OrganizationBranding>;
  deleteOrganizationBranding(organizationId: string): MaybePromise<boolean>;

  listTenantHolidays(
    from?: string,
    to?: string,
  ): MaybePromise<TenantHoliday[]>;
  addTenantHoliday(input: {
    date: string;
    name: string;
    kind: 'holiday' | 'workday';
    createdBy: string;
  }): MaybePromise<TenantHoliday>;
  deleteTenantHoliday(id: string): MaybePromise<boolean>;

  listOnCallTemplates(): MaybePromise<OrganizationOnCallTemplate[]>;
  createOnCallTemplate(input: {
    name: string;
    shifts: OnCallTemplateShift[];
    createdBy: string;
  }): MaybePromise<OrganizationOnCallTemplate>;
  updateOnCallTemplate(
    id: string,
    input: { name?: string; shifts?: OnCallTemplateShift[] },
  ): MaybePromise<OrganizationOnCallTemplate | undefined>;
  deleteOnCallTemplate(id: string): MaybePromise<boolean>;

  updateOrganizationOnCall(
    id: string,
    input: {
      weekdays?: string;
      startMinute?: number;
      endMinute?: number;
      userId?: string;
    },
  ): MaybePromise<OrganizationOnCall | undefined>;
  deleteOrganizationOnCall(id: string): MaybePromise<boolean>;

  listPatientCareAccess(patientId?: string): MaybePromise<PatientCareAccess[]>;
  addPatientCareAccess(input: {
    patientId: string;
    organizationId: string;
    userId?: string;
    dataScopes?: string[];
    purpose?: string;
    expiresAt?: string;
    consentReceiptId?: string;
    consentExceptionReason?: string;
    grantedBy: string;
  }): MaybePromise<PatientCareAccess>;
  revokePatientCareAccess(id: string): MaybePromise<PatientCareAccess | undefined>;
  revokeCareAccessByConsent(consentReceiptId: string): MaybePromise<number>;

  listPatientHandovers(patientId?: string): MaybePromise<PatientHandover[]>;
  createPatientHandover(input: {
    patientId: string;
    fromUserId: string;
    toUserId: string;
    reason?: string;
    summary?: string;
  }): MaybePromise<PatientHandover>;
  updatePatientHandover(
    id: string,
    patch: Partial<
      Pick<
        PatientHandover,
        'status' | 'acceptedAt' | 'rejectedAt' | 'cancelledAt'
      >
    >,
  ): MaybePromise<PatientHandover | undefined>;

  addBreakGlassAccess(input: {
    patientId: string;
    userId: string;
    organizationId?: string;
    reason: string;
    expiresAt: string;
  }): MaybePromise<BreakGlassAccess>;
  listBreakGlassAccess(patientId?: string): MaybePromise<BreakGlassAccess[]>;
  revokeBreakGlassAccess(id: string): MaybePromise<BreakGlassAccess | undefined>;

  addBreakGlassIncident(input: {
    breakGlassAccessId: string;
    patientId: string;
    userId: string;
    organizationId?: string;
    riskLevel: 'high' | 'medium' | 'low';
    flags: string[];
    reason: string;
  }): MaybePromise<BreakGlassIncident>;
  listBreakGlassIncidents(filter?: {
    status?: string;
    risk?: string;
  }): MaybePromise<BreakGlassIncident[]>;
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
  ): MaybePromise<BreakGlassIncident | undefined>;
  updatePatientAffiliation(
    patientId: string,
    residentOrgId?: string,
    managingOrgId?: string,
  ): MaybePromise<Patient | undefined>;

  listTransferRequests(): MaybePromise<PatientTransferRequest[]>;
  createTransferRequest(input: {
    patientId: string;
    fromOrgId?: string;
    toOrgId: string;
    reason?: string;
    requestedBy: string;
  }): MaybePromise<PatientTransferRequest>;
  updateTransferRequest(
    id: string,
    patch: Partial<PatientTransferRequest>,
  ): MaybePromise<PatientTransferRequest | undefined>;

  listManagedOrganizations(): MaybePromise<ManagedOrganization[]>;
  listOrganizationProfiles(): MaybePromise<OrganizationProfile[]>;
  getOrganizationProfile(
    id: string,
  ): MaybePromise<OrganizationProfile | undefined>;
  upsertOrganizationProfile(
    input: Omit<OrganizationProfile, 'updatedAt'>,
  ): MaybePromise<OrganizationProfile>;
  createOrganizationProfileChange(input: {
    organizationId: string;
    requestedBy: string;
    payload: OrganizationProfileChangePayload;
  }): MaybePromise<OrganizationProfileChange>;
  listOrganizationProfileChanges(
    status?: string,
  ): MaybePromise<OrganizationProfileChange[]>;
  getOrganizationProfileChange(
    id: string,
  ): MaybePromise<OrganizationProfileChange | undefined>;
  reviewOrganizationProfileChange(input: {
    id: string;
    status: 'approved' | 'rejected';
    reviewedBy: string;
    reviewNote?: string;
  }): MaybePromise<OrganizationProfileChange | undefined>;
  touchOrganizationProfileChange(input: {
    id: string;
    lastRemindedAt?: string | null;
    remindedCount?: number;
    escalatedAt?: string | null;
  }): MaybePromise<OrganizationProfileChange | undefined>;
  listOrganizationFavorites(
    userId: string,
  ): MaybePromise<OrganizationFavorite[]>;
  addOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): MaybePromise<OrganizationFavorite>;
  removeOrganizationFavorite(
    userId: string,
    organizationId: string,
  ): MaybePromise<void>;
  listOrganizationRecentVisits(
    userId: string,
    limit?: number,
  ): MaybePromise<OrganizationRecentVisit[]>;
  touchOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): MaybePromise<OrganizationRecentVisit>;
  clearOrganizationRecentVisits(userId: string): MaybePromise<void>;
  removeOrganizationRecentVisit(
    userId: string,
    organizationId: string,
  ): MaybePromise<void>;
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
  }): MaybePromise<ManagedOrganization>;

  renameManagedOrganization(
    id: string,
    name: string,
  ): MaybePromise<ManagedOrganization | undefined>;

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
  }): MaybePromise<PatientInvite>;
  listPatientInvites(): MaybePromise<PatientInvite[]>;
  savePatientInvitePathway(
    id: string,
    snapshot: PatientInvitePathwaySnapshot,
  ): MaybePromise<void>;
  getPatientInvitePathway(
    id: string,
  ): MaybePromise<PatientInvitePathwaySnapshot | undefined>;
  findActivePatientInvite(
    phone: string,
    codeHash: string,
  ): MaybePromise<PatientInvite | undefined>;
  markPatientInviteUsed(
    id: string,
    patientId: string,
  ): MaybePromise<PatientInvite | undefined>;
  revokePatientInvite(id: string): MaybePromise<PatientInvite | undefined>;
  refreshPatientInvite(
    id: string,
    codeHash: string,
    expiresAt: string,
  ): MaybePromise<PatientInvite | undefined>;

  listServicePackages(): MaybePromise<ServicePackage[]>;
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
  }): MaybePromise<ServicePackage>;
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
  ): MaybePromise<ServicePackage | undefined>;
  getServicePackage(id: string): MaybePromise<ServicePackage | undefined>;
  listPatientServiceSubscriptions(): MaybePromise<PatientServiceSubscription[]>;
  getPatientServiceSubscription(
    patientId: string,
  ): MaybePromise<PatientServiceSubscription | undefined>;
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
  }): MaybePromise<PatientServiceSubscription>;
  createPatientAccount(input: {
    name: string;
    phone: string;
    diseases: string[];
    organizationId: string;
    regionCode: string;
    birthDate?: string;
    sex?: string;
    idHash?: string;
  }): MaybePromise<Patient>;
  setUserPassword(id: string, passwordHash: string): MaybePromise<void>;
  setUserMfa(
    id: string,
    input: {
      enabled?: boolean;
      secretEnc?: string | null;
      recoveryHashes?: string | null;
    },
  ): MaybePromise<void>;
  bumpTokenVersion(id: string): MaybePromise<void>;
  setPasswordReset(
    id: string,
    resetHash: string,
    expiresAt: string,
  ): MaybePromise<void>;
  clearPasswordReset(id: string): MaybePromise<void>;

  addNotification(input: {
    userId: string;
    title: string;
    body: string;
    patientId?: string;
    followUpId?: string;
    link?: string;
  }): MaybePromise<AppNotification>;
  listNotifications(
    userId: string,
    limit?: number,
  ): MaybePromise<AppNotification[]>;
  markNotificationRead(
    id: string,
    userId: string,
  ): MaybePromise<AppNotification | undefined>;
  countUnreadNotifications(userId: string): MaybePromise<number>;
  markAllNotificationsRead(userId: string): MaybePromise<number>;

  createPartnerServiceRequest(
    input: Omit<
      PartnerServiceRequest,
      'id' | 'createdAt' | 'status' | 'patientName' | 'partnerOrgName'
    >,
  ): MaybePromise<PartnerServiceRequest>;
  listPartnerServiceRequests(filter?: {
    partnerOrgId?: string;
    patientId?: string;
    status?: string;
  }): MaybePromise<PartnerServiceRequest[]>;
  acceptPartnerServiceRequest(
    id: string,
    input: { acceptedBy: string; assignmentId: string },
  ): MaybePromise<PartnerServiceRequest | undefined>;
  updatePartnerServiceRequestStatus(
    id: string,
    input: {
      status: 'acknowledged' | 'rejected' | 'cancelled' | 'completed';
      actorId: string;
      reason?: string;
    },
  ): MaybePromise<PartnerServiceRequest | undefined>;

  listHealthActionCheckins(patientId: string, weekKey: string): MaybePromise<HealthActionCheckin[]>;
  upsertHealthActionCheckin(input: {
    tenantId: string;
    patientId: string;
    weekKey: string;
    actionIndex: number;
    domain: string;
    action: string;
    completed: boolean;
  }): MaybePromise<HealthActionCheckin>;

  listFamilyApplications(filter?: {
    patientId?: string;
    status?: string;
  }): MaybePromise<FamilyManagementApplication[]>;
  getFamilyApplication(id: string): MaybePromise<FamilyManagementApplication | undefined>;
  createFamilyApplication(input: {
    tenantId: string;
    patientId: string;
    organizationId?: string;
  }): MaybePromise<FamilyManagementApplication>;
  updateFamilyApplication(
    id: string,
    patch: Partial<{
      status: string;
      familyId: string;
      reviewedBy: string;
      reviewedAt: string;
      rejectReason: string;
    }>,
  ): MaybePromise<FamilyManagementApplication | undefined>;
  listFamilyMembers(filter: {
    familyId?: string;
    patientId?: string;
  }): MaybePromise<FamilyMember[]>;
  getFamilyMember(patientId: string): MaybePromise<FamilyMember | undefined>;
  createFamilyMember(input: {
    tenantId: string;
    familyId: string;
    ownerPatientId: string;
    patientId: string;
    relationship: string;
    createdBy: string;
  }): MaybePromise<FamilyMember>;
  updateFamilyMember(
    id: string,
    patch: Partial<{ status: string; relationship: string; shareHealth: boolean; weeklyReportEnabled: boolean; quietHoursEnabled: boolean; quietStart: string; quietEnd: string }>,
  ): MaybePromise<FamilyMember | undefined>;
  createFamilyAlertDeferral(input: {
    tenantId: string;
    patientId: string;
    recipientUserId: string;
    alertId: string;
    scheduledAt: string;
  }): MaybePromise<FamilyAlertDeferral | undefined>;
  listPendingFamilyAlertDeferrals(now: string): MaybePromise<FamilyAlertDeferral[]>;
  markFamilyAlertDeferralSent(id: string, sentAt: string): MaybePromise<void>;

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
  }): MaybePromise<FamilyCareTask>;
  listFamilyCareTasks(filter: {
    familyId?: string;
    status?: string;
  }): MaybePromise<FamilyCareTask[]>;
  getFamilyCareTask(id: string): MaybePromise<FamilyCareTask | undefined>;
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
  ): MaybePromise<FamilyCareTask | undefined>;

  listPartnerFollowUpTasks(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    prescriptionId?: string;
    status?: string;
    statuses?: string[];
  }): MaybePromise<PartnerFollowUpTask[]>;
  getPartnerFollowUpTask(id: string): MaybePromise<PartnerFollowUpTask | undefined>;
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
  }): MaybePromise<PartnerFollowUpTask>;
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
  ): MaybePromise<PartnerFollowUpTask | undefined>;

  listPartnerSuggestions(filter: {
    patientId?: string;
    partnerOrgId?: string;
    memberId?: string;
    status?: string;
    statuses?: string[];
  }): MaybePromise<PartnerSuggestion[]>;
  getPartnerSuggestion(id: string): MaybePromise<PartnerSuggestion | undefined>;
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
  }): MaybePromise<PartnerSuggestion>;
  updatePartnerSuggestion(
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
  ): MaybePromise<PartnerSuggestion | undefined>;

  createPartnerEngagement(
    input: Omit<PartnerEngagement, 'id' | 'createdAt'>,
  ): MaybePromise<PartnerEngagement>;
  listPartnerEngagements(
    partnerOrgId: string,
  ): MaybePromise<PartnerEngagement[]>;

  createPartnerEscalation(
    input: Omit<PartnerEscalation, 'id' | 'createdAt'>,
  ): MaybePromise<PartnerEscalation>;
  listPartnerEscalations(filter?: {
    partnerOrgId?: string;
    status?: string;
  }): MaybePromise<PartnerEscalation[]>;
  resolvePartnerEscalation(
    id: string,
    input: {
      resolution: string;
      resolutionNote: string;
      resolvedBy: string;
      resolvedAt: string;
    },
  ): MaybePromise<PartnerEscalation | undefined>;

  addDocument(input: {
    patientId: string;
    type: string;
    mime: string;
    size: number;
    buffer: Buffer;
    metadata?: DocumentMetadata;
    uploadedBy: string;
  }): MaybePromise<DocumentRecord>;
  listDocuments(patientId: string): MaybePromise<DocumentRecord[]>;
  getDocument(
    patientId: string,
    documentId: string,
  ): MaybePromise<DocumentFile | undefined>;
  verifyDocument(
    patientId: string,
    documentId: string,
    verifierId: string,
  ): MaybePromise<DocumentRecord | undefined>;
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
  }): MaybePromise<LabResultRecord>;
  listLabResults(
    patientId: string,
    documentId?: string,
  ): MaybePromise<LabResultRecord[]>;

  findExternalPatientIdentifier(
    tenantId: string,
    sourceSystem: string,
    externalPatientId: string,
  ): MaybePromise<ExternalPatientIdentifier | undefined>;
  listExternalPatientIdentifiers(
    tenantId: string,
    patientId?: string,
  ): MaybePromise<ExternalPatientIdentifier[]>;
  createImportJob(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    requestedByRole: string;
    fileName: string;
    mimeType?: string;
    fileData: Buffer;
  }): MaybePromise<ImportJob>;
  getImportJob(id: string): MaybePromise<ImportJob | undefined>;
  listImportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed'>,
    limit?: number,
  ): MaybePromise<ImportJob[]>;
  claimNextImportJob(): MaybePromise<ImportJob | undefined>;
  markImportJobRunning(id: string): MaybePromise<void>;
  completeImportJob(
    id: string,
    input: { result: unknown; batchId?: string },
  ): MaybePromise<void>;
  failImportJob(id: string, error: string): MaybePromise<void>;
  createExportJob(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    requestedByRole: string;
    approvalRequestId?: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): MaybePromise<ExportJob>;
  getExportJob(id: string): MaybePromise<ExportJob | undefined>;
  getExportJobFileData(id: string): MaybePromise<Buffer | undefined>;
  countActiveExportJobs(tenantId: string): MaybePromise<number>;
  touchWorkerHeartbeat(workerId: string): MaybePromise<void>;
  acquireHeavyTask(
    scope: string,
    key: string,
    holder: string,
    maxScope: number,
    maxKey: number,
    ttlSeconds: number,
  ): MaybePromise<string | undefined>;
  releaseHeavyTask(id: string): MaybePromise<void>;
  getTaskQueueSnapshot(): MaybePromise<TaskQueueSnapshot>;
  listExportJobs(
    statuses: Array<'pending' | 'running' | 'completed' | 'failed' | 'expired'>,
    limit?: number,
  ): MaybePromise<ExportJob[]>;
  markExportJobExpired(id: string): MaybePromise<void>;

  claimNextExportJob(): MaybePromise<ExportJob | undefined>;
  markExportJobRunning(id: string): MaybePromise<void>;
  completeExportJob(
    id: string,
    input: { fileName: string; filePath?: string; fileSize: number; fileData: Buffer; expiresAt: string },
  ): MaybePromise<void>;
  failExportJob(id: string, error: string): MaybePromise<void>;
  createPatientExportRequest(input: {
    tenantId: string;
    organizationId?: string;
    requestedBy: string;
    patientIds: string[];
    fromDate?: string;
    toDate?: string;
  }): MaybePromise<PatientExportRequest>;
  listPatientExportRequests(
    tenantId: string,
    opts?: { status?: string; requestedBy?: string },
  ): MaybePromise<PatientExportRequest[]>;
  getPatientExportRequest(id: string): MaybePromise<PatientExportRequest | undefined>;
  reviewPatientExportRequest(
    id: string,
    status: 'approved' | 'rejected',
    reviewedBy: string,
    note?: string,
  ): MaybePromise<PatientExportRequest | undefined>;
  markPatientExportRequestExported(id: string): MaybePromise<void>;
  deletePatientExportRequest(
    id: string,
    requestedBy: string,
  ): MaybePromise<boolean>;

  deleteExternalPatientIdentifier(
    id: string,
    tenantId: string,
  ): MaybePromise<boolean>;
  createExternalPatientIdentifier(input: {
    tenantId: string;
    organizationId?: string;
    patientId: string;
    sourceSystem?: string;
    externalPatientId: string;
    createdBy?: string;
  }): MaybePromise<ExternalPatientIdentifier>;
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
  }): MaybePromise<DataImportBatch>;
  listDataImportBatches(tenantId: string, organizationId?: string, limit?: number): MaybePromise<DataImportBatch[]>;
  getDataImportBatch(id: string): MaybePromise<DataImportBatch | undefined>;
  markDataImportBatchRolledBack(id: string, rolledBackAt: string): MaybePromise<DataImportBatch | undefined>;
  deleteMeasurementsByIds(ids: string[]): MaybePromise<number>;
  deleteLabResultsByIds(ids: string[]): MaybePromise<number>;
  deleteMedicationsByIds(ids: string[]): MaybePromise<number>;
  getUserRole(id: string): MaybePromise<Role | undefined>;
  listUsers(): MaybePromise<User[]>;
  createPartnerMember(input: {
    partnerOrgId: string;
    name: string;
    phone: string;
    partnerRole: string;
  }): MaybePromise<User>;
  listPartnerMembers(partnerOrgId: string): MaybePromise<User[]>;
  createStaff(input: {
    name: string;
    phone: string;
    role: 'gp' | 'specialist' | 'org_admin' | 'district_admin' | 'network_admin' | 'city_admin' | 'auditor' | 'dpo';
    organizationId: string;
    email?: string;
  }): MaybePromise<User>;
  updateStaffStatus(
    id: string,
    status: 'active' | 'disabled',
  ): MaybePromise<User | undefined>;
  updateStaffOrganization(
    id: string,
    organizationId?: string,
  ): MaybePromise<User | undefined>;
  updateStaffName(id: string, name: string): MaybePromise<User | undefined>;

  updateStaffPhone(id: string, phone: string): MaybePromise<User | undefined>;
  updateStaffEmail(
    id: string,
    email: string,
  ): MaybePromise<User | undefined>;
  updateStaffAccess(
    id: string,
    input: {
      accessStatus: 'pending' | 'added' | 'removed';
      accessNote?: string;
    },
  ): MaybePromise<User | undefined>;
  updatePartnerMemberStatus(
    partnerOrgId: string,
    memberId: string,
    status: 'active' | 'disabled',
  ): MaybePromise<User | undefined>;
}












