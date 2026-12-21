import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomInt } from 'node:crypto';
import { readSheet } from 'read-excel-file/node';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';
import {
  organizationTree,
  scopedOrganizationIds,
  type OrganizationNode,
} from '../common/org-scope';
import {
  CreatePatientInviteDto,
  PathwayPreviewDto,
  UpdateFamilyMemberDto,
  UpdatePatientBasicDto,
} from './patient-invite.dto';
import { buildChronicPathway } from './chronic-pathway';
import { normalizeIdNumber } from '../common/id-number';
import { hashPassword } from '../common/password.util';
import {
  PATIENT_DEFAULT_PASSWORD,
  PATIENT_PASSWORD_RESET_PENDING,
} from '../common/password-reset';

@Injectable()
export class PatientInviteService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private organizationName(id?: string, tree?: OrganizationNode[]) {
    return (
      tree?.find((org) => org.id === id)?.name ??
      this.config.organizations.find((org) => org.id === id)?.name
    );
  }

  private async organizationScope(user: AuthUser) {
    const tree = await organizationTree(this.store, this.config);
    return scopedOrganizationIds(tree, user);
  }

  private async assertOrganizationScope(
    user: AuthUser,
    organizationId: string,
  ) {
    const scope = await this.organizationScope(user);
    if (scope && !scope.has(organizationId)) {
      throw new ForbiddenException('Organization is outside your scope');
    }
  }

  private view(
    invite: {
      id: string;
      name: string;
      phone?: string;
      organizationId: string;
      expiresAt: string;
      usedAt?: string;
      revokedAt?: string;
      patientId?: string;
      serviceTier?: string;
      servicePackageId?: string;
      servicePackageName?: string;
      serviceDurationMonths?: number;
      createdAt: string;
    },
    tree?: OrganizationNode[],
  ) {
    const status = invite.usedAt
      ? 'used'
      : invite.revokedAt
        ? 'revoked'
        : new Date(invite.expiresAt).getTime() <= Date.now()
          ? 'expired'
          : 'pending';
    return {
      id: invite.id,
      name: invite.name,
      phone: (invite.phone ?? '').replace(
        /^(\d{3})\d{4}(\d{4})$/,
        '$1****$2',
      ),
      organizationId: invite.organizationId,
      organizationName: this.organizationName(invite.organizationId, tree),
      status,
      expiresAt: invite.expiresAt,
      patientId: invite.patientId,
      usedAt: invite.usedAt,
      revokedAt: invite.revokedAt,
      serviceTier: invite.serviceTier ?? 'free',
      servicePackageId: invite.servicePackageId,
      servicePackageName: invite.servicePackageName,
      serviceDurationMonths: invite.serviceDurationMonths,
      createdAt: invite.createdAt,
    };
  }

  async organizations(user: AuthUser) {
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    // Patient enrollment normally happens at a hospital / primary-care / site
    // / clinic node. A medical-group administrator is bound to the parent
    // `network` node; if that group has no child site yet, the administrator
    // must still be able to enroll patients at the group node as a fallback.
    const enrollmentTypes = new Set([
      'hospital',
      'primary_care',
      'site',
      'clinic',
    ]);
    return tree
      .filter(
        (org) =>
          (enrollmentTypes.has(org.type) ||
            (org.type === 'network' && org.id === user.organizationId)) &&
          (!scope || scope.has(org.id)),
      )
      .map((org) => ({ id: org.id, name: org.name, type: org.type }));
  }

  private normalizeManagementCategories(categories?: string[]) {
    if (categories === undefined) return undefined;
    const allowed = new Set([
      'hypertension',
      'diabetes',
      'dyslipidemia',
      'hyperuricemia',
      'obesity',
      'coronary_heart_disease',
      'stroke',
      'heart_failure',
      'atrial_fibrillation',
      'peripheral_artery_disease',
      'chronic_kidney_disease',
      'osteoporosis',
      'fatty_liver',
      'copd',
      'asthma',
      'sleep_apnea',
      'thyroid_disease',
      'cognitive_impairment',
      'depression',
      'rheumatoid_arthritis',
      'suboptimal_health',
      'health_management',
    ]);
    if (categories.some((item) => !allowed.has(item))) {
      throw new BadRequestException('管理分类不正确');
    }
    const general = categories.filter((item) =>
      ['suboptimal_health', 'health_management'].includes(item),
    );
    if (general.length > 1) {
      throw new BadRequestException('亚健康状态与健康管理不能同时选择');
    }
    if (general.length > 0 && categories.length > general.length) {
      throw new BadRequestException('一般管理分类不能与疾病管理分类同时选择');
    }
    return Array.from(new Set(categories));
  }

  private monthsBetween(startAt?: string, endAt?: string): number {
    if (!startAt || !endAt) return 3;
    const days =
      (new Date(endAt).getTime() - new Date(startAt).getTime()) / 86_400_000;
    return [3, 6, 12].reduce((best, value) =>
      Math.abs(value * 30.44 - days) < Math.abs(best * 30.44 - days)
        ? value
        : best,
    );
  }

  private async updatePatientService(
    user: AuthUser,
    patientId: string,
    dto: UpdatePatientBasicDto | UpdateFamilyMemberDto,
  ) {
    if (dto.serviceTier === undefined) return;
    const existing = await this.store.getPatientServiceSubscription(patientId);
    if (dto.serviceTier === 'free') {
      await this.store.upsertPatientServiceSubscription({
        patientId,
        tier: 'free',
        startAt: existing?.startAt ?? new Date().toISOString(),
        status: 'free',
        benefitFrequencies: {},
      });
    } else {
      if (!dto.servicePackageId) {
        throw new BadRequestException('选择付费服务后必须选择服务套餐');
      }
      const duration = dto.serviceDurationMonths ?? 3;
      if (![3, 6, 12].includes(duration)) {
        throw new BadRequestException('服务周期不正确');
      }
      const servicePackage = await this.store.getServicePackage(
        dto.servicePackageId,
      );
      if (!servicePackage || servicePackage.status !== 'active') {
        throw new BadRequestException('服务套餐不存在或已停用');
      }
      const startAt =
        existing?.tier === 'paid' && existing.startAt
          ? existing.startAt
          : new Date().toISOString();
      const end = new Date(startAt);
      end.setMonth(end.getMonth() + duration);
      await this.store.upsertPatientServiceSubscription({
        patientId,
        tier: 'paid',
        packageId: servicePackage.id,
        packageCode: servicePackage.code,
        packageName: servicePackage.name,
        startAt,
        endAt: end.toISOString(),
        status: 'active',
        benefitFrequencies: servicePackage.benefitFrequencies ?? {},
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.service.update',
      resourceType: 'patient_service_subscription',
      patientId,
      purpose: 'admin',
      result: 'success',
      reason: `tier:${dto.serviceTier}`,
    });
  }

  private async saveManagementCategories(
    patientId: string,
    categories: string[],
  ) {
    const baseline = await this.store.getBaseline(patientId);
    await this.store.upsertBaseline({
      patientId,
      age: baseline?.age,
      contactPhone: baseline?.contactPhone,
      currentAddress: baseline?.currentAddress,
      heightCm: baseline?.heightCm,
      weightKg: baseline?.weightKg,
      waistCm: baseline?.waistCm,
      sex: baseline?.sex,
      bmi: baseline?.bmi,
      smokingStatus: baseline?.smokingStatus,
      alcoholUse: baseline?.alcoholUse,
      allergies: baseline?.allergies ?? [],
      familyHistory: baseline?.familyHistory ?? [],
      characteristics: baseline?.characteristics ?? [],
      managementCategories: categories,
    });
  }

  private async familySummary(patientId?: string) {
    if (!patientId) return null;
    const membership = await this.store.getFamilyMember(patientId);
    const familyId = membership?.familyId;
    if (!familyId) return null;
    const members = await this.store.listFamilyMembers({ familyId });
    const details = await Promise.all(
      members.map(async (member) => {
        const patient = await this.store.getPatient(member.patientId);
        return {
          patientId: member.patientId,
          name: patient?.name ?? member.patientName ?? '家庭成员',
          relationship: member.relationship,
          isSelf: member.patientId === patientId,
        };
      }),
    );
    return {
      familyId,
      memberCount: details.length,
      currentRelationship: membership?.relationship ?? null,
      members: details,
    };
  }

  async list(user: AuthUser) {
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    const scoped = (await this.store.listPatientInvites()).filter(
      (invite) => !scope || scope.has(invite.organizationId),
    );
    const result = [];
    for (const invite of scoped) {
      let current = invite;
      const pending =
        !invite.usedAt &&
        !invite.revokedAt &&
        new Date(invite.expiresAt).getTime() > Date.now();
      if (pending && invite.phone) {
        const userRow = await this.store.findUserByPhone(invite.phone);
        const patient = userRow?.patientId
          ? await this.store.getPatient(userRow.patientId)
          : userRow
            ? await this.store.getPatientByUserId(userRow.id)
            : undefined;
        if (patient) {
          current =
            (await this.store.markPatientInviteUsed(invite.id, patient.id)) ??
            invite;
        }
      }
      const subscription = current.patientId
        ? await this.store.getPatientServiceSubscription(current.patientId)
        : undefined;
      // The patient master record is authoritative after an admin edits the
      // profile. Keeps an old invite snapshot from showing the previous name.
      const currentPatient = current.patientId
        ? await this.store.getPatient(current.patientId)
        : undefined;
      const display = currentPatient
        ? {
            ...current,
            name: currentPatient.name || current.name,
            phone: currentPatient.phone ?? current.phone,
          }
        : current;
      result.push({
        ...this.view(display, tree),
        service: {
          tier: subscription?.tier ?? current.serviceTier ?? 'free',
          packageName: subscription?.packageName ?? current.servicePackageName,
          startAt: subscription?.startAt,
          endAt: subscription?.endAt,
          status:
            subscription?.status ??
            ((current.serviceTier ?? 'free') === 'paid' ? 'pending' : 'free'),
        },
        family: await this.familySummary(current.patientId),
      });
    }
    return result;
  }

  previewPathway(dto: PathwayPreviewDto) {
    return buildChronicPathway({
      diseases: dto.diseases ?? [],
      characteristics: dto.characteristics ?? [],
      managementCategories: dto.managementCategories ?? [],
      age: dto.age,
      sex: dto.sex,
    });
  }

  async create(user: AuthUser, dto: CreatePatientInviteDto) {
    const tree = await organizationTree(this.store, this.config);
    const organization = tree.find((org) => org.id === dto.organizationId);
    if (!organization) throw new BadRequestException('Organization not found');
    await this.assertOrganizationScope(user, organization.id);
    if (await this.store.findUserByPhone(dto.phone)) {
      throw new ConflictException(
        '该手机号已存在患者账号，请在下方患者列表使用“编辑资料”补录身份证号，或为患者生成重置码',
      );
    }
    if (dto.idNumber) {
      const idOwner = await this.store.findUserByIdNumber(dto.idNumber);
      if (idOwner) {
        throw new ConflictException('该身份证号已绑定其他患者账号');
      }
      const idHash = createHash('sha256')
        .update(normalizeIdNumber(dto.idNumber))
        .digest('hex');
      const existingPatient = await this.store.findPatientByIdHash(idHash);
      if (existingPatient) {
        throw new ConflictException(
          `患者主索引已存在（${existingPatient.id}），请勿重复建档；请通过共管授权或患者移交加入现有档案`,
        );
      }
    }
    const managementCategories = this.normalizeManagementCategories(
      dto.managementCategories,
    );
    if (
      (dto.diseases ?? []).length === 0 &&
      (managementCategories ?? []).length === 0
    ) {
      throw new BadRequestException(
        '请选择疾病管理分类或一般管理分类，任选其一即可',
      );
    }
    let serviceTier: 'free' | 'paid' = dto.serviceTier === 'paid' ? 'paid' : 'free';
    let servicePackage:
      | Awaited<ReturnType<typeof this.store.getServicePackage>>
      | undefined;
    let serviceDurationMonths: number | undefined;
    if (serviceTier === 'paid') {
      if (!dto.servicePackageId) {
        throw new BadRequestException('选择付费服务后必须选择服务套餐');
      }
      serviceDurationMonths = dto.serviceDurationMonths ?? 3;
      if (![3, 6, 12].includes(serviceDurationMonths)) {
        throw new BadRequestException('服务周期不正确');
      }
      servicePackage = await this.store.getServicePackage(dto.servicePackageId);
      if (!servicePackage || servicePackage.status !== 'active') {
        throw new BadRequestException('服务套餐不存在或已停用');
      }
    } else {
      serviceTier = 'free';
    }
    const code = String(randomInt(10000000, 100000000));
    const birthDate = dto.birthDate ? new Date(dto.birthDate) : undefined;
    const age = birthDate
      ? Math.max(
          0,
          Math.floor(
            (Date.now() - birthDate.getTime()) / (365.25 * 24 * 3600_000),
          ),
        )
      : undefined;
    const pathway = buildChronicPathway({
      diseases: dto.diseases ?? [],
      characteristics: dto.characteristics ?? [],
      managementCategories: managementCategories ?? [],
      age,
      sex: dto.sex,
    });
    const expiresAt = new Date(
      Date.now() + (dto.expiresHours ?? 72) * 3600_000,
    ).toISOString();
    const invite = await this.store.createPatientInvite({
      name: dto.name.trim(),
      phone: dto.phone,
      organizationId: organization.id,
      diseases: dto.diseases ?? [],
      characteristics: dto.characteristics ?? [],
      managementCategories: managementCategories ?? [],
      birthDate: dto.birthDate,
      sex: dto.sex,
      idHash: dto.idNumber
        ? createHash('sha256').update(normalizeIdNumber(dto.idNumber)).digest('hex')
        : undefined,
      codeHash: createHash('sha256').update(code).digest('hex'),
      serviceTier,
      servicePackageId: servicePackage?.id,
      servicePackageCode: servicePackage?.code,
      servicePackageName: servicePackage?.name,
      serviceDurationMonths,
      expiresAt,
      createdBy: user.userId,
    });
    await this.store.savePatientInvitePathway(invite.id, {
      version: pathway.version,
      pathway: pathway as unknown as Record<string, unknown>,
    });
    // Pre-registration creates a usable patient account immediately.
    // The patient signs in with the registered phone and the default password.
    const patient = await this.store.createPatientAccount({
      name: dto.name.trim(),
      phone: dto.phone,
      diseases: dto.diseases ?? [],
      organizationId: organization.id,
      regionCode: '440106',
      birthDate: dto.birthDate,
      sex: dto.sex,
      idHash: dto.idNumber
        ? createHash('sha256')
            .update(normalizeIdNumber(dto.idNumber))
            .digest('hex')
        : undefined,
    });
    await this.store.upsertBaseline({
      patientId: patient.id,
      allergies: [],
      familyHistory: [],
      characteristics: dto.characteristics ?? [],
      managementCategories: managementCategories ?? [],
    });
    await this.store.setUserPassword(
      patient.userId,
      hashPassword('12345678'),
    );
    const serviceStart = new Date();
    if (serviceTier === 'paid' && servicePackage) {
      const serviceEnd = new Date(serviceStart);
      serviceEnd.setMonth(
        serviceEnd.getMonth() + (serviceDurationMonths ?? 3),
      );
      await this.store.upsertPatientServiceSubscription({
        patientId: patient.id,
        tier: 'paid',
        packageId: servicePackage.id,
        packageCode: servicePackage.code,
        packageName: servicePackage.name,
        startAt: serviceStart.toISOString(),
        endAt: serviceEnd.toISOString(),
        status: 'active',
        benefitFrequencies: servicePackage.benefitFrequencies ?? {},
      });
    } else {
      await this.store.upsertPatientServiceSubscription({
        patientId: patient.id,
        tier: 'free',
        startAt: serviceStart.toISOString(),
        status: 'free',
      });
    }
    const usedInvite = await this.store.markPatientInviteUsed(
      invite.id,
      patient.id,
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.account.create',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
    });
    return {
      invite: this.view(usedInvite ?? invite, tree),
      patientId: patient.id,
      defaultPassword: '12345678',
    };
  }

  private async patientForAdmin(patientId: string) {
    const patient =
      (await this.store.getPatient(patientId)) ??
      (await this.store.getPatientById(patientId));
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  private async assertPatientScope(user: AuthUser, patient: { organizationId?: string; residentOrgId?: string }) {
    const scope = await this.organizationScope(user);
    if (
      scope &&
      !(
        (patient.organizationId && scope.has(patient.organizationId)) ||
        (patient.residentOrgId && scope.has(patient.residentOrgId))
      )
    ) {
      throw new NotFoundException('Patient not found');
    }
  }

  async lookupPatientByPhone(user: AuthUser, phone: string) {
    const normalized = String(phone ?? '').trim();
    if (!/^1\d{10}$/.test(normalized)) {
      throw new BadRequestException('请输入 11 位手机号');
    }
    const userRow = await this.store.findUserByPhone(normalized);
    const patient = userRow?.patientId
      ? await this.patientForAdmin(userRow.patientId)
      : userRow
        ? await this.store.getPatientByUserId(userRow.id)
        : undefined;
    if (!patient) {
      throw new NotFoundException('未找到该手机号对应的患者账号');
    }
    await this.assertPatientScope(user, patient);
    return this.patientProfile(user, patient.id);
  }

  async patientProfile(user: AuthUser, patientId: string) {
    const patient = await this.patientForAdmin(patientId);
    await this.assertPatientScope(user, patient);
    const userRow = patient.userId
      ? await this.store.findUserById(patient.userId)
      : undefined;
    const tree = await organizationTree(this.store, this.config);
    const baseline = await this.store.getBaseline(patient.id);
    const subscription = await this.store.getPatientServiceSubscription(
      patient.id,
    );
    return {
      patientId: patient.id,
      name: patient.name,
      phone: userRow?.phone ?? patient.phone ?? '',
      sex: patient.sex ?? 'unknown',
      birthDate: patient.birthDate ?? '',
      organizationId: patient.organizationId ?? '',
      organizationName: patient.organizationId
        ? this.organizationName(patient.organizationId, tree)
        : '',
      hasIdNumber: Boolean(await this.store.getPatientIdHash(patient.id)),
      managementCategories: baseline?.managementCategories ?? [],
      serviceTier: subscription?.tier ?? 'free',
      servicePackageId: subscription?.packageId ?? '',
      servicePackageName: subscription?.packageName ?? '',
      serviceDurationMonths: this.monthsBetween(
        subscription?.startAt,
        subscription?.endAt,
      ),
      serviceStartAt: subscription?.startAt ?? '',
      serviceEndAt: subscription?.endAt ?? '',
      serviceStatus: subscription?.status ?? 'free',
    };
  }

  async familyMemberProfile(user: AuthUser, patientId: string) {
    const patient = await this.patientForAdmin(patientId);
    await this.assertPatientScope(user, patient);
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership) {
      throw new NotFoundException('该患者尚未开通家庭健康管理');
    }
    const members = await this.store.listFamilyMembers({
      familyId: membership.familyId,
    });
    const userRow = patient.userId
      ? await this.store.findUserById(patient.userId)
      : undefined;
    const baseline = await this.store.getBaseline(patient.id);
    const subscription = await this.store.getPatientServiceSubscription(
      patient.id,
    );
    return {
      patientId: patient.id,
      familyId: membership.familyId,
      familyMemberCount: members.length,
      name: patient.name,
      relationship: membership.relationship,
      isOwner: membership.relationship === '本人',
      sex: patient.sex ?? 'unknown',
      birthDate: patient.birthDate ?? '',
      managementCategories: baseline?.managementCategories ?? [],
      phone: userRow?.phone ?? patient.phone ?? '',
      serviceTier: subscription?.tier ?? 'free',
      servicePackageId: subscription?.packageId ?? '',
      servicePackageName: subscription?.packageName ?? '',
      serviceDurationMonths: this.monthsBetween(
        subscription?.startAt,
        subscription?.endAt,
      ),
      serviceStartAt: subscription?.startAt ?? '',
      serviceEndAt: subscription?.endAt ?? '',
      serviceStatus: subscription?.status ?? 'free',
    };
  }

  async updateFamilyMemberProfile(
    user: AuthUser,
    patientId: string,
    dto: UpdateFamilyMemberDto,
  ) {
    const patient = await this.patientForAdmin(patientId);
    await this.assertPatientScope(user, patient);
    const membership = await this.store.getFamilyMember(patient.id);
    if (!membership) {
      throw new NotFoundException('该患者尚未开通家庭健康管理');
    }
    if (
      dto.relationship !== undefined &&
      membership.relationship === '本人' &&
      dto.relationship !== '本人'
    ) {
      throw new BadRequestException('家庭本人的关系不可修改');
    }
    if (dto.phone) {
      const phoneOwner = await this.store.findUserByPhone(dto.phone);
      if (phoneOwner && phoneOwner.id !== patient.userId) {
        throw new BadRequestException('该手机号已被其他账号使用');
      }
    }
    if (dto.name || dto.sex || dto.birthDate || dto.phone) {
      await this.store.updatePatientBasicInfo(patient.id, {
        name: dto.name?.trim(),
        phone: dto.phone,
        sex: dto.sex,
        birthDate: dto.birthDate,
      });
    }
    if (dto.relationship !== undefined) {
      await this.store.updateFamilyMember(membership.id, {
        relationship: dto.relationship.trim(),
      });
    }
    const categories = this.normalizeManagementCategories(
      dto.managementCategories,
    );
    if (categories !== undefined) {
      await this.saveManagementCategories(patient.id, categories);
    }
    await this.updatePatientService(user, patient.id, dto);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.family_member.update',
      resourceType: 'family_member',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
      reason: `fields:${Object.keys(dto)
        .filter((key) => (dto as Record<string, unknown>)[key] !== undefined)
        .join(',')}`,
    });
    return this.familyMemberProfile(user, patient.id);
  }

  async updatePatientProfile(
    user: AuthUser,
    patientId: string,
    dto: UpdatePatientBasicDto,
  ) {
    const patient = await this.patientForAdmin(patientId);
    await this.assertPatientScope(user, patient);
    if (dto.organizationId) {
      const tree = await organizationTree(this.store, this.config);
      const organization = tree.find((item) => item.id === dto.organizationId);
      if (!organization) throw new BadRequestException('Organization not found');
      await this.assertOrganizationScope(user, organization.id);
    }
    if (dto.phone) {
      const existing = await this.store.findUserByPhone(dto.phone);
      if (existing && existing.id !== patient.userId) {
        throw new BadRequestException('该手机号已被其他账号使用');
      }
    }
    if (dto.idNumber) {
      const idOwner = await this.store.findUserByIdNumber(dto.idNumber);
      if (idOwner && idOwner.id !== patient.userId) {
        throw new ConflictException('该身份证号已绑定其他患者账号');
      }
      const idHash = createHash('sha256')
        .update(normalizeIdNumber(dto.idNumber))
        .digest('hex');
      const existingPatient = await this.store.findPatientByIdHash(idHash);
      if (existingPatient && existingPatient.id !== patient.id) {
        throw new ConflictException(
          `患者主索引已存在（${existingPatient.id}），不能重复绑定身份证号`,
        );
      }
    }
    const updated = await this.store.updatePatientBasicInfo(patient.id, {
      name: dto.name,
      phone: dto.phone,
      sex: dto.sex,
      birthDate: dto.birthDate,
      organizationId: dto.organizationId,
      idHash: dto.idNumber
        ? createHash('sha256').update(normalizeIdNumber(dto.idNumber)).digest('hex')
        : undefined,
    });
    if (!updated) throw new NotFoundException('Patient not found');
    const categories = this.normalizeManagementCategories(
      dto.managementCategories,
    );
    if (categories !== undefined) {
      await this.saveManagementCategories(patient.id, categories);
    }
    await this.updatePatientService(user, patient.id, dto);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.profile.update',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
      reason: `fields:${Object.keys(dto)
        .filter((key) => (dto as Record<string, unknown>)[key] !== undefined)
        .join(',')}`,
    });
    return this.patientProfile(user, patient.id);
  }

  async passwordResetRequests(user: AuthUser) {
    const users = await this.store.listUsers();
    const requests: Array<{
      patientId: string;
      name: string;
      phone: string;
      expiresAt: string;
    }> = [];
    for (const account of users) {
      if (
        account.role !== 'patient' ||
        account.passwordResetHash !== PATIENT_PASSWORD_RESET_PENDING ||
        !account.passwordResetExpiresAt ||
        new Date(account.passwordResetExpiresAt).getTime() < Date.now()
      ) {
        continue;
      }
      const patient = await this.store.getPatientByUserId(account.id);
      if (!patient) continue;
      try {
        await this.assertPatientScope(user, patient);
      } catch {
        continue;
      }
      requests.push({
        patientId: patient.id,
        name: patient.name,
        phone: account.phone,
        expiresAt: account.passwordResetExpiresAt,
      });
    }
    return requests;
  }

  async approvePasswordReset(user: AuthUser, patientId: string) {
    const patient = await this.patientForAdmin(patientId);
    await this.assertPatientScope(user, patient);
    const account = await this.store.findUserById(patient.userId);
    if (
      !account ||
      account.passwordResetHash !== PATIENT_PASSWORD_RESET_PENDING
    ) {
      throw new BadRequestException('没有待处理的重置申请');
    }
    await this.store.setUserPassword(
      patient.userId,
      hashPassword(PATIENT_DEFAULT_PASSWORD),
    );
    await this.store.bumpTokenVersion(patient.userId);
    await this.store.clearPasswordReset(patient.userId);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.password_reset.approve',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
    });
    return { password: PATIENT_DEFAULT_PASSWORD };
  }

  async resetPatientPassword(user: AuthUser, patientId: string) {
    const patient = await this.patientForAdmin(patientId);
    await this.assertPatientScope(user, patient);
    await this.store.setUserPassword(
      patient.userId,
      hashPassword(PATIENT_DEFAULT_PASSWORD),
    );
    await this.store.bumpTokenVersion(patient.userId);
    await this.store.clearPasswordReset(patient.userId);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.password_reset.admin_reset',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'admin',
      result: 'success',
    });
    return { password: PATIENT_DEFAULT_PASSWORD };
  }

  private async readImportRows(
    buffer: Buffer,
  ): Promise<Array<Record<string, unknown>>> {
    let rows: unknown[][];
    try {
      const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b;
      rows = isZip
        ? ((await readSheet(buffer)) as unknown[][])
        : this.parseCsv(buffer.toString('utf8'));
    } catch {
      throw new BadRequestException('无法解析 Excel/CSV 文件');
    }
    if (!rows.length) throw new BadRequestException('Excel is empty');
    const headers = (rows[0] ?? []).map((value) =>
      String(value ?? '')
        .replace(/^\uFEFF/, '')
        .trim(),
    );
    if (!headers.length) throw new BadRequestException('Excel has no header');
    if (rows.length - 1 > 200) {
      throw new BadRequestException('A single import is limited to 200 rows');
    }
    return rows
      .slice(1)
      .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''))
      .map((row) => {
        const item: Record<string, unknown> = {};
        headers.forEach((header, index) => {
          if (header) item[header] = row[index] ?? '';
        });
        return item;
      });
  }

  private parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (char === '"' && text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
        } else {
          cell += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === ',') {
        row.push(cell);
        cell = '';
      } else if (char === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (char !== '\r') {
        cell += char;
      }
    }
    if (cell !== '' || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  async importExcel(user: AuthUser, organizationId: string, buffer: Buffer) {
    const tree = await organizationTree(this.store, this.config);
    const organization = tree.find((org) => org.id === organizationId);
    if (!organization) throw new BadRequestException('Organization not found');
    await this.assertOrganizationScope(user, organization.id);
    const source = await this.readImportRows(buffer);
    if (source.length === 0) throw new BadRequestException('Excel is empty');
    if (source.length > 200) {
      throw new BadRequestException('A single import is limited to 200 rows');
    }
    const normalized = source.map((row) => {
      const value = (names: string[]) => {
        for (const [key, raw] of Object.entries(row)) {
          const normalizedKey = String(key)
            .replace(/^\uFEFF/, '')
            .trim();
          if (names.includes(normalizedKey)) return raw;
        }
        return '';
      };
      const rawDiseases = String(value(['病种', '管理分类', 'diseases']));
      const diseaseMap: Record<string, string> = {
        高血压: 'HTN',
        糖尿病: 'T2DM',
        '2型糖尿病': 'T2DM',
        '2 型糖尿病': 'T2DM',
        血脂异常: 'dyslipidemia',
        慢性肾脏病: 'CKD',
        冠心病: 'coronary_heart_disease',
        脑卒中: 'stroke',
        慢阻肺: 'copd',
        '慢性阻塞性肺疾病': 'copd',
        心力衰竭: 'heart_failure',
        房颤: 'atrial_fibrillation',
        心房颤动: 'atrial_fibrillation',
        痛风: 'hyperuricemia',
        高尿酸血症: 'hyperuricemia',
        骨质疏松: 'osteoporosis',
        骨质疏松症: 'osteoporosis',
        脂肪肝: 'fatty_liver',
        脂肪性肝病: 'fatty_liver',
        哮喘: 'asthma',
        支气管哮喘: 'asthma',
        甲状腺疾病: 'thyroid_disease',
        认知障碍: 'cognitive_impairment',
        抑郁: 'depression',
        抑郁症: 'depression',
        抑郁障碍: 'depression',
        类风湿关节炎: 'rheumatoid_arthritis',
        肥胖: 'obesity',
        肥胖症: 'obesity',
        睡眠呼吸暂停: 'sleep_apnea',
        外周动脉疾病: 'peripheral_artery_disease',
        HTN: 'HTN',
        T2DM: 'T2DM',
        CKD: 'CKD',
        dyslipidemia: 'dyslipidemia',
        coronary_heart_disease: 'coronary_heart_disease',
        stroke: 'stroke',
        copd: 'copd',
        heart_failure: 'heart_failure',
        atrial_fibrillation: 'atrial_fibrillation',
        hyperuricemia: 'hyperuricemia',
        osteoporosis: 'osteoporosis',
        fatty_liver: 'fatty_liver',
        asthma: 'asthma',
        thyroid_disease: 'thyroid_disease',
        cognitive_impairment: 'cognitive_impairment',
        depression: 'depression',
        rheumatoid_arthritis: 'rheumatoid_arthritis',
        obesity: 'obesity',
        sleep_apnea: 'sleep_apnea',
        peripheral_artery_disease: 'peripheral_artery_disease',
      };
      const diseases = rawDiseases
        .split(/[、,，/|]/)
        .map((item) => diseaseMap[item.trim()] ?? item.trim())
        .filter(Boolean);
      const rawBirth = value(['出生日期', 'birthDate']);
      let birthDate: string | undefined;
      if (rawBirth instanceof Date) {
        birthDate = rawBirth.toISOString().slice(0, 10);
      } else if (typeof rawBirth === 'number') {
        const parsed = new Date(
          Date.UTC(1899, 11, 30) + rawBirth * 86_400_000,
        );
        birthDate = parsed.toISOString().slice(0, 10);
      } else if (rawBirth) {
        birthDate = String(rawBirth).trim();
      }
      const rawSex = String(value(['性别', 'sex'])).trim();
      const sex =
        {
          男: 'male',
          女: 'female',
          未知: 'unknown',
          未说明: 'other',
          male: 'male',
          female: 'female',
          other: 'other',
          unknown: 'unknown',
        }[rawSex] ?? undefined;
      return {
        name: String(value(['姓名', 'name'])).trim(),
        phone: String(value(['手机号', '联系电话', 'phone'])).trim(),
        diseases,
        birthDate,
        sex,
        idNumber: String(value(['身份证号', 'idNumber'])).trim() || undefined,
      };
    });

    const rows: Array<{ row: number; name: string; phone: string; defaultPassword: string }> = [];
    const errors: Array<{ row: number; message: string }> = [];
    for (let index = 0; index < normalized.length; index += 1) {
      const item = normalized[index];
      const rowNumber = index + 2;
      if (!item.name || !item.phone) {
        errors.push({ row: rowNumber, message: '姓名和手机号必填' });
        continue;
      }
      try {
        const created = await this.create(user, {
          name: item.name,
          phone: item.phone,
          organizationId,
          diseases: item.diseases,
          birthDate: item.birthDate,
          sex: item.sex,
          idNumber: item.idNumber,
        });
        rows.push({
          row: rowNumber,
          name: item.name,
          phone: item.phone,
          defaultPassword: created.defaultPassword,
        });
      } catch (error) {
        errors.push({
          row: rowNumber,
          message:
            error instanceof Error ? error.message : '导入该行失败',
        });
      }
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.invite.import',
      resourceType: 'patient_invite',
      purpose: 'admin',
      result: 'success',
    });
    return {
      total: normalized.length,
      imported: rows.length,
      failed: errors.length,
      rows,
      errors,
    };
  }

  async reissue(user: AuthUser, id: string) {
    const existing = (await this.store.listPatientInvites()).find(
      (item) => item.id === id,
    );
    if (!existing) throw new NotFoundException('Patient invite not found');
    await this.assertOrganizationScope(user, existing.organizationId);
    if (existing.usedAt || existing.patientId) {
      throw new BadRequestException('该邀请已激活，请直接编辑患者资料或重置密码');
    }
    const code = String(randomInt(10000000, 100000000));
    const expiresAt = new Date(Date.now() + 72 * 3600_000).toISOString();
    const invite = await this.store.refreshPatientInvite(
      id,
      createHash('sha256').update(code).digest('hex'),
      expiresAt,
    );
    if (!invite) throw new NotFoundException('Patient invite not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.invite.reissue',
      resourceType: 'patient_invite',
      purpose: 'admin',
      result: 'success',
    });
    const tree = await organizationTree(this.store, this.config);
    return { invite: this.view(invite, tree), code };
  }

  async revoke(user: AuthUser, id: string) {
    const existing = (await this.store.listPatientInvites()).find(
      (item) => item.id === id,
    );
    if (!existing) throw new NotFoundException('Patient invite not found');
    await this.assertOrganizationScope(user, existing.organizationId);
    const invite = await this.store.revokePatientInvite(id);
    if (!invite) throw new NotFoundException('Patient invite not found');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.invite.revoke',
      resourceType: 'patient_invite',
      purpose: 'admin',
      result: 'success',
    });
    const tree = await organizationTree(this.store, this.config);
    return this.view(invite, tree);
  }
}
