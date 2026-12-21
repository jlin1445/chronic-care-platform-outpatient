import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LastResult } from '../api/types';
import { AppFrame } from '../components/AppFrame';
import { Icon } from '../components/Icon';
import { formatDateTime } from '../core/format';
import { loadLastResult } from '../core/storage';

export function ResultPage() {
  const navigate = useNavigate();
  const result = loadLastResult<LastResult>();

  useEffect(() => {
    if (!result) navigate('/', { replace: true });
  }, [navigate, result]);

  if (!result) return null;

  const evaluation = result.response?.evaluation ?? result.local;
  const severity = evaluation.severity;
  const isS0 = severity === 'S0';
  const isS1 = severity === 'S1';
  const isS2 = severity === 'S2';
  const alertId = result.response?.alert?.id;
  const hasTarget = Boolean(evaluation.target);

  return (
    <AppFrame title="记录结果" showNav={false}>
      {result.offline ? (
        <div className="alert alert-warning" role="status" style={{ marginBottom: 14 }}>
          这条记录已离线保存，联网后自动同步。若为急症，请立即拨打 120，不要等待同步。
        </div>
      ) : null}

      {isS0 ? (
        <section className="emergency" role="alert">
          <h2>请立即拨打 120</h2>
          <p>{evaluation.message}</p>
          <a className="tel-button" href="tel:120">
            <Icon name="phone" size={22} /> 拨打 120
          </a>
          <p className="small" style={{ marginTop: 12, marginBottom: 0 }}>
            不要等待 App 回复；不要自行加药；不要自行驾车。让家人陪同并带上用药清单。
          </p>
        </section>
      ) : (
        <section className="card">
          <div className="row-between">
            <h2 className="card-title">
              {isS1 ? '今天建议联系医护' : isS2 ? '建议和医护确认' : '记下了，辛苦了'}
            </h2>
            <span className={`badge ${isS1 || isS2 ? 'badge-warning' : 'badge-success'}`}>
              {isS1 ? '需当日关注' : isS2 ? '随访提示' : '已记录'}
            </span>
          </div>
          <p style={{ margin: '8px 0 10px' }}>{evaluation.message}</p>
          {!isS1 && !isS2 ? (
            <p className="muted small" style={{ marginTop: 0 }}>
              这条记录已经保存，不需要重复提交。今天按自己的节奏来就好。
            </p>
          ) : null}
          {evaluation.ruleId ? (
            <p className="muted tiny" style={{ margin: 0 }}>
              规则 {evaluation.ruleId} · {formatDateTime(result.createdAt)}
            </p>
          ) : null}
        </section>
      )}

      {isS0 ? (
        <div className="card" style={{ marginTop: 14 }}>
          <h2 className="card-title">在等待急救时</h2>
          <p className="muted small" style={{ marginBottom: 0 }}>
            保持安静，不要自行加药；如意识不清、无法吞咽，不要强行喂食或灌水。
          </p>
        </div>
      ) : null}

      {alertId ? (
        <div className="card" style={{ marginTop: 14 }}>
          <h2 className="card-title">
            {isS2 ? '医护端已生成随访提示' : '医护端已生成预警'}
          </h2>
          <p className="muted small">预警编号：{alertId}</p>
          <p className="muted small" style={{ marginBottom: 0 }}>
            医护会在工作台看到；S0 请同时拨打 120，平台不能替代急救。
          </p>
        </div>
      ) : null}

      {hasTarget ? (
        <div className="card" style={{ marginTop: 14 }}>
          <h2 className="card-title">本次参考目标</h2>
          <p className="muted small" style={{ marginBottom: 0 }}>
            血压目标 {evaluation.target?.systolic}/{evaluation.target?.diastolic} mmHg；具体目标以您的医护团队为准。
          </p>
        </div>
      ) : null}

      <div className="stack" style={{ marginTop: 18 }}>
        <button type="button" className="btn btn-block" onClick={() => navigate('/')}>
          返回首页
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => navigate('/trends')}>
          查看趋势
        </button>
      </div>

      <p className="footer-note">
        本反馈用于健康管理，不构成诊断或处方。如症状加重，请及时就医。
      </p>
    </AppFrame>
  );
}
