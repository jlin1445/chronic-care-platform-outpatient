import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { AuthUser } from '../common/auth.types';
import {
  organizationTree,
  scopedOrganizationIds,
} from '../common/org-scope';
import { StoreService } from '../store/store.service';

@Injectable()
export class LoginAuditService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  async exportCsv(
    user: AuthUser,
    filter: {
      phone?: string;
      result?: string;
      days?: string;
    },
  ) {
    const data = await this.list(user, filter);
    const header = [
      '时间',
      '手机号',
      '角色',
      '结果',
      '原因',
      'IP',
      '客户端',
      '可疑',
    ];
    const rows = data.items.map((item) => [
      item.createdAt,
      item.phoneMask,
      item.role ?? '',
      item.result,
      item.reason ?? '',
      item.ip ?? '',
      item.userAgent ?? '',
      item.suspicious ? '是' : '否',
    ]);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'login_events.export',
      resourceType: 'login_event',
      purpose: 'security',
      reason: JSON.stringify({
        format: 'csv',
        phone: filter.phone ?? null,
        result: filter.result ?? null,
        days: filter.days ?? null,
        rows: data.items.length,
      }),
      result: 'success',
    });
    return [header, ...rows]
      .map((row) =>
        row
          .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
          .join(','),
      )
      .join('\r\n');
  }

  async list(
    user: AuthUser,
    filter: {
      phone?: string;
      result?: string;
      days?: string;
    },
  ) {
    const days = Math.min(Math.max(Number(filter.days) || 7, 1), 30);
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    const [allItems, recentFailures, users] = await Promise.all([
      this.store.listLoginEvents({
        phone: filter.phone,
        result: filter.result,
        days,
        limit: 500,
      }),
      this.store.listLoginEvents({
        result: 'failed',
        days: 1,
        limit: 500,
      }),
      this.store.listUsers(),
    ]);
    const phoneOrganizations = new Map(
      users
        .filter((item) => item.organizationId)
        .map((item) => [
          item.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
          item.organizationId!,
        ]),
    );
    const items = allItems
      .filter((event) => {
        if (!scope) return true;
        const organizationId = phoneOrganizations.get(event.phoneMask);
        return Boolean(organizationId && scope.has(organizationId));
      })
      .slice(0, 300);
    const now = Date.now();
    const failureCounts = new Map<string, number>();
    for (const event of recentFailures) {
      if (
        event.phoneHash &&
        now - new Date(event.createdAt).getTime() <= 10 * 60_000
      ) {
        failureCounts.set(
          event.phoneHash,
          (failureCounts.get(event.phoneHash) ?? 0) + 1,
        );
      }
    }
    const rows = items.map((event) => {
      const { phoneHash, ...safe } = event;
      return {
        ...safe,
        suspicious: (failureCounts.get(phoneHash ?? '') ?? 0) >= 5,
      };
    });
    const suspiciousPhones = new Set(
      rows.filter((row) => row.suspicious).map((row) => row.phoneMask),
    );
    return {
      items: rows,
      summary: {
        total: rows.length,
        success: rows.filter((row) => row.result === 'success').length,
        failed: rows.filter((row) => row.result === 'failed').length,
        blocked: rows.filter((row) => row.result === 'blocked').length,
        suspicious: suspiciousPhones.size,
      },
    };
  }
}
