import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';

@Injectable()
export class ReferralRebookWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit() {
    if (process.env.REFERRAL_REBOOK_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 20_000);
    this.timer = setInterval(() => void this.run(), 1_800_000);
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
      for (const referral of await this.store.listAllReferrals()) {
        if (
          referral.rebookStatus !== 'pending' ||
          !referral.rebookRequestedAt ||
          referral.rebookRemindedAt
        ) {
          continue;
        }
        if (
          new Date(referral.rebookRequestedAt).getTime() + 24 * 3_600_000 >
          now
        ) {
          continue;
        }
        const provider =
          (referral.toDoctorId
            ? await this.store.findUserById(referral.toDoctorId)
            : undefined) ??
          (await this.store.listUsers()).find(
            (item) =>
              ['gp', 'specialist'].includes(item.role) &&
              item.organizationId === referral.toOrgId,
          );
        if (provider) {
          await this.store.addNotification({
            userId: provider.id,
            title: '复约申请待处理',
            body: '患者复约申请已超过 24 小时未处理，请尽快安排。',
            patientId: referral.patientId,
          });
        }
        await this.store.updateReferral(referral.id, {
          rebookRemindedAt: new Date().toISOString(),
        });
        await this.store.addAudit({
          tenantId: 'guangzhou-tianhe',
          actorId: '00000000-0000-0000-0000-000000000000',
          actorRole: 'sys_admin',
          action: 'referral.rebook_remind',
          resourceType: 'referral',
          resourceId: referral.id,
          patientId: referral.patientId,
          purpose: 'referral',
          result: 'success',
        });
        reminded += 1;
      }
    } finally {
      this.running = false;
    }
    return { reminded };
  }
}
