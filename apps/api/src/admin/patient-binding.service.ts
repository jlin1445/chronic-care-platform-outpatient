import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';
import { PatientHandover } from '../store/store.types';
import {
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';

@Injectable()
export class PatientBindingService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  async updateAffiliations(
    user: AuthUser,
    userId: string,
    residentOrgId?: string,
    managingOrgId?: string,
  ) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (
      scope &&
      (!patient.organizationId || !scope.has(patient.organizationId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    const targetIds = [residentOrgId, managingOrgId].filter(Boolean) as string[];
    for (const id of targetIds) {
      const target = organizations.find((org) => org.id === id);
      if (!target) throw new BadRequestException('Organization not found');
      if (!['hospital', 'primary_care', 'site'].includes(target.type)) {
        throw new BadRequestException(
          'Patient affiliation must be a hospital, community center or site',
        );
      }
      if (scope && !scope.has(target.id)) {
        throw new BadRequestException(
          'You can only bind patients inside your organization subtree',
        );
      }
    }
    const updated = await this.store.updatePatientAffiliation(
      patient.id,
      residentOrgId,
      managingOrgId,
    );
    if (!updated) throw new NotFoundException('Patient not found');
    if (managingOrgId !== undefined) {
      await this.store.updateStaffOrganization(userId, managingOrgId);
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.affiliation',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      patientId: updated.id,
      residentOrgId: updated.residentOrgId ?? null,
      managingOrgId: updated.organizationId ?? null,
    };
  }

  private async patientInScope(user: AuthUser, userId: string) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (
      scope &&
      (!patient.organizationId || !scope.has(patient.organizationId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    return patient;
  }

  private latestAccepted(rows: PatientHandover[]): PatientHandover | undefined {
    return rows
      .filter((item) => item.status === 'accepted')
      .sort(
        (a, b) =>
          new Date(b.acceptedAt ?? b.createdAt).getTime() -
          new Date(a.acceptedAt ?? a.createdAt).getTime(),
      )[0];
  }

  async responsibility(user: AuthUser, userId: string) {
    const patient = await this.patientInScope(user, userId);
    const handovers = await this.store.listPatientHandovers(patient.id);
    const primary = this.latestAccepted(handovers);
    const target = primary
      ? await this.store.findUserById(primary.toUserId)
      : undefined;
    return {
      patientId: patient.id,
      primaryClinicianId: target?.id ?? null,
      primaryClinicianName: target?.name ?? null,
      pendingHandovers: handovers.filter((item) => item.status === 'pending')
        .length,
      updatedAt: primary?.acceptedAt ?? null,
    };
  }

  async assignResponsibility(
    user: AuthUser,
    userId: string,
    clinicianId: string,
    reason?: string,
  ) {
    const patient = await this.patientInScope(user, userId);
    const target = await this.store.findUserById(clinicianId);
    if (
      !target ||
      !['gp', 'specialist'].includes(target.role) ||
      target.status === 'disabled'
    ) {
      throw new BadRequestException('请选择有效的全科或专科医护');
    }
    const orgIds = new Set(
      [patient.organizationId, patient.residentOrgId].filter(
        (id): id is string => Boolean(id),
      ),
    );
    if (!target.organizationId || !orgIds.has(target.organizationId)) {
      throw new BadRequestException('责任医护必须属于患者签约或管理机构');
    }
    const before = await this.store.listPatientHandovers(patient.id);
    const primary = this.latestAccepted(before);
    if (primary?.toUserId === target.id) {
      return this.responsibility(user, userId);
    }
    const fromUserId = primary?.toUserId ?? user.userId;
    const now = new Date().toISOString();
    const pending = before.filter((item) => item.status === 'pending');
    for (const item of pending) {
      await this.store.updatePatientHandover(item.id, {
        status: 'cancelled',
        cancelledAt: now,
      });
      await this.store.addNotification({
        userId: item.fromUserId,
        title: '患者移交已取消',
        body: '管理员已直接调整该患者的责任医护，原移交申请自动取消。',
        patientId: patient.id,
        link: '/handovers',
      });
    }
    const created = await this.store.createPatientHandover({
      patientId: patient.id,
      fromUserId,
      toUserId: target.id,
      reason: reason?.trim() || '管理员直接指定责任医护',
      summary: '由管理后台直接调整，无需接收确认。',
    });
    const handover = await this.store.updatePatientHandover(created.id, {
      status: 'accepted',
      acceptedAt: now,
    });
    const alerts = (await this.store.listAlerts()).filter(
      (alert) =>
        alert.patientId === patient.id &&
        alert.status !== 'closed' &&
        (!alert.assignedTo || alert.assignedTo === fromUserId),
    );
    for (const alert of alerts) {
      await this.store.assignAlert(alert.id, target.id);
      await this.store.addAlertEvent({
        alertId: alert.id,
        action: 'handover_reassigned',
        actorId: user.userId,
        note: `管理员调整责任医护，自动改派给 ${target.name}`,
      });
    }
    const followUps = (
      await this.store.listFollowUps(patient.id)
    ).filter(
      (item) => !item.completedAt && item.providerId === fromUserId,
    );
    for (const followUp of followUps) {
      await this.store.updateFollowUp(followUp.id, {
        providerId: target.id,
      });
    }
    if (fromUserId !== user.userId && fromUserId !== target.id) {
      await this.store.addNotification({
        userId: fromUserId,
        title: '患者责任医护已调整',
        body: `${patient.name} 的责任医护已由管理员调整为 ${target.name}。`,
        patientId: patient.id,
        link: '/handovers',
      });
    }
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '责任医护变更',
        body: '您的责任医护已调整，后续健康管理由新的医护团队继续。',
        patientId: patient.id,
        link: '/',
      });
    }
    await this.store.addNotification({
      userId: target.id,
      title: '管理员分配患者',
      body: `${patient.name} 已指定您为责任医护。`,
      patientId: patient.id,
      link: `/patients/${patient.id}`,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.handover.admin_assign',
      resourceType: 'patient',
      resourceId: patient.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        from: fromUserId,
        to: target.id,
        alerts: alerts.length,
        followUps: followUps.length,
        handoverId: handover?.id,
      }),
    });
    return {
      ...(await this.responsibility(user, userId)),
      reassigned: { alerts: alerts.length, followUps: followUps.length },
    };
  }

  async listCareAccess(user: AuthUser, userId: string) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (
      scope &&
      (!patient.organizationId || !scope.has(patient.organizationId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    return Promise.all(
      (await this.store.listPatientCareAccess(patient.id)).map(async (item) => ({
        ...item,
        organizationName:
          organizations.find((org) => org.id === item.organizationId)?.name ??
          item.organizationId,
        userName: item.userId
          ? (await this.store.findUserById(item.userId))?.name
          : undefined,
      })),
    );
  }

  async listConsents(user: AuthUser, userId: string) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (
      scope &&
      (!patient.organizationId || !scope.has(patient.organizationId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    return (await this.store.listConsents(patient.id)).map((item) => ({
      ...item,
      organizationName: item.recipientOrgId
        ? organizations.find((org) => org.id === item.recipientOrgId)?.name ??
          item.recipientOrgId
        : undefined,
      active:
        !item.revokedAt &&
        (!item.expiresAt || new Date(item.expiresAt).getTime() > Date.now()),
    }));
  }

  private sharingAgreementEnabled(): boolean {
    return process.env.SHARING_AGREEMENT_ENFORCEMENT === 'true';
  }

  private hasActiveSharingAgreement(
    agreements: Array<{
      fromOrgId: string;
      toOrgId: string;
      status: string;
      validTo?: string;
    }>,
    fromOrgId: string | undefined,
    toOrgId: string,
  ): boolean {
    if (!fromOrgId || fromOrgId === toOrgId) return true;
    return agreements.some(
      (item) =>
        item.status === 'active' &&
        (!item.validTo || new Date(item.validTo).getTime() > Date.now()) &&
        ((item.fromOrgId === fromOrgId && item.toOrgId === toOrgId) ||
          (item.fromOrgId === toOrgId && item.toOrgId === fromOrgId)),
    );
  }

  async careAccessOrganizations(user: AuthUser, userId: string) {
    const patient = await this.patientInScope(user, userId);
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    const clinical = organizations.filter(
      (org) =>
        !org.directoryOnly &&
        ['hospital', 'primary_care', 'site'].includes(org.type),
    );
    const userOrg = organizations.find((org) => org.id === user.organizationId);
    const userNetworkId = userOrg?.networkId;
    const tenantWide = ['sys_admin', 'city_admin', 'region_admin', 'network_admin'].includes(
      user.role,
    );
    const targets = clinical.filter((org) => {
      if (tenantWide) return true;
      if (!user.organizationId) return false;
      if (org.id === user.organizationId) return true;
      if (org.networkId && userNetworkId && org.networkId === userNetworkId) {
        return true;
      }
      return Boolean(scope?.has(org.id));
    });
    const shared = await this.store.listPatientCareAccess(patient.id);
    const agreements = await this.store.listSharingAgreements();
    const patientOrgId = patient.organizationId ?? patient.residentOrgId;
    const sharedOrgIds = new Set(
      shared
        .filter((item) => item.status === 'active')
        .map((item) => item.organizationId),
    );
    return {
      currentManagingOrgId: patient.organizationId ?? null,
      agreementEnforced: this.sharingAgreementEnabled(),
      organizations: targets
        .map((org) => ({
          id: org.id,
          name: org.name,
          type: org.type,
          adminLevel: org.adminLevel ?? null,
          networkId: org.networkId ?? null,
          currentManaging: org.id === patient.organizationId,
          alreadyShared: sharedOrgIds.has(org.id),
          agreementActive: this.hasActiveSharingAgreement(
            agreements,
            patientOrgId,
            org.id,
          ),
        }))
        .sort((a, b) => {
          const rank = { hospital: 0, primary_care: 1, site: 2 };
          return (
            (rank[a.type as keyof typeof rank] ?? 9) -
              (rank[b.type as keyof typeof rank] ?? 9) ||
            a.name.localeCompare(b.name, 'zh-CN')
          );
        }),
      total: targets.length,
    };
  }

  async grantCareAccess(
    user: AuthUser,
    userId: string,
    organizationId: string,
    targetUserId?: string,
    dataScopes?: string[],
    purpose?: string,
    expiresAt?: string,
    consentReceiptId?: string,
    legacyException?: boolean,
    legacyReason?: string,
  ) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    const target = organizations.find((org) => org.id === organizationId);
    if (!target) throw new BadRequestException('Organization not found');
    if (!['hospital', 'primary_care', 'site'].includes(target.type)) {
      throw new BadRequestException(
        'Care access must be a hospital, community center or site',
      );
    }
    const allowedTargets = await this.careAccessOrganizations(user, userId);
    const targetConfig = allowedTargets.organizations.find(
      (item) => item.id === target.id,
    );
    if (!targetConfig) {
      throw new BadRequestException(
        'Target organization is outside the allowed shared-care network',
      );
    }
    if (
      allowedTargets.agreementEnforced &&
      !targetConfig.agreementActive
    ) {
      throw new BadRequestException(
        '缺少有效的机构共享协议，不能新增跨机构共管授权；请先由超级管理员在“机构共享协议”中登记',
      );
    }
    // Same-organization explicit grants are allowed for user-level
    // co-management. The clinician scope guard already treats the managing
    // organization as full access; this grant only records the assignment.
    if (
      scope &&
      (!patient.organizationId || !scope.has(patient.organizationId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    if (targetUserId) {
      const targetUser = await this.store.findUserById(targetUserId);
      if (
        !targetUser ||
        !['gp', 'specialist'].includes(targetUser.role) ||
        targetUser.organizationId !== organizationId ||
        targetUser.status === 'disabled'
      ) {
        throw new BadRequestException(
          'Target clinician is not active in the selected organization',
        );
      }
    }
    if (expiresAt) {
      const parsed = new Date(expiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        throw new BadRequestException('Expiry must be in the future');
      }
    }
    const scopes = dataScopes?.length
      ? dataScopes
      : [
          'profile',
          'vitals',
          'medications',
          'labs',
          'alerts',
          'followups',
          'referrals',
        ];
    const effectivePurpose = purpose ?? 'care';
    let effectiveExpiresAt = expiresAt;
    if (!effectiveExpiresAt && effectivePurpose === 'co_management') {
      effectiveExpiresAt = new Date(
        Date.now() + 90 * 24 * 60 * 60 * 1000,
      ).toISOString();
    }
    if (consentReceiptId && legacyException) {
      throw new BadRequestException(
        'Choose a consent receipt or a legacy exception, not both',
      );
    }
    if (!consentReceiptId && !legacyException) {
      throw new BadRequestException(
        'A patient consent receipt is required for new care access',
      );
    }
    if (legacyException && !legacyReason?.trim()) {
      throw new BadRequestException(
        'A reason is required for the legacy exception',
      );
    }
    if (consentReceiptId) {
      const receipt = (await this.store.listConsents(patient.id)).find(
        (item) => item.id === consentReceiptId,
      );
      if (
        !receipt ||
        receipt.revokedAt ||
        (receipt.expiresAt &&
          new Date(receipt.expiresAt).getTime() <= Date.now()) ||
        receipt.recipientOrgId !== organizationId
      ) {
        throw new BadRequestException(
          'Consent receipt is invalid, expired or for another organization',
        );
      }
      const receiptScopes = receipt.dataScopes ?? [];
      if (
        !receiptScopes.includes('all') &&
        scopes.some((scope) => !receiptScopes.includes(scope))
      ) {
        throw new BadRequestException(
          'Care access scope exceeds the patient consent receipt',
        );
      }
    }
    const existing = (await this.store.listPatientCareAccess(patient.id)).find(
      (item) =>
        item.organizationId === organizationId &&
        item.userId === targetUserId &&
        item.status === 'active',
    );
    if (existing) return existing;
    const access = await this.store.addPatientCareAccess({
      patientId: patient.id,
      organizationId,
      userId: targetUserId,
      dataScopes: scopes,
      purpose: effectivePurpose,
      expiresAt: effectiveExpiresAt,
      consentReceiptId,
      consentExceptionReason: legacyException
        ? legacyReason?.trim()
        : undefined,
      grantedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.care_access_grant',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: effectivePurpose,
      result: 'success',
    });
    await this.store
      .addIntegrationEvent({
        eventType: 'care_access.granted',
        resourceType: 'patient_care_access',
        resourceId: access.id,
        payload: {
          patientId: patient.id,
          organizationId,
          userId: targetUserId ?? null,
          dataScopes: scopes,
          purpose: effectivePurpose,
          expiresAt: effectiveExpiresAt ?? null,
        },
      })
      .catch(() => undefined);
    return access;
  }

  async revokeCareAccess(user: AuthUser, userId: string, accessId: string) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const access = (await this.store.listPatientCareAccess(patient.id)).find(
      (item) => item.id === accessId,
    );
    if (!access) throw new NotFoundException('Care access not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (scope && !scope.has(access.organizationId)) {
      throw new NotFoundException('Care access not found');
    }
    const revoked = await this.store.revokePatientCareAccess(accessId);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.care_access_revoke',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    await this.store
      .addIntegrationEvent({
        eventType: 'care_access.revoked',
        resourceType: 'patient_care_access',
        resourceId: accessId,
        payload: {
          patientId: patient.id,
          organizationId: access.organizationId,
          userId: access.userId ?? null,
        },
      })
      .catch(() => undefined);
    return revoked;
  }

  async updateOrganization(
    user: AuthUser,
    userId: string,
    organizationId?: string,
  ) {
    const patient = await this.store.getPatientByUserId(userId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (
      scope &&
      (!patient.organizationId || !scope.has(patient.organizationId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    const target = organizationId
      ? organizations.find((org) => org.id === organizationId)
      : null;
    if (organizationId && !target) {
      throw new BadRequestException('Organization not found');
    }
    if (
      target &&
      !['hospital', 'primary_care', 'site'].includes(target.type)
    ) {
      throw new BadRequestException(
        'Patient can only be bound to a hospital, community center or site',
      );
    }
    if (target && scope && !scope.has(target.id)) {
      throw new BadRequestException(
        'You can only bind patients inside your organization subtree',
      );
    }
    const updated = await this.store.updatePatientAffiliation(
      patient.id,
      target?.id,
      target?.id,
    );
    if (!updated) throw new NotFoundException('Patient not found');
    await this.store.updateStaffOrganization(userId, target?.id);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.organization',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      patientId: updated.id,
      organizationId: updated.organizationId ?? null,
      organizationName: target?.name ?? null,
    };
  }
}
