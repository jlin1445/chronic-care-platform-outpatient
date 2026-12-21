import {
  clearSession,
  getToken,
  loadSession,
  saveSession,
} from '../core/storage';

// Default to same-origin `/v1`, proxied by Vite/Nginx/Cloudflare to the API.
// Set VITE_API_BASE_URL only when the API is on a different origin (e.g. Capacitor).
const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/v1';

export function apiBaseUrl(): string {
  return API_BASE_URL;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 0) {
    super(message || code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

function normalizeMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback;
  const value = (body as { message?: unknown }).message;
  if (Array.isArray(value)) return value.join('；');
  if (value && typeof value === 'object') {
    const nested = (value as { message?: unknown }).message;
    return typeof nested === 'string' ? nested : fallback;
  }
  return typeof value === 'string' && value ? value : fallback;
}

function normalizeError(status: number, body: unknown): ApiError {
  const code =
    body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
      ? (body as { code: string }).code
      : status === 401
        ? 'AUTH_REQUIRED'
        : 'REQUEST_FAILED';
  return new ApiError(code, normalizeMessage(body, '请求失败，请稍后重试'), status);
}

let refreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const token = getToken();
    if (!token) throw new ApiError('AUTH_REQUIRED', '请先登录', 401);
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new ApiError('AUTH_REQUIRED', '登录已过期，请重新登录', 401);
    }
    const body = (await response.json()) as {
      accessToken: string;
      user: Record<string, unknown>;
    };
    const session = loadSession();
    if (session) {
      saveSession({
        ...session,
        token: body.accessToken,
        user: { ...session.user, ...(body.user as object) } as typeof session.user,
      });
    }
    return body.accessToken;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
  retried = false,
): Promise<T> {
  const auth = options.auth !== false;
  const token = auth ? getToken() : '';
  if (auth && !token) {
    throw new ApiError('AUTH_REQUIRED', '请先登录', 401);
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 12_000,
  );

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });

    const text = await response.text();
    const body = text ? JSON.parse(text) : null;

    if (!response.ok) {
      if (response.status === 401 && auth && !retried) {
        try {
          await refreshAccessToken();
          return request<T>(path, options, true);
        } catch {
          // Fall through to the original unauthorized handling.
        }
      }
      if (response.status === 401) {
        clearSession();
        window.dispatchEvent(new Event('cc:unauthorized'));
      }
      throw normalizeError(response.status, body);
    }

    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('NETWORK_ERROR', '请求超时，请检查网络', 0);
    }
    throw new ApiError('NETWORK_ERROR', '网络连接失败', 0);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'NETWORK_ERROR' || error.status === 0);
}

async function authenticatedFetch(
  path: string,
  init: RequestInit = {},
  retried = false,
): Promise<Response> {
  const token = getToken();
  if (!token) throw new ApiError('AUTH_REQUIRED', '请先登录', 401);
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });
  if (!response.ok) {
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (response.status === 401 && !retried) {
      try {
        await refreshAccessToken();
        return authenticatedFetch(path, init, true);
      } catch {
        // Fall through to unauthorized handling.
      }
    }
    if (response.status === 401) {
      clearSession();
      window.dispatchEvent(new Event('cc:unauthorized'));
    }
    throw normalizeError(response.status, body);
  }
  return response;
}

export async function uploadFile<T>(
  path: string,
  form: FormData,
): Promise<T> {
  const response = await authenticatedFetch(path, {
    method: 'POST',
    body: form,
  });
  return (await response.json()) as T;
}

export async function downloadFile(path: string): Promise<Blob> {
  const response = await authenticatedFetch(path);
  return response.blob();
}

export const api = {
  get<T>(path: string): Promise<T> {
    return request<T>(path);
  },
  post<T>(path: string, body: unknown): Promise<T> {
    return request<T>(path, { method: 'POST', body });
  },
  put<T>(path: string, body: unknown): Promise<T> {
    return request<T>(path, { method: 'PUT', body });
  },
  patch<T>(path: string, body: unknown): Promise<T> {
    return request<T>(path, { method: 'PATCH', body });
  },
  delete<T>(path: string): Promise<T> {
    return request<T>(path, { method: 'DELETE' });
  },
};
