import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isCareAccessActive } from '../common/care-access';
import { isPrimaryClinicianFor } from '../common/handover-access';
import { AuthUser } from '../common/auth.types';
import { PartnerService } from '../partner/partner.service';
import { StoreService } from '../store/store.service';
import type { PartnerFollowUpTask, PartnerSuggestion } from '../store/store.types';
import { CompletePartnerFollowUpDto, PatientAppointmentResponseDto, RateServiceAppointmentDto, ServiceAttentionDto } from './partner-follow-up.dto';
import { CreatePartnerFollowUpTaskDto } from './create-partner-follow-up-task.dto';
import {
  CreatePartnerSuggestionDto,
  ReviewPartnerSuggestionDto,
  UpdatePartnerSuggestionDto,
} from './partner-suggestion.dto';

const RISK_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: '疑似药物调整', pattern: /停药|减药|加药|换药|调整.{0,4}(药|剂量)|剂量/ },
  { label: '疑似诊断结论', pattern: /确诊|诊断为|可以诊断|排除.{0,4}病/ },
  { label: '疑似检验解读', pattern: /(检验|化验|报告).{0,8}(正常|异常|没问题|不用管)/ },
  { label: '疑似替代就医', pattern: /不用(去|看)医院|不用复诊|无需就医|可以治愈|保证治好/ },
];

@Injectable()
export class PartnerSuggestionService {
  constructor(
    private readonly store: StoreService,
    private readonly partners: PartnerService,
  ) {}

  private memberScope(user: AuthUser) {
    return user.partnerRole === 'admin' ? undefined : user.userId;
  }

  private riskFlags(item: PartnerSuggestion) {
    const text = [
      item.title,
      String(item.content.goal ?? ''),
      String(item.content.advice ?? ''),
      String(item.content.precautions ?? ''),
    ].join(' ');
    return RISK_PATTERNS.filter((rule) => rule.pattern.test(text)).map(
      (rule) => rule.label,
    );
  }

  private buildContent(
    base: Record<string, unknown>,
    dto: {
      goal?: string;
      advice?: string;
      precautions?: string;
      domains?: Record<string, unknown>;
      screening?: Record<string, unknown>;
      reviewAt?: string;
    },
  ) {
    const content: Record<string, unknown> = {
      goal: dto.goal?.trim() ?? String(base.goal ?? ''),
      advice: dto.advice?.trim() ?? String(base.advice ?? ''),
      precautions:
        dto.precautions?.trim() ?? String(base.precautions ?? ''),
    };
    if (dto.domains !== undefined) {
      const baseDomains = (base.domains ?? {}) as Record<string, unknown>;
      content.domains = Object.fromEntries(
        Object.entries(dto.domains).map(([key, value]) => [
          key,
          {
            ...((baseDomains[key] ?? {}) as Record<string, unknown>),
            ...(value as Record<string, unknown>),
          },
        ]),
      );
    } else if (base.domains !== undefined) content.domains = base.domains;
    if (dto.screening !== undefined) {
      content.screening = dto.screening;
      content.screeningRisk = this.screeningRisk(dto.screening);
    } else if (base.screening !== undefined) {
      content.screening = base.screening;
      content.screeningRisk = base.screeningRisk ?? this.screeningRisk(
        base.screening as Record<string, unknown>,
      );
    }
    if (dto.reviewAt !== undefined) content.reviewAt = dto.reviewAt;
    else if (base.reviewAt !== undefined) content.reviewAt = base.reviewAt;
    return content;
  }

  private screeningRisk(screening: Record<string, unknown>) {
    const exercise = (screening.exercise ?? {}) as Record<string, unknown>;
    const sleep = (screening.sleep ?? {}) as Record<string, unknown>;
    const psych = (screening.psych ?? {}) as Record<string, unknown>;
    const yes = (value: unknown) => value === true || value === 'true';
    const score = (value: unknown) => {
      const number = Number(value ?? 0);
      return Number.isFinite(number) ? number : 0;
    };
    const flags: string[] = [];
    let exerciseRisk: 'low' | 'medium' | 'high' = 'low';
    if (
      [
        'chestPain',
        'dizziness',
        'heartFailure',
        'recentCardiac',
        'uncontrolledBp',
      ].some((key) => yes(exercise[key]))
    ) {
      exerciseRisk = 'high';
      flags.push('运动高风险：需医护评估');
    } else if (yes(exercise.jointFall)) {
      exerciseRisk = 'medium';
      flags.push('运动跌倒/关节风险');
    }
    let sleepRisk: 'low' | 'medium' | 'high' = 'low';
    if (yes(sleep.apnea) && yes(sleep.daytimeSleepiness)) {
      sleepRisk = 'high';
      flags.push('睡眠呼吸暂停高风险');
    } else if (
      ['snoring', 'apnea', 'daytimeSleepiness', 'insomnia'].some((key) =>
        yes(sleep[key]),
      )
    ) {
      sleepRisk = 'medium';
      flags.push('睡眠问题需评估');
    }
    let psychRisk: 'low' | 'medium' | 'high' = 'low';
    if (yes(psych.selfHarm) || score(psych.phq2) >= 3 || score(psych.gad2) >= 3) {
      psychRisk = 'high';
      flags.push('心理高风险：需医护评估');
    } else if (score(psych.phq2) >= 2 || score(psych.gad2) >= 2) {
      psychRisk = 'medium';
      flags.push('情绪筛查阳性');
    }
    const levels = [exerciseRisk, sleepRisk, psychRisk];
    const overall = levels.includes('high')
      ? 'high'
      : levels.includes('medium')
        ? 'medium'
        : 'low';
    return { exercise: exerciseRisk, sleep: sleepRisk, psych: psychRisk, overall, flags };
  }

  private validatePrescription(content: Record<string, unknown>) {
    if (!content.domains) return;
    const domains = content.domains as Record<string, unknown>;
    const keys = ['diet', 'exercise', 'sleep', 'psych'];
    const filled = keys.filter((key) => {
      const domain = (domains[key] ?? {}) as Record<string, unknown>;
      return ['goal', 'actions', 'advice'].some((field) =>
        String(domain[field] ?? '').trim(),
      );
    });
    if (!filled.length) {
      throw new BadRequestException('生活方式处方至少填写一个领域');
    }
    if (!String(content.reviewAt ?? '').trim()) {
      throw new BadRequestException('请填写复评日期');
    }
    const exercise = (domains.exercise ?? {}) as Record<string, unknown>;
    const screeningRisk = (content.screeningRisk ?? {}) as Record<string, unknown>;
    const intensity = String(exercise.intensity ?? '');
    if (
      screeningRisk.exercise === 'high' &&
      ['moderate', 'high'].includes(intensity)
    ) {
      throw new BadRequestException(
        '运动筛查为高风险，合作方只能填写低强度，需医护评估后再调整',
      );
    }
  }

  private async highRiskFlags(patientId: string) {
    const [patient, baseline] = await Promise.all([
      this.store.getPatient(patientId),
      this.store.getBaseline(patientId),
    ]);
    const flags: string[] = [];
    const diseases = patient?.diseases ?? [];
    if (diseases.includes('CKD') || diseases.includes('ckd')) {
      flags.push('慢性肾脏病');
    }
    if (diseases.includes('heart_failure')) flags.push('心力衰竭');
    if (diseases.includes('type_2_diabetes') && (baseline?.age ?? 0) >= 80) {
      flags.push('高龄糖尿病');
    }
    if ((baseline?.age ?? 0) >= 80) flags.push('80岁以上');
    if ((patient?.diseases ?? []).length >= 3) flags.push('多病共存');
    return flags;
  }

  private async decorate(item: PartnerSuggestion) {
    const [patient, organization, member, reviewer, highRiskReasons] = await Promise.all([
      this.store.getPatient(item.patientId),
      this.store.getPartnerOrganization(item.partnerOrgId),
      item.memberId ? this.store.findUserById(item.memberId) : undefined,
      item.reviewerId ? this.store.findUserById(item.reviewerId) : undefined,
      this.highRiskFlags(item.patientId),
    ]);
    return {
      ...item,
      patientName: patient?.name ?? item.patientId,
      partnerOrgName: organization?.name ?? item.partnerOrgId,
      memberName: member?.name,
      reviewerName: reviewer?.name,
      riskFlags: [
        ...this.riskFlags(item),
        ...(((item.content.screeningRisk as Record<string, unknown> | undefined)
          ?.flags as string[] | undefined) ?? []),
      ],
      screeningRisk: item.content.screeningRisk,
      highRisk:
        highRiskReasons.length > 0 ||
        (item.content.screeningRisk as Record<string, unknown> | undefined)
          ?.overall === 'high',
      highRiskReasons,
    };
  }

  async partnerList(user: AuthUser, patientId?: string) {
    if (!user.partnerOrgId) throw new ForbiddenException('未绑定合作方机构');
    const items = await this.store.listPartnerSuggestions({
      partnerOrgId: user.partnerOrgId,
      memberId: this.memberScope(user),
      patientId,
    });
    return Promise.all(items.map((item) => this.decorate(item)));
  }

  async partnerCreate(user: AuthUser, dto: CreatePartnerSuggestionDto) {
    if (!user.partnerOrgId) throw new ForbiddenException('未绑定合作方机构');
    const patientId = dto.patientId;
    if (!patientId) throw new BadRequestException('patientId 不能为空');
    const scope = dto.type === 'education' ? 'education' : 'lifestyle';
    const assignment = await this.partners.assertAssignment(
      user.partnerOrgId,
      patientId,
      scope,
      this.memberScope(user),
    );
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const item = await this.store.createPartnerSuggestion({
      tenantId: patient.tenantId,
      patientId,
      partnerOrgId: user.partnerOrgId,
      assignmentId: assignment.id,
      memberId: user.userId,
      type: dto.type,
      title: dto.title.trim(),
      content: this.buildContent({}, {
        goal: dto.goal,
        advice: dto.advice,
        precautions: dto.precautions,
        domains: dto.domains,
        screening: dto.screening,
        reviewAt: dto.reviewAt,
      }),
      sourceRefs: dto.sourceRefs ?? [],
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.suggestion.create',
      resourceType: 'partner_suggestion',
      resourceId: item.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return this.decorate(item);
  }

  private async ownDraft(user: AuthUser, id: string) {
    const item = await this.store.getPartnerSuggestion(id);
    if (!item || item.partnerOrgId !== user.partnerOrgId) {
      throw new NotFoundException('建议不存在');
    }
    if (this.memberScope(user) && item.memberId !== user.userId) {
      throw new ForbiddenException('只能修改自己提交的建议');
    }
    return item;
  }

  async partnerUpdate(
    user: AuthUser,
    id: string,
    dto: UpdatePartnerSuggestionDto,
  ) {
    const item = await this.ownDraft(user, id);
    if (!['draft', 'changes_requested'].includes(item.status)) {
      throw new BadRequestException('当前状态不能修改');
    }
    const updated = await this.store.updatePartnerSuggestion(id, {
      title: dto.title?.trim(),
      content:
        dto.title !== undefined ||
        dto.goal !== undefined ||
        dto.advice !== undefined ||
        dto.precautions !== undefined ||
        dto.domains !== undefined ||
        dto.screening !== undefined ||
        dto.reviewAt !== undefined
          ? this.buildContent(item.content, dto)
          : item.content,
      sourceRefs: dto.sourceRefs ?? item.sourceRefs,
    });
    return this.decorate(updated ?? item);
  }

  async partnerSubmit(user: AuthUser, id: string) {
    const item = await this.ownDraft(user, id);
    if (!['draft', 'changes_requested'].includes(item.status)) {
      throw new BadRequestException('当前状态不能提交');
    }
    if (!String(item.content.advice ?? '').trim()) {
      throw new BadRequestException('建议内容不能为空');
    }
    this.validatePrescription(item.content);
    const now = new Date().toISOString();
    const updated = await this.store.updatePartnerSuggestion(id, {
      status: 'submitted',
      submittedAt: now,
      version: item.version + 1,
    });
    await this.store.addAudit({
      tenantId: item.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.suggestion.submit',
      resourceType: 'partner_suggestion',
      resourceId: item.id,
      patientId: item.patientId,
      purpose: 'care',
      result: 'success',
    });
    return this.decorate(updated ?? item);
  }

  private async clinicianCanAccess(user: AuthUser, patientId: string) {
    if (await isPrimaryClinicianFor(this.store, user.userId, patientId)) {
      return true;
    }
    const access = await this.store.listPatientCareAccess(patientId);
    return access.some(
      (item) =>
        item.userId === user.userId && isCareAccessActive(item),
    );
  }

  async clinicianQueue(user: AuthUser) {
    const items = await this.store.listPartnerSuggestions({
      status: 'submitted',
    });
    const visible = [];
    for (const item of items) {
      if (await this.clinicianCanAccess(user, item.patientId)) {
        visible.push(await this.decorate(item));
      }
    }
    return visible;
  }

  async clinicianReview(
    user: AuthUser,
    id: string,
    dto: ReviewPartnerSuggestionDto,
  ) {
    const item = await this.store.getPartnerSuggestion(id);
    if (!item) throw new NotFoundException('建议不存在');
    if (!(await this.clinicianCanAccess(user, item.patientId))) {
      throw new NotFoundException('建议不存在');
    }
    if (item.status !== 'submitted') {
      throw new BadRequestException('该建议不在待审核状态');
    }
    if (dto.action !== 'approve' && !dto.reviewNote?.trim()) {
      throw new BadRequestException('请填写审核说明');
    }
    const existingRisk = item.content.screeningRisk as
      | Record<string, unknown>
      | undefined;
    if (
      dto.action === 'approve' &&
      existingRisk?.overall === 'high' &&
      !dto.screeningReviewed
    ) {
      throw new BadRequestException(
        '该处方筛查为高风险，请先核对运动/睡眠/心理风险再签名',
      );
    }
    const now = new Date().toISOString();
    if (dto.action === 'changes' || dto.action === 'reject') {
      const updated = await this.store.updatePartnerSuggestion(id, {
        status: dto.action === 'changes' ? 'changes_requested' : 'rejected',
        reviewerId: user.userId,
        reviewNote: dto.reviewNote?.trim() ?? '',
        signedAt: null,
        sentAt: null,
      });
      await this.notifyPartner(item, dto.action, dto.reviewNote ?? '');
      await this.store.addAudit({
        tenantId: item.tenantId,
        actorId: user.userId,
        actorRole: user.role,
        action: `clinician.partner_suggestion.${dto.action}`,
        resourceType: 'partner_suggestion',
        resourceId: item.id,
        patientId: item.patientId,
        purpose: 'care',
        result: 'success',
        reason: dto.reviewNote,
      });
      return this.decorate(updated ?? item);
    }
    const updated = await this.store.updatePartnerSuggestion(id, {
      status: 'signed',
      title: dto.title?.trim() || item.title,
      content: this.buildContent(item.content, {
        goal: dto.goal,
        advice: dto.advice,
        precautions: dto.precautions,
        domains: dto.domains,
        screening: dto.screening,
        reviewAt: dto.reviewAt,
      }),
      reviewerId: user.userId,
      reviewNote: dto.reviewNote?.trim() ?? '医护已审核',
      signedAt: now,
      sentAt: now,
    });
    await this.notifyPatient(item, updated ?? item);
    await this.notifyPartner(item, 'approve', dto.reviewNote ?? '');
    await this.scheduleLifestyleReview(item, updated ?? item, user);
    await this.store.addAudit({
      tenantId: item.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.partner_suggestion.sign',
      resourceType: 'partner_suggestion',
      resourceId: item.id,
      patientId: item.patientId,
      purpose: 'care',
      result: 'success',
      reason: dto.reviewNote,
    });
    return this.decorate(updated ?? item);
  }

  private async scheduleLifestyleReview(
    item: PartnerSuggestion,
    updated: PartnerSuggestion,
    user: AuthUser,
  ) {
    const domains = updated.content.domains as Record<string, unknown> | undefined;
    const reviewAt = String(updated.content.reviewAt ?? '').trim();
    if (!domains || !/^\d{4}-\d{2}-\d{2}$/.test(reviewAt)) return;
    const providerId = await this.store.getProviderProfileId(user.userId);
    if (!providerId) return;
    const patient = await this.store.getPatient(item.patientId);
    if (!patient) return;
    await this.store.addFollowUp({
      patientId: patient.id,
      type: 'phone',
      scheduledAt: new Date(`${reviewAt}T09:00:00+08:00`).toISOString(),
      channel: 'lifestyle_review',
      assessment: `生活方式处方复评：${updated.title}`,
      providerId,
      meta: { taskType: 'plan_follow_up', source: 'clinician', planId: item.id },
    });
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '生活方式处方复评已安排',
        body: `请于 ${reviewAt} 前反馈执行情况，医护将进行复评。`,
        patientId: patient.id,
        link: '/lifestyle-prescription',
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.lifestyle_prescription.schedule_review',
      resourceType: 'partner_suggestion',
      resourceId: item.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: reviewAt,
    });
  }

  private async notifyPatient(item: PartnerSuggestion, updated: PartnerSuggestion) {
    const patient = await this.store.getPatient(item.patientId);
    if (!patient?.userId) return;
    await this.store.addNotification({
      userId: patient.userId,
      title: '医护已确认健康建议',
      body: updated.title,
      patientId: item.patientId,
      link: '/partner-suggestions',
    });
  }

  private async notifyPartner(
    item: PartnerSuggestion,
    action: 'approve' | 'changes' | 'reject',
    note: string,
  ) {
    if (!item.memberId) return;
    const labels = {
      approve: '合作方建议已通过',
      changes: '合作方建议需修改',
      reject: '合作方建议被拒绝',
    };
    await this.store.addNotification({
      userId: item.memberId,
      title: labels[action],
      body: note || item.title,
      patientId: item.patientId,
    });
  }

  private async adherenceFor(item: PartnerSuggestion, windowDays = 28) {
    const records = (await this.store.listLifestyleRecords(item.patientId, 200))
      .filter(
        (record) =>
          record.domain === 'lifestyle_prescription' &&
          record.data.prescriptionId === item.id,
      );
    const since = Date.now() - windowDays * 86_400_000;
    const recent = records.filter(
      (record) => new Date(record.recordedAt).getTime() >= since,
    );
    const domains = ['diet', 'exercise', 'sleep', 'psych'];
    const summary: Record<
      string,
      { recordedDays: number; doneDays: number; rate: number }
    > = {};
    const doneDates = new Set<string>();
    const recordedDates = new Set<string>();
    for (const domain of domains) {
      const perDomain = recent.filter(
        (record) => String(record.data.domain ?? '') === domain,
      );
      const recorded = new Set(
        perDomain.map((record) => record.recordedAt.slice(0, 10)),
      );
      const done = new Set(
        perDomain
          .filter((record) => record.data.done === true)
          .map((record) => record.recordedAt.slice(0, 10)),
      );
      summary[domain] = {
        recordedDays: recorded.size,
        doneDays: done.size,
        rate: recorded.size ? Math.round((done.size / recorded.size) * 100) : 0,
      };
      for (const date of recorded) recordedDates.add(date);
      for (const date of done) doneDates.add(date);
    }
    const weeks: Array<{ done: number; recorded: number; label: string }> = [];
    for (let index = 3; index >= 0; index -= 1) {
      const start = new Date(Date.now() - (index + 1) * 7 * 86_400_000);
      const end = new Date(Date.now() - index * 7 * 86_400_000);
      const bucket = recent.filter((record) => {
        const time = new Date(record.recordedAt).getTime();
        return time >= start.getTime() && time < end.getTime();
      });
      weeks.push({
        label: `${index === 0 ? '本周' : `${index + 1}周前`}`,
        done: new Set(
          bucket
            .filter((record) => record.data.done === true)
            .map((record) => record.recordedAt.slice(0, 10)),
        ).size,
        recorded: new Set(
          bucket.map((record) => record.recordedAt.slice(0, 10)),
        ).size,
      });
    }
    return {
      windowDays,
      recordedDays: recordedDates.size,
      doneDays: doneDates.size,
      completionRate: recordedDates.size
        ? Math.round((doneDates.size / recordedDates.size) * 100)
        : 0,
      domains: summary,
      weeks,
    };
  }

  private async patientPrescription(user: AuthUser, id: string) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const item = await this.store.getPartnerSuggestion(id);
    if (!item || item.patientId !== patient.id || item.status !== 'signed') {
      throw new NotFoundException('处方不存在');
    }
    if (!item.content.domains) {
      throw new BadRequestException('该建议不是四领域生活方式处方');
    }
    return { patient, item };
  }

  async patientCheckin(
    user: AuthUser,
    id: string,
    dto: { domain: string; done: boolean; note?: string; recordedAt?: string },
  ) {
    const { patient, item } = await this.patientPrescription(user, id);
    const domain = String(dto.domain);
    if (!['diet', 'exercise', 'sleep', 'psych'].includes(domain)) {
      throw new BadRequestException('领域不合法');
    }
    const record = await this.store.addLifestyleRecord({
      patientId: patient.id,
      domain: 'lifestyle_prescription',
      data: {
        prescriptionId: item.id,
        domain,
        done: Boolean(dto.done),
        note: dto.note?.trim() ?? '',
      },
      recordedAt: dto.recordedAt ?? new Date().toISOString(),
      source: 'patient',
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.lifestyle_prescription.checkin',
      resourceType: 'partner_suggestion',
      resourceId: item.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: `${domain}:${dto.done ? 'done' : 'not_done'}`,
    });
    return record;
  }

  async patientCheckins(user: AuthUser, id: string) {
    const { patient, item } = await this.patientPrescription(user, id);
    const records = (await this.store.listLifestyleRecords(patient.id, 100))
      .filter(
        (record) =>
          record.domain === 'lifestyle_prescription' &&
          record.data.prescriptionId === item.id,
      )
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    const latest: Record<string, unknown> = {};
    for (const record of records) {
      const domain = String(record.data.domain ?? '');
      if (domain && !latest[domain]) latest[domain] = record;
    }
    return { latest, records };
  }

  async patientAdherence(user: AuthUser, id: string) {
    const { item } = await this.patientPrescription(user, id);
    return this.adherenceFor(item);
  }

  async clinicianAdherence(user: AuthUser) {
    const items = await this.store.listPartnerSuggestions({ status: 'signed' });
    const rows = [];
    for (const item of items) {
      if (!item.content.domains) continue;
      if (!(await this.clinicianCanAccess(user, item.patientId))) continue;
      const adherence = await this.adherenceFor(item);
      rows.push({
        id: item.id,
        patientId: item.patientId,
        patientName: (await this.store.getPatient(item.patientId))?.name,
        title: item.title,
        signedAt: item.signedAt,
        reviewAt: item.content.reviewAt,
        ...adherence,
      });
    }
    return rows.sort((a, b) => a.completionRate - b.completionRate);
  }

  private async decorateFollowUpTask(task: PartnerFollowUpTask) {
    const [patient, prescription, organization, member] = await Promise.all([
      this.store.getPatient(task.patientId),
      task.prescriptionId
        ? this.store.getPartnerSuggestion(task.prescriptionId)
        : undefined,
      this.store.getPartnerOrganization(task.partnerOrgId),
      task.memberId ? this.store.findUserById(task.memberId) : undefined,
    ]);
    return {
      ...task,
      patientName: patient?.name ?? task.patientId,
      prescriptionTitle: prescription?.title,
      partnerOrgName: organization?.name,
      memberName: member?.name,
    };
  }

  async partnerFollowUpTasks(user: AuthUser) {
    if (!user.partnerOrgId) throw new ForbiddenException('未绑定合作方机构');
    const tasks = await this.store.listPartnerFollowUpTasks({
      partnerOrgId: user.partnerOrgId,
      memberId: this.memberScope(user),
      statuses: ['pending', 'in_progress', 'completed'],
    });
    return Promise.all(tasks.map((task) => this.decorateFollowUpTask(task)));
  }

  async clinicianServiceAttention(
    user: AuthUser,
    patientId: string,
    taskId: string,
    dto: ServiceAttentionDto,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    if (!(await this.clinicianCanAccess(user, patient.id))) {
      throw new NotFoundException('Patient not found');
    }
    const task = await this.store.getPartnerFollowUpTask(taskId);
    if (
      !task ||
      task.patientId !== patient.id ||
      !task.patientVisible ||
      task.status !== 'completed'
    ) {
      throw new NotFoundException('服务记录不存在');
    }
    const now = new Date().toISOString();
    const updated = await this.store.updatePartnerFollowUpTask(taskId, {
      clinicianAttention:
        dto.action === 'request_follow_up' ? 'requested' : 'acknowledged',
      clinicianId: user.userId,
      clinicianNote: dto.note?.trim() ?? '',
      clinicianReviewedAt: now,
    });
    if (dto.action === 'request_follow_up' && task.memberId) {
      await this.store.addNotification({
        userId: task.memberId,
        title: '医护要求回访低评分服务',
        body: `医护关注到患者对「${task.title}」的评价，请尽快回访并记录改进措施。${dto.note ? `说明：${dto.note}` : ''}`,
        patientId: task.patientId,
        link: `/patients/${task.patientId}`,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.service_appointment.attention',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'quality',
      result: 'success',
      reason: dto.action,
    });
    return this.decorateFollowUpTask(updated ?? task);
  }

  async clinicianPatientServiceAppointments(user: AuthUser, patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    if (!(await this.clinicianCanAccess(user, patient.id))) {
      throw new NotFoundException('Patient not found');
    }
    const tasks = await this.store.listPartnerFollowUpTasks({
      patientId: patient.id,
    });
    return Promise.all(
      tasks
        .filter((task) => task.patientVisible)
        .map((task) => this.decorateFollowUpTask(task)),
    );
  }

  async clinicianFollowUpTasks(user: AuthUser) {
    const tasks = await this.store.listPartnerFollowUpTasks({
      statuses: ['pending', 'in_progress'],
    });
    const visible = [];
    for (const task of tasks) {
      if (await this.clinicianCanAccess(user, task.patientId)) {
        visible.push(await this.decorateFollowUpTask(task));
      }
    }
    return visible;
  }

  private async ownFollowUpTask(user: AuthUser, id: string) {
    const task = await this.store.getPartnerFollowUpTask(id);
    if (!task || task.partnerOrgId !== user.partnerOrgId) {
      throw new NotFoundException('跟进任务不存在');
    }
    if (this.memberScope(user) && task.memberId !== user.userId) {
      throw new ForbiddenException('只能处理分配给自己的跟进任务');
    }
    return task;
  }

  async partnerCreateFollowUpTask(
    user: AuthUser,
    patientId: string,
    dto: CreatePartnerFollowUpTaskDto,
  ) {
    if (!user.partnerOrgId) throw new ForbiddenException('未绑定合作方机构');
    const dueAt = new Date(dto.dueAt);
    if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= Date.now()) {
      throw new BadRequestException('联系时间必须晚于当前时间');
    }
    const assignment = await this.partners.assertAssignment(
      user.partnerOrgId,
      patientId,
      undefined,
      this.memberScope(user),
    );
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const task = await this.store.createPartnerFollowUpTask({
      tenantId: patient.tenantId,
      patientId,
      partnerOrgId: user.partnerOrgId,
      assignmentId: assignment.id,
      memberId: user.userId,
      source: 'manual',
      title: dto.title?.trim() || '联系患者，了解近况',
      note: dto.note?.trim() || '合作方在工作台安排的联系任务。',
      channel: dto.channel ?? 'phone',
      patientVisible: true,
      dueAt: dueAt.toISOString(),
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.follow_up.create',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: dueAt.toISOString(),
    });
    return this.decorateFollowUpTask(task);
  }

  async startPartnerFollowUpTask(user: AuthUser, id: string) {
    const task = await this.ownFollowUpTask(user, id);
    if (task.status !== 'pending') {
      throw new BadRequestException('该任务不在待开始状态');
    }
    const updated = await this.store.updatePartnerFollowUpTask(id, {
      status: 'in_progress',
    });
    await this.store.addAudit({
      tenantId: task.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.follow_up.start',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: task.patientId,
      purpose: 'care',
      result: 'success',
    });
    return this.decorateFollowUpTask(updated ?? task);
  }

  async completePartnerFollowUpTask(
    user: AuthUser,
    id: string,
    dto: CompletePartnerFollowUpDto,
  ) {
    const task = await this.ownFollowUpTask(user, id);
    if (!['pending', 'in_progress'].includes(task.status)) {
      throw new BadRequestException('该任务已完成或已取消');
    }
    const now = new Date().toISOString();
    const updated = await this.store.updatePartnerFollowUpTask(id, {
      status: 'completed',
      outcome: dto.outcome,
      completionNote: dto.note?.trim() ?? '',
      serviceSummary: dto.serviceSummary?.trim() ?? dto.note?.trim() ?? '',
      nextContactAt: dto.nextContactAt ?? null,
      completedAt: now,
    });
    if (task.patientVisible) {
      const patient = await this.store.getPatient(task.patientId);
      if (patient?.userId) {
        await this.store.addNotification({
          userId: patient.userId,
          title: '本次健康服务已完成',
          body: `${task.title}：${dto.serviceSummary?.trim() || dto.note?.trim() || '合作方已完成本次联系'}${dto.nextContactAt ? `。下次联系：${dto.nextContactAt.slice(0, 10)}` : ''}`,
          patientId: task.patientId,
          link: '/service-appointments',
        });
      }
    }
    if (task.source === 'low_rating' && task.serviceTaskId) {
      const service = await this.store.getPartnerFollowUpTask(task.serviceTaskId);
      if (service?.clinicianAttention && service.clinicianId) {
        await this.store.updatePartnerFollowUpTask(service.id, {
          clinicianAttention: 'resolved',
          clinicianReviewedAt: now,
        });
        await this.store.addNotification({
          userId: service.clinicianId,
          title: '合作方已完成低评分回访',
          body: `「${task.title}」已完成：${dto.note?.trim() || '已回访患者'}`,
          patientId: task.patientId,
          link: `/patients/${task.patientId}`,
        });
        await this.store.addAudit({
          tenantId: task.tenantId,
          actorId: user.userId,
          actorRole: user.role,
          action: 'partner.low_rating_follow_up.closed',
          resourceType: 'partner_follow_up_task',
          resourceId: service.id,
          patientId: task.patientId,
          purpose: 'quality',
          result: 'success',
        });
      }
    }
    await this.store.addAudit({
      tenantId: task.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.follow_up.complete',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: task.patientId,
      purpose: 'care',
      result: 'success',
      reason: `${dto.outcome}:${dto.note ?? ''}`.slice(0, 500),
    });
    return this.decorateFollowUpTask(updated ?? task);
  }

  async runFollowUpTaskEscalations() {
    const tasks = await this.store.listPartnerFollowUpTasks({
      statuses: ['pending', 'in_progress'],
    });
    let escalated = 0;
    const dayAgo = Date.now() - 86_400_000;
    for (const task of tasks) {
      if (new Date(task.dueAt).getTime() >= Date.now()) continue;
      if (!task.memberId) continue;
      const member = await this.store.findUserById(task.memberId);
      if (!member) continue;
      const existing = (await this.store.listNotifications(member.id, 50)).filter(
        (note) =>
          note.title === '合作方跟进任务逾期' &&
          new Date(note.createdAt).getTime() >= dayAgo,
      );
      if (existing.length) continue;
      await this.store.addNotification({
        userId: member.id,
        title: '合作方跟进任务逾期',
        body: `任务「${task.title}」已超过截止时间，请尽快完成并记录结果。`,
        patientId: task.patientId,
        link: `/patients/${task.patientId}`,
      });
      await this.store.addAudit({
        tenantId: task.tenantId,
        actorId: 'system:follow-up-task-worker',
        actorRole: 'gp',
        action: 'partner.follow_up.overdue',
        resourceType: 'partner_follow_up_task',
        resourceId: task.id,
        patientId: task.patientId,
        purpose: 'care',
        result: 'success',
        reason: 'overdue reminder',
      });
      escalated += 1;
    }
    return { scanned: tasks.length, escalated };
  }

  async runAdherenceReminders() {
    const items = await this.store.listPartnerSuggestions({ status: 'signed' });
    let reminded = 0;
    const threeDaysAgo = Date.now() - 3 * 86_400_000;
    for (const item of items) {
      if (!item.content.domains) continue;
      const reviewAt = String(item.content.reviewAt ?? '');
      if (reviewAt && new Date(`${reviewAt}T23:59:59+08:00`).getTime() < Date.now()) {
        continue;
      }
      const records = (await this.store.listLifestyleRecords(item.patientId, 100)).filter(
        (record) =>
          record.domain === 'lifestyle_prescription' &&
          record.data.prescriptionId === item.id,
      );
      if (
        records.some(
          (record) => new Date(record.recordedAt).getTime() >= threeDaysAgo,
        )
      ) {
        continue;
      }
      const patient = await this.store.getPatient(item.patientId);
      if (!patient) continue;
      const recentTitles = async (userId: string) =>
        (await this.store.listNotifications(userId, 50)).filter(
          (note) =>
            note.title === '生活方式处方打卡提醒' &&
            new Date(note.createdAt).getTime() >= threeDaysAgo,
        ).length > 0;

      if (patient.userId && !(await recentTitles(patient.userId))) {
        await this.store.addNotification({
          userId: patient.userId,
          title: '生活方式处方打卡提醒',
          body: `您的处方「${item.title}」已 3 天没有记录，请记录饮食/运动/睡眠/心理执行情况。`,
          patientId: patient.id,
          link: '/lifestyle-prescription',
        });
        reminded += 1;
      }
      if (item.memberId) {
        const member = await this.store.findUserById(item.memberId);
        if (member) {
          const existing = (await this.store.listNotifications(member.id, 50)).filter(
            (note) =>
              note.title === '合作方跟进任务：患者未打卡' &&
              new Date(note.createdAt).getTime() >= threeDaysAgo,
          );
          if (!existing.length) {
            await this.store.addNotification({
              userId: member.id,
              title: '合作方跟进任务：患者未打卡',
              body: `${patient.name} 的处方「${item.title}」已 3 天未打卡，请电话或消息跟进，不替代医护判断。`,
              patientId: item.patientId,
              link: `/patients/${item.patientId}`,
            });
          }
        }
      }
      if (item.memberId) {
        const existingTask = await this.store.listPartnerFollowUpTasks({
          prescriptionId: item.id,
          status: 'pending',
        });
        if (!existingTask.length) {
          await this.store.createPartnerFollowUpTask({
            tenantId: patient.tenantId,
            patientId: item.patientId,
            partnerOrgId: item.partnerOrgId,
            assignmentId: item.assignmentId,
            memberId: item.memberId,
            prescriptionId: item.id,
            source: 'lifestyle_reminder',
            title: '跟进患者生活方式处方打卡',
            note: `患者 ${patient.name} 已 3 天未记录处方「${item.title}」。请电话或消息了解执行障碍，不替代医护判断。`,
            dueAt: new Date(Date.now() + 86_400_000).toISOString(),
            createdBy: item.memberId,
          });
        }
      }
      await this.store.addAudit({
        tenantId: patient.tenantId,
        actorId: 'system:lifestyle-reminder',
        actorRole: 'gp',
        action: 'lifestyle_prescription.adherence_reminder',
        resourceType: 'partner_suggestion',
        resourceId: item.id,
        patientId: patient.id,
        purpose: 'care',
        result: 'success',
        reason: '3 days without checkin',
      });
    }
    return { scanned: items.filter((item) => item.content.domains).length, reminded };
  }

  async acceptReschedule(user: AuthUser, id: string) {
    const task = await this.ownFollowUpTask(user, id);
    if (task.patientResponse !== 'reschedule' || !task.patientPreferredAt) {
      throw new BadRequestException('该任务没有待处理的改约申请');
    }
    const now = new Date().toISOString();
    const updated = await this.store.updatePartnerFollowUpTask(id, {
      dueAt: task.patientPreferredAt,
      patientPreferredAt: null,
      patientResponse: 'confirmed',
      patientRespondedAt: now,
      patientNote: task.patientNote ?? '',
    });
    const patient = await this.store.getPatient(task.patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '服务改约已确认',
        body: `「${task.title}」已改到 ${task.patientPreferredAt.slice(0, 16).replace('T', ' ')}。`,
        patientId: task.patientId,
        link: '/service-appointments',
      });
    }
    await this.store.addAudit({
      tenantId: task.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.service_appointment.accept_reschedule',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: task.patientId,
      purpose: 'care',
      result: 'success',
      reason: task.patientPreferredAt,
    });
    return this.decorateFollowUpTask(updated ?? task);
  }

  async rateServiceAppointment(
    user: AuthUser,
    id: string,
    dto: RateServiceAppointmentDto,
  ) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const task = await this.store.getPartnerFollowUpTask(id);
    if (
      !task ||
      task.patientId !== patient.id ||
      !task.patientVisible ||
      task.status !== 'completed'
    ) {
      throw new NotFoundException('已完成服务不存在');
    }
    const now = new Date().toISOString();
    const updated = await this.store.updatePartnerFollowUpTask(id, {
      patientRating: dto.rating,
      patientFeedback: dto.feedback?.trim() ?? '',
      ratedAt: now,
    });
    if (task.memberId) {
      await this.store.addNotification({
        userId: task.memberId,
        title: '患者已评价本次服务',
        body: `${patient.name} 对「${task.title}」评价 ${dto.rating} 星${dto.feedback ? `：${dto.feedback}` : ''}`,
        patientId: task.patientId,
        link: `/patients/${task.patientId}`,
      });
    }
    if (dto.rating <= 2 && task.memberId) {
      const existing = await this.store.listPartnerFollowUpTasks({
        partnerOrgId: task.partnerOrgId,
        patientId: task.patientId,
        status: 'pending',
      });
      if (!existing.some((item) => item.source === 'low_rating')) {
        await this.store.createPartnerFollowUpTask({
          tenantId: patient.tenantId,
          patientId: task.patientId,
          partnerOrgId: task.partnerOrgId,
          assignmentId: task.assignmentId,
          memberId: task.memberId,
          prescriptionId: task.prescriptionId,
          source: 'low_rating',
          serviceTaskId: task.id,
          title: '低评分服务回访',
          note: `患者对「${task.title}」评价 ${dto.rating} 星${dto.feedback ? `：${dto.feedback}` : ''}。请了解原因并记录改进措施。`,
          dueAt: new Date(Date.now() + 86_400_000).toISOString(),
          createdBy: user.userId,
        });
      }
      const admins = (await this.store.listUsers()).filter(
        (item) =>
          item.partnerOrgId === task.partnerOrgId &&
          item.partnerRole === 'admin' &&
          item.id !== task.memberId,
      );
      for (const admin of admins) {
        await this.store.addNotification({
          userId: admin.id,
          title: '患者低评分提醒',
          body: `${patient.name} 对服务评价 ${dto.rating} 星，已生成回访任务。`,
          patientId: task.patientId,
        });
      }
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.service_appointment.rate',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'quality',
      result: 'success',
      reason: `${dto.rating}/5`,
    });
    return this.decorateFollowUpTask(updated ?? task);
  }

  async runAppointmentReminders() {
    const tasks = await this.store.listPartnerFollowUpTasks({
      statuses: ['pending', 'in_progress'],
    });
    let reminded = 0;
    const now = Date.now();
    const windowEnd = now + 24 * 3_600_000;
    for (const task of tasks) {
      if (!task.patientVisible) continue;
      const due = new Date(task.dueAt).getTime();
      if (due < now || due > windowEnd) continue;
      const patient = await this.store.getPatient(task.patientId);
      if (!patient?.userId) continue;
      const recent = (await this.store.listNotifications(patient.userId, 50)).filter(
        (note) =>
          note.title === '服务安排提醒' &&
          new Date(note.createdAt).getTime() >= now - 20 * 3_600_000,
      );
      if (recent.length) continue;
      await this.store.addNotification({
        userId: patient.userId,
        title: '服务安排提醒',
        body: `您有一条服务安排：${task.dueAt.slice(0, 16).replace('T', ' ')} ${
          task.channel === 'phone' ? '电话' : task.channel === 'message' ? '消息' : task.channel === 'visit' ? '上门' : '视频'
        }联系。${task.patientResponse === 'confirmed' ? '您已确认，请留意来电。' : '请确认或申请改约。'}`,
        patientId: task.patientId,
        link: '/service-appointments',
      });
      await this.store.addAudit({
        tenantId: task.tenantId,
        actorId: 'system:appointment-reminder',
        actorRole: 'gp',
        action: 'patient.service_appointment.remind',
        resourceType: 'partner_follow_up_task',
        resourceId: task.id,
        patientId: task.patientId,
        purpose: 'care',
        result: 'success',
      });
      reminded += 1;
    }
    return { scanned: tasks.length, reminded };
  }

  async patientServiceAppointments(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const tasks = await this.store.listPartnerFollowUpTasks({
      patientId: patient.id,
      statuses: ['pending', 'in_progress', 'completed'],
    });
    return Promise.all(
      tasks
        .filter((task) => task.patientVisible)
        .map((task) => this.decorateFollowUpTask(task)),
    );
  }

  async respondServiceAppointment(
    user: AuthUser,
    id: string,
    dto: PatientAppointmentResponseDto,
  ) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const task = await this.store.getPartnerFollowUpTask(id);
    if (!task || task.patientId !== patient.id || !task.patientVisible) {
      throw new NotFoundException('服务安排不存在');
    }
    if (!['pending', 'in_progress'].includes(task.status)) {
      throw new BadRequestException('该服务安排已结束');
    }
    if (dto.response === 'reschedule') {
      const preferred = dto.preferredAt ? new Date(dto.preferredAt) : null;
      if (!preferred || preferred.getTime() <= Date.now()) {
        throw new BadRequestException('申请改约请选择晚于当前时间的新时间');
      }
    }
    const now = new Date().toISOString();
    const updated = await this.store.updatePartnerFollowUpTask(id, {
      patientResponse: dto.response,
      patientRespondedAt: now,
      patientNote: dto.note?.trim() ?? '',
      patientPreferredAt:
        dto.response === 'reschedule' ? dto.preferredAt ?? null : null,
    });
    if (task.memberId) {
      await this.store.addNotification({
        userId: task.memberId,
        title:
          dto.response === 'confirmed'
            ? '患者已确认服务安排'
            : dto.response === 'reschedule'
              ? '患者申请改约'
              : '患者暂不方便',
        body: `${patient.name} 对「${task.title}」回复：${
          dto.response === 'confirmed'
            ? '确认'
            : dto.response === 'reschedule'
              ? '申请改约'
              : '暂不方便'
        }${dto.note ? `；${dto.note}` : ''}`,
        patientId: task.patientId,
        link: `/patients/${task.patientId}`,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.service_appointment.respond',
      resourceType: 'partner_follow_up_task',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: dto.response,
    });
    return this.decorateFollowUpTask(updated ?? task);
  }

  async patientList(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    const items = await this.store.listPartnerSuggestions({
      patientId: patient.id,
      status: 'signed',
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'patient.partner_suggestion.view',
      resourceType: 'partner_suggestion',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return Promise.all(items.map((item) => this.decorate(item)));
  }
}
