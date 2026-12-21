import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';

interface LifestyleAction {
  domain: string;
  action: string;
  target: string;
}
interface HealthActions {
  headline: string;
  focus: string[];
  assess: string[];
  lifestyle: LifestyleAction[];
  exercise: {
    aerobic: string;
    resistance: string;
    balance: string;
    caution: string[];
  };
  education: string[];
  redFlags: string[];
  bmiNote?: string | null;
  smokingNote?: string | null;
  sources: string[];
  boundary: string;
  followUpDays: number;
  weekKey: string;
  checkins: Array<{ actionIndex: number; completed: boolean }>;
  completedCount: number;
}

function weekKey(): string {
  const now = new Date();
  const thursday = new Date(now);
  thursday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + 3);
  const firstThursday = new Date(thursday.getFullYear(), 0, 4);
  const week =
    1 +
    Math.round(
      (thursday.getTime() - firstThursday.getTime()) / 86400000 / 7,
    );
  return `${thursday.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function HealthActionsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<HealthActions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const storageKey = useMemo(() => `health-actions-${weekKey()}`, []);

  function reconcile(next: HealthActions) {
    setData(next);
    const map: Record<string, boolean> = {};
    for (const item of next.checkins ?? []) {
      if (item.completed) map[String(item.actionIndex)] = true;
    }
    setDone(map);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(map));
    } catch {
      // Local mirror is optional.
    }
  }

  useEffect(() => {
    api
      .get<HealthActions>(
        `/me/health-actions?week=${encodeURIComponent(weekKey())}`,
      )
      .then(reconcile)
      .catch((err) =>
        setError(err instanceof Error ? err.message : '健康行动加载失败'),
      )
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggle(index: number) {
    if (!data || saving) return;
    const item = data.lifestyle[index];
    if (!item) return;
    const nextDone = !done[String(index)];
    setDone({ ...done, [String(index)]: nextDone });
    setSaving(true);
    try {
      const next = await api.post<HealthActions>('/me/health-actions/checkins', {
        weekKey: data.weekKey || weekKey(),
        actionIndex: index,
        domain: item.domain,
        action: item.action,
        completed: nextDone,
      });
      reconcile(next);
    } catch (err) {
      setDone({ ...done, [String(index)]: !nextDone });
      setError(err instanceof Error ? err.message : '行动进度保存失败');
    } finally {
      setSaving(false);
    }
  }

  const completed = data
    ? data.lifestyle.filter((_, index) => done[String(index)]).length
    : 0;
  const percent = data?.lifestyle.length
    ? Math.round((completed / data.lifestyle.length) * 100)
    : 0;

  return (
    <AppFrame title="我的健康行动">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {data ? (
        <>
          <section className="card">
            <h2 className="card-title">{data.headline}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              本周行动完成 {completed}/{data.lifestyle.length} 项 · {percent}%
            </p>
            <div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${percent}%` }} />
            </div>
            <div className="row-actions" style={{ flexWrap: 'wrap', marginTop: 8 }}>
              {data.focus.map((item) => (
                <span key={item} className="badge badge-info">
                  {item}
                </span>
              ))}
            </div>
            {data.bmiNote ? (
              <p className="small" style={{ color: '#b45309' }}>{data.bmiNote}</p>
            ) : null}
            {data.smokingNote ? (
              <p className="small" style={{ color: '#b45309' }}>{data.smokingNote}</p>
            ) : null}
          </section>

          <section className="card">
            <h2 className="card-title">本周可执行动作</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              做完一项就勾选一项，不必一次全部做到。
            </p>
            <div className="stack">
              {data.lifestyle.map((item, index) => (
                <label key={`${item.domain}-${index}`} className="action-check">
                  <input
                    type="checkbox"
                    checked={Boolean(done[String(index)])}
                    onChange={() => toggle(index)}
                  />
                  <span>
                    <strong>{item.domain}</strong>
                    <span className="action-text">{item.action}</span>
                    <small>目标：{item.target}</small>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">运动建议</h2>
            <p className="small"><strong>有氧：</strong>{data.exercise.aerobic}</p>
            <p className="small"><strong>抗阻：</strong>{data.exercise.resistance}</p>
            <p className="small"><strong>平衡：</strong>{data.exercise.balance}</p>
            {data.exercise.caution.length ? (
              <ul className="action-list">
                {data.exercise.caution.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : null}
          </section>

          <section className="card">
            <h2 className="card-title">和家人/医护沟通时可以说</h2>
            <ul className="action-list">
              {data.education.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </section>

          <section className="card action-red">
            <h2 className="card-title">出现这些情况，先联系医护或打 120</h2>
            <ul className="action-list">
              {data.redFlags.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <p className="muted tiny">
              不要等待 App 回复，不要自行加药或停药。
            </p>
          </section>

          <section className="card">
            <p className="muted tiny">
              知识来源：{data.sources.join('；')}
            </p>
            <p className="muted tiny">{data.boundary}</p>
          </section>
        </>
      ) : null}
      <button className="btn btn-ghost" type="button" onClick={() => navigate('/')}>
        返回首页
      </button>
    </AppFrame>
  );
}
