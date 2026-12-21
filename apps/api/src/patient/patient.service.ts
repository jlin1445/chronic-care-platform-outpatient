import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { isCareAccessActive } from '../common/care-access';
import { isIdNumberShape, normalizeIdNumber } from '../common/id-number';
import { createHash } from 'node:crypto';
import { organizationTree } from '../common/org-scope';
import { RuleEngineService } from '../rule/rule-engine.service';
import { CareGapTaskService } from '../care-gap/care-gap-task.service';
import { StoreService } from '../store/store.service';
import { buildPartnerFollowUpGuide } from '../partner/partner-follow-up-guide';
import {
  Alert,
  Evaluation,
  Measurement,
  MeasurementType,
  Medication,
  Patient,
  PatientBaseline,
} from '../store/store.types';
import { AuthUser } from '../common/auth.types';
import {
  BP_MEDICATION_STATES,
  GLUCOSE_TIMINGS,
  normalizeMeasurementContext,
} from './measurement-context';
import {
  BaselineDto,
  ConsentDto,
  CreateMedicationDto,
  LifestyleCheckinDto,
  MeasurementDto,
} from './patient.dto';
import {
  bmiCategory,
  bmiFor,
  waistAssessment,
  waistHeightAssessment,
  weightAdvice,
  withBmi,
} from './baseline.util';
import { withAllergyWarnings } from './medication.util';
import { assessWaistQuality } from './waist-quality';

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
]);
const ALLOWED_DOCUMENT_TYPES = new Set([
  'lab_report',
  'imaging_report',
  'discharge_summary',
  'outpatient_record',
  'prescription',
  'physical_exam',
  'other',
]);

const DOCUMENT_SOURCES = new Set(['patient_photo', 'patient_pdf', 'clinician']);

interface DocumentMetadataInput {
  examDate?: string;
  institution?: string;
  department?: string;
  relatedDisease?: string;
  pageCount?: number | string;
  source?: string;
  consentVersion?: string;
  note?: string;
  transferRequestId?: string;
}

function detectDocumentMime(buffer: Buffer): string | undefined {
  if (buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
    return 'application/pdf';
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return 'image/png';
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (['heic', 'heix', 'hevc', 'heif', 'mif1', 'msf1'].includes(brand)) {
      return 'image/heic';
    }
  }
  return undefined;
}

function assertDocumentSignature(file: Express.Multer.File): void {
  const detected = detectDocumentMime(file.buffer);
  const expected =
    file.mimetype === 'image/heif' ? 'image/heic' : file.mimetype;
  if (!detected || detected !== expected) {
    throw new BadRequestException({
      code: 'UNSUPPORTED_FILE_CONTENT',
      message: '文件内容与类型不一致，请上传真实的 PDF/JPEG/PNG/HEIC 文件',
    });
  }
}

function documentMetadata(input: DocumentMetadataInput): Record<string, unknown> {
  const examDate = input.examDate?.trim() || undefined;
  if (examDate && Number.isNaN(new Date(examDate).getTime())) {
    throw new BadRequestException('检查/报告日期格式不合法');
  }
  const institution = input.institution?.trim() || undefined;
  if (institution && institution.length > 120) {
    throw new BadRequestException('医疗机构名称过长');
  }
  if (input.note && input.note.length > 500) {
    throw new BadRequestException('备注不能超过 500 字');
  }
  const pageCount =
    input.pageCount === undefined || input.pageCount === ''
      ? undefined
      : Number(input.pageCount);
  if (
    pageCount !== undefined &&
    (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20)
  ) {
    throw new BadRequestException('页数需在 1-20 之间');
  }
  const source = input.source?.trim() || 'patient_pdf';
  if (!DOCUMENT_SOURCES.has(source)) {
    throw new BadRequestException('报告来源不合法');
  }
  const metadataIncomplete = !examDate || !institution;
  return {
    ...(examDate ? { examDate: new Date(examDate).toISOString().slice(0, 10) } : {}),
    ...(institution ? { institution } : {}),
    ...(input.department?.trim() ? { department: input.department.trim() } : {}),
    ...(input.relatedDisease?.trim()
      ? { relatedDisease: input.relatedDisease.trim() }
      : {}),
    ...(pageCount !== undefined ? { pageCount } : {}),
    source,
    ...(input.consentVersion?.trim()
      ? { consentVersion: input.consentVersion.trim() }
      : {}),
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    ...(input.transferRequestId?.trim()
      ? { transferRequestId: input.transferRequestId.trim() }
      : {}),
    metadataIncomplete,
  };
}

@Injectable()
export class PatientService {
  constructor(
    private readonly store: StoreService,
    private readonly rules: RuleEngineService,
    private readonly config: AppConfigService,
    private readonly careGapTasks: CareGapTaskService,
  ) {}

  async service(user: AuthUser) {
    const patient = await this.patientFor(user);
    const subscription = await this.store.getPatientServiceSubscription(
      patient.id,
    );
    const packageInfo = subscription?.packageId
      ? await this.store.getServicePackage(subscription.packageId)
      : undefined;
    return {
      tier: subscription?.tier ?? 'free',
      packageName: subscription?.packageName ?? null,
      startAt: subscription?.startAt ?? null,
      endAt: subscription?.endAt ?? null,
      status: subscription?.status ?? 'free',
      benefits: [
        ...(packageInfo?.benefits ?? []),
        ...(packageInfo?.customLabel ? [packageInfo.customLabel] : []),
      ],
      benefitFrequencies:
        subscription?.benefitFrequencies ??
        packageInfo?.benefitFrequencies ??
        {},
      durationMonths: packageInfo?.durationMonths ?? null,
      frequencyPolicy:
        subscription?.tier === 'paid' ? 'package' : 'national_guideline',
    };
  }

  async me(user: AuthUser): Promise<Record<string, unknown>> {
    const patient = await this.patientFor(user);
    const organizations = await organizationTree(this.store, this.config);
    const organizationById = new Map(
      organizations.map((organization) => [organization.id, organization]),
    );
    const describeOrganization = (id?: string) => {
      if (!id) return null;
      const organization = organizationById.get(id);
      if (!organization) return null;
      return {
        id: organization.id,
        name: organization.name,
        type: organization.type,
        adminLevel: organization.adminLevel,
        serviceLevel: organization.serviceLevel,
        regionCode: organization.regionCode,
        adminParentName: organization.adminParentId
          ? organizationById.get(organization.adminParentId)?.name
          : undefined,
      };
    };
    const managingOrganization =
      describeOrganization(patient.organizationId) ??
      describeOrganization(patient.residentOrgId);
    const residentOrganization = describeOrganization(patient.residentOrgId);
    return {
      id: patient.id,
      displayName: patient.name,
      diseases: patient.diseases,
      tenantId: patient.tenantId,
      timezone: this.config.timezone,
      consentActive: await this.store.hasConsent(patient.id),
      consents: await this.store.listConsents(patient.id),
      managingOrganization,
      residentOrganization:
        residentOrganization?.id === managingOrganization?.id
          ? null
          : residentOrganization,
    };
  }

  async referrals(user: AuthUser) {
    const patient = await this.patientFor(user);
    const items = await this.store.listReferrals(patient.id);
    return items.map((item) => this.decoratePatientReferral(item));
  }

  async confirmReferral(user: AuthUser, id: string) {
    const patient = await this.patientFor(user);
    const referral = (await this.store.listReferrals(patient.id)).find(
      (item) => item.id === id,
    );
    if (!referral) throw new NotFoundException('Referral not found');
    if (!referral.appointmentAt || referral.appointmentStatus === 'cancelled') {
      throw new BadRequestException('No active referral appointment');
    }
    const updated = await this.store.updateReferral(id, {
      appointmentStatus: 'confirmed',
      patientConfirmedAt: new Date().toISOString(),
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.appointment_confirm',
      resourceType: 'referral',
      resourceId: id,
      patientId: patient.id,
      purpose: 'referral',
      result: 'success',
    });
    return this.decoratePatientReferral(updated ?? referral);
  }

  async cancelReferralAppointment(
    user: AuthUser,
    id: string,
    reason?: string,
  ) {
    const patient = await this.patientFor(user);
    const referral = (await this.store.listReferrals(patient.id)).find(
      (item) => item.id === id,
    );
    if (!referral) throw new NotFoundException('Referral not found');
    if (!referral.appointmentAt || referral.appointmentStatus === 'cancelled') {
      throw new BadRequestException('No active referral appointment');
    }
    const now = new Date().toISOString();
    const updated = await this.store.updateReferral(id, {
      appointmentStatus: 'cancelled',
      appointmentCancelledAt: now,
      appointmentCancelReason: reason?.trim() || '患者取消预约',
      slotId: undefined,
    });
    if (referral.slotId) {
      await this.store.releaseReferralSlot(
        referral.slotId,
        referral.toOrgId,
      );
    }
    if (referral.toDoctorId) {
      await this.store.addNotification({
        userId: referral.toDoctorId,
        title: '患者取消转诊预约',
        body: `${patient.name} 已取消转诊预约${
          reason?.trim() ? `：${reason.trim()}` : ''
        }。`,
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.appointment_cancel',
      resourceType: 'referral',
      resourceId: id,
      patientId: patient.id,
      purpose: 'referral',
      reason: reason?.trim(),
      result: 'success',
    });
    return this.decoratePatientReferral(updated ?? referral);
  }

  async referralSlots(user: AuthUser, id: string) {
    const patient = await this.patientFor(user);
    const referral = (await this.store.listReferrals(patient.id)).find(
      (item) => item.id === id,
    );
    if (!referral) throw new NotFoundException('Referral not found');
    return (await this.store.listReferralSlots(referral.toOrgId))
      .filter(
        (slot) =>
          slot.status === 'active' &&
          slot.booked < slot.capacity &&
          new Date(slot.startsAt).getTime() > Date.now(),
      )
      .map((slot) => ({
        id: slot.id,
        department: slot.department,
        startsAt: slot.startsAt,
        remaining: slot.capacity - slot.booked,
      }));
  }

  async requestReferralRebooking(
    user: AuthUser,
    id: string,
    dto: { preferredAt?: string; slotId?: string; note?: string },
  ) {
    const patient = await this.patientFor(user);
    const referral = (await this.store.listReferrals(patient.id)).find(
      (item) => item.id === id,
    );
    if (!referral) throw new NotFoundException('Referral not found');
    if (
      referral.visitStatus !== 'no_show' &&
      referral.appointmentStatus !== 'cancelled'
    ) {
      throw new BadRequestException(
        'Only no-show or cancelled appointments can be rebooked',
      );
    }
    if (dto.slotId) {
      const slot = (await this.store.listReferralSlots(referral.toOrgId)).find(
        (item) =>
          item.id === dto.slotId &&
          item.status === 'active' &&
          item.booked < item.capacity &&
          new Date(item.startsAt).getTime() > Date.now(),
      );
      if (!slot) throw new BadRequestException('Slot is not available');
      const reserved = await this.store.reserveReferralSlot(
        slot.id,
        referral.toOrgId,
      );
      if (!reserved) throw new ConflictException('Slot is no longer available');
      const updated = await this.store.updateReferral(id, {
        appointmentAt: slot.startsAt,
        toDepartment: slot.department,
        toDoctorId: slot.doctorId,
        slotId: slot.id,
        appointmentStatus: 'scheduled',
        patientConfirmedAt: new Date().toISOString(),
        appointmentCancelledAt: undefined,
        appointmentCancelReason: undefined,
        appointmentRemindedAt: undefined,
        visitStatus: 'scheduled',
        checkedInAt: undefined,
        visitedAt: undefined,
        noShowAt: undefined,
        rebookStatus: 'accepted',
        rebookPreferredAt: slot.startsAt,
        rebookNote: dto.note?.trim(),
        rebookRequestedAt: new Date().toISOString(),
        rebookDecidedAt: new Date().toISOString(),
      });
      if (patient.userId) {
        await this.store.addNotification({
          userId: patient.userId,
          title: '复约已确认',
          body: `已为您预约 ${new Date(slot.startsAt).toLocaleString(
            'zh-CN',
            { timeZone: 'Asia/Shanghai' },
          )} 的 ${slot.department} 号源，请按时就诊。`,
          patientId: patient.id,
        });
      }
      if (slot.doctorId) {
        await this.store.addNotification({
          userId: slot.doctorId,
          title: '患者已自助复约',
          body: `${patient.name} 已选择 ${
            slot.department
          } 号源：${new Date(slot.startsAt).toLocaleString('zh-CN', {
            timeZone: 'Asia/Shanghai',
          })}。`,
          patientId: patient.id,
        });
      }
      await this.store.addAudit({
        tenantId: patient.tenantId,
        actorId: user.userId,
        actorRole: user.role,
        action: 'referral.rebook_slot',
        resourceType: 'referral',
        resourceId: id,
        patientId: patient.id,
        purpose: 'referral',
        result: 'success',
      });
      return this.decoratePatientReferral(updated ?? referral);
    }
    if (!dto.preferredAt) {
      throw new BadRequestException('preferredAt or slotId is required');
    }
    const updated = await this.store.updateReferral(id, {
      rebookStatus: 'pending',
      rebookPreferredAt: dto.preferredAt,
      rebookNote: dto.note?.trim(),
      rebookRequestedAt: new Date().toISOString(),
    });
    if (referral.toDoctorId) {
      await this.store.addNotification({
        userId: referral.toDoctorId,
        title: '患者申请转诊复约',
        body: `${patient.name} 申请重新预约：${new Date(
          dto.preferredAt,
        ).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}${
          dto.note?.trim() ? `；备注：${dto.note.trim()}` : ''
        }。`,
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.rebook_request',
      resourceType: 'referral',
      resourceId: id,
      patientId: patient.id,
      purpose: 'referral',
      result: 'success',
    });
    return this.decoratePatientReferral(updated ?? referral);
  }

  private decoratePatientReferral(item: {
    fromOrgId: string;
    toOrgId: string;
  } & Record<string, any>) {
    return {
      ...item,
      fromOrgName: this.config.organizations.find(
        (org) => org.id === item.fromOrgId,
      )?.name,
      toOrgName: this.config.organizations.find(
        (org) => org.id === item.toOrgId,
      )?.name,
    };
  }

  async carePlan(user: AuthUser) {
    const patient = await this.patientFor(user);
    return {
      plan: (await this.store.getActiveCarePlan(patient.id)) ?? null,
    };
  }

  async consents(user: AuthUser) {
    return this.store.listConsents((await this.patientFor(user)).id);
  }

  async consentReceiptPdf(user: AuthUser, id: string) {
    const patient = await this.patientFor(user);
    const consent = (await this.store.listConsents(patient.id)).find(
      (item) => item.id === id,
    );
    if (!consent) throw new NotFoundException('Consent not found');
    const { renderConsentReceiptPdf } = await import(
      './consent-receipt-pdf'
    );
    const pdf = await renderConsentReceiptPdf({
      receiptId: consent.id,
      patientName: patient.name,
      patientId: patient.id,
      recipientOrgName: consent.recipientOrgId
        ? this.config.organizations.find(
            (org) => org.id === consent.recipientOrgId,
          )?.name
        : undefined,
      purpose: consent.purpose,
      dataScopes: consent.dataScopes,
      version: consent.version,
      grantedAt: consent.grantedAt,
      expiresAt: consent.expiresAt,
      revokedAt: consent.revokedAt,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'consent.receipt_pdf',
      resourceType: 'consent',
      resourceId: consent.id,
      patientId: patient.id,
      purpose: 'consent',
      reason: JSON.stringify({
        format: 'pdf',
        purpose: consent.purpose,
        version: consent.version,
      }),
      result: 'success',
    });
    return pdf;
  }

  async organizations(user: AuthUser) {
    const patient = await this.patientFor(user);
    return this.authorizableOrganizations(patient);
  }

  private async authorizableOrganizations(patient: {
    id: string;
    organizationId?: string;
    residentOrgId?: string;
  }) {
    const reasons = new Map<string, string>();
    const add = (orgId: string | undefined, reason: string) => {
      if (orgId && !reasons.has(orgId)) reasons.set(orgId, reason);
    };
    add(patient.residentOrgId, '签约机构');
    add(patient.organizationId, '当前管理机构');
    const access = await this.store.listPatientCareAccess(patient.id);
    for (const item of access) {
      if (isCareAccessActive(item)) add(item.organizationId, '共管机构');
    }
    for (const referral of await this.store.listReferrals(patient.id)) {
      add(referral.fromOrgId, '转诊机构');
      add(referral.toOrgId, '转诊机构');
    }
    return this.config.organizations
      .filter(
        (org) =>
          ['hospital', 'primary_care', 'site'].includes(org.type) &&
          reasons.has(org.id),
      )
      .map((org) => ({
        id: org.id,
        name: org.name,
        type: org.type,
        reason: reasons.get(org.id),
      }));
  }

  async grantConsent(user: AuthUser, dto: ConsentDto) {
    const patient = await this.patientFor(user);
    if (dto.recipientOrgId) {
      const allowed = await this.authorizableOrganizations(patient);
      if (!allowed.some((org) => org.id === dto.recipientOrgId)) {
        throw new BadRequestException(
          'Recipient organization is not in the patient care network',
        );
      }
    }
    if (dto.expiresAt) {
      const parsed = new Date(dto.expiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        throw new BadRequestException('Expiry must be in the future');
      }
    }
    // Backward compatibility: older patient bundles put contact/lifestyle
    // into dataScopes. They are scope.data details, not access scopes.
    const normalizedDataScopes = dto.dataScopes?.filter(
      (scope) => scope !== 'contact' && scope !== 'lifestyle',
    );
    const consent = await this.store.grantConsent(
      patient.id,
      dto.purpose,
      dto.version,
      dto.scope,
      {
        recipientOrgId: dto.recipientOrgId,
        recipientUserId: dto.recipientUserId,
        dataScopes: normalizedDataScopes,
        expiresAt: dto.expiresAt,
      },
    );
    if (dto.purpose === 'partner_service') {
      await this.notifyPartnerAdmins(
        patient,
        '患者已授权第三方健康服务',
        `${patient.name} 已授权合作方查看生活方式摘要`,
      );
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'consent.grant',
      resourceType: 'patient_consent',
      patientId: patient.id,
      purpose: dto.purpose === 'partner_service' ? 'admin' : dto.purpose,
      result: 'success',
    });
    return consent;
  }

  async revokeConsentReceipt(user: AuthUser, id: string) {
    const patient = await this.patientFor(user);
    const consent = (await this.store.listConsents(patient.id)).find(
      (item) => item.id === id,
    );
    if (!consent) throw new NotFoundException('Consent not found');
    const revoked = await this.store.revokeConsentById(patient.id, id);
    const revokedAccess = await this.store.revokeCareAccessByConsent(id);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'consent.revoke_receipt',
      resourceType: 'patient_consent',
      resourceId: id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return { consent: revoked, revokedCareAccess: revokedAccess };
  }

  async revokeConsent(user: AuthUser, purpose: string) {
    const patient = await this.patientFor(user);
    if (purpose !== 'partner_service') {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Only partner_service consent can be revoked here',
      });
    }
    const consent = await this.store.revokeConsent(patient.id, purpose);
    if (!consent) throw new NotFoundException('Consent not found');
    await this.notifyPartnerAdmins(
      patient,
      '患者已撤回第三方健康服务授权',
      `${patient.name} 已撤回 partner_service 授权`,
    );
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'consent.revoke',
      resourceType: 'patient_consent',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
    });
    return consent;
  }

  private async notifyPartnerAdmins(
    patient: { id: string; name: string },
    title: string,
    body: string,
  ) {
    const organizations = await this.store.listPartnerOrganizations();
    for (const organization of organizations.filter(
      (item) => item.status === 'active',
    )) {
      const members = await this.store.listPartnerMembers(organization.id);
      for (const member of members.filter(
        (item) => item.partnerRole === 'admin' && item.status !== 'disabled',
      )) {
        await this.store.addNotification({
          userId: member.id,
          title,
          body,
          patientId: patient.id,
        });
      }
    }
  }

  async baseline(user: AuthUser) {
    const patient = await this.patientFor(user);
    const baseline =
      (await this.store.getBaseline(patient.id)) ?? {
        patientId: patient.id,
        allergies: [],
        familyHistory: [],
        characteristics: [],
        managementCategories: [],
      };
    const idHash = await this.store.getPatientIdHash(patient.id);
    return { ...withBmi(baseline), hasIdNumber: Boolean(idHash) };
  }

  async saveBaseline(
    user: AuthUser,
    dto: BaselineDto,
  ): Promise<PatientBaseline> {
    const patient = await this.patientFor(user);
    if (!(await this.store.hasConsent(patient.id))) {
      throw new ForbiddenException({
        code: 'CONSENT_REQUIRED',
        message: 'Care consent is required before writing health data',
      });
    }
    const previous = await this.store.getBaseline(patient.id);
    const weightHistory = await this.store.listMeasurements(
      patient.id,
      'weight',
    );
    if (dto.idNumber) {
      if (!isIdNumberShape(dto.idNumber)) {
        throw new BadRequestException('身份证号格式不正确');
      }
      const normalized = normalizeIdNumber(dto.idNumber);
      const idHash = createHash('sha256').update(normalized).digest('hex');
      const existing = await this.store.findUserByIdNumber(normalized);
      if (existing && existing.id !== user.userId) {
        throw new ConflictException('该身份证号已关联其他患者账号');
      }
      await this.store.updatePatientBasicInfo(patient.id, { idHash });
    }
    const baseline = await this.store.upsertBaseline({
      patientId: patient.id,
      age: dto.age,
      contactPhone: dto.contactPhone,
      currentAddress: dto.currentAddress,
      heightCm: dto.heightCm,
      weightKg: dto.weightKg,
      waistCm: dto.waistCm,
      sex: dto.sex,
      smokingStatus: dto.smokingStatus,
      alcoholUse: dto.alcoholUse,
      allergies: (dto.allergies ?? []).map((item) => item.trim()).filter(Boolean),
      familyHistory: (dto.familyHistory ?? [])
        .map((item) => item.trim())
        .filter(Boolean),
      characteristics: (dto.characteristics ?? [])
        .map((item) => item.trim())
        .filter(Boolean),
      managementCategories: dto.managementCategories ?? [],
    });

    // Every meaningful weight update becomes a weight observation so BMI can
    // be trended without a second weight table.
    if (
      dto.weightKg &&
      (weightHistory.length === 0 ||
        !previous?.weightKg ||
        Math.abs(previous.weightKg - dto.weightKg) >= 0.1)
    ) {
      const weightMeasurement = await this.store.addMeasurement({
        patientId: patient.id,
        type: 'weight',
        measuredAt: new Date().toISOString(),
        source: 'patient',
        values: { weightKg: dto.weightKg },
        context: { baseline: true },
        unit: 'kg',
        clientRequestId: `baseline-weight-${Date.now()}`,
        evaluation: {
          status: 'unknown',
          message: '体重记录',
          nextAction: 'none',
        },
      });
      const weightEvaluation = await this.weightChangeEvaluation(
        patient,
        weightMeasurement,
      );
      if (weightEvaluation) {
        weightMeasurement.evaluation = weightEvaluation;
        await this.createAlertForEvaluation(
          patient,
          weightMeasurement,
          weightEvaluation,
          user,
        );
      }
    }
    // Baseline has no standalone UUID resource id; patientId is the audit key.
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'baseline.update',
      resourceType: 'patient_baseline',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    const idHash = await this.store.getPatientIdHash(patient.id);
    return { ...withBmi(baseline), hasIdNumber: Boolean(idHash) };
  }

  async lifestyle(user: AuthUser) {
    const patient = await this.patientFor(user);
    const records = await this.store.listLifestyleRecords(patient.id, 20);
    return {
      latest: records[0] ?? null,
      records,
      count: records.length,
    };
  }

  async saveLifestyle(user: AuthUser, dto: LifestyleCheckinDto) {
    const patient = await this.patientFor(user);
    if (!(await this.store.hasConsent(patient.id))) {
      throw new ForbiddenException({
        code: 'CONSENT_REQUIRED',
        message: 'Care consent is required before writing lifestyle data',
      });
    }
    const data: Record<string, unknown> = {};
    for (const key of [
      'diet',
      'activity',
      'smoking',
      'alcohol',
      'sleep',
      'stress',
    ] as const) {
      if (dto[key] !== undefined) data[key] = dto[key];
    }
    if (Array.isArray(dto.goals) && dto.goals.length) {
      data.goals = dto.goals
        .map((goal) => goal.trim())
        .filter(Boolean)
        .slice(0, 5);
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'At least one lifestyle dimension is required',
      });
    }
    const record = await this.store.addLifestyleRecord({
      patientId: patient.id,
      domain: 'weekly_checkin',
      data,
      recordedAt: dto.recordedAt ?? new Date().toISOString(),
      source: 'patient',
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'lifestyle.create',
      resourceType: 'lifestyle',
      resourceId: record.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return record;
  }

  async bmiTrend(user: AuthUser, days: number) {
    const patient = await this.patientFor(user);
    const baseline =
      (await this.store.getBaseline(patient.id)) ?? {
        patientId: patient.id,
        allergies: [],
        familyHistory: [],
        characteristics: [],
        managementCategories: [],
      };
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const rows = (await this.store.listMeasurements(patient.id, 'weight')).filter(
      (item) => new Date(item.measuredAt).getTime() >= cutoff,
    );
    const series = rows
      .map((item) => {
        const weightKg = Number(item.values.weightKg);
        const waistCm = Number(item.context?.waistCm);
        return {
          at: item.measuredAt,
          weightKg,
          bmi: bmiFor(baseline.heightCm, weightKg),
          ...(Number.isFinite(waistCm)
            ? {
                waistCm,
                waistQuality: assessWaistQuality(
                  item.context?.waistContext as
                    | {
                        fasting?: boolean;
                        endExpiration?: boolean;
                        tapeSnug?: boolean;
                      }
                    | undefined,
                ).quality,
              }
            : {}),
        };
      })
      .filter(
        (item) =>
          Number.isFinite(item.weightKg) &&
          (item.bmi !== undefined || item.waistCm !== undefined),
      )
      .reverse();
    const latestBmi = series.length
      ? series[series.length - 1].bmi
      : bmiFor(baseline.heightCm, baseline.weightKg);
    const latestWaist =
      [...series].reverse().find((item) => item.waistCm !== undefined)
        ?.waistCm ?? baseline.waistCm;
    const waist = waistAssessment(baseline.sex, latestWaist);
    const waistHeight = waistHeightAssessment(
      baseline.heightCm,
      latestWaist,
    );
    const latestWaistPoint = [...series]
      .reverse()
      .find((item) => item.waistCm !== undefined);
    const waistQualityInfo = assessWaistQuality(
      latestWaistPoint?.waistQuality === 'standard'
        ? { fasting: true, endExpiration: true, tapeSnug: true }
        : latestWaistPoint?.waistQuality === 'partial'
          ? { fasting: true }
          : undefined,
    );
    return {
      days,
      heightCm: baseline.heightCm,
      sex: baseline.sex,
      count: series.length,
      bmi: latestBmi,
      bmiCategory: bmiCategory(latestBmi),
      weightAdvice: weightAdvice(latestBmi),
      targetRange: '18.5-23.9',
      waistCm: latestWaist,
      waistThreshold: waist.threshold,
      centralObesity: waist.status === 'central_obesity',
      waistLabel: waist.label,
      waistHeightRatio: waistHeight.ratio,
      waistHeightStatus: waistHeight.status,
      waistHeightLabel: waistHeight.label,
      waistHeightAdvice: waistHeight.advice,
      waistQuality: waistQualityInfo.quality,
      waistQualityLabel: waistQualityInfo.label,
      waistRetestSuggested: waistQualityInfo.retestSuggested,
      series,
    };
  }

  async respondToFollowUp(
    user: AuthUser,
    id: string,
    dto: { response: 'acknowledged' | 'reschedule' | 'unavailable'; note?: string },
  ) {
    const patient = await this.patientFor(user);
    const task = (await this.store.listFollowUps(patient.id)).find(
      (item) => item.id === id,
    );
    if (!task) throw new NotFoundException('Follow-up task not found');
    if (task.completedAt) {
      throw new BadRequestException('Follow-up task is already completed');
    }
    const label =
      dto.response === 'acknowledged'
        ? '我已知晓'
        : dto.response === 'reschedule'
          ? '需要改约'
          : '暂不方便';
    const respondedAt = new Date().toISOString();
    await this.store.saveFollowUpResponse(task.id, {
      response: dto.response,
      note: dto.note?.trim() || undefined,
      respondedAt,
    });
    if (task.providerId) {
      await this.store.addNotification({
        userId: task.providerId,
        title: `患者随访反馈：${label}`,
        body: `患者 ${patient.name} 对“${String(task.assessment ?? '随访任务')}”反馈：${label}${
          dto.note?.trim() ? `（${dto.note.trim()}）` : ''
        }。`,
        patientId: patient.id,
        followUpId: task.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.follow_up_response',
      resourceType: 'follow_up',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      reason: `${label}${dto.note?.trim() ? `：${dto.note.trim()}` : ''}`,
      result: 'success',
    });
    return {
      taskId: task.id,
      response: dto.response,
      respondedAt,
    };
  }

  async tasks(user: AuthUser, status: 'open' | 'completed' | 'all' = 'open') {
    const patient = await this.patientFor(user);
    const now = Date.now();
    const items = (await this.store.listFollowUps(patient.id))
      .filter((item) =>
        status === 'all'
          ? true
          : status === 'completed'
            ? Boolean(item.completedAt)
            : !item.completedAt,
      )
      .sort((a, b) =>
        String(a.scheduledAt ?? a.createdAt).localeCompare(
          String(b.scheduledAt ?? b.createdAt),
        ),
      );
    return Promise.all(
      items.map(async (item) => ({
        id: item.id,
        type: item.type,
        title:
          item.meta?.taskType === 'waist_retest' ||
          String(item.assessment ?? '').startsWith('腰围复测')
            ? '腰围复测'
            : item.meta?.taskType === 'care_gap'
              ? this.careGapTaskTitle(item.meta?.gapId)
              : '健康随访',
        description: item.assessment,
        scheduledAt: item.scheduledAt,
        completedAt: item.completedAt,
        outcome: item.outcome,
        status: item.completedAt ? 'completed' : 'open',
        overdue: Boolean(
          !item.completedAt &&
            item.scheduledAt &&
            new Date(item.scheduledAt).getTime() < now,
        ),
        reminderCount: item.reminderCount ?? 0,
        patientResponse:
          (await this.store.getFollowUpResponse(item.id)) ?? null,
        action:
          item.meta?.taskType === 'waist_retest' ||
          String(item.assessment ?? '').startsWith('腰围复测')
            ? { type: 'record_weight', label: '去记录体重和腰围' }
            : item.meta?.taskType === 'care_gap'
              ? item.meta?.gapId?.startsWith('htn-')
                ? { type: 'record_blood_pressure', label: '去记录血压' }
                : { type: 'upload_report', label: '上传检验报告' }
              : item.meta?.taskType === 'referral_rebook' ||
                  String(item.assessment ?? '').startsWith('转诊复约')
                ? { type: 'contact_clinician', label: '联系医护复约' }
                : null,
      })),
    );
  }

  private careGapTaskTitle(gapId?: string): string {
    if (!gapId) return '复查任务';
    if (gapId.startsWith('htn-')) return '测量血压';
    if (gapId === 'lipid-ldl') return '复查血脂';
    if (
      gapId === 'kidney-screening' ||
      gapId === 't2dm-hba1c' ||
      gapId === 'ckd-egfr'
    ) {
      return '复查检验';
    }
    return '复查任务';
  }

  async listMedications(user: AuthUser): Promise<Medication[]> {
    const patient = await this.patientFor(user);
    const [medications, baseline] = await Promise.all([
      this.store.listMedications(patient.id),
      this.store.getBaseline(patient.id),
    ]);
    return withAllergyWarnings(
      medications,
      baseline?.allergies ?? [],
    );
  }

  async addMedication(
    user: AuthUser,
    dto: CreateMedicationDto,
  ): Promise<Medication> {
    const patient = await this.patientFor(user);
    if (!(await this.store.hasConsent(patient.id))) {
      throw new ForbiddenException({
        code: 'CONSENT_REQUIRED',
        message: 'Care consent is required before writing health data',
      });
    }
    const medication = await this.store.addMedication({
      patientId: patient.id,
      name: dto.name.trim(),
      dose: dto.dose,
      doseUnit: dto.doseUnit?.trim() || undefined,
      frequency: dto.frequency?.trim() || undefined,
      route: dto.route?.trim() || undefined,
      startDate: dto.startDate,
      status: 'active',
      source: 'patient',
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'medication.create',
      resourceType: 'medication',
      resourceId: medication.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    const baseline = await this.store.getBaseline(patient.id);
    return withAllergyWarnings(
      [medication],
      baseline?.allergies ?? [],
    )[0];
  }

  async stopMedication(user: AuthUser, id: string): Promise<Medication> {
    const patient = await this.patientFor(user);
    const medication = await this.store.stopMedication(id, patient.id);
    if (!medication) throw new NotFoundException('Medication not found');
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'medication.stop',
      resourceType: 'medication',
      resourceId: medication.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return medication;
  }

  async createMeasurement(
    user: AuthUser,
    dto: MeasurementDto,
  ): Promise<{
    measurement: Measurement;
    evaluation: Evaluation;
    alert: Alert | null;
  }> {
    const patient = await this.patientFor(user);

    if (!(await this.store.hasConsent(patient.id))) {
      throw new ForbiddenException({
        code: 'CONSENT_REQUIRED',
        message: 'Care consent is required before writing health data',
      });
    }

    return this.createMeasurementForPatient(patient, user, dto);
  }

  /**
   * Shared measurement pipeline for self-recorded and family-proxy entries.
   * The proxy caller must be authorized by the family service before reaching
   * this method. Rules and alerts are evaluated exactly as for self-entry.
   */
  async createMeasurementForPatient(
    patient: Patient,
    user: AuthUser,
    dto: MeasurementDto,
  ): Promise<{
    measurement: Measurement;
    evaluation: Evaluation;
    alert: Alert | null;
  }> {
    if (dto.clientRequestId) {
      const existing = await this.store.findMeasurementByClientRequestId(
        patient.id,
        dto.clientRequestId,
      );
      if (existing) {
        return {
          measurement: existing,
          evaluation: existing.evaluation,
          alert: null,
        };
      }
    }

    const unit = this.validateValues(dto.type, dto.values);
    const measuredAt = new Date(dto.measuredAt);
    if (Number.isNaN(measuredAt.getTime())) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'measuredAt must be a valid ISO 8601 date-time',
      });
    }

    const context = normalizeMeasurementContext(
      dto.type,
      dto.context,
      dto.measuredAt,
    );
    let values = dto.values;
    if (dto.type === 'blood_pressure' && Array.isArray(context.readings)) {
      const readings = context.readings as Array<{
        systolic: number;
        diastolic: number;
        pulse?: number;
      }>;
      const average = (key: 'systolic' | 'diastolic' | 'pulse') => {
        const numbers = readings
          .map((row) => row[key])
          .filter((value): value is number => Number.isFinite(value));
        return numbers.length
          ? Math.round(numbers.reduce((sum, value) => sum + value, 0) / numbers.length)
          : undefined;
      };
      values = {
        ...dto.values,
        systolic: average('systolic'),
        diastolic: average('diastolic'),
        ...(average('pulse') !== undefined ? { pulse: average('pulse') } : {}),
      };
    }

    const draft: Omit<Measurement, 'id' | 'createdAt'> = {
      patientId: patient.id,
      type: dto.type,
      measuredAt: dto.measuredAt,
      source: dto.source,
      values,
      context,
      unit,
      clientRequestId: dto.clientRequestId,
      evaluation: {
        status: 'unknown',
        message: 'pending',
        nextAction: 'none',
      },
    };

    const measurement = await this.store.addMeasurement(draft);
    await this.careGapTasks
      .reconcile(patient.id, user.userId, user.role)
      .catch(() => undefined);
    if (measurement.type === 'weight') {
      const previousBaseline = await this.store.getBaseline(patient.id);
      if (previousBaseline) {
        const { updatedAt: _updatedAt, ...rest } = previousBaseline;
        const weightKg = Number(measurement.values.weightKg);
        const waistCm = Number(measurement.context?.waistCm);
        await this.store.upsertBaseline({
          ...rest,
          ...(Number.isFinite(weightKg) ? { weightKg } : {}),
          ...(Number.isFinite(waistCm) ? { waistCm } : {}),
        });
      }
      await this.ensureWaistRetestTask(patient, measurement, user);
    }
    const targets = await this.store.getPatientTargets(patient.id);
    let evaluation = this.rules.evaluate(patient, measurement, targets);
    if (measurement.type === 'weight') {
      evaluation =
        (await this.weightChangeEvaluation(patient, measurement)) ?? evaluation;
    }
    measurement.evaluation = evaluation;
    const alert = await this.createAlertForEvaluation(
      patient,
      measurement,
      evaluation,
      user,
    );

    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'measurement.create',
      resourceType: 'observation',
      resourceId: measurement.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });

    return { measurement, evaluation, alert };
  }

  /**
   * Detects a >=5% weight change against the earliest weight in the prior
   * 30 days. This is a follow-up prompt, not a diagnosis or a medication order.
   */
  private async ensureWaistRetestTask(
    patient: Patient,
    measurement: Measurement,
    user: AuthUser,
  ) {
    const waistCm = Number(measurement.context?.waistCm);
    if (!Number.isFinite(waistCm) || waistCm <= 0) return;
    const quality = assessWaistQuality(
      measurement.context?.waistContext as
        | {
            fasting?: boolean;
            endExpiration?: boolean;
            tapeSnug?: boolean;
          }
        | undefined,
    );
    const existing = (await this.store.listFollowUps(patient.id)).find(
      (item) =>
        !item.completedAt &&
        (item.meta?.taskType === 'waist_retest' ||
          String(item.assessment ?? '').startsWith('腰围复测')),
    );
    if (quality.quality === 'standard') {
      if (!existing) return;
      await this.store.updateFollowUp(existing.id, {
        completedAt: new Date().toISOString(),
        outcome: 'completed',
        planChanges:
          '已按标准方法完成腰围复测，本任务自动关闭。',
      });
      if (patient.userId) {
        await this.store.addNotification({
          userId: patient.userId,
          title: '腰围复测已完成',
          body: '标准腰围复测已记录，复测任务已自动完成。',
          patientId: patient.id,
        });
      }
      await this.store.addAudit({
        tenantId: patient.tenantId,
        actorId: user.userId,
        actorRole: user.role,
        action: 'waist_retest.task_complete',
        resourceType: 'follow_up',
        patientId: patient.id,
        purpose: 'care',
        reason: '标准测量',
        result: 'success',
      });
      return;
    }
    if (existing) return;
    const users = await this.store.listUsers();
    const provider =
      users.find(
        (item) =>
          ['gp', 'specialist'].includes(item.role) &&
          item.organizationId === patient.organizationId,
      ) ??
      users.find((item) => ['gp', 'specialist'].includes(item.role)) ??
      user;
    const scheduledAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000,
    ).toISOString();
    try {
      await this.store.addFollowUp({
        patientId: patient.id,
        type: 'message',
        scheduledAt,
        assessment:
          '腰围复测：本次测量方法不完整，请按空腹、呼气末、软尺贴合的标准方法复测并记录。',
        meta: {
          taskType: 'waist_retest',
          source: 'measurement',
        },
        providerId: 'id' in provider ? provider.id : provider.userId,
      });
    } catch {
      // Do not block the measurement when a provider profile is unavailable.
      return;
    }
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '请复测腰围',
        body: '本次腰围测量方法不完整，建议 7 天内按标准方法复测一次。',
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'waist_retest.task_create',
      resourceType: 'follow_up',
      patientId: patient.id,
      purpose: 'care',
      reason: quality.label,
      result: 'success',
    });
  }

  private async weightChangeEvaluation(
    patient: Patient,
    measurement: Measurement,
  ): Promise<Evaluation | null> {
    if (measurement.type !== 'weight') return null;
    const weight = Number(measurement.values.weightKg);
    if (!Number.isFinite(weight) || weight <= 0) return null;

    const rule = this.config.tenant.followUp?.weightChange ?? {};
    const windowDays = Number(rule.windowDays) || 30;
    const threshold = (Number(rule.thresholdPercent) || 5) / 100;
    const currentAt = new Date(measurement.measuredAt).getTime();
    const cutoff = currentAt - windowDays * 24 * 60 * 60 * 1000;
    const history = await this.store.listMeasurements(patient.id, 'weight');
    const prior = history
      .filter((item) => item.id !== measurement.id)
      .filter((item) => {
        const at = new Date(item.measuredAt).getTime();
        return at >= cutoff && at <= currentAt;
      })
      .sort(
        (a, b) =>
          new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime(),
      );
    if (prior.length === 0) return null;

    const reference = Number(prior[0].values.weightKg);
    if (!Number.isFinite(reference) || reference <= 0) return null;
    const change = (weight - reference) / reference;
    if (Math.abs(change) < threshold) return null;

    const percent = (change * 100).toFixed(1);
    return {
      status: 'above_target',
      message: `近 ${windowDays} 天体重从 ${reference} kg 变为 ${weight} kg（变化 ${percent}%），建议与医护确认，排除测量误差、饮食/水分变化或其他需要评估的原因。这不是诊断。`,
      nextAction: 'contact_clinician',
      ruleId: 'WEIGHT-CHANGE-001',
      ruleVersion: '1.0.0',
      severity: 'S2',
      target: {
        changePercentThreshold: Math.round(threshold * 100),
        windowDays,
      },
    };
  }

  private async hasRecentWeightAlert(patientId: string): Promise<boolean> {
    const dedupeDays =
      Number(this.config.tenant.followUp?.weightChange?.dedupeDays) || 30;
    const cutoff = Date.now() - dedupeDays * 24 * 60 * 60 * 1000;
    const alerts = await this.store.listAlerts();
    return alerts.some(
      (alert) =>
        alert.patientId === patientId &&
        alert.ruleId === 'WEIGHT-CHANGE-001' &&
        new Date(alert.createdAt).getTime() >= cutoff,
    );
  }

  private async hasRecentRuleAlert(
    patientId: string,
    ruleId: string,
    hours: number,
  ): Promise<boolean> {
    const cutoff = Date.now() - hours * 60 * 60 * 1000;
    const alerts = await this.store.listAlerts();
    return alerts.some(
      (alert) =>
        alert.patientId === patientId &&
        alert.ruleId === ruleId &&
        alert.status !== 'closed' &&
        ((alert.snoozedUntil &&
          new Date(alert.snoozedUntil).getTime() > Date.now()) ||
          new Date(alert.createdAt).getTime() >= cutoff),
    );
  }

  private async createAlertForEvaluation(
    patient: Patient,
    measurement: Measurement,
    evaluation: Evaluation,
    user: AuthUser,
  ): Promise<Alert | null> {
    if (!evaluation.severity) return null;
    if (
      measurement.type === 'weight' &&
      (await this.hasRecentWeightAlert(patient.id))
    ) {
      return null;
    }
    const dedupeHours =
      evaluation.severity === 'S0' ? 1 : evaluation.severity === 'S1' ? 6 : 24;
    if (
      evaluation.ruleId &&
      (await this.hasRecentRuleAlert(
        patient.id,
        evaluation.ruleId,
        dedupeHours,
      ))
    ) {
      return null;
    }
    const followUpSlaHours =
      Number(this.config.tenant.followUp?.weightChange?.slaHours) || 72;
    const slaMs =
      evaluation.severity === 'S0'
        ? 5 * 60 * 1000
        : evaluation.severity === 'S2'
          ? followUpSlaHours * 60 * 60 * 1000
          : 4 * 60 * 60 * 1000;
    const alert = await this.store.createAlert({
      patientId: patient.id,
      severity: evaluation.severity,
      ruleId: evaluation.ruleId ?? 'UNKNOWN',
      ruleVersion: evaluation.ruleVersion ?? '0.0.0',
      message: evaluation.message,
      trigger: {
        measurementId: measurement.id,
        type: measurement.type,
        values: measurement.values,
        context: measurement.context ?? {},
      },
      slaDueAt: new Date(Date.now() + slaMs).toISOString(),
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.create',
      resourceType: 'alert',
      resourceId: alert.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    try {
      if (['S0', 'S1'].includes(alert.severity)) {
        const access = (
          await this.store.listPatientCareAccess(patient.id)
        ).filter(
          (item) =>
            item.status === 'active' &&
            (item.dataScopes ?? []).some((scope) =>
              ['all', 'alerts'].includes(scope),
            ),
        );
        const recipients = new Map<string, string>();
        const users = await this.store.listUsers();
        for (const item of access) {
          if (item.userId) {
            recipients.set(item.userId, item.userId);
            continue;
          }
          for (const member of users) {
            if (
              ['gp', 'specialist'].includes(member.role) &&
              member.organizationId === item.organizationId &&
              member.status !== 'disabled'
            ) {
              recipients.set(member.id, member.id);
            }
          }
        }
        const organizationIds = new Set(
          [patient.organizationId, patient.residentOrgId].filter(
            (id): id is string => Boolean(id),
          ),
        );
        for (const organizationId of organizationIds) {
          for (const member of users) {
            if (
              ['gp', 'specialist'].includes(member.role) &&
              member.organizationId === organizationId &&
              member.status !== 'disabled'
            ) {
              recipients.set(member.id, member.id);
            }
          }
          const onCall = await this.store.listOrganizationOnCall(
            organizationId,
          );
          for (const entry of onCall) {
            const member = users.find((item) => item.id === entry.userId);
            if (member && member.status !== 'disabled') {
              recipients.set(member.id, member.id);
            }
          }
        }
        if (recipients.size === 0) {
          for (const member of users) {
            if (
              member.role === 'org_admin' &&
              member.organizationId &&
              organizationIds.has(member.organizationId) &&
              member.status !== 'disabled'
            ) {
              recipients.set(member.id, member.id);
            }
          }
        }
        for (const userId of recipients.keys()) {
          await this.store.addNotification({
            userId,
            title: `共管患者 ${alert.severity} 预警`,
            body: `${patient.name}：${alert.message}`,
            patientId: patient.id,
            link: `/alerts/${alert.id}`,
          });
        }
      }
      if (['S1', 'S2'].includes(alert.severity)) {
        await this.notifyFamilyOfAlert(patient, alert);
      }
    } catch {
      // Notification delivery must not block the clinical alert itself.
    }
    return alert;
  }

  /**
   * Sends a non-diagnostic family notification only when the patient is an
   * active family member and has not disabled health-data sharing. The body
   * intentionally omits the measured value so lock-screen previews do not
   * expose sensitive health data.
   */
  private async notifyFamilyOfAlert(
    patient: Patient,
    alert: Alert,
  ): Promise<void> {
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership || membership.shareHealth === false) return;
    const members = await this.store.listFamilyMembers({
      familyId: membership.familyId,
    });
    const now = new Date();
    let delivered = 0;
    let suppressed = 0;
    for (const member of members) {
      if (member.patientId === patient.id) continue;
      const recipient = await this.store.getPatient(member.patientId);
      if (!recipient?.userId) continue;
      // S2 family reminders respect the recipient's quiet hours. S1 is
      // deliberately not suppressed because it may need timely family action.
      if (alert.severity === 'S2' && this.inQuietHours(member, now)) {
        await this.store.createFamilyAlertDeferral({
          tenantId: patient.tenantId,
          patientId: patient.id,
          recipientUserId: recipient.userId,
          alertId: alert.id,
          scheduledAt: this.nextQuietEnd(member, now),
        });
        suppressed += 1;
        continue;
      }
      await this.store.addNotification({
        userId: recipient.userId,
        title: '家属健康提醒',
        body: `${patient.name} 有一条需要关注的家庭健康记录，请打开家庭健康管理查看。如出现胸痛、呼吸困难、意识改变，请立即拨打 120。`,
        patientId: patient.id,
        link: '/family',
      });
      delivered += 1;
    }
    if (delivered > 0) {
      await this.store.addAudit({
        tenantId: patient.tenantId,
        actorId: patient.userId ?? patient.id,
        actorRole: 'patient',
        action: 'family.alert.notify',
        resourceType: 'alert',
        resourceId: alert.id,
        patientId: patient.id,
        purpose: 'care',
        result: 'success',
        reason: `recipients:${delivered};suppressed:${suppressed}`,
      });
    }
  }

  private nextQuietEnd(
    member: { quietEnd?: string },
    now: Date,
  ): string {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(
      member.quietEnd ?? '07:00',
    );
    const endMinutes = match
      ? Number(match[1]) * 60 + Number(match[2])
      : 7 * 60;
    const endHour = Math.floor(endMinutes / 60);
    const endMinute = endMinutes % 60;
    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = Number(dateParts.find((part) => part.type === 'year')?.value);
    const month = Number(dateParts.find((part) => part.type === 'month')?.value);
    const day = Number(dateParts.find((part) => part.type === 'day')?.value);
    // Guangzhou has a fixed UTC+8 offset; convert local quiet end to UTC.
    let candidate = new Date(
      Date.UTC(year, month - 1, day, endHour - 8, endMinute),
    );
    if (candidate.getTime() <= now.getTime()) {
      candidate = new Date(candidate.getTime() + 86_400_000);
    }
    return candidate.toISOString();
  }

  private inQuietHours(
    member: {
      quietHoursEnabled?: boolean;
      quietStart?: string;
      quietEnd?: string;
    },
    now: Date,
  ): boolean {
    if (member.quietHoursEnabled === false) return false;
    const parse = (value?: string) => {
      const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? '');
      return match ? Number(match[1]) * 60 + Number(match[2]) : null;
    };
    const start = parse(member.quietStart) ?? 22 * 60;
    const end = parse(member.quietEnd) ?? 7 * 60;
    if (start === end) return false;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    const current = hour * 60 + minute;
    return start < end
      ? current >= start && current < end
      : current >= start || current < end;
  }

  async listMeasurements(
    user: AuthUser,
    type?: MeasurementType,
    days?: number,
    from?: string,
    to?: string,
    limit?: number,
  ) {
    const patient = await this.patientFor(user);
    const rows = await this.store.listMeasurements(patient.id, type, limit);
    let fromTime: number | undefined;
    let toTime: number | undefined;
    if (from) {
      fromTime = new Date(from).getTime();
      if (!Number.isFinite(fromTime)) {
        throw new BadRequestException('开始日期不合法');
      }
    }
    if (to) {
      const normalized = to.length === 10 ? `${to}T23:59:59.999` : to;
      toTime = new Date(normalized).getTime();
      if (!Number.isFinite(toTime)) {
        throw new BadRequestException('结束日期不合法');
      }
    }
    if (fromTime !== undefined && toTime !== undefined && fromTime > toTime) {
      throw new BadRequestException('开始日期不能晚于结束日期');
    }
    if (fromTime !== undefined || toTime !== undefined) {
      return rows.filter((measurement) => {
        const measured = new Date(measurement.measuredAt).getTime();
        return (
          (fromTime === undefined || measured >= fromTime) &&
          (toTime === undefined || measured <= toTime)
        );
      });
    }
    if (!days) return rows;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return rows.filter(
      (measurement) =>
        new Date(measurement.measuredAt).getTime() >= cutoff,
    );
  }

  async pageMeasurements(
    user: AuthUser,
    type?: MeasurementType,
    days?: number,
    from?: string,
    to?: string,
    filters: { timing?: string; medicationState?: string } = {},
    page = 1,
    pageSize = 20,
  ) {
    const patient = await this.patientFor(user);
    const requestedPage = Math.max(1, Math.trunc(page) || 1);
    const safeSize = Math.min(Math.max(1, pageSize), 100);
    const rangeFrom =
      from ??
      (days
        ? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
        : undefined);
    const query = {
      type,
      from: rangeFrom,
      to,
      medicationState:
        type === 'blood_pressure' ? filters.medicationState : undefined,
      timing: type === 'glucose' ? filters.timing : undefined,
      page: requestedPage,
      pageSize: safeSize,
    };
    let result = await this.store.pageMeasurements(patient.id, query);
    const maxPage = Math.max(1, Math.ceil(result.total / safeSize));
    if (requestedPage > maxPage) {
      result = await this.store.pageMeasurements(patient.id, {
        ...query,
        page: maxPage,
      });
    }
    const baseline = await this.store.getBaseline(patient.id);
    const items = result.items.map((item) => {
      if (item.type !== 'weight') return item;
      const bmi = bmiFor(baseline?.heightCm, Number(item.values.weightKg));
      return bmi === undefined
        ? item
        : { ...item, values: { ...item.values, bmi } };
    });
    return {
      items,
      total: result.total,
      page: Math.min(requestedPage, maxPage),
      pageSize: safeSize,
    };
  }

  async exportMeasurements(
    user: AuthUser,
    type?: MeasurementType,
    days?: number,
    from?: string,
    to?: string,
    filters: { timing?: string; medicationState?: string } = {},
  ) {
    const patient = await this.patientFor(user);
    let rows = await this.listMeasurements(
      user,
      type,
      days,
      from,
      to,
    );
    if (type === 'blood_pressure' && filters.medicationState) {
      rows = rows.filter(
        (item) =>
          String(item.context?.bpMedicationState ?? 'unknown') ===
          filters.medicationState,
      );
    }
    if (type === 'glucose' && filters.timing) {
      rows = rows.filter(
        (item) =>
          String(item.context?.glucoseTiming ?? 'unknown') ===
          filters.timing,
      );
    }
    rows = rows
      .slice()
      .sort(
        (a, b) =>
          new Date(b.measuredAt).getTime() -
          new Date(a.measuredAt).getTime(),
      );
    const escape = (value: unknown) =>
      `"${String(value ?? '').replaceAll('"', '""')}"`;
    const typeLabels: Record<string, string> = {
      blood_pressure: '血压',
      glucose: '血糖',
      weight: '体重',
      spo2: '血氧',
      symptom: '症状',
      other: '其他检查',
    };
    const symptomLabels: Record<string, string> = {
      chest_pain: '胸痛/胸闷',
      dyspnea: '呼吸困难',
      palpitations: '心悸',
      dizziness: '头晕',
      headache: '头痛',
      edema: '水肿',
      fatigue: '乏力',
      blurred_vision: '视物模糊',
      numbness: '肢体麻木',
      confusion: '意识改变',
      speech_difficulty: '言语不清',
    };
    const symptomText = (value: unknown) => {
      const items = Array.isArray(value) ? value : value ? [value] : [];
      return items
        .map((item) => symptomLabels[String(item)] ?? String(item))
        .filter(Boolean)
        .join('、');
    };
    const labFields: Array<{
      key: string;
      label: string;
      unit: string;
      group?: string;
      precision: number;
    }> = [
      { key: 'totalCholesterol', label: '总胆固醇', unit: 'mmol/L', group: '血脂', precision: 1 },
      { key: 'triglycerides', label: '甘油三酯', unit: 'mmol/L', group: '血脂', precision: 1 },
      { key: 'ldl', label: 'LDL-C', unit: 'mmol/L', group: '血脂', precision: 1 },
      { key: 'hdl', label: 'HDL-C', unit: 'mmol/L', group: '血脂', precision: 1 },
      { key: 'uricAcid', label: '尿酸', unit: 'μmol/L', precision: 0 },
      { key: 'hba1c', label: 'HbA1c', unit: '%', precision: 1 },
      { key: 'cPeptide', label: 'C 肽', unit: 'ng/mL', precision: 1 },
    ];
    const numberText = (value: unknown, precision: number) =>
      Number.isFinite(Number(value))
        ? Number(value).toFixed(precision)
        : String(value);
    const otherText = (
      values: Record<string, unknown>,
    ): { result: string; symptoms: string } => {
      const parts: string[] = [];
      const groups = new Map<string, string[]>();
      for (const field of labFields) {
        const raw = values[field.key];
        if (raw === undefined || raw === null || raw === '') continue;
        const label = `${field.label} ${numberText(raw, field.precision)} ${field.unit}`;
        if (field.group) {
          groups.set(field.group, [...(groups.get(field.group) ?? []), label]);
        } else {
          parts.push(label);
        }
      }
      for (const [group, labels] of groups) {
        parts.push(`${group}：${labels.join('、')}`);
      }
      const symptoms = symptomText(values.symptoms);
      const extra = String(values.otherSymptom ?? '').trim();
      if (extra) parts.push(`其他症状：${extra}`);
      return {
        result: parts.join('；') || (symptoms ? '症状记录' : '已记录'),
        symptoms,
      };
    };
    const evaluationLabels: Record<string, string> = {
      within_target: '达标',
      above_target: '高于目标',
      emergency: '需紧急处理',
      unknown: '待评估',
    };
    const medicationLabels: Record<string, string> = {
      before: '服药前',
      after: '服药后',
      none: '未服药',
      unknown: '服药未记录',
    };
    const timingLabels: Record<string, string> = {
      fasting: '空腹',
      post_meal_2h: '餐后 2 小时',
      random: '随机',
      bedtime: '睡前',
      unknown: '时点未记录',
    };
    const date = (value: string) =>
      new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(value));
    const lines = rows.map((item) => {
      const values = (item.values ?? {}) as Record<string, unknown>;
      const context = (item.context ?? {}) as Record<string, unknown>;
      let result = '';
      let detail = '';
      if (item.type === 'blood_pressure') {
        result = `${values.systolic}/${values.diastolic} mmHg`;
        detail = [
          values.pulse ? `脉搏 ${values.pulse} 次/分` : '',
          medicationLabels[String(context.bpMedicationState ?? 'unknown')] ??
            '服药未记录',
          symptomText(context.symptoms) ? `症状 ${symptomText(context.symptoms)}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
      } else if (item.type === 'glucose') {
        result = `${values.value ?? values.glucoseMmol ?? values.glucose ?? '—'} mmol/L`;
        detail = [
          timingLabels[String(context.glucoseTiming ?? 'unknown')] ??
            '时点未记录',
          symptomText(context.symptoms) ? `症状 ${symptomText(context.symptoms)}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
      } else if (item.type === 'weight') {
        result = `${values.weightKg} kg`;
        detail = context.waistCm
          ? `腰围 ${context.waistCm} cm`
          : '';
      } else if (item.type === 'spo2') {
        result = `${values.spo2 ?? values.value ?? '—'} %`;
        detail = symptomText(context.symptoms)
          ? `症状 ${symptomText(context.symptoms)}`
          : '';
      } else if (item.type === 'symptom') {
        result = symptomText(values.symptoms ?? values.symptom) || '症状记录';
        detail = String(values.otherSymptom ?? '').trim()
          ? `其他症状：${String(values.otherSymptom).trim()}`
          : '';
      } else if (item.type === 'other') {
        const summary = otherText(values);
        result = summary.result;
        detail = summary.symptoms ? `症状 ${summary.symptoms}` : '';
      }
      return [
        date(item.measuredAt),
        typeLabels[item.type] ?? item.type,
        result,
        detail,
        evaluationLabels[item.evaluation?.status ?? 'unknown'] ?? '待评估',
      ]
        .map(escape)
        .join(',');
    });
    const csv = [
      ['时间', '指标', '结果', '情况', '评价'].map(escape).join(','),
      ...lines,
    ].join('\r\n');
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.measurements.export',
      resourceType: 'measurement_export',
      patientId: patient.id,
      purpose: 'care',
      reason: JSON.stringify({
        type: type ?? 'all',
        days,
        from,
        to,
        timing: filters.timing,
        medicationState: filters.medicationState,
        rows: rows.length,
        format: 'csv',
      }),
      result: 'success',
    });
    const rangePart =
      from && to
        ? `${from.replaceAll('-', '')}-${to.replaceAll('-', '')}`
        : `${days ?? 90}d`;
    return {
      csv: `\ufeff${csv}`,
      filename:
        type === undefined
          ? `trend-all-${rangePart}.csv`
          : `trend-${type}-${rangePart}.csv`,
      count: rows.length,
    };
  }

  async trends(
    user: AuthUser,
    metric: MeasurementType,
    days: number,
    filters: { timing?: string; medicationState?: string } = {},
  ) {
    const patient = await this.patientFor(user);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    let rows = (await this.store.listMeasurements(patient.id, metric)).filter(
      (m) => new Date(m.measuredAt).getTime() >= cutoff,
    );
    if (metric === 'glucose' && filters.timing) {
      if (!(GLUCOSE_TIMINGS as readonly string[]).includes(filters.timing)) {
        throw new BadRequestException('血糖测量时点筛选不合法');
      }
      rows = rows.filter(
        (m) => String(m.context?.glucoseTiming ?? 'unknown') === filters.timing,
      );
    }
    if (metric === 'blood_pressure' && filters.medicationState) {
      if (
        !(BP_MEDICATION_STATES as readonly string[]).includes(
          filters.medicationState,
        )
      ) {
        throw new BadRequestException('血压服药状态筛选不合法');
      }
      rows = rows.filter(
        (m) =>
          String(m.context?.bpMedicationState ?? 'unknown') ===
          filters.medicationState,
      );
    }

    const alertByMeasurement = new Map(
      (await this.store.listAlerts())
        .filter((alert) => alert.patientId === patient.id)
        .map((alert) => [
          String(alert.trigger?.measurementId ?? ''),
          alert,
        ]),
    );
    const values = rows.map((m) => this.primaryValue(m)).filter((n) => Number.isFinite(n));
    const average =
      values.length > 0
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null;

    return {
      metric,
      days,
      filter: {
        ...(metric === 'glucose' && filters.timing
          ? { timing: filters.timing }
          : {}),
        ...(metric === 'blood_pressure' && filters.medicationState
          ? { medicationState: filters.medicationState }
          : {}),
      },
      count: rows.length,
      average,
      targetRate: this.targetRate(metric, values),
      series: rows
        .slice()
        .reverse()
        .map((m) => ({
          id: m.id,
          at: m.measuredAt,
          value: this.primaryValue(m),
          ...(metric === 'blood_pressure'
            ? { secondaryValue: Number(m.values.diastolic) }
            : {}),
          values: m.values,
          context: m.context ?? {},
          flag: m.evaluation.status,
          ...(alertByMeasurement.has(m.id)
            ? {
                alert: {
                  id: alertByMeasurement.get(m.id)!.id,
                  severity: alertByMeasurement.get(m.id)!.severity,
                  status: alertByMeasurement.get(m.id)!.status,
                  ruleId: alertByMeasurement.get(m.id)!.ruleId,
                  message: alertByMeasurement.get(m.id)!.message,
                },
              }
            : {}),
        })),
    };
  }

  async uploadDocument(
    user: AuthUser,
    file: Express.Multer.File | undefined,
    type: string,
    metadataInput: DocumentMetadataInput = {},
  ) {
    const patient = await this.patientFor(user);
    if (!(await this.store.hasConsent(patient.id))) {
      throw new ForbiddenException({
        code: 'CONSENT_REQUIRED',
        message: 'Care consent is required before uploading documents',
      });
    }
    if (!file) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'file is required',
      });
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: 'file must be <= 10 MB',
      });
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_FILE_TYPE',
        message: 'only PDF/JPEG/PNG/HEIC are allowed',
      });
    }
    assertDocumentSignature(file);
    const documentType = type || 'lab_report';
    if (!ALLOWED_DOCUMENT_TYPES.has(documentType)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_DOCUMENT_TYPE',
        message:
          'type must be lab_report/imaging_report/discharge_summary/outpatient_record/prescription/physical_exam/other',
      });
    }
    const metadata = {
      ...documentMetadata(metadataInput),
      fileSignature: detectDocumentMime(file.buffer),
      scanStatus: 'signature_only',
    };

    const doc = await this.store.addDocument({
      patientId: patient.id,
      type: documentType,
      mime: file.mimetype,
      size: file.size,
      buffer: file.buffer,
      metadata,
      uploadedBy: user.userId,
    });
    const labGapIds = new Set([
      't2dm-hba1c',
      'kidney-screening',
      'ckd-egfr',
      'lipid-ldl',
    ]);
    const labTask = (await this.store.listFollowUps(patient.id)).find(
      (task) =>
        !task.completedAt &&
        task.meta?.taskType === 'care_gap' &&
        labGapIds.has(String(task.meta?.gapId ?? '')),
    );
    if (labTask?.providerId && documentType === 'lab_report') {
      await this.store.addNotification({
        userId: labTask.providerId,
        title: '患者上传检验报告',
        body: `患者 ${patient.name} 上传了检验报告，请在患者 360 录入结构化检验结果。`,
        patientId: patient.id,
        followUpId: labTask.id,
        link: `/patients/${patient.id}`,
      });
    }

    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'document.upload',
      resourceType: 'document',
      resourceId: doc.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      ...doc,
      scanStatus: 'signature_only',
      downloadUrl: `/v1/me/documents/${doc.id}/download`,
    };
  }

  async uploadTransferDocument(
    user: AuthUser,
    requestId: string,
    file: Express.Multer.File | undefined,
    type?: string,
  ) {
    const patient = await this.patientFor(user);
    const request = (await this.store.listTransferRequests()).find(
      (item) => item.id === requestId && item.patientId === patient.id,
    );
    if (!request) {
      throw new NotFoundException('Transfer request not found');
    }
    if (!['pending', 'released'].includes(request.status)) {
      throw new BadRequestException(
        'Transfer materials can only be uploaded while the request is active',
      );
    }
    return this.uploadDocument(user, file, type || 'other', {
      transferRequestId: request.id,
      source: 'patient_pdf',
      note: '转机构材料',
    });
  }

  async listDocuments(user: AuthUser) {
    return this.store.listDocuments((await this.patientFor(user)).id);
  }

  async labResults(user: AuthUser) {
    const patient = await this.patientFor(user);
    return this.store.listLabResults(patient.id);
  }

  async getDocumentFile(user: AuthUser, documentId: string) {
    const patient = await this.patientFor(user);
    const file = await this.store.getDocument(patient.id, documentId);
    if (!file) throw new NotFoundException('Document not found');
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'document.download',
      resourceType: 'document',
      resourceId: file.id,
      patientId: patient.id,
      purpose: 'care',
      reason: JSON.stringify({ format: file.mime.split('/').pop(), mime: file.mime, bytes: file.size }),
      result: 'success',
    });
    return file;
  }

  private async partnerMessageContext(patient: Patient) {
    const assignments = await this.store.listServiceAssignments();
    const now = Date.now();
    const assignment = assignments.find(
      (item) =>
        item.patientId === patient.id &&
        item.status === 'active' &&
        new Date(item.startsAt).getTime() <= now &&
        (!item.endsAt || new Date(item.endsAt).getTime() >= now),
    );
    if (!assignment) return null;
    if (!(await this.store.hasConsent(patient.id, 'partner_service'))) {
      return null;
    }
    const consents = await this.store.listConsents(patient.id);
    const profileConsent = consents.find(
      (item) =>
        item.purpose === 'partner_service' &&
        !item.revokedAt &&
        ((item.dataScopes ?? []).includes('profile') ||
          (item.dataScopes ?? []).includes('all')),
    );
    if (!profileConsent) return null;
    const partner = await this.store.getPartnerOrganization(
      assignment.partnerOrgId,
    );
    const member = assignment.memberId
      ? await this.store.findUserById(assignment.memberId)
      : undefined;
    return { assignment, partner, member };
  }

  async partnerMessages(user: AuthUser) {
    const patient = await this.patientFor(user);
    const context = await this.partnerMessageContext(patient);
    if (!context) {
      return { available: false, partnerName: null, messages: [] };
    }
    const titles = new Set(['健康管理师消息', '我的回复']);
    const notifications = await this.store.listNotifications(user.userId, 100);
    return {
      available: true,
      partnerName: context.member?.name ?? null,
      messages: notifications
        .filter(
          (item) =>
            item.patientId === patient.id && titles.has(item.title),
        )
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        )
        .map((item) => ({
          id: item.id,
          title: item.title,
          body: item.body,
          createdAt: item.createdAt,
          direction: item.title === '我的回复' ? 'outbound' : 'inbound',
        })),
    };
  }

  async sendPartnerMessage(user: AuthUser, body: string) {
    const patient = await this.patientFor(user);
    const context = await this.partnerMessageContext(patient);
    if (!context || !context.assignment.memberId) {
      throw new BadRequestException('当前没有可回复的健康管理师');
    }
    const text = String(body ?? '').trim();
    if (!text) throw new BadRequestException('消息内容不能为空');
    if (text.length > 1000) {
      throw new BadRequestException('消息内容不能超过 1000 字');
    }
    await this.store.addNotification({
      userId: context.assignment.memberId,
      title: '患者回复',
      body: text,
      patientId: patient.id,
    });
    await this.store.addNotification({
      userId: user.userId,
      title: '我的回复',
      body: text,
      patientId: patient.id,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'partner.message.reply',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: 'partner_message',
    });
    return this.partnerMessages(user);
  }

  private healthActionWeekKey() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (type: string) =>
      Number(parts.find((item) => item.type === type)?.value ?? 0);
    const date = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil(
      ((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
    );
    return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  async healthActions(user: AuthUser, weekKey?: string) {
    const patient = await this.patientFor(user);
    const effectiveWeek = weekKey?.trim() || this.healthActionWeekKey();
    const baseline = await this.store.getBaseline(patient.id);
    const bmi =
      baseline?.bmi ??
      (baseline?.heightCm && baseline?.weightKg
        ? Math.round(
            (baseline.weightKg / (baseline.heightCm / 100) ** 2) * 10,
          ) / 10
        : null);
    const guide = buildPartnerFollowUpGuide({
      patientName: patient.name,
      diseases: patient.diseases,
      age: baseline?.age,
      sex: baseline?.sex,
      bmi,
      smokingStatus: baseline?.smokingStatus,
      alcoholUse: baseline?.alcoholUse,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.health_actions.view',
      resourceType: 'health_actions',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    const checkins = await this.store.listHealthActionCheckins(
      patient.id,
      effectiveWeek,
    );
    return {
      patientId: patient.id,
      ...guide,
      weekKey: effectiveWeek,
      checkins,
      completedCount: checkins.filter((item) => item.completed).length,
    };
  }

  async saveHealthAction(
    user: AuthUser,
    dto: {
      weekKey?: string;
      actionIndex: number;
      domain: string;
      action: string;
      completed: boolean;
    },
  ) {
    const patient = await this.patientFor(user);
    const weekKey = dto.weekKey?.trim() || this.healthActionWeekKey();
    await this.store.upsertHealthActionCheckin({
      tenantId: patient.tenantId,
      patientId: patient.id,
      weekKey,
      actionIndex: Number(dto.actionIndex),
      domain: String(dto.domain ?? ''),
      action: String(dto.action ?? ''),
      completed: Boolean(dto.completed),
    });
    return this.healthActions(user, weekKey);
  }

  async careTeam(user: AuthUser) {
    const patient = await this.patientFor(user);
    const access = (await this.store.listPatientCareAccess(patient.id)).filter(
      (item) => isCareAccessActive(item),
    );
    const users = await this.store.listUsers();
    const handovers = (await this.store.listPatientHandovers(patient.id))
      .filter((item) => item.status === 'accepted')
      .sort(
        (a, b) =>
          new Date(b.acceptedAt ?? b.createdAt).getTime() -
          new Date(a.acceptedAt ?? a.createdAt).getTime(),
      );
    const primaryHandover = handovers[0];
    const primaryClinician = primaryHandover
      ? users.find((item) => item.id === primaryHandover.toUserId)
      : undefined;
    const roleLabels: Record<string, string> = {
      gp: '全科医师',
      specialist: '专科医师',
      health_manager: '健康管理师',
      nurse: '护士',
    };
    const members = [];
    const seen = new Set<string>();
    if (primaryClinician) {
      seen.add(primaryClinician.id);
      members.push({
        id: primaryClinician.id,
        name: primaryClinician.name,
        role: primaryClinician.role,
        roleLabel: roleLabels[primaryClinician.role] ?? primaryClinician.role,
        organizationId: primaryClinician.organizationId,
        organizationName:
          this.config.organizations.find(
            (org) => org.id === primaryClinician.organizationId,
          )?.name ?? null,
        isPrimary: true,
        isPartner: false,
      });
    }
    for (const item of access) {
      if (!item.userId || seen.has(item.userId)) continue;
      const member = users.find((candidate) => candidate.id === item.userId);
      if (!member || member.status === 'disabled') continue;
      seen.add(item.userId);
      members.push({
        id: member.id,
        name: member.name,
        role: member.role,
        roleLabel: roleLabels[member.role] ?? member.role,
        organizationId: item.organizationId,
        organizationName:
          this.config.organizations.find((org) => org.id === item.organizationId)
            ?.name ?? null,
        isPrimary: ['gp', 'specialist'].includes(member.role),
        isPartner: false,
      });
    }
    if (await this.store.hasConsent(patient.id, 'partner_service')) {
      const assignments = (await this.store.listServiceAssignments()).filter(
        (item) =>
          item.patientId === patient.id &&
          item.status === 'active' &&
          (!item.endsAt || new Date(item.endsAt).getTime() >= Date.now()),
      );
      for (const assignment of assignments) {
        if (!assignment.memberId || seen.has(assignment.memberId)) continue;
        const member = users.find((candidate) => candidate.id === assignment.memberId);
        if (!member || member.status === 'disabled') continue;
        seen.add(assignment.memberId);
        members.push({
          id: member.id,
          name: member.name,
          role: 'health_manager',
          roleLabel: '健康管理师',
          organizationId: assignment.partnerOrgId,
          organizationName: null,
          isPrimary: false,
          isPartner: true,
        });
      }
    }
    if (!members.some((member) => member.isPrimary)) {
      const fallbackOrgId = patient.organizationId ?? patient.residentOrgId;
      const fallback = users.filter(
        (member) =>
          member.status !== 'disabled' &&
          ['gp', 'specialist'].includes(member.role) &&
          !seen.has(member.id) &&
          (!fallbackOrgId || member.organizationId === fallbackOrgId),
      );
      for (const member of fallback.slice(0, 3)) {
        seen.add(member.id);
        members.push({
          id: member.id,
          name: member.name,
          role: member.role,
          roleLabel: roleLabels[member.role] ?? member.role,
          organizationId: member.organizationId,
          organizationName:
            this.config.organizations.find((org) => org.id === member.organizationId)
              ?.name ?? null,
          isPrimary: true,
          isPartner: false,
        });
      }
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.care_team.view',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      organizationName:
        this.config.organizations.find((org) => org.id === patient.organizationId)
          ?.name ??
        this.config.organizations.find((org) => org.id === patient.residentOrgId)
          ?.name ??
        null,
      members,
      primary: members.find((member) => member.isPrimary) ?? null,
    };
  }

  async clinicianMessages(user: AuthUser) {
    const patient = await this.patientFor(user);
    const notifications = await this.store.listNotifications(user.userId, 100);
    const items = notifications
      .filter(
        (item) =>
          item.patientId === patient.id &&
          ['医护消息', '我的回复（医护）'].includes(item.title),
      )
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    const latestInbound = [...items]
      .reverse()
      .find((item) => item.title === '医护消息');
    const clinicianId = latestInbound?.link?.startsWith('clinician:')
      ? latestInbound.link.slice('clinician:'.length)
      : undefined;
    const clinician = clinicianId
      ? await this.store.findUserById(clinicianId)
      : undefined;
    return {
      available: Boolean(clinicianId),
      clinicianName: clinician?.name ?? (clinicianId ? '医护团队' : null),
      messages: items.map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        createdAt: item.createdAt,
        direction: item.title === '我的回复（医护）' ? 'outbound' : 'inbound',
      })),
    };
  }

  async sendClinicianMessage(user: AuthUser, body: string) {
    const patient = await this.patientFor(user);
    const text = String(body ?? '').trim();
    if (text.length < 2) throw new BadRequestException('消息内容不能为空');
    if (text.length > 1000) {
      throw new BadRequestException('消息内容不能超过 1000 字');
    }
    const notifications = await this.store.listNotifications(user.userId, 100);
    const latest = notifications
      .filter(
        (item) =>
          item.patientId === patient.id &&
          item.title === '医护消息' &&
          item.link?.startsWith('clinician:'),
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )[0];
    if (!latest?.link) {
      throw new BadRequestException('当前没有可回复的医护消息');
    }
    const clinicianId = latest.link.slice('clinician:'.length);
    const clinician = await this.store.findUserById(clinicianId);
    if (!clinician || !['gp', 'specialist'].includes(clinician.role)) {
      throw new BadRequestException('发件医护不存在或已停用');
    }
    await this.store.addNotification({
      userId: clinicianId,
      title: '患者回复（医护）',
      body: text,
      patientId: patient.id,
      link: `/patients/${patient.id}`,
    });
    await this.store.addNotification({
      userId: user.userId,
      title: '我的回复（医护）',
      body: text,
      patientId: patient.id,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.message.reply_clinician',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: 'clinician_message',
    });
    return this.clinicianMessages(user);
  }

  private async patientFor(user: AuthUser): Promise<Patient> {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) {
      throw new NotFoundException('Patient profile not found');
    }
    return patient;
  }

  private validateValues(
    type: MeasurementType,
    values: Record<string, unknown>,
  ): string {
    const num = (key: string): number => {
      const value = Number(values[key]);
      if (!Number.isFinite(value)) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: `${key} must be a number`,
        });
      }
      return value;
    };

    if (type === 'blood_pressure') {
      const systolic = num('systolic');
      const diastolic = num('diastolic');
      if (systolic < 40 || systolic > 300) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'systolic must be 40-300',
        });
      }
      if (diastolic < 20 || diastolic > 200) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'diastolic must be 20-200',
        });
      }
      if (systolic <= diastolic) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'systolic must be greater than diastolic',
        });
      }
      return 'mmHg';
    }

    if (type === 'glucose') {
      const value = num('value');
      if (value < 0.5 || value > 50) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'glucose must be 0.5-50 mmol/L',
        });
      }
      return String(values.unit ?? 'mmol/L');
    }

    if (type === 'weight') {
      const value = num('weightKg');
      if (value < 2 || value > 500) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'weightKg must be 2-500',
        });
      }
      return 'kg';
    }

    if (type === 'spo2') {
      const value = num('spo2');
      if (value < 50 || value > 100) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'spo2 must be 50-100',
        });
      }
      return '%';
    }

    if (type === 'other') {
      const optionalNum = (
        key: string,
        min: number,
        max: number,
      ): number | undefined => {
        const raw = values[key];
        if (raw === undefined || raw === null || raw === '') return undefined;
        const value = Number(raw);
        if (!Number.isFinite(value) || value < min || value > max) {
          throw new BadRequestException({
            code: 'VALIDATION_FAILED',
            message: `${key} must be ${min}-${max}`,
          });
        }
        return value;
      };
      const lipidValues = [
        optionalNum('totalCholesterol', 1, 20),
        optionalNum('triglycerides', 0.1, 30),
        optionalNum('ldl', 0.1, 15),
        optionalNum('hdl', 0.1, 10),
      ];
      const uricAcid = optionalNum('uricAcid', 50, 1500);
      const hba1c = optionalNum('hba1c', 3, 20);
      const cPeptide = optionalNum('cPeptide', 0.01, 20);
      const otherResults = [
        ...lipidValues,
        hba1c,
        cPeptide,
      ];
      if (
        values.symptoms !== undefined &&
        !Array.isArray(values.symptoms)
      ) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'symptoms must be an array',
        });
      }
      const symptoms = Array.isArray(values.symptoms)
        ? values.symptoms
            .map((item) => String(item).trim())
            .filter(Boolean)
        : [];
      if (symptoms.length > 20 || symptoms.some((item) => item.length > 30)) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'too many or too long symptoms',
        });
      }
      const otherSymptom =
        typeof values.otherSymptom === 'string'
          ? values.otherSymptom.trim()
          : '';
      if (otherSymptom.length > 200) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'otherSymptom must be at most 200 chars',
        });
      }
      if (
        !otherResults.some((value) => value !== undefined) &&
        uricAcid === undefined &&
        symptoms.length === 0 &&
        !otherSymptom
      ) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'At least one result or symptom is required',
        });
      }
      return '';
    }

    return '';
  }

  private primaryValue(measurement: Measurement): number {
    if (measurement.type === 'blood_pressure') {
      return Number(measurement.values.systolic);
    }
    if (measurement.type === 'glucose') {
      const value = Number(measurement.values.value);
      if (Number.isFinite(value) && value > 0) return value;
      const legacy = Number(
        measurement.values.glucoseMmol ?? measurement.values.glucose,
      );
      return Number.isFinite(legacy) ? legacy : value;
    }
    if (measurement.type === 'weight') {
      return Number(measurement.values.weightKg);
    }
    if (measurement.type === 'spo2') {
      return Number(measurement.values.spo2);
    }
    return NaN;
  }

  private targetRate(metric: MeasurementType, values: number[]): number | null {
    if (values.length === 0) return null;
    if (metric === 'blood_pressure') {
      return values.filter((v) => v < 130).length / values.length;
    }
    if (metric === 'glucose') {
      return values.filter((v) => v >= 3.9 && v <= 10).length / values.length;
    }
    if (metric === 'spo2') {
      return values.filter((v) => v >= 95).length / values.length;
    }
    return null;
  }
}


