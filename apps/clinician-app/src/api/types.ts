export type Role = 'patient' | 'gp' | 'specialist' | 'org_admin' | 'region_admin';
export type Severity = 'S0' | 'S1' | 'S2' | 'S3';

export interface AuthUser {
  id: string;
  name: string;
  role: Role;
  patientId: string | null;
  organizationId?: string | null;
  organizationName?: string | null;
  partnerOrgName?: string | null;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: AuthUser;
}

export interface Alert {
  id: string;
  patientId: string;
  patientName?: string;
  severity: Severity;
  ruleId: string;
  ruleVersion: string;
  status: string;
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
  createdAt: string;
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

export interface EscalationStep {
  delayMinutes: number;
  channel: string;
  target: string;
  label: string;
}

export interface EscalationPolicy {
  ackSlaMinutes: number;
  steps: EscalationStep[];
  onCall: Record<string, { name: string; phone: string | null }>;
  onCallCurrent?: {
    target: string;
    key: string;
    name: string;
    phone: string | null;
  };
  adapterStatus: string;
}

export interface PartnerOrganizationOption {
  id: string;
  name: string;
}

export interface PartnerServiceRequest {
  assignedMemberName?: string;
  id: string;
  patientId: string;
  partnerOrgId: string;
  partnerOrgName?: string;
  requestedBy: string;
  scopes: string[];
  note: string;
  status: string;
  assignmentId?: string;
  createdAt: string;
}

export interface PartnerEscalation {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  partnerOrgId: string;
  partnerOrgName?: string;
  assignmentId: string;
  reason: string;
  urgency: string;
  note: string;
  status: string;
  createdAt: string;
}

export interface AssignableUser {
  id: string;
  name: string;
  role: string;
  organizationId?: string;
}

export interface Worklist {
  counts: {
    s0: number;
    s1: number;
    s2: number;
    s2Overdue: number;
    overdue: number;
    open: number;
  };
  urgent: Alert[];
  followUps: Alert[];
  coManagedAlerts: Alert[];
  coManagedPatients: Array<{
    id: string;
    displayName: string;
    diseases: string[];
    managingOrgName?: string;
    openAlerts: number;
    lastMeasurementAt: string | null;
  }>;
  workbench: {
    dueFollowUps: {
      count: number;
      patients: Array<{
        patientId: string;
        name: string;
        count: number;
        nextAt: string;
      }>;
    };
    waistRetests: {
      count: number;
      patients: Array<{
        patientId: string;
        name: string;
        count: number;
        nextAt: string;
      }>;
    };
    unsignedCarePlans: number;
    pendingReferrals: number;
    unverifiedDocuments: number;
    pendingLabReviews: {
      count: number;
      patients: Array<{
        patientId: string;
        name: string;
        count: number;
        nextAt: string;
      }>;
    };
  };
  transferFollowUps: Array<{
    requestId: string;
    patientId: string;
    patientName: string;
    acceptedAt: string;
    dueAt: string;
    overdue: boolean;
    assignedToMe: boolean;
    assigneeName?: string;
    escalationCount: number;
  }>;
  recentClosed: Alert[];
  partnerEscalations: PartnerEscalation[];
  generatedAt: string;
}

export interface Measurement {
  id: string;
  patientId: string;
  type: string;
  measuredAt: string;
  source: string;
  values: Record<string, unknown>;
  context?: Record<string, unknown>;
  unit?: string;
  evaluation?: {
    status: string;
    severity?: Severity;
    message?: string;
    ruleId?: string;
  };
}

export interface PatientSummary {
  id: string;
  displayName: string;
  diseases: string[];
  lastMeasurementAt: string | null;
  openAlerts: number;
  consentActive: boolean;
  accessTypes?: Array<'managing' | 'resident' | 'co_managed'>;
  managingOrgName?: string;
  residentOrgName?: string;
  coManagedOrgNames?: string[];
  primaryClinicianId?: string;
  primaryClinicianName?: string;
  responsibleForMe?: boolean;
}

export interface PatientAccessSummary {
  hospitalName: string | null;
  hospitalManaged: number;
  hospitalResident: number;
  assignedToMe: number;
  coManaged: number;
  accessible: number;
  unassignedInHospital: number;
}

export interface Consent {
  purpose: string;
  version: string;
  scope: Record<string, unknown>;
  grantedAt: string;
  revokedAt?: string;
}

export interface FollowUp {
  id: string;
  meta?: {
    taskType: string;
    source: string;
    planId?: string;
  };
  patientId: string;
  type: 'phone' | 'video' | 'clinic' | 'home' | 'message';
  scheduledAt?: string;
  completedAt?: string;
  channel?: string;
  outcome?: 'completed' | 'declined' | 'unable_to_contact';
  assessment?: string;
  planChanges?: string;
  nextAt?: string;
  providerId: string;
  reminderCount?: number;
  lastRemindedAt?: string;
  patientResponse?: {
    response: 'acknowledged' | 'reschedule' | 'unavailable';
    note?: string;
    respondedAt: string;
  } | null;
  createdAt: string;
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

export interface LifestyleRecord {
  id: string;
  patientId: string;
  domain: string;
  data: {
    diet?: Record<string, unknown>;
    activity?: Record<string, unknown>;
    smoking?: Record<string, unknown>;
    alcohol?: Record<string, unknown>;
    sleep?: Record<string, unknown>;
    stress?: Record<string, unknown>;
    goals?: string[];
  };
  recordedAt: string;
  source: string;
  createdAt: string;
}

export interface PatientTargets {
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
  bmiCategory?: string;
  weightAdvice?: string;
  smokingStatus?: string;
  alcoholUse?: string;
  allergies: string[];
  familyHistory: string[];
  characteristics: string[];
  managementCategories: string[];
  updatedAt?: string;
}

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

export interface ReferralTarget {
  id: string;
  name: string;
  type: string;
  direction?: 'up' | 'down' | 'peer';
  fromOrgLevel?: string;
  toOrgLevel?: string;
  networkId?: string;
  inNetwork?: boolean;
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
  urgency: 'routine' | 'urgent' | 'emergency';
  summary: {
    diseases?: string[];
    latestMeasurement?: string;
    carePlanVersion?: number;
    notes?: string;
  };
  status: string;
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
  appointmentStatus?: string;
  patientConfirmedAt?: string;
  appointmentCancelReason?: string;
  visitStatus?: string;
  checkedInAt?: string;
  visitedAt?: string;
  noShowAt?: string;
  noShowReason?: string;
  rebookStatus?: string;
  rebookPreferredAt?: string;
  rebookNote?: string;
  rebookDeclineReason?: string;
  rebookDecidedAt?: string;
  diagnosis?: string;
  treatment?: string;
  medicationPlan?: string;
  returnPlan?: string;
  followUpAt?: string;
  createdBy: string;
  acceptedBy?: string;
  acceptedAt?: string;
  closedAt?: string;
  outcome?: string;
  events: ReferralEvent[];
  createdAt: string;
  updatedAt: string;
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

export interface CarePlanCollection {
  items: CarePlan[];
  active: CarePlan | null;
  draft: CarePlan | null;
}

export interface LabResult {
  id: string;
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
  createdAt: string;
}

export interface PatientDocument {
  id: string;
  type: string;
  mime: string;
  size: number;
  verifiedBy?: string;
  createdAt: string;
  metadata?: {
    examDate?: string;
    institution?: string;
    department?: string;
    pageCount?: number;
    metadataIncomplete?: boolean;
  };
}

export type PatientHandoverStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'cancelled';

export interface PatientHandover {
  id: string;
  patientId: string;
  patientName?: string;
  fromUserId: string;
  toUserId: string;
  fromUserName?: string;
  toUserName?: string;
  direction?: 'incoming' | 'outgoing';
  status: PatientHandoverStatus;
  reason?: string;
  summary?: string;
  createdAt: string;
  acceptedAt?: string;
  rejectedAt?: string;
  cancelledAt?: string;
  reassigned?: { alerts: number; followUps: number };
}

export interface HandoverCandidate {
  id: string;
  name: string;
  role: string;
  organizationId?: string;
}

export interface PatientDetail {
  accessScopes?: string[];
  primaryClinicianId?: string;
  primaryClinicianName?: string;
  handoverPending?: boolean;
  id: string;
  displayName: string;
  diseases: string[];
  consents: Consent[];
  healthDataConsent?: boolean;
  measurements: Measurement[];
  alerts: Alert[];
  followUps: FollowUp[];
  medications: Medication[];
  baseline: PatientBaseline;
  targets?: PatientTargets | null;
  bmiTrend?: {
    heightCm?: number;
    latestWeight?: number;
    latestBmi?: number;
    bmiCategory: string;
    sex?: string;
    latestWaist?: number;
    waistThreshold?: number;
    centralObesity?: boolean;
    waistLabel?: string;
    waistHeightRatio?: number;
    waistHeightStatus?: 'normal' | 'increased' | 'high' | 'unknown';
    waistHeightLabel?: string;
    waistHeightAdvice?: string;
    waistQuality?: 'standard' | 'partial' | 'unknown';
    waistQualityLabel?: string;
    waistRetestSuggested?: boolean;
    targetRange: string;
    count: number;
    series: Array<{
      at: string;
      weightKg: number;
      bmi?: number;
      waistCm?: number;
      waistQuality?: 'standard' | 'partial' | 'unknown';
    }>;
  } | null;
  lifestyle: LifestyleRecord | null;
  carePlan?: CarePlan | null;
  documents?: PatientDocument[];
  labResults?: LabResult[];
  transferTimeline?: Array<{
    id: string;
    at: string;
    type: string;
    title: string;
    detail?: string;
  }>;
  transferDocuments?: PatientDocument[];
  transferHandover?: {
    requestId: string;
    status: 'pending_first_followup' | 'draft' | 'signed';
    acceptedAt?: string;
    fromOrgName?: string | null;
    toOrgName?: string | null;
    summary?: {
      patientName?: string;
      diseases?: string[];
      riskLevel?: string | null;
      followUpId?: string;
      followUpType?: string;
      followUpOutcome?: string | null;
      followUpCompletedAt?: string;
      assessment?: string | null;
      planChanges?: string | null;
      nextAt?: string | null;
    };
    signedAt?: string;
    signedByName?: string;
    acknowledgedAt?: string;
    acknowledgedByName?: string;
    archivedDocumentId?: string;
    archivedPackageDocumentId?: string;
    archivedPackageSha256?: string;
  } | null;
}


export interface ReminderReceipt {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  readAt?: string;
}


export interface AccountProfile {
  id: string;
  name: string;
  role: string;
  phone: string;
  organizationId?: string | null;
  organization?: {
    id: string;
    name: string;
    type: string;
    level?: string | null;
    address?: string | null;
    phone?: string | null;
  } | null;
  partnerOrganization?: { id: string; name: string } | null;
  lastLoginAt?: string | null;
  recentLoginCount?: number;
}

export interface CareGapOverviewItem {
  patientId: string;
  patientName: string;
  diseases: string[];
  gapId: string;
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  diseaseName: string;
  category: string;
  openTask: boolean;
}

export interface CareGapOverview {
  generatedAt: string;
  summary: {
    patients: number;
    total: number;
    high: number;
    medium: number;
    low: number;
    openTasks: number;
  };
  items: CareGapOverviewItem[];
  meta: { patientScanned: number; capped: boolean };
}
