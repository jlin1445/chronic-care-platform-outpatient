import { Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { AuthUser } from '../common/auth.types';
import { StoreService } from '../store/store.service';
import { AppNotification } from '../store/store.types';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly store: StoreService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.store.listNotifications(user.userId);
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: AuthUser) {
    return { count: await this.store.countUnreadNotifications(user.userId) };
  }

  @Post('read-all')
  async readAll(@CurrentUser() user: AuthUser) {
    const before = await this.store.listNotifications(user.userId, 100);
    const unreadPartnerMessages = before.filter(
      (item) => !item.readAt && item.title === '健康管理师消息',
    );
    const count = await this.store.markAllNotificationsRead(user.userId);
    for (const item of unreadPartnerMessages) {
      await this.sendPartnerReadReceipt(user, item);
    }
    return { count };
  }

  @Post(':id/read')
  async read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const before = (await this.store.listNotifications(user.userId, 100)).find(
      (item) => item.id === id,
    );
    const wasUnread = Boolean(before && !before.readAt);
    const updated = await this.store.markNotificationRead(id, user.userId);
    if (wasUnread && before?.title === '健康管理师消息') {
      await this.sendPartnerReadReceipt(user, before);
    }
    return updated;
  }

  private async sendPartnerReadReceipt(
    user: AuthUser,
    notification: AppNotification,
  ) {
    if (user.role !== 'patient') return;
    const patient = await this.store.getPatientByUserId(user.userId);
    if (!patient) return;
    const now = Date.now();
    const assignment = (await this.store.listServiceAssignments()).find(
      (item) =>
        item.patientId === patient.id &&
        item.status === 'active' &&
        item.memberId &&
        new Date(item.startsAt).getTime() <= now &&
        (!item.endsAt || new Date(item.endsAt).getTime() >= now),
    );
    if (!assignment?.memberId) return;
    const consent = await this.store.hasConsent(patient.id, 'partner_service');
    if (!consent) return;
    const body = `患者已阅读健康管理师消息（${notification.createdAt}）`;
    const existing = await this.store.listNotifications(assignment.memberId, 100);
    if (
      existing.some(
        (item) =>
          item.title === '患者已读回执' &&
          item.patientId === patient.id &&
          item.body === body,
      )
    ) {
      return;
    }
    await this.store.addNotification({
      userId: assignment.memberId,
      title: '患者已读回执',
      body,
      patientId: patient.id,
    });
    await this.store.addAudit({
      tenantId: patient.tenantId,
      actorId: user.userId,
      actorRole: 'patient',
      action: 'partner.message.read_receipt',
      resourceType: 'patient',
      patientId: patient.id,
      purpose: 'care',
      result: 'success',
      reason: 'partner_message',
    });
  }
}
