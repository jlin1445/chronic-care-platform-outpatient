import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';

const DEFAULT_TTL_SECONDS = 900;
const SCOPE = 'developer:diagnostics';

interface DeveloperTokenPayload {
  v: 1;
  scope: typeof SCOPE;
  iat: number;
  exp: number;
  jti: string;
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function fromBase64url(value: string): Buffer {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

@Injectable()
export class DeveloperService {
  private readonly accessKey = String(
    process.env.DEVELOPER_ACCESS_KEY ?? '',
  ).trim();
  private readonly tokenSecret = String(
    process.env.DEVELOPER_TOKEN_SECRET ??
      process.env.JWT_ACCESS_SECRET ??
      '',
  );
  private readonly ttlSeconds = Math.min(
    3600,
    Math.max(
      60,
      Number(process.env.DEVELOPER_TOKEN_TTL_SECONDS ?? DEFAULT_TTL_SECONDS) ||
        DEFAULT_TTL_SECONDS,
    ),
  );

  constructor(private readonly config: AppConfigService) {}

  verify(accessKey: string, clientIp: string) {
    this.assertEnabled();
    if (!this.safeEqual(accessKey, this.accessKey)) {
      throw new UnauthorizedException({
        code: 'DEVELOPER_VERIFY_FAILED',
        message: '开发者身份验证失败',
      });
    }

    const now = Math.floor(Date.now() / 1000);
    const payload: DeveloperTokenPayload = {
      v: 1,
      scope: SCOPE,
      iat: now,
      exp: now + this.ttlSeconds,
      jti: randomUUID(),
    };
    const body = base64url(JSON.stringify(payload));
    const signature = base64url(
      createHmac('sha256', this.tokenSecret).update(body).digest(),
    );

    // Deliberately avoid logging the key or token. Only the client address and
    // outcome are useful for incident review.
    console.info(
      `[developer] verification succeeded ip=${clientIp || 'unknown'}`,
    );

    return {
      verified: true,
      scope: SCOPE,
      token: `${body}.${signature}`,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      expiresInSeconds: this.ttlSeconds,
    };
  }

  diagnostics(authorization: string | undefined) {
    this.assertEnabled();
    const token = this.bearer(authorization);
    const payload = this.verifyToken(token);
    return {
      verified: true,
      scope: payload.scope,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      server: {
        version: process.env.API_VERSION ?? '0.1.0',
        node: process.version,
        environment: process.env.NODE_ENV ?? 'development',
        uptimeSeconds: Math.floor(process.uptime()),
        time: new Date().toISOString(),
        tenantId: this.config.tenantId,
        timezone: this.config.timezone,
        organizations: this.config.organizations.length,
        centers: this.config.centers.length,
        persistence: process.env.PERSISTENCE ?? 'memory',
        otpMode: process.env.OTP_MODE ?? 'off',
      },
    };
  }

  private assertEnabled(): void {
    if (!this.accessKey || !this.tokenSecret) {
      throw new ServiceUnavailableException({
        code: 'DEVELOPER_MODE_DISABLED',
        message: '开发者模式未启用',
      });
    }
  }

  private bearer(header: string | undefined): string {
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        code: 'DEVELOPER_TOKEN_REQUIRED',
        message: '请先完成开发者身份验证',
      });
    }
    return header.slice(7).trim();
  }

  private verifyToken(token: string): DeveloperTokenPayload {
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra) {
      throw new UnauthorizedException({
        code: 'DEVELOPER_TOKEN_INVALID',
        message: '开发者令牌无效',
      });
    }
    const expected = createHmac('sha256', this.tokenSecret)
      .update(body)
      .digest();
    let supplied: Buffer;
    try {
      supplied = fromBase64url(signature);
    } catch {
      throw new UnauthorizedException({
        code: 'DEVELOPER_TOKEN_INVALID',
        message: '开发者令牌无效',
      });
    }
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      throw new UnauthorizedException({
        code: 'DEVELOPER_TOKEN_INVALID',
        message: '开发者令牌无效',
      });
    }

    let payload: DeveloperTokenPayload;
    try {
      payload = JSON.parse(
        fromBase64url(body).toString('utf8'),
      ) as DeveloperTokenPayload;
    } catch {
      throw new UnauthorizedException({
        code: 'DEVELOPER_TOKEN_INVALID',
        message: '开发者令牌无效',
      });
    }
    if (
      payload?.v !== 1 ||
      payload.scope !== SCOPE ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= Math.floor(Date.now() / 1000)
    ) {
      throw new UnauthorizedException({
        code: 'DEVELOPER_TOKEN_EXPIRED',
        message: '开发者令牌已过期，请重新验证',
      });
    }
    return payload;
  }

  private safeEqual(provided: string, expected: string): boolean {
    return timingSafeEqual(digest(provided.trim()), digest(expected));
  }
}
