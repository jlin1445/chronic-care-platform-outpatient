import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';

@Injectable()
export class WaistRetestWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit() {
    if (process.env.WAIST_RETEST_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 15_000);
    this.timer = setInterval(() => void this.run(), 3_600_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<{ reminded: number }> {
    if (this.running) return { reminded: 0 };
    this.running = true;
    let reminded = 0;
    try {
      const now = Date.now();
      for (const patient of await this.store.listPatients()) {
        const tasks = (await this.store.listFollowUps(patient.id)).filter(
          (item) =>
            !item.completedAt &&
            (item.meta?.taskType === 'waist_retest' ||
              String(item.assessment ?? '').startsWith('腰围复测')) &&
            item.scheduledAt &&
            new Date(item.scheduledAt).getTime() <= now &&
            (item.reminderCount ?? 0) < 2 &&
            (!item.lastRemindedAt ||
              now - new Date(item.lastRemindedAt).getTime() >=
                24 * 60 * 60 * 1000),
        );
        for (const task of tasks) {
          await this.store.updateFollowUp(task.id, {
            reminderCount: (task.reminderCount ?? 0) + 1,
            lastRemindedAt: new Date().toISOString(),
          });
          if (patient.userId) {
            await this.store.addNotification({
              userId: patient.userId,
              title: '腰围复测任务待完成',
              body: '您的腰围复测任务已到期，请按标准方法复测并记录。',
              patientId: patient.id,
            });
          }
          await this.store.addAudit({
            tenantId: patient.tenantId,
            actorId: '00000000-0000-0000-0000-000000000000',
            actorRole: 'sys_admin',
            action: 'waist_retest.task_remind',
            resourceType: 'follow_up',
            resourceId: task.id,
            patientId: patient.id,
            purpose: 'care',
            reason: '任务到期未完成',
            result: 'success',
          });
          reminded += 1;
        }
      }
    } finally {
      this.running = false;
    }
    return { reminded };
  }
}
