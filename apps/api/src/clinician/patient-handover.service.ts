import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { StoreService } from '../store/store.service';
import {
  PatientHandover,
  PatientHandoverStatus,
  User,
} from '../store/store.types';

type HandoverView = PatientHandover & {
  patientName?: string;
  fromUserName?: string;
  toUserName?: string;
  direction?: 'incoming' | 'outgoing';
  reassigned?: { alerts: number; followUps: number };
};

@Injectable()
export class PatientHandoverService {
  constructor(private readonly store: StoreService) {}

  private async requirePatient(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  private async requireActor(user: AuthUser): Promise<User> {
    const actor = await this.store.findUserById(user.userId);
    if (!actor) throw new ForbiddenException('Clinician account not found');
    return actor;
  }

  private patientOrgIds(patient: {
    organizationId?: string;
    residentOrgId?: string;
  }): Set<string> {
    return new Set(
      [patient.organizationId, patient.residentOrgId].filter(
        (id): id is string => Boolean(id),
      ),
    );
  }

  private async requireResponsibleTeam(user: AuthUser, patientId: string) {
    const [patient, actor, access] = await Promise.all([
      this.requirePatient(patientId),
      this.requireActor(user),
      this.store.listPatientCareAccess(patientId),
    ]);
    const orgIds = this.patientOrgIds(patient);
    const sameOrg = Boolean(
      actor.organizationId && orgIds.has(actor.organizationId),
    );
    const explicit = access.some(
      (item) =>
        item.userId === user.userId &&
        item.status === 'active' &&
        (!item.expiresAt || new Date(item.expiresAt).getTime() > Date.now()),
    );
    if (!sameOrg && !explicit) {
      throw new ForbiddenException('您不在该患者的责任团队中');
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

  private async decorate(
    rows: PatientHandover[],
    user: AuthUser,
  ): Promise<HandoverView[]> {
    const [patients, users] = await Promise.all([
      this.store.listPatients(),
      this.store.listUsers(),
    ]);
    const patientNames = new Map(patients.map((p) => [p.id, p.name]));
    const userNames = new Map(users.map((u) => [u.id, u.name]));
    const latestAccepted = new Map<string, PatientHandover>();
    for (const row of rows.filter((item) => item.status === 'accepted')) {
      const previous = latestAccepted.get(row.patientId);
      if (
        !previous ||
        new Date(row.acceptedAt ?? row.createdAt).getTime() >
          new Date(previous.acceptedAt ?? previous.createdAt).getTime()
      ) {
        latestAccepted.set(row.patientId, row);
      }
    }
    return rows.map((row) => {
      const latest = latestAccepted.get(row.patientId);
      const hidden =
        row.status === 'accepted' && latest?.toUserId !== user.userId;
      return {
        ...row,
        patientId: hidden ? '' : row.patientId,
        patientName: hidden
          ? '已移交患者'
          : patientNames.get(row.patientId),
        fromUserName: userNames.get(row.fromUserId) ?? row.fromUserId,
        toUserName: userNames.get(row.toUserId) ?? row.toUserId,
        direction: row.fromUserId === user.userId ? 'outgoing' : 'incoming',
      };
    });
  }

  async candidates(user: AuthUser, patientId: string) {
    const patient = await this.requireResponsibleTeam(user, patientId);
    const orgIds = this.patientOrgIds(patient);
    const users = await this.store.listUsers();
    return users
      .filter(
        (item) =>
          item.id !== user.userId &&
          ['gp', 'specialist'].includes(item.role) &&
          item.status !== 'disabled' &&
          Boolean(item.organizationId && orgIds.has(item.organizationId)),
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        role: item.role,
        organizationId: item.organizationId,
      }));
  }

  async list(user: AuthUser, status?: string): Promise<HandoverView[]> {
    const rows = (await this.store.listPatientHandovers()).filter(
      (item) => item.fromUserId === user.userId || item.toUserId === user.userId,
    );
    const filtered =
      status && status !== 'all'
        ? rows.filter((item) => item.status === status)
        : rows;
    return this.decorate(filtered, user);
  }

  async create(
    user: AuthUser,
    patientId: string,
    body: { toUserId?: string; reason?: string; summary?: string },
  ): Promise<HandoverView> {
    const patient = await this.requireResponsibleTeam(user, patientId);
    const target = String(body.toUserId ?? '').trim();
    const reason = String(body.reason ?? '').trim();
    if (!target) throw new BadRequestException('请选择接收医护');
    if (reason.length < 5) {
      throw new BadRequestException('请填写至少 5 个字的移交原因');
    }
    const candidates = await this.candidates(user, patientId);
    if (!candidates.some((item) => item.id === target)) {
      throw new BadRequestException('接收医护不在该患者的责任团队中');
    }
    const existing = await this.store.listPatientHandovers(patientId);
    if (existing.some((item) => item.status === 'pending')) {
      throw new ConflictException('该患者已有待接收的移交');
    }
    const primary = this.latestAccepted(existing);
    if (primary && primary.toUserId !== user.userId) {
      throw new ForbiddenException('只有当前责任医护可以发起移交');
    }
    const handover = await this.store.createPatientHandover({
      patientId,
      fromUserId: user.userId,
      toUserId: target,
      reason,
      summary: String(body.summary ?? '').trim() || undefined,
    });
    await this.store.addNotification({
      userId: target,
      title: '待接收患者移交',
      body: `${patient.name} 申请将患者移交给你，请查看原因并确认接收。`,
      patientId,
      link: '/handovers',
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.handover.create',
      resourceType: 'patient',
      resourceId: patientId,
      patientId,
      purpose: 'care',
      result: 'success',
      reason: `to:${target};${reason}`,
    });
    const [view] = await this.decorate([handover], user);
    return view;
  }

  async accept(user: AuthUser, id: string): Promise<HandoverView> {
    const handover = await this.requirePending(id);
    if (handover.toUserId !== user.userId) {
      throw new ForbiddenException('只有接收医护可以确认接收');
    }
    const updated = await this.store.updatePatientHandover(id, {
      status: 'accepted',
      acceptedAt: new Date().toISOString(),
    });
    if (!updated) throw new NotFoundException('Handover not found');
    const patient = await this.store.getPatient(handover.patientId);
    const alerts = (await this.store.listAlerts()).filter(
      (alert) =>
        alert.patientId === handover.patientId &&
        alert.status !== 'closed' &&
        (!alert.assignedTo || alert.assignedTo === handover.fromUserId),
    );
    for (const alert of alerts) {
      await this.store.assignAlert(alert.id, handover.toUserId);
      await this.store.addAlertEvent({
        alertId: alert.id,
        action: 'handover_reassigned',
        actorId: user.userId,
        note: `患者责任移交，自动改派给 ${user.name}`,
      });
    }
    const followUps = (
      await this.store.listFollowUps(handover.patientId)
    ).filter(
      (item) =>
        !item.completedAt && item.providerId === handover.fromUserId,
    );
    for (const followUp of followUps) {
      await this.store.updateFollowUp(followUp.id, {
        providerId: handover.toUserId,
      });
    }
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '责任医护变更',
        body: '您的责任医护已调整，后续健康管理由新的医护团队继续。',
        patientId: handover.patientId,
        link: '/',
      });
    }
    await this.store.addNotification({
      userId: handover.fromUserId,
      title: '患者移交已接收',
      body: `${patient?.name ?? handover.patientId} 的移交已由接收医护确认，${alerts.length} 条预警和 ${followUps.length} 条待随访已改派。`,
      patientId: handover.patientId,
      link: '/handovers',
    });
    await this.store.addAudit({
      tenantId: patient?.tenantId ?? 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.handover.accept',
      resourceType: 'patient',
      resourceId: handover.patientId,
      patientId: handover.patientId,
      purpose: 'care',
      result: 'success',
      reason: JSON.stringify({
        alerts: alerts.length,
        followUps: followUps.length,
      }),
    });
    const [view] = await this.decorate([updated], user);
    return {
      ...view,
      reassigned: { alerts: alerts.length, followUps: followUps.length },
    };
  }

  async reject(
    user: AuthUser,
    id: string,
    body: { reason?: string },
  ): Promise<HandoverView> {
    const handover = await this.requirePending(id);
    if (handover.toUserId !== user.userId) {
      throw new ForbiddenException('只有接收医护可以拒绝');
    }
    const updated = await this.store.updatePatientHandover(id, {
      status: 'rejected',
      rejectedAt: new Date().toISOString(),
    });
    if (!updated) throw new NotFoundException('Handover not found');
    const patient = await this.store.getPatient(handover.patientId);
    await this.store.addNotification({
      userId: handover.fromUserId,
      title: '患者移交被拒绝',
      body: `${patient?.name ?? handover.patientId} 的移交被拒绝${
        body.reason ? `：${String(body.reason).trim()}` : ''
      }`,
      patientId: handover.patientId,
      link: '/handovers',
    });
    await this.store.addAudit({
      tenantId: patient?.tenantId ?? 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.handover.reject',
      resourceType: 'patient',
      resourceId: handover.patientId,
      patientId: handover.patientId,
      purpose: 'care',
      result: 'success',
      reason: String(body.reason ?? '').trim() || undefined,
    });
    const [view] = await this.decorate([updated], user);
    return view;
  }

  async cancel(user: AuthUser, id: string): Promise<HandoverView> {
    const handover = await this.requirePending(id);
    if (handover.fromUserId !== user.userId) {
      throw new ForbiddenException('只有发起医护可以撤回');
    }
    const updated = await this.store.updatePatientHandover(id, {
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
    });
    if (!updated) throw new NotFoundException('Handover not found');
    const patient = await this.store.getPatient(handover.patientId);
    await this.store.addNotification({
      userId: handover.toUserId,
      title: '患者移交已撤回',
      body: `${patient?.name ?? handover.patientId} 的移交已被发起医护撤回。`,
      patientId: handover.patientId,
      link: '/handovers',
    });
    await this.store.addAudit({
      tenantId: patient?.tenantId ?? 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.handover.cancel',
      resourceType: 'patient',
      resourceId: handover.patientId,
      patientId: handover.patientId,
      purpose: 'care',
      result: 'success',
    });
    const [view] = await this.decorate([updated], user);
    return view;
  }

  private async requirePending(id: string): Promise<PatientHandover> {
    const handover = (await this.store.listPatientHandovers()).find(
      (item) => item.id === id,
    );
    if (!handover) throw new NotFoundException('Handover not found');
    if (handover.status !== 'pending') {
      throw new ConflictException('该移交已处理');
    }
    return handover;
  }

  async primary(patientId: string): Promise<PatientHandover | undefined> {
    return this.latestAccepted(
      await this.store.listPatientHandovers(patientId),
    );
  }
}