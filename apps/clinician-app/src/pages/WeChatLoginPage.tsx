import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { loadLastClinicianAccount, useAuth } from '../auth/AuthContext';
import { ErrorBanner } from '../components/ui';

/**
 * WeChat H5 entry for clinicians.
 *
 * Same phone + password account as the clinician workbench. WeChat OAuth is not
 * assumed: a verified official account AppID/AppSecret and openid binding would
 * be required for one-click WeChat identity.
 */
export function WeChatLoginPage() {
  const { isAuthenticated, login, user } = useAuth();
  const [phone, setPhone] = useState(() => loadLastClinicianAccount());
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inWeChat, setInWeChat] = useState(false);

  useEffect(() => {
    setInWeChat(/MicroMessenger/i.test(navigator.userAgent));
  }, []);

  if (isAuthenticated) {
    return <Navigate to={user?.role === 'org_admin' ? '/maintenance' : '/'} replace />;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      setError('请输入 11 位医护手机号');
      return;
    }
    if (password.length < 8) {
      setError('密码至少 8 位');
      return;
    }
    setLoading(true);
    try {
      await login(phone, password);
    } catch (err) {
      const message = err instanceof Error ? err.message : '登录失败';
      setError(
        message === 'Invalid phone or password'
          ? '手机号或密码不正确。如忘记密码，请在普通登录页使用重置码。'
          : message,
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-panel" style={{ borderTop: '5px solid #07c160' }}>
        <div className="brand login-brand">
          <span className="brand-mark" aria-hidden="true">
            <img src="/brand-logo.png" alt="" />
          </span>
          <div>
            <strong>顺心健康</strong>
            <span>医护工作台 · 微信 H5</span>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              background: '#07c160',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 700,
            }}
          >
            微
          </span>
          <div>
            <h1 style={{ margin: 0, fontSize: 22 }}>微信 H5 登录</h1>
            <p className="muted small" style={{ margin: '2px 0 0' }}>
              医护工作台，无需安装 App
            </p>
          </div>
        </div>

        <p className="muted small">
          处理预警、查看患者 360、记录随访处置。请使用医护手机号和密码登录。
        </p>

        <div
          className={`banner ${inWeChat ? 'success' : ''}`}
          style={{ marginBottom: 12 }}
        >
          {inWeChat
            ? '已检测到微信环境，可以直接登录。'
            : '建议在微信中打开本页；也可以继续在浏览器中登录。'}
        </div>

        {error ? <ErrorBanner message={error} /> : null}

        <form onSubmit={submit}>
          <label className="field">
            <span>医护手机号</span>
            <input
              className="input"
              inputMode="numeric"
              maxLength={11}
              autoComplete="username"
              value={phone}
              onChange={(event) =>
                setPhone(event.target.value.replace(/\D/g, '').slice(0, 11))
              }
              placeholder="请输入医护手机号"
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
            {loading ? '登录中…' : '微信 H5 登录'}
          </button>
        </form>

        <div style={{ display: 'grid', gap: 8, marginTop: 12, textAlign: 'center' }}>
          <Link to="/login" className="small">
            使用 App / 普通网页登录
          </Link>
          <Link to="/login" className="small muted">
            忘记密码？前往普通登录页使用重置码
          </Link>
        </div>

        <p className="muted tiny" style={{ marginTop: 14 }}>
          当前为微信内 H5 登录页，不获取微信头像、昵称或手机号。医护账号由平台管理员开通。
        </p>
      </div>
      <footer className="login-copyright">
        <span>© 2026 顺心健康 版权所有</span>
        <span>慢病管理系统基于浙江大学CN112397173 A专利架构进行研发</span>
      </footer>
    </div>
  );
}
