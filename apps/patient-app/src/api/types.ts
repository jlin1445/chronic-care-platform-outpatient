export type Role = 'patient' | 'gp' | 'specialist' | 'org_admin' | 'region_admin';

export type MeasurementType =
  | 'blood_pressure'
  | 'glucose'
  | 'weight'
  | 'spo2'
  | 'symptom'
  | 'other';

export interface PatientTask {
  id: string;
  type: string;
  title: string;
  description?: string;
  scheduledAt?: string;
  completedAt?: string;
  outcome?: string;
  status: 'open' | 'completed';
  overdue: boolean;
  reminderCount: number;
  patientResponse?: {
    response: 'acknowledged' | 'reschedule' | 'unavailable';
    note?: string;
    respondedAt: string;
  } | null;
  action?:
    | {
        type:
          | 'record_weight'
          | 'record_blood_pressure'
          | 'upload_report'
          | 'contact_clinician';
        label: string;
      }
    | null;
}

export type Severity = 'S0' | 'S1' | 'S2' | 'S3';

export interface AuthUser {
  id: string;
  name: string;
  role: Role;
  patientId: string | null;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: AuthUser;
}

export interface Consent {
  id?: string;
  purpose: string;
  version: string;
  scope: Record<string, unknown>;
  recipientOrgId?: string;
  recipientUserId?: string;
  dataScopes?: string[];
  expiresAt?: string;
  grantedAt: string;
  revokedAt?: string;
}

export interface CareOrganizationOption {
  id: string;
  name: string;
  type: string;
  reason?: string;
}

export interface PatientReferral {
  id: string;
  fromOrgId: string;
  toOrgId: string;
  fromOrgName?: string;
  toOrgName?: string;
  reason: string;
  urgency: 'routine' | 'urgent' | 'emergency';
  status: string;
  direction?: 'up' | 'down' | 'peer';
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
  rebookRequestedAt?: string;
  rebookDecidedAt?: string;
  rebookDeclineReason?: string;
  toDepartment?: string;
  diagnosis?: string;
  treatment?: string;
  returnPlan?: string;
  outcome?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralSlotOption {
  id: string;
  department: string;
  startsAt: string;
  remaining: number;
}

export interface PatientEducationCard {
  id: string;
  diseaseId: string;
  diseaseName: string;
  sectionKey: string;
  title: string;
  summary: string;
  safety: boolean;
  version: string;
  reviewDue: string;
  citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
}

export interface PatientEducationResponse {
  data: PatientEducationCard[];
  meta: Record<string, unknown>;
  disclaimer: string;
}

export interface PatientCarePlan {
  id: string;
  title: string;
  version: number;
  status: string;
  goals: string[];
  monitoring: string[];
  lifestyle: string[];
  education: string[];
  followUp?: string;
  escalation?: string;
  signedAt?: string;
  dietPlan?: {
    version?: number;
    source?: string;
    generatedAt?: string;
    patient?: { name?: string; diseases?: string[] };
    energyKcal?: number;
    proteinG?: { min: number; max: number };
    carbohydrateG?: { min: number; max: number };
    fatG?: { min: number; max: number };
    targets?: Array<{ key: string; label: string; value: string; rationale?: string }>;
    mealPattern?: Array<{
      meal: string;
      energyKcal: number;
      staple: string;
      protein: string;
      vegetables: string;
    }>;
    avoid?: string[];
    recommended?: string[];
    monitoring?: string[];
    redFlags?: string[];
    dataGaps?: string[];
    disclaimer?: string;
    engine?: {
      prescription?: {
        ok?: boolean;
        error?: string;
        menus?: Array<{
          day: number;
          meals: Array<{
            name: string;
            energy_kcal?: number;
            items?: Array<{ display?: string; food?: string }>;
          }>;
        }>;
        exchanges?: {
          rows?: Array<{
            group: string;
            portions: number;
            grams: number;
            rep: string;
            kcal: number;
          }>;
        };
      };
    };
  };
}

export interface PatientOrganization {
  id: string;
  name: string;
  type: string;
  adminLevel?: string;
  serviceLevel?: string;
  regionCode?: string;
  adminParentName?: string;
}

export interface PatientProfile {
  id: string;
  displayName: string;
  diseases: string[];
  tenantId: string;
  timezone: string;
  consentActive: boolean;
  consents: Consent[];
  managingOrganization?: PatientOrganization | null;
  residentOrganization?: PatientOrganization | null;
}

export interface Evaluation {
  status: 'within_target' | 'above_target' | 'emergency' | 'unknown';
  message: string;
  nextAction: 'none' | 'recheck' | 'contact_clinician' | 'emergency_120' | 'education';
  ruleId?: string;
  ruleVersion?: string;
  severity?: Severity;
  target?: { systolic?: number; diastolic?: number };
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

export interface LifestyleRecord {
  id: string;
  patientId: string;
  domain: string;
  data: {
    diet?: {
      saltLevel?: string;
      vegetablesServings?: number;
      sugaryDrinksPerWeek?: number;
      oilLevel?: string;
      preferences?: string;
      taboos?: string;
      chewing?: string;
    };
    activity?: {
      daysPerWeek?: number;
      minutesPerDay?: number;
      stepsPerDay?: number;
      sedentaryHours?: number;
    };
    smoking?: {
      status?: string;
      cigarettesPerDay?: number;
      quitDate?: string;
    };
    alcohol?: {
      frequency?: string;
      drinksPerWeek?: number;
    };
    sleep?: { hours?: number; quality?: string };
    stress?: { score?: number };
    goals?: string[];
  };
  recordedAt: string;
  source: string;
  createdAt: string;
}

export interface TransferOption {
  id: string;
  name: string;
  type: string;
  adminLevel?: string | null;
}

export interface TransferRequest {
  id: string;
  patientId: string;
  fromOrgId?: string;
  fromOrgName?: string | null;
  toOrgId: string;
  toOrgName?: string | null;
  status: 'pending' | 'released' | 'accepted' | 'rejected' | 'cancelled';
  reason?: string;
  rejectedReason?: string;
  slaDueAt?: string | null;
  overdue?: boolean;
  createdAt: string;
  documents?: Array<{
    id: string;
    type: string;
    mime: string;
    size: number;
    createdAt: string;
  }>;
  package?: {
    id: string;
    size: number;
    sha256: string;
    createdAt: string;
  };
  handover?: {
    id: string;
    size: number;
    sha256: string;
    createdAt: string;
  };
  handoverAcknowledgedAt?: string;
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
  hasIdNumber?: boolean;
  updatedAt?: string;
}

export interface BmiTrend {
  days: number;
  heightCm?: number;
  count: number;
  bmi?: number;
  bmiCategory: string;
  weightAdvice: string;
  targetRange: string;
  sex?: string;
  waistCm?: number;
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
  series: Array<{
    at: string;
    weightKg: number;
    bmi?: number;
    waistCm?: number;
    waistQuality?: 'standard' | 'partial' | 'unknown';
  }>;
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

export interface Alert {
  id: string;
  patientId: string;
  severity: Severity;
  ruleId: string;
  ruleVersion: string;
  status: string;
  message: string;
  trigger: Record<string, unknown>;
  slaDueAt: string;
  assignedTo?: string;
  acknowledgedAt?: string;
  closedAt?: string;
  disposition?: string;
  closeNote?: string;
  createdAt: string;
}

export interface LabResult {
  id: string;
  code: string;
  valueNum: number;
  unit: string;
  refRange?: string;
  collectedAt: string;
  documentId?: string;
  labName?: string;
}

export interface DocumentRecord {
  id: string;
  patientId: string;
  type: string;
  mime: string;
  size: number;
  sha256: string;
  metadata?: {
    examDate?: string;
    institution?: string;
    department?: string;
    relatedDisease?: string;
    pageCount?: number;
    source?: string;
    note?: string;
    metadataIncomplete?: boolean;
  };
  verifiedBy?: string;
  createdAt: string;
  downloadUrl?: string;
}

export interface MeasurementResponse {
  measurement: Measurement;
  evaluation: Evaluation;
  alert: Alert | null;
}

export interface Trend {
  metric: MeasurementType;
  days: number;
  filter?: { timing?: string; medicationState?: string };
  count: number;
  average: number | null;
  targetRate: number | null;
  series: Array<{
    id: string;
    at: string;
    value: number;
    secondaryValue?: number;
    values: Record<string, unknown>;
    context: Record<string, unknown>;
    flag: string;
    alert?: {
      id: string;
      severity: string;
      status: string;
      ruleId: string;
      message: string;
    };
  }>;
}

export interface LastResult {
  offline: boolean;
  payload: Record<string, unknown>;
  local: Evaluation;
  response?: MeasurementResponse;
  createdAt: string;
}

export interface LifestyleAdviceItem {
  text: string;
  diseaseId: string;
  diseaseName: string;
  sectionKey: string;
  version: string;
  reviewDue: string;
  citations: Array<{ ref: string; title: string; year?: number; url?: string }>;
  general: boolean;
}

export interface LifestyleAdviceCategory {
  key: 'exercise' | 'diet' | 'rest' | 'psych';
  title: string;
  items: LifestyleAdviceItem[];
}

export interface LifestyleAdviceResponse {
  categories: LifestyleAdviceCategory[];
  meta: { diseases: string[]; contentVersion: string; source: string };
  disclaimer: string;
}
