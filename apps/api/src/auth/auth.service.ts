import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  createHash,
  randomInt,
  randomUUID,
} from 'node:crypto';
import { StoreService } from '../store/store.service';
import { JwtPayload } from '../common/auth.types';
import { AppConfigService } from '../config/app-config.service';
import { User } from '../store/store.types';
import {
  buildOtpAuthUri,
  decryptMfaPayload,
  encryptMfaPayload,
  generateMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  MfaPayload,
  normalizeRecoveryCode,
  verifyTotp,
} from './mfa.util';
import {
  hashPassword,
  hashResetCode,
  verifyPassword,
} from '../common/password.util';
import { PATIENT_PASSWORD_RESET_PENDING } from '../common/password-reset';
interface LoginContext {
  ip?: string;
  userAgent?: string | string[];
}

const OTP_TTL_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 5;
const MAX_FAILURES = 5;
const MFA_CHALLENGE_TTL_SECONDS = 5 * 60;
const MFA_MAX_FAILURES = 5;
const MFA_LOCK_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly devOtp = process.env.DEV_OTP ?? '123456';
  private readonly webhookUrl = process.env.SMS_OTP_WEBHOOK_URL;
  private readonly webhookToken = process.env.SMS_OTP_WEBHOOK_TOKEN;
  private readonly otpDisabled = process.env.OTP_MODE === 'off';
  private readonly allowDevOtp =
    !this.otpDisabled &&
    (process.env.OTP_MODE === 'dev' ||
      process.env.NODE_ENV !== 'production');
  private readonly devAllowlist = new Set(
    (
      process.env.OTP_DEV_ALLOWLIST ??
      [
        '13800000001',
        '13800000002',
        '13900000001',
        '13900000002',
        '13900000008',
        '13900000009',
        '13900000010',
        '13900000011',
        '13900000012',
        '13900000013',
      ].join(',')
    )
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );
  private readonly requestTimes = new Map<string, number[]>();
  private readonly failureTimes = new Map<string, number[]>();
  private readonly challenges = new Map<
    string,
    { hash: string; expiresAt: number }
  >();

  constructor(
    private readonly jwt: JwtService,
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  private async organizationName(id?: string): Promise<string | null> {
    if (!id) return null;
    const configured = this.config.getOrg(id)?.name;
    if (configured) return configured;
    const managed = (await this.store.listManagedOrganizations()).find(
      (organization) => organization.id === id,
    );
    return managed?.name ?? id;
  }

  private async partnerOrganizationName(id?: string): Promise<string | null> {
    if (!id) return null;
    const partner = await this.store.getPartnerOrganization(id);
    return partner?.name ?? id;
  }

  private enforceRateLimit(
    phone: string,
    map: Map<string, number[]>,
    limit: number,
  ) {
    if (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    const now = Date.now();
    const recent = (map.get(phone) ?? []).filter(
      (time) => now - time < RATE_WINDOW_MS,
    );
    if (recent.length >= limit) {
      throw new HttpException(
        'Too many verification attempts; try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    map.set(phone, recent);
  }

  async requestOtp(phone: string): Promise<{ requestId: string }> {
    this.enforceRateLimit(phone, this.requestTimes, MAX_REQUESTS);
    if (this.webhookUrl) {
      const code = String(randomInt(100000, 1000000));
      this.challenges.set(phone, {
        hash: createHash('sha256').update(code).digest('hex'),
        expiresAt: Date.now() + OTP_TTL_MS,
      });
      try {
        const response = await fetch(this.webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.webhookToken
              ? { Authorization: `Bearer ${this.webhookToken}` }
              : {}),
          },
          body: JSON.stringify({ phone, code, purpose: 'login' }),
        });
        if (!response.ok) throw new Error(`SMS webhook ${response.status}`);
      } catch {
        this.challenges.delete(phone);
        throw new ServiceUnavailableException('SMS provider is unavailable');
      }
    } else if (
      !this.allowDevOtp ||
      (!this.devAllowlist.has(phone) &&
        !(await this.store.findUserByPhone(phone)))
    ) {
      throw new ServiceUnavailableException(
        'SMS provider is not configured for this phone',
      );
    }
    return { requestId: randomUUID() };
  }

  private async recordLogin(
    phone: string,
    result: 'success' | 'failed' | 'blocked',
    context: LoginContext = {},
    user?: { id: string; role: string },
    reason?: string,
  ) {
    await this.store.addLoginEvent({
      userId: user?.id,
      phone,
      role: user?.role,
      result,
      reason,
      ip: context.ip,
      userAgent: Array.isArray(context.userAgent)
        ? context.userAgent.join(', ')
        : context.userAgent,
    });
    if (result === 'failed') {
      await this.notifyAdminsOfRepeatedFailures(phone);
    }
  }

  private async notifyAdminsOfRepeatedFailures(phone: string) {
    const failures = await this.store.listLoginEvents({
      phone,
      result: 'failed',
      days: 1,
      limit: 50,
    });
    const now = Date.now();
    const recent = failures.filter(
      (event) => now - new Date(event.createdAt).getTime() <= 10 * 60_000,
    );
    // Notify once, when the threshold is first reached.
    if (recent.length !== MAX_FAILURES) return;
    const admins = (await this.store.listUsers()).filter(
      (user) =>
        ['org_admin','region_admin','district_admin','network_admin','city_admin','sys_admin'].includes(user.role) &&
        user.status !== 'disabled',
    );
    const mask = phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
    for (const admin of admins) {
      await this.store.addNotification({
        userId: admin.id,
        title: '可疑登录失败',
        body: `${mask} 在 10 分钟内连续登录失败 ${recent.length} 次，请查看登录审计。`,
        link: 'login-audit',
      });
    }
  }

  async loginWithPassword(
    phone: string,
    password: string,
    context: LoginContext = {},
  ) {
    try {
      this.enforceRateLimit(phone, this.failureTimes, MAX_FAILURES);
    } catch (error) {
      await this.recordLogin(phone, 'blocked', context, undefined, 'rate_limit');
      throw error;
    }
    const user =
      (await this.store.findUserByPhone(phone)) ??
      (await this.store.findUserByIdNumber(phone)) ??
      (await this.store.findUserByUsername(phone));
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(password, user.passwordHash)
    ) {
      await this.recordLogin(
        phone,
        'failed',
        context,
        user,
        user?.status === 'disabled' ? 'disabled' : 'invalid_credentials',
      );
      throw new UnauthorizedException('账号或密码错误');
    }
    this.failureTimes.delete(phone);
    await this.touchAdminMfaLogin(user);
    if (await this.requiresMfaSetup(user)) {
      const patient = await this.store.getPatientByUserId(user.id);
      return {
        ...(await this.issueToken({
          ...user,
          patientId: patient?.id ?? user.patientId,
        })),
        mfaSetupRequired: true,
      };
    }
    if (user.mfaEnabled) {
      const challengeToken = await this.jwt.signAsync(
        {
          sub: user.id,
          tenantId: user.tenantId,
          purpose: 'mfa',
          tokenVersion: user.tokenVersion ?? 0,
        },
        { expiresIn: MFA_CHALLENGE_TTL_SECONDS },
      );
      await this.store.addAudit({
        tenantId: user.tenantId,
        actorId: user.id,
        actorRole: user.role,
        action: 'login.mfa_challenge',
        resourceType: 'user',
        resourceId: user.id,
        purpose: 'admin',
        result: 'success',
      });
      return {
        mfaRequired: true,
        challengeToken,
        expiresIn: MFA_CHALLENGE_TTL_SECONDS,
      };
    }
    await this.recordLogin(phone, 'success', context, user);
    const patient = await this.store.getPatientByUserId(user.id);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'login',
      resourceType: 'user',
      resourceId: user.id,
      patientId: patient?.id ?? user.patientId,
      purpose: 'care',
      result: 'success',
    });
    return this.issueToken({
      ...user,
      patientId: patient?.id ?? user.patientId,
    });
  }

  private async mfaPayload(user: User): Promise<MfaPayload> {
    if (!user.mfaSecretEnc) {
      throw new UnauthorizedException('该账号尚未绑定 MFA');
    }
    try {
      return decryptMfaPayload(user.mfaSecretEnc);
    } catch {
      throw new ServiceUnavailableException(
        'MFA 配置不可用，请联系超级管理员重置',
      );
    }
  }

  private async requiresMfaSetup(user: User): Promise<boolean> {
    if (user.mfaEnabled) return false;
    try {
      const policy = await this.store.getAdminMfaPolicy(user.id);
      if (user.role === 'sys_admin') {
        const firstLoginAt =
          policy.firstLoginAt ??
          (await this.store.getFirstSuccessfulLogin(user.id));
        return Boolean(
          firstLoginAt &&
            new Date(firstLoginAt).getTime() + 30 * 86_400_000 < Date.now(),
        );
      }
      return Boolean(policy.required);
    } catch {
      return false;
    }
  }

  private async touchAdminMfaLogin(user: User) {
    if (
      ![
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
      return;
    }
    try {
      const policy = await this.store.getAdminMfaPolicy(user.id);
      if (!policy.firstLoginAt) {
        await this.store.setAdminMfaPolicy(user.id, {
          firstLoginAt: new Date().toISOString(),
        });
      }
    } catch {
      // MFA policy metadata must never block an otherwise valid login.
    }
  }

  private recoveryHashes(value?: string): string[] {
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  }

  private async saveMfaPayload(
    user: User,
    payload: MfaPayload,
    options: { enabled?: boolean; recoveryHashes?: string | null } = {},
  ) {
    await this.store.setUserMfa(user.id, {
      ...(options.enabled !== undefined ? { enabled: options.enabled } : {}),
      secretEnc: encryptMfaPayload(payload),
      ...(options.recoveryHashes !== undefined
        ? { recoveryHashes: options.recoveryHashes }
        : {}),
    });
  }

  private async rejectMfa(
    user: User,
    payload: MfaPayload,
    reason: string,
  ): Promise<never> {
    const attempts = (payload.failedAttempts ?? 0) + 1;
    const lockedUntil =
      attempts >= MFA_MAX_FAILURES
        ? new Date(Date.now() + MFA_LOCK_MS).toISOString()
        : payload.lockedUntil ?? null;
    const updated: MfaPayload = {
      ...payload,
      failedAttempts: attempts,
      lockedUntil,
    };
    await this.saveMfaPayload(user, updated);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'mfa.verify_failed',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'denied',
      reason,
    });
    if (attempts >= MFA_MAX_FAILURES) {
      throw new HttpException(
        'MFA 验证失败次数过多，请 15 分钟后再试',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    throw new UnauthorizedException('动态码或恢复码错误');
  }

  private async verifyMfaCode(
    user: User,
    payload: MfaPayload,
    code: string,
  ): Promise<{ step?: number; recoveryHashes?: string[] }> {
    const lockedUntil = payload.lockedUntil
      ? new Date(payload.lockedUntil).getTime()
      : 0;
    if (lockedUntil > Date.now()) {
      throw new HttpException(
        'MFA 验证失败次数过多，请稍后再试',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const normalizedPayload: MfaPayload =
      lockedUntil && lockedUntil <= Date.now()
        ? { ...payload, failedAttempts: 0, lockedUntil: null }
        : payload;
    const step = verifyTotp(normalizedPayload.secret, code);
    if (step !== null) {
      if (
        normalizedPayload.lastUsedStep !== null &&
        normalizedPayload.lastUsedStep !== undefined &&
        step <= normalizedPayload.lastUsedStep
      ) {
        return this.rejectMfa(user, normalizedPayload, 'replay');
      }
      return { step };
    }
    const hashes = this.recoveryHashes(user.mfaRecoveryHashes);
    if (normalizeRecoveryCode(code).length >= 10) {
      const hash = hashRecoveryCode(code);
      const index = hashes.indexOf(hash);
      if (index >= 0) {
        const remaining = hashes.filter((_, itemIndex) => itemIndex !== index);
        return { recoveryHashes: remaining };
      }
    }
    return this.rejectMfa(user, normalizedPayload, 'invalid_code');
  }

  async setupMfa(userId: string, password: string) {
    const user = await this.store.findUserById(userId);
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(password, user.passwordHash)
    ) {
      throw new UnauthorizedException('当前密码错误');
    }
    if (user.mfaEnabled) {
      throw new ConflictException('MFA 已启用，请先关闭后再重新绑定');
    }
    const secret = generateMfaSecret();
    const payload: MfaPayload = {
      secret,
      pending: true,
      failedAttempts: 0,
      lastUsedStep: null,
      lockedUntil: null,
    };
    await this.saveMfaPayload(user, payload, { enabled: false, recoveryHashes: null });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'mfa.setup_started',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
    });
    return {
      secret,
      otpauthUri: buildOtpAuthUri(secret, user.username ?? user.phone),
      issuer: '顺心健康',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    };
  }

  async enableMfa(userId: string, code: string) {
    const user = await this.store.findUserById(userId);
    if (!user) throw new UnauthorizedException('账号不存在');
    const payload = await this.mfaPayload(user);
    if (!payload.pending) {
      throw new BadRequestException('当前没有待确认的 MFA 绑定');
    }
    await this.verifyMfaCode(user, payload, code);
    const recoveryCodes = generateRecoveryCodes();
    const recoveryHashes = recoveryCodes.map((item) =>
      hashRecoveryCode(item),
    );
    const updated: MfaPayload = {
      ...payload,
      pending: false,
      enrolledAt: new Date().toISOString(),
      lastUsedStep: payload.lastUsedStep ?? null,
      failedAttempts: 0,
      lockedUntil: null,
    };
    await this.saveMfaPayload(user, updated, {
      enabled: true,
      recoveryHashes: JSON.stringify(recoveryHashes),
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'mfa.enabled',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
    });
    return { enabled: true, recoveryCodes };
  }

  async disableMfa(userId: string, password: string, code: string) {
    const user = await this.store.findUserById(userId);
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(password, user.passwordHash)
    ) {
      throw new UnauthorizedException('当前密码错误');
    }
    if (!user.mfaEnabled) throw new BadRequestException('MFA 尚未启用');
    const payload = await this.mfaPayload(user);
    await this.verifyMfaCode(user, payload, code);
    await this.store.setUserMfa(user.id, {
      enabled: false,
      secretEnc: null,
      recoveryHashes: null,
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'mfa.disabled',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
    });
    return { enabled: false };
  }

  async regenerateMfaRecoveryCodes(
    userId: string,
    password: string,
    code: string,
  ) {
    const user = await this.store.findUserById(userId);
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(password, user.passwordHash)
    ) {
      throw new UnauthorizedException('当前密码错误');
    }
    if (!user.mfaEnabled) throw new BadRequestException('MFA 尚未启用');
    const payload = await this.mfaPayload(user);
    await this.verifyMfaCode(user, payload, code);
    const recoveryCodes = generateRecoveryCodes();
    const recoveryHashes = recoveryCodes.map((item) =>
      hashRecoveryCode(item),
    );
    await this.store.setUserMfa(user.id, {
      recoveryHashes: JSON.stringify(recoveryHashes),
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'mfa.recovery_regenerated',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
    });
    return { recoveryCodes };
  }

  async verifyMfaLogin(
    challengeToken: string,
    code: string,
    context: LoginContext = {},
  ) {
    let payload: JwtPayload & { purpose?: string };
    try {
      payload = await this.jwt.verifyAsync(challengeToken);
    } catch {
      throw new UnauthorizedException('MFA 验证已过期，请重新登录');
    }
    if (payload.purpose !== 'mfa' || !payload.sub) {
      throw new UnauthorizedException('Invalid MFA challenge');
    }
    const user = await this.store.findUserById(payload.sub);
    if (
      !user ||
      user.status === 'disabled' ||
      user.tenantId !== this.config.tenantId ||
      (payload.tokenVersion ?? 0) !== (user.tokenVersion ?? 0) ||
      !user.mfaEnabled
    ) {
      throw new UnauthorizedException('MFA 验证失败，请重新登录');
    }
    const mfa = await this.mfaPayload(user);
    const result = await this.verifyMfaCode(user, mfa, code);
    const updated: MfaPayload = {
      ...mfa,
      lastUsedStep: result.step ?? mfa.lastUsedStep ?? null,
      failedAttempts: 0,
      lockedUntil: null,
    };
    await this.saveMfaPayload(user, updated, {
      ...(result.recoveryHashes !== undefined
        ? { recoveryHashes: JSON.stringify(result.recoveryHashes) }
        : {}),
    });
    await this.recordLogin(user.phone, 'success', context, user);
    const patient = await this.store.getPatientByUserId(user.id);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'login.mfa',
      resourceType: 'user',
      resourceId: user.id,
      patientId: patient?.id ?? user.patientId,
      purpose: 'admin',
      result: 'success',
    });
    return this.issueToken({
      ...user,
      patientId: patient?.id ?? user.patientId,
    });
  }

  async setupAdminPassword(
    phone: string,
    setupToken: string,
    password: string,
  ) {
    const expected = process.env.ADMIN_SETUP_TOKEN;
    if (!expected || setupToken !== expected) {
      throw new UnauthorizedException('Invalid setup token');
    }
    const user = await this.store.findUserByPhone(phone);
    if (
      !user ||
      (!['org_admin','region_admin','district_admin','network_admin','city_admin','sys_admin','auditor','dpo'].includes(user.role))
    ) {
      throw new UnauthorizedException('Admin account not found');
    }
    await this.store.setUserPassword(user.id, hashPassword(password));
    await this.store.bumpTokenVersion(user.id);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'admin.password_setup',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
    });
    return { configured: true };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.store.findUserById(userId);
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(currentPassword, user.passwordHash)
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (currentPassword === newPassword) {
      throw new UnauthorizedException('New password must be different');
    }
    await this.store.setUserPassword(user.id, hashPassword(newPassword));
    await this.store.bumpTokenVersion(user.id);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'password.change',
      resourceType: 'user',
      resourceId: user.id,
      patientId: user.patientId,
      purpose: 'care',
      result: 'success',
    });
    return { changed: true };
  }

  async updateAccountEmail(
    userId: string,
    currentPassword: string,
    email: string,
  ) {
    const user = await this.store.findUserById(userId);
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(currentPassword, user.passwordHash)
    ) {
      throw new UnauthorizedException('当前密码错误');
    }
    const normalized = email.trim().toLowerCase();
    const updated = await this.store.updateStaffEmail(user.id, normalized);
    if (!updated) throw new UnauthorizedException('账号不存在');
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'account.email_update',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
    });
    return { email: normalized };
  }

  async changeAccountPhone(
    userId: string,
    phone: string,
    currentPassword: string,
    code?: string,
  ) {
    const user = await this.store.findUserById(userId);
    if (
      !user ||
      user.status === 'disabled' ||
      !verifyPassword(currentPassword, user.passwordHash)
    ) {
      throw new UnauthorizedException('当前密码错误');
    }
    if (user.phone === phone) {
      throw new BadRequestException('新手机号与当前手机号相同');
    }
    const existing = await this.store.findUserByPhone(phone);
    if (existing && existing.id !== user.id) {
      throw new ConflictException('该手机号已被其他账号使用');
    }
    if (user.mfaEnabled) {
      if (!code?.trim()) {
        throw new BadRequestException('请输入当前 MFA 动态码或恢复码');
      }
      const payload = await this.mfaPayload(user);
      const result = await this.verifyMfaCode(user, payload, code.trim());
      const updatedMfa: MfaPayload = {
        ...payload,
        lastUsedStep: result.step ?? payload.lastUsedStep ?? null,
        failedAttempts: 0,
        lockedUntil: null,
      };
      await this.saveMfaPayload(user, updatedMfa, {
        ...(result.recoveryHashes !== undefined
          ? { recoveryHashes: JSON.stringify(result.recoveryHashes) }
          : {}),
      });
    }
    const updated = await this.store.updateStaffPhone(user.id, phone);
    if (!updated) throw new UnauthorizedException('账号不存在');
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'account.phone_update',
      resourceType: 'user',
      resourceId: user.id,
      purpose: 'admin',
      result: 'success',
      reason: '管理员自助修改手机号，MFA 保持不变',
    });
    const patient = await this.store.getPatientByUserId(updated.id);
    return {
      ...(await this.issueToken({
        ...updated,
        patientId: patient?.id ?? updated.patientId,
      })),
      phoneChanged: true,
    };
  }

  async revokeSessions(userId: string) {
    const user = await this.store.findUserById(userId);
    if (!user) throw new UnauthorizedException('User not found');
    await this.store.bumpTokenVersion(userId);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'session.revoke',
      resourceType: 'user',
      resourceId: user.id,
      patientId: user.patientId,
      purpose: 'care',
      result: 'success',
    });
    return { revoked: true };
  }

  async requestPatientPasswordReset(phone: string) {
    this.enforceRateLimit(phone, this.requestTimes, MAX_REQUESTS);
    const user = await this.store.findUserByPhone(phone);
    if (user && user.role === 'patient' && user.status !== 'disabled') {
      await this.store.setPasswordReset(
        user.id,
        PATIENT_PASSWORD_RESET_PENDING,
        new Date(Date.now() + 7 * 86_400_000).toISOString(),
      );
      await this.store.addAudit({
        tenantId: user.tenantId,
        actorId: user.id,
        actorRole: 'patient',
        action: 'patient.password_reset.request',
        resourceType: 'user',
        purpose: 'care',
        result: 'success',
      });
    }
    return { submitted: true };
  }

  async resetPassword(phone: string, code: string, newPassword: string) {
    this.enforceRateLimit(phone, this.failureTimes, MAX_FAILURES);
    const user = await this.store.findUserByPhone(phone);
    if (!user) {
      throw new UnauthorizedException('账号不存在');
    }
    if (!user.passwordResetHash || !user.passwordResetExpiresAt) {
      throw new UnauthorizedException(
        '该账号没有可用的重置码；管理员可能直接设置了登录密码，请返回“密码登录”使用该密码',
      );
    }
    if (
      new Date(user.passwordResetExpiresAt).getTime() < Date.now() ||
      user.passwordResetHash !== hashResetCode(code)
    ) {
      throw new UnauthorizedException(
        '重置码无效或已过期，请让管理员重新生成',
      );
    }
    await this.store.setUserPassword(user.id, hashPassword(newPassword));
    await this.store.bumpTokenVersion(user.id);
    await this.store.clearPasswordReset(user.id);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'password.reset',
      resourceType: 'user',
      resourceId: user.id,
      patientId: user.patientId,
      purpose: 'care',
      result: 'success',
    });
    return { reset: true };
  }

  async accountProfile(userId: string) {
    const user = await this.store.findUserById(userId);
    if (!user) throw new UnauthorizedException('Account not found');
    const mfaPolicy = await this.store.getAdminMfaPolicy(user.id);
    const firstLoginAt =
      mfaPolicy.firstLoginAt ??
      (await this.store.getFirstSuccessfulLogin(user.id));
    const mfaRequired = user.role === 'sys_admin' || mfaPolicy.required;
    const superAdminDeadline =
      user.role === 'sys_admin' && firstLoginAt
        ? new Date(
            new Date(firstLoginAt).getTime() + 30 * 86_400_000,
          ).toISOString()
        : null;
    const mfaGraceExpired = Boolean(
      user.role === 'sys_admin' &&
        superAdminDeadline &&
        new Date(superAdminDeadline).getTime() < Date.now() &&
        !user.mfaEnabled,
    );
    const mfaSetupRequired =
      !user.mfaEnabled &&
      (mfaGraceExpired ||
        (user.role !== 'sys_admin' && mfaRequired));
    const configured = user.organizationId
      ? this.config.getOrg(user.organizationId)
      : undefined;
    const managed =
      !configured && user.organizationId
        ? (await this.store.listManagedOrganizations()).find(
            (organization) => organization.id === user.organizationId,
          )
        : undefined;
    const organization = configured
      ? {
          id: configured.id,
          name: configured.name,
          type: configured.type,
          level: configured.serviceLevel ?? configured.adminLevel ?? null,
          address: configured.address ?? null,
          phone: configured.phone ?? null,
        }
      : managed
        ? {
            id: managed.id,
            name: managed.name,
            type: managed.type,
            level: managed.serviceLevel ?? managed.adminLevel ?? null,
            address: null,
            phone: null,
          }
        : null;
    const partner = user.partnerOrgId
      ? await this.store.getPartnerOrganization(user.partnerOrgId)
      : undefined;
    const loginEvents = (
      await this.store.listLoginEvents({
        phone: user.phone,
        days: 30,
        limit: 50,
      })
    ).sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    const lastSuccess = loginEvents.find((event) => event.result === 'success');
    return {
      id: user.id,
      name: user.name,
      role: user.role,
      phone: user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
      email: user.email ?? null,
      organizationId: user.organizationId ?? null,
      organization,
      partnerOrganization: partner
        ? { id: partner.id, name: partner.name }
        : null,
      mfaEnabled: user.mfaEnabled ?? false,
      mfaRequired,
      mfaDeadline:
        user.role === 'sys_admin'
          ? superAdminDeadline
          : null,
      mfaFirstLoginAt: firstLoginAt ?? null,
      mfaGraceExpired,
      mfaSetupRequired,
      mfaEnforcement: mfaRequired ? 'required' : 'optional',
      mfaRecoveryCodesRemaining: this.recoveryHashes(
        user.mfaRecoveryHashes,
      ).length,
      profileMissing: [
        ...(!user.email ? ['邮箱'] : []),
        ...(!user.organizationId &&
        !['sys_admin', 'region_admin'].includes(user.role)
          ? ['所属机构']
          : []),
      ],
      lastLoginAt: lastSuccess?.createdAt ?? null,
      recentLoginCount: loginEvents.filter(
        (event) => event.result === 'success',
      ).length,
    };
  }

  private async issueToken(user: {
    id: string;
    tenantId: string;
    role: string;
    name: string;
    patientId?: string;
    partnerOrgId?: string;
    partnerRole?: string;
    organizationId?: string;
    tokenVersion?: number;
  }) {
    const organizationName = await this.organizationName(user.organizationId);
    const partnerOrgName = await this.partnerOrganizationName(
      user.partnerOrgId,
    );
    const payload: JwtPayload = {
      sub: user.id,
      tenantId: user.tenantId,
      role: user.role as any,
      name: user.name,
      patientId: user.patientId,
      partnerOrgId: user.partnerOrgId,
      partnerRole: user.partnerRole,
      organizationId: user.organizationId,
      organizationName: organizationName ?? undefined,
      partnerOrgName: partnerOrgName ?? undefined,
      tokenVersion: user.tokenVersion ?? 0,
    };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: 900 });
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        patientId: user.patientId ?? null,
        partnerOrgId: user.partnerOrgId ?? null,
        partnerRole: user.partnerRole ?? null,
        organizationId: user.organizationId ?? null,
        organizationName,
        partnerOrgName,
      },
    };
  }

  async refreshSession(token: string) {
    let payload: JwtPayload & { iat?: number; purpose?: string };
    try {
      payload = await this.jwt.verifyAsync(token, {
        ignoreExpiration: true,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (
      payload.purpose === 'mfa' ||
      !payload.sub ||
      payload.tenantId !== this.config.tenantId
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const issuedAt = Number(payload.iat ?? 0);
    if (
      !Number.isFinite(issuedAt) ||
      Date.now() / 1000 - issuedAt > 30 * 24 * 60 * 60
    ) {
      throw new UnauthorizedException('Refresh window has expired');
    }
    const user = await this.store.findUserById(payload.sub);
    if (
      !user ||
      user.status === 'disabled' ||
      user.tenantId !== this.config.tenantId ||
      (payload.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)
    ) {
      throw new UnauthorizedException('Session has been revoked');
    }
    const result = await this.issueToken(user);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'session.refresh',
      resourceType: 'user',
      resourceId: user.id,
      patientId: user.patientId,
      purpose: 'care',
      result: 'success',
    });
    return result;
  }

  async verifyOtp(
    phone: string,
    code: string,
    context: LoginContext = {},
  ): Promise<Record<string, unknown>> {
    const now = Date.now();
    const recentFailures = (this.failureTimes.get(phone) ?? []).filter(
      (time) => now - time < RATE_WINDOW_MS,
    );
    if (recentFailures.length >= MAX_FAILURES) {
      await this.recordLogin(phone, 'blocked', context, undefined, 'rate_limit');
      throw new HttpException(
        'Too many verification attempts; try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const challenge = this.challenges.get(phone);
    let valid = false;
    if (challenge) {
      if (challenge.expiresAt >= now) {
        valid =
          challenge.hash ===
          createHash('sha256').update(code).digest('hex');
      }
      this.challenges.delete(phone);
    } else if (!this.webhookUrl && this.allowDevOtp) {
      const knownUser = await this.store.findUserByPhone(phone);
      valid =
        Boolean(knownUser || this.devAllowlist.has(phone)) &&
        code === this.devOtp;
    }
    if (!valid) {
      recentFailures.push(now);
      this.failureTimes.set(phone, recentFailures);
      await this.recordLogin(phone, 'failed', context, undefined, 'invalid_code');
      throw new UnauthorizedException('Invalid verification code');
    }
    const user = await this.store.findUserByPhone(phone);
    if (!user || user.status === 'disabled') {
      await this.recordLogin(
        phone,
        'failed',
        context,
        user,
        user?.status === 'disabled' ? 'disabled' : 'unknown_user',
      );
      throw new UnauthorizedException('Invalid phone or verification code');
    }
    this.failureTimes.delete(phone);
    await this.touchAdminMfaLogin(user);
    if (await this.requiresMfaSetup(user)) {
      const patient = await this.store.getPatientByUserId(user.id);
      return {
        ...(await this.issueToken({
          ...user,
          patientId: patient?.id ?? user.patientId,
        })),
        mfaSetupRequired: true,
      };
    }
    if (user.mfaEnabled) {
      const challengeToken = await this.jwt.signAsync(
        {
          sub: user.id,
          tenantId: user.tenantId,
          purpose: 'mfa',
          tokenVersion: user.tokenVersion ?? 0,
        },
        { expiresIn: MFA_CHALLENGE_TTL_SECONDS },
      );
      await this.store.addAudit({
        tenantId: user.tenantId,
        actorId: user.id,
        actorRole: user.role,
        action: 'login.mfa_challenge',
        resourceType: 'user',
        resourceId: user.id,
        purpose: 'admin',
        result: 'success',
      });
      return {
        mfaRequired: true,
        challengeToken,
        expiresIn: MFA_CHALLENGE_TTL_SECONDS,
      };
    }
    await this.recordLogin(phone, 'success', context, user);

    const organizationName = await this.organizationName(user.organizationId);
    const partnerOrgName = await this.partnerOrganizationName(
      user.partnerOrgId,
    );
    const payload: JwtPayload = {
      sub: user.id,
      tenantId: user.tenantId,
      role: user.role,
      name: user.name,
      patientId: user.patientId,
      partnerOrgId: user.partnerOrgId,
      partnerRole: user.partnerRole,
      organizationId: user.organizationId,
      organizationName: organizationName ?? undefined,
      partnerOrgName: partnerOrgName ?? undefined,
      tokenVersion: user.tokenVersion ?? 0,
    };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: 900 });

    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: 'login',
      resourceType: 'user',
      resourceId: user.id,
      patientId: user.patientId,
      purpose: 'care',
      result: 'success',
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        patientId: user.patientId ?? null,
        partnerOrgId: user.partnerOrgId ?? null,
        partnerRole: user.partnerRole ?? null,
        organizationId: user.organizationId ?? null,
        organizationName,
        partnerOrgName,
      },
    };
  }
}


