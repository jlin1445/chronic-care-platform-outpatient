import type { NextFunction, Request, Response } from 'express';

const AUTH_PATHS = [
  '/v1/auth/password/login',
  '/v1/auth/patient/activate',
  '/v1/auth/patient/reset-password',
  '/v1/auth/partner/reset-password',
  '/v1/auth/otp/request',
  '/v1/auth/otp/verify',
  '/v1/auth/admin/setup',
  '/v1/developer/verify',
];

const FAILURE_LIMIT = Math.max(
  3,
  Number(process.env.AUTH_FAILURE_LIMIT ?? 10),
);
const WINDOW_MS = Math.max(
  60_000,
  Number(process.env.AUTH_FAILURE_WINDOW_MINUTES ?? 15) * 60_000,
);

type FailureState = {
  count: number;
  resetAt: number;
  blockedUntil: number;
};

const failures = new Map<string, FailureState>();

function clientIp(req: Request): string {
  const cloudflare = req.headers['cf-connecting-ip'];
  if (typeof cloudflare === 'string' && cloudflare.trim()) {
    return cloudflare.trim();
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export function resetSecurityRateLimits(): void {
  failures.clear();
}

export function securityMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()',
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
  }

  const path = req.path;
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');

  if (!AUTH_PATHS.includes(path)) {
    next();
    return;
  }

  const now = Date.now();
  const key = `${clientIp(req)}|${path}`;
  const state = failures.get(key);
  if (state && state.blockedUntil > now) {
    const retryAfter = Math.ceil((state.blockedUntil - now) / 1000);
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      statusCode: 429,
      code: 'TOO_MANY_ATTEMPTS',
      message: '尝试次数过多，请稍后再试',
    });
    return;
  }
  if (state && state.resetAt <= now) {
    failures.delete(key);
  }

  res.on('finish', () => {
    if (res.statusCode === 401 || res.statusCode === 400) {
      const current = failures.get(key);
      const base =
        current && current.resetAt > now
          ? current
          : { count: 0, resetAt: now + WINDOW_MS, blockedUntil: 0 };
      base.count += 1;
      if (base.count >= FAILURE_LIMIT) {
        base.blockedUntil = now + WINDOW_MS;
      }
      failures.set(key, base);
    } else if (res.statusCode < 400) {
      failures.delete(key);
    }
  });

  if (failures.size > 5000) {
    for (const [entryKey, entry] of failures) {
      if (entry.resetAt <= now) failures.delete(entryKey);
    }
  }
  next();
}
