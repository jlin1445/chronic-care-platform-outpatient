import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

type Domain = {
  goal?: string;
  actions?: string;
  frequency?: string;
  intensity?: string;
  duration?: string;
  stopSigns?: string;
};
type Suggestion = {
  id: string;
  title: string;
  content: {
    goal?: string;
    advice?: string;
    precautions?: string;
    domains?: Record<string, Domain>;
    reviewAt?: string;
    screeningRisk?: { overall?: string };
  };
  reviewerName?: string;
  reviewNote?: string;
  signedAt?: string;
};

const DOMAIN_META: Array<[string, string]> = [
  ['diet', '饮食'],
  ['exercise', '运动'],
  ['sleep', '睡眠'],
  ['psych', '心理'],
];

export function LifestylePrescriptionPage() {
  const navigate = useNavigate();
  const [item, setItem] = useState<Suggestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkins, setCheckins] = useState<Record<string, { done?: boolean; recordedAt?: string }>>({});
  const [checkinSaving, setCheckinSaving] = useState('');
  const [adherence, setAdherence] = useState<{
    completionRate: number;
    recordedDays: number;
    doneDays: number;
    domains: Record<string, { rate: number; doneDays: number; recordedDays: number }>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<Suggestion[]>('/me/partner-suggestions')
      .then(async (items) => {
        if (!active) return;
        const prescription = items.find((row) => row.content?.domains) ?? null;
        setItem(prescription);
        if (prescription) {
          const result = await api.get<{
            latest: Record<string, { done?: boolean; recordedAt?: string }>;
          }>(`/me/lifestyle-prescriptions/${prescription.id}/checkins`);
          if (active) setCheckins(result.latest ?? {});
          const adherenceResult = await api.get<{
            completionRate: number;
            recordedDays: number;
            doneDays: number;
            domains: Record<string, { rate: number; doneDays: number; recordedDays: number }>;
          }>(`/me/lifestyle-prescriptions/${prescription.id}/adherence`);
          if (active) setAdherence(adherenceResult);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '处方加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitCheckin(domain: string, done: boolean) {
    if (!item) return;
    setCheckinSaving(domain);
    try {
      await api.post(`/me/lifestyle-prescriptions/${item.id}/checkins`, {
        domain,
        done,
      });
      const result = await api.get<{
        latest: Record<string, { done?: boolean; recordedAt?: string }>;
      }>(`/me/lifestyle-prescriptions/${item.id}/checkins`);
      setCheckins(result.latest ?? {});
      const adherenceResult = await api.get<{
        completionRate: number;
        recordedDays: number;
        doneDays: number;
        domains: Record<string, { rate: number; doneDays: number; recordedDays: number }>;
      }>(`/me/lifestyle-prescriptions/${item.id}/adherence`);
      setAdherence(adherenceResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : '记录失败');
    } finally {
      setCheckinSaving('');
    }
  }

  return (
    <AppFrame title="我的生活方式处方">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {!loading && !error && !item ? (
        <section className="card">
          <p className="muted small">
            当前还没有医护确认的生活方式处方。合作方提交后，需要医护审核签名才会显示。
          </p>
          <button className="btn btn-ghost" type="button" onClick={() => navigate('/')}>
            返回首页
          </button>
        </section>
      ) : null}
      {item ? (
        <div className="stack">
          <section className="card">
            <div className="row-between">
              <div>
                <h2 className="card-title">{item.title || '生活方式处方'}</h2>
                <p className="muted small" style={{ margin: 0 }}>
                  医护 {item.reviewerName ?? ''} 已审核
                  {item.signedAt ? ` · ${formatDateTime(item.signedAt)}` : ''}
                </p>
              </div>
              <span className="badge badge-success">医护已签名</span>
            </div>
            {item.content.reviewAt ? (
              <p className="small">
                <strong>复评日期：</strong>
                {item.content.reviewAt}
              </p>
            ) : null}
            {item.content.precautions ? (
              <p className="small">
                <strong>注意事项：</strong>
                {item.content.precautions}
              </p>
            ) : null}
          </section>

          {adherence ? (
            <section className="card">
              <div className="row-between">
                <h2 className="card-title">近 28 天执行情况</h2>
                <span className="badge badge-info">
                  完成率 {adherence.completionRate}%
                </span>
              </div>
              <p className="muted small">
                记录 {adherence.recordedDays} 天 · 完成 {adherence.doneDays} 天
              </p>
              <div className="stack">
                {DOMAIN_META.map(([key, label]) => {
                  const itemRate = adherence.domains[key];
                  if (!itemRate) return null;
                  return (
                    <div key={key}>
                      <div className="row-between small">
                        <span>{label}</span>
                        <span>
                          {itemRate.doneDays}/{itemRate.recordedDays} 天 · {itemRate.rate}%
                        </span>
                      </div>
                      <div
                        style={{
                          height: 6,
                          background: '#e2e8f0',
                          borderRadius: 999,
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, itemRate.rate)}%`,
                            height: '100%',
                            background: '#0f766e',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {DOMAIN_META.map(([key, label]) => {
            const domain = item.content.domains?.[key];
            if (!domain?.goal && !domain?.actions) return null;
            return (
              <section className="card" key={key}>
                <h2 className="card-title">{label}</h2>
                {domain.goal ? (
                  <p className="small">
                    <strong>目标：</strong>
                    {domain.goal}
                  </p>
                ) : null}
                {domain.actions ? (
                  <p className="small" style={{ whiteSpace: 'pre-wrap' }}>
                    <strong>怎么做：</strong>
                    {domain.actions}
                  </p>
                ) : null}
                {key === 'exercise' &&
                (domain.frequency ||
                  domain.intensity ||
                  domain.duration ||
                  domain.stopSigns) ? (
                  <div className="small">
                    {domain.frequency ? (
                      <p style={{ margin: '4px 0' }}>
                        <strong>频率：</strong>
                        {domain.frequency}
                      </p>
                    ) : null}
                    {domain.intensity ? (
                      <p style={{ margin: '4px 0' }}>
                        <strong>强度：</strong>
                        {{
                          low: '低强度',
                          moderate: '中等强度',
                          high: '高强度',
                        }[domain.intensity] ?? domain.intensity}
                      </p>
                    ) : null}
                    {domain.duration ? (
                      <p style={{ margin: '4px 0' }}>
                        <strong>每次时长：</strong>
                        {domain.duration}
                      </p>
                    ) : null}
                    {domain.stopSigns ? (
                      <p style={{ margin: '4px 0' }}>
                        <strong>停止指征：</strong>
                        {domain.stopSigns}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className="row-between" style={{ marginTop: 8 }}>
                  <span className="muted tiny">
                    {checkins[key]?.recordedAt
                      ? `最近记录：${formatDateTime(checkins[key].recordedAt!)} · ${
                          checkins[key].done ? '已完成' : '未完成'
                        }`
                      : '今天还没有记录'}
                  </span>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-primary small-button"
                      disabled={checkinSaving === key}
                      onClick={() => void submitCheckin(key, true)}
                    >
                      今天已完成
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost small-button"
                      disabled={checkinSaving === key}
                      onClick={() => void submitCheckin(key, false)}
                    >
                      今天未完成
                    </button>
                  </div>
                </div>
              </section>
            );
          })}

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => navigate('/lifestyle')}
          >
            记录今天执行情况
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => navigate('/diet-plan')}
          >
            查看详细膳食处方
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/')}>
            返回首页
          </button>
        </div>
      ) : null}
    </AppFrame>
  );
}
