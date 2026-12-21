import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { loadLastClinicianAccount, useAuth } from '../auth/AuthContext';
import { ErrorBanner } from '../components/ui';
import { DeveloperGate } from '../components/DeveloperGate';

type Mode = 'login' | 'reset';

export function LoginPage() {
  const { isAuthenticated, login, user } = useAuth();
  const location = useLocation();
  const notice = (location.state as { message?: string } | null)?.message;
  const [phone, setPhone] = useState(() => loadLastClinicianAccount());
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<Mode>('login');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const [resetting, setResetting] = useState(false);
  const [developerOpen, setDeveloperOpen] = useState(false);
  const developerTaps = useRef(0);
  const developerTapTimer = useRef<number | undefined>(undefined);

  if (isAuthenticated) {
    return (
      <Navigate to={user?.role === 'org_admin' ? '/maintenance' : '/'} replace />
    );
  }

  function tapDeveloperMark(): void {
    developerTaps.current += 1;
    window.clearTimeout(developerTapTimer.current);
    developerTapTimer.current = window.setTimeout(() => {
      developerTaps.current = 0;
    }, 3000);
    if (developerTaps.current >= 7) {
      developerTaps.current = 0;
      window.clearTimeout(developerTapTimer.current);
      setDeveloperOpen(true);
    }
  }

  function switchMode(next: Mode): void {
    setMode(next);
    setError('');
    setResetError('');
    setResetNotice('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(phone, password);
    } catch (err) {
      const message = err instanceof Error ? err.message : '登录失败';
      setError(
        message === 'Invalid phone or password'
          ? '手机号或密码不正确。如忘记密码，可点“忘记密码”使用管理员生成的重置码。'
          : message,
      );
    } finally {
      setLoading(false);
    }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    setResetError('');
    setResetNotice('');
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      setResetError('请输入 11 位医护手机号');
      return;
    }
    if (resetCode.trim().length !== 8) {
      setResetError('请输入 8 位重置码');
      return;
    }
    if (newPassword.length < 8) {
      setResetError('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('两次输入的密码不一致');
      return;
    }
    setResetting(true);
    try {
      await api.login('/auth/staff/reset-password', {
        phone,
        code: resetCode.trim(),
        newPassword,
      });
      setResetNotice('密码已重置，请用新密码登录。');
      setMode('login');
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : '重置失败');
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-panel">
        <div className="brand login-brand" onClick={tapDeveloperMark}>
          <span
            className="brand-mark"
            aria-hidden="true"
            onClick={tapDeveloperMark}
          >
            <img src="/brand-logo.png" alt="" />
          </span>
          <div>
            <strong>顺心健康</strong>
            <span>医护工作台</span>
          </div>
        </div>

        <h1>{mode === 'login' ? '登录工作台' : '重置医护密码'}</h1>
        <p className="muted">
          {mode === 'login'
            ? '处理 S0/S1 预警、查看患者 360、记录随访处置。'
            : '重置码由平台管理员在管理后台生成，30 分钟内有效。'}
        </p>

        {notice ? <div className="banner success">{notice}</div> : null}
        {resetNotice ? <div className="banner success">{resetNotice}</div> : null}
        {error ? <ErrorBanner message={error} /> : null}
        {resetError ? <ErrorBanner message={resetError} /> : null}

        {mode === 'login' ? (
          <form onSubmit={submit}>
            <label className="field">
              <span>手机号</span>
              <input
                className="input"
                inputMode="numeric"
                maxLength={11}
                autoComplete="username"
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/\D/g, ''))}
                placeholder="医护手机号"
              />
            </label>
            <label className="field">
              <span>密码</span>
              <input
                className="input"
                type="password"
                maxLength={64}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="请输入密码"
              />
            </label>
            <button className="button primary block" type="submit" disabled={loading}>
              {loading ? '登录中…' : '登录'}
            </button>
            <button
              type="button"
              className="button ghost block"
              style={{ marginTop: 8 }}
              onClick={() => switchMode('reset')}
            >
              忘记密码
            </button>
            <button
              type="button"
              className="button ghost block"
              style={{ marginTop: 8, borderColor: '#07c160', color: '#047857' }}
              onClick={() => {
                window.location.hash = '';
                window.location.href = `${import.meta.env.BASE_URL}wechat-login`;
              }}
            >
              微信 H5 登录
            </button>
          </form>
        ) : (
          <form onSubmit={submitReset}>
            <label className="field">
              <span>手机号</span>
              <input
                className="input"
                inputMode="numeric"
                maxLength={11}
                autoComplete="username"
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/\D/g, ''))}
                placeholder="医护手机号"
              />
            </label>
            <label className="field">
              <span>重置码</span>
              <input
                className="input"
                inputMode="numeric"
                maxLength={8}
                value={resetCode}
                onChange={(event) =>
                  setResetCode(event.target.value.replace(/\D/g, ''))
                }
                placeholder="管理员生成的 8 位重置码"
              />
            </label>
            <label className="field">
              <span>新密码</span>
              <input
                className="input"
                type="password"
                maxLength={64}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="至少 8 位"
              />
            </label>
            <label className="field">
              <span>确认新密码</span>
              <input
                className="input"
                type="password"
                maxLength={64}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="再次输入新密码"
              />
            </label>
            <button
              className="button primary block"
              type="submit"
              disabled={resetting}
            >
              {resetting ? '重置中…' : '重置密码'}
            </button>
            <button
              type="button"
              className="button ghost block"
              style={{ marginTop: 8 }}
              onClick={() => switchMode('login')}
            >
              返回登录
            </button>
          </form>
        )}

        <p className="muted small">
          账号由平台管理员在管理后台创建；忘记密码可让管理员生成重置码，或用管理员设置的新密码登录。
        </p>
      </div>
      <footer className="login-copyright">
        <span>© 2026 顺心健康 版权所有</span>
        <span>慢病管理系统基于浙江大学CN112397173 A专利架构进行研发</span>
      </footer>

      <DeveloperGate
        open={developerOpen}
        onClose={() => setDeveloperOpen(false)}
      />
    </div>
  );
}
