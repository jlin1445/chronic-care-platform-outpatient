import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { PatientTransferRequest } from '../store/store.types';
import { AuthUser } from '../common/auth.types';
import {
  organizationName,
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';

const CLINICAL_TYPES = ['hospital', 'primary_care', 'site'];

@Injectable()
export class PatientTransferService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private async patientFor(user: AuthUser) {
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  async options(user: AuthUser) {
    const patient = await this.patientFor(user);
    const organizations = await organizationTree(this.store, this.config);
    return organizations
      .filter(
        (org) =>
          CLINICAL_TYPES.includes(org.type) && org.id !== patient.organizationId,
      )
      .map((org) => ({
        id: org.id,
        name: org.name,
        type: org.type,
        adminLevel: org.adminLevel ?? null,
      }));
  }

  async listMine(user: AuthUser) {
    const patient = await this.patientFor(user);
    const requests = (await this.store.listTransferRequests()).filter(
      (item) => item.patientId === patient.id,
    );
    return Promise.all(requests.map((item) => this.decorate(item)));
  }

  private async notifyOrgAdmins(
    orgId: string | undefined,
    title: string,
    body: string,
  ): Promise<number> {
    if (!orgId) return 0;
    const admins = (await this.store.listUsers()).filter(
      (item) =>
        item.role === 'org_admin' &&
        item.organizationId === orgId &&
        item.status !== 'disabled',
    );
    for (const admin of admins) {
      await this.store.addNotification({
        userId: admin.id,
        title,
        body,
      });
    }
    return admins.length;
  }

  private async notifySuperAdmins(title: string, body: string) {
    const admins = (await this.store.listUsers()).filter(
      (item) => item.role === 'sys_admin' && item.status !== 'disabled',
    );
    for (const admin of admins) {
      await this.store.addNotification({
        userId: admin.id,
        title,
        body,
      });
    }
  }

  async escalateOverdue() {
    const requests = await this.store.listTransferRequests();
    const now = Date.now();
    let escalated = 0;
    for (const request of requests) {
      if (request.status !== 'accepted' || !request.acceptedAt) continue;
      if (
        request.followUpEscalatedAt &&
        now - new Date(request.followUpEscalatedAt).getTime() < 86_400_000
      ) {
        continue;
      }
      const followUps = await this.store.listFollowUps(request.patientId);
      if (
        followUps.some(
          (item) =>
            new Date(item.createdAt).getTime() >=
            new Date(request.acceptedAt!).getTime(),
        )
      ) {
        continue;
      }
      const due = new Date(request.acceptedAt).getTime() + 7 * 86_400_000;
      if (now <= due) continue;
      const patient = await this.store.getPatient(request.patientId);
      const title = '首次随访已超时，请尽快处理';
      const body = `${patient?.name ?? '患者'} 转入后 7 天内未完成首次随访，请尽快处理。`;
      let notified = await this.notifyOrgAdmins(
        request.toOrgId,
        title,
        body,
      );
      if (request.followUpAssignedTo) {
        const assignee = await this.store.findUserById(
          request.followUpAssignedTo,
        );
        if (assignee && assignee.status !== 'disabled') {
          await this.store.addNotification({
            userId: assignee.id,
            title,
            body,
          });
          notified += 1;
        }
      }
      if (notified === 0) await this.notifySuperAdmins(title, body);
      await this.store.updateTransferRequest(request.id, {
        followUpEscalatedAt: new Date().toISOString(),
        followUpEscalationCount:
          (request.followUpEscalationCount ?? 0) + 1,
      });
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: 'system',
        actorRole: 'sys_admin',
        action: 'patient.transfer_followup_escalation',
        resourceType: 'patient',
        patientId: request.patientId,
        purpose: 'care',
        result: 'success',
      });
      escalated += 1;
    }
    return { scanned: requests.length, escalated };
  }

  private async notifyPatient(patientId: string, title: string, body: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient?.userId) return;
    await this.store.addNotification({
      userId: patient.userId,
      title,
      body,
      patientId,
    });
  }

  async create(
    user: AuthUser,
    toOrgId: string,
    reason?: string,
  ) {
    const patient = await this.patientFor(user);
    if (!patient.organizationId) {
      throw new BadRequestException('Patient has no current organization');
    }
    if (toOrgId === patient.organizationId) {
      throw new BadRequestException('Target organization is the same');
    }
    const organizations = await organizationTree(this.store, this.config);
    const target = organizations.find((org) => org.id === toOrgId);
    if (!target || !CLINICAL_TYPES.includes(target.type)) {
      throw new BadRequestException('Target organization is not clinical');
    }
    const active = (await this.store.listTransferRequests()).find(
      (item) =>
        item.patientId === patient.id &&
        ['pending', 'released'].includes(item.status),
    );
    if (active) {
      throw new ConflictException('An active transfer request already exists');
    }
    const created = await this.store.createTransferRequest({
      patientId: patient.id,
      fromOrgId: patient.organizationId,
      toOrgId,
      reason: reason?.trim() || undefined,
      requestedBy: user.userId,
    });
    await this.notifyOrgAdmins(
      patient.organizationId,
      '患者转机构申请待释放',
      `${patient.name} 申请转入 ${target.name}，请及时处理释放。`,
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_request',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return this.decorate(created);
  }

  async acknowledgeHandover(user: AuthUser, id: string) {
    const patient = await this.patientFor(user);
    const request = (await this.store.listTransferRequests()).find(
      (item) => item.id === id && item.patientId === patient.id,
    );
    if (!request) throw new NotFoundException('Transfer request not found');
    if (request.status !== 'accepted' || !request.handoverSignedAt) {
      throw new BadRequestException('Signed handover is not available');
    }
    if (request.handoverAcknowledgedAt) return this.decorate(request);
    const updated = await this.store.updateTransferRequest(id, {
      handoverAcknowledgedAt: new Date().toISOString(),
      handoverAcknowledgedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_handover_acknowledge',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return this.decorate(updated!);
  }

  async cancel(user: AuthUser, id: string) {
    const patient = await this.patientFor(user);
    const request = (await this.store.listTransferRequests()).find(
      (item) => item.id === id && item.patientId === patient.id,
    );
    if (!request) throw new NotFoundException('Transfer request not found');
    if (!['pending', 'released'].includes(request.status)) {
      throw new BadRequestException('Request cannot be cancelled');
    }
    const updated = await this.store.updateTransferRequest(id, {
      status: 'cancelled',
    });
    return this.decorate(updated!);
  }

  async adminList(user: AuthUser) {
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    const requests = (await this.store.listTransferRequests()).filter(
      (item) =>
        !scope ||
        (item.fromOrgId && scope.has(item.fromOrgId)) ||
        scope.has(item.toOrgId),
    );
    return Promise.all(
      requests.map(async (item) => {
        const candidates = await this.cliniciansForOrg(item.toOrgId);
        return {
          ...(await this.decorate(item)),
          patientName: (await this.store.getPatient(item.patientId))?.name,
          followUpCandidates: candidates,
          followUpAssignedToName: item.followUpAssignedTo
            ? (await this.store.findUserById(item.followUpAssignedTo))?.name
            : null,
        };
      }),
    );
  }

  private async cliniciansForOrg(orgId: string) {
    const organizations = await organizationTree(this.store, this.config);
    const target = organizations.find((org) => org.id === orgId);
    if (!target) return [];
    const allowed = new Set([orgId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const org of organizations) {
        if (
          org.adminParentId &&
          allowed.has(org.adminParentId) &&
          !allowed.has(org.id)
        ) {
          allowed.add(org.id);
          changed = true;
        }
      }
    }
    return (await this.store.listUsers())
      .filter(
        (user) =>
          ['gp', 'specialist'].includes(user.role) &&
          user.organizationId &&
          allowed.has(user.organizationId) &&
          user.status !== 'disabled',
      )
      .map((user) => ({
        id: user.id,
        name: user.name,
        phone: user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      }));
  }

  async assignFollowUp(
    user: AuthUser,
    requestId: string,
    clinicianId: string,
  ) {
    const request = await this.requireRequest(requestId);
    if (request.status !== 'accepted') {
      throw new BadRequestException('Only accepted transfers can be assigned');
    }
    await this.assertScope(user, request.toOrgId);
    const candidates = await this.cliniciansForOrg(request.toOrgId);
    const clinician = candidates.find((item) => item.id === clinicianId);
    if (!clinician) {
      throw new BadRequestException(
        'Clinician is not in the receiving organization',
      );
    }
    const updated = await this.store.updateTransferRequest(requestId, {
      followUpAssignedTo: clinicianId,
      followUpAssignedAt: new Date().toISOString(),
    });
    await this.store.addNotification({
      userId: clinicianId,
      title: '患者首次随访任务已指派',
      body: '新机构管理员已将一名转入患者的首次随访任务指派给你。',
    });
    return this.decorate(updated!);
  }

  async release(user: AuthUser, id: string) {
    const request = await this.requireRequest(id);
    if (request.status !== 'pending') {
      throw new BadRequestException('Request is not pending');
    }
    await this.assertScope(user, request.fromOrgId);
    const updated = await this.store.updateTransferRequest(id, {
      status: 'released',
      releasedAt: new Date().toISOString(),
      releasedBy: user.userId,
    });
    await this.notifyOrgAdmins(
      request.toOrgId,
      '患者转机构申请待接收',
      '原机构已释放，请及时确认接收。',
    );
    return this.decorate(updated!);
  }

  async accept(user: AuthUser, id: string) {
    const request = await this.requireRequest(id);
    if (request.status !== 'released') {
      throw new BadRequestException('Request is not released');
    }
    await this.assertScope(user, request.toOrgId);
    const patient = await this.store.getPatient(request.patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    await this.store.updatePatientAffiliation(
      patient.id,
      request.toOrgId,
      request.toOrgId,
    );
    await this.store.updateStaffOrganization(patient.userId, request.toOrgId);
    const updated = await this.store.updateTransferRequest(id, {
      status: 'accepted',
      acceptedAt: new Date().toISOString(),
      acceptedBy: user.userId,
    });
    await this.notifyPatient(
      patient.id,
      '转机构申请已接收',
      '您的转机构申请已由新机构接收，后续由新机构医护管理。',
    );
    await this.notifyOrgAdmins(
      request.toOrgId,
      '患者已转入，请安排首次随访',
      `${patient.name} 已转入本机构，请安排医护人员完成首次随访。`,
    );
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_accept',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return this.decorate(updated!);
  }

  async reject(user: AuthUser, id: string, reason?: string) {
    const request = await this.requireRequest(id);
    if (!['pending', 'released'].includes(request.status)) {
      throw new BadRequestException('Request cannot be rejected');
    }
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (
      scope &&
      !scope.has(request.fromOrgId ?? '') &&
      !scope.has(request.toOrgId)
    ) {
      throw new BadRequestException('Request is outside your scope');
    }
    const updated = await this.store.updateTransferRequest(id, {
      status: 'rejected',
      rejectedAt: new Date().toISOString(),
      rejectedBy: user.userId,
      rejectedReason: reason?.trim() || undefined,
    });
    await this.notifyPatient(
      request.patientId,
      '转机构申请未通过',
      reason?.trim()
        ? `拒绝原因：${reason.trim()}`
        : '转机构申请未通过，请联系当前机构了解原因。',
    );
    return this.decorate(updated!);
  }

  private async requireRequest(id: string) {
    const request = (await this.store.listTransferRequests()).find(
      (item) => item.id === id,
    );
    if (!request) throw new NotFoundException('Transfer request not found');
    return request;
  }

  private async assertScope(user: AuthUser, orgId?: string) {
    if (!orgId) throw new BadRequestException('Organization is missing');
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (scope && !scope.has(orgId)) {
      throw new BadRequestException('Organization is outside your scope');
    }
  }

  private async decorate(request: PatientTransferRequest) {
    const organizations = await organizationTree(this.store, this.config);
    const SLA_MS = 24 * 3_600_000;
    const dueBase =
      request.status === 'released'
        ? request.releasedAt ?? request.createdAt
        : request.createdAt;
    const due =
      request.status === 'pending' || request.status === 'released'
        ? new Date(new Date(dueBase).getTime() + SLA_MS).toISOString()
        : null;
    const allDocuments = await this.store.listDocuments(request.patientId);
    const documents = allDocuments
      .filter((doc) => {
        const metadata = doc.metadata as Record<string, unknown> | undefined;
        return (
          metadata?.transferRequestId === request.id &&
          metadata?.transferHandoverArchive !== true &&
          metadata?.transferHandoverPackage !== true
        );
      })
      .map((doc) => ({
        id: doc.id,
        type: doc.type,
        mime: doc.mime,
        size: doc.size,
        createdAt: doc.createdAt,
      }));
    const packageDocument = allDocuments.find((doc) => {
      const metadata = doc.metadata as Record<string, unknown> | undefined;
      return (
        metadata?.transferRequestId === request.id &&
        metadata?.transferHandoverPackage === true
      );
    });
    const handoverDocument = allDocuments.find((doc) => {
      const metadata = doc.metadata as Record<string, unknown> | undefined;
      return (
        metadata?.transferRequestId === request.id &&
        metadata?.transferHandoverArchive === true
      );
    });
    return {
      ...request,
      fromOrgName: organizationName(organizations, request.fromOrgId),
      toOrgName: organizationName(organizations, request.toOrgId),
      slaDueAt: due,
      overdue: Boolean(due && Date.now() > new Date(due).getTime()),
      slaHours: 24,
      documents,
      package: packageDocument
        ? {
            id: packageDocument.id,
            size: packageDocument.size,
            sha256: packageDocument.sha256,
            createdAt: packageDocument.createdAt,
          }
        : undefined,
      handover: handoverDocument
        ? {
            id: handoverDocument.id,
            size: handoverDocument.size,
            sha256: handoverDocument.sha256,
            createdAt: handoverDocument.createdAt,
          }
        : undefined,
    };
  }
}
