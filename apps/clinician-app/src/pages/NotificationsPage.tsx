import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  patientId?: string;
  link?: string;
  createdAt: string;
  readAt?: string;
}

export function NotificationsPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setItems(await api.get<NotificationItem[]>('/notifications'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '通知加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function open(item: NotificationItem) {
    if (!item.readAt) {
      try {
        await api.post(`/notifications/${item.id}/read`, {});
        setItems((current) =>
          current.map((row) =>
            row.id === item.id
              ? { ...row, readAt: new Date().toISOString() }
              : row,
          ),
        );
        window.dispatchEvent(new Event('notifications-updated'));
      } catch {
        // Keep the list usable even if the read receipt fails.
      }
    }
    if (item.link) navigate(item.link);
  }

  async function readAll() {
    try {
      await api.post('/notifications/read-all', {});
      const now = new Date().toISOString();
      setItems((current) =>
        current.map((row) => (row.readAt ? row : { ...row, readAt: now })),
      );
      window.dispatchEvent(new Event('notifications-updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : '全部已读失败');
    }
  }

  return (
    <Layout title="待办通知">
      {error ? <ErrorBanner message={error} /> : null}
      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty>当前没有待办通知。</Empty>
      ) : (
        <div className="panel">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h2>全部通知</h2>
            <button type="button" className="button secondary" onClick={readAll}>
              全部标记已读
            </button>
          </div>
          <div className="stack">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`notification-row${item.readAt ? '' : ' unread'}`}
                onClick={() => open(item)}
              >
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.body}</p>
                  <span className="muted tiny">
                    {formatDateTime(item.createdAt)}
                  </span>
                </div>
                {item.readAt ? null : <span className="unread-dot" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </Layout>
  );
}
