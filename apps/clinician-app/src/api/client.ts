const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/v1';

export function apiBaseUrl(): string {
  return API_BASE_URL;
}
const SESSION_KEY = 'cc.clinician.session.v1';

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

function getToken(): string {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return '';
    return (JSON.parse(raw) as { token?: string }).token ?? '';
  } catch {
    return '';
  }
}

function messageOf(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback;
  const value = (body as { message?: unknown }).message;
  if (Array.isArray(value)) return value.join('；');
  if (value && typeof value === 'object') {
    const nested = (value as { message?: unknown }).message;
    return typeof nested === 'string' ? nested : fallback;
  }
  return typeof value === 'string' && value ? value : fallback;
}

function errorOf(status: number, body: unknown): ApiError {
  const code =
    body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
      ? (body as { code: string }).code
      : 'REQUEST_FAILED';
  return new ApiError(code, messageOf(body, '请求失败，请稍后重试'), status);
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
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const session = JSON.parse(raw) as {
        token: string;
        user: Record<string, unknown>;
      };
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          ...session,
          token: body.accessToken,
          user: { ...session.user, ...body.user },
        }),
      );
    }
    return body.accessToken;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
  retried = false,
): Promise<T> {
  const auth = options.auth !== false;
  const token = auth ? getToken() : '';
  if (auth && !token) throw new ApiError('AUTH_REQUIRED', '请先登录', 401);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12_000);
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
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      throw new ApiError(
        'BAD_RESPONSE',
        '登录服务返回了非预期页面，请刷新页面重新通过 Cloudflare Access 后再试',
        response.status,
      );
    }
    if (!response.ok) {
      if (response.status === 401 && auth && !retried) {
        try {
          await refreshAccessToken();
          return request<T>(path, options, true);
        } catch {
          // Fall through to unauthorized handling.
        }
      }
      if (response.status === 401) {
        localStorage.removeItem(SESSION_KEY);
        window.dispatchEvent(new Event('cl:unauthorized'));
      }
      throw errorOf(response.status, body);
    }
    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('NETWORK_ERROR', '网络连接失败', 0);
  } finally {
    window.clearTimeout(timer);
  }
}

export async function downloadFile(
  path: string,
  retried = false,
): Promise<Blob> {
  const token = getToken();
  if (!token) throw new ApiError('AUTH_REQUIRED', '请先登录', 401);
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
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
        return downloadFile(path, true);
      } catch {
        // Fall through to the original error.
      }
    }
    throw errorOf(response.status, body);
  }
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
  delete<T>(path: string): Promise<T> {
    return request<T>(path, { method: 'DELETE' });
  },
  login<T>(path: string, body: unknown): Promise<T> {
    return request<T>(path, { method: 'POST', body, auth: false });
  },
};

export async function uploadFile<T>(
  path: string,
  file: File,
  retried = false,
): Promise<T> {
  const token = getToken();
  if (!token) throw new ApiError('AUTH_REQUIRED', '请先登录', 401);
  const body = new FormData();
  body.append('file', file);
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body,
    cache: 'no-store',
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    if (response.status === 401 && !retried) {
      try {
        await refreshAccessToken();
        return uploadFile<T>(path, file, true);
      } catch {
        // fall through
      }
    }
    throw errorOf(response.status, parsed);
  }
  return parsed as T;
}

export async function downloadPost(
  path: string,
  body: unknown,
  retried = false,
): Promise<Blob> {
  const token = getToken();
  if (!token) throw new ApiError('AUTH_REQUIRED', '请先登录', 401);
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!response.ok) {
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (response.status === 401 && !retried) {
      try {
        await refreshAccessToken();
        return downloadPost(path, body, true);
      } catch {
        // fall through
      }
    }
    throw errorOf(response.status, parsed);
  }
  return response.blob();
}
