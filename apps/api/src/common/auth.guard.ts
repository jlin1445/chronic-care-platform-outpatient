import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';
import { IS_PUBLIC_KEY } from './public.decorator';
import { AuthUser, JwtPayload } from './auth.types';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfigService,
    private readonly store: StoreService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const header = request.headers?.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing bearer token');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(header.slice(7));
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (payload.purpose === 'mfa') {
      throw new UnauthorizedException('MFA challenge is not an access token');
    }
    if (payload.tenantId !== this.config.tenantId) {
      throw new ForbiddenException('Token tenant is not allowed');
    }

    const user = await this.store.findUserById(payload.sub);
    if (
      !user ||
      user.tenantId !== this.config.tenantId ||
      user.status === 'disabled'
    ) {
      throw new UnauthorizedException('User not found or inactive');
    }
    if ((payload.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException('Session has been revoked');
    }

    if (
      !user.mfaEnabled &&
      [
        'org_admin',
        'region_admin',
        'district_admin',
        'network_admin',
        'city_admin',
        'sys_admin',
        'auditor',
        'dpo',
      ].includes(user.role)
    ) {
      const policy = await this.store.getAdminMfaPolicy(user.id);
      const firstLoginAt =
        policy.firstLoginAt ??
        (await this.store.getFirstSuccessfulLogin(user.id));
      const deadline =
        user.role === 'sys_admin' && firstLoginAt
          ? new Date(firstLoginAt).getTime() + 30 * 86_400_000
          : 0;
      const setupRequired =
        user.role === 'sys_admin'
          ? Boolean(deadline && deadline < Date.now())
          : policy.required;
      if (setupRequired) {
        const path = String(request.path ?? request.url ?? '').split('?')[0];
        const allowed = [
          '/account/profile',
          '/account/mfa/setup',
          '/account/mfa/enable',
          '/account/logout-all',
        ].some((suffix) => path.endsWith(suffix));
        if (!allowed) {
          throw new ForbiddenException({
            code: 'MFA_SETUP_REQUIRED',
            message: '请先完成 MFA 绑定后再使用管理功能',
          });
        }
      }
    }

    const authUser: AuthUser = {
      ...payload,
      userId: user.id,
      role: user.role,
      name: user.name,
      patientId: user.patientId ?? payload.patientId,
      partnerOrgId: user.partnerOrgId,
      partnerRole: user.partnerRole,
      organizationId: user.organizationId ?? payload.organizationId,
    };
    request.user = authUser;
    return true;
  }
}
