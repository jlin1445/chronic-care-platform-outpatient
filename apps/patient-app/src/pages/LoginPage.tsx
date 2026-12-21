import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner } from '../components/ui';
import { DeveloperGate } from '../components/DeveloperGate';
import { isPhone, isPhoneOrIdNumber } from '../core/validation';
import { loadLastAccount } from '../core/storage';

type Mode = 'password' | 'reset';

export function LoginPage() {
  const {
    isAuthenticated,
    loginPassword,
    requestPasswordReset,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as { message?: string } | null)?.message;
  const [mode, setMode] = useState<Mode>('password');

  const [phone, setPhone] = useState(() => loadLastAccount());
  const [password, setPassword] = useState('');
  const [developerOpen, setDeveloperOpen] = useState(false);
  const developerTaps = useRef(0);
  const developerTapTimer = useRef<number | undefined>(undefined);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');

  useEffect(() => {
    if (isAuthenticated) navigate('/', { replace: true });
  }, [isAuthenticated, navigate]);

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

  function changeMode(next: Mode) {
    setMode(next);
    setError('');
    setResetError('');
    setResetSuccess('');
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (!isPhoneOrIdNumber(phone)) {
      setError('请输入 11 位手机号或有效身份证号');
      return;
    }
    if (password.length < 8) {
      setError('密码至少 8 位');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await loginPassword(phone, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请重试');
    } finally {
      setLoading(false);
    }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    if (!isPhone(phone)) {
      setResetError('请输入 11 位中国大陆手机号');
      return;
    }
    setResetting(true);
    setResetError('');
    try {
      await requestPasswordReset(phone);
      setResetSuccess(
        '重置申请已提交。管理员确认后，您的登录密码将重置为 12345678。',
      );
    } catch (err) {
      setResetError(err instanceof Error ? err.message : '提交失败，请稍后重试');
    } finally {
      setResetting(false);
    }
  }

  return (
    <AppFrame title="登录" showNav={false}>
      <div className="login-hero">
        <div
          className="login-mark"
          aria-hidden="true"
          onClick={tapDeveloperMark}
        >
          <img src="/brand-logo.png" alt="" />
        </div>
        <div>
          <h2 className="login-title">顺心健康 · 健康管家</h2>
          <p className="login-subtitle">记录、反馈、趋势，一步一步来</p>
        </div>
      </div>

      <div className="login-tabs">
        <button
          type="button"
          className={`login-tab ${mode === 'password' ? 'active' : ''}`}
          onClick={() => changeMode('password')}
        >
          密码登录
        </button>
        <button
          type="button"
          className={`login-tab ${mode === 'reset' ? 'active' : ''}`}
          onClick={() => changeMode('reset')}
        >
          重置密码
        </button>
      </div>

      {notice ? <div className="alert success">{notice}</div> : null}
      {resetSuccess ? <div className="alert success">{resetSuccess}</div> : null}

      {mode === 'password' ? (
        <form className="card" onSubmit={submitPassword}>
          <h2 className="card-title">手机号 / 身份证号登录</h2>
          <p className="card-subtitle">
            首次使用请使用预开户手机号和默认密码 12345678 登录；忘记密码请提交重置申请。
          </p>
          {error ? <ErrorBanner message={error} /> : null}
          <div className="field" style={{ marginTop: 14 }}>
            <label className="label" htmlFor="phone">
              手机号 / 身份证号
            </label>
            <input
              id="phone"
              className="input"
              inputMode="text"
              autoComplete="username"
              maxLength={18}
              placeholder="请输入手机号或身份证号"
              value={phone}
              onChange={(event) =>
                setPhone(
                  event.target.value
                    .replace(/[^0-9Xx]/g, '')
                    .toUpperCase()
                    .slice(0, 18),
                )
              }
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="password">
              密码
            </label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              maxLength={64}
              placeholder="请输入密码"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <button className="btn btn-block" type="submit" disabled={loading}>
            {loading ? '登录中…' : '登录'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => changeMode('reset')}
          >
            忘记密码，申请重置
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            style={{ borderColor: '#07c160', color: '#047857' }}
            onClick={() => navigate('/wechat-login')}
          >
            微信 H5 登录
          </button>
        </form>
      ) : null}

      {mode === 'reset' ? (
        <form className="card" onSubmit={submitReset}>
          <h2 className="card-title">申请重置密码</h2>
          <p className="card-subtitle">
            提交后由后台管理员确认。管理员确认后，登录密码重置为 12345678。
          </p>
          {resetError ? <ErrorBanner message={resetError} /> : null}
          <div className="field" style={{ marginTop: 14 }}>
            <label className="label" htmlFor="reset-phone">
              手机号
            </label>
            <input
              id="reset-phone"
              className="input"
              inputMode="numeric"
              maxLength={11}
              placeholder="请输入预开户手机号"
              value={phone}
              onChange={(event) =>
                setPhone(event.target.value.replace(/\D/g, ''))
              }
            />
          </div>
          <button
            className="btn btn-secondary btn-block"
            type="submit"
            disabled={resetting}
          >
            {resetting ? '提交中…' : '提交重置申请'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => changeMode('password')}
          >
            返回密码登录
          </button>
        </form>
      ) : null}

      <p className="footer-note">
        登录即表示您已阅读隐私说明。健康数据仅在您同意后采集；您可随时联系医护撤回授权。
      </p>

      <DeveloperGate
        open={developerOpen}
        onClose={() => setDeveloperOpen(false)}
      />
    </AppFrame>
  );
}
