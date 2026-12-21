export type Role =
  | 'patient'
  | 'gp'
  | 'specialist'
  | 'health_manager'
  | 'org_admin'
  | 'region_admin'
  | 'district_admin'
  | 'network_admin'
  | 'city_admin'
  | 'sys_admin'
  | 'auditor'
  | 'dpo';

export type MeasurementType =
  | 'blood_pressure'
  | 'glucose'
  | 'weight'
  | 'spo2'
  | 'symptom'
  | 'other';

export type AlertSeverity = 'S0' | 'S1' | 'S2' | 'S3';

export interface DatabaseStats {
  connections: number;
  activeConnections: number;
  idleConnections: number;
  maxConnections: number;
  sizeBytes: number;
  xactCommit: number;
  xactRollback: number;
  cacheHitRate: number | null;
}

export type AlertStatus = 'open' | 'acknowledged' | 'closed';

export interface User {
  id: string;
  tenantId: string;
  phone: string;
  username?: string;
  name: string;
  role: Role;
  status?: 'active' | 'disabled';
  patientId?: string;
  partnerOrgId?: string;
  partnerRole?: string;
  organizationId?: string;
  email?: string;
  passwordHash?: string;
  mfaEnabled?: boolean;
  mfaSecretEnc?: string;
  mfaRecoveryHashes?: string;
  tokenVersion?: number;
  passwordResetHash?: string;
  passwordResetExpiresAt?: string;
  accessStatus?: 'pending' | 'added' | 'removed';
  accessSyncedAt?: string;
  accessNote?: string;
}

export interface PatientConsent {
  id: string;
  purpose: string;
  version: string;
  scope: Record<string, unknown>;
  recipientOrgId?: string;
  recipientUserId?: string;
  dataScopes: string[];
  expiresAt?: string;
  grantedAt: string;
  revokedAt?: string;
}

export interface Patient {
  id: string;
  userId: string;
  tenantId: string;
  organizationId?: string;
  residentOrgId?: string;
  name: string;
  sex?: string;
  birthDate?: string;
  phone?: string;
  phoneMask?: string;
  diseases: string[];
  consents: PatientConsent[];
  createdAt: string;
}

export interface Measurement {
  id: string;
  patientId: string;
  type: MeasurementType;
  measuredAt: string;
  source: string;
  values: Record<string, unknown>;
  context?: Record<string, unknown>;
  unit?: string;
  clientRequestId?: string;
  evaluation: Evaluation;
  createdAt: string;
}

export interface Evaluation {
  status: 'within_target' | 'above_target' | 'emergency' | 'unknown';
  message: string;
  nextAction: 'none' | 'recheck' | 'contact_clinician' | 'emergency_120' | 'education';
  ruleId?: string;
  ruleVersion?: string;
  severity?: AlertSeverity;
  target?: Record<string, unknown>;
}

export interface Alert {
  id: string;
  patientId: string;
  patientName?: string;
  severity: AlertSeverity;
  ruleId: string;
  ruleVersion: string;
  status: AlertStatus;
  message: string;
  trigger: Record<string, unknown>;
  slaDueAt: string;
  assignedTo?: string;
  assignedToName?: string;
  acknowledgedAt?: string;
  closedAt?: string;
  disposition?: string;
  closeNote?: string;
  snoozedUntil?: string;
  snoozeReason?: string;
  archivedAt?: string;
  testData?: boolean;
  createdAt: string;
}

export type FollowUpType = 'phone' | 'video' | 'clinic' | 'home' | 'message';
export type FollowUpOutcome = 'completed' | 'declined' | 'unable_to_contact';

export interface PartnerOrganization {
  id: string;
  tenantId: string;
  name: string;
  apiKeyHash: string;
  status: string;
  createdAt: string;
}

export interface CarePlan {
  id: string;
  patientId: string;
  title: string;
  version: number;
  status: 'draft' | 'pending_approval' | 'active' | 'superseded' | 'closed';
  createdBy: string;
  approvedBy?: string;
  signedAt?: string;
  startAt?: string;
  goals: string[];
  monitoring: string[];
  lifestyle: string[];
  education: string[];
  followUp?: string;
  escalation?: string;
  notes?: string;
  dietPlan?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CarePlanInput {
  title?: string;
  goals: string[];
  monitoring?: string[];
  lifestyle?: string[];
  education?: string[];
  followUp?: string;
  escalation?: string;
  notes?: string;
  dietPlan?: Record<string, unknown>;
}

export interface LoginEvent {
  id: string;
  userId?: string;
  phoneHash?: string;
  phoneMask: string;
  role?: string;
  result: 'success' | 'failed' | 'blocked';
  reason?: string;
  ip?: string;
  userAgent?: string;
  createdAt: string;
}

export interface AdminMfaPolicy {
  required: boolean;
  firstLoginAt?: string;
}

export interface SharingAgreement {
  id: string;
  fromOrgId: string;
  toOrgId: string;
  agreementType: string;
  status: string;
  validFrom: string;
  validTo?: string;
  note?: string;
  createdBy?: string;
  createdAt: string;
}

export interface IntegrationEvent {
  id: string;
  eventType: string;
  resourceType: string;
  resourceId: string;
  payload: Record<string, unknown>;
  status: string;
  createdAt: string;
  deliveredAt?: string;
}

export interface IntegrationApiKey {
  id: string;
  name: string;
  prefix: string;
  status: string;
  createdAt: string;
  lastUsedAt?: string;
}

export type TransferStatus =
  | 'pending'
  | 'released'
  | 'accepted'
  | 'rejected'
  | 'cancelled';

export interface OrganizationBranding {
  organizationId: string;
  logo: Buffer;
  mimeType: string;
  updatedBy: string;
  updatedAt: string;
}

export interface TenantHoliday {
  id: string;
  date: string;
  name: string;
  kind: 'holiday' | 'workday';
  createdBy: string;
  createdAt: string;
}

export interface OnCallTemplateShift {
  role: string;
  weekdays: string;
  startMinute: number;
  endMinute: number;
}

export interface OrganizationOnCallTemplate {
  id: string;
  name: string;
  shifts: OnCallTemplateShift[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationOnCall {
  id: string;
  organizationId: string;
  userId: string;
  weekdays: string;
  startMinute: number;
  endMinute: number;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BreakGlassAccess {
  id: string;
  patientId: string;
  userId: string;
  organizationId?: string;
  reason: string;
  startsAt: string;
  expiresAt: string;
  revokedAt?: string;
  createdAt: string;
}

export interface BreakGlassIncident {
  id: string;
  breakGlassAccessId: string;
  patientId: string;
  userId: string;
  organizationId?: string;
  riskLevel: 'high' | 'medium' | 'low';
  flags: string[];
  reason: string;
  status: 'open' | 'acknowledged' | 'resolved';
  createdAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNote?: string;
  escalatedAt?: string;
  escalationLevel: number;
}

export interface PatientCareAccess {
  id: string;
  patientId: string;
  organizationId: string;
  userId?: string;
  role: string;
  status: string;
  dataScopes: string[];
  purpose: string;
  expiresAt?: string;
  consentReceiptId?: string;
  consentExceptionReason?: string;
  grantedBy: string;
  createdAt: string;
  revokedAt?: string;
}

export type PatientHandoverStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'cancelled';

export interface PatientHandover {
  id: string;
  patientId: string;
  fromUserId: string;
  toUserId: string;
  status: PatientHandoverStatus;
  reason?: string;
  summary?: string;
  createdAt: string;
  acceptedAt?: string;
  rejectedAt?: string;
  cancelledAt?: string;
}

export interface PatientTransferRequest {
  id: string;
  patientId: string;
  fromOrgId?: string;
  toOrgId: string;
  status: TransferStatus;
  reason?: string;
  requestedBy: string;
  releasedAt?: string;
  releasedBy?: string;
  acceptedAt?: string;
  acceptedBy?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  rejectedReason?: string;
  followUpAssignedTo?: string;
  followUpAssignedAt?: string;
  followUpEscalatedAt?: string;
  followUpEscalationCount?: number;
  handoverJson?: Record<string, unknown>;
  handoverSignedAt?: string;
  handoverSignedBy?: string;
  handoverAcknowledgedAt?: string;
  handoverAcknowledgedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationProfile {
  organizationId: string;
  name?: string | null;
  address: string | null;
  phone: string | null;
  phoneStatus: string | null;
  serviceArea: string | null;
  directoryNote: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  updatedAt?: string;
}

export interface OrganizationFavorite {
  userId: string;
  organizationId: string;
  createdAt: string;
}

export interface OrganizationRecentVisit {
  userId: string;
  organizationId: string;
  visitedAt: string;
}

export interface OrganizationProfileChangePayload {
  address: string | null;
  phone: string | null;
  phoneStatus: string | null;
  directoryNote: string | null;
  verified: boolean;
}

export interface OrganizationProfileChange {
  id: string;
  organizationId: string;
  requestedBy: string;
  requestedAt: string;
  status: 'pending' | 'approved' | 'rejected';
  payload: OrganizationProfileChangePayload;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  lastRemindedAt?: string | null;
  remindedCount?: number;
  escalatedAt?: string | null;
  ageHours?: number;
  sla?: 'normal' | 'warning' | 'overdue';
}

export interface ManagedOrganization {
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
  createdAt: string;
}

export interface ServicePackage {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  durationMonths: number;
  durationOptions: number[];
  benefits: string[];
  customLabel?: string;
  frequency?: string;
  benefitFrequencies: Record<string, number>;
  status: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PatientServiceSubscription {
  id: string;
  tenantId: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface PatientInvitePathwaySnapshot {
  version: string;
  pathway: Record<string, unknown>;
}

export interface PatientInvite {
  id: string;
  name: string;
  phone?: string;
  organizationId: string;
  diseases: string[];
  characteristics: string[];
  managementCategories: string[];
  serviceTier?: string;
  servicePackageId?: string;
  servicePackageCode?: string;
  servicePackageName?: string;
  serviceDurationMonths?: number;
  createdBy?: string;
  birthDate?: string;
  sex?: string;
  idHash?: string;
  codeHash?: string;
  expiresAt: string;
  usedAt?: string;
  revokedAt?: string;
  patientId?: string;
  createdAt: string;
}

export type ReferralUrgency = 'routine' | 'urgent' | 'emergency';
export type ReferralStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'scheduled'
  | 'completed'
  | 'declined'
  | 'cancelled'
  | 'expired';

export interface ReferralSlot {
  id: string;
  orgId: string;
  department: string;
  doctorId?: string;
  startsAt: string;
  endsAt?: string;
  capacity: number;
  booked: number;
  status: string;
  createdAt: string;
}

export interface ReferralEvent {
  id: string;
  action: string;
  actorId?: string;
  note?: string;
  createdAt: string;
}

export interface Referral {
  id: string;
  patientId: string;
  fromOrgId: string;
  toOrgId: string;
  fromOrgName?: string;
  toOrgName?: string;
  reason: string;
  urgency: ReferralUrgency;
  summary: {
    diseases?: string[];
    latestMeasurement?: string;
    carePlanVersion?: number;
    notes?: string;
  };
  status: ReferralStatus;
  direction?: 'up' | 'down' | 'peer';
  fromOrgLevel?: string;
  toOrgLevel?: string;
  networkId?: string;
  inNetwork?: boolean;
  episodeId?: string;
  parentReferralId?: string;
  toDepartment?: string;
  toDoctorId?: string;
  appointmentAt?: string;
  diagnosis?: string;
  treatment?: string;
  medicationPlan?: string;
  returnPlan?: string;
  followUpAt?: string;
  appointmentStatus?: string;
  patientConfirmedAt?: string;
  appointmentCancelledAt?: string;
  appointmentCancelReason?: string;
  appointmentRemindedAt?: string;
  visitStatus?: string;
  checkedInAt?: string;
  visitedAt?: string;
  noShowAt?: string;
  noShowReason?: string;
  rebookStatus?: string;
  rebookPreferredAt?: string;
  rebookNote?: string;
  rebookRequestedAt?: string;
  rebookDecidedAt?: string;
  rebookDeclineReason?: string;
  rebookRemindedAt?: string;
  slotId?: string;
  createdBy: string;
  acceptedBy?: string;
  acceptedAt?: string;
  closedAt?: string;
  outcome?: string;
  events: ReferralEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  patientId?: string;
  followUpId?: string;
  link?: string;
  createdAt: string;
  readAt?: string;
}

export interface PartnerServiceRequest {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  partnerOrgId: string;
  partnerOrgName?: string;
  requestedBy: string;
  scopes: string[];
  note: string;
  status: string;
  acceptedBy?: string;
  acceptedAt?: string;
  assignmentId?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectReason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  cancelReason?: string;
  completedAt?: string;
  createdAt: string;
}

export interface PartnerEngagement {
  id: string;
  tenantId: string;
  patientId: string;
  partnerOrgId: string;
  assignmentId: string;
  memberId?: string;
  memberName?: string;
  type: string;
  outcome: string;
  note: string;
  nextAt?: string;
  createdAt: string;
}

export interface HealthActionCheckin {
  id: string;
  patientId: string;
  weekKey: string;
  actionIndex: number;
  domain: string;
  action: string;
  completed: boolean;
  completedAt?: string;
  updatedAt: string;
}

export interface FamilyManagementApplication {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  organizationId?: string;
  familyId?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewerName?: string;
  reviewedAt?: string;
  rejectReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyCareTask {
  id: string;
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
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  completedAt?: string;
  reminderCount: number;
  lastRemindedAt?: string;
  escalatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyAlertDeferral {
  id: string;
  tenantId: string;
  patientId: string;
  recipientUserId: string;
  alertId: string;
  scheduledAt: string;
  status: string;
  createdAt: string;
  sentAt?: string;
}

export interface FamilyMember {
  id: string;
  tenantId: string;
  familyId: string;
  ownerPatientId: string;
  patientId: string;
  patientName?: string;
  relationship: string;
  status: string;
  shareHealth: boolean;
  weeklyReportEnabled: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  createdBy: string;
  createdAt: string;
}

export interface PartnerFollowUpTask {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  partnerOrgId: string;
  assignmentId?: string;
  memberId?: string;
  prescriptionId?: string;
  serviceTaskId?: string;
  prescriptionTitle?: string;
  source: string;
  title: string;
  note: string;
  channel?: string;
  patientVisible?: boolean;
  patientResponse?: string;
  patientRespondedAt?: string;
  patientNote?: string;
  patientPreferredAt?: string;
  serviceSummary?: string;
  nextContactAt?: string;
  patientRating?: number;
  patientFeedback?: string;
  ratedAt?: string;
  clinicianAttention?: string;
  clinicianId?: string;
  clinicianNote?: string;
  clinicianReviewedAt?: string;
  dueAt: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  outcome?: string;
  completionNote?: string;
  completedAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerSuggestion {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  partnerOrgId: string;
  partnerOrgName?: string;
  assignmentId: string;
  memberId?: string;
  memberName?: string;
  type: 'lifestyle' | 'education';
  title: string;
  content: Record<string, unknown>;
  sourceRefs: string[];
  status:
    | 'draft'
    | 'submitted'
    | 'changes_requested'
    | 'signed'
    | 'rejected';
  reviewerId?: string;
  reviewerName?: string;
  reviewNote?: string;
  submittedAt?: string;
  signedAt?: string;
  sentAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerEscalation {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  partnerOrgId: string;
  partnerOrgName?: string;
  assignmentId: string;
  memberId?: string;
  memberName?: string;
  reason: string;
  urgency: string;
  note: string;
  status: string;
  resolution?: string;
  resolutionNote?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface ServiceAssignment {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  partnerOrgId: string;
  partnerOrgName?: string;
  memberId?: string;
  memberName?: string;
  scopes: string[];
  status: string;
  startsAt: string;
  endsAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface LifestyleRecord {
  id: string;
  patientId: string;
  domain: string;
  data: Record<string, unknown>;
  recordedAt: string;
  source: string;
  createdAt: string;
}

export interface PatientTarget {
  patientId: string;
  ldlTarget?: number;
  uricAcidTarget?: number;
  note?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface PatientBaseline {
  patientId: string;
  age?: number;
  contactPhone?: string;
  currentAddress?: string;
  heightCm?: number;
  weightKg?: number;
  waistCm?: number;
  sex?: string;
  bmi?: number;
  smokingStatus?: string;
  alcoholUse?: string;
  allergies: string[];
  familyHistory: string[];
  characteristics: string[];
  managementCategories: string[];
  hasIdNumber?: boolean;
  updatedAt?: string;
}

export interface Medication {
  id: string;
  patientId: string;
  name: string;
  dose?: number;
  doseUnit?: string;
  frequency?: string;
  route?: string;
  startDate?: string;
  status: 'active' | 'stopped';
  source: string;
  createdAt: string;
  allergyWarning?: string;
}

export interface FollowUp {
  id: string;
  meta?: FollowUpTaskMeta;
  patientId: string;
  type: FollowUpType;
  scheduledAt?: string;
  completedAt?: string;
  channel?: string;
  outcome?: FollowUpOutcome;
  assessment?: string;
  planChanges?: string;
  nextAt?: string;
  providerId: string;
  reminderCount?: number;
  lastRemindedAt?: string;
  createdAt: string;
}

export type FollowUpTaskType =
  | 'plan_follow_up'
  | 'subsequent_follow_up'
  | 'alert_follow_up'
  | 'waist_retest'
  | 'referral_rebook'
  | 'transfer_follow_up'
  | 'partner_escalation'
  | 'care_gap'
  | 'manual';

export interface FollowUpTaskMeta {
  taskType: FollowUpTaskType;
  source:
    | 'care_plan'
    | 'follow_up'
    | 'alert'
    | 'measurement'
    | 'referral'
    | 'partner'
    | 'clinician'
    | 'knowledge';
  gapId?: string;
  diseaseId?: string;
  knowledgeRef?: {
    diseaseId: string;
    sectionKey: string;
    title: string;
    version: string;
    reviewDue: string;
    citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
  };
  planId?: string;
}

export interface FollowUpPatientResponse {
  response: 'acknowledged' | 'reschedule' | 'unavailable';
  note?: string;
  respondedAt: string;
}

export interface AlertEvent {
  id: string;
  alertId: string;
  action: string;
  actorId?: string;
  actorName?: string;
  note?: string;
  createdAt: string;
}

export interface AuditFilter {
  limit?: number;
  offset?: number;
  q?: string;
  action?: string;
  resourceType?: string;
  actorId?: string;
  patientId?: string;
  format?: string;
  exportOnly?: boolean;
  from?: string;
  to?: string;
}

export interface AuditPage {
  items: AuditEntry[];
  total: number;
}

export interface AuditEntry {
  id: string;
  tenantId: string;
  actorId: string;
  actorRole: Role;
  action: string;
  resourceType: string;
  resourceId?: string;
  patientId?: string;
  purpose: string;
  reason?: string;
  result: 'success' | 'denied';
  occurredAt: string;
}

export interface DocumentMetadata {
  examDate?: string;
  institution?: string;
  department?: string;
  relatedDisease?: string;
  pageCount?: number;
  source?: string;
  consentVersion?: string;
  note?: string;
  metadataIncomplete?: boolean;
}

export interface DocumentRecord {
  id: string;
  patientId: string;
  type: string;
  mime: string;
  size: number;
  sha256: string;
  objectKey: string;
  metadata?: DocumentMetadata;
  uploadedBy: string;
  verifiedBy?: string;
  verifiedAt?: string;
  createdAt: string;
}

export interface DocumentFile extends DocumentRecord {
  data: Buffer;
}

export interface LabResultRecord {
  id: string;
  patientId: string;
  panel?: string;
  code: string;
  valueNum: number;
  unit: string;
  refRange?: string;
  collectedAt: string;
  reportedAt?: string;
  labName?: string;
  documentId?: string;
  createdAt: string;
}

export interface SeedUser extends User {
  patient?: {
    name: string;
    diseases: string[];
    consent: boolean;
  };
}




export interface DataImportBatch {
  id: string;
  tenantId: string;
  organizationId?: string;
  uploadedBy: string;
  fileName: string;
  sourceType: string;
  status: string;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  errorRows: number;
  importedIds: {
    measurements: string[];
    labs: string[];
    medications: string[];
    rows?: Array<{
      sheet: string;
      rowNumber: number;
      status: string;
      patient: string;
      description: string;
      errors: string[];
    }>;
  };
  rolledBackAt?: string;
  createdAt: string;
}


export interface ExternalPatientIdentifier {
  id: string;
  tenantId: string;
  organizationId?: string;
  patientId: string;
  sourceSystem: string;
  externalPatientId: string;
  createdBy?: string;
  createdAt: string;
}


export interface PatientExportRequest {
  id: string;
  tenantId: string;
  organizationId?: string;
  requestedBy: string;
  patientIds: string[];
  fromDate?: string;
  toDate?: string;
  status: 'pending' | 'approved' | 'rejected' | 'exported';
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
}


export interface ExportJob {
  id: string;
  tenantId: string;
  organizationId?: string;
  requestedBy: string;
  requestedByRole: string;
  approvalRequestId?: string;
  patientIds: string[];
  fromDate?: string;
  toDate?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'expired';
  fileName?: string;
  filePath?: string;
  fileSize?: number;
  fileData?: Buffer;
  error?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
}


export interface ImportJob {
  id: string;
  tenantId: string;
  organizationId?: string;
  requestedBy: string;
  requestedByRole: string;
  fileName: string;
  mimeType?: string;
  fileData?: Buffer;
  status: 'pending' | 'running' | 'completed' | 'failed';
  result?: unknown;
  batchId?: string;
  error?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}


export interface TaskQueueSnapshot {
  importPending: number;
  importRunning: number;
  exportPending: number;
  exportRunning: number;
  oldestPendingSeconds: number;
  workerLastSeenAt?: string;
}


export interface HeavyTaskLease {
  id: string;
  scope: string;
  key: string;
  holder: string;
  expiresAt: string;
}
