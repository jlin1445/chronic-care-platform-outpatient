import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { AccountProfile } from '../api/types';
import { formatDateTime } from '../core/format';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { AppUpdateCard } from '../components/AppUpdateCard';
import { ErrorBanner } from '../components/ui';

const ORG_TYPE_LABELS: Record<string, string> = {
  health_authority: '卫生行政',
  network: '医疗集团',
  hospital: '医院',
  primary_care: '社区卫生服务中心',
  site: '社区卫生服务站',
  department: '科室',
};

const ORG_LEVEL_LABELS: Record<string, string> = {
  city_health: '市级',
  district_health: '区级',
  tertiary: '三级',
  secondary: '二级',
  primary: '一级',
};

export function AccountPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<AccountProfile | null>(null);

  useEffect(() => {
    void api
      .get<AccountProfile>('/account/profile')
      .then((value) => setProfile(value))
      .catch(() => setProfile(null));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (newPassword.length < 8) {
      setError('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.post('/account/password', {
        currentPassword,
        newPassword,
      });
      logout();
      navigate('/login', {
        replace: true,
        state: { message: '密码已修改，请重新登录。' },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改密码失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Layout title="账号安全">
      {profile ? (
        <div className="panel account-profile-panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">账号信息</span>
              <h2>当前登录账号</h2>
              <p className="muted">{profile.name} · {profile.phone}</p>
            </div>
          </div>
          <dl className="account-profile-grid">
            <div><dt>所属工作单位</dt><dd>{profile.organization?.name ?? '未绑定'}</dd></div>
            <div><dt>机构类型</dt><dd>{profile.organization?.type ? ORG_TYPE_LABELS[profile.organization.type] ?? profile.organization.type : '—'}</dd></div>
            <div><dt>机构等级</dt><dd>{profile.organization?.level ? ORG_LEVEL_LABELS[profile.organization.level] ?? profile.organization.level : '—'}</dd></div>
            <div><dt>机构地址</dt><dd>{profile.organization?.address ?? '—'}</dd></div>
            <div><dt>机构电话</dt><dd>{profile.organization?.phone ?? '—'}</dd></div>
            <div><dt>最近登录</dt><dd>{formatDateTime(profile.lastLoginAt)}</dd></div>
            <div><dt>近 30 天登录</dt><dd>{profile.recentLoginCount ?? 0} 次</dd></div>
          </dl>
        </div>
      ) : null}
      <div className="panel" style={{ maxWidth: 520 }}>
        <div className="panel-head">
          <div>
            <h2>修改登录密码</h2>
            <p className="muted">
              修改后当前登录仍有效，下次登录使用新密码。
            </p>
          </div>
        </div>

        {error ? <ErrorBanner message={error} /> : null}
        {success ? <div className="banner success">{success}</div> : null}

        <form onSubmit={submit}>
          <label className="field">
            <span>当前密码</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              maxLength={64}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>新密码</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={64}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="至少 8 位"
              required
            />
          </label>
          <label className="field">
            <span>确认新密码</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={64}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </label>
          <button className="button primary block" type="submit" disabled={saving}>
            {saving ? '保存中…' : '修改密码'}
          </button>
        </form>

        <div style={{ marginTop: 24, borderTop: '1px solid #e2e8f0', paddingTop: 18 }}>
          <h3 style={{ margin: '0 0 6px' }}>退出所有设备</h3>
          <p className="muted small">
            撤销当前账号的全部登录会话，包括其他手机和电脑。
          </p>
          <button
            className="button secondary block"
            type="button"
            onClick={async () => {
              try {
                await api.post('/account/logout-all', {});
              } finally {
                logout();
                navigate('/login', { replace: true });
              }
            }}
          >
            退出所有设备
          </button>
        </div>

        <AppUpdateCard />
      </div>
    </Layout>
  );
}
