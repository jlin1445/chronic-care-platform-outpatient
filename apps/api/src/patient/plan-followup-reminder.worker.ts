import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';

@Injectable()
export class PlanFollowUpReminderWorker
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly store: StoreService) {}

  onModuleInit() {
    if (process.env.PLAN_FOLLOWUP_REMINDER_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 30_000);
    this.timer = setInterval(() => void this.run(), 3_600_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<{ reminded: number; escalated: number }> {
    if (this.running) return { reminded: 0, escalated: 0 };
    this.running = true;
    let reminded = 0;
    let escalated = 0;
    try {
      const now = Date.now();
      for (const patient of await this.store.listPatients()) {
        const tasks = (await this.store.listFollowUps(patient.id)).filter(
          (item) => {
            const assessment = String(item.assessment ?? '');
            return (
              !item.completedAt &&
              (item.meta?.taskType === 'plan_follow_up' ||
                item.meta?.taskType === 'subsequent_follow_up' ||
                item.meta?.taskType === 'care_gap' ||
                assessment.startsWith('管理计划随访：') ||
                assessment.startsWith('后续随访：') ||
                assessment.startsWith('指南随访缺口：')) &&
              item.scheduledAt &&
              new Date(item.scheduledAt).getTime() <= now &&
              (item.reminderCount ?? 0) < 2 &&
              (!item.lastRemindedAt ||
                now - new Date(item.lastRemindedAt).getTime() >=
                  24 * 60 * 60 * 1000)
            );
          },
        );
        for (const task of tasks) {
          if (await this.store.getFollowUpResponse(task.id)) continue;
          const reminderCount = (task.reminderCount ?? 0) + 1;
          await this.store.updateFollowUp(task.id, {
            reminderCount,
            lastRemindedAt: new Date().toISOString(),
          });
          if (patient.userId) {
            await this.store.addNotification({
              userId: patient.userId,
              title: '随访任务提醒',
              body: `您的随访任务已到期：${String(task.assessment ?? '').replace(
                /^(管理计划随访：|后续随访：|指南随访缺口：)/,
                '',
              )}。请及时联系医护或查看随访安排。`,
              patientId: patient.id,
              followUpId: task.id,
            });
          }
          await this.store.addAudit({
            tenantId: patient.tenantId,
            actorId: '00000000-0000-0000-0000-000000000000',
            actorRole: 'sys_admin',
            action: 'follow_up.remind',
            resourceType: 'follow_up',
            resourceId: task.id,
            patientId: patient.id,
            purpose: 'care',
            reason: '随访任务到期未完成',
            result: 'success',
          });
          reminded += 1;
          if (reminderCount >= 2 && task.providerId) {
            await this.store.addNotification({
              userId: task.providerId,
              title: '随访任务超时未完成',
              body: `患者 ${patient.name} 的随访任务已提醒 2 次仍未完成：${String(
                task.assessment ?? '',
              )}。请跟进处理。`,
              patientId: patient.id,
              followUpId: task.id,
            });
            await this.store.addAudit({
              tenantId: patient.tenantId,
              actorId: '00000000-0000-0000-0000-000000000000',
              actorRole: 'sys_admin',
              action: 'follow_up.escalate',
              resourceType: 'follow_up',
              resourceId: task.id,
              patientId: patient.id,
              purpose: 'care',
              reason: '两次提醒后仍未完成',
              result: 'success',
            });
            escalated += 1;
          }
        }
      }
    } finally {
      this.running = false;
    }
    return { reminded, escalated };
  }
}
