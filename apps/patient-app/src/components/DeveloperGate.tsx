import { useEffect, useState } from 'react';
import { apiBaseUrl } from '../api/client';
import { APP_VERSION } from '../pwa';
import { isNativeApp } from '../core/fileDelivery';
import { loadSession } from '../core/storage';
import { ErrorBanner, Modal } from './ui';

const TOKEN_KEY = 'cc.developer.token.v1';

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
      // sessionStorage can be unavailable; the in-memory token is cleared below.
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
    let cancelled = false;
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
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '诊断信息加载失败');
          clearDeveloperSession();
        }
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
    // loadDiagnostics is intentionally scoped to this open cycle.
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
        // The token still works for this mounted panel.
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

  async function refreshDiagnostics(): Promise<void> {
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
    const payload = {
      app: {
        version: APP_VERSION,
        native: isNativeApp(),
        api: apiBaseUrl(),
        userAgent: navigator.userAgent,
      },
      patientSession: loadSession() ? 'authenticated' : 'anonymous',
      diagnostics,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
    } catch {
      setError('当前设备不允许复制，请手动截图。');
    }
  }

  const sessionState = loadSession() ? '已登录（仅状态，不展示患者信息）' : '未登录';
  const expiresLabel = diagnostics?.expiresAt
    ? new Date(diagnostics.expiresAt).toLocaleString('zh-CN')
    : '—';

  return (
    <Modal
      open={open}
      title={token ? '开发者诊断' : '开发者身份验证'}
      onClose={onClose}
      wide
    >
      {!token ? (
        <div className="stack-sm">
          <p className="muted small">
            此入口仅用于构建、接口和环境诊断。访问密钥由后端验证，不会写入
            APK；验证成功后的令牌只保存在本次应用会话中。
          </p>
          {error ? <ErrorBanner message={error} /> : null}
          <div className="field">
            <label className="label" htmlFor="developer-access-key">
              开发者访问密钥
            </label>
            <input
              id="developer-access-key"
              className="input"
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="由系统管理员配置"
              value={accessKey}
              onChange={(event) => setAccessKey(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-block"
            disabled={busy}
            onClick={() => void verify()}
          >
            {busy ? '验证中…' : '验证开发者身份'}
          </button>
          <p className="muted tiny" style={{ marginBottom: 0 }}>
            连续点击登录页品牌图标 7 次可再次打开此入口。
          </p>
        </div>
      ) : (
        <div className="stack-sm">
          {error ? <ErrorBanner message={error} /> : null}
          <div className="row-between">
            <span className="badge badge-success">开发者身份已验证</span>
            <span className="muted tiny">
              令牌到期：{expiresLabel}
            </span>
          </div>
          <div className="card" style={{ boxShadow: 'none', margin: 0 }}>
            <h3 className="card-title">运行环境</h3>
            <div className="stack-sm">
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
                <code className="tiny" style={{ wordBreak: 'break-all' }}>
                  {apiBaseUrl()}
                </code>
              </div>
              <div className="row-between small">
                <span className="muted">患者会话</span>
                <strong>{sessionState}</strong>
              </div>
            </div>
          </div>
          {busy && !diagnostics ? (
            <p className="muted small">正在加载诊断信息…</p>
          ) : diagnostics ? (
            <div className="card" style={{ boxShadow: 'none', margin: 0 }}>
              <h3 className="card-title">服务端</h3>
              <div className="stack-sm">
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
            </div>
          ) : null}
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void refreshDiagnostics()}
            >
              刷新
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void copyDiagnostics()}
            >
              {copied ? '已复制' : '复制诊断信息'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={clearDeveloperSession}
            >
              退出开发者模式
            </button>
          </div>
          <p className="muted tiny" style={{ marginBottom: 0 }}>
            此面板不调用患者数据、管理后台或合作方接口；不会绕过患者权限。
          </p>
        </div>
      )}
    </Modal>
  );
}
