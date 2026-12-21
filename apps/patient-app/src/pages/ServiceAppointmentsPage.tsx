import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

type Appointment = {
  id: string;
  title: string;
  note: string;
  channel?: string;
  dueAt: string;
  status: string;
  patientResponse?: string;
  patientNote?: string;
  patientPreferredAt?: string;
  memberName?: string;
  serviceSummary?: string;
  patientRating?: number;
  patientFeedback?: string;
  nextContactAt?: string;
  completedAt?: string;
};

const CHANNEL_LABEL: Record<string, string> = {
  phone: '电话',
  message: '消息',
  visit: '上门',
  video: '视频',
};

const RESPONSE_LABEL: Record<string, string> = {
  confirmed: '已确认',
  reschedule: '申请改约',
  declined: '暂不方便',
};

export function ServiceAppointmentsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [ratingSaving, setRatingSaving] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setItems(await api.get<Appointment[]>('/me/service-appointments'));
    } catch (err) {
      setError(err instanceof Error ? err.message : '服务安排加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function respond(id: string, response: 'confirmed' | 'reschedule' | 'declined') {
    let note = '';
    let preferredAt: string | undefined;
    if (response === 'reschedule') {
      const input = window.prompt(
        '请填写方便的新时间（格式：YYYY-MM-DD HH:mm）',
        '',
      );
      if (!input) return;
      const parsed = new Date(input.trim().replace(' ', 'T') + ':00+08:00');
      if (!Number.isFinite(parsed.getTime())) {
        setError('时间格式不正确，请使用 YYYY-MM-DD HH:mm');
        return;
      }
      preferredAt = parsed.toISOString();
    } else if (response === 'declined') {
      const input = window.prompt('请说明暂不方便的原因', '');
      if (input === null) return;
      note = input;
    }
    setSaving(id);
    setError('');
    try {
      await api.post(`/me/service-appointments/${id}/respond`, {
        response,
        note: note || undefined,
        preferredAt,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '回复失败');
    } finally {
      setSaving('');
    }
  }

  async function rate(id: string, rating: number) {
    const feedback = window.prompt('可选：说说本次服务哪里有帮助或需要改进', '');
    if (feedback === null) return;
    setRatingSaving(id);
    try {
      await api.post(`/me/service-appointments/${id}/rate`, {
        rating,
        feedback: feedback || undefined,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '评价失败');
    } finally {
      setRatingSaving('');
    }
  }

  const upcoming = items.filter((item) => item.status !== 'completed');
  const history = items.filter((item) => item.status === 'completed');

  return (
    <AppFrame title="我的服务安排">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {!loading && !error && !items.length ? (
        <section className="card">
          <p className="muted small">
            当前没有服务安排。合作方安排联系后，会在这里显示时间、方式和联系人。
          </p>
          <button className="btn btn-ghost" type="button" onClick={() => navigate('/')}>
            返回首页
          </button>
        </section>
      ) : null}

      {upcoming.length ? (
        <section className="card">
          <h2 className="card-title">待确认的服务安排</h2>
          <p className="muted small">
            确认后合作方会按约定时间联系您；如有变化可以申请改约。
          </p>
          <div className="stack">
            {upcoming.map((item) => (
              <article key={item.id} className="service-appointment">
                <div className="row-between">
                  <strong>{formatDateTime(item.dueAt)}</strong>
                  <span className="badge badge-info">
                    {CHANNEL_LABEL[item.channel ?? 'phone'] ?? item.channel}
                  </span>
                </div>
                <p className="small" style={{ margin: '6px 0' }}>
                  {item.title}
                </p>
                <p className="muted small" style={{ marginTop: 0 }}>
                  {item.memberName ?? '健康管理师'} · 健康管理师
                </p>
                {item.note ? <p className="small muted">{item.note}</p> : null}
                {item.patientResponse ? (
                  <p className="small">
                    您的回复：{RESPONSE_LABEL[item.patientResponse] ?? item.patientResponse}
                    {item.patientPreferredAt
                      ? `（希望改到 ${formatDateTime(item.patientPreferredAt)}）`
                      : ''}
                    {item.patientNote ? `（${item.patientNote}）` : ''}
                  </p>
                ) : null}
                <div className="row-actions" style={{ marginTop: 8 }}>
                  <button
                    className="btn btn-primary small-button"
                    type="button"
                    disabled={saving === item.id}
                    onClick={() => void respond(item.id, 'confirmed')}
                  >
                    确认
                  </button>
                  <button
                    className="btn btn-secondary small-button"
                    type="button"
                    disabled={saving === item.id}
                    onClick={() => void respond(item.id, 'reschedule')}
                  >
                    申请改约
                  </button>
                  <button
                    className="btn btn-ghost small-button"
                    type="button"
                    disabled={saving === item.id}
                    onClick={() => void respond(item.id, 'declined')}
                  >
                    暂不方便
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {history.length ? (
        <section className="card">
          <h2 className="card-title">已完成的服务</h2>
          <div className="stack">
            {history.slice(0, 10).map((item) => (
              <article key={item.id} className="service-appointment">
                <div className="row-between">
                  <strong>{item.title}</strong>
                  <span className="badge badge-success">已完成</span>
                </div>
                <p className="muted small">
                  {item.completedAt ? formatDateTime(item.completedAt) : ''} ·{' '}
                  {CHANNEL_LABEL[item.channel ?? 'phone'] ?? item.channel}
                </p>
                {item.serviceSummary ? (
                  <p className="small">{item.serviceSummary}</p>
                ) : null}
                {item.nextContactAt ? (
                  <p className="small">
                    <strong>下次联系：</strong>
                    {formatDateTime(item.nextContactAt)}
                  </p>
                ) : null}
                {item.patientRating ? (
                  <p className="small">
                    <strong>您的评价：</strong>
                    {'★'.repeat(item.patientRating)}
                    {item.patientFeedback ? `（${item.patientFeedback}）` : ''}
                  </p>
                ) : (
                  <div className="row-actions" style={{ marginTop: 6 }}>
                    <span className="muted small">本次服务有帮助吗？</span>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        className="btn btn-ghost small-button"
                        disabled={ratingSaving === item.id}
                        onClick={() => void rate(item.id, star)}
                      >
                        {star} 星
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <button className="btn btn-ghost" type="button" onClick={() => navigate('/')}>
        返回首页
      </button>
    </AppFrame>
  );
}
