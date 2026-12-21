import { useEffect, useState } from 'react';
import { apiBaseUrl } from '../api/client';
import { isNativeApp } from '../core/fileDelivery';
import { ErrorBanner } from './ui';

const TOKEN_KEY = 'cc.clinician.developer.token.v1';
const SESSION_KEY = 'cc.clinician.session.v1';
const APP_VERSION = '2026.11.15';

interface DeveloperDiagnostics {
  verified: boolean;
  scope: string;
  expiresAt: string;
  server: {
    version: string;
    node: string;
    environment: string;
    uptimeSeconds: number;
    time: string;
    tenantId: string;
    timezone: string;
    organizations: number;
    centers: number;
    persistence: string;
    otpMode: string;
  };
}

async function responseMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === 'string'
      ? body.message
      : `请求失败（${response.status}）`;
  } catch {
    return `请求失败（${response.status}）`;
  }
}

function hasClinicianSession(): boolean {
  try {
    return Boolean(localStorage.getItem(SESSION_KEY));
  } catch {
    return false;
  }
}

export function DeveloperGate({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [token, setToken] = useState('');
  const [accessKey, setAccessKey] = useState('');
  const [diagnostics, setDiagnostics] = useState<DeveloperDiagnostics | null>(
    null,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  function clearDeveloperSession(): void {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // sessionStorage may be unavailable; in-memory state is still cleared.
    }
    setToken('');
    setDiagnostics(null);
    setAccessKey('');
  }

  async function loadDiagnostics(nextToken: string): Promise<void> {
    const response = await fetch(`${apiBaseUrl()}/developer/diagnostics`, {
      headers: { Authorization: `Bearer ${nextToken}` },
      cache: 'no-store',
    });
    if (!response.ok) {
      if (response.status === 401) clearDeveloperSession();
      throw new Error(await responseMessage(response));
    }
    setDiagnostics((await response.json()) as DeveloperDiagnostics);
  }

  useEffect(() => {
    if (!open) return;
    let stored = '';
    try {
      stored = sessionStorage.getItem(TOKEN_KEY) ?? '';
    } catch {
      stored = '';
    }
    if (!stored) {
      setToken('');
      setDiagnostics(null);
      return;
    }
    setToken(stored);
    setBusy(true);
    setError('');
    void loadDiagnostics(stored)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : '诊断信息加载失败');
        clearDeveloperSession();
      })
      .finally(() => setBusy(false));
    // Scoped to this open cycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function verify(): Promise<void> {
    if (accessKey.trim().length < 16) {
      setError('开发者访问密钥至少 16 位');
      return;
    }
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const response = await fetch(`${apiBaseUrl()}/developer/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessKey: accessKey.trim(),
          appVersion: APP_VERSION,
          deviceLabel: navigator.userAgent.slice(0, 120),
        }),
      });
      if (!response.ok) throw new Error(await responseMessage(response));
      const result = (await response.json()) as {
        token: string;
        verified: boolean;
      };
      if (!result.verified || !result.token) {
        throw new Error('开发者令牌签发失败');
      }
      try {
        sessionStorage.setItem(TOKEN_KEY, result.token);
      } catch {
        // The token remains usable in this mounted panel.
      }
      setToken(result.token);
      setAccessKey('');
      await loadDiagnostics(result.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : '开发者身份验证失败');
    } finally {
      setBusy(false);
    }
  }

  async function refresh(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await loadDiagnostics(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : '诊断信息加载失败');
    } finally {
      setBusy(false);
    }
  }

  async function copyDiagnostics(): Promise<void> {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            app: {
              version: APP_VERSION,
              native: isNativeApp(),
              api: apiBaseUrl(),
              userAgent: navigator.userAgent,
            },
            clinicianSession: hasClinicianSession()
              ? 'authenticated'
              : 'anonymous',
            diagnostics,
          },
          null,
          2,
        ),
      );
      setCopied(true);
    } catch {
      setError('当前设备不允许复制，请手动截图。');
    }
  }

  if (!open) return null;

  const expiresLabel = diagnostics?.expiresAt
    ? new Date(diagnostics.expiresAt).toLocaleString('zh-CN')
    : '—';

  return (
    <div
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="panel"
        role="dialog"
        aria-modal="true"
        aria-label={token ? '开发者诊断' : '开发者身份验证'}
        style={{ width: '100%', maxWidth: 440, maxHeight: '90vh', overflow: 'auto' }}
      >
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{token ? '开发者诊断' : '开发者身份验证'}</h2>
          <button type="button" className="button ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        {!token ? (
          <div className="stack">
            <p className="muted small">
              此入口仅用于构建、接口和环境诊断。访问密钥由后端验证，不会写入
              APK；验证成功后的令牌只保存在本次应用会话中。
            </p>
            {error ? <ErrorBanner message={error} /> : null}
            <label className="field">
              <span>开发者访问密钥</span>
              <input
                className="input"
                type="password"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="由系统管理员配置"
                value={accessKey}
                onChange={(event) => setAccessKey(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="button primary block"
              disabled={busy}
              onClick={() => void verify()}
            >
              {busy ? '验证中…' : '验证开发者身份'}
            </button>
            <p className="muted small" style={{ marginBottom: 0 }}>
              连续点击登录页品牌图标 7 次可再次打开此入口。
            </p>
          </div>
        ) : (
          <div className="stack">
            {error ? <ErrorBanner message={error} /> : null}
            <div className="row-between">
              <strong style={{ color: '#0f766e' }}>开发者身份已验证</strong>
              <span className="muted small">令牌到期：{expiresLabel}</span>
            </div>
            <div className="stack">
              <div className="row-between small">
                <span className="muted">APP 版本</span>
                <strong>{APP_VERSION}</strong>
              </div>
              <div className="row-between small">
                <span className="muted">运行平台</span>
                <strong>{isNativeApp() ? 'Android 原生' : '浏览器 / PWA'}</strong>
              </div>
              <div className="row-between small">
                <span className="muted">API</span>
                <code className="small" style={{ wordBreak: 'break-all' }}>
                  {apiBaseUrl()}
                </code>
              </div>
              <div className="row-between small">
                <span className="muted">医护会话</span>
                <strong>{hasClinicianSession() ? '已登录（仅状态）' : '未登录'}</strong>
              </div>
            </div>
            {busy && !diagnostics ? (
              <p className="muted small">正在加载诊断信息…</p>
            ) : diagnostics ? (
              <div className="stack">
                <div className="row-between small">
                  <span className="muted">环境</span>
                  <strong>{diagnostics.server.environment}</strong>
                </div>
                <div className="row-between small">
                  <span className="muted">API 版本</span>
                  <strong>{diagnostics.server.version}</strong>
                </div>
                <div className="row-between small">
                  <span className="muted">Node 版本</span>
                  <strong>{diagnostics.server.node}</strong>
                </div>
                <div className="row-between small">
                  <span className="muted">租户</span>
                  <strong>{diagnostics.server.tenantId}</strong>
                </div>
                <div className="row-between small">
                  <span className="muted">机构 / 中心</span>
                  <strong>
                    {diagnostics.server.organizations} / {diagnostics.server.centers}
                  </strong>
                </div>
                <div className="row-between small">
                  <span className="muted">持久化</span>
                  <strong>{diagnostics.server.persistence}</strong>
                </div>
                <div className="row-between small">
                  <span className="muted">运行时长</span>
                  <strong>{diagnostics.server.uptimeSeconds} 秒</strong>
                </div>
              </div>
            ) : null}
            <div className="row-between">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => void refresh()}
              >
                刷新
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => void copyDiagnostics()}
              >
                {copied ? '已复制' : '复制诊断信息'}
              </button>
              <button
                type="button"
                className="button ghost"
                onClick={clearDeveloperSession}
              >
                退出开发者模式
              </button>
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              此面板不调用患者数据、管理后台或合作方接口；不会绕过医护权限。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
