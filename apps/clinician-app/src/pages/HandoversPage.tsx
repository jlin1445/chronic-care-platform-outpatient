import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { PatientHandover } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

const STATUS_LABELS: Record<string, string> = {
  pending: '待接收',
  accepted: '已接收',
  rejected: '已拒绝',
  cancelled: '已撤回',
};

export function HandoversPage() {
  const { logout } = useAuth();
  const [items, setItems] = useState<PatientHandover[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'accepted'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionId, setActionId] = useState('');

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setItems(await api.get<PatientHandover[]>('/clinician/handovers'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '移交列表加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function act(item: PatientHandover, action: 'accept' | 'reject' | 'cancel') {
    let reason = '';
    if (action === 'reject' || action === 'cancel') {
      reason = window.prompt(
        action === 'reject' ? '请填写拒绝原因' : '请填写撤回原因',
      )?.trim() ?? '';
      if (!reason) return;
    }
    setActionId(item.id);
    setError('');
    setNotice('');
    try {
      const result = await api.post<PatientHandover>(
        `/clinician/handovers/${item.id}/${action}`,
        { reason },
      );
      if (action === 'accept' && result.reassigned) {
        setNotice(
          `已接收，自动改派 ${result.reassigned.alerts} 条预警、${result.reassigned.followUps} 条待随访。`,
        );
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionId('');
    }
  }

  const incoming = useMemo(
    () =>
      items.filter(
        (item) => item.direction === 'incoming' && item.status === 'pending',
      ).length,
    [items],
  );
  const filtered = useMemo(
    () =>
      filter === 'all'
        ? items
        : items.filter((item) => item.status === filter),
    [filter, items],
  );

  return (
    <Layout title="患者移交">
      <div className="panel">
        <div className="row-between">
          <div>
            <h2>工作移交</h2>
            <p className="muted small">
              因岗位调整、休假或分工变化，将患者责任移交给同机构医护；接收方确认后生效。
            </p>
          </div>
          <span className="count-badge">{incoming} 条待接收</span>
        </div>

        <div className="access-filter" role="group" aria-label="移交筛选">
          {[
            { value: 'all', label: '全部' },
            { value: 'pending', label: '待接收' },
            { value: 'accepted', label: '已接收' },
          ].map((item) => (
            <button
              key={item.value}
              type="button"
              className={`button small-button${filter === item.value ? '' : ' secondary'}`}
              onClick={() => setFilter(item.value as typeof filter)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}
        {notice ? <div className="banner success">{notice}</div> : null}
        {!loading && filtered.length === 0 ? (
          <Empty>当前没有移交记录。</Empty>
        ) : null}

        {!loading && filtered.length > 0 ? (
          <div className="history-list">
            {filtered.map((item) => (
              <article className="panel" key={item.id}>
                <div className="row-between">
                  <div>
                    <h3 style={{ margin: 0 }}>
                      {item.direction === 'outgoing' &&
                      item.status === 'accepted' ? (
                        <span>已移交患者</span>
                      ) : (
                        <Link to={`/patients/${item.patientId}`}>
                          {item.patientName ?? item.patientId}
                        </Link>
                      )}
                    </h3>
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      {item.fromUserName ?? item.fromUserId} →{' '}
                      {item.toUserName ?? item.toUserId} ·{' '}
                      {formatDateTime(item.createdAt)}
                    </p>
                  </div>
                  <span className={`status status-${item.status}`}>
                    {STATUS_LABELS[item.status] ?? item.status}
                  </span>
                </div>

                <dl className="definition-grid" style={{ marginTop: 12 }}>
                  <div>
                    <dt>移交原因</dt>
                    <dd>{item.reason ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>交接说明</dt>
                    <dd>{item.summary ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>方向</dt>
                    <dd>{item.direction === 'outgoing' ? '我发起' : '待我接收'}</dd>
                  </div>
                  <div>
                    <dt>处理时间</dt>
                    <dd>
                      {formatDateTime(
                        item.acceptedAt ?? item.rejectedAt ?? item.cancelledAt,
                      )}
                    </dd>
                  </div>
                </dl>

                {item.direction === 'outgoing' &&
                item.status === 'accepted' ? (
                  <p className="muted small" style={{ margin: '10px 0 0' }}>
                    已移交，该患者已从您的患者列表和患者 360 移出。
                  </p>
                ) : null}

                {item.status === 'pending' ? (
                  <div className="patient-action-bar" style={{ marginTop: 12 }}>
                    {item.direction === 'incoming' ? (
                      <>
                        <button
                          type="button"
                          className="button primary"
                          disabled={actionId === item.id}
                          onClick={() => void act(item, 'accept')}
                        >
                          确认接收
                        </button>
                        <button
                          type="button"
                          className="button secondary"
                          disabled={actionId === item.id}
                          onClick={() => void act(item, 'reject')}
                        >
                          拒绝接收
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button secondary"
                        disabled={actionId === item.id}
                        onClick={() => void act(item, 'cancel')}
                      >
                        撤回移交
                      </button>
                    )}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </Layout>
  );
}