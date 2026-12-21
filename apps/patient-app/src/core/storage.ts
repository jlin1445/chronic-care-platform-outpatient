import type { AuthUser, MeasurementType } from '../api/types';

const SESSION_KEY = 'cc.app.session.v1';
const LAST_RESULT_KEY = 'cc.app.lastResult.v1';
const LAST_MEASUREMENT_TYPE_KEY = 'cc.app.lastMeasurementType.v1';
const LAST_ACCOUNT_KEY = 'cc.app.lastAccount.v1';

export interface Session {
  token: string;
  user: AuthUser;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private mode; the caller still gets an error.
  }
}

export function loadSession(): Session | null {
  return read<Session | null>(SESSION_KEY, null);
}

export function saveSession(session: Session): void {
  write(SESSION_KEY, session);
}

export function saveLastAccount(account: string): void {
  try {
    localStorage.setItem(LAST_ACCOUNT_KEY, account.trim());
  } catch {
    // Remembering the account is a convenience, never a login requirement.
  }
}

export function loadLastAccount(): string {
  try {
    return localStorage.getItem(LAST_ACCOUNT_KEY) ?? '';
  } catch {
    return '';
  }
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(LAST_RESULT_KEY);
}

export function getToken(): string {
  return loadSession()?.token ?? '';
}

export function getUser(): AuthUser | null {
  return loadSession()?.user ?? null;
}

export function saveLastResult(value: unknown): void {
  write(LAST_RESULT_KEY, value);
}

export function loadLastResult<T>(): T | null {
  return read<T | null>(LAST_RESULT_KEY, null);
}

export function saveLastMeasurementType(type: MeasurementType): void {
  write(LAST_MEASUREMENT_TYPE_KEY, type);
}

export function loadLastMeasurementType(): MeasurementType | null {
  const value = read<string | null>(LAST_MEASUREMENT_TYPE_KEY, null);
  return value === 'blood_pressure' ||
    value === 'glucose' ||
    value === 'weight'
    ? value
    : null;
}

export function userScope(): string {
  return getUser()?.id ?? 'anonymous';
}

export function queueKey(userId = userScope()): string {
  return `cc.app.offlineQueue.v1:${userId}`;
}

export function messagesKey(userId = userScope()): string {
  return `cc.app.messages.v1:${userId}`;
}

export function homeCacheKey(userId = userScope()): string {
  return `cc.app.homeCache.v1:${userId}`;
}
