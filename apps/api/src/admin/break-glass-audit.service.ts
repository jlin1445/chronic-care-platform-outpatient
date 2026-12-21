import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';
import {
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';
import { assessBreakGlass } from '../common/break-glass-risk';

@Injectable()
export class BreakGlassAuditService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private async scopedGrants(user: AuthUser) {
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    const patients = await this.store.listPatients();
    const patientById = new Map(patients.map((patient) => [patient.id, patient]));
    const grants = await this.store.listBreakGlassAccess();
    return grants.filter((grant) => {
      if (!scope) return true;
      const patient = patientById.get(grant.patientId);
      return (
        (grant.organizationId && scope.has(grant.organizationId)) ||
        (patient?.organizationId && scope.has(patient.organizationId)) ||
        (patient?.residentOrgId && scope.has(patient.residentOrgId))
      );
    });
  }

  async list(user: AuthUser, filters?: { status?: string; risk?: string; q?: string }) {
    const now = Date.now();
    const grants = await this.scopedGrants(user);
    const users = await this.store.listUsers();
    const patients = await this.store.listPatients();
    const usersById = new Map(users.map((item) => [item.id, item]));
    const patientsById = new Map(
      patients.map((item) => [item.id, item]),
    );
    const items = grants.map((grant) => {
      const patient = patientsById.get(grant.patientId);
      const clinician = usersById.get(grant.userId);
      const assessment = assessBreakGlass(grant, grants, patient);
      const expired = new Date(grant.expiresAt).getTime() <= now;
      return {
        ...grant,
        ...assessment,
        patientName: patient?.name,
        clinicianName: clinician?.name,
        clinicianOrganizationId: clinician?.organizationId,
        status: grant.revokedAt ? 'revoked' : expired ? 'expired' : 'active',
      };
    });
    const filtered = items
      .filter((item) => !filters?.status || item.status === filters.status)
      .filter((item) => !filters?.risk || item.risk === filters.risk)
      .filter((item) => {
        if (!filters?.q) return true;
        const text = filters.q.trim().toLowerCase();
        return [item.patientName, item.clinicianName, item.reason]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(text));
      })
      .sort((a, b) => {
        const rank = { high: 0, medium: 1, low: 2 };
        return (
          rank[a.risk] - rank[b.risk] ||
          b.createdAt.localeCompare(a.createdAt)
        );
      })
      .slice(0, 200);
    return {
      generatedAt: new Date().toISOString(),
      summary: {
        total: items.length,
        active: items.filter((item) => item.status === 'active').length,
        last24h: items.filter(
          (item) => now - new Date(item.createdAt).getTime() <= 86_400_000,
        ).length,
        highRisk: items.filter((item) => item.risk === 'high').length,
        mediumRisk: items.filter((item) => item.risk === 'medium').length,
        offHours: items.filter((item) => item.flags.includes('非工作时间'))
          .length,
        crossOrg: items.filter((item) => item.flags.includes('跨机构调阅'))
          .length,
      },
      items: filtered,
      boundary:
        '仅展示 org_admin/sys_admin 范围内紧急调阅行政审计；城市/区级只提供聚合统计，不返回患者姓名和原因。',
    };
  }

  async summary(user: AuthUser) {
    const data = await this.list(user);
    const byOrganization = new Map<string, number>();
    for (const item of data.items) {
      const key = item.clinicianOrganizationId ?? 'unknown';
      byOrganization.set(key, (byOrganization.get(key) ?? 0) + 1);
    }
    return {
      generatedAt: data.generatedAt,
      summary: data.summary,
      byOrganization: [...byOrganization.entries()].map(
        ([organizationId, count]) => ({
          organizationId,
          organizationName:
            this.config.organizations.find((org) => org.id === organizationId)
              ?.name ?? organizationId,
          count,
        }),
      ),
      boundary: '仅聚合统计，不含患者姓名、调阅原因或单条记录。',
    };
  }

  async listIncidents(
    user: AuthUser,
    filters?: { status?: string; risk?: string },
  ) {
    const grants = await this.scopedGrants(user);
    const accessIds = new Set(grants.map((item) => item.id));
    const incidents = (await this.store.listBreakGlassIncidents(filters)).filter(
      (item) => accessIds.has(item.breakGlassAccessId),
    );
    const patients = new Map(
      (await this.store.listPatients()).map((item) => [item.id, item]),
    );
    const users = new Map(
      (await this.store.listUsers()).map((item) => [item.id, item]),
    );
    return {
      generatedAt: new Date().toISOString(),
      summary: {
        total: incidents.length,
        open: incidents.filter((item) => item.status === 'open').length,
        acknowledged: incidents.filter(
          (item) => item.status === 'acknowledged',
        ).length,
        resolved: incidents.filter((item) => item.status === 'resolved').length,
        high: incidents.filter((item) => item.riskLevel === 'high').length,
      },
      items: incidents.map((item) => ({
        ...item,
        patientName: patients.get(item.patientId)?.name,
        clinicianName: users.get(item.userId)?.name,
        overdue:
          item.status === 'open' &&
          Date.now() - new Date(item.createdAt).getTime() >
            this.escalationMinutes() * 60_000,
        escalationMinutes: this.escalationMinutes(),
      })),
    };
  }

  escalationMinutes(): number {
    const configured = Number(process.env.BREAK_GLASS_ESCALATION_MINUTES ?? 30);
    return Number.isFinite(configured) && configured > 0 ? configured : 30;
  }

  async escalateOverdue(actor?: AuthUser) {
    const threshold = this.escalationMinutes() * 60_000;
    const now = Date.now();
    const candidates = (await this.store.listBreakGlassIncidents()).filter(
      (item) =>
        item.status === 'open' &&
        !item.escalatedAt &&
        now - new Date(item.createdAt).getTime() > threshold,
    );
    let escalated = 0;
    let webhookDelivered = 0;
    for (const incident of candidates) {
      const updated = await this.store.updateBreakGlassIncident(incident.id, {
        escalatedAt: new Date().toISOString(),
        escalationLevel: (incident.escalationLevel ?? 0) + 1,
      });
      if (!updated) continue;
      escalated += 1;
      const actorId = actor?.userId ?? '00000000-0000-0000-0000-000000000000';
      await this.store.addAudit({
        tenantId: this.config.tenantId,
        actorId,
        actorRole: actor?.role ?? 'sys_admin',
        action: 'break_glass.incident_escalate',
        resourceType: 'break_glass_incident',
        resourceId: incident.id,
        patientId: incident.patientId,
        purpose: 'security',
        reason: `超过 ${this.escalationMinutes()} 分钟未确认`,
        result: 'success',
      });
      const admins = (await this.store.listUsers()).filter(
        (user) =>
          user.role === 'sys_admin' ||
          (user.role === 'org_admin' &&
            user.organizationId === incident.organizationId),
      );
      for (const admin of admins) {
        await this.store.addNotification({
          userId: admin.id,
          title: '紧急调阅事件超时未处置',
          body: `事件 ${incident.id} 已超过 ${this.escalationMinutes()} 分钟未确认，系统已自动升级，请立即处置。`,
          patientId: incident.patientId,
        });
      }
      const webhookUrl = process.env.BREAK_GLASS_ALERT_WEBHOOK_URL;
      if (webhookUrl) {
        try {
          const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(process.env.BREAK_GLASS_ALERT_WEBHOOK_TOKEN
                ? {
                    Authorization: `Bearer ${process.env.BREAK_GLASS_ALERT_WEBHOOK_TOKEN}`,
                  }
                : {}),
            },
            body: JSON.stringify({
              type: 'break_glass_incident_escalated',
              incidentId: incident.id,
              riskLevel: incident.riskLevel,
              flags: incident.flags,
              organizationId: incident.organizationId,
              createdAt: incident.createdAt,
              ageMinutes: Math.round(
                (now - new Date(incident.createdAt).getTime()) / 60_000,
              ),
            }),
            signal: AbortSignal.timeout(5_000),
          });
          if (response.ok) webhookDelivered += 1;
        } catch {
          // External alert channel is best effort; the in-app queue remains authoritative.
        }
      }
    }
    return {
      checkedAt: new Date().toISOString(),
      escalationMinutes: this.escalationMinutes(),
      escalated,
      webhookDelivered,
    };
  }

  async acknowledgeIncident(user: AuthUser, id: string) {
    const data = await this.listIncidents(user);
    const incident = data.items.find((item) => item.id === id);
    if (!incident) throw new NotFoundException('Incident not found');
    if (incident.status === 'resolved') {
      throw new BadRequestException('Incident already resolved');
    }
    const updated = await this.store.updateBreakGlassIncident(id, {
      status: 'acknowledged',
      acknowledgedAt: new Date().toISOString(),
      acknowledgedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'break_glass.incident_ack',
      resourceType: 'break_glass_incident',
      resourceId: id,
      patientId: incident.patientId,
      purpose: 'security',
      result: 'success',
    });
    return updated;
  }

  async resolveIncident(user: AuthUser, id: string, note: string) {
    const cleaned = note?.trim() ?? '';
    if (cleaned.length < 5) {
      throw new BadRequestException(
        'Resolution note must be at least 5 characters',
      );
    }
    const data = await this.listIncidents(user);
    const incident = data.items.find((item) => item.id === id);
    if (!incident) throw new NotFoundException('Incident not found');
    const updated = await this.store.updateBreakGlassIncident(id, {
      status: 'resolved',
      resolvedAt: new Date().toISOString(),
      resolvedBy: user.userId,
      resolutionNote: cleaned,
    });
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'break_glass.incident_resolve',
      resourceType: 'break_glass_incident',
      resourceId: id,
      patientId: incident.patientId,
      purpose: 'security',
      reason: cleaned,
      result: 'success',
    });
    return updated;
  }

  async incidentSummary(user: AuthUser) {
    const data = await this.listIncidents(user);
    const summary = {
      ...data.summary,
      overdue: data.items.filter((item) => item.overdue).length,
      escalated: data.items.filter((item) => Boolean(item.escalatedAt)).length,
    };
    const byOrganization = new Map<string, number>();
    for (const item of data.items) {
      const key = item.organizationId ?? 'unknown';
      byOrganization.set(key, (byOrganization.get(key) ?? 0) + 1);
    }
    return {
      generatedAt: data.generatedAt,
      summary,
      byOrganization: [...byOrganization.entries()].map(
        ([organizationId, count]) => ({
          organizationId,
          organizationName:
            this.config.organizations.find((org) => org.id === organizationId)
              ?.name ?? organizationId,
          count,
        }),
      ),
      boundary: '仅聚合统计，不含患者姓名、调阅原因或单条记录。',
    };
  }

  async get(user: AuthUser, id: string) {
    const data = await this.list(user);
    const item = data.items.find((entry) => entry.id === id);
    if (!item) throw new NotFoundException('Break-glass access not found');
    return item;
  }
}
