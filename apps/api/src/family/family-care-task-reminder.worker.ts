import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';

/**
 * Reminds the assignee 24 hours before a family care task is due, then
 * escalates once when it becomes overdue. Only in-app notifications are sent.
 * Clinical alerts are not changed by this worker.
 */
@Injectable()
export class FamilyCareTaskReminderWorker
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly store: StoreService) {}

  onModuleInit() {
    if (process.env.FAMILY_CARE_TASK_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 60_000);
    this.timer = setInterval(() => void this.run(), 60 * 60 * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<{ reminded: number; escalated: number }> {
    if (this.running) return { reminded: 0, escalated: 0 };
    this.running = true;
    let reminded = 0;
    let escalated = 0;
    try {
      const tasks = await this.store.listFamilyCareTasks({});
      for (const task of tasks) {
        if (!['pending', 'in_progress'].includes(task.status) || !task.dueAt) {
          continue;
        }
        const due = new Date(task.dueAt).getTime();
        const remaining = due - now.getTime();
        if (remaining <= 0 && !task.escalatedAt) {
          const notified = await this.notifyTaskUsers(
            task,
            '照护任务已逾期',
            `家庭照护任务「${task.title}」已逾期，请尽快处理或联系家人。`,
          );
          if (notified > 0) {
            await this.store.updateFamilyCareTask(task.id, {
              escalatedAt: now.toISOString(),
              reminderCount: (task.reminderCount ?? 0) + 1,
            });
            await this.store.addAudit({
              tenantId: task.tenantId,
              actorId: '00000000-0000-0000-0000-000000000000',
              actorRole: 'sys_admin',
              action: 'family.care_task.escalate',
              resourceType: 'family_care_task',
              resourceId: task.id,
              patientId: task.patientId,
              purpose: 'care',
              result: 'success',
              reason: 'overdue',
            });
            escalated += 1;
          }
          continue;
        }
        if (
          remaining > 0 &&
          remaining <= 24 * 60 * 60 * 1000 &&
          !task.lastRemindedAt
        ) {
          const notified = await this.notifyTaskUsers(
            task,
            '照护任务即将到期',
            `家庭照护任务「${task.title}」将在 24 小时内到期，请留意安排。`,
            false,
          );
          if (notified > 0) {
            await this.store.updateFamilyCareTask(task.id, {
              lastRemindedAt: now.toISOString(),
              reminderCount: (task.reminderCount ?? 0) + 1,
            });
            await this.store.addAudit({
              tenantId: task.tenantId,
              actorId: '00000000-0000-0000-0000-000000000000',
              actorRole: 'sys_admin',
              action: 'family.care_task.remind',
              resourceType: 'family_care_task',
              resourceId: task.id,
              patientId: task.patientId,
              purpose: 'care',
              result: 'success',
              reason: 'due_within_24h',
            });
            reminded += 1;
          }
        }
      }
    } finally {
      this.running = false;
    }
    return { reminded, escalated };
  }

  private async notifyTaskUsers(
    task: {
      patientId: string;
      assignedToPatientId: string;
      createdByPatientId: string;
      title: string;
    },
    title: string,
    body: string,
    includeFamilyAdmins = true,
  ): Promise<number> {
    const ids = new Set<string>([
      task.assignedToPatientId,
      task.createdByPatientId,
    ]);
    if (includeFamilyAdmins) {
      const target = await this.store.getFamilyMember(task.patientId);
      if (target) {
        const members = await this.store.listFamilyMembers({
          familyId: target.familyId,
        });
        const owner = members.find(
          (member) => member.ownerPatientId === member.patientId,
        );
        if (owner) ids.add(owner.patientId);
      }
    }
    const users = new Set<string>();
    for (const patientId of ids) {
      const patient = await this.store.getPatient(patientId);
      if (patient?.userId) users.add(patient.userId);
    }
    for (const userId of users) {
      await this.store.addNotification({
        userId,
        title,
        body,
        patientId: task.patientId,
        link: '/family',
      });
    }
    return users.size;
  }
}
