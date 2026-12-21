import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner } from '../components/ui';
import { isPhone } from '../core/validation';
import { loadLastAccount } from '../core/storage';

/**
 * WeChat H5 login.
 *
 * This is an H5 page designed for the WeChat in-app browser. It uses the same
 * phone + password account as the app and normal web login. WeChat OAuth
 * (snsapi_base / snsapi_userinfo) is intentionally not assumed here: it needs a
 * verified official account AppID/AppSecret and an openid binding flow.
 */
export function WeChatLoginPage() {
  const { isAuthenticated, loginPassword } = useAuth();
  const navigate = useNavigate();
  const [phone, setPhone] = useState(() => loadLastAccount());
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inWeChat, setInWeChat] = useState(false);

  useEffect(() => {
    setInWeChat(/MicroMessenger/i.test(navigator.userAgent));
  }, []);

  useEffect(() => {
    if (isAuthenticated) navigate('/', { replace: true });
  }, [isAuthenticated, navigate]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!isPhone(phone)) {
      setError('请输入 11 位手机号');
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

  return (
    <AppFrame title="微信 H5 登录" showNav={false}>
      <section
        className="card"
        style={{
          marginTop: 12,
          borderTop: '5px solid #07c160',
          background: 'linear-gradient(180deg, #f0fdf4 0%, #ffffff 34%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            aria-hidden="true"
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              background: '#07c160',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontSize: 22,
              fontWeight: 700,
            }}
          >
            微
          </div>
          <div>
            <h2 className="card-title" style={{ margin: 0 }}>
              顺心健康 · 微信健康管家
            </h2>
            <p className="muted small" style={{ margin: '3px 0 0' }}>
              微信内直接登录，无需下载 App
            </p>
          </div>
        </div>

        <div
          className={`alert ${inWeChat ? 'success' : 'alert-info'}`}
          style={{ marginTop: 16 }}
        >
          {inWeChat
            ? '已检测到微信环境。使用手机号和密码登录即可。'
            : '建议在微信中打开本页；也可以继续在浏览器中登录。'}
        </div>

        {error ? <ErrorBanner message={error} /> : null}

        <form onSubmit={submit} style={{ marginTop: 12 }}>
          <div className="field">
            <label className="label" htmlFor="wechat-phone">
              手机号
            </label>
            <input
              id="wechat-phone"
              className="input"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={11}
              placeholder="请输入预约登记的手机号"
              value={phone}
              onChange={(event) =>
                setPhone(event.target.value.replace(/\D/g, '').slice(0, 11))
              }
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="wechat-password">
              登录密码
            </label>
            <input
              id="wechat-password"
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
            {loading ? '登录中…' : '微信 H5 登录'}
          </button>
        </form>

        <div
          style={{
            display: 'grid',
            gap: 8,
            marginTop: 12,
            textAlign: 'center',
          }}
        >
          <Link to="/login" className="small">
            使用 App / 普通网页登录
          </Link>
          <Link to="/login" className="small muted">
            忘记密码？前往申请重置密码
          </Link>
        </div>
      </section>

      <section className="card" style={{ marginTop: 12 }}>
        <h3 className="card-title" style={{ fontSize: 16 }}>
          使用说明
        </h3>
        <p className="muted small" style={{ margin: 0, lineHeight: 1.8 }}>
          1. 在微信聊天中打开链接，或从公众号菜单进入。
          <br />
          2. 输入手机号和密码登录。
          <br />
          3. iPhone、Android、HarmonyOS 均可直接使用，无需安装 App。
          <br />
          4. 首次使用请直接使用预开户手机号和默认密码 12345678 登录。
        </p>
      </section>

      <p className="muted tiny" style={{ textAlign: 'center', marginTop: 12 }}>
        当前为微信内 H5 登录页，不获取微信头像、昵称或手机号。
      </p>
    </AppFrame>
  );
}
