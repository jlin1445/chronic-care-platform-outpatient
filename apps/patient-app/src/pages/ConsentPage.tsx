import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Modal } from '../components/ui';

export function ConsentPage() {
  const navigate = useNavigate();
  const [care, setCare] = useState(false);
  const [share, setShare] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);

  async function submit() {
    if (saving) return;
    if (!care || !share) {
      setError('请先阅读并勾选两项同意');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.post('/me/consents', {
        purpose: 'care',
        version: 'v1-draft',
        scope: {
          data: ['health'],
          recipients: ['care-team'],
          sharing: true,
        },
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '同意保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppFrame title="知情同意" showNav={false}>
      <div className="card">
        <h2 className="card-title">开始管理前，请先确认</h2>
        <p className="card-subtitle">
          慢病管理需要记录血压、血糖等健康信息。这些属于敏感个人信息，只有在您知情、自愿的前提下才会采集和使用。
        </p>
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      <div className="card">
        <label className="check-row">
          <input
            type="checkbox"
            checked={care}
            onChange={(event) => {
              setCare(event.target.checked);
              setError('');
            }}
          />
          <span>
            <strong>我同意接受慢病健康管理</strong>
            <span className="muted small">
              用于记录、趋势、风险提示、随访提醒和医护协同；不替代医生诊断和处方。
            </span>
          </span>
        </label>

        <label className="check-row">
          <input
            type="checkbox"
            checked={share}
            onChange={(event) => {
              setShare(event.target.checked);
              setError('');
            }}
          />
          <span>
            <strong>我同意向当前医护团队共享健康数据</strong>
            <span className="muted small">
              仅限为您提供管理服务的医护团队；跨机构共享需另行授权或转诊。
            </span>
          </span>
        </label>
      </div>

      <div className="card">
        <h2 className="card-title">您可以随时</h2>
        <p className="card-subtitle">
          查看同意记录、联系医护撤回授权、申请导出或更正数据。法定病历按法规留存。
        </p>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => setPrivacyOpen(true)}>
          查看隐私与数据使用说明
        </button>
      </div>

      <button className="btn btn-block" type="button" onClick={submit} disabled={saving}>
        {saving ? '保存中…' : '同意并开始'}
      </button>

      <Modal open={privacyOpen} title="隐私与数据使用说明" onClose={() => setPrivacyOpen(false)}>
        <p className="muted">
          我们仅收集与慢病管理相关的健康信息，用于记录、风险提示、医护协同和必要的质量控制。未经您授权，不用于营销或对外提供。
        </p>
        <p className="muted">
          您可以联系医护撤回授权；法定病历按法规留存。请仅录入本人健康信息，并妥善保管账号。
        </p>
        <button type="button" className="btn btn-block" onClick={() => setPrivacyOpen(false)}>
          我知道了
        </button>
      </Modal>
    </AppFrame>
  );
}
