import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { AuthUser } from '../common/auth.types';

interface AccessRule {
  email?: { email?: string };
  [key: string]: unknown;
}

@Injectable()
export class AccessService {
  private readonly token = process.env.CLOUDFLARE_API_TOKEN;
  private readonly accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  private readonly appId = process.env.CLOUDFLARE_ACCESS_APP_ID;
  private readonly policyId = process.env.CLOUDFLARE_ACCESS_POLICY_ID;

  constructor(private readonly store: StoreService) {}

  private configured() {
    return Boolean(
      this.token && this.accountId && this.appId && this.policyId,
    );
  }

  private async request(path: string, init?: RequestInit) {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4${path}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
        signal: AbortSignal.timeout(12_000),
      },
    );
    const body = (await response.json()) as {
      success?: boolean;
      result?: any;
      errors?: Array<{ message?: string }>;
    };
    if (!response.ok || !body.success) {
      throw new BadGatewayException(
        body.errors?.map((error) => error.message).join('; ') ||
          `Cloudflare Access API ${response.status}`,
      );
    }
    return body.result;
  }

  async sync(
    user: AuthUser,
    staffId: string,
    action: 'add' | 'remove',
  ) {
    if (!this.configured()) {
      throw new ServiceUnavailableException(
        'Cloudflare Access sync is not configured',
      );
    }
    const staff = await this.store.findUserById(staffId);
    if (!staff || !['gp', 'specialist', 'org_admin', 'district_admin', 'network_admin', 'city_admin'].includes(staff.role)) {
      throw new NotFoundException('Staff not found');
    }
    if (!staff.email) {
      throw new BadRequestException('Staff email is required');
    }
    if (action === 'add' && staff.status === 'disabled') {
      throw new BadRequestException('Cannot add a disabled staff member');
    }
    const path = `/accounts/${this.accountId}/access/apps/${this.appId}/policies/${this.policyId}`;
    const policy = await this.request(path);
    const include: AccessRule[] = Array.isArray(policy.include)
      ? policy.include
      : [];
    const target = staff.email.toLowerCase();
    const otherRules = include.filter(
      (rule) => rule.email?.email?.toLowerCase() !== target,
    );
    const nextInclude =
      action === 'add'
        ? [...otherRules, { email: { email: staff.email } }]
        : otherRules;
    if (nextInclude.length === 0) {
      throw new BadRequestException(
        'Refusing to remove the last Access rule',
      );
    }
    await this.request(path, {
      method: 'PUT',
      body: JSON.stringify({
        name: policy.name,
        decision: policy.decision ?? 'allow',
        include: nextInclude,
        exclude: policy.exclude ?? [],
        require: policy.require ?? [],
      }),
    });
    const updated = await this.store.updateStaffAccess(staffId, {
      accessStatus: action === 'add' ? 'added' : 'removed',
      accessNote: 'Cloudflare Access API sync',
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'staff.access_sync',
      resourceType: 'user',
      purpose: 'admin',
      result: 'success',
    });
    return {
      id: staffId,
      email: staff.email,
      accessStatus: updated?.accessStatus,
      synced: true,
    };
  }
}

