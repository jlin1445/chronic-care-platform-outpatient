import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { StoreService } from '../store/store.service';
import { AppConfigService } from '../config/app-config.service';
import { AuthUser } from '../common/auth.types';
import {
  handedOffPatientIds,
  isHandedOffFrom,
  isPrimaryClinicianFor,
} from '../common/handover-access';
import { isCareAccessActive } from '../common/care-access';
import { assessBreakGlass } from '../common/break-glass-risk';
import {
  NotificationPayload,
  S0Notifier,
} from './s0-notifier';
import { CareGapTaskService } from '../care-gap/care-gap-task.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { CarePlanDto, SignCarePlanDto } from './care-plan.dto';
import {
  CompleteReferralDto,
  CreateReferralDto,
  DeclineReferralDto,
} from './referral.dto';
import {
  AckAlertDto,
  CloseAlertDto,
  CompleteFollowUpAlertDto,
  PatientTargetsDto,
  SnoozeAlertDto,
  UnsnoozeAlertDto,
  CreateFollowUpDto,
  CreatePartnerServiceRequestDto,
  EscalateAlertDto,
  ResolvePartnerEscalationDto,
} from './clinician.dto';
import {
  Alert,
  AlertSeverity,
  AlertStatus,
  FollowUp,
  FollowUpType,
} from '../store/store.types';
import {
  bmiCategory,
  bmiFor,
  waistAssessment,
  waistHeightAssessment,
  withBmi,
} from '../patient/baseline.util';
import { renderHandoverPdf } from './transfer-handover-pdf';
import { zipSync } from 'fflate';
import { withAllergyWarnings } from '../patient/medication.util';
import { assessWaistQuality } from '../patient/waist-quality';
import {
  organizationName,
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';

@Injectable()
export class ClinicianService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
    private readonly notifier: S0Notifier,
    private readonly careGapTasks: CareGapTaskService,
    private readonly knowledge: KnowledgeService,
  ) {}

  private async scopedPatientIds(user?: AuthUser): Promise<Set<string> | null> {
    if (!user || !['gp', 'specialist'].includes(user.role)) return null;
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (!scope) return new Set();
    const patients = await this.store.listPatients();
    const access = await this.store.listPatientCareAccess();
    const handedOff = await handedOffPatientIds(this.store, user.userId);
    const handovers = await this.store.listPatientHandovers();
    const primaryByPatient = new Map<string, (typeof handovers)[number]>();
    for (const handover of handovers
      .filter((item) => item.status === 'accepted')
      .sort(
        (a, b) =>
          new Date(b.acceptedAt ?? b.createdAt).getTime() -
          new Date(a.acceptedAt ?? a.createdAt).getTime(),
      )) {
      if (!primaryByPatient.has(handover.patientId)) {
        primaryByPatient.set(handover.patientId, handover);
      }
    }
    return new Set(
      patients
        .filter((patient) => {
          if (handedOff.has(patient.id)) return false;
          const primaryMe =
            primaryByPatient.get(patient.id)?.toUserId === user.userId;
          const granted = access.some(
            (item) =>
              item.patientId === patient.id &&
              isCareAccessActive(item) &&
              ((item.userId && item.userId === user?.userId) ||
                (!item.userId && scope.has(item.organizationId))),
          );
          return primaryMe || granted;
        })
        .map((patient) => patient.id),
    );
  }

  async worklist(user?: AuthUser) {
    const patientIds = await this.scopedPatientIds(user);
    const alerts = await this.decorateAlerts(
      (await this.store.listAlerts()).filter(
        (alert) => !patientIds || patientIds.has(alert.patientId),
      ),
    );
    const active = alerts.filter((alert) => alert.status !== 'closed');
    const open = active.filter((alert) => alert.status === 'open');
    const now = Date.now();
    const s2Alerts = active.filter((a) => a.severity === 'S2');
    const recentClosed = alerts
      .filter((alert) => alert.status === 'closed')
      .sort(
        (a, b) =>
          new Date(b.closedAt ?? b.createdAt).getTime() -
          new Date(a.closedAt ?? a.createdAt).getTime(),
      )
      .slice(0, 10);
    const overdue = active.filter(
      (a) => new Date(a.slaDueAt).getTime() < now,
    );
    const organizations = await organizationTree(this.store, this.config);
    const scope = user ? scopedOrganizationIds(organizations, user) : null;
    const access = await this.store.listPatientCareAccess();
    const coManagedPatientIds = new Set(
      access
        .filter(
          (item) =>
            isCareAccessActive(item) &&
            (item.userId
              ? item.userId === user?.userId
              : !scope || scope.has(item.organizationId)),
        )
        .map((item) => item.patientId),
    );
    const coManagedAlertPatientIds = new Set(
      access
        .filter(
          (item) =>
            isCareAccessActive(item) &&
            (item.dataScopes ?? []).some((scope) =>
              ['all', 'alerts'].includes(scope),
            ) &&
            (item.userId
              ? item.userId === user?.userId
              : !scope || scope.has(item.organizationId)),
        )
        .map((item) => item.patientId),
    );
    const coManagedAlerts = active.filter((alert) =>
      coManagedAlertPatientIds.has(alert.patientId),
    );
    const allPatients = await this.store.listPatients();
    const primaryPatientIds = new Set(
      allPatients
        .filter(
          (patient) =>
            !scope ||
            (patient.organizationId && scope.has(patient.organizationId)) ||
            (patient.residentOrgId && scope.has(patient.residentOrgId)),
        )
        .map((patient) => patient.id),
    );
    const coManagedOnlyPatientIds = new Set(
      [...coManagedPatientIds].filter((id) => !primaryPatientIds.has(id)),
    );
    const coManagedPatients = (
      await Promise.all(
        allPatients
          .filter((patient) => coManagedPatientIds.has(patient.id))
          .map(async (patient) => {
            const measurements = await this.store.listMeasurements(
              patient.id,
            );
            return {
              id: patient.id,
              displayName: patient.name,
              diseases: patient.diseases,
              managingOrgName:
                organizations.find(
                  (org) => org.id === patient.organizationId,
                )?.name ?? patient.organizationId,
              openAlerts: active.filter(
                (alert) => alert.patientId === patient.id,
              ).length,
              lastMeasurementAt: measurements[0]?.measuredAt ?? null,
            };
          }),
      )
    ).sort((a, b) => b.openAlerts - a.openAlerts);
    const transferFollowUps = [];
    for (const request of await this.store.listTransferRequests()) {
      if (request.status !== 'accepted' || !request.acceptedAt) continue;
      if (patientIds && !patientIds.has(request.patientId)) continue;
      if (
        request.followUpAssignedTo &&
        request.followUpAssignedTo !== user?.userId
      ) {
        continue;
      }
      const patient = await this.store.getPatient(request.patientId);
      if (!patient) continue;
      const followUps = await this.store.listFollowUps(patient.id);
      const followed = followUps.some(
        (item) =>
          new Date(item.createdAt).getTime() >=
          new Date(request.acceptedAt!).getTime(),
      );
      if (followed) continue;
      const dueAt = new Date(
        new Date(request.acceptedAt).getTime() + 7 * 86_400_000,
      ).toISOString();
      transferFollowUps.push({
        requestId: request.id,
        patientId: patient.id,
        patientName: patient.name,
        acceptedAt: request.acceptedAt,
        dueAt,
        overdue: Date.now() > new Date(dueAt).getTime(),
        assignedToMe: request.followUpAssignedTo === user?.userId,
        assigneeName: request.followUpAssignedTo
          ? (await this.store.findUserById(request.followUpAssignedTo))?.name
          : undefined,
        escalationCount: request.followUpEscalationCount ?? 0,
      });
    }
    const workbenchPatients = allPatients.filter(
      (patient) => !patientIds || patientIds.has(patient.id),
    );
    const dueFollowUpMap = new Map<
      string,
      { name: string; count: number; nextAt: string }
    >();
    const pendingLabReviewMap = new Map<
      string,
      { name: string; count: number; nextAt: string }
    >();
    const labGapIds = new Set([
      't2dm-hba1c',
      'kidney-screening',
      'ckd-egfr',
      'lipid-ldl',
    ]);
    const waistRetestMap = new Map<
      string,
      { name: string; count: number; nextAt: string }
    >();
    let unsignedCarePlans = 0;
    let pendingReferrals = 0;
    let unverifiedDocuments = 0;
    const nowValue = Date.now();
    for (const patient of workbenchPatients) {
      const [followUps, carePlans, referrals, documents] =
        await Promise.all([
          this.store.listFollowUps(patient.id),
          this.store.listCarePlans(patient.id),
          this.store.listReferrals(patient.id),
          this.store.listDocuments(patient.id),
        ]);
      const hasLabGap = followUps.some(
        (task) =>
          !task.completedAt &&
          task.meta?.taskType === 'care_gap' &&
          labGapIds.has(String(task.meta?.gapId ?? '')),
      );
      const pendingLabDocuments = documents.filter(
        (doc) => doc.type === 'lab_report' && !doc.verifiedBy,
      );
      if (hasLabGap && pendingLabDocuments.length) {
        pendingLabReviewMap.set(patient.id, {
          name: patient.name,
          count: pendingLabDocuments.length,
          nextAt: pendingLabDocuments[0].createdAt,
        });
      }
      for (const task of followUps) {
        if (task.completedAt) continue;
        const isWaist = String(task.assessment ?? '').startsWith(
          '腰围复测',
        );
        const due =
          task.scheduledAt &&
          new Date(task.scheduledAt).getTime() <= nowValue;
        if (!isWaist && due) {
          const current = dueFollowUpMap.get(patient.id) ?? {
            name: patient.name,
            count: 0,
            nextAt: task.scheduledAt!,
          };
          current.count += 1;
          if (
            new Date(task.scheduledAt!).getTime() <
            new Date(current.nextAt).getTime()
          ) {
            current.nextAt = task.scheduledAt!;
          }
          dueFollowUpMap.set(patient.id, current);
        }
        if (isWaist) {
          const current = waistRetestMap.get(patient.id) ?? {
            name: patient.name,
            count: 0,
            nextAt: task.scheduledAt ?? '',
          };
          current.count += 1;
          if (
            task.scheduledAt &&
            (!current.nextAt ||
              new Date(task.scheduledAt).getTime() <
                new Date(current.nextAt).getTime())
          ) {
            current.nextAt = task.scheduledAt;
          }
          waistRetestMap.set(patient.id, current);
        }
      }
      unsignedCarePlans += carePlans.filter(
        (plan) =>
          !plan.signedAt &&
          ['draft', 'pending_approval'].includes(plan.status),
      ).length;
      pendingReferrals += referrals.filter(
        (referral) => referral.status === 'sent',
      ).length;
      unverifiedDocuments += documents.filter(
        (document) => !document.verifiedAt,
      ).length;
    }
    const taskPatients = (
      map: Map<string, { name: string; count: number; nextAt: string }>,
    ) =>
      [...map.entries()]
        .map(([patientId, value]) => ({ patientId, ...value }))
        .sort(
          (a, b) =>
            new Date(a.nextAt || 0).getTime() -
            new Date(b.nextAt || 0).getTime(),
        )
        .slice(0, 5);

    return {
      counts: {
        s0: open.filter((a) => a.severity === 'S0' && !a.acknowledgedAt).length,
        s1: open.filter((a) => a.severity === 'S1' && !a.acknowledgedAt).length,
        s2: s2Alerts.length,
        s2Overdue: overdue.filter((a) => a.severity === 'S2').length,
        overdue: overdue.length,
        open: open.length,
      },
      urgent: open.filter(
        (a) =>
          (a.severity === 'S0' || a.severity === 'S1') &&
          !coManagedOnlyPatientIds.has(a.patientId),
      ),
      followUps: s2Alerts.filter(
        (a) => !coManagedOnlyPatientIds.has(a.patientId),
      ),
      transferFollowUps,
      coManagedAlerts,
      coManagedPatients,
      recentClosed,
      partnerEscalations: await this.store.listPartnerEscalations({
        status: 'open',
      }),
      workbench: {
        dueFollowUps: {
          count: [...dueFollowUpMap.values()].reduce(
            (sum, item) => sum + item.count,
            0,
          ),
          patients: taskPatients(dueFollowUpMap),
        },
        waistRetests: {
          count: [...waistRetestMap.values()].reduce(
            (sum, item) => sum + item.count,
            0,
          ),
          patients: taskPatients(waistRetestMap),
        },
        unsignedCarePlans,
        pendingReferrals,
        unverifiedDocuments,
        pendingLabReviews: {
          count: [...pendingLabReviewMap.values()].reduce(
            (sum, item) => sum + item.count,
            0,
          ),
          patients: taskPatients(pendingLabReviewMap),
        },
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private async decorateAlerts(alerts: Alert[]): Promise<Alert[]> {
    return Promise.all(
      alerts.map(async (alert) => {
        const patient = await this.store.getPatient(alert.patientId);
        const decorated: Alert = {
          ...alert,
          patientName: patient?.name,
        };
        if (!alert.assignedTo) return decorated;
        const user = await this.store.findUserById(alert.assignedTo);
        return { ...decorated, assignedToName: user?.name };
      }),
    );
  }

  async listAlerts(
    user?: AuthUser,
    status?: AlertStatus,
    severity?: AlertSeverity,
  ) {
    const patientIds = await this.scopedPatientIds(user);
    return this.decorateAlerts(
      (await this.store.listAlerts({ status, severity })).filter(
        (alert) => !patientIds || patientIds.has(alert.patientId),
      ),
    );
  }

  escalationPolicy() {
    const policy =
      this.config.tenant.escalation?.s0 ?? {
        ackSlaMinutes: 5,
        steps: [],
        onCall: {},
        adapterStatus: 'policy_only',
      };
    return {
      ...policy,
      adapterStatus: this.notifier.simulated ? 'simulated' : 'webhook',
      onCallCurrent: this.resolveOnCall(policy),
    };
  }

  private resolveOnCall(policy: any): {
    target: string;
    key: string;
    name: string;
    phone: string | null;
  } {
    const schedule = Array.isArray(policy.onCall?.schedule)
      ? policy.onCall.schedule
      : [];
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: this.config.timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const weekdayName = parts.find((part) => part.type === 'weekday')?.value ?? 'Mon';
    const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
    const weekday: Record<string, number> = {
      Sun: 7,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const now = hour * 60 + minute;
    const slot = schedule.find((item: any) => {
      const days = Array.isArray(item.days) ? item.days : [];
      if (days.length && !days.includes(weekday[weekdayName])) return false;
      const [startH, startM] = String(item.start ?? '00:00').split(':').map(Number);
      const [endH, endM] = String(item.end ?? '23:59').split(':').map(Number);
      const start = startH * 60 + startM;
      const end = endH * 60 + endM;
      return now >= start && now <= end;
    });
    const key = String(slot?.target ?? 'gp').replace('on_call_', '');
    const person = policy.onCall?.[key] ?? {};
    return {
      target: String(slot?.target ?? 'on_call_gp'),
      key,
      name: String(person.name ?? '值班医生（未配置）'),
      phone: person.phone ?? null,
    };
  }

  async alertEvents(id: string) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    const events = await this.store.listAlertEvents(id);
    return Promise.all(
      events.map(async (event) => {
        if (!event.actorId) return event;
        if (event.actorId === 'system') {
          return { ...event, actorName: '系统' };
        }
        const actor = await this.store.findUserById(event.actorId);
        return { ...event, actorName: actor?.name };
      }),
    );
  }

  async escalate(user: AuthUser, id: string, dto: EscalateAlertDto) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    if (alert.status === 'closed') {
      throw new ConflictException('Closed alert cannot be escalated');
    }

    const event = await this.store.addAlertEvent({
      alertId: alert.id,
      action: 'escalated',
      actorId: user.userId,
      note: dto.reason,
    });

    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.escalate',
      resourceType: 'alert',
      resourceId: alert.id,
      patientId: alert.patientId,
      purpose: 'care',
      result: 'success',
    });

    return { alert, event, policy: this.escalationPolicy() };
  }

  /**
   * Durable event-based outbox scan. Each policy step is dispatched at most
   * once unless a previous attempt failed (max 3 attempts). The worker and
   * the manual "run now" endpoint share this method.
   */
  private async runCoManagedEscalations() {
    const now = Date.now();
    const alerts = (await this.store.listAlerts()).filter(
      (alert) =>
        alert.status !== 'closed' &&
        ['S0', 'S1'].includes(alert.severity) &&
        new Date(alert.slaDueAt).getTime() < now,
    );
    let escalated = 0;
    for (const alert of alerts) {
      const events = await this.store.listAlertEvents(alert.id);
      if (events.some((event) => event.action === 'co_managed_escalated')) {
        continue;
      }
      const access = (await this.store.listPatientCareAccess(alert.patientId)).filter(
        (item) =>
          isCareAccessActive(item) &&
          (item.dataScopes ?? []).some((scope) =>
            ['all', 'alerts'].includes(scope),
          ),
      );
      if (!access.length) continue;
      const users = await this.store.listUsers();
      const admins = new Map<string, string>();
      const shanghaiNow = new Date(now + 8 * 3_600_000);
      const weekday = String(shanghaiNow.getUTCDay() || 7);
      const minute =
        shanghaiNow.getUTCHours() * 60 + shanghaiNow.getUTCMinutes();
      for (const item of access) {
        const onCall = (
          await this.store.listOrganizationOnCall(item.organizationId)
        )
          .filter((entry) => {
            const days = entry.weekdays.split(',').map((day) => day.trim());
            if (!days.includes(weekday)) return false;
            return entry.startMinute <= entry.endMinute
              ? minute >= entry.startMinute && minute < entry.endMinute
              : minute >= entry.startMinute || minute < entry.endMinute;
          })
          .map((entry) => users.find((member) => member.id === entry.userId))
          .find((member) => member && member.status !== 'disabled');
        if (onCall) {
          admins.set(onCall.id, onCall.name);
          continue;
        }
        for (const member of users) {
          if (
            member.role === 'org_admin' &&
            member.organizationId === item.organizationId &&
            member.status !== 'disabled'
          ) {
            admins.set(member.id, member.name);
          }
        }
      }
      if (!admins.size) {
        for (const member of users) {
          if (member.role === 'sys_admin' && member.status !== 'disabled') {
            admins.set(member.id, member.name);
          }
        }
      }
      for (const [userId] of admins) {
        await this.store.addNotification({
          userId,
          title: `共管患者 ${alert.severity} 预警超时`,
          body: `${alert.message}；共管机构负责人请及时处理。`,
          patientId: alert.patientId,
          link: `/alerts/${alert.id}`,
        });
      }
      await this.store.addAlertEvent({
        alertId: alert.id,
        action: 'co_managed_escalated',
        actorId: 'system',
        note: `共管预警超时，通知 ${admins.size} 名机构负责人`,
      });
      escalated += 1;
    }
    return { scanned: alerts.length, escalated };
  }

  async runEscalations() {
    const coManaged = await this.runCoManagedEscalations();
    const now = Date.now();
    const alerts = await this.store.listAlerts({ status: 'open', severity: 'S0' });
    const policy = this.escalationPolicy();
    const notified: Array<{
      alertId: string;
      deliveryId: string;
      step: number;
      channel: string;
      target: string;
      status: 'sent' | 'failed' | 'simulated';
    }> = [];

    for (const alert of alerts) {
      const events = await this.store.listAlertEvents(alert.id);
      const ageMinutes = (now - new Date(alert.createdAt).getTime()) / 60_000;
      let hasEscalated = events.some((event) => event.action === 'escalated');

      for (const step of policy.steps ?? []) {
        if (ageMinutes < Number(step.delayMinutes ?? 0)) continue;

        const deliveries = events
          .filter((event) => event.action.startsWith('notify_'))
          .map((event) => {
            try {
              return {
                ...(JSON.parse(event.note ?? '{}') as NotificationPayload),
                action: event.action,
              };
            } catch {
              return null;
            }
          })
          .filter(Boolean) as Array<NotificationPayload & { action: string }>;

        const forStep = deliveries.filter(
          (item) =>
            item.step === Number(step.delayMinutes) &&
            item.channel === step.channel,
        );
        if (forStep.some((item) => item.status === 'sent')) continue;
        if (forStep.some((item) => item.status === 'simulated')) continue;
        if (forStep.some((item) => item.status === 'queued')) continue;
        const failed = forStep.filter((item) => item.status === 'failed');
        if (failed.length >= 3) continue;

        if (!hasEscalated) {
          await this.store.addAlertEvent({
            alertId: alert.id,
            action: 'escalated',
            actorId: 'system',
            note: `S0 升级策略启动：${policy.steps.length} 级通知`,
          });
          hasEscalated = true;
        }

        const onCall = this.resolveOnCall(policy);
        const attempts = failed.length + 1;
        const base: NotificationPayload = {
          deliveryId: randomUUID(),
          alertId: alert.id,
          step: Number(step.delayMinutes),
          channel: String(step.channel),
          target: String(step.target),
          targetName: onCall.name,
          phone: onCall.phone,
          attempts,
          status: 'queued',
          simulated: this.notifier.simulated,
        };
        const queuedEvent = await this.store.addAlertEvent({
          alertId: alert.id,
          action: 'notify_queued',
          actorId: 'system',
          note: JSON.stringify(base),
        });
        events.push(queuedEvent);

        const result = await this.notifier.dispatch({
          ...base,
          message: `S0 未处理：${alert.message}（患者 ${alert.patientId}）`,
        });
        const finalPayload: NotificationPayload = {
          ...base,
          status: result.status,
          error: result.error,
          providerRequestId: result.providerRequestId,
        };
        const finalEvent = await this.store.addAlertEvent({
          alertId: alert.id,
          action: `notify_${result.status}`,
          actorId: 'system',
          note: JSON.stringify(finalPayload),
        });
        events.push(finalEvent);
        notified.push({
          alertId: alert.id,
          deliveryId: base.deliveryId,
          step: base.step,
          channel: base.channel,
          target: base.targetName,
          status: result.status,
        });
      }
    }

    return {
      scanned: alerts.length,
      notified,
      failed: notified.filter((item) => item.status === 'failed').length,
      policy,
      coManaged,
    };
  }

  async runFollowUpEscalations() {
    const alerts = (await this.store.listAlerts({ severity: 'S2' })).filter(
      (alert) => alert.status !== 'closed',
    );
    const now = Date.now();
    const overdue = alerts.filter(
      (alert) => new Date(alert.slaDueAt).getTime() < now,
    );
    const policy = this.config.tenant.escalation?.s0 ?? {};
    const current = this.resolveOnCall(policy);
    const targetUser = current.phone
      ? await this.store.findUserByPhone(current.phone)
      : undefined;
    const escalated: Array<{
      alertId: string;
      assignedTo: string | null;
      assignedToName: string | null;
      dueAt: string;
    }> = [];

    for (const alert of overdue) {
      const events = await this.store.listAlertEvents(alert.id);
      if (
        events.some(
          (event) =>
            event.action === 'follow_up_escalated' ||
            event.action === 'follow_up_overdue',
        )
      ) {
        continue;
      }

      const alreadyAssigned = Boolean(alert.assignedTo);
      let assignedTo = alert.assignedTo ?? null;
      let assignedToName: string | null = null;
      if (alreadyAssigned && alert.assignedTo) {
        assignedToName =
          (await this.store.findUserById(alert.assignedTo))?.name ?? null;
      } else if (targetUser) {
        const updated = await this.store.assignAlert(alert.id, targetUser.id);
        assignedTo = updated?.assignedTo ?? targetUser.id;
        assignedToName = targetUser.name;
      }

      await this.store.addAlertEvent({
        alertId: alert.id,
        action: alreadyAssigned ? 'follow_up_overdue' : 'follow_up_escalated',
        actorId: 'system',
        note: JSON.stringify({
          reason: 'sla_overdue',
          dueAt: alert.slaDueAt,
          assignedTo,
          assignedToName,
          onCallName: current.name,
          onCallPhone: current.phone,
        }),
      });
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: 'system',
        actorRole: 'org_admin',
        action: 'alert.follow_up_escalate',
        resourceType: 'alert',
        resourceId: alert.id,
        patientId: alert.patientId,
        purpose: 'care',
        result: 'success',
      });
      escalated.push({
        alertId: alert.id,
        assignedTo,
        assignedToName,
        dueAt: alert.slaDueAt,
      });
    }

    return {
      scanned: alerts.length,
      overdue: overdue.length,
      escalated,
      onCall: {
        name: current.name,
        userId: targetUser?.id ?? null,
      },
    };
  }

  async assignableUsers(user: AuthUser) {
    const me = await this.store.findUserById(user.userId);
    return (await this.store.listUsers())
      .filter(
        (item) =>
          ['gp', 'specialist'].includes(item.role) &&
          item.status !== 'disabled' &&
          (!me?.organizationId ||
            item.organizationId === me.organizationId),
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        role: item.role,
        organizationId: item.organizationId,
      }));
  }

  async batchAssign(
    user: AuthUser,
    alertIds: string[],
    assigneeId: string,
  ) {
    const target = await this.store.findUserById(assigneeId);
    const me = await this.store.findUserById(user.userId);
    if (
      !target ||
      !['gp', 'specialist'].includes(target.role) ||
      target.status === 'disabled' ||
      (me?.organizationId &&
        target.organizationId !== me.organizationId)
    ) {
      throw new BadRequestException('Invalid assignee');
    }
    const patientIds = await this.scopedPatientIds(user);
    let assigned = 0;
    let skipped = 0;
    for (const id of [...new Set(alertIds)]) {
      const alert = await this.store.getAlert(id);
      if (!alert || alert.status === 'closed') {
        skipped += 1;
        continue;
      }
      if (patientIds && !patientIds.has(alert.patientId)) {
        skipped += 1;
        continue;
      }
      const updated = await this.store.assignAlert(id, target.id);
      if (!updated) {
        skipped += 1;
        continue;
      }
      await this.store.addAlertEvent({
        alertId: id,
        action: 'batch_assigned',
        actorId: user.userId,
        note: `批量转派给 ${target.name}`,
      });
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: 'alert.batch_assign',
        resourceType: 'alert',
        resourceId: id,
        patientId: alert.patientId,
        purpose: 'care',
        reason: `assignee:${target.id}`,
        result: 'success',
      });
      assigned += 1;
    }
    return { assigned, skipped, assigneeName: target.name };
  }

  async batchClaim(user: AuthUser, alertIds: string[]) {
    const patientIds = await this.scopedPatientIds(user);
    let claimed = 0;
    let skipped = 0;
    for (const id of [...new Set(alertIds)]) {
      const alert = await this.store.getAlert(id);
      if (!alert || alert.status === 'closed') {
        skipped += 1;
        continue;
      }
      if (patientIds && !patientIds.has(alert.patientId)) {
        skipped += 1;
        continue;
      }
      const updated = await this.store.assignAlert(id, user.userId);
      if (!updated) {
        skipped += 1;
        continue;
      }
      await this.store.addAlertEvent({
        alertId: id,
        action: 'batch_claimed',
        actorId: user.userId,
        note: '批量认领预警',
      });
      await this.store.addAudit({
        tenantId: 'guangzhou-tianhe',
        actorId: user.userId,
        actorRole: user.role,
        action: 'alert.batch_claim',
        resourceType: 'alert',
        resourceId: id,
        patientId: alert.patientId,
        purpose: 'care',
        result: 'success',
      });
      claimed += 1;
    }
    return { claimed, skipped };
  }

  async acknowledge(user: AuthUser, id: string, dto: AckAlertDto) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    if (alert.status !== 'open') {
      throw new ConflictException('Alert is not open');
    }
    const updated = await this.store.acknowledgeAlert(id, user.userId);
    if (!updated) throw new ConflictException('Alert could not be acknowledged');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.ack',
      resourceType: 'alert',
      resourceId: id,
      patientId: alert.patientId,
      purpose: 'care',
      result: 'success',
    });
    return { ...updated, action: dto.action, note: dto.note ?? null };
  }

  async snooze(user: AuthUser, id: string, dto: SnoozeAlertDto) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    if (alert.status === 'closed') {
      throw new ConflictException('Alert is already closed');
    }
    const snoozedUntil = new Date(
      Date.now() + dto.days * 24 * 60 * 60 * 1000,
    ).toISOString();
    const updated = await this.store.snoozeAlert(
      id,
      user.userId,
      snoozedUntil,
      dto.reason.trim(),
    );
    if (!updated) throw new ConflictException('Alert could not be snoozed');
    await this.store.addAlertEvent({
      alertId: id,
      action: 'snoozed',
      actorId: user.userId,
      note: `${dto.days} 天：${dto.reason.trim()}`,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.snooze',
      resourceType: 'alert',
      resourceId: id,
      patientId: alert.patientId,
      purpose: 'care',
      reason: dto.reason.trim(),
      result: 'success',
    });
    return updated;
  }

  async unsnooze(user: AuthUser, id: string, dto: UnsnoozeAlertDto) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    if (alert.status === 'closed') {
      throw new ConflictException('Alert is already closed');
    }
    const updated = await this.store.unsnoozeAlert(id, user.userId);
    if (!updated) throw new ConflictException('Alert could not be unsnoozed');
    await this.store.addAlertEvent({
      alertId: id,
      action: 'unsnoozed',
      actorId: user.userId,
      note: dto.reason.trim(),
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.unsnooze',
      resourceType: 'alert',
      resourceId: id,
      patientId: alert.patientId,
      purpose: 'care',
      reason: dto.reason.trim(),
      result: 'success',
    });
    return updated;
  }

  async close(user: AuthUser, id: string, dto: CloseAlertDto) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    if (alert.status === 'closed') {
      throw new ConflictException('Alert is already closed');
    }
    const updated = await this.store.closeAlert(id, user.userId, dto.disposition, dto.note);
    if (!updated) throw new ConflictException('Alert could not be closed');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.close',
      resourceType: 'alert',
      resourceId: id,
      patientId: alert.patientId,
      purpose: 'care',
      result: 'success',
    });
    return updated;
  }

  async completeFollowUpAlert(
    user: AuthUser,
    id: string,
    dto: CompleteFollowUpAlertDto,
  ) {
    const alert = await this.store.getAlert(id);
    if (!alert) throw new NotFoundException('Alert not found');
    if (alert.status === 'closed') {
      throw new ConflictException('Alert is already closed');
    }
    if (alert.severity !== 'S2') {
      throw new ConflictException('Only S2 follow-up alerts can use this action');
    }

    if (alert.status === 'open') {
      await this.store.acknowledgeAlert(id, user.userId);
    }

    const followUp = await this.addFollowUp(user, alert.patientId, {
      type: dto.type,
      completedAt: new Date().toISOString(),
      outcome: dto.outcome,
      assessment: dto.note,
      nextAt: dto.nextAt,
      channel: dto.type,
    });

    const disposition =
      dto.outcome === 'completed'
        ? 'resolved'
        : dto.outcome === 'declined'
          ? 'patient_declined'
          : 'unable_to_contact';
    const typeLabels: Record<string, string> = {
      phone: '电话',
      video: '视频',
      clinic: '门诊',
      home: '家庭',
      message: '消息',
    };
    const outcomeLabels: Record<string, string> = {
      completed: '已完成',
      declined: '患者拒绝',
      unable_to_contact: '无法联系',
    };
    const updated = await this.store.closeAlert(
      id,
      user.userId,
      disposition,
      `随访（${typeLabels[dto.type] ?? dto.type}，${
        outcomeLabels[dto.outcome] ?? dto.outcome
      }）：${dto.note}`,
    );
    if (!updated) throw new ConflictException('Alert could not be closed');

    await this.store.addAlertEvent({
      alertId: id,
      action: 'follow_up_completed',
      actorId: user.userId,
      note: JSON.stringify({
        followUpId: followUp.id,
        type: dto.type,
        outcome: dto.outcome,
        nextAt: dto.nextAt ?? null,
      }),
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'alert.follow_up',
      resourceType: 'alert',
      resourceId: id,
      patientId: alert.patientId,
      purpose: 'care',
      result: 'success',
    });

    return { alert: updated, followUp };
  }

  async claimTransferFollowUp(user: AuthUser, requestId: string) {
    const request = (await this.store.listTransferRequests()).find(
      (item) => item.id === requestId,
    );
    if (!request || request.status !== 'accepted') {
      throw new NotFoundException('Transfer follow-up not found');
    }
    if (
      request.followUpAssignedTo &&
      request.followUpAssignedTo !== user.userId
    ) {
      throw new ConflictException('Task has already been claimed');
    }
    const patientIds = await this.scopedPatientIds(user);
    if (patientIds && !patientIds.has(request.patientId)) {
      throw new ForbiddenException('Task is outside your organization scope');
    }
    const updated = await this.store.updateTransferRequest(requestId, {
      followUpAssignedTo: user.userId,
      followUpAssignedAt: new Date().toISOString(),
    });
    return { id: updated?.id, assignedToMe: true };
  }

  async searchPatients(user: AuthUser, query: string) {
    const q = String(query ?? '').trim();
    if (!q) return [];
    const summaries = await this.listPatients(user);
    const patientIds = new Set<string>();
    const matchedUser =
      (await this.store.findUserByPhone(q)) ??
      (await this.store.findUserByIdNumber(q));
    if (matchedUser) {
      const patient = await this.store.getPatientByUserId(matchedUser.id);
      if (patient) patientIds.add(patient.id);
    }
    const lowered = q.toLowerCase();
    return summaries.filter(
      (patient) =>
        patientIds.has(patient.id) ||
        patient.displayName.toLowerCase().includes(lowered) ||
        patient.id.toLowerCase().includes(lowered) ||
        patient.diseases.some((disease) =>
          disease.toLowerCase().includes(lowered),
        ),
    ).slice(0, 30);
  }

  async patientAccessSummary(user: AuthUser) {
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    if (!scope) {
      return {
        hospitalName: null,
        hospitalManaged: 0,
        hospitalResident: 0,
        assignedToMe: 0,
        coManaged: 0,
        accessible: 0,
        unassignedInHospital: 0,
      };
    }
    const patients = await this.store.listPatients();
    const access = await this.store.listPatientCareAccess();
    const handovers = await this.store.listPatientHandovers();
    const handedOff = await handedOffPatientIds(this.store, user.userId);
    const latestAcceptedByPatient = new Map<string, (typeof handovers)[number]>();
    for (const handover of handovers
      .filter((item) => item.status === 'accepted')
      .sort(
        (a, b) =>
          new Date(b.acceptedAt ?? b.createdAt).getTime() -
          new Date(a.acceptedAt ?? a.createdAt).getTime(),
      )) {
      if (!latestAcceptedByPatient.has(handover.patientId)) {
        latestAcceptedByPatient.set(handover.patientId, handover);
      }
    }
    const primaryIds = new Set(
      [...latestAcceptedByPatient.values()]
        .filter(
          (item) =>
            item.toUserId === user.userId && !handedOff.has(item.patientId),
        )
        .map((item) => item.patientId),
    );
    const coManagedIds = new Set(
      access
        .filter(
          (item) =>
            isCareAccessActive(item) &&
            ((item.userId && item.userId === user.userId) ||
              (!item.userId && scope && scope.has(item.organizationId))),
        )
        .map((item) => item.patientId),
    );
    const hospitalManaged = patients.filter(
      (patient) =>
        !scope ||
        Boolean(patient.organizationId && scope.has(patient.organizationId)),
    ).length;
    const hospitalResident = patients.filter(
      (patient) =>
        !scope ||
        Boolean(patient.residentOrgId && scope.has(patient.residentOrgId)),
    ).length;
    const primaryOrganization = user.organizationId
      ? organizations.find((org) => org.id === user.organizationId)
      : undefined;
    return {
      hospitalName: primaryOrganization?.name ?? null,
      hospitalManaged,
      hospitalResident,
      assignedToMe: primaryIds.size,
      coManaged: coManagedIds.size,
      accessible: [...new Set([...primaryIds, ...coManagedIds])].length,
      unassignedInHospital: Math.max(
        0,
        patients.filter(
          (patient) =>
            (!scope ||
              Boolean(
                patient.organizationId && scope.has(patient.organizationId),
              )) &&
            !primaryIds.has(patient.id) &&
            !coManagedIds.has(patient.id),
        ).length,
      ),
    };
  }

  async listPatients(user?: AuthUser) {
    const patientIds = await this.scopedPatientIds(user);
    const organizations = await organizationTree(this.store, this.config);
    const scope = user ? scopedOrganizationIds(organizations, user) : null;
    const access = await this.store.listPatientCareAccess();
    const patients = (await this.store.listPatients()).filter(
      (patient) => !patientIds || patientIds.has(patient.id),
    );
    const openAlerts = (await this.store.listAlerts({ status: 'open' })).filter(
      (alert) => !patientIds || patientIds.has(alert.patientId),
    );
    const handovers = await this.store.listPatientHandovers();
    const allUsers = await this.store.listUsers();
    const acceptedByPatient = new Map<string, (typeof handovers)[number]>();
    for (const handover of handovers
      .filter((item) => item.status === 'accepted')
      .sort(
        (a, b) =>
          new Date(b.acceptedAt ?? b.createdAt).getTime() -
          new Date(a.acceptedAt ?? a.createdAt).getTime(),
      )) {
      if (!acceptedByPatient.has(handover.patientId)) {
        acceptedByPatient.set(handover.patientId, handover);
      }
    }
    return Promise.all(
      patients.map(async (patient) => {
        const measurements = await this.store.listMeasurements(patient.id);
        const accessTypes: string[] = [];
        if (
          !scope ||
          (patient.organizationId && scope.has(patient.organizationId))
        ) {
          accessTypes.push('managing');
        }
        if (
          !scope ||
          (patient.residentOrgId && scope.has(patient.residentOrgId))
        ) {
          accessTypes.push('resident');
        }
        const coManaged = access.filter(
          (item) =>
            item.patientId === patient.id &&
            isCareAccessActive(item) &&
            (item.userId
              ? item.userId === user?.userId
              : !scope || scope.has(item.organizationId)),
        );
        if (coManaged.length) accessTypes.push('co_managed');
        const primary = acceptedByPatient.get(patient.id);
        const primaryUser = primary
          ? allUsers.find((item) => item.id === primary.toUserId)
          : undefined;
        return {
          id: patient.id,
          primaryClinicianId: primary?.toUserId,
          primaryClinicianName: primaryUser?.name,
          responsibleForMe: primary?.toUserId === user?.userId,
          displayName: patient.name,
          diseases: patient.diseases,
          lastMeasurementAt: measurements[0]?.measuredAt ?? null,
          openAlerts: openAlerts.filter((a) => a.patientId === patient.id).length,
          consentActive: await this.store.hasConsent(patient.id),
          accessTypes,
          managingOrgName:
            organizations.find((org) => org.id === patient.organizationId)
              ?.name ?? patient.organizationId,
          residentOrgName:
            organizations.find((org) => org.id === patient.residentOrgId)
              ?.name ?? patient.residentOrgId,
          coManagedOrgNames: coManaged.map(
            (item) =>
              organizations.find((org) => org.id === item.organizationId)
                ?.name ?? item.organizationId,
          ),
        };
      }),
    );
  }

  async sendPatientMessage(
    user: AuthUser,
    patientId: string,
    body: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const text = String(body ?? '').trim();
    if (text.length < 2 || text.length > 1000) {
      throw new BadRequestException('消息内容需为 2–1000 个字符');
    }
    if (!patient.userId) {
      throw new BadRequestException('患者尚未绑定登录账号，无法发送消息');
    }
    const notification = await this.store.addNotification({
      userId: patient.userId,
      title: '医护消息',
      body: text,
      patientId: patient.id,
      link: `clinician:${user.userId}`,
    });
    await this.store.addNotification({
      userId: user.userId,
      title: '医护消息（已发送）',
      body: text,
      patientId: patient.id,
      link: `patient:${patient.id}`,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.message.send',
      resourceType: 'patient',
      resourceId: patient.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: 'clinician_message',
    });
    return {
      sent: true,
      patientId: patient.id,
      notificationId: notification.id,
      sentAt: notification.createdAt,
    };
  }

  async carePlans(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const items = await this.store.listCarePlans(patient.id);
    return {
      items,
      active: items.find((plan) => plan.status === 'active') ?? null,
      draft: items.find((plan) => plan.status === 'draft') ?? null,
    };
  }

  private assertDietPlanMatchesPatient(
    patient: { id: string; name: string },
    dietPlan?: Record<string, unknown>,
  ) {
    if (!dietPlan) return;
    const snapshot = dietPlan.patient as
      | { id?: string; name?: string }
      | undefined;
    if (!snapshot) return;
    if (snapshot.id && snapshot.id !== patient.id) {
      throw new BadRequestException(
        '膳食处方中的患者身份与当前患者不一致，请重新生成膳食草案后再保存',
      );
    }
    if (snapshot.name && snapshot.name !== patient.name) {
      throw new BadRequestException(
        '膳食处方中的患者姓名与当前患者不一致，请重新生成膳食草案后再保存',
      );
    }
  }

  async createCarePlan(
    user: AuthUser,
    patientId: string,
    dto: CarePlanDto,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    this.assertDietPlanMatchesPatient(patient, dto.dietPlan);
    const plan = await this.store.createCarePlan({
      patientId: patient.id,
      createdBy: user.userId,
      plan: dto,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'care_plan.create',
      resourceType: 'care_plan',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return plan;
  }

  async updateCarePlan(user: AuthUser, id: string, dto: CarePlanDto) {
    const existing = await this.store.getCarePlan(id);
    if (!existing) throw new NotFoundException('Care plan not found');
    if (existing.status !== 'draft') {
      throw new BadRequestException('Only draft plans can be edited');
    }
    const patient = await this.store.getPatient(existing.patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    this.assertDietPlanMatchesPatient(patient, dto.dietPlan);
    const updated = await this.store.updateCarePlan(id, dto);
    if (!updated) throw new BadRequestException('Unable to update care plan');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'care_plan.update',
      resourceType: 'care_plan',
      patientId: existing.patientId,
      purpose: 'care',
      result: 'success',
    });
    return updated;
  }

  private planFollowUpDays(text?: string): number {
    const weeks = text?.match(/(\d+)\s*周/);
    if (weeks) return Math.min(84, Math.max(1, Number(weeks[1]) * 7));
    const months = text?.match(/(\d+)\s*个?月/);
    if (months) return Math.min(180, Math.max(7, Number(months[1]) * 30));
    return 14;
  }

  async signCarePlan(user: AuthUser, id: string, dto?: SignCarePlanDto) {
    const existing = await this.store.getCarePlan(id);
    if (!existing) throw new NotFoundException('Care plan not found');
    if (existing.status !== 'draft') {
      throw new BadRequestException('Only draft plans can be signed');
    }
    const isGuidelinePath =
      existing.title.includes('指南建议') ||
      (existing.notes ?? '').includes('指南依据');
    if (isGuidelinePath && dto?.pathwayReviewed !== true) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PATHWAY_REVIEW_REQUIRED',
        message: '请先确认已核对指南路径建议，再签名发布',
      });
    }
    let followUpInput: Omit<FollowUp, 'id' | 'createdAt'> | undefined;
    if (isGuidelinePath) {
      const followUps = await this.store.listFollowUps(existing.patientId);
      const alreadyExists = followUps.some(
        (item) =>
          !item.completedAt &&
          (item.meta?.taskType === 'plan_follow_up' ||
            String(item.assessment ?? '').startsWith('管理计划随访：')),
      );
      if (!alreadyExists) {
        const days = this.planFollowUpDays(existing.followUp);
        followUpInput = {
          patientId: existing.patientId,
          type: 'phone',
          scheduledAt: new Date(
            Date.now() + days * 86_400_000,
          ).toISOString(),
          assessment: `管理计划随访：${existing.title}（v${existing.version}）`,
          planChanges: '由管理计划签名自动生成首次随访任务。',
          meta: {
            taskType: 'plan_follow_up',
            source: 'care_plan',
            planId: existing.id,
          },
          providerId: user.userId,
        };
      }
    }
    const signed = await this.store.signCarePlan(
      id,
      user.userId,
      followUpInput,
    );
    if (!signed) throw new BadRequestException('Unable to sign care plan');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'care_plan.sign',
      resourceType: 'care_plan',
      patientId: existing.patientId,
      purpose: 'care',
      reason: isGuidelinePath
        ? JSON.stringify({
            pathwayReviewed: true,
            title: existing.title,
            guidelineRefs: (existing.notes ?? '')
              .split('\n')
              .filter((line) => line.startsWith('指南依据：'))
              .join('；'),
          })
        : undefined,
      result: 'success',
    });
    return signed;
  }

  async referrals(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const items = await this.store.listReferrals(patient.id);
    return items.map((item) => this.decorateReferral(item));
  }

  async referralSlots(user: AuthUser) {
    const orgId = await this.userOrgId(user);
    return this.store.listReferralSlots(orgId);
  }

  async createReferralSlot(
    user: AuthUser,
    dto: {
      department: string;
      doctorId?: string;
      startsAt: string;
      endsAt?: string;
      capacity: number;
    },
  ) {
    const orgId = await this.userOrgId(user);
    if (new Date(dto.startsAt).getTime() <= Date.now()) {
      throw new BadRequestException('Slot time must be in the future');
    }
    const slot = await this.store.createReferralSlot({
      orgId,
      department: dto.department.trim(),
      doctorId: dto.doctorId,
      startsAt: dto.startsAt,
      endsAt: dto.endsAt,
      capacity: dto.capacity,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.slot_create',
      resourceType: 'referral',
      resourceId: slot.id,
      purpose: 'referral',
      result: 'success',
    });
    return slot;
  }

  async referralTargets(user: AuthUser) {
    const orgId = await this.userOrgId(user);
    const source = this.config.organizations.find((org) => org.id === orgId);
    return this.config.organizations
      .filter(
        (org) =>
          org.id !== orgId &&
          ['hospital', 'primary_care'].includes(org.type),
      )
      .map((org) => ({
        id: org.id,
        name: org.name,
        type: org.type,
        ...this.referralContext(source, org),
      }));
  }

  private orgLevel(org?: {
    serviceLevel?: string | null;
    businessLevel?: string | null;
    adminLevel?: string | null;
    type?: string;
  }): string {
    if (!org) return 'unknown';
    if (org.serviceLevel) return org.serviceLevel;
    if (org.businessLevel) return org.businessLevel;
    if (org.adminLevel) return org.adminLevel;
    return org.type ?? 'unknown';
  }

  private orgRank(level: string): number {
    return (
      {
        primary: 1,
        secondary: 2,
        tertiary: 3,
      }[level] ?? 0
    );
  }

  private referralContext(
    fromOrg?: {
      id?: string;
      serviceLevel?: string | null;
      businessLevel?: string | null;
      adminLevel?: string | null;
      type?: string;
      networkId?: string | null;
    },
    toOrg?: {
      id?: string;
      serviceLevel?: string | null;
      businessLevel?: string | null;
      adminLevel?: string | null;
      type?: string;
      networkId?: string | null;
    },
  ) {
    const fromLevel = this.orgLevel(fromOrg);
    const toLevel = this.orgLevel(toOrg);
    const fromRank = this.orgRank(fromLevel);
    const toRank = this.orgRank(toLevel);
    const direction =
      fromRank && toRank
        ? toRank > fromRank
          ? ('up' as const)
          : toRank < fromRank
            ? ('down' as const)
            : ('peer' as const)
        : undefined;
    const sharedNetwork =
      fromOrg?.networkId && toOrg?.networkId
        ? fromOrg.networkId === toOrg.networkId
        : undefined;
    return {
      direction,
      fromOrgLevel: fromLevel,
      toOrgLevel: toLevel,
      networkId:
        sharedNetwork === true
          ? (fromOrg?.networkId ?? toOrg?.networkId ?? undefined)
          : undefined,
      inNetwork: sharedNetwork,
    };
  }

  async referralInbox(user: AuthUser) {
    const orgId = await this.userOrgId(user);
    const items = await this.store.listReferralInbox(orgId);
    return items.map((item) => this.decorateReferral(item));
  }

  async createReferral(
    user: AuthUser,
    patientId: string,
    dto: CreateReferralDto,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const fromOrgId = await this.userOrgId(user);
    if (fromOrgId === dto.toOrgId) {
      throw new BadRequestException('Cannot refer to the same organization');
    }
    const target = this.config.organizations.find(
      (org) => org.id === dto.toOrgId,
    );
    if (!target) throw new BadRequestException('Target organization not found');
    const existing = await this.store.listReferrals(patient.id);
    const activeReferrals = existing.filter(
      (item) => item.status === 'sent' || item.status === 'accepted',
    );
    const preferredOrgId = activeReferrals[0]?.toOrgId;
    const sameTarget = activeReferrals.some(
      (item) => item.toOrgId === dto.toOrgId,
    );
    if (
      activeReferrals.length &&
      dto.toOrgId !== preferredOrgId &&
      !dto.confirmDifferentOrg
    ) {
      throw new BadRequestException(
        '该患者已有活动转诊，多专科优先选择同一接收机构；如确需不同机构，请确认后重新提交',
      );
    }
    if (
      sameTarget &&
      activeReferrals.some(
        (item) =>
          item.toOrgId === dto.toOrgId &&
          item.reason.trim() === dto.reason.trim(),
      )
    ) {
      throw new ConflictException('该机构已有相同理由的活动转诊');
    }
    const measurements = await this.store.listMeasurements(patient.id);
    const latest = measurements[0];
    const plan = await this.store.getActiveCarePlan(patient.id);
    const fromOrg = this.config.organizations.find(
      (org) => org.id === fromOrgId,
    );
    const context = this.referralContext(fromOrg, target);
    const referral = await this.store.createReferral({
      patientId: patient.id,
      fromOrgId,
      toOrgId: dto.toOrgId,
      reason: dto.reason.trim(),
      urgency: dto.urgency,
      ...context,
      episodeId: randomUUID(),
      summary: {
        diseases: patient.diseases,
        latestMeasurement: latest
          ? `${latest.type}: ${Object.values(latest.values).join('/')}`
          : undefined,
        carePlanVersion: plan?.version,
        notes: dto.notes?.trim(),
      },
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.create',
      resourceType: 'referral',
      resourceId: referral.id,
      patientId: patient.id,
      purpose: 'referral',
      result: 'success',
    });
    return this.decorateReferral(referral);
  }

  async acceptReferral(user: AuthUser, id: string) {
    const orgId = await this.userOrgId(user);
    const referral = await this.store.acceptReferral(id, user.userId, orgId);
    if (!referral) {
      throw new BadRequestException('Referral is not pending for this organization');
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.accept',
      resourceType: 'referral',
      resourceId: referral.id,
      patientId: referral.patientId,
      purpose: 'referral',
      result: 'success',
    });
    if (referral.parentReferralId) {
      await this.createDownReferralFollowUp(referral, user);
    }
    return this.decorateReferral(referral);
  }

  async scheduleReferral(
    user: AuthUser,
    id: string,
    dto: {
      appointmentAt: string;
      toDepartment?: string;
      toDoctorId?: string;
    },
  ) {
    const orgId = await this.userOrgId(user);
    const referral = await this.store.scheduleReferral(
      id,
      { ...dto, scheduledBy: user.userId },
      orgId,
    );
    if (!referral) {
      throw new BadRequestException(
        'Referral is not pending for this organization',
      );
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.schedule',
      resourceType: 'referral',
      resourceId: referral.id,
      patientId: referral.patientId,
      purpose: 'referral',
      result: 'success',
    });
    const patient = await this.store.getPatient(referral.patientId);
    if (patient?.userId) {
      const targetOrg = this.config.organizations.find(
        (org) => org.id === referral.toOrgId,
      );
      await this.store.addNotification({
        userId: patient.userId,
        title: '转诊预约已安排',
        body: `请于 ${new Date(dto.appointmentAt).toLocaleString('zh-CN', {
          timeZone: 'Asia/Shanghai',
        })} 到 ${targetOrg?.name ?? '接收机构'}${
          dto.toDepartment ? ` ${dto.toDepartment}` : ''
        }就诊。`,
        patientId: patient.id,
      });
    }
    return this.decorateReferral(referral);
  }

  private async createDownReferralFollowUp(
    referral: {
      id: string;
      patientId: string;
      returnPlan?: string;
      outcome?: string;
      followUpAt?: string;
    },
    user: AuthUser,
  ) {
    const patient = await this.store.getPatient(referral.patientId);
    if (!patient) return;
    const existing = (await this.store.listFollowUps(patient.id)).find(
      (item) =>
        !item.completedAt &&
        (item.meta?.taskType === 'transfer_follow_up' ||
          String(item.assessment ?? '').startsWith('下转随访')),
    );
    if (existing) return;
    const scheduledAt =
      referral.followUpAt ??
      new Date(Date.now() + 7 * 86_400_000).toISOString();
    try {
      await this.store.addFollowUp({
        patientId: patient.id,
        type: 'phone',
        scheduledAt,
        assessment: `下转随访：${
          referral.returnPlan ??
          referral.outcome ??
          '按上级医院下转计划完成首次随访'
        }`,
        meta: {
          taskType: 'transfer_follow_up',
          source: 'referral',
        },
        providerId: user.userId,
      });
    } catch {
      return;
    }
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '下转随访已安排',
        body: '上级医院已完成转诊，社区将在计划时间完成首次随访。',
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.down_followup_create',
      resourceType: 'follow_up',
      patientId: patient.id,
      purpose: 'referral',
      result: 'success',
    });
  }

  async rescheduleReferral(
    user: AuthUser,
    id: string,
    dto: {
      appointmentAt: string;
      toDepartment?: string;
      toDoctorId?: string;
    },
  ) {
    const orgId = await this.userOrgId(user);
    const existing = await this.store.getReferral(id);
    if (
      !existing ||
      existing.toOrgId !== orgId ||
      !existing.appointmentAt
    ) {
      throw new BadRequestException('Referral appointment not found');
    }
    if (existing.slotId) {
      await this.store.releaseReferralSlot(
        existing.slotId,
        existing.toOrgId,
      );
    }
    const updated = await this.store.updateReferral(id, {
      appointmentAt: dto.appointmentAt,
      toDepartment: dto.toDepartment,
      toDoctorId: dto.toDoctorId,
      slotId: undefined,
      appointmentStatus: 'scheduled',
      patientConfirmedAt: undefined,
      appointmentCancelledAt: undefined,
      appointmentCancelReason: undefined,
      appointmentRemindedAt: undefined,
      rebookStatus: 'accepted',
      rebookPreferredAt: undefined,
      rebookNote: undefined,
      rebookDecidedAt: new Date().toISOString(),
      rebookDeclineReason: undefined,
    });
    if (!updated) throw new BadRequestException('Unable to reschedule');
    const patient = await this.store.getPatient(existing.patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '转诊预约已改约',
        body: `预约时间已调整为 ${new Date(
          dto.appointmentAt,
        ).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}${
          dto.toDepartment ? `，科室：${dto.toDepartment}` : ''
        }。`,
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.appointment_reschedule',
      resourceType: 'referral',
      resourceId: id,
      patientId: existing.patientId,
      purpose: 'referral',
      result: 'success',
    });
    return this.decorateReferral(updated);
  }

  async cancelReferralAppointment(
    user: AuthUser,
    id: string,
    reason: string,
  ) {
    const orgId = await this.userOrgId(user);
    const existing = await this.store.getReferral(id);
    if (
      !existing ||
      existing.toOrgId !== orgId ||
      !existing.appointmentAt
    ) {
      throw new BadRequestException('Referral appointment not found');
    }
    const updated = await this.store.updateReferral(id, {
      appointmentStatus: 'cancelled',
      appointmentCancelledAt: new Date().toISOString(),
      appointmentCancelReason: reason.trim(),
      slotId: undefined,
    });
    if (existing.slotId) {
      await this.store.releaseReferralSlot(
        existing.slotId,
        existing.toOrgId,
      );
    }
    if (!updated) throw new BadRequestException('Unable to cancel');
    const patient = await this.store.getPatient(existing.patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '转诊预约已取消',
        body: `接收机构已取消本次预约：${reason.trim()}。请联系医护重新安排。`,
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.appointment_clinician_cancel',
      resourceType: 'referral',
      resourceId: id,
      patientId: existing.patientId,
      purpose: 'referral',
      reason: reason.trim(),
      result: 'success',
    });
    return this.decorateReferral(updated);
  }

  async checkInReferral(user: AuthUser, id: string) {
    const orgId = await this.userOrgId(user);
    const existing = await this.store.getReferral(id);
    if (
      !existing ||
      existing.toOrgId !== orgId ||
      !existing.appointmentAt ||
      existing.appointmentStatus === 'cancelled'
    ) {
      throw new BadRequestException('Referral appointment not found');
    }
    const updated = await this.store.updateReferral(id, {
      visitStatus: 'checked_in',
      checkedInAt: new Date().toISOString(),
    });
    if (!updated) throw new BadRequestException('Unable to check in');
    const patient = await this.store.getPatient(existing.patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '转诊已签到',
        body: '接收机构已确认您到院签到，请按预约科室就诊。',
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.check_in',
      resourceType: 'referral',
      resourceId: id,
      patientId: existing.patientId,
      purpose: 'referral',
      result: 'success',
    });
    return this.decorateReferral(updated);
  }

  async markReferralNoShow(user: AuthUser, id: string, reason?: string) {
    const orgId = await this.userOrgId(user);
    const existing = await this.store.getReferral(id);
    if (!existing || existing.toOrgId !== orgId) {
      throw new BadRequestException('Referral not found');
    }
    const updated = await this.store.updateReferral(id, {
      visitStatus: 'no_show',
      noShowAt: new Date().toISOString(),
      noShowReason: reason?.trim() || '医护标记未到诊',
    });
    if (!updated) throw new BadRequestException('Unable to mark no-show');
    const patient = await this.store.getPatient(existing.patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '转诊预约未到诊',
        body: '本次预约未记录到诊，请尽快联系医护重新安排。',
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.no_show',
      resourceType: 'referral',
      resourceId: id,
      patientId: existing.patientId,
      purpose: 'referral',
      result: 'success',
    });
    return this.decorateReferral(updated);
  }

  async declineRebooking(user: AuthUser, id: string, reason: string) {
    const orgId = await this.userOrgId(user);
    const existing = await this.store.getReferral(id);
    if (
      !existing ||
      existing.toOrgId !== orgId ||
      existing.rebookStatus !== 'pending'
    ) {
      throw new BadRequestException('Rebook request not found');
    }
    const updated = await this.store.updateReferral(id, {
      rebookStatus: 'declined',
      rebookDecidedAt: new Date().toISOString(),
      rebookDeclineReason: reason.trim(),
    });
    if (!updated) throw new BadRequestException('Unable to decline rebook');
    const patient = await this.store.getPatient(existing.patientId);
    if (patient?.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '复约申请未通过',
        body: `接收机构暂未接受本次复约申请：${reason.trim()}。请联系医护重新安排。`,
        patientId: patient.id,
      });
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.rebook_decline',
      resourceType: 'referral',
      resourceId: id,
      patientId: existing.patientId,
      purpose: 'referral',
      reason: reason.trim(),
      result: 'success',
    });
    return this.decorateReferral(updated);
  }

  async completeReferral(
    user: AuthUser,
    id: string,
    dto: CompleteReferralDto,
  ) {
    const orgId = await this.userOrgId(user);
    const referral = await this.store.completeReferral(
      id,
      dto.outcome.trim(),
      orgId,
      {
        diagnosis: dto.diagnosis?.trim(),
        treatment: dto.treatment?.trim(),
        medicationPlan: dto.medicationPlan?.trim(),
        returnPlan: dto.returnPlan?.trim(),
        followUpAt: dto.followUpAt,
      },
    );
    if (!referral) {
      throw new BadRequestException('Referral is not accepted for this organization');
    }
    const visitedAt = new Date().toISOString();
    await this.store.updateReferral(id, {
      visitStatus: 'visited',
      visitedAt,
    });
    referral.visitStatus = 'visited';
    referral.visitedAt = visitedAt;
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.complete',
      resourceType: 'referral',
      resourceId: referral.id,
      patientId: referral.patientId,
      purpose: 'referral',
      result: 'success',
    });
    return this.decorateReferral(referral);
  }

  async returnReferral(
    user: AuthUser,
    id: string,
    dto: CompleteReferralDto,
  ) {
    const orgId = await this.userOrgId(user);
    const existing = await this.store.getReferral(id);
    if (
      !existing ||
      existing.toOrgId !== orgId ||
      existing.status !== 'accepted'
    ) {
      throw new BadRequestException('Referral is not accepted for this organization');
    }
    const completed = await this.store.completeReferral(
      id,
      dto.outcome.trim(),
      orgId,
      {
        diagnosis: dto.diagnosis?.trim(),
        treatment: dto.treatment?.trim(),
        medicationPlan: dto.medicationPlan?.trim(),
        returnPlan: dto.returnPlan?.trim(),
        followUpAt: dto.followUpAt,
      },
    );
    if (!completed) throw new BadRequestException('Unable to complete referral');
    const fromOrg = this.config.organizations.find((org) => org.id === orgId);
    const toOrg = this.config.organizations.find(
      (org) => org.id === existing.fromOrgId,
    );
    const returned = await this.store.createReferral({
      patientId: existing.patientId,
      fromOrgId: orgId,
      toOrgId: existing.fromOrgId,
      reason: `转回社区：${dto.outcome.trim()}`,
      urgency: 'routine',
      ...this.referralContext(fromOrg, toOrg),
      episodeId: existing.episodeId ?? existing.id,
      parentReferralId: existing.id,
      returnPlan: dto.returnPlan?.trim(),
      followUpAt: dto.followUpAt,
      summary: {
        ...existing.summary,
        notes: dto.outcome.trim(),
      },
      createdBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.return',
      resourceType: 'referral',
      resourceId: completed.id,
      patientId: existing.patientId,
      purpose: 'referral',
      result: 'success',
    });
    return {
      completed: this.decorateReferral(completed),
      returned: this.decorateReferral(returned),
    };
  }

  async declineReferral(
    user: AuthUser,
    id: string,
    dto: DeclineReferralDto,
  ) {
    const orgId = await this.userOrgId(user);
    const referral = await this.store.declineReferral(
      id,
      dto.reason.trim(),
      orgId,
    );
    if (!referral) {
      throw new BadRequestException('Referral is not pending for this organization');
    }
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'referral.decline',
      resourceType: 'referral',
      resourceId: referral.id,
      patientId: referral.patientId,
      purpose: 'referral',
      result: 'success',
    });
    return this.decorateReferral(referral);
  }

  private async userOrgId(user: AuthUser): Promise<string> {
    const record = await this.store.findUserById(user.userId);
    const orgId =
      record?.organizationId ??
      this.config.organizations.find((org) => org.type === 'primary_care')?.id;
    if (!orgId) throw new BadRequestException('User organization is not configured');
    return orgId;
  }

  private decorateReferral(referral: {
    fromOrgId: string;
    toOrgId: string;
  } & Record<string, any>) {
    const fromOrg = this.config.organizations.find(
      (org) => org.id === referral.fromOrgId,
    );
    const toOrg = this.config.organizations.find(
      (org) => org.id === referral.toOrgId,
    );
    const context = this.referralContext(fromOrg, toOrg);
    return {
      ...referral,
      fromOrgName: fromOrg?.name,
      toOrgName: toOrg?.name,
      ...context,
      direction: referral.direction ?? context.direction,
      fromOrgLevel: referral.fromOrgLevel ?? context.fromOrgLevel,
      toOrgLevel: referral.toOrgLevel ?? context.toOrgLevel,
      inNetwork: referral.inNetwork ?? context.inNetwork,
    };
  }

  private async buildTransferHandover(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const requests = (await this.store.listTransferRequests())
      .filter(
        (item) =>
          item.patientId === patient.id &&
          item.status === 'accepted' &&
          item.acceptedAt,
      )
      .sort(
        (a, b) =>
          new Date(b.acceptedAt!).getTime() -
          new Date(a.acceptedAt!).getTime(),
      );
    const request = requests[0];
    if (!request) return null;
    const followUps = (await this.store.listFollowUps(patient.id))
      .filter(
        (item) =>
          new Date(item.createdAt).getTime() >=
          new Date(request.acceptedAt!).getTime(),
      )
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    const followUp = followUps[0];
    if (!followUp) {
      return {
        requestId: request.id,
        status: 'pending_first_followup' as const,
        acceptedAt: request.acceptedAt,
        fromOrgName: this.config.organizations.find(
          (org) => org.id === request.fromOrgId,
        )?.name,
        toOrgName: this.config.organizations.find(
          (org) => org.id === request.toOrgId,
        )?.name,
      };
    }
    const summary =
      request.handoverJson ?? {
        patientName: patient.name,
        diseases: patient.diseases,
        fromOrgId: request.fromOrgId,
        toOrgId: request.toOrgId,
        acceptedAt: request.acceptedAt,
        followUpId: followUp.id,
        followUpType: followUp.type,
        followUpOutcome: followUp.outcome ?? null,
        followUpCompletedAt:
          followUp.completedAt ?? followUp.createdAt,
        assessment: followUp.assessment ?? null,
        planChanges: followUp.planChanges ?? null,
        nextAt: followUp.nextAt ?? null,
      };
    const archivedDocument = (await this.store.listDocuments(patient.id)).find(
      (doc) =>
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferHandoverArchive === true &&
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferRequestId === request.id,
    );
    const archivedPackage = (await this.store.listDocuments(patient.id)).find(
      (doc) =>
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferHandoverPackage === true &&
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferRequestId === request.id,
    );
    return {
      requestId: request.id,
      status: request.handoverSignedAt ? ('signed' as const) : ('draft' as const),
      acceptedAt: request.acceptedAt,
      fromOrgName: this.config.organizations.find(
        (org) => org.id === request.fromOrgId,
      )?.name,
      toOrgName: this.config.organizations.find(
        (org) => org.id === request.toOrgId,
      )?.name,
      summary,
      signedAt: request.handoverSignedAt,
      signedBy: request.handoverSignedBy,
      signedByName: request.handoverSignedBy
        ? (await this.store.findUserById(request.handoverSignedBy))?.name
        : undefined,
      acknowledgedAt: request.handoverAcknowledgedAt,
      acknowledgedBy: request.handoverAcknowledgedBy,
      acknowledgedByName: request.handoverAcknowledgedBy
        ? (await this.store.findUserById(request.handoverAcknowledgedBy))?.name ??
          '患者'
        : undefined,
      archivedDocumentId: archivedDocument?.id,
      archivedPackageDocumentId: archivedPackage?.id,
      archivedPackageSha256: archivedPackage?.sha256,
    };
  }

  async transferHandover(patientId: string) {
    return this.buildTransferHandover(patientId);
  }

  async signTransferHandover(user: AuthUser, patientId: string) {
    const handover = await this.buildTransferHandover(patientId);
    if (!handover) throw new NotFoundException('Transfer record not found');
    if (handover.status === 'pending_first_followup') {
      throw new BadRequestException('Complete the first follow-up first');
    }
    if (handover.status === 'signed') return handover;
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const updated = await this.store.updateTransferRequest(
      handover.requestId,
      {
        handoverJson: handover.summary,
        handoverSignedAt: new Date().toISOString(),
        handoverSignedBy: user.userId,
      },
    );
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_handover_sign',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      ...handover,
      status: 'signed' as const,
      signedAt: updated?.handoverSignedAt,
      signedBy: user.userId,
      signedByName: user.name,
    };
  }

  async transferHandoverPackage(user: AuthUser, patientId: string) {
    const handover = await this.buildTransferHandover(patientId);
    if (!handover) throw new NotFoundException('Transfer record not found');
    if (handover.status !== 'signed') {
      throw new BadRequestException('Handover must be signed before packaging');
    }
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const archived = await this.archiveTransferHandoverPdf(user, patientId);
    const pdf = await this.store.getDocument(patient.id, archived.id);
    if (!pdf?.data) throw new NotFoundException('Archived PDF not found');
    const documents = (await this.store.listDocuments(patient.id)).filter(
      (doc) => {
        const metadata = doc.metadata as Record<string, unknown> | undefined;
        return (
          metadata?.transferRequestId === handover.requestId &&
          metadata?.transferHandoverArchive !== true
        );
      },
    );
    const files: Record<string, Uint8Array> = {
      '交接小结.pdf': new Uint8Array(pdf.data),
    };
    const manifestFiles: Array<Record<string, unknown>> = [
      {
        name: '交接小结.pdf',
        kind: 'handover_summary',
        size: pdf.size,
        sha256: createHash('sha256')
          .update(Buffer.from(pdf.data))
          .digest('hex'),
      },
    ];
    const extensions: Record<string, string> = {
      'application/pdf': 'pdf',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/heic': 'heic',
    };
    for (let index = 0; index < documents.length; index += 1) {
      const doc = documents[index];
      const file = await this.store.getDocument(patient.id, doc.id);
      if (!file?.data) continue;
      const extension = extensions[doc.mime] ?? 'bin';
      const name = `转诊材料/${String(index + 1).padStart(2, '0')}-${doc.type}.${extension}`;
      files[name] = new Uint8Array(file.data);
      manifestFiles.push({
        name,
        kind: 'transfer_material',
        documentId: doc.id,
        type: doc.type,
        mime: doc.mime,
        size: doc.size,
        sha256: createHash('sha256')
          .update(Buffer.from(file.data))
          .digest('hex'),
        createdAt: doc.createdAt,
      });
    }
    const manifest = {
      generatedAt: new Date().toISOString(),
      patientName: patient.name,
      patientId: patient.id,
      transferRequestId: handover.requestId,
      fromOrgName: handover.fromOrgName,
      toOrgName: handover.toOrgName,
      signedAt: handover.signedAt,
      signedByName: handover.signedByName,
      files: manifestFiles,
    };
    files['manifest.json'] = new Uint8Array(
      Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
    );
    const zipped = zipSync(files, { level: 6 });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_handover_package',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      reason: JSON.stringify({
        format: 'zip',
        files: Object.keys(files).length,
      }),
      result: 'success',
    });
    return {
      buffer: Buffer.from(zipped),
      filename: `handover-${patient.id.slice(0, 8)}.zip`,
      fileCount: Object.keys(files).length,
    };
  }

  async archiveTransferHandoverPackage(user: AuthUser, patientId: string) {
    const handover = await this.buildTransferHandover(patientId);
    if (!handover) throw new NotFoundException('Transfer record not found');
    if (handover.status !== 'signed') {
      throw new BadRequestException('Handover must be signed before archiving');
    }
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const existing = (await this.store.listDocuments(patient.id)).find(
      (doc) =>
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferHandoverPackage === true &&
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferRequestId === handover.requestId,
    );
    if (existing) {
      return {
        ...existing,
        existing: true,
        downloadUrl: `/v1/clinician/patients/${patient.id}/documents/${existing.id}/download`,
      };
    }
    const packageResult = await this.transferHandoverPackage(user, patientId);
    const archiveSha256 = createHash('sha256')
      .update(packageResult.buffer)
      .digest('hex');
    const document = await this.store.addDocument({
      patientId: patient.id,
      type: 'other',
      mime: 'application/zip',
      size: packageResult.buffer.length,
      buffer: packageResult.buffer,
      metadata: {
        transferHandoverPackage: true,
        transferRequestId: handover.requestId,
        source: 'system',
        institution: '顺心健康慢病协同管理平台',
        note: '转机构交接资料包',
        fileCount: packageResult.fileCount,
        archiveSha256,
      },
      uploadedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_handover_package_archive',
      resourceType: 'document',
      resourceId: document.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      ...document,
      existing: false,
      downloadUrl: `/v1/clinician/patients/${patient.id}/documents/${document.id}/download`,
    };
  }

  async archiveTransferHandoverPdf(user: AuthUser, patientId: string) {
    const handover = await this.buildTransferHandover(patientId);
    if (!handover) throw new NotFoundException('Transfer record not found');
    if (handover.status !== 'signed') {
      throw new BadRequestException('Handover must be signed before archiving');
    }
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const existing = (await this.store.listDocuments(patient.id)).find(
      (doc) =>
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferHandoverArchive === true &&
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferRequestId === handover.requestId,
    );
    if (existing) {
      return {
        ...existing,
        existing: true,
        downloadUrl: `/v1/clinician/patients/${patient.id}/documents/${existing.id}/download`,
      };
    }
    const summary = (handover.summary ?? {}) as Record<string, unknown>;
    const buffer = await renderHandoverPdf({
      patientName: patient.name,
      patientId: patient.id,
      diseases: patient.diseases,
      fromOrgName: handover.fromOrgName,
      toOrgName: handover.toOrgName,
      acceptedAt: handover.acceptedAt,
      followUpType: String(summary.followUpType ?? ''),
      followUpOutcome: String(summary.followUpOutcome ?? ''),
      followUpCompletedAt: summary.followUpCompletedAt
        ? String(summary.followUpCompletedAt)
        : undefined,
      assessment: String(summary.assessment ?? ''),
      planChanges: String(summary.planChanges ?? ''),
      nextAt: summary.nextAt ? String(summary.nextAt) : '',
      signedAt: handover.signedAt,
      signedByName: handover.signedByName,
      status: 'signed',
    });
    const document = await this.store.addDocument({
      patientId: patient.id,
      type: 'other',
      mime: 'application/pdf',
      size: buffer.length,
      buffer,
      metadata: {
        transferHandoverArchive: true,
        transferRequestId: handover.requestId,
        source: 'system',
        institution: '顺心健康慢病协同管理平台',
        note: '转机构交接小结归档',
      },
      uploadedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.transfer_handover_pdf',
      resourceType: 'document',
      resourceId: document.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return {
      ...document,
      downloadUrl: `/v1/clinician/patients/${patient.id}/documents/${document.id}/download`,
    };
  }

  private async activeBreakGlass(user: AuthUser, patientId: string) {
    const now = Date.now();
    return (await this.store.listBreakGlassAccess(patientId)).find(
      (item) =>
        item.userId === user.userId &&
        !item.revokedAt &&
        new Date(item.expiresAt).getTime() > now,
    );
  }

  async createBreakGlass(
    user: AuthUser,
    patientId: string,
    reason: string,
    minutes = 60,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const cleaned = reason?.trim() ?? '';
    if (cleaned.length < 10) {
      throw new BadRequestException(
        'Break-glass reason must be at least 10 characters',
      );
    }
    if (cleaned.length > 500) {
      throw new BadRequestException('Break-glass reason is too long');
    }
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 120) {
      throw new BadRequestException(
        'Break-glass duration must be between 15 and 120 minutes',
      );
    }
    const existing = await this.activeBreakGlass(user, patient.id);
    if (existing) return { ...existing, reused: true };
    const record = await this.store.findUserById(user.userId);
    const expiresAt = new Date(Date.now() + minutes * 60_000).toISOString();
    const grant = await this.store.addBreakGlassAccess({
      patientId: patient.id,
      userId: user.userId,
      organizationId: record?.organizationId,
      reason: cleaned,
      expiresAt,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'break_glass.grant',
      resourceType: 'patient',
      resourceId: patient.id,
      patientId: patient.id,
      purpose: 'emergency',
      reason: cleaned,
      result: 'success',
    });
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '健康档案被紧急调阅',
        body: `因紧急诊疗需要，医护人员调阅了您的健康档案。原因：${cleaned}。本次访问将在 ${minutes} 分钟内自动失效。`,
        patientId: patient.id,
      });
    }
    const allGrants = await this.store.listBreakGlassAccess();
    const assessment = assessBreakGlass(grant, allGrants, patient);
    let incidentId: string | undefined;
    if (assessment.risk !== 'low') {
      const existingIncident = (
        await this.store.listBreakGlassIncidents()
      ).find((item) => item.breakGlassAccessId === grant.id);
      if (!existingIncident) {
        const incident = await this.store.addBreakGlassIncident({
          breakGlassAccessId: grant.id,
          patientId: patient.id,
          userId: user.userId,
          organizationId: record?.organizationId,
          riskLevel: assessment.risk,
          flags: assessment.flags,
          reason: cleaned,
        });
        incidentId = incident.id;
        await this.store.addAudit({
          tenantId: patient.tenantId,
          actorId: user.userId,
          actorRole: user.role,
          action: 'break_glass.incident_open',
          resourceType: 'break_glass_incident',
          resourceId: incident.id,
          patientId: patient.id,
          purpose: 'security',
          reason: assessment.flags.join('、'),
          result: 'success',
        });
        const admins = (await this.store.listUsers()).filter(
          (item) =>
            item.role === 'sys_admin' ||
            (item.role === 'org_admin' &&
              item.organizationId === record?.organizationId),
        );
        for (const admin of admins) {
          await this.store.addNotification({
            userId: admin.id,
            title: '紧急调阅安全事件',
            body: `患者 ${patient.id} 的紧急调阅被标记为${assessment.risk === 'high' ? '高风险' : '关注'}：${assessment.flags.join('、') || '异常模式'}。请在“紧急调阅”页处置。`,
            patientId: patient.id,
          });
        }
      } else {
        incidentId = existingIncident.id;
      }
    }
    return {
      ...grant,
      patientName: patient.name,
      reused: false,
      risk: assessment.risk,
      flags: assessment.flags,
      incidentId,
    };
  }

  async listBreakGlass(user: AuthUser) {
    const now = Date.now();
    return (await this.store.listBreakGlassAccess())
      .filter((item) => item.userId === user.userId)
      .slice(0, 50)
      .map((item) => ({
        ...item,
        active:
          !item.revokedAt && new Date(item.expiresAt).getTime() > now,
      }));
  }

  async revokeBreakGlass(user: AuthUser, id: string) {
    const grant = (await this.store.listBreakGlassAccess()).find(
      (item) => item.id === id && item.userId === user.userId,
    );
    if (!grant) throw new NotFoundException('Break-glass access not found');
    const revoked = await this.store.revokeBreakGlassAccess(id);
    await this.store.addAudit({
      tenantId: this.config.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'break_glass.revoke',
      resourceType: 'patient',
      resourceId: grant.patientId,
      patientId: grant.patientId,
      purpose: 'emergency',
      reason: grant.reason,
      result: 'success',
    });
    return revoked;
  }

  private async patientAccessScopes(user: AuthUser, patientId: string) {
    const organizations = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(organizations, user);
    const patient = await this.store.getPatient(patientId);
    if (!patient) return new Set<string>();
    if (await this.activeBreakGlass(user, patient.id)) {
      return new Set(['all']);
    }
    if (await isHandedOffFrom(this.store, user.userId, patient.id)) {
      return new Set<string>();
    }
    if (await isPrimaryClinicianFor(this.store, user.userId, patient.id)) {
      return new Set(['all']);
    }
    const patientOrgIds = [patient.organizationId, patient.residentOrgId].filter(
      (value): value is string => Boolean(value),
    );
    if (patientOrgIds.some((organizationId) => scope?.has(organizationId))) {
      return new Set(['all']);
    }
    const grants = (await this.store.listPatientCareAccess(patientId)).filter(
      (item) =>
        isCareAccessActive(item) &&
        (item.userId
          ? item.userId === user.userId
          : !scope || scope.has(item.organizationId)),
    );
    const scopes = new Set<string>();
    for (const grant of grants) {
      for (const dataScope of grant.dataScopes ?? []) scopes.add(dataScope);
    }
    return scopes;
  }

  async getPatientTargets(id: string) {
    const patient = await this.store.getPatient(id);
    if (!patient) throw new NotFoundException('Patient not found');
    return this.store.getPatientTargets(id) ?? null;
  }

  async setPatientTargets(
    user: AuthUser,
    id: string,
    dto: PatientTargetsDto,
  ) {
    const patient = await this.store.getPatient(id);
    if (!patient) throw new NotFoundException('Patient not found');
    const target = await this.store.upsertPatientTargets({
      patientId: id,
      ldlTarget: dto.ldlTarget,
      uricAcidTarget: dto.uricAcidTarget,
      note: dto.note?.trim(),
      updatedBy: user.userId,
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.targets.update',
      resourceType: 'patient',
      resourceId: id,
      patientId: id,
      purpose: 'care',
      reason: `LDL-C ${target.ldlTarget ?? 'default'}；尿酸 ${
        target.uricAcidTarget ?? 'default'
      }`,
      result: 'success',
    });
    return target;
  }

  async clearPatientTargets(user: AuthUser, id: string) {
    const patient = await this.store.getPatient(id);
    if (!patient) throw new NotFoundException('Patient not found');
    await this.store.clearPatientTargets(id);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'patient.targets.clear',
      resourceType: 'patient',
      resourceId: id,
      patientId: id,
      purpose: 'care',
      result: 'success',
    });
    return { cleared: true };
  }


  async careGapOverview(user: AuthUser) {
    const patientIds = await this.scopedPatientIds(user);
    const patients = (await this.store.listPatients())
      .filter((patient) => !patientIds || patientIds.has(patient.id))
      .filter((patient) => (patient.diseases ?? []).length > 0);
    const items: Array<{
      patientId: string;
      patientName: string;
      diseases: string[];
      gapId: string;
      title: string;
      detail: string;
      priority: 'high' | 'medium' | 'low';
      diseaseName: string;
      category: string;
      openTask: boolean;
    }> = [];
    const priorityRank = { high: 3, medium: 2, low: 1 };
    for (const patient of patients) {
      const [gapResult, followUps] = await Promise.all([
        this.knowledge
          .careGaps(user, patient.id, { includeKnowledge: false })
          .catch(() => null),
        this.store.listFollowUps(patient.id),
      ]);
      if (!gapResult) continue;
      const openGapIds = new Set(
        followUps
          .filter(
            (task) =>
              !task.completedAt &&
              task.meta?.taskType === 'care_gap' &&
              task.meta?.gapId,
          )
          .map((task) => String(task.meta?.gapId)),
      );
      for (const gap of gapResult.items ?? []) {
        items.push({
          patientId: patient.id,
          patientName: patient.name,
          diseases: patient.diseases ?? [],
          gapId: gap.id,
          title: gap.title,
          detail: gap.detail,
          priority: gap.priority,
          diseaseName: gap.diseaseName,
          category: gap.category,
          openTask: openGapIds.has(gap.id),
        });
      }
    }
    items.sort(
      (a, b) =>
        priorityRank[b.priority] - priorityRank[a.priority] ||
        a.patientName.localeCompare(b.patientName, 'zh-CN') ||
        a.title.localeCompare(b.title, 'zh-CN'),
    );
    return {
      generatedAt: new Date().toISOString(),
      summary: {
        patients: new Set(items.map((item) => item.patientId)).size,
        total: items.length,
        high: items.filter((item) => item.priority === 'high').length,
        medium: items.filter((item) => item.priority === 'medium').length,
        low: items.filter((item) => item.priority === 'low').length,
        openTasks: items.filter((item) => item.openTask).length,
      },
      items,
      meta: { patientScanned: patients.length, capped: false },
    };
  }

  async createExportRequest(
    user: AuthUser,
    patientIds: string[],
    from?: string,
    to?: string,
  ) {
    const ids = [...new Set(patientIds.filter(Boolean))];
    if (ids.length <= 20) {
      throw new BadRequestException('20 位以内可直接导出，无需审批');
    }
    if (ids.length > 50) {
      throw new BadRequestException('单次最多申请 50 位患者');
    }
    for (const patientId of ids) {
      const scopes = await this.patientAccessScopes(user, patientId);
      if (!scopes.has('all')) {
        throw new ForbiddenException('申请中包含无权访问的患者');
      }
    }
    const request = await this.store.createPatientExportRequest({
      tenantId: user.tenantId,
      organizationId: user.organizationId,
      requestedBy: user.userId,
      patientIds: ids,
      fromDate: from,
      toDate: to,
    });
    const admins = (await this.store.listUsers()).filter(
      (item) =>
        item.tenantId === user.tenantId &&
        ['org_admin', 'region_admin', 'district_admin', 'network_admin', 'city_admin', 'sys_admin'].includes(
          item.role,
        ),
    );
    await Promise.all(
      admins.map((admin) =>
        this.store.addNotification({
          userId: admin.id,
          title: '批量导出待审批',
          body: `${user.name ?? user.userId} 申请导出 ${ids.length} 位患者，请在审计日志页审批。`,
          link: '/admin/audit',
        }),
      ),
    );
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patient_export.request',
      resourceType: 'patient_export_request',
      resourceId: request.id,
      purpose: 'care',
      reason: `申请导出 ${ids.length} 位患者（${from || '不限'} 至 ${to || '不限'}）`,
      result: 'success',
    });
    return request;
  }

  async exportRequests(user: AuthUser) {
    return this.store.listPatientExportRequests(user.tenantId, {
      requestedBy: user.userId,
    });
  }

  async cancelExportRequest(user: AuthUser, id: string) {
    const request = await this.store.getPatientExportRequest(id);
    if (!request || request.tenantId !== user.tenantId) {
      throw new NotFoundException('导出申请不存在');
    }
    if (request.requestedBy !== user.userId) {
      throw new ForbiddenException('只能撤回自己的导出申请');
    }
    const deleted = await this.store.deletePatientExportRequest(id, user.userId);
    if (!deleted) throw new BadRequestException('只有待审批申请可以撤回');
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patient_export.cancel',
      resourceType: 'patient_export_request',
      resourceId: id,
      purpose: 'care',
      reason: `撤回导出申请（${request.patientIds.length} 位患者）`,
      result: 'success',
    });
    return { cancelled: true };
  }

  async startApprovedExportRequest(user: AuthUser, id: string) {
    const request = await this.store.getPatientExportRequest(id);
    if (!request || request.tenantId !== user.tenantId) {
      throw new NotFoundException('导出申请不存在');
    }
    if (request.requestedBy !== user.userId) {
      throw new ForbiddenException('只能下载自己的导出申请');
    }
    if (request.status !== 'approved') {
      throw new BadRequestException('导出申请尚未批准或已使用');
    }
    const existing = (
      await this.store.listExportJobs(
        ['pending', 'running', 'completed'],
        100,
      )
    ).find((job) => job.approvalRequestId === id);
    if (existing) {
      return { id: existing.id, status: existing.status };
    }
    if ((await this.store.countActiveExportJobs(user.tenantId)) >= 2) {
      throw new ServiceUnavailableException('当前已有导出任务在执行，请稍后重试');
    }
    const job = await this.store.createExportJob({
      tenantId: user.tenantId,
      organizationId: user.organizationId,
      requestedBy: user.userId,
      requestedByRole: user.role,
      approvalRequestId: id,
      patientIds: request.patientIds,
      fromDate: request.fromDate,
      toDate: request.toDate,
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patient_export.approved_job',
      resourceType: 'export_job',
      resourceId: job.id,
      purpose: 'care',
      reason: `审批通过后创建异步导出（${request.patientIds.length} 位患者）`,
      result: 'success',
    });
    if (process.env.NODE_ENV !== 'production') {
      const file = await this.exportPatients(
        user,
        request.patientIds,
        request.fromDate,
        request.toDate,
        true,
      );
      await this.store.completeExportJob(job.id, {
        fileName: file.fileName,
        fileSize: file.buffer.length,
        fileData: file.buffer,
        expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      });
      return { id: job.id, status: 'completed' };
    }
    return { id: job.id, status: job.status };
  }

  async downloadExportRequest(user: AuthUser, id: string) {
    const request = await this.store.getPatientExportRequest(id);
    if (!request || request.tenantId !== user.tenantId) {
      throw new NotFoundException('导出申请不存在');
    }
    if (request.requestedBy !== user.userId) {
      throw new ForbiddenException('只能下载自己的导出申请');
    }
    if (request.status !== 'approved') {
      throw new BadRequestException('导出申请尚未批准或已使用');
    }
    const file = await this.exportPatients(
      user,
      request.patientIds,
      request.fromDate,
      request.toDate,
      true,
    );
    await this.store.markPatientExportRequestExported(id);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patient_export.download_approved',
      resourceType: 'patient_export_request',
      resourceId: id,
      purpose: 'care',
      reason: `下载已批准的导出申请（${request.patientIds.length} 位患者）`,
      result: 'success',
    });
    return file;
  }

  async createExportJob(
    user: AuthUser,
    patientIds: string[],
    from?: string,
    to?: string,
  ) {
    const ids = [...new Set(patientIds.filter(Boolean))];
    if (!ids.length) throw new BadRequestException('请选择至少一个患者');
    if (ids.length > 20) {
      throw new BadRequestException('超过 20 位患者请提交导出审批');
    }
    if ((await this.store.countActiveExportJobs(user.tenantId)) >= 2) {
      throw new ServiceUnavailableException('当前已有导出任务在执行，请稍后重试');
    }
    for (const patientId of ids) {
      const scopes = await this.patientAccessScopes(user, patientId);
      if (!scopes.has('all')) {
        throw new ForbiddenException('导出申请中包含无权访问的患者');
      }
    }
    const job = await this.store.createExportJob({
      tenantId: user.tenantId,
      organizationId: user.organizationId,
      requestedBy: user.userId,
      requestedByRole: user.role,
      patientIds: ids,
      fromDate: from,
      toDate: to,
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patient_export.async_create',
      resourceType: 'export_job',
      resourceId: job.id,
      purpose: 'care',
      reason: `创建后台导出任务（${ids.length} 位患者）`,
      result: 'success',
    });
    if (process.env.NODE_ENV !== 'production') {
      const file = await this.exportPatients(user, ids, from, to, true);
      await this.store.completeExportJob(job.id, {
        fileName: file.fileName,
        fileSize: file.buffer.length,
        fileData: file.buffer,
        expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      });
      return { id: job.id, status: 'completed' };
    }
    return { id: job.id, status: job.status };
  }

  async exportJobHistory(user: AuthUser) {
    const jobs = await this.store.listExportJobs(
      ['pending', 'running', 'completed', 'failed', 'expired'],
      100,
    );
    return jobs
      .filter(
        (job) =>
          job.tenantId === user.tenantId &&
          job.requestedBy === user.userId,
      )
      .reverse()
      .map((job) => ({
        id: job.id,
        status: job.status,
        fileName: job.fileName,
        fileSize: job.fileSize,
        error: job.error,
        createdAt: job.createdAt,
        completedAt: job.completedAt,
        expiresAt: job.expiresAt,
        patientCount: job.patientIds.length,
      }));
  }

  async exportJobStatus(user: AuthUser, id: string) {
    const job = await this.store.getExportJob(id);
    if (!job || job.tenantId !== user.tenantId) {
      throw new NotFoundException('导出任务不存在');
    }
    if (job.requestedBy !== user.userId) {
      throw new ForbiddenException('只能查看自己的导出任务');
    }
    return {
      id: job.id,
      status: job.status,
      fileName: job.fileName,
      fileSize: job.fileSize,
      error: job.error,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
      expiresAt: job.expiresAt,
    };
  }

  async downloadExportJob(user: AuthUser, id: string) {
    const job = await this.store.getExportJob(id);
    if (!job || job.tenantId !== user.tenantId) {
      throw new NotFoundException('导出任务不存在');
    }
    if (job.requestedBy !== user.userId) {
      throw new ForbiddenException('只能下载自己的导出任务');
    }
    if (job.status !== 'completed' || !job.fileName) {
      throw new BadRequestException('导出文件尚未生成或已过期');
    }
    const fileData = await this.store.getExportJobFileData(job.id);
    if (!fileData) {
      throw new BadRequestException('导出文件尚未生成或已过期');
    }
    if (job.expiresAt && new Date(job.expiresAt).getTime() < Date.now()) {
      throw new BadRequestException('导出文件已过期，请重新导出');
    }
    if (job.approvalRequestId) {
      await this.store.markPatientExportRequestExported(job.approvalRequestId);
    }
    return { data: fileData, fileName: job.fileName };
  }

  async exportHistory(user: AuthUser) {
    return this.store.queryAudit({
      actorId: user.userId,
      exportOnly: true,
      limit: 50,
    });
  }

  async exportPatients(
    user: AuthUser,
    patientIds: string[],
    from?: string,
    to?: string,
    allowLarge = false,
  ) {
    const ids = [...new Set(patientIds.filter(Boolean))].slice(0, 50);
    if (!ids.length) throw new BadRequestException('请选择至少一个患者');
    if (ids.length > 20 && !allowLarge) {
      throw new BadRequestException('超过 20 位患者需要提交导出审批');
    }
    const files: Record<string, Uint8Array> = {};
    let exported = 0;
    let skipped = 0;
    for (const patientId of ids) {
      const scopes = await this.patientAccessScopes(user, patientId);
      if (!scopes.has('all')) {
        skipped += 1;
        continue;
      }
      const file = await this.exportPatient(user, patientId, from, to);
      files[`${exported + 1}-${file.fileName}`] = new Uint8Array(file.buffer);
      exported += 1;
    }
    if (!exported) throw new ForbiddenException('没有可导出的患者');
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patients.export_batch',
      resourceType: 'patient_export',
      purpose: 'care',
      reason: `批量导出 ${exported} 位患者，跳过 ${skipped} 位；${from || '不限'} 至 ${to || '不限'}`,
      result: 'success',
    });
    return {
      buffer: Buffer.from(zipSync(files, { level: 6 })),
      fileName: `patient-export-${new Date().toISOString().slice(0, 10)}.zip`,
      exported,
      skipped,
    };
  }

  async exportPatient(user: AuthUser, id: string, from?: string, to?: string) {
    const patient = await this.store.getPatient(id);
    if (!patient) throw new NotFoundException('Patient not found');
    const [baseline, measurements, carePlans, followUps, identifiers] = await Promise.all([
      this.store.getBaseline(patient.id),
      this.store.listMeasurements(patient.id),
      this.store.listCarePlans(patient.id),
      this.store.listFollowUps(patient.id),
      this.store.listExternalPatientIdentifiers(user.tenantId, patient.id),
    ]);
    const fromDate = from ? new Date(`${from}T00:00:00+08:00`) : null;
    const toDate = to ? new Date(`${to}T23:59:59.999+08:00`) : null;
    if (fromDate && Number.isNaN(fromDate.getTime())) {
      throw new BadRequestException('Invalid from date');
    }
    if (toDate && Number.isNaN(toDate.getTime())) {
      throw new BadRequestException('Invalid to date');
    }
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('from must be before to');
    }
    const inRange = (value?: string) => {
      if (!fromDate && !toDate) return true;
      if (!value) return false;
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) return false;
      return (
        (!fromDate || time >= fromDate.getTime()) &&
        (!toDate || time <= toDate.getTime())
      );
    };
    const platformMeasurements = measurements.filter(
      (item) => item.source !== 'his_import' && inRange(item.measuredAt),
    );
    const rangedFollowUps = followUps.filter((item) =>
      inRange(item.scheduledAt ?? item.completedAt ?? item.createdAt),
    );
    const wb = XLSX.utils.book_new();
    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['顺心健康 · 患者数据导出'],
        ['导出时间', now],
        ['导出人', user.name ?? user.userId],
        ['患者', patient.name],
        ['平台患者ID', patient.id],
        ['说明', '本文件含敏感健康信息，仅限授权医护使用。'],
        ['时间范围', `${from || '不限'} 至 ${to || '不限'}`],
        ['数据范围', '仅导出平台产生的体征、管理计划、随访；不包含 HIS 导入数据。'],
      ]),
      '00_说明',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['HIS患者ID', '平台患者ID', '姓名', '性别', '出生日期', '手机号', '管理机构'],
        [
          identifiers.map((item) => item.externalPatientId).join('、'),
          patient.id,
          patient.name,
          patient.sex ?? '',
          patient.birthDate ?? '',
          patient.phoneMask ?? patient.phone ?? '',
          patient.organizationId ?? '',
        ],
      ]),
      '01_患者',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['测量时间', '类型', '收缩压', '舒张压', '脉搏', '数值', '单位', '场景/时点', '来源', '评估'],
        ...platformMeasurements.map((item) => [
          item.measuredAt,
          item.type,
          item.values.systolic ?? '',
          item.values.diastolic ?? '',
          item.values.pulse ?? '',
          item.values.value ?? item.values.weightKg ?? item.values.spo2 ?? '',
          item.unit ?? '',
          JSON.stringify(item.context ?? {}),
          item.source,
          item.evaluation?.status ?? '',
        ]),
      ]),
      '02_体征',
    );
    const activePlan = carePlans.find((plan) => plan.status === 'active') ?? carePlans[0];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['版本', '状态', '标题', '目标', '监测', '生活方式', '健康教育', '复诊', '升级', '签名时间'],
        activePlan
          ? [
              activePlan.version,
              activePlan.status,
              activePlan.title,
              activePlan.goals.join('；'),
              activePlan.monitoring.join('；'),
              activePlan.lifestyle.join('；'),
              activePlan.education.join('；'),
              activePlan.followUp ?? '',
              activePlan.escalation ?? '',
              activePlan.signedAt ?? '',
            ]
          : ['', '', '暂无管理计划', '', '', '', '', '', '', ''],
      ]),
      '03_管理计划',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['计划时间', '完成时间', '类型', '渠道', '结果', '评估', '计划调整', '下次随访'],
        ...rangedFollowUps.map((item) => [
          item.scheduledAt ?? '',
          item.completedAt ?? '',
          item.type,
          item.channel ?? '',
          item.outcome ?? '',
          item.assessment ?? '',
          item.planChanges ?? '',
          item.nextAt ?? '',
        ]),
      ]),
      '04_随访',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['字段', '说明'],
        ['类型', 'blood_pressure / glucose / weight / spo2'],
        ['来源', 'patient 患者自记；device 设备；clinician 医护；his_import 不导出'],
        ['时间', 'ISO 8601，Asia/Shanghai'],
        ['说明', 'HIS导入数据未包含在本文件；如医院需要，请走单独回传流程。'],
      ]),
      '05_数据字典',
    );
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.patient.export',
      resourceType: 'patient_export',
      patientId: patient.id,
      purpose: 'care',
      reason: `导出患者数据（${from || '不限'} 至 ${to || '不限'}）：${platformMeasurements.length} 条体征，${rangedFollowUps.length} 条随访`,
      result: 'success',
    });
    return {
      buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
      fileName: `patient-${patient.id}-${new Date().toISOString().slice(0, 10)}.xlsx`,
    };
  }

  async patientDetail(user: AuthUser, id: string) {
    const patient = await this.store.getPatient(id);
    if (!patient) throw new NotFoundException('Patient not found');
    if (await isHandedOffFrom(this.store, user.userId, patient.id)) {
      throw new ForbiddenException(
        '该患者已移交，您不再具有访问权限',
      );
    }
    const baseline =
      (await this.store.getBaseline(patient.id)) ?? {
        patientId: patient.id,
        allergies: [],
        familyHistory: [],
        characteristics: [],
        managementCategories: [],
      };
    const medications = await this.store.listMedications(patient.id);
    const lifestyleRecords = await this.store.listLifestyleRecords(
      patient.id,
      1,
    );
    const organizations = await organizationTree(this.store, this.config);
    const allDocuments = await this.store.listDocuments(patient.id);
    const transferDocuments = allDocuments.filter(
      (doc) =>
        (doc.metadata as Record<string, unknown> | undefined)
          ?.transferRequestId,
    );
    const transferTimeline = (await this.store.listTransferRequests())
      .filter((item) => item.patientId === patient.id)
      .flatMap((item) => {
        const events: Array<{
          id: string;
          at: string;
          type: string;
          title: string;
          detail?: string;
        }> = [
          {
            id: `${item.id}-created`,
            at: item.createdAt,
            type: 'requested',
            title: '提交转机构申请',
            detail: `${organizationName(organizations, item.fromOrgId) ?? '当前机构'} → ${organizationName(organizations, item.toOrgId) ?? item.toOrgId}`,
          },
        ];
        if (item.releasedAt) {
          events.push({
            id: `${item.id}-released`,
            at: item.releasedAt,
            type: 'released',
            title: '原机构释放',
          });
        }
        if (item.acceptedAt) {
          events.push({
            id: `${item.id}-accepted`,
            at: item.acceptedAt,
            type: 'accepted',
            title: '新机构接收',
          });
        }
        if (item.rejectedAt) {
          events.push({
            id: `${item.id}-rejected`,
            at: item.rejectedAt,
            type: 'rejected',
            title: '申请被拒绝',
            detail: item.rejectedReason,
          });
        }
        if (item.status === 'cancelled') {
          events.push({
            id: `${item.id}-cancelled`,
            at: item.updatedAt,
            type: 'cancelled',
            title: '患者取消申请',
          });
        }
        if (item.followUpAssignedAt) {
          events.push({
            id: `${item.id}-assigned`,
            at: item.followUpAssignedAt,
            type: 'followup_assigned',
            title: '首次随访任务已指派',
          });
        }
        if (item.followUpEscalatedAt) {
          events.push({
            id: `${item.id}-escalated`,
            at: item.followUpEscalatedAt,
            type: 'followup_escalated',
            title: '首次随访超时升级',
            detail: `累计升级 ${item.followUpEscalationCount ?? 1} 次`,
          });
        }
        if (item.handoverAcknowledgedAt) {
          events.push({
            id: `${item.id}-acknowledged`,
            at: item.handoverAcknowledgedAt,
            type: 'handover_acknowledged',
            title: '患者确认交接小结',
          });
        }
        return events;
      })
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    const scopes = await this.patientAccessScopes(user, patient.id);
    const full = scopes.has('all');
    const allow = (scope: string) => full || scopes.has(scope);
    const patientConsents = await this.store.listConsents(patient.id);
    const healthDataConsent = patientConsents.some(
      (consent) =>
        consent.purpose === 'care' &&
        !consent.revokedAt &&
        (!consent.expiresAt ||
          new Date(consent.expiresAt).getTime() >= Date.now()) &&
        ((consent.dataScopes ?? []).includes('vitals') ||
          (consent.dataScopes ?? []).includes('all')),
    );
    const weightRows = allow('vitals') && healthDataConsent
      ? (await this.store.listMeasurements(patient.id, 'weight')).slice(0, 30)
      : [];
    const bmiSeries = weightRows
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
    const latestWeight = bmiSeries.length
      ? bmiSeries[bmiSeries.length - 1].weightKg
      : baseline.weightKg;
    const latestBmi = bmiSeries.length
      ? bmiSeries[bmiSeries.length - 1].bmi
      : bmiFor(baseline.heightCm, latestWeight);
    const latestWaist =
      [...bmiSeries].reverse().find((item) => item.waistCm !== undefined)
        ?.waistCm ?? baseline.waistCm;
    const waist = waistAssessment(baseline.sex, latestWaist);
    const waistHeight = waistHeightAssessment(
      baseline.heightCm,
      latestWaist,
    );
    const latestWaistPoint = [...bmiSeries]
      .reverse()
      .find((item) => item.waistCm !== undefined);
    const waistQualityInfo = assessWaistQuality(
      latestWaistPoint?.waistQuality === 'standard'
        ? { fasting: true, endExpiration: true, tapeSnug: true }
        : latestWaistPoint?.waistQuality === 'partial'
          ? { fasting: true }
          : undefined,
    );
    const patientHandovers = await this.store.listPatientHandovers(patient.id);
    const patientUsers = await this.store.listUsers();
    const primaryHandover = patientHandovers
      .filter((item) => item.status === 'accepted')
      .sort(
        (a, b) =>
          new Date(b.acceptedAt ?? b.createdAt).getTime() -
          new Date(a.acceptedAt ?? a.createdAt).getTime(),
      )[0];
    const primaryClinician = primaryHandover
      ? patientUsers.find((item) => item.id === primaryHandover.toUserId)
      : undefined;
    const handoverPending = patientHandovers.some(
      (item) => item.status === 'pending',
    );
    const followUps = allow('followups')
      ? await this.store.listFollowUps(patient.id)
      : [];
    const followUpsWithResponse = await Promise.all(
      followUps.map(async (item) => ({
        ...item,
        patientResponse:
          (await this.store.getFollowUpResponse(item.id)) ?? null,
      })),
    );
    return {
      id: patient.id,
      displayName: patient.name,
      diseases: patient.diseases,
      accessScopes: full ? ['all'] : [...scopes],
      primaryClinicianId: primaryClinician?.id,
      primaryClinicianName: primaryClinician?.name,
      handoverPending,
      consents: allow('profile') ? patientConsents : [],
      healthDataConsent,
      measurements: allow('vitals') && healthDataConsent
        ? (await this.store.listMeasurements(patient.id)).slice(0, 50)
        : [],
      bmiTrend: allow('vitals') && healthDataConsent
        ? {
            heightCm: baseline.heightCm,
            latestWeight,
            latestBmi,
            bmiCategory: bmiCategory(latestBmi),
            sex: baseline.sex,
            latestWaist,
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
            targetRange: '18.5-23.9',
            count: bmiSeries.length,
            series: bmiSeries,
          }
        : null,
      alerts: allow('alerts')
        ? (await this.store.listAlerts()).filter(
            (a) => a.patientId === patient.id,
          )
        : [],
      followUps: followUpsWithResponse,
      medications: allow('medications')
        ? withAllergyWarnings(medications, baseline.allergies)
        : [],
      baseline: allow('profile')
        ? withBmi(baseline)
        : {
            patientId: patient.id,
            allergies: [],
            familyHistory: [],
            characteristics: [],
            managementCategories: [],
          },
      targets: allow('profile')
        ? (await this.store.getPatientTargets(patient.id)) ?? null
        : null,
      lifestyle: allow('followups') ? lifestyleRecords[0] ?? null : null,
      carePlan: allow('followups')
        ? (await this.store.getActiveCarePlan(patient.id)) ?? null
        : null,
      documents: allow('documents') || allow('labs') ? allDocuments : [],
      labResults: allow('labs')
        ? await this.store.listLabResults(patient.id)
        : [],
      transferTimeline: allow('referrals') ? transferTimeline : [],
      transferDocuments: allow('referrals') ? transferDocuments : [],
      transferHandover: allow('referrals')
        ? await this.buildTransferHandover(patient.id)
        : null,
    };
  }

  async actOnWaistRetest(
    user: AuthUser,
    patientId: string,
    followUpId: string,
    action: 'complete' | 'postpone',
    days = 7,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const task = (await this.store.listFollowUps(patient.id)).find(
      (item) => item.id === followUpId,
    );
    if (
      !task ||
      (task.meta?.taskType !== 'waist_retest' &&
        !String(task.assessment ?? '').startsWith('腰围复测'))
    ) {
      throw new NotFoundException('Waist retest task not found');
    }
    if (task.completedAt) {
      throw new BadRequestException('Waist retest task already completed');
    }
    const now = new Date();
    const updated =
      action === 'complete'
        ? await this.store.updateFollowUp(task.id, {
            completedAt: now.toISOString(),
            outcome: 'completed',
            planChanges: '医护手动关闭腰围复测任务。',
          })
        : await this.store.updateFollowUp(task.id, {
            scheduledAt: new Date(
              now.getTime() + days * 24 * 60 * 60 * 1000,
            ).toISOString(),
            reminderCount: 0,
            lastRemindedAt: now.toISOString(),
          });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action:
        action === 'complete'
          ? 'waist_retest.task_manual_complete'
          : 'waist_retest.task_postpone',
      resourceType: 'follow_up',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      reason:
        action === 'complete'
          ? '医护手动关闭'
          : `延期 ${days} 天`,
      result: 'success',
    });
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title:
          action === 'complete'
            ? '腰围复测任务已关闭'
            : '腰围复测任务已延期',
        body:
          action === 'complete'
            ? '医护已关闭本次腰围复测任务。'
            : `医护已将腰围复测任务延期 ${days} 天。`,
        patientId: patient.id,
      });
    }
    return updated;
  }

  async patientLabResults(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    return this.store.listLabResults(patient.id);
  }

  async addPatientLabResult(
    user: AuthUser,
    patientId: string,
    documentId: string,
    dto: {
      code: string;
      valueNum: number;
      unit: string;
      collectedAt: string;
      panel?: string;
      refRange?: string;
      reportedAt?: string;
      labName?: string;
    },
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const document = (await this.store.listDocuments(patient.id)).find(
      (item) => item.id === documentId,
    );
    if (!document) throw new NotFoundException('Document not found');
    const lab = await this.store.addLabResult({
      patientId: patient.id,
      documentId: document.id,
      panel: dto.panel,
      code: dto.code,
      valueNum: dto.valueNum,
      unit: dto.unit,
      refRange: dto.refRange,
      collectedAt: dto.collectedAt,
      reportedAt: dto.reportedAt,
      labName: dto.labName ?? document.metadata?.institution,
    });
    await this.careGapTasks
      .reconcile(patient.id, user.userId, user.role)
      .catch(() => undefined);
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'lab_result.create',
      resourceType: 'lab_result',
      resourceId: lab.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return lab;
  }

  async patientDocuments(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    return this.store.listDocuments(patient.id);
  }

  async verifyPatientDocument(
    user: AuthUser,
    patientId: string,
    documentId: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const doc = await this.store.verifyDocument(
      patient.id,
      documentId,
      user.userId,
    );
    if (!doc) throw new NotFoundException('Document not found');
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'document.verify',
      resourceType: 'document',
      resourceId: doc.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return doc;
  }

  async patientDocumentFile(
    user: AuthUser,
    patientId: string,
    documentId: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const file = await this.store.getDocument(patient.id, documentId);
    if (!file) throw new NotFoundException('Document not found');
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'document.view',
      resourceType: 'document',
      resourceId: file.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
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

  async listFollowUps(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    return this.store.listFollowUps(patient.id);
  }

  async reminderReceipts(patientId: string) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    if (!patient.userId) return [];
    const titles = new Set(['随访任务提醒', '医护随访提醒']);
    return (await this.store.listNotifications(patient.userId))
      .filter((item) => titles.has(item.title))
      .slice(0, 10)
      .map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        followUpId: item.followUpId,
        createdAt: item.createdAt,
        readAt: item.readAt,
      }));
  }

  async partnerOrganizations() {
    const organizations = await this.store.listPartnerOrganizations();
    return organizations
      .filter((org) => org.status === 'active')
      .map((org) => ({ id: org.id, name: org.name }));
  }

  async patientPartnerRequests(patientId: string) {
    const requests = await this.store.listPartnerServiceRequests({ patientId });
    const assignments = await this.store.listServiceAssignments();
    const users = await this.store.listUsers();
    return requests.map((request) => {
      const assignment = assignments.find(
        (item) => item.id === request.assignmentId,
      );
      const member = assignment?.memberId
        ? users.find((item) => item.id === assignment.memberId)
        : undefined;
      return {
        ...request,
        assignedMemberName: member?.name,
      };
    });
  }

  async createPartnerServiceRequest(
    user: AuthUser,
    patientId: string,
    dto: CreatePartnerServiceRequestDto,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const organization = await this.store.getPartnerOrganization(
      dto.partnerOrgId,
    );
    if (!organization || organization.status !== 'active') {
      throw new NotFoundException('Partner organization not found');
    }
    const request = await this.store.createPartnerServiceRequest({
      tenantId: patient.tenantId,
      patientId: patient.id,
      partnerOrgId: organization.id,
      requestedBy: user.userId,
      scopes: dto.scopes,
      note: dto.note,
    });
    const members = await this.store.listPartnerMembers(organization.id);
    for (const member of members.filter((item) => item.status !== 'disabled')) {
      await this.store.addNotification({
        userId: member.id,
        title: '新的合作方服务申请',
        body: `${patient.name}：${dto.note}`,
        patientId: patient.id,
        link: '/requests',
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.request.create',
      resourceType: 'partner_service_request',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });
    return request;
  }

  async acknowledgePartnerRequest(
    user: AuthUser,
    patientId: string,
    requestId: string,
  ) {
    const requests = await this.store.listPartnerServiceRequests({ patientId });
    const request = requests.find((item) => item.id === requestId);
    if (!request) throw new NotFoundException('Partner service request not found');
    if (request.status !== 'accepted') {
      throw new BadRequestException('Partner service request is not accepted');
    }
    const updated = await this.store.updatePartnerServiceRequestStatus(
      requestId,
      { status: 'acknowledged', actorId: user.userId },
    );
    const assignment = request.assignmentId
      ? (await this.store.listServiceAssignments()).find(
          (item) => item.id === request.assignmentId,
        )
      : undefined;
    const memberId = assignment?.memberId ?? request.acceptedBy;
    if (memberId) {
      await this.store.addNotification({
        userId: memberId,
        title: '医护已确认合作方接单',
        body: `${request.patientName ?? request.patientId} 的医护已确认合作，请按服务范围开展。`,
        patientId,
      });
    }
    await this.store.addAudit({
      tenantId: request.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.request.acknowledge',
      resourceType: 'partner_service_request',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    return updated;
  }

  async cancelPartnerRequest(
    user: AuthUser,
    patientId: string,
    requestId: string,
    reason: string,
  ) {
    const requests = await this.store.listPartnerServiceRequests({ patientId });
    const request = requests.find((item) => item.id === requestId);
    if (!request) throw new NotFoundException('Partner service request not found');
    if (!['pending', 'accepted', 'acknowledged'].includes(request.status)) {
      throw new BadRequestException('Partner service request cannot be cancelled');
    }
    if (request.assignmentId) {
      await this.store.updateServiceAssignmentStatus(
        request.assignmentId,
        'terminated',
      );
    }
    const cancelled = await this.store.updatePartnerServiceRequestStatus(
      requestId,
      { status: 'cancelled', actorId: user.userId, reason },
    );
    const members = await this.store.listPartnerMembers(request.partnerOrgId);
    for (const member of members.filter((item) => item.status !== 'disabled')) {
      await this.store.addNotification({
        userId: member.id,
        title: '合作方服务申请已撤回',
        body: `${request.patientName ?? request.patientId}：${reason}`,
        patientId,
      });
    }
    await this.store.addAudit({
      tenantId: request.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.request.cancel',
      resourceType: 'partner_service_request',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    return cancelled;
  }

  async completePartnerRequest(
    user: AuthUser,
    patientId: string,
    requestId: string,
  ) {
    const requests = await this.store.listPartnerServiceRequests({ patientId });
    const request = requests.find((item) => item.id === requestId);
    if (!request) throw new NotFoundException('Partner service request not found');
    if (!['accepted', 'acknowledged'].includes(request.status)) {
      throw new BadRequestException('Partner service request is not accepted');
    }
    if (request.assignmentId) {
      await this.store.updateServiceAssignmentStatus(
        request.assignmentId,
        'terminated',
      );
    }
    const completed = await this.store.updatePartnerServiceRequestStatus(
      requestId,
      { status: 'completed', actorId: user.userId },
    );
    const members = await this.store.listPartnerMembers(request.partnerOrgId);
    for (const member of members.filter((item) => item.status !== 'disabled')) {
      await this.store.addNotification({
        userId: member.id,
        title: '合作方服务已标记完成',
        body: `${request.patientName ?? request.patientId} 的合作方服务已完成`,
        patientId,
      });
    }
    await this.store.addAudit({
      tenantId: request.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.request.complete',
      resourceType: 'partner_service_request',
      patientId,
      purpose: 'care',
      result: 'success',
    });
    return completed;
  }

  async resolvePartnerEscalation(
    user: AuthUser,
    id: string,
    dto: ResolvePartnerEscalationDto,
  ) {
    const escalation = (
      await this.store.listPartnerEscalations()
    ).find((item) => item.id === id);
    if (!escalation) throw new NotFoundException('Partner escalation not found');
    if (escalation.status !== 'open') {
      throw new BadRequestException('Partner escalation is already closed');
    }
    let followUp;
    if (dto.disposition === 'follow_up') {
      followUp = await this.store.addFollowUp({
        patientId: escalation.patientId,
        type: (dto.followUpType ?? 'phone') as FollowUpType,
        scheduledAt: dto.scheduledAt ?? new Date().toISOString(),
        channel: 'partner_escalation',
        assessment: `合作方升级：${escalation.reason}；处理备注：${dto.note}`,
        meta: {
          taskType: 'partner_escalation',
          source: 'partner',
        },
        providerId: user.userId,
      });
    }
    const resolved = await this.store.resolvePartnerEscalation(id, {
      resolution: dto.disposition,
      resolutionNote: dto.note,
      resolvedBy: user.userId,
      resolvedAt: new Date().toISOString(),
    });
    await this.store.addAudit({
      tenantId: escalation.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'partner.escalation.resolve',
      resourceType: 'partner_escalation',
      resourceId: id,
      patientId: escalation.patientId,
      purpose: 'care',
      result: 'success',
    });
    return { escalation: resolved, followUp: followUp ?? null };
  }

  async remindFollowUp(
    user: AuthUser,
    patientId: string,
    followUpId: string,
  ) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    const task = (await this.store.listFollowUps(patient.id)).find(
      (item) => item.id === followUpId,
    );
    if (!task) throw new NotFoundException('Follow-up task not found');
    if (task.completedAt) {
      throw new BadRequestException('Follow-up task is already completed');
    }
    if (
      task.lastRemindedAt &&
      Date.now() - new Date(task.lastRemindedAt).getTime() < 3_600_000
    ) {
      throw new BadRequestException('该任务 1 小时内已提醒，请稍后再试');
    }
    const updated = await this.store.updateFollowUp(task.id, {
      reminderCount: (task.reminderCount ?? 0) + 1,
      lastRemindedAt: new Date().toISOString(),
    });
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '医护随访提醒',
        body: `医护提醒您：${String(task.assessment ?? '随访任务')}。请及时联系医护或查看随访安排。`,
        patientId: patient.id,
        followUpId: task.id,
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'follow_up.remind',
      resourceType: 'follow_up',
      resourceId: task.id,
      patientId: patient.id,
      purpose: 'care',
      reason: '医护手动催办',
      result: 'success',
    });
    return updated;
  }

  private async scheduleNextLifestyleReview(
    user: AuthUser,
    patient: Awaited<ReturnType<StoreService['getPatient']>>,
    completed: FollowUp,
  ) {
    if (!patient) return undefined;
    const planId = completed.meta?.planId;
    let prescription = planId
      ? await this.store.getPartnerSuggestion(planId)
      : undefined;
    if (!prescription) {
      prescription = (
        await this.store.listPartnerSuggestions({
          patientId: patient.id,
          status: 'signed',
        })
      ).find((item) => Boolean(item.content.domains));
    }
    if (!prescription || prescription.patientId !== patient.id) return undefined;
    const intervalDays = Math.max(
      14,
      Number(prescription.content.reviewIntervalDays ?? 84) || 84,
    );
    const scheduledAt = new Date(
      Date.now() + intervalDays * 86_400_000,
    ).toISOString();
    const next = await this.store.addFollowUp({
      patientId: patient.id,
      type: completed.type,
      scheduledAt,
      channel: 'lifestyle_review',
      assessment: `生活方式处方复评：${prescription.title}`,
      planChanges: `上一次复评完成，自动安排 ${intervalDays} 天后复评。`,
      providerId: completed.providerId,
      meta: {
        taskType: 'plan_follow_up',
        source: 'clinician',
        planId,
      },
    });
    if (patient.userId) {
      await this.store.addNotification({
        userId: patient.userId,
        title: '下一次生活方式处方复评已安排',
        body: `医护已完成本次复评，下次复评安排在 ${scheduledAt.slice(0, 10)}。`,
        patientId: patient.id,
        link: '/lifestyle-prescription',
      });
    }
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'lifestyle.review.rescheduled',
      resourceType: 'partner_suggestion',
      resourceId: planId,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: `${intervalDays} days`,
    });
    return next;
  }

  async addFollowUp(user: AuthUser, patientId: string, dto: CreateFollowUpDto) {
    const patient = await this.store.getPatient(patientId);
    if (!patient) throw new NotFoundException('Patient not found');

    const followUp = await this.store.addFollowUp({
      patientId: patient.id,
      type: dto.type as FollowUpType,
      scheduledAt: dto.scheduledAt,
      completedAt: dto.completedAt,
      channel: dto.channel,
      outcome: dto.outcome as 'completed' | 'declined' | 'unable_to_contact' | undefined,
      assessment: dto.assessment,
      planChanges: dto.planChanges,
      nextAt: dto.nextAt,
      meta: {
        taskType: 'manual',
        source: 'clinician',
      },
      providerId: user.userId,
    });

    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'follow_up.create',
      resourceType: 'follow_up',
      resourceId: followUp.id,
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
    });

    if (
      dto.outcome === 'completed' &&
      (dto.channel === 'lifestyle_review' ||
        String(dto.assessment ?? '').startsWith('生活方式处方复评'))
    ) {
      const next = await this.scheduleNextLifestyleReview(user, patient, followUp);
      if (next) return followUp;
    }

    if (dto.outcome === 'completed') {
      let nextAt = dto.nextAt;
      if (!nextAt) {
        const activePlan = await this.store.getActiveCarePlan(patient.id);
        if (activePlan?.followUp) {
          nextAt = new Date(
            Date.now() + this.planFollowUpDays(activePlan.followUp) * 86_400_000,
          ).toISOString();
        }
      }
      if (nextAt && new Date(nextAt).getTime() > Date.now()) {
        const pending = (await this.store.listFollowUps(patient.id)).find(
          (item) =>
            !item.completedAt &&
            (item.meta?.taskType === 'plan_follow_up' ||
            item.meta?.taskType === 'subsequent_follow_up' ||
            String(item.assessment ?? '').startsWith('管理计划随访：') ||
            String(item.assessment ?? '').startsWith('后续随访：')),
        );
        const assessment = `后续随访：${
          dto.assessment?.trim() || '按管理计划复诊'
        }`;
        if (pending) {
          await this.store.updateFollowUp(pending.id, {
            scheduledAt: nextAt,
            assessment,
            planChanges: '由上次随访完成时自动改期。',
          });
        } else {
          await this.store.addFollowUp({
            patientId: patient.id,
            type: dto.type as FollowUpType,
            scheduledAt: nextAt,
            assessment,
            planChanges: '由上次随访完成时自动安排。',
            meta: {
              taskType: 'subsequent_follow_up',
              source: 'follow_up',
            },
            providerId: user.userId,
          });
        }
      }
    }

    return followUp;
  }
}


