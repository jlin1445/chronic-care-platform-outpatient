import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';

@Injectable()
export class ReferralNoShowWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit() {
    if (process.env.REFERRAL_NO_SHOW_WORKER === 'false') return;
    this.initial = setTimeout(() => void this.run(), 20_000);
    this.timer = setInterval(() => void this.run(), 1_800_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<{ noShow: number; rebooked: number }> {
    if (this.running) return { noShow: 0, rebooked: 0 };
    this.running = true;
    let noShow = 0;
    let rebooked = 0;
    try {
      const now = Date.now();
      for (const referral of await this.store.listAllReferrals()) {
        if (
          !referral.appointmentAt ||
          !['accepted', 'scheduled'].includes(referral.status) ||
          referral.appointmentStatus === 'cancelled' ||
          ['checked_in', 'visited', 'no_show'].includes(
            referral.visitStatus ?? '',
          )
        ) {
          continue;
        }
        // Allow a two-hour arrival grace period before declaring no-show.
        if (new Date(referral.appointmentAt).getTime() + 2 * 3_600_000 > now) {
          continue;
        }
        const patient = await this.store.getPatient(referral.patientId);
        if (!patient) continue;
        const targetOrg = this.config.organizations.find(
          (org) => org.id === referral.toOrgId,
        );
        await this.store.updateReferral(referral.id, {
          visitStatus: 'no_show',
          noShowAt: new Date().toISOString(),
          noShowReason: '预约后 2 小时未到诊（自动标记）',
        });
        noShow += 1;
        if (patient.userId) {
          await this.store.addNotification({
            userId: patient.userId,
            title: '转诊预约未到诊',
            body: `您在 ${targetOrg?.name ?? '接收机构'} 的预约未记录到诊，已生成复约任务，请联系医护重新安排。`,
            patientId: patient.id,
          });
        }
        const existingTask = (await this.store.listFollowUps(patient.id)).find(
          (item) =>
            !item.completedAt &&
            (item.meta?.taskType === 'referral_rebook' ||
              String(item.assessment ?? '').startsWith('转诊复约')),
        );
        if (!existingTask) {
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
            try {
              await this.store.addFollowUp({
                patientId: patient.id,
                type: 'phone',
                scheduledAt: new Date(
                  now + 2 * 24 * 60 * 60 * 1000,
                ).toISOString(),
                assessment: `转诊复约：${targetOrg?.name ?? '接收机构'} ${
                  referral.appointmentAt
                    ? new Date(referral.appointmentAt).toLocaleString(
                        'zh-CN',
                        { timeZone: 'Asia/Shanghai' },
                      )
                    : ''
                } 预约未到诊，请重新安排。`,
                meta: {
                  taskType: 'referral_rebook',
                  source: 'referral',
                },
                providerId: provider.id,
              });
              rebooked += 1;
            } catch {
              // Keep the no-show mark even if no provider profile is available.
            }
          }
        }
        await this.store.addAudit({
          tenantId: patient.tenantId,
          actorId: '00000000-0000-0000-0000-000000000000',
          actorRole: 'sys_admin',
          action: 'referral.auto_no_show',
          resourceType: 'referral',
          resourceId: referral.id,
          patientId: patient.id,
          purpose: 'referral',
          result: 'success',
        });
      }
    } finally {
      this.running = false;
    }
    return { noShow, rebooked };
  }
}
