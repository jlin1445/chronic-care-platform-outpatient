import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';

/**
 * Delivers one morning digest for family S2 alerts that were intentionally
 * suppressed during a member's quiet hours. The notification contains a count,
 * not the measured values, and links back to the family page.
 */
@Injectable()
export class FamilyAlertDigestWorker
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly store: StoreService) {}

  onModuleInit() {
    if (process.env.FAMILY_ALERT_DIGEST_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 30_000);
    this.timer = setInterval(() => void this.run(), 15 * 60 * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<{ delivered: number }> {
    if (this.running) return { delivered: 0 };
    this.running = true;
    let delivered = 0;
    try {
      const due = await this.store.listPendingFamilyAlertDeferrals(
        now.toISOString(),
      );
      const byRecipient = new Map<string, typeof due>();
      for (const item of due) {
        const group = byRecipient.get(item.recipientUserId) ?? [];
        group.push(item);
        byRecipient.set(item.recipientUserId, group);
      }
      for (const [recipientUserId, items] of byRecipient) {
        const first = items[0];
        await this.store.addNotification({
          userId: recipientUserId,
          title: '夜间健康提醒汇总',
          body: `夜间有 ${items.length} 条需要关注的家庭健康记录，请打开家庭健康管理查看。如出现胸痛、呼吸困难、意识改变，请立即拨打 120。`,
          patientId: first.patientId,
          link: '/family',
        });
        const sentAt = new Date().toISOString();
        for (const item of items) {
          await this.store.markFamilyAlertDeferralSent(item.id, sentAt);
        }
        await this.store.addAudit({
          tenantId: first.tenantId,
          actorId: '00000000-0000-0000-0000-000000000000',
          actorRole: 'sys_admin',
          action: 'family.alert.digest',
          resourceType: 'family_alert_deferral',
          resourceId: first.id,
          patientId: first.patientId,
          purpose: 'care',
          result: 'success',
          reason: `items:${items.length}`,
        });
        delivered += 1;
      }
    } finally {
      this.running = false;
    }
    return { delivered };
  }
}
