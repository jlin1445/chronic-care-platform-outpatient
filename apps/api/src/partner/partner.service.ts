import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';


export type PartnerServiceCategory = 'follow_up' | 'education' | 'psych';

/** Classify partner work without inferring a diagnosis. */
export function classifyPartnerServiceCategory(text: unknown): PartnerServiceCategory {
  const value = String(text ?? '');
  if (/心理|情绪|焦虑|抑郁|压力|睡眠|关怀|陪伴|精神|PHQ|GAD|自伤|孤独/i.test(value)) {
    return 'psych';
  }
  if (/教育|宣教|知识|饮食|营养|运动|用药|生活方式|戒烟|限盐/i.test(value)) {
    return 'education';
  }
  return 'follow_up';
}

import { buildPartnerFollowUpGuide } from './partner-follow-up-guide';
import { CgmAgentService } from './cgm-agent.service';
import { AuthUser } from '../common/auth.types';
import { hashPassword } from '../common/password.util';
import { isCareAccessActive } from '../common/care-access';
import { bmiFor } from '../patient/baseline.util';
import {
  CreatePartnerEngagementDto,
  CreatePartnerEscalationDto,
  CreatePartnerMemberDto,
  CreatePartnerOrganizationDto,
  CreateServiceAssignmentDto,
  SetPartnerOrganizationStatusDto,
  SetServiceAssignmentStatusDto,
} from './partner.dto';

@Injectable()
export class PartnerService {
  constructor(
    private readonly store: StoreService,
    private readonly cgmAgent: CgmAgentService,
  ) {}

  cgmStatus() {
    return this.cgmAgent.status();
  }

  async cgmDraft(
    partnerOrgId: string,
    patientId: string,
    memberId: string | undefined,
    body: { filename?: string; contentBase64?: string; unit?: string },
  ) {
    const profile = await this.patientProfile(
      partnerOrgId,
      patientId,
      memberId,
    );
    return this.cgmAgent.draft(
      {
        id: profile.patientId,
        name: profile.name,
        sex: profile.sex ?? undefined,
        age: profile.age,
        metrics: {
          heightCm: profile.heightCm,
          weightKg: profile.weightKg,
          bmi: profile.bmi,
          waistCm: profile.waistCm,
        },
        conditions: profile.diseases.map((id) => ({ id })),
        lifestyle: {
          smokingStatus: profile.smokingStatus,
          alcoholUse: profile.alcoholUse,
          characteristics: profile.characteristics,
        },
      },
      {
        filename: String(body.filename ?? 'cgm.csv'),
        contentBase64: String(body.contentBase64 ?? ''),
        unit: body.unit,
      },
    );
  }

  cgmSubmit(reportId: string, comment?: string) {
    return this.cgmAgent.submit(reportId, comment);
  }

  cgmReport(reportId: string) {
    return this.cgmAgent.getReport(reportId);
  }

  async createOrganization(user: AuthUser, dto: CreatePartnerOrganizationDto) {
    const apiKey = this.newApiKey();
    const organization = await this.store.createPartnerOrganization({
      name: dto.name.trim(),
      apiKeyHash: createHash('sha256').update(apiKey).digest('hex'),
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.organization.create',
      resourceType: 'partner_organization',
      purpose: 'admin',
      result: 'success',
    });
    return {
      organization: {
        id: organization.id,
        name: organization.name,
        status: organization.status,
        createdAt: organization.createdAt,
      },
      apiKey,
    };
  }

  async createMember(
    user: AuthUser,
    partnerOrgId: string,
    dto: CreatePartnerMemberDto,
  ) {
    const organization = await this.store.getPartnerOrganization(partnerOrgId);
    if (!organization) throw new NotFoundException('Partner organization not found');
    const member = await this.store.createPartnerMember({
      partnerOrgId,
      name: dto.name.trim(),
      phone: dto.phone,
      partnerRole: dto.partnerRole,
    });
    await this.store.setUserPassword(member.id, hashPassword(dto.password));
    await this.store.addAudit({
      tenantId: organization.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.member.create',
      resourceType: 'partner_member',
      purpose: 'admin',
      result: 'success',
    });
    return this.memberView(member);
  }

  async createMemberResetCode(
    user: AuthUser,
    partnerOrgId: string,
    memberId: string,
  ) {
    const members = await this.store.listPartnerMembers(partnerOrgId);
    const target = members.find((item) => item.id === memberId);
    if (!target) throw new NotFoundException('Partner member not found');
    const code = String(randomInt(10000000, 100000000));
    const expiresAt = new Date(Date.now() + 30 * 60_000);
    await this.store.setPasswordReset(
      memberId,
      createHash('sha256').update(code).digest('hex'),
      expiresAt.toISOString(),
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.member.password_reset_code',
      resourceType: 'partner_member',
      purpose: 'admin',
      result: 'success',
    });
    return { code, expiresAt: expiresAt.toISOString() };
  }

  async setMemberPassword(
    user: AuthUser,
    partnerOrgId: string,
    memberId: string,
    password: string,
  ) {
    const member = await this.store.listPartnerMembers(partnerOrgId);
    const target = member.find((item) => item.id === memberId);
    if (!target) throw new NotFoundException('Partner member not found');
    await this.store.setUserPassword(memberId, hashPassword(password));
    await this.store.bumpTokenVersion(memberId);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.member.password',
      resourceType: 'partner_member',
      purpose: 'admin',
      result: 'success',
    });
    return { id: memberId, passwordSet: true };
  }

  async setMemberStatus(
    user: AuthUser,
    partnerOrgId: string,
    memberId: string,
    status: 'active' | 'disabled',
  ) {
    const member = await this.store.updatePartnerMemberStatus(
      partnerOrgId,
      memberId,
      status,
    );
    if (!member) throw new NotFoundException('Partner member not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.member.status',
      resourceType: 'partner_member',
      purpose: 'admin',
      result: 'success',
    });
    return this.memberView(member);
  }

  async members(partnerOrgId: string) {
    const organization = await this.store.getPartnerOrganization(partnerOrgId);
    if (!organization) throw new NotFoundException('Partner organization not found');
    const members = await this.store.listPartnerMembers(partnerOrgId);
    return members.map((member) => this.memberView(member));
  }

  private memberView(member: {
    id: string;
    name: string;
    phone: string;
    partnerRole?: string;
    status?: 'active' | 'disabled';
  }) {
    return {
      id: member.id,
      name: member.name,
      phone: member.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      role: member.partnerRole ?? 'health_manager',
      status: member.status ?? 'active',
    };
  }

  async organizations() {
    const organizations = await this.store.listPartnerOrganizations();
    return organizations.map((org) => ({
      id: org.id,
      name: org.name,
      status: org.status,
      createdAt: org.createdAt,
    }));
  }

  async rotateKey(user: AuthUser, id: string) {
    const apiKey = this.newApiKey();
    const organization = await this.store.rotatePartnerOrganizationApiKey(
      id,
      createHash('sha256').update(apiKey).digest('hex'),
    );
    if (!organization) {
      throw new NotFoundException('Partner organization not found');
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.organization.rotate_key',
      resourceType: 'partner_organization',
      purpose: 'admin',
      result: 'success',
    });
    return {
      organization: {
        id: organization.id,
        name: organization.name,
        status: organization.status,
      },
      apiKey,
    };
  }

  async setOrganizationStatus(
    user: AuthUser,
    id: string,
    dto: SetPartnerOrganizationStatusDto,
  ) {
    const organization = await this.store.updatePartnerOrganizationStatus(
      id,
      dto.status,
    );
    if (!organization) {
      throw new NotFoundException('Partner organization not found');
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.organization.status',
      resourceType: 'partner_organization',
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: organization.id,
      name: organization.name,
      status: organization.status,
    };
  }

  async setAssignmentStatus(
    user: AuthUser,
    id: string,
    dto: SetServiceAssignmentStatusDto,
  ) {
    const assignment = await this.store.updateServiceAssignmentStatus(
      id,
      dto.status,
    );
    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }
    await this.notifyAssignmentStatus(assignment);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.assignment.status',
      resourceType: 'service_assignment',
      patientId: assignment.patientId,
      purpose: 'admin',
      result: 'success',
    });
    return assignment;
  }

  async authenticate(apiKey: string) {
    if (!apiKey) throw new UnauthorizedException('Missing partner API key');
    const hash = createHash('sha256').update(apiKey).digest('hex');
    const organization =
      await this.store.findPartnerOrganizationByApiKeyHash(hash);
    if (!organization) {
      throw new UnauthorizedException('Invalid partner API key');
    }
    return organization;
  }

  async createAssignment(user: AuthUser, dto: CreateServiceAssignmentDto) {
    const patient = await this.store.getPatient(dto.patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const partner = await this.store.getPartnerOrganization(dto.partnerOrgId);
    if (!partner) throw new NotFoundException('Partner organization not found');
    if (dto.memberId) {
      const members = await this.store.listPartnerMembers(partner.id);
      if (!members.some((member) => member.id === dto.memberId)) {
        throw new NotFoundException('Partner member not found');
      }
    }
    const assignment = await this.store.createServiceAssignment({
      patientId: patient.id,
      partnerOrgId: partner.id,
      memberId: dto.memberId,
      scopes: dto.scopes,
      startsAt: dto.startsAt ?? new Date().toISOString(),
      endsAt: dto.endsAt,
      createdBy: user.userId,
    });
    if (assignment.memberId) {
      await this.store.addNotification({
        userId: assignment.memberId,
        title: '新的服务对象',
        body: `${assignment.patientName ?? assignment.patientId} 已分配给本人`,
        patientId: assignment.patientId,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.assignment.create',
      resourceType: 'service_assignment',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
    });
    return assignment;
  }

  private async partnerProfileConsent(patientId: string) {
    const now = Date.now();
    const consents = await this.store.listConsents(patientId);
    return consents.find(
      (item) =>
        item.purpose === 'partner_service' &&
        !item.revokedAt &&
        (!item.expiresAt || new Date(item.expiresAt).getTime() >= now) &&
        ((item.dataScopes ?? []).includes('profile') ||
          (item.dataScopes ?? []).includes('all')),
    );
  }

  private async partnerHealthDataConsent(patientId: string) {
    const now = Date.now();
    const consents = await this.store.listConsents(patientId);
    return consents.find(
      (item) =>
        item.purpose === 'partner_service' &&
        !item.revokedAt &&
        (!item.expiresAt || new Date(item.expiresAt).getTime() >= now) &&
        ((item.dataScopes ?? []).includes('vitals') ||
          (item.dataScopes ?? []).includes('all')),
    );
  }

  private async partnerContactConsent(patientId: string) {
    const consent = await this.partnerProfileConsent(patientId);
    if (!consent) return false;
    return (
      (consent.dataScopes ?? []).includes('contact') ||
      (consent.dataScopes ?? []).includes('all')
    );
  }

  async patientProfile(
    partnerOrgId: string,
    patientId: string,
    memberId?: string,
  ) {
    await this.requireAssignment(
      partnerOrgId,
      patientId,
      undefined,
      memberId,
    );
    if (!(await this.partnerProfileConsent(patientId))) {
      throw new ForbiddenException('患者尚未授权共享基础信息');
    }
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const baseline = await this.store.getBaseline(patientId);
    const contactAllowed = await this.partnerContactConsent(patientId);
    const heightCm = baseline?.heightCm ?? null;
    const weightKg = baseline?.weightKg ?? null;
    const bmi =
      baseline?.bmi ??
      (heightCm && weightKg
        ? Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10
        : null);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.profile.view',
      resourceType: 'patient_profile',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    return {
      patientId,
      name: patient.name,
      sex: baseline?.sex ?? null,
      age: baseline?.age ?? null,
      contactPhone: contactAllowed ? baseline?.contactPhone ?? null : null,
      currentAddress: contactAllowed ? baseline?.currentAddress ?? null : null,
      heightCm,
      weightKg,
      bmi,
      waistCm: baseline?.waistCm ?? null,
      smokingStatus: baseline?.smokingStatus ?? null,
      alcoholUse: baseline?.alcoholUse ?? null,
      allergies: baseline?.allergies ?? [],
      familyHistory: baseline?.familyHistory ?? [],
      characteristics: baseline?.characteristics ?? [],
      diseases: patient.diseases,
      managementCategories: baseline?.managementCategories ?? [],
      consentAt:
        (await this.partnerProfileConsent(patientId))?.grantedAt ?? null,
    };
  }

  async partnerHealthTrends(
    partnerOrgId: string,
    patientId: string,
    memberId?: string,
  ) {
    await this.requireAssignment(
      partnerOrgId,
      patientId,
      undefined,
      memberId,
    );
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const consent = await this.partnerHealthDataConsent(patientId);
    if (!consent) {
      return {
        consent: false,
        patientId,
        windowDays: 90,
        generatedAt: new Date().toISOString(),
        bloodPressure: [],
        glucose: [],
        weight: [],
      };
    }
    const baseline = await this.store.getBaseline(patientId);
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const rows = (await this.store.listMeasurements(patientId))
      .filter((item) => new Date(item.measuredAt).getTime() >= cutoff)
      .sort(
        (a, b) =>
          new Date(a.measuredAt).getTime() -
          new Date(b.measuredAt).getTime(),
      );
    const bloodPressure = rows
      .filter((item) => item.type === 'blood_pressure')
      .map((item) => ({
        id: item.id,
        at: item.measuredAt,
        systolic: Number(item.values.systolic),
        diastolic: Number(item.values.diastolic),
        pulse: Number.isFinite(Number(item.values.pulse))
          ? Number(item.values.pulse)
          : undefined,
        medicationState: item.context?.bpMedicationState,
        setting: item.context?.bpSetting,
      }))
      .filter(
        (item) =>
          Number.isFinite(item.systolic) && Number.isFinite(item.diastolic),
      )
      .slice(-60);
    const glucose = rows
      .filter((item) => item.type === 'glucose')
      .map((item) => ({
        id: item.id,
        at: item.measuredAt,
        value: Number(item.values.value ?? item.values.glucose),
        timing: item.context?.glucoseTiming,
      }))
      .filter((item) => Number.isFinite(item.value))
      .slice(-60);
    const weight = rows
      .filter((item) => item.type === 'weight')
      .map((item) => {
        const weightKg = Number(item.values.weightKg);
        return {
          id: item.id,
          at: item.measuredAt,
          weightKg,
          bmi: bmiFor(baseline?.heightCm, weightKg),
        };
      })
      .filter((item) => Number.isFinite(item.weightKg))
      .slice(-60);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.health_trends.view',
      resourceType: 'patient_health_trends',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    return {
      consent: true,
      patientId,
      windowDays: 90,
      generatedAt: new Date().toISOString(),
      bloodPressure,
      glucose,
      weight,
    };
  }

  private async maskAssignmentPatient<T extends {
    patientId: string;
    patientName?: string;
  }>(assignment: T): Promise<T & { consentActive: boolean }> {
    const consentActive = await this.store.hasConsent(
      assignment.patientId,
      'partner_service',
    );
    const profileConsent = await this.partnerProfileConsent(assignment.patientId);
    return {
      ...assignment,
      patientName: profileConsent ? assignment.patientName : '待授权患者',
      consentActive,
      profileConsentActive: Boolean(profileConsent),
    };
  }

  async assignments(partnerOrgId?: string) {
    const assignments = await this.store.listServiceAssignments(partnerOrgId);
    return Promise.all(
      assignments.map((assignment) => this.maskAssignmentPatient(assignment)),
    );
  }

  async orgRequests(partnerOrgId: string) {
    const requests = await this.store.listPartnerServiceRequests({
      partnerOrgId,
    });
    return Promise.all(
      requests.map(async (request) => {
        const consentActive = await this.store.hasConsent(
          request.patientId,
          'partner_service',
        );
        const profileConsent = await this.partnerProfileConsent(request.patientId);
        return {
          ...request,
          patientName: profileConsent ? request.patientName : '待授权患者',
          consentActive,
          profileConsentActive: Boolean(profileConsent),
        };
      }),
    );
  }

  async acceptOrgRequest(
    user: AuthUser,
    partnerOrgId: string,
    requestId: string,
    memberId: string,
  ) {
    const requests = await this.store.listPartnerServiceRequests({
      partnerOrgId,
    });
    const request = requests.find((item) => item.id === requestId);
    if (!request) throw new NotFoundException('Partner service request not found');
    if (request.status === 'accepted' && request.assignmentId) {
      const existing = (await this.store.listServiceAssignments(partnerOrgId)).find(
        (item) => item.id === request.assignmentId,
      );
      if (existing?.memberId === memberId) {
        return { request, assignment: existing, idempotent: true };
      }
      throw new BadRequestException('该服务申请已被其他成员接单');
    }
    if (request.status !== 'pending') {
      throw new BadRequestException('Partner service request is not pending');
    }
    const members = await this.store.listPartnerMembers(partnerOrgId);
    if (!members.some((member) => member.id === memberId)) {
      throw new NotFoundException('Partner member not found');
    }
    const assignment = await this.store.createServiceAssignment({
      patientId: request.patientId,
      partnerOrgId,
      memberId,
      scopes: request.scopes,
      startsAt: new Date().toISOString(),
      createdBy: user.userId,
    });
    const accepted = await this.store.acceptPartnerServiceRequest(requestId, {
      acceptedBy: user.userId,
      assignmentId: assignment.id,
    });
    const acceptedMember = memberId
      ? await this.store.findUserById(memberId)
      : undefined;
    if (await this.store.findUserById(request.requestedBy)) {
      await this.store.addNotification({
        userId: request.requestedBy,
        title: '合作方已接单',
        body: `${request.patientName ?? request.patientId} 的合作方服务已由 ${acceptedMember?.name ?? '合作方'} 接单，请在医护端确认合作。`,
        patientId: request.patientId,
        link: `/patients/${request.patientId}`,
      });
    }
    await this.store.addNotification({
      userId: memberId,
      title: '新的服务对象',
      body: `${request.patientName ?? request.patientId} 已分配给本人`,
      patientId: request.patientId,
    });
    await this.store.addAudit({
      tenantId: request.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.request.accept',
      resourceType: 'partner_service_request',
      patientId: request.patientId,
      purpose: 'care',
      result: 'success',
    });
    return { request: accepted, assignment };
  }

  async rejectOrgRequest(
    user: AuthUser,
    partnerOrgId: string,
    requestId: string,
    reason: string,
  ) {
    const requests = await this.store.listPartnerServiceRequests({
      partnerOrgId,
    });
    const request = requests.find((item) => item.id === requestId);
    if (!request) throw new NotFoundException('Partner service request not found');
    if (request.status !== 'pending') {
      throw new BadRequestException('Partner service request is not pending');
    }
    const rejected = await this.store.updatePartnerServiceRequestStatus(
      requestId,
      { status: 'rejected', actorId: user.userId, reason },
    );
    if (await this.store.findUserById(request.requestedBy)) {
      await this.store.addNotification({
        userId: request.requestedBy,
        title: '合作方拒绝了服务申请',
        body: `${request.patientName ?? request.patientId}：${reason}`,
        patientId: request.patientId,
        link: `/patients/${request.patientId}`,
      });
    }
    await this.store.addAudit({
      tenantId: request.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.request.reject',
      resourceType: 'partner_service_request',
      patientId: request.patientId,
      purpose: 'care',
      result: 'success',
    });
    return rejected;
  }

  async setOrgAssignmentStatus(
    user: AuthUser,
    partnerOrgId: string,
    assignmentId: string,
    status: string,
  ) {
    const assignments = await this.store.listServiceAssignments(partnerOrgId);
    if (!assignments.some((item) => item.id === assignmentId)) {
      throw new NotFoundException('Assignment not found');
    }
    const assignment = await this.store.updateServiceAssignmentStatus(
      assignmentId,
      status,
    );
    if (!assignment) throw new NotFoundException('Assignment not found');
    await this.notifyAssignmentStatus(assignment);
    await this.store.addAudit({
      tenantId: assignment.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.assignment.status',
      resourceType: 'service_assignment',
      patientId: assignment.patientId,
      purpose: 'admin',
      result: 'success',
    });
    return assignment;
  }

  async monthlyReport(
    partnerOrgId: string,
    month?: string,
    memberId?: string,
  ) {
    const organization = await this.store.getPartnerOrganization(partnerOrgId);
    if (!organization) throw new NotFoundException('Partner organization not found');
    const report = await this.buildMonthlyReport(organization, month, memberId);
    await this.store.addAudit({
      tenantId: organization.tenantId,
      actorId: `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.report.view',
      resourceType: 'partner_report',
      purpose: 'admin',
      result: 'success',
    });
    return report;
  }

  async monthlyReportCsv(
    partnerOrgId: string,
    month?: string,
    memberId?: string,
    actor?: AuthUser,
  ) {
    const organization = await this.store.getPartnerOrganization(partnerOrgId);
    if (!organization) throw new NotFoundException('Partner organization not found');
    const report = await this.buildMonthlyReport(organization, month, memberId);
    const engagements = await this.store.listPartnerEngagements(partnerOrgId);
    const escalations = await this.store.listPartnerEscalations({
      partnerOrgId,
    });
    const members = await this.store.listPartnerMembers(partnerOrgId);
    const memberNames = new Map(members.map((member) => [member.id, member.name]));
    const from = new Date(report.from).getTime();
    const to = new Date(report.to).getTime();
    const monthEngagements = engagements.filter((item) => {
      const time = new Date(item.createdAt).getTime();
      return time >= from && time < to;
    });
    const monthEscalations = escalations.filter((item) => {
      const time = new Date(item.createdAt).getTime();
      return time >= from && time < to;
    });
    const patientNames = new Map<string, string>();
    for (const patientId of new Set([
      ...monthEngagements.map((item) => item.patientId),
      ...monthEscalations.map((item) => item.patientId),
    ])) {
      const patient = await this.store.getPatient(patientId);
      patientNames.set(patientId, patient?.name ?? patientId);
    }
    const rows: string[][] = [
      ['服务月报', report.month, organization.name],
      [],
      ['机构汇总'],
      ['指标', '数值'],
      ['服务患者数', String(report.servicePatients)],
      ['在服务期患者数', String(report.assignedPatients)],
      ['生活方式覆盖患者数', String(report.lifestylePatients)],
      ['生活方式打卡次数', String(report.lifestyleCheckins)],
      ['服务记录总数', String(report.engagements.total)],
      ['电话', String(report.engagements.call)],
      ['消息', String(report.engagements.message)],
      ['教育', String(report.engagements.education)],
      ['完成', String(report.engagements.completed)],
      ['拒绝', String(report.engagements.declined)],
      ['无法联系', String(report.engagements.unableToContact)],
      ['下次跟进', String(report.engagements.nextFollowUps)],
      ['升级总数', String(report.escalations.total)],
      ['升级待处理', String(report.escalations.open)],
      ['升级已处理', String(report.escalations.closed)],
      ['未归属人员服务记录', String(report.unattributedEngagements)],
      [],
      ['人员拆分'],
      ['姓名', '角色', '服务次数', '服务患者数', '升级数'],
      ...report.members.map((member) => [
        member.name,
        member.role === 'admin' ? '机构管理员' : '健康管理师',
        String(member.engagements),
        String(member.servicePatients),
        String(member.escalations),
      ]),
      [],
      ['服务记录明细'],
      ['时间', '患者', '人员', '方式', '结果', '备注', '下次跟进'],
      ...monthEngagements.map((item) => [
        item.createdAt,
        patientNames.get(item.patientId) ?? item.patientId,
        item.memberId ? (memberNames.get(item.memberId) ?? '未知人员') : '未归属人员',
        item.type,
        item.outcome,
        item.note,
        item.nextAt ?? '',
      ]),
      [],
      ['升级明细'],
      ['时间', '患者', '人员', '原因', '紧急程度', '状态', '处理结果', '处理备注'],
      ...monthEscalations.map((item) => [
        item.createdAt,
        patientNames.get(item.patientId) ?? item.patientId,
        item.memberId ? (memberNames.get(item.memberId) ?? '未知人员') : '未归属人员',
        item.reason,
        item.urgency,
        item.status,
        item.resolution ?? '',
        item.resolutionNote ?? '',
      ]),
    ];
    await this.store.addAudit({
      tenantId: organization.tenantId,
      actorId: actor?.userId ?? `partner:${partnerOrgId}`,
      actorRole: actor?.role ?? 'health_manager',
      action: 'partner.monthly_report.export',
      resourceType: 'partner_report',
      purpose: 'admin',
      reason: JSON.stringify({
        format: 'csv',
        partnerOrgId,
        month: report.month,
        memberId: memberId ?? null,
        rows: monthEngagements.length + monthEscalations.length,
      }),
      result: 'success',
    });
    return `\uFEFF${rows.map((row) => row.map(this.csvCell).join(',')).join('\r\n')}`;
  }

  async adminMonthlyReportCsv(
    user: AuthUser,
    partnerOrgId: string | undefined,
    month?: string,
  ) {
    const organizations = await this.store.listPartnerOrganizations();
    const selected = partnerOrgId
      ? organizations.filter((org) => org.id === partnerOrgId)
      : organizations;
    if (partnerOrgId && !selected.length) {
      throw new NotFoundException('Partner organization not found');
    }
    const reports = await Promise.all(
      selected.map(async (org) => {
        const report = await this.buildMonthlyReport(org, month);
        return { org, report };
      }),
    );
    const rows: string[][] = [
      ['合作方服务月报'],
      ['月份', reports[0]?.report.month ?? this.monthKey(month)],
      [],
      ['合作方', '服务患者', '在服务患者', '服务记录', '完成', '升级', '已处理升级', '打卡次数'],
      ...reports.map(({ org, report }) => [
        org.name,
        String(report.servicePatients),
        String(report.assignedPatients),
        String(report.engagements.total),
        String(report.engagements.completed),
        String(report.escalations.total),
        String(report.escalations.closed),
        String(report.lifestyleCheckins),
      ]),
    ];
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'admin.partner_report.export',
      resourceType: 'partner_report',
      purpose: 'admin',
      reason: JSON.stringify({
        format: 'csv',
        partnerOrgId: partnerOrgId ?? null,
        month: reports[0]?.report.month ?? this.monthKey(month),
        organizations: selected.length,
      }),
      result: 'success',
    });
    return `\uFEFF${rows.map((row) => row.map(this.csvCell).join(',')).join('\r\n')}`;
  }

  private csvCell(value: string): string {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }

  async adminMonthlyReport(partnerOrgId: string | undefined, month?: string) {
    const organizations = await this.store.listPartnerOrganizations();
    const selected = partnerOrgId
      ? organizations.filter((org) => org.id === partnerOrgId)
      : organizations;
    if (partnerOrgId && !selected.length) {
      throw new NotFoundException('Partner organization not found');
    }
    const reports = await Promise.all(
      selected.map((org) => this.buildMonthlyReport(org, month)),
    );
    return {
      month: reports[0]?.month ?? this.monthKey(month),
      organizations: reports,
    };
  }

  private async buildMonthlyReport(
    organization: { id: string; name: string; tenantId: string },
    month?: string,
    memberId?: string,
  ) {
    const range = this.monthRange(month);
    const [engagements, escalations, assignments] = await Promise.all([
      this.store.listPartnerEngagements(organization.id),
      this.store.listPartnerEscalations({ partnerOrgId: organization.id }),
      this.store.listServiceAssignments(organization.id),
    ]);
    const inRange = (value: string) => {
      const time = new Date(value).getTime();
      return time >= range.from.getTime() && time < range.to.getTime();
    };
    const scopedEngagements = memberId
      ? engagements.filter((item) => item.memberId === memberId)
      : engagements;
    const scopedEscalations = memberId
      ? escalations.filter((item) => item.memberId === memberId)
      : escalations;
    const scopedAssignments = memberId
      ? assignments.filter((item) => item.memberId === memberId)
      : assignments;
    const monthEngagements = scopedEngagements.filter((item) =>
      inRange(item.createdAt),
    );
    const monthEscalations = scopedEscalations.filter((item) =>
      inRange(item.createdAt),
    );
    const patientIds = new Set(monthEngagements.map((item) => item.patientId));
    // Include historical assignments so a partner's monthly report still
    // reflects patients served earlier in the month after a later pause or
    // termination.
    const lifestylePatientIds = new Set(
      scopedAssignments.map((item) => item.patientId),
    );
    let lifestyleCheckins = 0;
    for (const patientId of lifestylePatientIds) {
      const records = await this.store.listLifestyleRecords(patientId, 200);
      lifestyleCheckins += records.filter((record) =>
        inRange(record.recordedAt),
      ).length;
    }
    const count = (items: Array<{ type?: string; outcome?: string }>, key: string) =>
      items.filter((item) => item[key as 'type' | 'outcome'] === key).length;
    const resolutions = ['contacted', 'follow_up', 'no_action'].reduce(
      (result, key) => {
        result[key] = monthEscalations.filter(
          (item) => item.resolution === key,
        ).length;
        return result;
      },
      {} as Record<string, number>,
    );
    const members = await this.store.listPartnerMembers(organization.id);
    const reportMembers = memberId
      ? members.filter((member) => member.id === memberId)
      : members;
    const memberReports = reportMembers.map((member) => {
      const memberEngagements = monthEngagements.filter(
        (item) => item.memberId === member.id,
      );
      return {
        id: member.id,
        name: member.name,
        role: member.partnerRole ?? 'health_manager',
        engagements: memberEngagements.length,
        servicePatients: new Set(
          memberEngagements.map((item) => item.patientId),
        ).size,
        escalations: monthEscalations.filter(
          (item) => item.memberId === member.id,
        ).length,
      };
    });
    return {
      month: range.month,
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      partnerOrgId: organization.id,
      partnerOrgName: organization.name,
      assignedPatients: scopedAssignments.filter(
        (item) => item.status === 'active',
      ).length,
      servicePatients: patientIds.size,
      lifestylePatients: lifestylePatientIds.size,
      lifestyleCheckins,
      engagements: {
        total: monthEngagements.length,
        call: count(monthEngagements, 'type'),
        message: count(monthEngagements, 'type'),
        education: count(monthEngagements, 'type'),
        completed: count(monthEngagements, 'outcome'),
        declined: count(monthEngagements, 'outcome'),
        unableToContact: count(monthEngagements, 'outcome'),
        nextFollowUps: monthEngagements.filter((item) => item.nextAt).length,
      },
      escalations: {
        total: monthEscalations.length,
        open: monthEscalations.filter((item) => item.status === 'open').length,
        closed: monthEscalations.filter((item) => item.status === 'closed').length,
        urgent: monthEscalations.filter((item) => item.urgency === 'urgent').length,
        routine: monthEscalations.filter((item) => item.urgency === 'routine').length,
        resolutions,
      },
      members: memberReports,
      unattributedEngagements: monthEngagements.filter(
        (item) => !item.memberId,
      ).length,
    };
  }

  private monthKey(month?: string): string {
    if (month && /^\d{4}-\d{2}$/.test(month)) return month;
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(now);
    const year = parts.find((part) => part.type === 'year')?.value;
    const monthPart = parts.find((part) => part.type === 'month')?.value;
    return `${year}-${monthPart}`;
  }

  private monthRange(month?: string) {
    const key = this.monthKey(month);
    const [year, monthNumber] = key.split('-').map(Number);
    const from = new Date(Date.UTC(year, monthNumber - 1, 1) - 8 * 3600_000);
    const to = new Date(Date.UTC(year, monthNumber, 1) - 8 * 3600_000);
    return { month: key, from, to };
  }

  async partnerServiceQuality(partnerOrgId: string, memberId?: string) {
    const tasks = await this.store.listPartnerFollowUpTasks({
      partnerOrgId,
      memberId,
    });
    const visible = tasks.filter((task) => task.patientVisible);
    const completed = visible.filter((task) => task.status === 'completed');
    const rated = completed.filter((task) => typeof task.patientRating === 'number');
    const lowRated = completed.filter(
      (task) => typeof task.patientRating === 'number' && task.patientRating <= 2,
    );
    const patientNames = new Map(
      await Promise.all(
        visible.map(async (task) => [
          task.patientId,
          (await this.store.getPatient(task.patientId))?.name ?? '患者',
        ] as const),
      ),
    );
    return {
      metrics: {
        scheduled: visible.length,
        confirmed: visible.filter((task) => task.patientResponse === 'confirmed').length,
        rescheduleRequests: visible.filter((task) => task.patientResponse === 'reschedule').length,
        declined: visible.filter((task) => task.patientResponse === 'declined').length,
        completed: completed.length,
        rated: rated.length,
        averageRating: rated.length
          ? Math.round(
              (rated.reduce((sum, task) => sum + (task.patientRating ?? 0), 0) /
                rated.length) *
                10,
            ) / 10
          : 0,
        lowRatings: lowRated.length,
        confirmationRate: visible.length
          ? Math.round(
              (visible.filter((task) => task.patientResponse === 'confirmed').length /
                visible.length) *
                100,
            )
          : 0,
        completionRate: visible.length
          ? Math.round((completed.length / visible.length) * 100)
          : 0,
      },
      recentFeedback: completed
        .filter((task) => task.patientRating)
        .sort(
          (a, b) =>
            new Date(b.ratedAt ?? b.completedAt ?? 0).getTime() -
            new Date(a.ratedAt ?? a.completedAt ?? 0).getTime(),
        )
        .slice(0, 10)
        .map((task) => ({
          id: task.id,
          patientName: patientNames.get(task.patientId),
          title: task.title,
          rating: task.patientRating,
          feedback: task.patientFeedback,
          ratedAt: task.ratedAt ?? task.completedAt,
        })),
    };
  }

  async partnerWorkbench(partnerOrgId: string, memberId?: string) {
    const dateKey = (date: Date) =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    const today = dateKey(new Date());
    const dayStart = new Date(`${today}T00:00:00+08:00`);
    const dayEnd = new Date(`${today}T23:59:59+08:00`);
    const weekEnd = new Date(dayStart.getTime() + 7 * 86_400_000);
    const assignments = (
      await this.store.listServiceAssignments(partnerOrgId)
    )
      .filter((item) => item.status === 'active')
      .filter((item) => !memberId || item.memberId === memberId);
    const tasks = (
      await this.store.listPartnerFollowUpTasks({
        partnerOrgId,
        memberId,
        statuses: ['pending', 'in_progress'],
      })
    ).filter((task) => task.dueAt);
    const suggestions = await this.store.listPartnerSuggestions({
      partnerOrgId,
      memberId,
      statuses: ['draft', 'changes_requested'],
    });
    const engagements = await this.store.listPartnerEngagements(partnerOrgId);
    const patientNames = new Map(
      await Promise.all(
        assignments.map(async (assignment) => [
          assignment.patientId,
          (await this.store.getPatient(assignment.patientId))?.name ??
            assignment.patientName ??
            '待授权患者',
        ] as const),
      ),
    );
    const classifyService = (text: string) =>
      classifyPartnerServiceCategory(text);
    const decorateTask = (task: (typeof tasks)[number]) => ({
      ...task,
      patientName: patientNames.get(task.patientId) ?? task.patientName,
      serviceCategory: classifyService(
        `${task.title ?? ''} ${task.note ?? ''} ${task.prescriptionTitle ?? ''}`,
      ),
    });
    const todayTasks = tasks
      .filter((task) => task.dueAt >= dayStart.toISOString() && task.dueAt <= dayEnd.toISOString())
      .map(decorateTask);
    const overdueTasks = tasks
      .filter((task) => task.dueAt < dayStart.toISOString())
      .map(decorateTask);
    const upcomingTasks = tasks
      .filter((task) => task.dueAt > dayEnd.toISOString() && task.dueAt <= weekEnd.toISOString())
      .map(decorateTask);
    const lastContact = new Map<string, string>();
    for (const engagement of engagements) {
      if (!lastContact.has(engagement.patientId)) {
        lastContact.set(engagement.patientId, engagement.createdAt);
      }
    }
    const scheduledByPatient = new Set(
      tasks
        .filter((task) => new Date(task.dueAt).getTime() >= Date.now())
        .map((task) => task.patientId),
    );
    const routine = assignments
      .map((assignment) => {
        const last = lastContact.get(assignment.patientId);
        const stale =
          !last || Date.now() - new Date(last).getTime() > 7 * 86_400_000;
        return {
          patientId: assignment.patientId,
          patientName: patientNames.get(assignment.patientId) ?? assignment.patientName,
          lastContactAt: last ?? null,
          daysSinceContact: last
            ? Math.floor((Date.now() - new Date(last).getTime()) / 86_400_000)
            : null,
          needsContact: stale && !scheduledByPatient.has(assignment.patientId),
          scheduledAt: tasks.find(
            (task) =>
              task.patientId === assignment.patientId &&
              new Date(task.dueAt).getTime() >= Date.now(),
          )?.dueAt ?? null,
        };
      })
      .filter((item) => item.needsContact);
    const timelineMap = new Map<string, { tasks: number; engagements: number }>();
    for (let index = 1; index <= 7; index += 1) {
      const key = dateKey(new Date(dayStart.getTime() + index * 86_400_000));
      timelineMap.set(key, { tasks: 0, engagements: 0 });
    }
    for (const task of upcomingTasks) {
      const key = dateKey(new Date(task.dueAt));
      const row = timelineMap.get(key);
      if (row) row.tasks += 1;
    }
    for (const engagement of engagements) {
      if (!engagement.nextAt) continue;
      const key = dateKey(new Date(engagement.nextAt));
      const row = timelineMap.get(key);
      if (row) row.engagements += 1;
    }
    return {
      date: today,
      counts: {
        patients: assignments.length,
        todayTasks: todayTasks.length,
        overdueTasks: overdueTasks.length,
        upcomingTasks: upcomingTasks.length,
        actionSuggestions: suggestions.length,
        routineContacts: routine.length,
      },
      todayTasks,
      overdueTasks,
      upcomingTasks,
      actionSuggestions: suggestions.map((item) => ({
        id: item.id,
        patientId: item.patientId,
        patientName: patientNames.get(item.patientId),
        title: item.title,
        status: item.status,
        serviceCategory: classifyService(
          `${item.title ?? ''} ${JSON.stringify(item.content ?? {})}`,
        ),
      })),
      routine,
      categories: (() => {
        const buckets: Record<
          'follow_up' | 'education' | 'psych' | 'care',
          { count: number; items: Array<Record<string, unknown>> }
        > = {
          follow_up: { count: 0, items: [] },
          education: { count: 0, items: [] },
          psych: { count: 0, items: [] },
          care: { count: 0, items: [] },
        };
        for (const task of [...overdueTasks, ...todayTasks, ...upcomingTasks]) {
          const bucket = buckets[task.serviceCategory as keyof typeof buckets];
          if (!bucket) continue;
          bucket.count += 1;
          if (bucket.items.length < 8) bucket.items.push(task);
        }
        for (const item of suggestions) {
          const category = classifyService(
            `${item.title ?? ''} ${JSON.stringify(item.content ?? {})}`,
          );
          const bucket = buckets[category];
          bucket.count += 1;
          if (bucket.items.length < 8) {
            bucket.items.push({
              id: item.id,
              patientId: item.patientId,
              patientName: patientNames.get(item.patientId),
              title: item.title,
              status: item.status,
              serviceCategory: category,
            });
          }
        }
        for (const item of routine) {
          buckets.care.count += 1;
          if (buckets.care.items.length < 8) {
            buckets.care.items.push({ ...item, serviceCategory: 'care' });
          }
        }
        return buckets;
      })(),
      timeline: Array.from(timelineMap.entries()).map(([date, value]) => ({
        date,
        ...value,
      })),
    };
  }

  async partnerAssignments(partnerOrgId: string, memberId?: string) {
    const assignments = (await this.store.listServiceAssignments(partnerOrgId))
      .filter((assignment) => assignment.status === 'active')
      .filter((assignment) => !memberId || assignment.memberId === memberId);
    return Promise.all(
      assignments.map((assignment) => this.maskAssignmentPatient(assignment)),
    );
  }

  private messageTitles = new Set([
    '健康管理师消息',
    '健康管理师消息（已发送）',
    '患者回复',
    '我的回复',
    '患者已读回执',
  ]);

  async patientMessages(
    partnerOrgId: string,
    patientId: string,
    memberId?: string,
  ) {
    const assignment = await this.requireAssignment(
      partnerOrgId,
      patientId,
      undefined,
      memberId,
    );
    if (!(await this.partnerProfileConsent(patientId))) {
      throw new ForbiddenException('患者尚未授权共享基础信息');
    }
    const owner = memberId ?? assignment.memberId ?? '';
    const patient = await this.store.getPatient(patientId);
    const notifications = await this.store.listNotifications(owner, 100);
    const profileConsent = await this.partnerProfileConsent(patientId);
    return {
      patientId,
      patientName: profileConsent ? patient?.name : '待授权患者',
      messages: notifications
        .filter(
          (item) =>
            item.patientId === patientId && this.messageTitles.has(item.title),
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
          direction: item.title.includes('已发送') ? 'outbound' : 'inbound',
          kind: item.title === '患者已读回执' ? 'receipt' : 'message',
        })),
    };
  }

  private clinicalMessageRisk(text: string): { label: string; emergency: boolean } | null {
    const rules: Array<{ label: string; emergency: boolean; pattern: RegExp }> = [
      {
        label: '症状或急症',
        emergency: true,
        pattern: /胸痛|胸闷|呼吸困难|气促|晕倒|意识|抽搐|呕血|黑便|血便|自杀|剧痛|高热|120|急救|急诊/,
      },
      {
        label: '用药调整',
        emergency: false,
        pattern: /停药|减药|加药|换药|调整.{0,4}(药|剂量)|剂量|副作用|药物反应|漏服.{0,6}(怎么办|处理)/,
      },
      {
        label: '检验或指标解读',
        emergency: false,
        pattern: /(血糖|血压|血脂|肌酐|eGFR|HbA1c|尿蛋白|化验|检验|报告).{0,8}(高|低|正常|异常|怎么办|严重|危险)/i,
      },
      {
        label: '诊断或治疗',
        emergency: false,
        pattern: /确诊|诊断|是不是.{0,6}病|怎么治|治疗方案|住院|手术/,
      },
    ];
    const rule = rules.find((item) => item.pattern.test(text));
    return rule ? { label: rule.label, emergency: rule.emergency } : null;
  }

  private async notifyClinicalQuestion(
    partnerOrgId: string,
    patientId: string,
    assignmentId: string,
    memberId: string | undefined,
    text: string,
    risk: { label: string; emergency: boolean },
    actor: AuthUser,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) return;
    await this.store.createPartnerEscalation({
      tenantId: patient.tenantId,
      patientId,
      partnerOrgId,
      assignmentId,
      memberId,
      reason: `临床问题：${risk.label}`,
      urgency: risk.emergency ? 'urgent' : 'routine',
      note: text,
      status: 'open',
    });
    const careAccess = (await this.store.listPatientCareAccess(patient.id)).filter(
      (item) =>
        isCareAccessActive(item) &&
        (item.dataScopes ?? []).some((scope) =>
          ['all', 'alerts', 'followups'].includes(scope),
        ),
    );
    const careUserIds = new Set(
      careAccess
        .map((item) => item.userId)
        .filter((userId): userId is string => Boolean(userId)),
    );
    const careOrgIds = new Set(
      [patient.organizationId, patient.residentOrgId].filter(
        (organizationId): organizationId is string => Boolean(organizationId),
      ),
    );
    for (const item of careAccess) {
      if (!item.userId) careOrgIds.add(item.organizationId);
    }
    const clinicians = (await this.store.listUsers()).filter(
      (item) =>
        (item.role === 'gp' || item.role === 'specialist') &&
        item.status !== 'disabled' &&
        (careUserIds.has(item.id) ||
          (item.organizationId ? careOrgIds.has(item.organizationId) : false)),
    );
    const title = risk.emergency
      ? '合作方报告紧急情况，请立即处理'
      : '合作方转交临床问题';
    for (const clinician of clinicians) {
      await this.store.addNotification({
        userId: clinician.id,
        title,
        body: `${risk.label}：${text}`.slice(0, 1000),
        patientId,
        link: `/patients/${patientId}`,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: actor.userId,
      actorRole: 'health_manager',
      action: 'partner.message.clinical_question',
      resourceType: 'patient',
      patientId,
      purpose: 'care',
      result: 'success',
      reason: risk.label,
    });
    void partnerOrgId;
    void memberId;
  }

  async sendPatientMessage(
    partnerOrgId: string,
    patientId: string,
    memberId: string | undefined,
    actor: AuthUser,
    body: string,
  ) {
    const assignment = await this.requireAssignment(
      partnerOrgId,
      patientId,
      undefined,
      memberId,
    );
    if (!(await this.partnerProfileConsent(patientId))) {
      throw new ForbiddenException('患者尚未授权共享基础信息');
    }
    const patient = await this.store.getPatient(patientId);
    if (!patient?.userId) throw new NotFoundException('Patient not found');
    const text = String(body ?? '').trim();
    if (!text) throw new BadRequestException('消息内容不能为空');
    if (text.length > 1000) {
      throw new BadRequestException('消息内容不能超过 1000 字');
    }
    const clinicalRisk = this.clinicalMessageRisk(text);
    if (clinicalRisk) {
      await this.notifyClinicalQuestion(
        partnerOrgId,
        patientId,
        assignment.id,
        memberId,
        text,
        clinicalRisk,
        actor,
      );
      throw new BadRequestException({
        code: 'CLINICAL_MESSAGE_BLOCKED',
        message:
          '该消息涉及症状、用药、检验或诊断，已转交医护处理，不能由合作方直接发送给患者。如为紧急情况，请立即拨打 120 并联系医护。',
      });
    }
    const owner = memberId ?? assignment.memberId ?? actor.userId;
    await this.store.addNotification({
      userId: patient.userId,
      title: '健康管理师消息',
      body: text,
      patientId,
      link: '/messages',
    });
    await this.store.addNotification({
      userId: owner,
      title: '健康管理师消息（已发送）',
      body: text,
      patientId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: 'partner.message.send',
      resourceType: 'patient',
      patientId,
      purpose: 'care',
      result: 'success',
      reason: 'partner_message',
    });
    return this.patientMessages(partnerOrgId, patientId, memberId);
  }

  private healthActionWeekKey(dateValue = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dateValue);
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

  private async notifyFamilyLowActions(
    patientId: string,
    patientName: string,
    completed: number,
    total: number,
  ) {
    const membership = await this.store.getFamilyMember(patientId);
    if (!membership) return;
    const members = await this.store.listFamilyMembers({
      familyId: membership.familyId,
    });
    for (const member of members) {
      if (member.patientId === patientId) continue;
      const familyPatient = await this.store.getPatient(member.patientId);
      if (!familyPatient?.userId) continue;
      await this.store.addNotification({
        userId: familyPatient.userId,
        title: '家人健康行动需要鼓励',
        body: `${patientName} 本周健康行动完成 ${completed}/${total} 项，可电话或当面鼓励，避免责备。`,
        patientId,
        link: '/family',
      });
    }
    const patient = await this.store.getPatient(patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '本周健康行动提醒',
        body: `本周完成 ${completed}/${total} 项，先选一个最容易做到的动作开始。`,
        patientId,
        link: '/health-actions',
      });
    }
  }

  async createHealthActionReminders(
    partnerOrgId: string,
    memberId: string | undefined,
    actor: AuthUser,
  ) {
    const weekKey = this.healthActionWeekKey();
    const assignments = (await this.store.listServiceAssignments(partnerOrgId)).filter(
      (item) =>
        item.status === 'active' &&
        (!item.endsAt || new Date(item.endsAt).getTime() >= Date.now()) &&
        (!memberId || item.memberId === memberId),
    );
    const existing = await this.store.listPartnerFollowUpTasks({
      partnerOrgId,
      statuses: ['pending', 'in_progress'],
    });
    const created: Array<{ patientId: string; title: string }> = [];
    let skipped = 0;
    for (const assignment of assignments.slice(0, 50)) {
      if (!(await this.store.hasConsent(assignment.patientId, 'partner_service'))) {
        skipped += 1;
        continue;
      }
      const patient = await this.store.getPatient(assignment.patientId);
      if (!patient) {
        skipped += 1;
        continue;
      }
      const baseline = await this.store.getBaseline(patient.id);
      const guide = buildPartnerFollowUpGuide({
        patientName: patient.name,
        diseases: patient.diseases,
        age: baseline?.age,
        sex: baseline?.sex,
        bmi: baseline?.bmi,
        smokingStatus: baseline?.smokingStatus,
        alcoholUse: baseline?.alcoholUse,
      });
      const total = guide.lifestyle.length;
      if (!total) {
        skipped += 1;
        continue;
      }
      const checkins = await this.store.listHealthActionCheckins(
        patient.id,
        weekKey,
      );
      const done = new Set(
        checkins.filter((item) => item.completed).map((item) => item.actionIndex),
      );
      const completed = guide.lifestyle.filter((_, index) =>
        done.has(index),
      ).length;
      if (completed / total >= 0.5) continue;
      if (
        existing.some(
          (task) =>
            task.patientId === patient.id &&
            task.source === 'health_action' &&
            task.note.includes(weekKey),
        )
      ) {
        skipped += 1;
        continue;
      }
      const dueAt = new Date(Date.now() + 86400000);
      dueAt.setUTCHours(2, 0, 0, 0);
      const incomplete = guide.lifestyle
        .filter((_, index) => !done.has(index))
        .map((item) => `${item.domain}：${item.action}`)
        .join('；');
      const task = await this.store.createPartnerFollowUpTask({
        tenantId: patient.tenantId,
        patientId: patient.id,
        partnerOrgId,
        assignmentId: assignment.id,
        memberId: assignment.memberId ?? actor.userId,
        source: 'health_action',
        title: `健康行动跟进：本周完成 ${completed}/${total}`,
        note: `本周 ${weekKey} 行动完成 ${completed}/${total} 项。未完成：${incomplete}。建议按知识库随访卡片沟通，不替代医护判断。`,
        channel: 'phone',
        patientVisible: true,
        dueAt: dueAt.toISOString(),
        createdBy: actor.userId,
      });
      created.push({ patientId: patient.id, title: task.title });
      await this.notifyFamilyLowActions(
        patient.id,
        patient.name,
        completed,
        total,
      );
      const previousWeek = this.healthActionWeekKey(
        new Date(Date.now() - 7 * 86400000),
      );
      const previousCheckins = await this.store.listHealthActionCheckins(
        patient.id,
        previousWeek,
      );
      const previousDone = new Set(
        previousCheckins
          .filter((item) => item.completed)
          .map((item) => item.actionIndex),
      );
      const previousCompleted = guide.lifestyle.filter((_, index) =>
        previousDone.has(index),
      ).length;
      if (
        previousCheckins.length > 0 &&
        previousCompleted / total < 0.5
      ) {
        const handovers = (await this.store.listPatientHandovers(patient.id))
          .filter((item) => item.status === 'accepted')
          .sort(
            (a, b) =>
              new Date(b.acceptedAt ?? b.createdAt).getTime() -
              new Date(a.acceptedAt ?? a.createdAt).getTime(),
          );
        const clinician = handovers[0]
          ? (await this.store.listUsers()).find(
              (item) => item.id === handovers[0].toUserId,
            )
          : undefined;
        if (clinician) {
          await this.store.addNotification({
            userId: clinician.id,
            title: '患者连续两周健康行动低完成',
            body: `${patient.name} 连续两周健康行动完成率低于 50%（本周 ${completed}/${total}），建议医护评估执行困难。`,
            patientId: patient.id,
            link: `/patients/${patient.id}`,
          });
          await this.store.addAudit({
            tenantId: patient.tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'partner.health_action.escalate_clinician',
            resourceType: 'patient',
            patientId: patient.id,
            purpose: 'care',
            result: 'success',
            reason: `${previousWeek}->${weekKey}`,
          });
        }
      }
      if (assignment.memberId) {
        await this.store.addNotification({
          userId: assignment.memberId,
          title: '健康行动随访提醒',
          body: `${patient.name} 本周行动完成 ${completed}/${total}，请安排跟进。`,
          patientId: patient.id,
        });
      }
      await this.store.addAudit({
        tenantId: patient.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: 'partner.health_action.reminder',
        resourceType: 'partner_follow_up_task',
        resourceId: task.id,
        patientId: patient.id,
        purpose: 'care',
        result: 'success',
        reason: weekKey,
      });
    }
    return { weekKey, created: created.length, skipped, items: created };
  }

  async partnerHealthActions(
    partnerOrgId: string,
    patientId: string,
    memberId?: string,
    weekKey?: string,
  ) {
    const profile = await this.patientProfile(
      partnerOrgId,
      patientId,
      memberId,
    );
    const guide = buildPartnerFollowUpGuide({
      patientName: profile.name,
      diseases: profile.diseases,
      age: profile.age,
      sex: profile.sex,
      bmi: profile.bmi,
      smokingStatus: profile.smokingStatus,
      alcoholUse: profile.alcoholUse,
    });
    const effectiveWeek = weekKey?.trim() || this.healthActionWeekKey();
    const checkins = await this.store.listHealthActionCheckins(
      patientId,
      effectiveWeek,
    );
    const completedIndexes = new Set(
      checkins.filter((item) => item.completed).map((item) => item.actionIndex),
    );
    return {
      weekKey: effectiveWeek,
      completedCount: guide.lifestyle.filter((_, index) =>
        completedIndexes.has(index),
      ).length,
      total: guide.lifestyle.length,
      items: guide.lifestyle.map((item, index) => ({
        index,
        ...item,
        completed: completedIndexes.has(index),
      })),
      updatedAt:
        checkins
          .map((item) => item.updatedAt)
          .sort()
          .at(-1) ?? null,
    };
  }

  async partnerFollowUpGuide(
    partnerOrgId: string,
    patientId: string,
    memberId?: string,
  ) {
    const profile = await this.patientProfile(
      partnerOrgId,
      patientId,
      memberId,
    );
    const guide = buildPartnerFollowUpGuide({
      patientName: profile.name,
      diseases: profile.diseases,
      age: profile.age,
      sex: profile.sex,
      bmi: profile.bmi,
      smokingStatus: profile.smokingStatus,
      alcoholUse: profile.alcoholUse,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: memberId ?? `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.follow_up_guide.view',
      resourceType: 'follow_up_guide',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    return { patientId, ...guide };
  }

  async partnerLifestyle(
    partnerOrgId: string,
    patientId: string,
    actor?: AuthUser,
    memberId?: string,
  ) {
    const assignment = await this.requireAssignment(
      partnerOrgId,
      patientId,
      'lifestyle',
      memberId,
    );
    const records = await this.store.listLifestyleRecords(patientId, 20);
    await this.store.addAudit({
      tenantId: assignment.tenantId,
      actorId: actor?.userId ?? `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.lifestyle.view',
      resourceType: 'lifestyle',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    const profileConsent = await this.partnerProfileConsent(patientId);
    return {
      patientId,
      patientName: profileConsent ? assignment.patientName : '待授权患者',
      scopes: assignment.scopes,
      latest: records[0] ?? null,
      records,
    };
  }

  async createEngagement(
    partnerOrgId: string,
    dto: CreatePartnerEngagementDto,
    actor?: AuthUser,
    memberId?: string,
  ) {
    const requiredScope = dto.type === 'education' ? 'education' : 'follow_up';
    const assignment = await this.requireAssignment(
      partnerOrgId,
      dto.patientId,
      requiredScope,
      memberId,
    );
    const engagement = await this.store.createPartnerEngagement({
      tenantId: assignment.tenantId,
      patientId: dto.patientId,
      partnerOrgId,
      assignmentId: assignment.id,
      memberId: actor?.userId,
      type: dto.type,
      outcome: dto.outcome,
      note: dto.note,
      nextAt: dto.nextAt,
    });
    await this.store.addAudit({
      tenantId: assignment.tenantId,
      actorId: actor?.userId ?? `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.engagement.create',
      resourceType: 'partner_engagement',
      patientId: dto.patientId,
      purpose: 'care',
      result: 'success',
    });
    return engagement;
  }

  async engagements(partnerOrgId: string, memberId?: string) {
    const engagements = await this.store.listPartnerEngagements(partnerOrgId);
    return memberId
      ? engagements.filter((item) => item.memberId === memberId)
      : engagements;
  }

  async createEscalation(
    partnerOrgId: string,
    dto: CreatePartnerEscalationDto,
    actor?: AuthUser,
    memberId?: string,
  ) {
    const assignment = await this.requireAssignment(
      partnerOrgId,
      dto.patientId,
      undefined,
      memberId,
    );
    const escalation = await this.store.createPartnerEscalation({
      tenantId: assignment.tenantId,
      patientId: dto.patientId,
      partnerOrgId,
      assignmentId: assignment.id,
      memberId: actor?.userId,
      reason: dto.reason,
      urgency: dto.urgency,
      note: dto.note,
      status: 'open',
    });
    const patient = await this.store.getPatient(dto.patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const careAccess = (await this.store.listPatientCareAccess(patient.id)).filter(
      (item) =>
        isCareAccessActive(item) &&
        (item.dataScopes ?? []).some((scope) =>
          ['all', 'alerts', 'followups'].includes(scope),
        ),
    );
    const careUserIds = new Set(
      careAccess
        .map((item) => item.userId)
        .filter((userId): userId is string => Boolean(userId)),
    );
    const careOrgIds = new Set(
      [patient.organizationId, patient.residentOrgId].filter(
        (organizationId): organizationId is string =>
          Boolean(organizationId),
      ),
    );
    for (const item of careAccess) {
      if (!item.userId) careOrgIds.add(item.organizationId);
    }
    const clinicians = (await this.store.listUsers()).filter(
      (item) =>
        (item.role === 'gp' || item.role === 'specialist') &&
        item.status !== 'disabled' &&
        (careUserIds.has(item.id) ||
          (item.organizationId
            ? careOrgIds.has(item.organizationId)
            : false)),
    );
    for (const clinician of clinicians) {
      await this.store.addNotification({
        userId: clinician.id,
        title: '合作方升级医护',
        body: `${dto.reason}：${dto.note}`,
        patientId: dto.patientId,
        link: `/patients/${dto.patientId}`,
      });
    }
    await this.store.addAudit({
      tenantId: assignment.tenantId,
      actorId: actor?.userId ?? `partner:${partnerOrgId}`,
      actorRole: 'health_manager',
      action: 'partner.escalation.create',
      resourceType: 'partner_escalation',
      patientId: dto.patientId,
      purpose: 'care',
      result: 'success',
    });
    return escalation;
  }

  async escalations(partnerOrgId: string, memberId?: string) {
    const escalations = await this.store.listPartnerEscalations({
      partnerOrgId,
    });
    return memberId
      ? escalations.filter((item) => item.memberId === memberId)
      : escalations;
  }

  async terminateAssignment(user: AuthUser, id: string) {
    const assignment = await this.store.updateServiceAssignmentStatus(
      id,
      'terminated',
    );
    if (!assignment) throw new NotFoundException('Assignment not found');
    await this.notifyAssignmentStatus(assignment);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.assignment.terminate',
      resourceType: 'service_assignment',
      patientId: assignment.patientId,
      purpose: 'admin',
      result: 'success',
    });
    return assignment;
  }

  private async notifyAssignmentStatus(assignment: {
    memberId?: string;
    patientId: string;
    patientName?: string;
    status: string;
  }) {
    if (!assignment.memberId) return;
    const label =
      assignment.status === 'active'
        ? '恢复'
        : assignment.status === 'paused'
          ? '暂停'
          : '终止';
    await this.store.addNotification({
      userId: assignment.memberId,
      title: `服务分配已${label}`,
      body: `${assignment.patientName ?? assignment.patientId} 的服务分配状态已变更`,
      patientId: assignment.patientId,
    });
  }

  private newApiKey(): string {
    return `ccp_${randomBytes(24).toString('hex')}`;
  }

  async assertAssignment(
    partnerOrgId: string,
    patientId: string,
    scope?: string,
    memberId?: string,
  ) {
    return this.requireAssignment(partnerOrgId, patientId, scope, memberId);
  }

  private async requireAssignment(
    partnerOrgId: string,
    patientId: string,
    scope?: string,
    memberId?: string,
  ) {
    const now = Date.now();
    const assignments = (await this.store.listServiceAssignments(partnerOrgId))
      .filter(
        (item) =>
          item.patientId === patientId &&
          item.status === 'active' &&
          (!memberId || item.memberId === memberId) &&
          new Date(item.startsAt).getTime() <= now &&
          (!item.endsAt || new Date(item.endsAt).getTime() >= now),
      );
    if (!assignments.length) {
      throw new ForbiddenException('Patient is not assigned to this partner');
    }
    const assignment = scope
      ? assignments.find((item) => item.scopes.includes(scope))
      : assignments[0];
    if (!assignment) {
      throw new ForbiddenException(`${scope ?? 'service'} scope is not assigned`);
    }
    if (!(await this.store.hasConsent(patientId, 'partner_service'))) {
      throw new ForbiddenException('Patient partner_service consent is not active');
    }
    return assignment;
  }
}
