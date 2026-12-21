import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';

/**
 * Sends one in-app reminder per family member on Monday morning (Asia/Shanghai)
 * when a new family weekly report is available. It deliberately does not send
 * health values, only a link to the family page. External WeChat/SMS delivery
 * should be added separately after template approval.
 */
@Injectable()
export class FamilyWeeklyReportWorker
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly store: StoreService) {}

  onModuleInit() {
    if (process.env.FAMILY_WEEKLY_REPORT_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 60_000);
    this.timer = setInterval(() => void this.run(), 60 * 60 * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<{ notified: number; reason?: string }> {
    if (this.running) return { notified: 0, reason: 'already-running' };
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai',
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const weekday = parts.find((part) => part.type === 'weekday')?.value;
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    if (weekday !== 'Mon' || hour !== 8) {
      return { notified: 0, reason: 'outside-window' };
    }
    const weekKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    this.running = true;
    let notified = 0;
    try {
      const members = await this.store.listFamilyMembers({});
      const byFamily = new Map<string, typeof members>();
      for (const member of members) {
        const group = byFamily.get(member.familyId) ?? [];
        group.push(member);
        byFamily.set(member.familyId, group);
      }
      for (const group of byFamily.values()) {
        if (group.length < 2) continue;
        for (const member of group) {
          if (
            member.shareHealth === false ||
            member.weeklyReportEnabled === false
          ) {
            continue;
          }
          const patient = await this.store.getPatient(member.patientId);
          if (!patient?.userId) continue;
          const audits = await this.store.queryAudit({
            patientId: member.patientId,
            limit: 50,
          });
          if (
            audits.items.some(
              (entry) =>
                entry.action === 'family.weekly_report.notify' &&
                entry.reason === weekKey,
            )
          ) {
            continue;
          }
          await this.store.addNotification({
            userId: patient.userId,
            title: '家庭健康周报已生成',
            body: '本周家庭健康周报已生成，点击查看家人的健康记录、行动完成和需要关注的事项。',
            patientId: patient.id,
            link: '/family',
          });
          await this.store.addAudit({
            tenantId: patient.tenantId,
            actorId: '00000000-0000-0000-0000-000000000000',
            actorRole: 'sys_admin',
            action: 'family.weekly_report.notify',
            resourceType: 'family_member',
            resourceId: member.id,
            patientId: patient.id,
            purpose: 'care',
            result: 'success',
            reason: weekKey,
          });
          notified += 1;
        }
      }
    } finally {
      this.running = false;
    }
    return { notified };
  }
}
