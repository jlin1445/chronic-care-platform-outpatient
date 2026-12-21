import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  isIdNumberShape,
  normalizeIdNumber,
} from '../common/id-number';
import { hashPassword } from '../common/password.util';
import { AuthUser } from '../common/auth.types';
import { StoreService } from '../store/store.service';
import { PatientService } from '../patient/patient.service';
import type { MeasurementDto } from '../patient/patient.dto';
import { buildPartnerFollowUpGuide } from '../partner/partner-follow-up-guide';
import type { FamilyMember } from '../store/store.types';

@Injectable()
export class FamilyService {
  constructor(
    private readonly store: StoreService,
    private readonly patientService: PatientService,
  ) {}

  private async patientFor(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient profile not found');
    return patient;
  }

  private idHash(value: string) {
    return createHash('sha256').update(normalizeIdNumber(value)).digest('hex');
  }

  async status(user: AuthUser) {
    const patient = await this.patientFor(user);
    const applications = await this.store.listFamilyApplications({
      patientId: patient.id,
    });
    const application =
      applications.find((item) => item.status === 'approved') ??
      applications[0] ??
      null;
    const membership = await this.store.getFamilyMember(patient.id);
    const familyId = application?.familyId ?? membership?.familyId;
    const members = familyId
      ? await this.store.listFamilyMembers({ familyId })
      : [];
    const encouragementAudit = await this.store.queryAudit({
      limit: 200,
    });
    const cutoff = Date.now() - 6 * 60 * 60 * 1000;
    const enriched = await Promise.all(
      members.map(async (member) => {
        const recent = encouragementAudit.items.find(
          (entry) =>
            entry.action === 'family.encourage' &&
            entry.patientId === member.patientId &&
            new Date(entry.occurredAt).getTime() >= cutoff,
        );
        const encouragementCount = encouragementAudit.items.filter(
          (entry) =>
            entry.action === 'family.encourage' &&
            entry.patientId === member.patientId,
        ).length;
        return {
          ...member,
          patientName:
            (await this.store.getPatient(member.patientId))?.name ?? '家庭成员',
          encouragedAt: recent?.occurredAt,
          encouragementCount,
          encouragementStreak: this.encouragementStreak(
            encouragementAudit.items,
            member.patientId,
          ),
        };
      }),
    );
    return {
      application,
      approved: application?.status === 'approved' || Boolean(membership),
      canManage:
        application?.status === 'approved' &&
        (!membership || membership.ownerPatientId === patient.id),
      familyId: familyId ?? null,
      members: enriched,
      currentPatientId: patient.id,
    };
  }

  async apply(user: AuthUser) {
    const patient = await this.patientFor(user);
    const existing = await this.store.listFamilyApplications({
      patientId: patient.id,
    });
    if (existing.some((item) => item.status === 'approved')) {
      throw new ConflictException('家庭健康管理已开通');
    }
    if (existing.some((item) => item.status === 'pending')) {
      throw new ConflictException('家庭健康管理申请正在审核中');
    }
    const application = await this.store.createFamilyApplication({
      tenantId: patient.tenantId,
      patientId: patient.id,
      organizationId: patient.organizationId ?? patient.residentOrgId,
    });
    const admins = (await this.store.listUsers()).filter(
      (item) =>
        ['org_admin', 'region_admin', 'sys_admin'].includes(item.role) &&
        item.status !== 'disabled' &&
        (!patient.organizationId ||
          !item.organizationId ||
          item.organizationId === patient.organizationId),
    );
    for (const admin of admins) {
      await this.store.addNotification({
        userId: admin.id,
        title: '家庭健康管理申请',
        body: `${patient.name} 申请开通家庭健康管理，请审核。`,
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.application.create',
      resourceType: 'family_application',
      resourceId: application.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return this.status(user);
  }

  private diseasesForCategories(categories: string[]) {
    const mapping: Record<string, string> = {
      hypertension: 'HTN',
      diabetes: 'T2DM',
      dyslipidemia: 'dyslipidemia',
      hyperuricemia: 'hyperuricemia',
      obesity: 'obesity',
    };
    return Array.from(
      new Set(categories.map((item) => mapping[item]).filter(Boolean)),
    );
  }

  async addMember(
    user: AuthUser,
    dto: {
      name: string;
      idNumber: string;
      relationship: string;
      sex?: string;
      birthDate?: string;
      managementCategories?: string[];
    },
  ) {
    const patient = await this.patientFor(user);
    const applications = await this.store.listFamilyApplications({
      patientId: patient.id,
      status: 'approved',
    });
    const application = applications[0];
    if (!application) {
      throw new ForbiddenException('请先申请并等待家庭健康管理审核通过');
    }
    if (!isIdNumberShape(dto.idNumber)) {
      throw new BadRequestException('身份证号格式不正确');
    }
    if (!dto.relationship?.trim()) {
      throw new BadRequestException('关系必填');
    }
    const allowedCategories = new Set([
      'hypertension',
      'diabetes',
      'dyslipidemia',
      'hyperuricemia',
      'obesity',
      'suboptimal_health',
      'health_management',
    ]);
    const categoryInput = dto.managementCategories ?? [];
    if (categoryInput.some((item) => !allowedCategories.has(item))) {
      throw new BadRequestException('管理分类不正确');
    }
    const managementCategories = Array.from(new Set(categoryInput));
    if (
      managementCategories.includes('suboptimal_health') &&
      managementCategories.includes('health_management')
    ) {
      throw new BadRequestException('亚健康状态与健康管理不能同时选择');
    }
    if (
      managementCategories.some(
        (item) =>
          !['suboptimal_health', 'health_management'].includes(item),
      ) &&
      managementCategories.some((item) =>
        ['suboptimal_health', 'health_management'].includes(item),
      )
    ) {
      throw new BadRequestException('一般管理分类不能与疾病管理分类同时选择');
    }
    const normalized = normalizeIdNumber(dto.idNumber);
    const existingMember = await this.store.getFamilyMember(patient.id);
    const familyId =
      application.familyId ?? existingMember?.familyId ?? randomUUID();
    let memberPatient = await this.store.findUserByIdNumber(normalized).then(
      async (memberUser) =>
        memberUser ? this.store.getPatientByUserId(memberUser.id) : undefined,
    );
    if (!memberPatient) {
      memberPatient = await this.store.createPatientAccount({
        name: dto.name.trim(),
        phone: `family-${this.idHash(normalized).slice(0, 20)}`,
        diseases: this.diseasesForCategories(managementCategories),
        organizationId:
          patient.organizationId ?? patient.residentOrgId ?? 'TH-CHC-01',
        regionCode: '440106',
        sex: dto.sex,
        birthDate: dto.birthDate,
        idHash: this.idHash(normalized),
      });
      if (memberPatient.userId) {
        await this.store.setUserPassword(
          memberPatient.userId,
          hashPassword('12345678'),
        );
      }
    }
    if (memberPatient.id === patient.id) {
      throw new BadRequestException('不能添加本人为家庭成员');
    }
    const duplicate = await this.store.getFamilyMember(memberPatient.id);
    if (duplicate) {
      throw new ConflictException('该身份证号已加入家庭健康管理');
    }
    if (managementCategories.length > 0) {
      const baseline = await this.store.getBaseline(memberPatient.id);
      await this.store.upsertBaseline({
        patientId: memberPatient.id,
        age: baseline?.age,
        contactPhone: baseline?.contactPhone,
        currentAddress: baseline?.currentAddress,
        heightCm: baseline?.heightCm,
        weightKg: baseline?.weightKg,
        waistCm: baseline?.waistCm,
        sex: baseline?.sex ?? dto.sex,
        bmi: baseline?.bmi,
        smokingStatus: baseline?.smokingStatus,
        alcoholUse: baseline?.alcoholUse,
        allergies: baseline?.allergies ?? [],
        familyHistory: baseline?.familyHistory ?? [],
        characteristics: baseline?.characteristics ?? [],
        managementCategories,
      });
    }
    if (!application.familyId) {
      await this.store.updateFamilyApplication(application.id, {
        familyId,
      });
    }
    if (!existingMember) {
      await this.store.createFamilyMember({
        tenantId: patient.tenantId,
        familyId,
        ownerPatientId: patient.id,
        patientId: patient.id,
        relationship: '本人',
        createdBy: patient.id,
      });
    }
    const member = await this.store.createFamilyMember({
      tenantId: patient.tenantId,
      familyId,
      ownerPatientId: patient.id,
      patientId: memberPatient.id,
      relationship: dto.relationship.trim(),
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.member.add',
      resourceType: 'family_member',
      resourceId: member.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: dto.relationship,
    });
    return this.status(user);
  }

  async encourage(user: AuthUser, memberPatientId: string) {
    const patient = await this.patientFor(user);
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const target = (
      await this.store.listFamilyMembers({ patientId: memberPatientId })
    ).find(
      (item) =>
        item.familyId === membership.familyId &&
        item.patientId !== patient.id,
    );
    if (!target) {
      throw new NotFoundException('家庭成员不存在');
    }
    const targetPatient = await this.store.getPatient(target.patientId);
    if (!targetPatient?.userId) {
      throw new NotFoundException('家庭成员账号不可用');
    }
    const recent = await this.store.queryAudit({
      patientId: target.patientId,
      limit: 50,
    });
    if (
      recent.items.some(
        (entry) =>
          entry.action === 'family.encourage' &&
          !String(entry.reason ?? '').startsWith('care_task:') &&
          Date.now() - new Date(entry.occurredAt).getTime() < 6 * 60 * 60 * 1000,
      )
    ) {
      throw new ConflictException('6 小时内已鼓励过，请稍后再试');
    }
    await this.store.addNotification({
      userId: targetPatient.userId,
      title: '家人为你加油',
      body: `${patient.name} 给你的健康行动加油：今天完成一个小目标就很好，坚持比完美更重要。`,
      patientId: target.patientId,
      link: '/health-actions',
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.encourage',
      resourceType: 'patient',
      patientId: target.patientId,
      purpose: 'care',
      result: 'success',
      reason: patient.id,
    });
    return { ok: true, to: targetPatient.name };
  }

  async removeMember(user: AuthUser, memberId: string) {
    const patient = await this.patientFor(user);
    const member = await this.store.listFamilyMembers({
      patientId: patient.id,
    });
    const target = member.find((item) => item.id === memberId);
    if (!target || target.ownerPatientId !== patient.id) {
      throw new NotFoundException('家庭成员不存在');
    }
    await this.store.updateFamilyMember(memberId, { status: 'removed' });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.member.remove',
      resourceType: 'family_member',
      resourceId: memberId,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return this.status(user);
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

  private encouragementStreak(
    entries: Array<{ action: string; patientId?: string; occurredAt: string }>,
    targetPatientId: string,
  ): number {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const days = new Set(
      entries
        .filter(
          (entry) =>
            entry.action === 'family.encourage' &&
            entry.patientId === targetPatientId,
        )
        .map((entry) => formatter.format(new Date(entry.occurredAt))),
    );
    let cursor = new Date();
    // A streak remains active if the last check-in was yesterday.
    if (!days.has(formatter.format(cursor))) {
      cursor = new Date(cursor.getTime() - 86_400_000);
    }
    let streak = 0;
    while (streak < 365 && days.has(formatter.format(cursor))) {
      streak += 1;
      cursor = new Date(cursor.getTime() - 86_400_000);
    }
    return streak;
  }

  async updateSharing(user: AuthUser, shareHealth: boolean) {
    const patient = await this.patientFor(user);
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const updated = await this.store.updateFamilyMember(membership.id, {
      shareHealth,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.sharing.update',
      resourceType: 'family_member',
      resourceId: membership.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: shareHealth ? 'enabled' : 'disabled',
    });
    return {
      shareHealth: updated?.shareHealth ?? shareHealth,
    };
  }

  async updatePreferences(
    user: AuthUser,
    dto: {
      shareHealth?: boolean;
      weeklyReportEnabled?: boolean;
      quietHoursEnabled?: boolean;
      quietStart?: string;
      quietEnd?: string;
    },
  ) {
    const patient = await this.patientFor(user);
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const patch: {
      shareHealth?: boolean;
      weeklyReportEnabled?: boolean;
      quietHoursEnabled?: boolean;
      quietStart?: string;
      quietEnd?: string;
    } = {};
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (dto.shareHealth !== undefined) patch.shareHealth = dto.shareHealth;
    if (dto.weeklyReportEnabled !== undefined) {
      patch.weeklyReportEnabled = dto.weeklyReportEnabled;
    }
    if (dto.quietHoursEnabled !== undefined) {
      patch.quietHoursEnabled = dto.quietHoursEnabled;
    }
    if (dto.quietStart !== undefined || dto.quietEnd !== undefined) {
      const start = dto.quietStart ?? membership.quietStart ?? '22:00';
      const end = dto.quietEnd ?? membership.quietEnd ?? '07:00';
      if (!timePattern.test(start) || !timePattern.test(end)) {
        throw new BadRequestException('免打扰时间必须为 HH:mm');
      }
      if (start === end) {
        throw new BadRequestException('免打扰开始和结束时间不能相同');
      }
      patch.quietStart = start;
      patch.quietEnd = end;
    }
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('至少选择一项共享设置');
    }
    const updated = await this.store.updateFamilyMember(
      membership.id,
      patch,
    );
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.preferences.update',
      resourceType: 'family_member',
      resourceId: membership.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: [
        patch.shareHealth !== undefined
          ? `shareHealth:${patch.shareHealth}`
          : '',
        patch.weeklyReportEnabled !== undefined
          ? `weeklyReportEnabled:${patch.weeklyReportEnabled}`
          : '',
        patch.quietHoursEnabled !== undefined
          ? `quietHoursEnabled:${patch.quietHoursEnabled}`
          : '',
        patch.quietStart !== undefined
          ? `quietStart:${patch.quietStart}`
          : '',
        patch.quietEnd !== undefined ? `quietEnd:${patch.quietEnd}` : '',
      ]
        .filter(Boolean)
        .join(','),
    });
    return {
      shareHealth: updated?.shareHealth ?? membership.shareHealth,
      weeklyReportEnabled:
        updated?.weeklyReportEnabled ?? membership.weeklyReportEnabled,
      quietHoursEnabled:
        updated?.quietHoursEnabled ?? membership.quietHoursEnabled,
      quietStart: updated?.quietStart ?? membership.quietStart,
      quietEnd: updated?.quietEnd ?? membership.quietEnd,
    };
  }

  async overview(user: AuthUser) {
    const state = await this.status(user);
    const members = await Promise.all(
      state.members.map(async (member) => {
        const patient = await this.store.getPatient(member.patientId);
        if (!patient) return null;
        if (member.shareHealth === false) {
          return {
            patientId: patient.id,
            name: patient.name,
            relationship: member.relationship,
            sex: patient.sex,
            age: undefined,
            diseases: [],
            shared: false,
            latestBp: null,
            latestGlucose: null,
            latestWeight: null,
            latestSpo2: null,
            latestOther: null,
            latestOtherAt: null,
            healthUpdatedAt: null,
            bmi: null,
            waistCm: null,
            encouragementCount: member.encouragementCount ?? 0,
            encouragedAt: member.encouragedAt ?? null,
            encouragementStreak: member.encouragementStreak ?? 0,
            planTitle: null,
            actionCompleted: 0,
            actionTotal: 0,
            openFollowUps: 0,
            nextService: null,
          };
        }
        const [baseline, measurements, plan, followUps, appointments] =
          await Promise.all([
            this.store.getBaseline(patient.id),
            this.store.listMeasurements(patient.id),
            this.store.getActiveCarePlan(patient.id),
            this.store.listFollowUps(patient.id),
            this.store.listPartnerFollowUpTasks({
              patientId: patient.id,
              statuses: ['pending', 'in_progress'],
            }),
          ]);
        const latestBp = measurements.find((item) => item.type === 'blood_pressure');
        const latestGlucose = measurements.find((item) => item.type === 'glucose');
        const latestWeight = measurements.find((item) => item.type === 'weight');
        const latestSpo2 = measurements.find((item) => item.type === 'spo2');
        const otherMeasurements = measurements.filter(
          (item) => item.type === 'other',
        );
        const latestOtherValue = (key: string): unknown => {
          for (const item of otherMeasurements) {
            const value = item.values[key];
            if (value !== undefined && value !== null && value !== '') {
              return value;
            }
          }
          return null;
        };
        const latestOtherAt = otherMeasurements[0]?.measuredAt ?? null;
        const nextService = appointments
          .filter((item) => item.patientVisible)
          .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
        const weekKey = this.healthActionWeekKey();
        const guide = buildPartnerFollowUpGuide({
          patientName: patient.name,
          diseases: patient.diseases,
          age: baseline?.age,
          sex: baseline?.sex,
          bmi: baseline?.bmi,
          smokingStatus: baseline?.smokingStatus,
          alcoholUse: baseline?.alcoholUse,
        });
        const checkins = await this.store.listHealthActionCheckins(
          patient.id,
          weekKey,
        );
        const completedIndexes = new Set(
          checkins
            .filter((item) => item.completed)
            .map((item) => item.actionIndex),
        );
        return {
          patientId: patient.id,
          name: patient.name,
          relationship: member.relationship,
          shared: true,
          sex: baseline?.sex ?? patient.sex,
          age: baseline?.age,
          diseases: patient.diseases,
          latestBp: latestBp?.values ?? null,
          latestGlucose: latestGlucose?.values ?? null,
          latestWeight: latestWeight?.values ?? null,
          latestSpo2: latestSpo2?.values ?? null,
          latestOther: {
            hba1c: latestOtherValue('hba1c'),
            cPeptide: latestOtherValue('cPeptide'),
            totalCholesterol: latestOtherValue('totalCholesterol'),
            triglycerides: latestOtherValue('triglycerides'),
            ldl: latestOtherValue('ldl'),
            hdl: latestOtherValue('hdl'),
            uricAcid: latestOtherValue('uricAcid'),
          },
          latestOtherAt,
          healthUpdatedAt: measurements[0]?.measuredAt ?? null,
          bmi: baseline?.bmi ?? null,
          waistCm: baseline?.waistCm ?? null,
          encouragementCount: member.encouragementCount ?? 0,
          encouragedAt: member.encouragedAt ?? null,
          encouragementStreak: member.encouragementStreak ?? 0,
          planTitle: plan?.title ?? null,
          actionCompleted: guide.lifestyle.filter((_, index) =>
            completedIndexes.has(index),
          ).length,
          actionTotal: guide.lifestyle.length,
          openFollowUps: followUps.filter((item) => !item.completedAt).length,
          nextService: nextService
            ? {
                id: nextService.id,
                title: nextService.title,
                dueAt: nextService.dueAt,
                channel: nextService.channel,
              }
            : null,
        };
      }),
    );
    return {
      approved: state.approved,
      members: members.filter(Boolean),
    };
  }

  private readonly careTaskTypes: Record<string, string> = {
    accompany_visit: '陪诊',
    pick_up_medicine: '取药',
    remind_measurement: '提醒测量',
    remind_medication: '提醒服药',
    upload_report: '上传报告',
    book_appointment: '预约复诊',
    exercise: '陪同运动',
    other: '其他',
  };

  async createProxyMeasurement(
    user: AuthUser,
    memberPatientId: string,
    body: {
      type: MeasurementDto['type'];
      measuredAt: string;
      values: Record<string, unknown>;
      context?: Record<string, unknown>;
      clientRequestId?: string;
    },
  ) {
    const { patient, membership, members } = await this.familyMembership(user);
    const targetMember = members.find(
      (member) => member.patientId === memberPatientId,
    );
    if (!targetMember) {
      throw new NotFoundException('家庭成员不存在');
    }
    if (targetMember.shareHealth === false) {
      throw new ForbiddenException('该成员已关闭健康数据共享');
    }
    const target = await this.store.getPatient(memberPatientId);
    if (!target) throw new NotFoundException('患者不存在');
    const dto: MeasurementDto = {
      ...body,
      source: 'family_proxy',
    };
    const result = await this.patientService.createMeasurementForPatient(
      target,
      user,
      dto,
    );
    const labels: Record<string, string> = {
      blood_pressure: '血压',
      glucose: '血糖',
      weight: '体重',
      spo2: '血氧',
      other: '其他健康记录',
      symptom: '症状',
    };
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.proxy_measurement.create',
      resourceType: 'observation',
      resourceId: result.measurement.id,
      patientId: target.id,
      purpose: 'care',
      result: 'success',
      reason: body.type,
    });
    if (target.userId) {
      await this.store.addNotification({
        userId: target.userId,
        title: '家属已帮您记录',
        body: `${patient.name} 帮您记录了${labels[body.type] ?? '健康数据'}。如数据异常，医护端会按慢病管理规则处理。`,
        patientId: target.id,
        link: '/',
      });
    }
    return {
      ...result,
      source: 'family_proxy',
      recordedByName: patient.name,
    };
  }

  private async familyMembership(user: AuthUser) {
    const patient = await this.patientFor(user);
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const members = await this.store.listFamilyMembers({
      familyId: membership.familyId,
    });
    return { patient, membership, members };
  }

  private async careTaskView(task: {
    patientId: string;
    assignedToPatientId: string;
    createdByPatientId: string;
    type: string;
  }) {
    const [target, assignee, creator] = await Promise.all([
      this.store.getPatient(task.patientId),
      this.store.getPatient(task.assignedToPatientId),
      this.store.getPatient(task.createdByPatientId),
    ]);
    return {
      patientName: target?.name ?? '家庭成员',
      assignedToName: assignee?.name ?? '家庭成员',
      createdByName: creator?.name ?? '家庭成员',
      typeLabel: this.careTaskTypes[task.type] ?? task.type,
    };
  }

  async listCareTaskSuggestions(user: AuthUser, requestedDays = 30) {
    const { members } = await this.familyMembership(user);
    const visible = members.filter((member) => member.shareHealth !== false);
    const now = Date.now();
    const days = Math.min(90, Math.max(1, Math.round(requestedDays || 30)));
    const end = now + days * 86_400_000;
    const suggestions: Array<Record<string, unknown>> = [];
    for (const member of visible) {
      const patient = await this.store.getPatient(member.patientId);
      if (!patient) continue;
      const appointments = await this.store.listPartnerFollowUpTasks({
        patientId: patient.id,
        statuses: ['pending', 'in_progress'],
      });
      for (const item of appointments) {
        if (!item.patientVisible) continue;
        const due = new Date(item.dueAt).getTime();
        if (due < now || due > end) continue;
        suggestions.push({
          sourceType: 'service',
          sourceId: item.id,
          patientId: patient.id,
          patientName: patient.name,
          title: item.title,
          dueAt: item.dueAt,
          suggestedType: 'accompany_visit',
        });
      }
    }
    suggestions.sort((a, b) =>
      String(a.dueAt).localeCompare(String(b.dueAt)),
    );
    return { days, suggestions: suggestions.slice(0, 20) };
  }

  async listCareTasks(user: AuthUser, status?: string) {
    const { membership } = await this.familyMembership(user);
    const all = await this.store.listFamilyCareTasks({
      familyId: membership.familyId,
    });
    const filtered =
      status === 'all'
        ? all
        : all.filter((task) =>
            status === 'completed'
              ? task.status === 'completed'
              : ['pending', 'in_progress'].includes(task.status),
          );
    return {
      tasks: await Promise.all(
        filtered.map(async (task) => ({
          ...task,
          ...(await this.careTaskView(task)),
        })),
      ),
    };
  }

  async createCareTask(
    user: AuthUser,
    dto: {
      patientId: string;
      assignedToPatientId: string;
      type: string;
      sourceType?: string;
      sourceId?: string;
      title: string;
      note?: string;
      dueAt?: string;
    },
  ) {
    const { patient, membership, members } = await this.familyMembership(user);
    if (!this.careTaskTypes[dto.type]) {
      throw new BadRequestException('任务类型不正确');
    }
    const title = dto.title.trim();
    if (title.length < 2 || title.length > 120) {
      throw new BadRequestException('任务标题需为 2–120 字');
    }
    const memberIds = new Set(members.map((member) => member.patientId));
    if (!memberIds.has(dto.patientId) || !memberIds.has(dto.assignedToPatientId)) {
      throw new BadRequestException('任务对象必须是当前家庭成员');
    }
    if (dto.note !== undefined && String(dto.note).length > 500) {
      throw new BadRequestException('备注不能超过 500 字');
    }
    if (dto.sourceType !== undefined || dto.sourceId !== undefined) {
      if (dto.sourceType !== 'service' || !dto.sourceId) {
        throw new BadRequestException('关联服务信息不正确');
      }
      const source = (
        await this.store.listPartnerFollowUpTasks({
          patientId: dto.patientId,
          statuses: ['pending', 'in_progress'],
        })
      ).find((item) => item.id === dto.sourceId && item.patientVisible);
      if (!source) {
        throw new BadRequestException('关联的服务安排不存在或不可见');
      }
    }
    let dueAt: string | undefined;
    if (dto.dueAt) {
      const parsed = new Date(dto.dueAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('截止时间不正确');
      }
      dueAt = parsed.toISOString();
    }
    const task = await this.store.createFamilyCareTask({
      tenantId: patient.tenantId,
      familyId: membership.familyId,
      patientId: dto.patientId,
      assignedToPatientId: dto.assignedToPatientId,
      createdByUserId: user.userId,
      createdByPatientId: patient.id,
      type: dto.type,
      sourceType: dto.sourceType,
      sourceId: dto.sourceId,
      title,
      note: dto.note?.trim() || undefined,
      dueAt,
    });
    const view = await this.careTaskView(task);
    const assignee = await this.store.getPatient(dto.assignedToPatientId);
    if (assignee?.userId && assignee.id !== patient.id) {
      await this.store.addNotification({
        userId: assignee.userId,
        title: '家庭照护任务',
        body: `${patient.name} 给您分配了「${title}」，截止时间请查看家庭健康管理。`,
        patientId: dto.patientId,
        link: '/family',
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.care_task.create',
      resourceType: 'family_care_task',
      resourceId: task.id,
      patientId: dto.patientId,
      purpose: 'care',
      result: 'success',
      reason: dto.type,
    });
    return { ...task, ...view };
  }

  async updateCareTask(
    user: AuthUser,
    taskId: string,
    dto: { status?: string; note?: string },
  ) {
    const { patient, membership } = await this.familyMembership(user);
    const task = await this.store.getFamilyCareTask(taskId);
    if (!task || task.familyId !== membership.familyId) {
      throw new NotFoundException('照护任务不存在');
    }
    const canEdit =
      task.assignedToPatientId === patient.id ||
      task.createdByPatientId === patient.id ||
      membership.ownerPatientId === patient.id;
    if (!canEdit) {
      throw new ForbiddenException('只有任务负责人、创建人或家庭管理员可以更新');
    }
    const status = dto.status;
    if (
      status !== undefined &&
      !['pending', 'in_progress', 'completed', 'cancelled'].includes(status)
    ) {
      throw new BadRequestException('任务状态不正确');
    }
    if (dto.note !== undefined && String(dto.note).length > 500) {
      throw new BadRequestException('备注不能超过 500 字');
    }
    const wasCompleted = task.status === 'completed';
    const patch: {
      status?: string;
      completedAt?: string;
      note?: string;
    } = {};
    if (status !== undefined) {
      patch.status = status;
      patch.completedAt = status === 'completed' ? new Date().toISOString() : undefined;
    }
    if (dto.note !== undefined) patch.note = dto.note.trim() || undefined;
    const updated = await this.store.updateFamilyCareTask(taskId, patch);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.care_task.update',
      resourceType: 'family_care_task',
      resourceId: taskId,
      patientId: task.patientId,
      purpose: 'care',
      result: 'success',
      reason: status ?? 'note',
    });
    if (
      updated &&
      status === 'completed' &&
      !wasCompleted &&
      task.assignedToPatientId !== task.createdByPatientId
    ) {
      const recent = await this.store.queryAudit({
        patientId: task.assignedToPatientId,
        limit: 100,
      });
      const alreadyEncouraged = recent.items.some(
        (entry) =>
          entry.action === 'family.encourage' &&
          entry.reason === `care_task:${task.id}`,
      );
      if (!alreadyEncouraged) {
        await this.store.addAudit({
          tenantId: task.tenantId,
          actorId: task.createdByUserId,
          actorRole: 'patient',
          action: 'family.encourage',
          resourceType: 'family_care_task',
          resourceId: task.id,
          patientId: task.assignedToPatientId,
          purpose: 'care',
          result: 'success',
          reason: `care_task:${task.id}`,
        });
        const assignee = await this.store.getPatient(task.assignedToPatientId);
        if (assignee?.userId) {
          await this.store.addNotification({
            userId: assignee.userId,
            title: '家庭鼓励',
            body: `家人完成了「${task.title}」照护任务，给你送上一份鼓励。`,
            patientId: task.assignedToPatientId,
            link: '/family',
          });
        }
      }
    }
    return updated
      ? { ...updated, ...(await this.careTaskView(updated)) }
      : undefined;
  }

  private readonly familyAlertActions: Record<string, string> = {
    follow_up: '我来跟进',
    contacted: '已联系患者',
    needs_clinician: '需要医生处理',
    unable: '暂时无法处理',
  };

  async listFamilyAlerts(user: AuthUser, requestedDays = 7) {
    const caller = await this.patientFor(user);
    const membership = await this.store.getFamilyMember(caller.id);
    if (!membership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const members = await this.store.listFamilyMembers({
      familyId: membership.familyId,
    });
    const visible = members.filter((member) => member.shareHealth !== false);
    const patientIds = new Set(visible.map((member) => member.patientId));
    const days = Math.min(30, Math.max(1, Math.round(requestedDays || 7)));
    const cutoff = Date.now() - days * 86_400_000;
    const alerts = (await this.store.listAlerts()).filter(
      (alert) =>
        patientIds.has(alert.patientId) &&
        ['S1', 'S2'].includes(alert.severity) &&
        new Date(alert.createdAt).getTime() >= cutoff,
    );
    const audit = await this.store.queryAudit({
      resourceType: 'alert',
      limit: 1000,
    });
    const names = new Map<string, string>();
    for (const member of visible) {
      const patient = await this.store.getPatient(member.patientId);
      if (patient) names.set(patient.id, patient.name);
    }
    return {
      days,
      generatedAt: new Date().toISOString(),
      alerts: alerts
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        )
        .slice(0, 20)
        .map((alert) => {
          const response = audit.items
            .filter(
              (entry) =>
                entry.action === 'family.alert.respond' &&
                entry.resourceId === alert.id,
            )
            .sort(
              (a, b) =>
                new Date(b.occurredAt).getTime() -
                new Date(a.occurredAt).getTime(),
            )[0];
          return {
            id: alert.id,
            patientId: alert.patientId,
            patientName: names.get(alert.patientId) ?? '家庭成员',
            severity: alert.severity,
            ruleId: alert.ruleId,
            message: alert.message,
            createdAt: alert.createdAt,
            status: response?.reason ?? 'unacknowledged',
            statusLabel:
              this.familyAlertActions[response?.reason ?? ''] ?? '待家属跟进',
            respondedAt: response?.occurredAt,
          };
        }),
    };
  }

  async respondToFamilyAlert(
    user: AuthUser,
    alertId: string,
    action?: string,
  ) {
    const normalized = String(action ?? '').trim();
    if (!this.familyAlertActions[normalized]) {
      throw new BadRequestException('无效的跟进动作');
    }
    const caller = await this.patientFor(user);
    const membership = await this.store.getFamilyMember(caller.id);
    if (!membership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const alert = await this.store.getAlert(alertId);
    if (!alert) throw new NotFoundException('提醒不存在');
    if (!['S1', 'S2'].includes(alert.severity)) {
      throw new BadRequestException('该提醒不支持家属跟进');
    }
    const target = await this.store.getFamilyMember(alert.patientId);
    if (!target || target.familyId !== membership.familyId) {
      throw new NotFoundException('提醒不属于当前家庭');
    }
    if (target.shareHealth === false) {
      throw new ForbiddenException('该成员已关闭健康数据共享');
    }
    const respondedAt = new Date().toISOString();
    await this.store.addAudit({
      tenantId: alert.patientId === caller.id ? caller.tenantId : target.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'family.alert.respond',
      resourceType: 'alert',
      resourceId: alert.id,
      patientId: alert.patientId,
      purpose: 'care',
      result: 'success',
      reason: normalized,
    });
    return {
      alertId: alert.id,
      action: normalized,
      statusLabel: this.familyAlertActions[normalized],
      respondedAt,
    };
  }

  async memberTimeline(
    user: AuthUser,
    memberPatientId: string,
    requestedDays = 90,
  ) {
    const caller = await this.patientFor(user);
    const callerMembership = await this.store.getFamilyMember(caller.id);
    if (!callerMembership) {
      throw new ForbiddenException('请先开通家庭健康管理');
    }
    const targetMembership = await this.store.getFamilyMember(memberPatientId);
    if (
      !targetMembership ||
      targetMembership.familyId !== callerMembership.familyId
    ) {
      throw new NotFoundException('家庭成员不存在');
    }
    if (targetMembership.shareHealth === false) {
      throw new ForbiddenException('该成员已关闭健康数据共享');
    }
    const patient = await this.store.getPatient(memberPatientId);
    if (!patient) throw new NotFoundException('患者不存在');
    const days = Math.min(365, Math.max(7, Math.round(requestedDays || 90)));
    const cutoff = Date.now() - days * 86_400_000;
    const rows = (await this.store.listMeasurements(patient.id))
      .filter(
        (item) =>
          new Date(item.measuredAt).getTime() >= cutoff &&
          new Date(item.measuredAt).getTime() <= Date.now(),
      )
      .sort(
        (a, b) =>
          new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime(),
      )
      .slice(-500);
    const bp = rows
      .filter((item) => item.type === 'blood_pressure')
      .map((item) => ({
        at: item.measuredAt,
        systolic: Number(item.values.systolic),
        diastolic: Number(item.values.diastolic),
        pulse:
          item.values.pulse === undefined
            ? undefined
            : Number(item.values.pulse),
      }))
      .filter(
        (item) =>
          Number.isFinite(item.systolic) && Number.isFinite(item.diastolic),
      );
    const glucose = rows
      .filter((item) => item.type === 'glucose')
      .map((item) => ({
        at: item.measuredAt,
        value: Number(item.values.value),
        unit: String(item.values.unit ?? 'mmol/L'),
        context: item.context ?? {},
        evaluation: item.evaluation ?? undefined,
      }))
      .filter((item) => Number.isFinite(item.value));
    const weight = rows
      .filter((item) => item.type === 'weight')
      .map((item) => ({
        at: item.measuredAt,
        weightKg: Number(item.values.weightKg),
      }))
      .filter((item) => Number.isFinite(item.weightKg));
    const labs = rows
      .filter((item) => item.type === 'other')
      .map((item) => {
        const values = item.values;
        return {
          at: item.measuredAt,
          hba1c: values.hba1c ?? null,
          cPeptide: values.cPeptide ?? null,
          totalCholesterol: values.totalCholesterol ?? null,
          triglycerides: values.triglycerides ?? null,
          ldl: values.ldl ?? null,
          hdl: values.hdl ?? null,
          uricAcid: values.uricAcid ?? null,
        };
      })
      .filter((item) =>
        Object.entries(item).some(
          ([key, value]) =>
            key !== 'at' && value !== null && value !== undefined,
        ),
      );
    const alerts = (await this.store.listAlerts())
      .filter(
        (alert) =>
          alert.patientId === patient.id &&
          new Date(alert.createdAt).getTime() >= cutoff,
      )
      .map((alert) => ({
        at: alert.createdAt,
        severity: alert.severity,
        ruleId: alert.ruleId,
      }));
    return {
      patientId: patient.id,
      name: patient.name,
      days,
      generatedAt: new Date().toISOString(),
      bp,
      glucose,
      weight,
      labs,
      alerts,
    };
  }

  async weeklyReport(user: AuthUser) {
    const state = await this.status(user);
    const now = new Date();
    const start = new Date(now.getTime() - 7 * 86_400_000);
    const weekKey = this.healthActionWeekKey();
    const alerts = await this.store.listAlerts();
    const careTasks = state.familyId
      ? await this.store.listFamilyCareTasks({ familyId: state.familyId })
      : [];
    const reports = await Promise.all(
      state.members.map(async (member) => {
        const patient = await this.store.getPatient(member.patientId);
        if (!patient) return null;
        const base = {
          patientId: patient.id,
          name: patient.name,
          relationship: member.relationship,
          shareHealth: member.shareHealth !== false,
          encouragementCount: member.encouragementCount ?? 0,
          encouragementStreak: member.encouragementStreak ?? 0,
        };
        if (member.shareHealth === false) {
          return {
            ...base,
            shared: false,
            records: 0,
            bpCount: 0,
            bpInTarget: 0,
            bpRate: null,
            glucoseCount: 0,
            glucoseAverage: null,
            lowGlucoseCount: 0,
            weightKg: null,
            weightChangeKg: null,
            latestOtherAt: null,
            alertCount: 0,
            seriousAlertCount: 0,
            actionCompleted: 0,
            actionTotal: 0,
            tasksCompleted: 0,
            openFollowUps: 0,
            attention: ['已关闭健康数据共享'],
          };
        }
        const [baseline, measurements, plan, followUps, appointments] =
          await Promise.all([
            this.store.getBaseline(patient.id),
            this.store.listMeasurements(patient.id),
            this.store.getActiveCarePlan(patient.id),
            this.store.listFollowUps(patient.id),
            this.store.listPartnerFollowUpTasks({
              patientId: patient.id,
              statuses: ['pending', 'in_progress'],
            }),
          ]);
        const inPeriod = measurements.filter(
          (item) => new Date(item.measuredAt).getTime() >= start.getTime(),
        );
        const bpValues = inPeriod
          .filter((item) => item.type === 'blood_pressure')
          .map((item) => ({
            systolic: Number(item.values.systolic),
            diastolic: Number(item.values.diastolic),
          }))
          .filter(
            (item) =>
              Number.isFinite(item.systolic) && Number.isFinite(item.diastolic),
          );
        const bpInTarget = bpValues.filter(
          (item) => item.systolic < 130 && item.diastolic < 80,
        ).length;
        const glucoseValues = inPeriod
          .filter((item) => item.type === 'glucose')
          .map((item) => Number(item.values.value))
          .filter((value) => Number.isFinite(value));
        const glucoseInTarget = glucoseValues.filter(
          (value) => value >= 3.9 && value <= 10,
        ).length;
        const lowGlucoseCount = glucoseValues.filter(
          (value) => value < 3.9,
        ).length;
        const weightRows = inPeriod.filter((item) => item.type === 'weight');
        const weightValues = weightRows
          .map((item) => Number(item.values.weightKg))
          .filter((value) => Number.isFinite(value));
        const latestWeight = weightValues[0] ?? null;
        const weightChange =
          weightValues.length > 1
            ? Math.round((latestWeight! - weightValues[weightValues.length - 1]) * 10) / 10
            : null;
        const otherRows = inPeriod.filter((item) => item.type === 'other');
        const latestOtherValue = (key: string): unknown => {
          for (const item of otherRows) {
            const value = item.values[key];
            if (value !== undefined && value !== null && value !== '') {
              return value;
            }
          }
          return null;
        };
        const memberAlerts = alerts.filter(
          (alert) =>
            alert.patientId === patient.id &&
            new Date(alert.createdAt).getTime() >= start.getTime(),
        );
        const seriousAlertCount = memberAlerts.filter((alert) =>
          ['S0', 'S1', 'S2'].includes(alert.severity),
        ).length;
        const guide = buildPartnerFollowUpGuide({
          patientName: patient.name,
          diseases: patient.diseases,
          age: baseline?.age,
          sex: baseline?.sex,
          bmi: baseline?.bmi,
          smokingStatus: baseline?.smokingStatus,
          alcoholUse: baseline?.alcoholUse,
        });
        const checkins = await this.store.listHealthActionCheckins(
          patient.id,
          weekKey,
        );
        const completedIndexes = new Set(
          checkins
            .filter((item) => item.completed)
            .map((item) => item.actionIndex),
        );
        const actionCompleted = guide.lifestyle.filter((_, index) =>
          completedIndexes.has(index),
        ).length;
        const actionTotal = guide.lifestyle.length;
        const nextService = appointments
          .filter((item) => item.patientVisible)
          .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
        const attention: string[] = [];
        if (inPeriod.length === 0) attention.push('本周暂无健康记录');
        if (bpValues.length && bpInTarget / bpValues.length < 0.7) {
          attention.push('血压达标率偏低');
        }
        if (lowGlucoseCount > 0) attention.push('有低血糖记录');
        if (seriousAlertCount > 0) attention.push('有需要关注的预警');
        if (actionTotal > 0 && actionCompleted / actionTotal < 0.5) {
          attention.push('健康行动完成率偏低');
        }
        return {
          ...base,
          shared: true,
          records: inPeriod.length,
          bpCount: bpValues.length,
          bpInTarget,
          bpRate: bpValues.length
            ? Math.round((bpInTarget / bpValues.length) * 100) / 100
            : null,
          glucoseCount: glucoseValues.length,
          glucoseAverage: glucoseValues.length
            ? Math.round(
                (glucoseValues.reduce((sum, value) => sum + value, 0) /
                  glucoseValues.length) *
                  10,
              ) / 10
            : null,
          lowGlucoseCount,
          glucoseInTarget,
          weightKg: latestWeight,
          weightChangeKg: weightChange,
          latestOtherAt: otherRows[0]?.measuredAt ?? null,
          latestOther: {
            hba1c: latestOtherValue('hba1c'),
            cPeptide: latestOtherValue('cPeptide'),
            totalCholesterol: latestOtherValue('totalCholesterol'),
            triglycerides: latestOtherValue('triglycerides'),
            ldl: latestOtherValue('ldl'),
            hdl: latestOtherValue('hdl'),
            uricAcid: latestOtherValue('uricAcid'),
          },
          alertCount: memberAlerts.length,
          seriousAlertCount,
          actionCompleted,
          actionTotal,
          tasksCompleted: careTasks.filter(
            (task) =>
              task.assignedToPatientId === patient.id &&
              task.status === 'completed' &&
              task.completedAt &&
              new Date(task.completedAt).getTime() >= start.getTime(),
          ).length,
          openFollowUps: followUps.filter((item) => !item.completedAt).length,
          planTitle: plan?.title ?? null,
          nextService: nextService
            ? {
                title: nextService.title,
                dueAt: nextService.dueAt,
              }
            : null,
          attention,
        };
      }),
    );
    const members = reports.filter(Boolean) as Array<Record<string, any>>;
    const shared = members.filter((member) => member.shared);
    const sum = (key: string) =>
      shared.reduce((total, member) => total + Number(member[key] ?? 0), 0);
    const bpCount = sum('bpCount');
    const bpInTarget = sum('bpInTarget');
    const glucoseCount = sum('glucoseCount');
    const actionTotal = sum('actionTotal');
    const actionCompleted = sum('actionCompleted');
    const attention = Array.from(
      new Set(
        members.flatMap((member) => member.attention as string[]),
      ),
    ).slice(0, 8);
    return {
      approved: state.approved,
      week: {
        start: start.toISOString(),
        end: now.toISOString(),
        label: '近 7 天',
      },
      generatedAt: now.toISOString(),
      summary: {
        members: members.length,
        sharedMembers: shared.length,
        records: sum('records'),
        bpCount,
        bpInTarget,
        bpRate: bpCount ? Math.round((bpInTarget / bpCount) * 100) / 100 : null,
        glucoseCount,
        lowGlucoseCount: sum('lowGlucoseCount'),
        alertCount: sum('alertCount'),
        seriousAlertCount: sum('seriousAlertCount'),
        actionCompleted,
        actionTotal,
        tasksCompleted: sum('tasksCompleted'),
        encouragementCount: sum('encouragementCount'),
      },
      members,
      attention,
      disclaimer:
        '家庭健康周报仅用于家庭健康管理参考，不替代医生诊断、处方或用药调整。',
    };
  }

  async adminList(user: AuthUser, status = 'pending') {
    let applications = await this.store.listFamilyApplications({
      status: status === 'all' ? undefined : status,
    });
    if (user.role === 'org_admin' && user.organizationId) {
      applications = applications.filter(
        (item) => item.organizationId === user.organizationId,
      );
    }
    return Promise.all(
      applications.map(async (application) => ({
        ...application,
        patientName:
          (await this.store.getPatient(application.patientId))?.name ?? '患者',
      })),
    );
  }

  async adminReview(
    user: AuthUser,
    id: string,
    dto: { approve: boolean; reason?: string },
  ) {
    const application = await this.store.getFamilyApplication(id);
    if (!application) throw new NotFoundException('家庭申请不存在');
    if (application.status !== 'pending') {
      throw new BadRequestException('该申请已处理');
    }
    if (
      user.role === 'org_admin' &&
      user.organizationId &&
      application.organizationId !== user.organizationId
    ) {
      throw new ForbiddenException('无权审核其他机构的申请');
    }
    const now = new Date().toISOString();
    if (!dto.approve) {
      const updated = await this.store.updateFamilyApplication(id, {
        status: 'rejected',
        reviewedBy: user.userId,
        reviewedAt: now,
        rejectReason: dto.reason?.trim() ?? '',
      });
      const patient = await this.store.getPatient(application.patientId);
      if (patient?.userId) {
        await this.store.addNotification({
          userId: patient.userId,
          title: '家庭健康管理申请未通过',
          body: dto.reason?.trim() || '请联系管理机构了解详情。',
          patientId: patient.id,
          link: '/family',
        });
      }
      return updated;
    }
    const familyId = randomUUID();
    const updated = await this.store.updateFamilyApplication(id, {
      status: 'approved',
      familyId,
      reviewedBy: user.userId,
      reviewedAt: now,
    });
    const patient = await this.store.getPatient(application.patientId);
    if (patient) {
      await this.store.createFamilyMember({
        tenantId: patient.tenantId,
        familyId,
        ownerPatientId: patient.id,
        patientId: patient.id,
        relationship: '本人',
        createdBy: user.userId,
      });
      if (patient.userId) {
        await this.store.addNotification({
          userId: patient.userId,
          title: '家庭健康管理已开通',
          body: '您可以添加家庭成员，共同参与健康管理。',
          patientId: patient.id,
          link: '/family',
        });
      }
    }
    await this.store.addAudit({
      tenantId: application.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'family.application.approve',
      resourceType: 'family_application',
      resourceId: id,
      patientId: application.patientId,
      purpose: 'admin',
      result: 'success',
    });
    return updated;
  }
}
