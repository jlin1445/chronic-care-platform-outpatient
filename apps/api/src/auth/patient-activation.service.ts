import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import { StoreService } from '../store/store.service';
import { JwtPayload } from '../common/auth.types';
import { hashPassword } from '../common/password.util';
import { ActivatePatientDto } from './auth.dto';
import {
  buildChronicPathway,
  diseaseLabel,
} from '../admin/chronic-pathway';

@Injectable()
export class PatientActivationService {
  private readonly logger = new Logger(PatientActivationService.name);

  constructor(
    private readonly store: StoreService,
    private readonly jwt: JwtService,
  ) {}

  async activate(dto: ActivatePatientDto) {
    return this.activateInner(dto);
  }

  private maskPhone(phone: string) {
    return phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
  }

  private async activateInner(dto: ActivatePatientDto) {
    const maskedPhone = this.maskPhone(dto.phone);
    const existingUser = await this.store.findUserByPhone(dto.phone);
    if (existingUser) {
      const existingPatient = await this.store.getPatientByUserId(
        existingUser.id,
      );
      const orphanPatientUser =
        existingUser.role === 'patient' &&
        !existingUser.passwordHash &&
        !existingPatient;
      if (
        !orphanPatientUser ||
        !(await this.store.deleteOrphanPatientUser(existingUser.id))
      ) {
        this.logger.warn(
          `Patient activation rejected: phone=${maskedPhone} reason=already_registered`,
        );
        throw new ConflictException(
          '该手机号已注册，请直接使用密码登录或重置密码',
        );
      }
    }
    const invite = await this.store.findActivePatientInvite(
      dto.phone,
      createHash('sha256').update(dto.code).digest('hex'),
    );
    if (!invite) {
      this.logger.warn(
        `Patient activation rejected: phone=${maskedPhone} reason=invite_not_found`,
      );
      throw new BadRequestException(
        '邀请码无效、已使用或已过期，请联系医护重新生成',
      );
    }
    const patient = await this.store.createPatientAccount({
      name: invite.name,
      phone: dto.phone,
      diseases: invite.diseases,
      organizationId: invite.organizationId,
      regionCode: '440106',
      birthDate: invite.birthDate,
      sex: invite.sex,
      idHash: invite.idHash,
    });
    await this.store.upsertBaseline({
      patientId: patient.id,
      allergies: [],
      familyHistory: [],
      characteristics: invite.characteristics ?? [],
      managementCategories: invite.managementCategories ?? [],
    });
    await this.store.setUserPassword(
      patient.userId,
      hashPassword(dto.password),
    );
    await this.store.grantConsent(patient.id, 'care', dto.consentVersion, {
      data: ['health', 'care'],
      source: 'patient_invite',
    });
    const serviceStart = new Date(Date.now() + 3 * 86_400_000);
    if (invite.serviceTier === 'paid' && invite.servicePackageId) {
      const servicePackage = await this.store.getServicePackage(
        invite.servicePackageId,
      );
      const durationMonths = invite.serviceDurationMonths ?? 3;
      const serviceEnd = new Date(serviceStart);
      serviceEnd.setMonth(serviceEnd.getMonth() + durationMonths);
      await this.store.upsertPatientServiceSubscription({
        patientId: patient.id,
        tier: 'paid',
        packageId: invite.servicePackageId,
        packageCode: invite.servicePackageCode,
        packageName: invite.servicePackageName,
        startAt: serviceStart.toISOString(),
        endAt: serviceEnd.toISOString(),
        status: 'active',
        benefitFrequencies: servicePackage?.benefitFrequencies ?? {},
      });
    } else {
      await this.store.upsertPatientServiceSubscription({
        patientId: patient.id,
        tier: 'free',
        startAt: new Date().toISOString(),
        status: 'free',
      });
    }
    await this.store.markPatientInviteUsed(invite.id, patient.id);
    let draftCreated = false;
    if (invite.diseases.length) {
      const birthDate = invite.birthDate
        ? new Date(invite.birthDate)
        : undefined;
      const age = birthDate
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - birthDate.getTime()) / (365.25 * 24 * 3600_000),
            ),
          )
        : undefined;
      const snapshot = await this.store.getPatientInvitePathway(invite.id);
      const pathway = snapshot
        ? (snapshot.pathway as unknown as ReturnType<
            typeof buildChronicPathway
          >)
        : buildChronicPathway({
            diseases: invite.diseases,
            characteristics: invite.characteristics,
            managementCategories: invite.managementCategories,
            age,
            sex: invite.sex,
          });
      try {
        await this.store.createCarePlan({
          patientId: patient.id,
          createdBy: invite.createdBy ?? patient.userId,
          plan: {
            title: `${(pathway.diseases ?? []).map(diseaseLabel).join('、') || '慢病'}管理计划（指南建议）`,
            goals: pathway.goals ?? [],
            monitoring: pathway.monitoring ?? [],
            lifestyle: pathway.lifestyle ?? [],
            education: pathway.education ?? [],
            followUp: pathway.followUp,
            escalation: (pathway.redFlags ?? []).join('；'),
            notes: [
              `建议团队：${(pathway.team ?? []).join('、')}`,
              `指南依据：${(pathway.guidelineRefs ?? []).join('；')}`,
              `路径版本：${pathway.version ?? 'unknown'}`,
              pathway.disclaimer,
            ]
              .filter(Boolean)
              .join('\n'),
          },
        });
        draftCreated = true;
      } catch (error) {
        this.logger.warn(
          `Failed to create draft care plan from pathway: ${
            error instanceof Error ? error.message : 'unknown'
          }`,
        );
      }
    }
    if (draftCreated) {
      const orgIds = new Set(
        [patient.organizationId, patient.residentOrgId].filter(
          (id): id is string => Boolean(id),
        ),
      );
      const creators = new Set(
        invite.createdBy ? [invite.createdBy] : [],
      );
      const clinicians = (await this.store.listUsers()).filter(
        (user) =>
          (user.role === 'gp' || user.role === 'specialist') &&
          user.status !== 'disabled' &&
          (creators.has(user.id) ||
            (user.organizationId
              ? orgIds.has(user.organizationId)
              : false)),
      );
      for (const clinician of clinicians) {
        await this.store.addNotification({
          userId: clinician.id,
          title: '新患者待签管理计划',
          body: `${patient.name} 已完成激活，请核对并签署管理计划。`,
          patientId: patient.id,
          link: `/patients/${patient.id}`,
        });
      }
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: patient.userId,
      actorRole: 'patient',
      action: 'patient.activate',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    const user = await this.store.findUserById(patient.userId);
    const payload: JwtPayload = {
      sub: patient.userId,
      tenantId: patient.tenantId,
      role: 'patient',
      name: patient.name,
      patientId: patient.id,
      tokenVersion: user?.tokenVersion ?? 0,
    };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: 900 });
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        id: patient.userId,
        name: patient.name,
        role: 'patient',
        patientId: patient.id,
        organizationId: user?.organizationId ?? null,
      },
    };
  }
}
