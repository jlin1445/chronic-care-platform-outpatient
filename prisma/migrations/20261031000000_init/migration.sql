-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "OrgType" AS ENUM ('health_authority', 'hospital', 'primary_care', 'department', 'site');

-- CreateEnum
CREATE TYPE "AdminLevel" AS ENUM ('city_health', 'district_health', 'tertiary', 'secondary', 'primary');

-- CreateEnum
CREATE TYPE "BusinessLevel" AS ENUM ('tertiary', 'secondary', 'primary');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('active', 'suspended', 'closed');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('active', 'locked', 'disabled');

-- CreateEnum
CREATE TYPE "RoleCode" AS ENUM ('patient', 'caregiver', 'health_manager', 'gp', 'specialist', 'pharmacist', 'rehab', 'dietitian', 'psych', 'social_worker', 'org_admin', 'region_admin', 'sys_admin', 'auditor', 'dpo', 'regulator');

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('male', 'female', 'other', 'unknown');

-- CreateEnum
CREATE TYPE "PatientStatus" AS ENUM ('invited', 'pending_consent', 'active', 'paused', 'transferred', 'discharged', 'deceased', 'archived');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('care', 'referral', 'analytics', 'research', 'marketing');

-- CreateEnum
CREATE TYPE "ConditionStatus" AS ENUM ('active', 'resolved', 'suspected');

-- CreateEnum
CREATE TYPE "ObservationType" AS ENUM ('blood_pressure', 'glucose', 'weight', 'waist', 'spo2', 'heart_rate', 'symptom');

-- CreateEnum
CREATE TYPE "ObservationSource" AS ENUM ('patient', 'clinician', 'device', 'lab', 'import');

-- CreateEnum
CREATE TYPE "ObservationQuality" AS ENUM ('valid', 'suspect', 'incomplete', 'corrected');

-- CreateEnum
CREATE TYPE "ObservationFlag" AS ENUM ('normal', 'high', 'low', 'critical');

-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('low', 'moderate', 'high', 'very_high');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('draft', 'pending_approval', 'active', 'superseded', 'closed');

-- CreateEnum
CREATE TYPE "TaskType" AS ENUM ('follow_up', 'monitoring', 'education', 'medication_review', 'referral', 'data_check');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('pending', 'in_progress', 'completed', 'skipped', 'overdue', 'cancelled');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('S0', 'S1', 'S2', 'S3');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('open', 'acknowledged', 'in_progress', 'escalated', 'closed');

-- CreateEnum
CREATE TYPE "AlertDisposition" AS ENUM ('resolved', 'referred', 'patient_declined', 'unable_to_contact', 'false_positive');

-- CreateEnum
CREATE TYPE "FollowUpType" AS ENUM ('phone', 'video', 'clinic', 'home', 'message');

-- CreateEnum
CREATE TYPE "FollowUpOutcome" AS ENUM ('completed', 'declined', 'unable_to_contact');

-- CreateEnum
CREATE TYPE "ReferralUrgency" AS ENUM ('routine', 'urgent', 'emergency');

-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('draft', 'sent', 'accepted', 'scheduled', 'completed', 'declined', 'cancelled', 'expired');

-- CreateEnum
CREATE TYPE "MessageThreadStatus" AS ENUM ('open', 'closed', 'archived');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('lab_report', 'discharge_summary', 'prescription', 'other');

-- CreateEnum
CREATE TYPE "OcrStatus" AS ENUM ('pending', 'done', 'failed');

-- CreateEnum
CREATE TYPE "QuestionnaireInstrument" AS ENUM ('phq9', 'gad7', 'cat', 'mmrc', 'mmas8');

-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('blood_pressure', 'glucose', 'weight', 'spo2', 'heart_rate', 'cgm', 'other');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('active', 'inactive', 'revoked');

-- CreateEnum
CREATE TYPE "DataRequestType" AS ENUM ('export', 'correct', 'delete', 'deactivate');

-- CreateEnum
CREATE TYPE "DataRequestStatus" AS ENUM ('received', 'verifying', 'processing', 'completed', 'rejected');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('login', 'view', 'create', 'update', 'delete', 'export', 'print', 'share', 'break_glass', 'permission_change', 'rule_publish');

-- CreateEnum
CREATE TYPE "AuditPurpose" AS ENUM ('care', 'referral', 'quality', 'research', 'emergency', 'admin');

-- CreateEnum
CREATE TYPE "AuditResult" AS ENUM ('success', 'denied');

-- CreateEnum
CREATE TYPE "RuleType" AS ENUM ('red_flag', 'control_gap', 'care_gap', 'follow_up_due', 'medication_safety', 'adherence', 'data_quality', 'education');

-- CreateEnum
CREATE TYPE "RuleStatus" AS ENUM ('draft', 'in_review', 'approved', 'active', 'retired');

-- CreateEnum
CREATE TYPE "EducationType" AS ENUM ('article', 'video', 'faq', 'course', 'audio');

-- CreateEnum
CREATE TYPE "EducationStatus" AS ENUM ('draft', 'in_review', 'published', 'retired');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('in_app', 'push', 'sms', 'email');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('queued', 'sent', 'failed', 'read');

-- CreateTable
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "regionCode" VARCHAR(12),
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "adminParentId" UUID,
    "businessParentId" UUID,
    "type" "OrgType" NOT NULL,
    "adminLevel" "AdminLevel",
    "businessLevel" "BusinessLevel",
    "name" VARCHAR(200) NOT NULL,
    "regionCode" VARCHAR(12) NOT NULL,
    "isPlaceholder" BOOLEAN NOT NULL DEFAULT false,
    "status" "OrgStatus" NOT NULL DEFAULT 'active',
    "capabilities" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "phoneEnc" BYTEA NOT NULL,
    "phoneHash" CHAR(64) NOT NULL,
    "nameEnc" BYTEA NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'active',
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastLoginAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roleCode" "RoleCode" NOT NULL,
    "orgId" UUID,
    "scopeType" VARCHAR(30),
    "scopeId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_profiles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "title" VARCHAR(50),
    "specialty" VARCHAR(100),
    "licenseNoEnc" BYTEA NOT NULL,
    "licenseExpiry" DATE,
    "practiceScope" VARCHAR(200),
    "verifiedAt" TIMESTAMPTZ(6),
    "verifiedBy" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "provider_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID,
    "mrn" VARCHAR(50),
    "nameEnc" BYTEA NOT NULL,
    "nameHash" CHAR(64) NOT NULL,
    "sex" "Sex" NOT NULL DEFAULT 'unknown',
    "birthDate" DATE NOT NULL,
    "idHash" CHAR(64) NOT NULL,
    "phoneEnc" BYTEA,
    "regionCode" VARCHAR(12) NOT NULL,
    "primaryOrgId" UUID NOT NULL,
    "status" "PatientStatus" NOT NULL DEFAULT 'invited',
    "riskLevel" "RiskLevel",
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_consents" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "scopeJson" JSONB NOT NULL,
    "version" VARCHAR(30) NOT NULL,
    "textHash" CHAR(64) NOT NULL,
    "grantedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(6),
    "evidenceUrl" TEXT,
    "guardianId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care_teams" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "leadProviderId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "care_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care_team_members" (
    "teamId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMPTZ(6),

    CONSTRAINT "care_team_members_pkey" PRIMARY KEY ("teamId","providerId")
);

-- CreateTable
CREATE TABLE "patient_assignments" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "providerId" UUID,
    "role" VARCHAR(30) NOT NULL,
    "startAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endAt" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "patient_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conditions" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "codeSystem" VARCHAR(30) NOT NULL DEFAULT 'ICD-10',
    "display" VARCHAR(200) NOT NULL,
    "onsetDate" DATE,
    "status" "ConditionStatus" NOT NULL DEFAULT 'active',
    "confirmedBy" UUID,
    "confirmedAt" TIMESTAMPTZ(6),
    "source" VARCHAR(20) NOT NULL DEFAULT 'clinician',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "observations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "type" "ObservationType" NOT NULL,
    "code" VARCHAR(30),
    "valueNum" DECIMAL(12,4),
    "valueText" TEXT,
    "unit" VARCHAR(30),
    "rawValue" JSONB,
    "measuredAt" TIMESTAMPTZ(6) NOT NULL,
    "timezone" VARCHAR(50) NOT NULL DEFAULT 'Asia/Shanghai',
    "source" "ObservationSource" NOT NULL,
    "deviceId" UUID,
    "enteredBy" UUID,
    "quality" "ObservationQuality" NOT NULL DEFAULT 'valid',
    "flag" "ObservationFlag",
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "observation_components" (
    "id" UUID NOT NULL,
    "observationId" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "valueNum" DECIMAL(12,4) NOT NULL,
    "unit" VARCHAR(30) NOT NULL,
    "refRange" VARCHAR(50),

    CONSTRAINT "observation_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_results" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "panel" VARCHAR(50),
    "code" VARCHAR(30) NOT NULL,
    "valueNum" DECIMAL(12,4) NOT NULL,
    "unit" VARCHAR(30) NOT NULL,
    "refRange" VARCHAR(50),
    "collectedAt" TIMESTAMPTZ(6) NOT NULL,
    "reportedAt" TIMESTAMPTZ(6),
    "labName" VARCHAR(200),
    "documentId" UUID,
    "quality" "ObservationQuality" NOT NULL DEFAULT 'valid',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medications" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "genericName" VARCHAR(200),
    "code" VARCHAR(50),
    "dose" DECIMAL(12,4),
    "doseUnit" VARCHAR(30),
    "frequency" VARCHAR(50),
    "route" VARCHAR(30),
    "startDate" DATE,
    "endDate" DATE,
    "prescriberId" UUID,
    "source" VARCHAR(20) NOT NULL DEFAULT 'patient',
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "medications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medication_logs" (
    "id" UUID NOT NULL,
    "medicationId" UUID NOT NULL,
    "scheduledAt" TIMESTAMPTZ(6) NOT NULL,
    "takenAt" TIMESTAMPTZ(6),
    "status" VARCHAR(20) NOT NULL,
    "reason" TEXT,
    "reportedBy" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medication_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_assessments" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "disease" VARCHAR(50) NOT NULL,
    "score" DECIMAL(10,4),
    "level" "RiskLevel" NOT NULL,
    "inputsJson" JSONB NOT NULL,
    "ruleVersion" VARCHAR(30) NOT NULL,
    "assessedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assessedBy" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',

    CONSTRAINT "risk_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care_plans" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'draft',
    "createdBy" UUID NOT NULL,
    "approvedBy" UUID,
    "startAt" TIMESTAMPTZ(6),
    "endAt" TIMESTAMPTZ(6),
    "goalsJson" JSONB NOT NULL,
    "monitoringJson" JSONB,
    "lifestyleJson" JSONB,
    "educationJson" JSONB,
    "followUpJson" JSONB,
    "escalationJson" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "care_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care_tasks" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "planId" UUID,
    "type" "TaskType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "dueAt" TIMESTAMPTZ(6) NOT NULL,
    "recurrence" VARCHAR(50),
    "priority" INTEGER NOT NULL DEFAULT 0,
    "status" "TaskStatus" NOT NULL DEFAULT 'pending',
    "assignedTo" UUID,
    "assignedRole" VARCHAR(30),
    "sourceRuleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourceDiseases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "care_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_events" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "action" VARCHAR(30) NOT NULL,
    "actorId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "ruleId" VARCHAR(50) NOT NULL,
    "ruleVersion" VARCHAR(30) NOT NULL,
    "triggerJson" JSONB NOT NULL,
    "dedupKey" VARCHAR(200) NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'open',
    "assignedTo" UUID,
    "slaDueAt" TIMESTAMPTZ(6) NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(6),
    "closedAt" TIMESTAMPTZ(6),
    "disposition" "AlertDisposition",
    "closeNote" TEXT,
    "closedBy" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_events" (
    "id" UUID NOT NULL,
    "alertId" UUID NOT NULL,
    "action" VARCHAR(30) NOT NULL,
    "actorId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "type" "FollowUpType" NOT NULL,
    "scheduledAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "channel" VARCHAR(30),
    "outcome" "FollowUpOutcome",
    "symptomsJson" JSONB,
    "measurementsJson" JSONB,
    "adherenceJson" JSONB,
    "barriersJson" JSONB,
    "assessment" TEXT,
    "planChanges" TEXT,
    "nextAt" TIMESTAMPTZ(6),
    "providerId" UUID NOT NULL,
    "signedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_threads" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "subject" VARCHAR(200),
    "status" "MessageThreadStatus" NOT NULL DEFAULT 'open',
    "lastMessageAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "message_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "bodyEnc" BYTEA NOT NULL,
    "sentAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(6),
    "attachments" JSONB,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_participants" (
    "threadId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMPTZ(6),

    CONSTRAINT "message_participants_pkey" PRIMARY KEY ("threadId","userId")
);

-- CreateTable
CREATE TABLE "education_contents" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "type" "EducationType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT,
    "mediaUrl" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" TEXT,
    "reviewerId" UUID,
    "version" VARCHAR(20) NOT NULL,
    "status" "EducationStatus" NOT NULL DEFAULT 'draft',
    "effectiveFrom" TIMESTAMPTZ(6),
    "effectiveTo" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "education_contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "education_assignments" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "contentId" UUID NOT NULL,
    "assignedBy" UUID,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(6),
    "feedback" TEXT,

    CONSTRAINT "education_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questionnaire_responses" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "instrument" "QuestionnaireInstrument" NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "answersJson" JSONB NOT NULL,
    "score" DECIMAL(10,4),
    "administeredAt" TIMESTAMPTZ(6) NOT NULL,
    "reviewedBy" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "questionnaire_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "type" "DeviceType" NOT NULL,
    "manufacturer" VARCHAR(100),
    "model" VARCHAR(100),
    "serialEnc" BYTEA,
    "firmware" VARCHAR(50),
    "status" "DeviceStatus" NOT NULL DEFAULT 'active',
    "lastSyncAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_readings" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "type" "ObservationType" NOT NULL,
    "valuesJson" JSONB NOT NULL,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quality" "ObservationQuality" NOT NULL DEFAULT 'valid',
    "rawPayload" JSONB,

    CONSTRAINT "device_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "type" "DocumentType" NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mime" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploadedBy" UUID NOT NULL,
    "ocrStatus" "OcrStatus" NOT NULL DEFAULT 'pending',
    "verifiedBy" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "fromOrgId" UUID NOT NULL,
    "toOrgId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "urgency" "ReferralUrgency" NOT NULL,
    "summaryJson" JSONB NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'draft',
    "createdBy" UUID NOT NULL,
    "acceptedBy" UUID,
    "acceptedAt" TIMESTAMPTZ(6),
    "closedAt" TIMESTAMPTZ(6),
    "outcome" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_events" (
    "id" UUID NOT NULL,
    "referralId" UUID NOT NULL,
    "action" VARCHAR(30) NOT NULL,
    "actorId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_status_events" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "fromStatus" "PatientStatus",
    "toStatus" "PatientStatus" NOT NULL,
    "reason" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "actorRole" VARCHAR(30) NOT NULL,
    "action" "AuditAction" NOT NULL,
    "resourceType" VARCHAR(50) NOT NULL,
    "resourceId" UUID,
    "patientId" UUID,
    "purpose" "AuditPurpose" NOT NULL,
    "ip" INET,
    "userAgent" TEXT,
    "requestId" VARCHAR(64) NOT NULL,
    "result" "AuditResult" NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hashPrev" CHAR(64),
    "hash" CHAR(64) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rule_definitions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "version" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "disease" VARCHAR(50) NOT NULL,
    "type" "RuleType" NOT NULL,
    "severity" "AlertSeverity",
    "priority" INTEGER NOT NULL DEFAULT 0,
    "whenJson" JSONB NOT NULL,
    "thenJson" JSONB NOT NULL,
    "sourceJson" JSONB NOT NULL,
    "status" "RuleStatus" NOT NULL DEFAULT 'draft',
    "approvedBy" UUID,
    "approvedAt" TIMESTAMPTZ(6),
    "effectiveFrom" TIMESTAMPTZ(6),
    "effectiveTo" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rule_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rule_runs" (
    "id" UUID NOT NULL,
    "ruleId" VARCHAR(50) NOT NULL,
    "ruleVersion" VARCHAR(30) NOT NULL,
    "patientId" UUID NOT NULL,
    "inputHash" CHAR(64) NOT NULL,
    "result" JSONB NOT NULL,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rule_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "template" VARCHAR(100) NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'queued',
    "sentAt" TIMESTAMPTZ(6),
    "readAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "type" "DataRequestType" NOT NULL,
    "status" "DataRequestStatus" NOT NULL DEFAULT 'received',
    "requestedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "evidenceUrl" TEXT,
    "handledBy" UUID,
    "note" TEXT,

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_configs" (
    "orgId" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "valueJson" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "org_configs_pkey" PRIMARY KEY ("orgId","key")
);

-- CreateIndex
CREATE INDEX "organizations_tenantId_adminParentId_idx" ON "organizations"("tenantId", "adminParentId");

-- CreateIndex
CREATE INDEX "organizations_tenantId_businessParentId_idx" ON "organizations"("tenantId", "businessParentId");

-- CreateIndex
CREATE INDEX "organizations_tenantId_adminLevel_status_idx" ON "organizations"("tenantId", "adminLevel", "status");

-- CreateIndex
CREATE INDEX "organizations_tenantId_businessLevel_status_idx" ON "organizations"("tenantId", "businessLevel", "status");

-- CreateIndex
CREATE INDEX "organizations_tenantId_type_status_idx" ON "organizations"("tenantId", "type", "status");

-- CreateIndex
CREATE INDEX "users_tenantId_status_idx" ON "users"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenantId_phoneHash_key" ON "users"("tenantId", "phoneHash");

-- CreateIndex
CREATE INDEX "user_roles_orgId_roleCode_idx" ON "user_roles"("orgId", "roleCode");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_userId_roleCode_orgId_key" ON "user_roles"("userId", "roleCode", "orgId");

-- CreateIndex
CREATE UNIQUE INDEX "provider_profiles_userId_key" ON "provider_profiles"("userId");

-- CreateIndex
CREATE INDEX "provider_profiles_orgId_status_idx" ON "provider_profiles"("orgId", "status");

-- CreateIndex
CREATE INDEX "provider_profiles_licenseExpiry_idx" ON "provider_profiles"("licenseExpiry");

-- CreateIndex
CREATE UNIQUE INDEX "patients_userId_key" ON "patients"("userId");

-- CreateIndex
CREATE INDEX "patients_tenantId_status_idx" ON "patients"("tenantId", "status");

-- CreateIndex
CREATE INDEX "patients_tenantId_idHash_idx" ON "patients"("tenantId", "idHash");

-- CreateIndex
CREATE INDEX "patients_tenantId_primaryOrgId_idx" ON "patients"("tenantId", "primaryOrgId");

-- CreateIndex
CREATE INDEX "patients_tenantId_nameHash_idx" ON "patients"("tenantId", "nameHash");

-- CreateIndex
CREATE UNIQUE INDEX "patients_tenantId_primaryOrgId_mrn_key" ON "patients"("tenantId", "primaryOrgId", "mrn");

-- CreateIndex
CREATE INDEX "patient_consents_patientId_purpose_grantedAt_idx" ON "patient_consents"("patientId", "purpose", "grantedAt");

-- CreateIndex
CREATE INDEX "care_teams_orgId_status_idx" ON "care_teams"("orgId", "status");

-- CreateIndex
CREATE INDEX "care_team_members_providerId_idx" ON "care_team_members"("providerId");

-- CreateIndex
CREATE INDEX "patient_assignments_patientId_active_idx" ON "patient_assignments"("patientId", "active");

-- CreateIndex
CREATE INDEX "patient_assignments_teamId_active_idx" ON "patient_assignments"("teamId", "active");

-- CreateIndex
CREATE INDEX "conditions_patientId_status_idx" ON "conditions"("patientId", "status");

-- CreateIndex
CREATE INDEX "observations_patientId_type_measuredAt_idx" ON "observations"("patientId", "type", "measuredAt");

-- CreateIndex
CREATE INDEX "observations_tenantId_measuredAt_idx" ON "observations"("tenantId", "measuredAt");

-- CreateIndex
CREATE INDEX "observations_deviceId_measuredAt_idx" ON "observations"("deviceId", "measuredAt");

-- CreateIndex
CREATE INDEX "observation_components_code_idx" ON "observation_components"("code");

-- CreateIndex
CREATE UNIQUE INDEX "observation_components_observationId_code_key" ON "observation_components"("observationId", "code");

-- CreateIndex
CREATE INDEX "lab_results_patientId_code_collectedAt_idx" ON "lab_results"("patientId", "code", "collectedAt");

-- CreateIndex
CREATE INDEX "medications_patientId_status_idx" ON "medications"("patientId", "status");

-- CreateIndex
CREATE INDEX "medication_logs_medicationId_scheduledAt_idx" ON "medication_logs"("medicationId", "scheduledAt");

-- CreateIndex
CREATE INDEX "risk_assessments_patientId_disease_assessedAt_idx" ON "risk_assessments"("patientId", "disease", "assessedAt");

-- CreateIndex
CREATE INDEX "care_plans_patientId_status_idx" ON "care_plans"("patientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "care_plans_patientId_version_key" ON "care_plans"("patientId", "version");

-- CreateIndex
CREATE INDEX "care_tasks_patientId_status_dueAt_idx" ON "care_tasks"("patientId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "care_tasks_assignedTo_status_dueAt_idx" ON "care_tasks"("assignedTo", "status", "dueAt");

-- CreateIndex
CREATE INDEX "task_events_taskId_createdAt_idx" ON "task_events"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "alerts_patientId_status_severity_idx" ON "alerts"("patientId", "status", "severity");

-- CreateIndex
CREATE INDEX "alerts_status_slaDueAt_idx" ON "alerts"("status", "slaDueAt");

-- CreateIndex
CREATE INDEX "alerts_patientId_dedupKey_createdAt_idx" ON "alerts"("patientId", "dedupKey", "createdAt");

-- CreateIndex
CREATE INDEX "alert_events_alertId_createdAt_idx" ON "alert_events"("alertId", "createdAt");

-- CreateIndex
CREATE INDEX "follow_ups_patientId_scheduledAt_idx" ON "follow_ups"("patientId", "scheduledAt");

-- CreateIndex
CREATE INDEX "follow_ups_providerId_completedAt_idx" ON "follow_ups"("providerId", "completedAt");

-- CreateIndex
CREATE INDEX "message_threads_patientId_lastMessageAt_idx" ON "message_threads"("patientId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "message_threads_orgId_status_idx" ON "message_threads"("orgId", "status");

-- CreateIndex
CREATE INDEX "messages_threadId_sentAt_idx" ON "messages"("threadId", "sentAt");

-- CreateIndex
CREATE INDEX "message_participants_userId_idx" ON "message_participants"("userId");

-- CreateIndex
CREATE INDEX "education_contents_status_type_idx" ON "education_contents"("status", "type");

-- CreateIndex
CREATE UNIQUE INDEX "education_contents_slug_version_key" ON "education_contents"("slug", "version");

-- CreateIndex
CREATE INDEX "education_assignments_patientId_completedAt_idx" ON "education_assignments"("patientId", "completedAt");

-- CreateIndex
CREATE INDEX "questionnaire_responses_patientId_instrument_administeredAt_idx" ON "questionnaire_responses"("patientId", "instrument", "administeredAt");

-- CreateIndex
CREATE INDEX "devices_patientId_status_idx" ON "devices"("patientId", "status");

-- CreateIndex
CREATE INDEX "device_readings_deviceId_recordedAt_idx" ON "device_readings"("deviceId", "recordedAt");

-- CreateIndex
CREATE INDEX "device_readings_patientId_recordedAt_idx" ON "device_readings"("patientId", "recordedAt");

-- CreateIndex
CREATE INDEX "documents_patientId_type_createdAt_idx" ON "documents"("patientId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "referrals_patientId_status_idx" ON "referrals"("patientId", "status");

-- CreateIndex
CREATE INDEX "referrals_toOrgId_status_idx" ON "referrals"("toOrgId", "status");

-- CreateIndex
CREATE INDEX "referral_events_referralId_createdAt_idx" ON "referral_events"("referralId", "createdAt");

-- CreateIndex
CREATE INDEX "patient_status_events_patientId_createdAt_idx" ON "patient_status_events"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_occurredAt_idx" ON "audit_logs"("tenantId", "occurredAt");

-- CreateIndex
CREATE INDEX "audit_logs_patientId_occurredAt_idx" ON "audit_logs"("patientId", "occurredAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_occurredAt_idx" ON "audit_logs"("actorId", "occurredAt");

-- CreateIndex
CREATE INDEX "rule_definitions_status_disease_idx" ON "rule_definitions"("status", "disease");

-- CreateIndex
CREATE UNIQUE INDEX "rule_definitions_code_version_key" ON "rule_definitions"("code", "version");

-- CreateIndex
CREATE INDEX "rule_runs_patientId_createdAt_idx" ON "rule_runs"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "rule_runs_ruleId_ruleVersion_createdAt_idx" ON "rule_runs"("ruleId", "ruleVersion", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_status_createdAt_idx" ON "notifications"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "data_requests_patientId_status_idx" ON "data_requests"("patientId", "status");

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_adminParentId_fkey" FOREIGN KEY ("adminParentId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_businessParentId_fkey" FOREIGN KEY ("businessParentId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_profiles" ADD CONSTRAINT "provider_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_profiles" ADD CONSTRAINT "provider_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_primaryOrgId_fkey" FOREIGN KEY ("primaryOrgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_teams" ADD CONSTRAINT "care_teams_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_teams" ADD CONSTRAINT "care_teams_leadProviderId_fkey" FOREIGN KEY ("leadProviderId") REFERENCES "provider_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_team_members" ADD CONSTRAINT "care_team_members_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "care_teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_team_members" ADD CONSTRAINT "care_team_members_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "provider_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_assignments" ADD CONSTRAINT "patient_assignments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_assignments" ADD CONSTRAINT "patient_assignments_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "care_teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_assignments" ADD CONSTRAINT "patient_assignments_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "provider_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conditions" ADD CONSTRAINT "conditions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "observations" ADD CONSTRAINT "observations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "observations" ADD CONSTRAINT "observations_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "observation_components" ADD CONSTRAINT "observation_components_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "observations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_results" ADD CONSTRAINT "lab_results_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_results" ADD CONSTRAINT "lab_results_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medications" ADD CONSTRAINT "medications_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_logs" ADD CONSTRAINT "medication_logs_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "medications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_plans" ADD CONSTRAINT "care_plans_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_tasks" ADD CONSTRAINT "care_tasks_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care_tasks" ADD CONSTRAINT "care_tasks_planId_fkey" FOREIGN KEY ("planId") REFERENCES "care_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "care_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "provider_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_threads" ADD CONSTRAINT "message_threads_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "message_threads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_participants" ADD CONSTRAINT "message_participants_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "message_threads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_participants" ADD CONSTRAINT "message_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_assignments" ADD CONSTRAINT "education_assignments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_assignments" ADD CONSTRAINT "education_assignments_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "education_contents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questionnaire_responses" ADD CONSTRAINT "questionnaire_responses_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_readings" ADD CONSTRAINT "device_readings_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_fromOrgId_fkey" FOREIGN KEY ("fromOrgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_toOrgId_fkey" FOREIGN KEY ("toOrgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_events" ADD CONSTRAINT "referral_events_referralId_fkey" FOREIGN KEY ("referralId") REFERENCES "referrals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_status_events" ADD CONSTRAINT "patient_status_events_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_configs" ADD CONSTRAINT "org_configs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
