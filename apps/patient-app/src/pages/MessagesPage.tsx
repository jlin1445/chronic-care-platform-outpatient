import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { formatDateTime } from '../core/format';
import { localStorageMessages } from '../core/messages';

interface PartnerMessage {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  direction: 'inbound' | 'outbound';
}

interface PartnerThread {
  available: boolean;
  partnerName?: string | null;
  messages: PartnerMessage[];
}

interface ClinicianMessage {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  direction: 'inbound' | 'outbound';
}

interface ClinicianThread {
  available: boolean;
  clinicianName?: string | null;
  messages: ClinicianMessage[];
}

interface ServerNotification {
  id: string;
  title: string;
  body: string;
  followUpId?: string;
  createdAt: string;
  readAt?: string;
}

export function MessagesPage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState(() =>
    user ? localStorageMessages(user.id).list() : [],
  );
  const [serverMessages, setServerMessages] = useState<ServerNotification[]>(
    [],
  );
  const [marking, setMarking] = useState(false);
  const [acknowledging, setAcknowledging] = useState('');
  const [responding, setResponding] = useState('');
  const [partnerThread, setPartnerThread] = useState<PartnerThread | null>(null);
  const [reply, setReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [clinicianThread, setClinicianThread] = useState<ClinicianThread | null>(
    null,
  );
  const [clinicianReply, setClinicianReply] = useState('');
  const [sendingClinicianReply, setSendingClinicianReply] = useState(false);

  useEffect(() => {
    if (!user) return;
    void api
      .get<ServerNotification[]>('/notifications')
      .then((items) => setServerMessages(items))
      .catch(() => setServerMessages([]));
    void api
      .get<PartnerThread>('/me/partner-messages')
      .then(async (thread) => {
        setPartnerThread(thread);
        await Promise.all(
          thread.messages
            .filter((item) => item.direction === 'inbound')
            .map((item) =>
              api.post(`/notifications/${item.id}/read`, {}).catch(() => null),
            ),
        );
      })
      .catch(() => setPartnerThread(null));
    void api
      .get<ClinicianThread>('/me/clinician-messages')
      .then(async (thread) => {
        setClinicianThread(thread);
        await Promise.all(
          thread.messages
            .filter((item) => item.direction === 'inbound')
            .map((item) =>
              api.post(`/notifications/${item.id}/read`, {}).catch(() => null),
            ),
        );
      })
      .catch(() => setClinicianThread(null));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      void api
        .get<PartnerThread>('/me/partner-messages')
        .then((thread) => setPartnerThread(thread))
        .catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [user]);

  async function sendReply() {
    const body = reply.trim();
    if (!body || sendingReply) return;
    setSendingReply(true);
    setReplyError('');
    try {
      const thread = await api.post<PartnerThread>('/me/partner-messages', {
        body,
      });
      setPartnerThread(thread);
      setReply('');
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : '发送失败，请重试');
    } finally {
      setSendingReply(false);
    }
  }

  async function sendClinicianReply() {
    const body = clinicianReply.trim();
    if (!body || sendingClinicianReply) return;
    setSendingClinicianReply(true);
    try {
      const thread = await api.post<ClinicianThread>(
        '/me/clinician-messages',
        { body },
      );
      setClinicianThread(thread);
      setClinicianReply('');
    } finally {
      setSendingClinicianReply(false);
    }
  }

  if (!user) return null;

  const store = localStorageMessages(user.id);
  const localUnread = messages.filter((item) => !item.read).length;
  const serverUnread = serverMessages.filter((item) => !item.readAt).length;
  const unread = localUnread + serverUnread;
  const partnerTitles = new Set(['健康管理师消息', '我的回复']);
  const clinicianTitles = new Set(['医护消息', '我的回复（医护）']);
  const hasHiddenPartnerMessages = serverMessages.some((item) =>
    partnerTitles.has(item.title),
  );
  const regularMessages = serverMessages.filter(
    (item) =>
      !(partnerThread?.available && partnerTitles.has(item.title)) &&
      !(clinicianThread?.available && clinicianTitles.has(item.title)),
  );

  async function acknowledge(id: string) {
    if (acknowledging) return;
    setAcknowledging(id);
    try {
      const updated = await api.post<ServerNotification>(
        `/notifications/${id}/read`,
        {},
      );
      setServerMessages((items) =>
        items.map((item) =>
          item.id === id
            ? { ...item, readAt: updated.readAt ?? new Date().toISOString() }
            : item,
        ),
      );
    } catch {
      // Keep unread state; the patient can retry.
    } finally {
      setAcknowledging('');
    }
  }

  async function respond(
    item: ServerNotification,
    response: 'acknowledged' | 'reschedule' | 'unavailable',
  ) {
    if (!item.followUpId || responding) return;
    setResponding(item.id);
    try {
      await api.post(`/me/tasks/${item.followUpId}/response`, { response });
      await acknowledge(item.id);
    } catch {
      // Keep the reminder unread so the patient can retry.
    } finally {
      setResponding('');
    }
  }

  async function markAllRead() {
    if (marking) return;
    setMarking(true);
    store.markAllRead();
    setMessages(store.list());
    if (serverUnread > 0) {
      try {
        await api.post('/notifications/read-all', {});
        const now = new Date().toISOString();
        setServerMessages((items) =>
          items.map((item) =>
            item.readAt ? item : { ...item, readAt: now },
          ),
        );
      } catch {
        // Keep local state unchanged; the next load can retry.
      }
    }
    setMarking(false);
  }

  const empty = messages.length === 0 && serverMessages.length === 0;

  return (
    <AppFrame title="消息">
      <div className="row-between" style={{ marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>消息</h2>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            随访提醒、记录反馈与系统通知
          </p>
        </div>
        {unread > 0 ? (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void markAllRead()}
            disabled={marking}
          >
            {marking ? '处理中…' : '全部已读'}
          </button>
        ) : null}
      </div>

      {!partnerThread?.available && hasHiddenPartnerMessages ? (
        <div className="alert alert-info" style={{ marginBottom: 14 }}>
          健康管理师希望与您沟通。请先
          <Link to="/profile" style={{ margin: '0 3px' }}>
            授权基础信息
          </Link>
          后查看并回复；不会共享病历、用药和检验数据。
        </div>
      ) : null}

      {partnerThread?.available ? (
        <section className="card" style={{ marginBottom: 14 }}>
          <div className="row-between">
            <div>
              <p className="today-section-title" style={{ margin: 0 }}>
                健康管理师沟通
              </p>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                {partnerThread.partnerName ?? '健康管理师'} · 健康管理师
              </p>
            </div>
            <span className="badge badge-success">非诊疗</span>
          </div>
          <div className="stack" style={{ marginTop: 10 }}>
            {partnerThread.messages.length === 0 ? (
              <p className="muted small">
                健康管理师还没有发送消息。您可以在下方留言。
              </p>
            ) : (
              partnerThread.messages.map((item) => (
                <div
                  key={item.id}
                  className={`card ${item.direction === 'outbound' ? 'partner-message-out' : ''}`}
                  style={{
                    margin: 0,
                    padding: '9px 12px',
                    background:
                      item.direction === 'outbound' ? '#ccfbf1' : '#f8fafc',
                    marginLeft:
                      item.direction === 'outbound' ? 'auto' : undefined,
                    maxWidth: '88%',
                  }}
                >
                  <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                    {item.body}
                  </p>
                  <p className="muted tiny" style={{ margin: '4px 0 0' }}>
                    {item.direction === 'outbound' ? '我的回复' : '健康管理师'} ·{' '}
                    {formatDateTime(item.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
          <div className="row-actions" style={{ marginTop: 10, gap: 6 }}>
            <textarea
              className="input textarea"
              rows={2}
              value={reply}
              maxLength={1000}
              onChange={(event) => setReply(event.target.value)}
              placeholder="回复健康管理师（仅限生活方式与随访沟通）"
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={sendingReply || !reply.trim()}
              onClick={() => void sendReply()}
            >
              {sendingReply ? '发送中…' : '发送回复'}
            </button>
          </div>
          {replyError ? (
            <p className="alert alert-error" style={{ marginTop: 8 }}>
              {replyError}
            </p>
          ) : null}
        </section>
      ) : null}

      {clinicianThread?.available ? (
        <section className="card" style={{ marginBottom: 14 }}>
          <div className="row-between">
            <div>
              <p className="today-section-title" style={{ margin: 0 }}>
                医护沟通
              </p>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                {clinicianThread.clinicianName ?? '医护团队'}
              </p>
            </div>
            <span className="badge badge-success">医护团队</span>
          </div>
          <div className="stack" style={{ marginTop: 10 }}>
            {clinicianThread.messages.length === 0 ? (
              <p className="muted small">医护还没有发送消息。</p>
            ) : (
              clinicianThread.messages.map((item) => (
                <div
                  key={item.id}
                  className={`card ${item.direction === 'outbound' ? 'partner-message-out' : ''}`}
                  style={{
                    margin: 0,
                    padding: '9px 12px',
                    background:
                      item.direction === 'outbound' ? '#ccfbf1' : '#f8fafc',
                    marginLeft:
                      item.direction === 'outbound' ? 'auto' : undefined,
                    maxWidth: '88%',
                  }}
                >
                  <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                    {item.body}
                  </p>
                  <p className="muted tiny" style={{ margin: '4px 0 0' }}>
                    {item.direction === 'outbound' ? '我的回复' : '医护'} ·{' '}
                    {formatDateTime(item.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
          <div className="row-actions" style={{ marginTop: 10, gap: 6 }}>
            <textarea
              className="input textarea"
              rows={2}
              value={clinicianReply}
              maxLength={1000}
              onChange={(event) => setClinicianReply(event.target.value)}
              placeholder="回复医护（急症请直接拨打 120）"
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={sendingClinicianReply || !clinicianReply.trim()}
              onClick={() => void sendClinicianReply()}
            >
              {sendingClinicianReply ? '发送中…' : '发送回复'}
            </button>
          </div>
        </section>
      ) : null}

      {regularMessages.length > 0 ? (
        <>
          <p className="today-section-title">随访与系统提醒</p>
          <div className="stack">
            {regularMessages.map((item) => (
              <article className="card" key={item.id}>
                <div className="row-between">
                  <strong>{item.title}</strong>
                  <span
                    className={`badge ${item.readAt ? 'badge-success' : 'badge-warning'}`}
                  >
                    {item.readAt ? '已读' : '未读'}
                  </span>
                </div>
                {item.body ? <p className="muted small">{item.body}</p> : null}
                <p className="muted tiny" style={{ marginBottom: 6 }}>
                  {formatDateTime(item.createdAt)}
                </p>
                {!item.readAt && item.followUpId ? (
                  <div className="row-actions" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={responding === item.id}
                      onClick={() => void respond(item, 'acknowledged')}
                    >
                      我已知晓
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={responding === item.id}
                      onClick={() => void respond(item, 'reschedule')}
                    >
                      需要改约
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={responding === item.id}
                      onClick={() => void respond(item, 'unavailable')}
                    >
                      暂不方便
                    </button>
                  </div>
                ) : !item.readAt ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={acknowledging === item.id}
                    onClick={() => void acknowledge(item.id)}
                  >
                    {acknowledging === item.id ? '处理中…' : '标记已读'}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </>
      ) : null}

      {messages.length > 0 ? (
        <>
          <p className="today-section-title" style={{ marginTop: 14 }}>
            记录反馈
          </p>
          <div className="stack">
            {messages.map((item) => (
              <article className="card" key={item.id}>
                <div className="row-between">
                  <strong>{item.title}</strong>
                  {item.severity ? (
                    <span
                      className={`badge ${item.severity === 'S0' ? 'badge-danger' : 'badge-warning'}`}
                    >
                      {item.severity}
                    </span>
                  ) : null}
                </div>
                {item.body ? <p className="muted small">{item.body}</p> : null}
                <p className="muted tiny" style={{ marginBottom: 0 }}>
                  {formatDateTime(item.at)}
                </p>
              </article>
            ))}
          </div>
        </>
      ) : null}

      {empty ? (
        <div className="card empty">
          还没有消息。完成一次记录或医护发送随访提醒后，这里会出现。
        </div>
      ) : null}

      <div className="card" style={{ marginTop: 14, background: '#f0fdfa' }}>
        <h2 className="card-title">重要</h2>
        <p className="muted small" style={{ marginBottom: 0 }}>
          本页展示记录反馈和随访提醒；在线回复以医护团队实际处理为准。急症请直接拨打 120。
        </p>
      </div>
    </AppFrame>
  );
}
