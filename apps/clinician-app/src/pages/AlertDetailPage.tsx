import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type {
  Alert,
  AlertEvent,
  EscalationPolicy,
  FollowUp,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import {
  AlertKnowledgeCard,
  type AlertKnowledgeCardItem,
} from '../components/AlertKnowledgeCard';
import { ErrorBanner, Loading, SeverityBadge, StatusBadge } from '../components/ui';
import {
  alertEventText,
  dispositionLabel,
  formatDateTime,
  triggerSummary,
} from '../core/format';
import { slaText } from '../core/severity';

const ACTIONS = [
  { value: 'contact_patient', label: '已联系患者' },
  { value: 'recheck', label: '要求复测' },
  { value: 'same_day_visit', label: '安排当日就诊' },
  { value: 'emergency', label: '启动急救流程' },
  { value: 'medication_review', label: '用药复核' },
];

const QUICK_ACTIONS = [
  {
    label: '已电话联系，情况稳定',
    action: 'contact_patient',
    disposition: 'resolved',
    note: '已电话联系患者，目前情况稳定，嘱继续按计划监测。',
  },
  {
    label: '已指导复测，稍后回报',
    action: 'recheck',
    disposition: 'resolved',
    note: '已指导患者按标准方法复测，30 分钟后回报结果。',
  },
  {
    label: '已安排当日就诊',
    action: 'same_day_visit',
    disposition: 'resolved',
    note: '已安排患者当日到社区就诊，由当班医护接诊。',
  },
  {
    label: '无法联系，转随访',
    action: 'contact_patient',
    disposition: 'unable_to_contact',
    note: '多次电话未接通，已转为随访任务继续联系。',
  },
  {
    label: '误报/重复报警',
    action: 'contact_patient',
    disposition: 'false_positive',
    note: '核对后为重复报警或误报，已关闭并保留记录。',
  },
];

const DISPOSITIONS = [
  { value: 'resolved', label: '已解决' },
  { value: 'referred', label: '已转诊' },
  { value: 'patient_declined', label: '患者拒绝' },
  { value: 'unable_to_contact', label: '无法联系' },
  { value: 'false_positive', label: '误报' },
];

export function AlertDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [alert, setAlert] = useState<Alert | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [action, setAction] = useState('contact_patient');
  const [note, setNote] = useState('');
  const [disposition, setDisposition] = useState('resolved');
  const [closeNote, setCloseNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [snoozeDays, setSnoozeDays] = useState(7);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [policy, setPolicy] = useState<EscalationPolicy | null>(null);
  const [escalationReason, setEscalationReason] = useState('');
  const [escalating, setEscalating] = useState(false);
  const [followUpType, setFollowUpType] = useState('phone');
  const [followUpOutcome, setFollowUpOutcome] = useState('completed');
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpNextAt, setFollowUpNextAt] = useState('');
  const [followUpSaving, setFollowUpSaving] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [messageNotice, setMessageNotice] = useState('');

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [alerts, nextPolicy] = await Promise.all([
        api.get<Alert[]>('/clinician/alerts'),
        api.get<EscalationPolicy>('/clinician/escalation-policy'),
      ]);
      setPolicy(nextPolicy);
      const found = alerts.find((item) => item.id === id);
      if (!found) {
        setError('预警不存在或已被删除');
        setAlert(null);
        return;
      }
      setAlert(found);
      setEvents(await api.get<AlertEvent[]>(`/clinician/alerts/${found.id}/events`));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '预警加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function acknowledge() {
    if (!alert) return;
    if (note.trim().length < 2) {
      setError('请填写处置备注（至少 2 个字）');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await api.post<Alert>(`/clinician/alerts/${alert.id}/ack`, {
        action,
        note: note.trim(),
      });
      setAlert(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '认领失败');
    } finally {
      setSaving(false);
    }
  }

  async function close() {
    if (!alert) return;
    if (closeNote.trim().length < 2) {
      setError('请填写关闭原因（至少 2 个字）');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await api.post<Alert>(`/clinician/alerts/${alert.id}/close`, {
        disposition,
        note: closeNote.trim(),
      });
      setAlert(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '关闭失败');
    } finally {
      setSaving(false);
    }
  }

  async function quickHandle(item: (typeof QUICK_ACTIONS)[number]) {
    if (!alert || saving || alert.status === 'closed') return;
    if (!window.confirm(`确认执行“${item.label}”？`)) return;
    setSaving(true);
    setError('');
    try {
      let updated = alert;
      if (updated.status === 'open') {
        updated = await api.post<Alert>(
          `/clinician/alerts/${alert.id}/ack`,
          { action: item.action, note: item.note },
        );
      }
      if (updated.status !== 'closed') {
        updated = await api.post<Alert>(
          `/clinician/alerts/${alert.id}/close`,
          { disposition: item.disposition, note: item.note },
        );
      }
      setAlert(updated);
      setEvents(
        await api.get<AlertEvent[]>(`/clinician/alerts/${alert.id}/events`),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '快捷处置失败');
    } finally {
      setSaving(false);
    }
  }

  async function completeFollowUp() {
    if (!alert) return;
    if (followUpNote.trim().length < 2) {
      setError('请填写随访结果（至少 2 个字）');
      return;
    }
    setFollowUpSaving(true);
    setError('');
    try {
      const result = await api.post<{ alert: Alert; followUp: FollowUp }>(
        `/clinician/alerts/${alert.id}/follow-up`,
        {
          type: followUpType,
          outcome: followUpOutcome,
          note: followUpNote.trim(),
          nextAt: followUpNextAt
            ? new Date(followUpNextAt).toISOString()
            : undefined,
        },
      );
      setAlert(result.alert);
      setEvents(await api.get<AlertEvent[]>(`/clinician/alerts/${alert.id}/events`));
    } catch (err) {
      setError(err instanceof Error ? err.message : '随访记录失败');
    } finally {
      setFollowUpSaving(false);
    }
  }

  async function snooze() {
    const reason = window.prompt('暂缓原因（至少 3 个字）', '等待复测/患者外出');
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError('请填写暂缓原因（至少 3 个字）');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await api.post<Alert>(
        `/clinician/alerts/${alert!.id}/snooze`,
        { days: snoozeDays, reason: reason.trim() },
      );
      setAlert(updated);
      setEvents(
        await api.get<AlertEvent[]>(
          `/clinician/alerts/${alert!.id}/events`,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '暂缓失败');
    } finally {
      setSaving(false);
    }
  }

  async function unsnooze() {
    const reason = window.prompt('解除暂缓原因（至少 3 个字）', '提前恢复处置');
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError('请填写解除原因（至少 3 个字）');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await api.post<Alert>(
        `/clinician/alerts/${alert!.id}/unsnooze`,
        { reason: reason.trim() },
      );
      setAlert(updated);
      setEvents(
        await api.get<AlertEvent[]>(
          `/clinician/alerts/${alert!.id}/events`,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '解除暂缓失败');
    } finally {
      setSaving(false);
    }
  }

  async function escalate() {
    if (!alert || escalating) return;
    if (escalationReason.trim().length < 2) {
      setError('请填写升级原因（至少 2 个字）');
      return;
    }
    setEscalating(true);
    setError('');
    try {
      await api.post(`/clinician/alerts/${alert.id}/escalate`, {
        reason: escalationReason.trim(),
      });
      setEscalationReason('');
      setEvents(await api.get<AlertEvent[]>(`/clinician/alerts/${alert.id}/events`));
    } catch (err) {
      setError(err instanceof Error ? err.message : '升级失败');
    } finally {
      setEscalating(false);
    }
  }

  function openPatientMessage(card: AlertKnowledgeCardItem) {
    setMessageText(
      `您好，本次预警与「${card.sectionTitle}」相关：${card.summary}\n\n请按医护建议监测和复测；如出现胸痛、呼吸困难、意识不清等急症，请立即拨打 120。`.slice(
        0,
        1000,
      ),
    );
    setMessageError('');
    setMessageNotice('');
    setMessageOpen(true);
    window.setTimeout(() => {
      document
        .getElementById('alert-message-composer')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }

  async function sendPatientMessage() {
    if (!alert) return;
    const text = messageText.trim();
    if (text.length < 2) {
      setMessageError('请填写消息内容');
      return;
    }
    setMessageSending(true);
    setMessageError('');
    try {
      await api.post(`/clinician/patients/${alert.patientId}/messages`, {
        body: text,
      });
      setMessageOpen(false);
      setMessageNotice('已发送到患者端“消息”，请结合患者回复继续处置。');
    } catch (err) {
      setMessageError(err instanceof Error ? err.message : '消息发送失败');
    } finally {
      setMessageSending(false);
    }
  }

  function useKnowledge(card: AlertKnowledgeCardItem) {
    if (!alert || alert.status === 'closed') return;
    const text = `依据：${card.sectionTitle}（${card.diseaseName}，v${card.version}）— ${card.summary}`;
    const append = (previous: string) =>
      previous.trim() ? `${previous.trim()}\n${text}` : text;
    let targetId = 'alert-close-note';
    if (alert.severity === 'S2') {
      setFollowUpNote(append);
      targetId = 'alert-followup-note';
    } else if (alert.status === 'open') {
      setNote(append);
      targetId = 'alert-ack-note';
    } else {
      setCloseNote(append);
    }
    window.setTimeout(() => {
      document.getElementById(targetId)?.focus();
    }, 30);
  }

  const knowledgeAction =
    alert?.status === 'closed'
      ? undefined
      : alert?.severity === 'S2'
        ? '引用到随访'
        : alert?.status === 'open'
          ? '引用到处置'
          : '引用到关闭备注';

  return (
    <Layout title="预警详情">
      <button type="button" className="button ghost back-button" onClick={() => navigate(-1)}>
        ← 返回工作台
      </button>

      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      {alert ? (
        <div className="detail-grid">
          <section className={`panel alert-detail alert-detail-${alert.severity}`}>
            <div className="row-between">
              <div className="row">
                <SeverityBadge severity={alert.severity} />
                <StatusBadge status={alert.status} />
              </div>
              <span className="muted small">
                {alert.status === 'closed'
                  ? `已关闭 · ${formatDateTime(alert.closedAt)}`
                  : alert.snoozedUntil &&
                      new Date(alert.snoozedUntil).getTime() > Date.now()
                    ? `暂缓至 ${formatDateTime(alert.snoozedUntil)}`
                    : `SLA：${slaText(alert.slaDueAt)}`}
              </span>
            </div>

            <h2>
              {alert.status === 'closed'
                ? alert.severity === 'S2'
                  ? 'S2 随访记录：已关闭'
                  : '预警记录：已关闭'
                : alert.severity === 'S0'
                  ? 'S0 急症：先确保患者安全'
                  : alert.severity === 'S2'
                    ? 'S2 随访提示：记录处置结果'
                    : '需要医护处置'}
            </h2>
            <p className="alert-full-message">{alert.message}</p>
            {alert.status !== 'closed' &&
            !(
              alert.snoozedUntil &&
              new Date(alert.snoozedUntil).getTime() > Date.now()
            ) ? (
              <div className="row-actions">
                <select
                  className="input"
                  value={snoozeDays}
                  onChange={(event) =>
                    setSnoozeDays(Number(event.target.value))
                  }
                  style={{ width: 120 }}
                >
                  <option value={3}>暂缓 3 天</option>
                  <option value={7}>暂缓 7 天</option>
                  <option value={14}>暂缓 14 天</option>
                  <option value={30}>暂缓 30 天</option>
                </select>
                <button
                  type="button"
                  className="button secondary small-button"
                  onClick={() => void snooze()}
                  disabled={saving}
                >
                  暂缓
                </button>
              </div>
            ) : null}
            {alert.snoozedUntil &&
            new Date(alert.snoozedUntil).getTime() > Date.now() ? (
              <>
                <p className="muted small">
                  暂缓至 {formatDateTime(alert.snoozedUntil)}；原因：
                  {alert.snoozeReason ?? '未说明'}
                </p>
                <button
                  type="button"
                  className="button secondary small-button"
                  onClick={() => void unsnooze()}
                  disabled={saving}
                >
                  解除暂缓
                </button>
              </>
            ) : null}

            <dl className="definition-grid">
              <div>
                <dt>患者</dt>
                <dd>
                  <Link to={`/patients/${alert.patientId}`}>
                    {alert.patientName ?? alert.patientId}
                  </Link>
                  <span className="muted tiny">（{alert.patientId}）</span>
                </dd>
              </div>
              <div>
                <dt>规则</dt>
                <dd>
                  {alert.ruleId} · v{alert.ruleVersion}
                </dd>
              </div>
              <div>
                <dt>触发值</dt>
                <dd>{triggerSummary(alert.trigger)}</dd>
              </div>
              <div>
                <dt>生成时间</dt>
                <dd>{formatDateTime(alert.createdAt)}</dd>
              </div>
              <div>
                <dt>SLA 到期</dt>
                <dd>{formatDateTime(alert.slaDueAt)}</dd>
              </div>
              <div>
                <dt>认领人</dt>
                <dd>
                  {alert.assignedToName ??
                    alert.assignedTo ??
                    '未认领'}
                </dd>
              </div>
            </dl>

            {alert.severity === 'S0' && alert.status !== 'closed' ? (
              <div className="alert alert-danger">
                不要仅靠站内消息。立即电话联系患者/家属；必要时启动 120，并在备注中记录结果。
              </div>
            ) : null}

            <AlertKnowledgeCard
              patientId={alert.patientId}
              actionLabel={knowledgeAction}
              onUse={useKnowledge}
              onSendMessage={
                alert.status === 'closed' ? undefined : openPatientMessage
              }
            />

            {messageNotice ? (
              <div className="banner success" style={{ marginTop: 10 }}>
                {messageNotice}
              </div>
            ) : null}

            {messageOpen ? (
              <div className="alert-message-composer" id="alert-message-composer">
                <div className="row-between">
                  <div>
                    <strong>发送给患者</strong>
                    <p className="muted tiny" style={{ margin: '3px 0 0' }}>
                      将发送到患者端“消息”；不会自动生成随访或医嘱。
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button ghost small-button"
                    onClick={() => setMessageOpen(false)}
                    disabled={messageSending}
                  >
                    取消
                  </button>
                </div>
                <label className="field">
                  <span>消息内容</span>
                  <textarea
                    className="input textarea"
                    rows={5}
                    maxLength={1000}
                    value={messageText}
                    onChange={(event) => setMessageText(event.target.value)}
                  />
                </label>
                <div className="row-between">
                  <span className="muted tiny">{messageText.length}/1000</span>
                  <button
                    type="button"
                    className="button primary small-button"
                    onClick={() => void sendPatientMessage()}
                    disabled={messageSending}
                  >
                    {messageSending ? '发送中…' : '确认发送'}
                  </button>
                </div>
                {messageError ? (
                  <div className="banner error" style={{ marginTop: 8 }}>
                    {messageError}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <aside className="panel">
            {alert.severity === 'S0' && alert.status !== 'closed' && policy ? (
              <div className="escalation-box">
                <h2>升级值班</h2>
                <p className="muted small">
                  SLA {policy.ackSlaMinutes} 分钟。若事件显示“模拟发送（未送达）”，说明尚未接入真实短信/语音通道，请立即电话联系值班人员或患者。
                </p>
                {policy.adapterStatus === 'simulated' ? (
                  <div className="alert alert-danger">
                    当前 S0 外部通知为模拟模式，未实际发送短信/语音。请直接电话联系值班人员。
                  </div>
                ) : null}
                <ol className="escalation-steps">
                  {policy.steps.map((step) => (
                    <li key={`${step.delayMinutes}-${step.channel}`}>
                      <strong>{step.delayMinutes} 分钟</strong>
                      <span>{step.label}</span>
                    </li>
                  ))}
                </ol>
                <label className="field">
                  <span>升级原因（必填）</span>
                  <textarea
                    className="input textarea"
                    rows={2}
                    value={escalationReason}
                    onChange={(e) => setEscalationReason(e.target.value)}
                    placeholder="例如：S0 5 分钟未认领，升级值班负责人。"
                  />
                </label>
                <button
                  className="button danger block"
                  type="button"
                  onClick={escalate}
                  disabled={escalating}
                >
                  {escalating ? '升级中…' : '升级并通知值班'}
                </button>
              </div>
            ) : null}

            {alert.severity !== 'S0' && alert.status !== 'closed' ? (
              <div className="quick-disposition">
                <h2>快捷处置</h2>
                <p className="muted small">
                  选择后会记录预设说明并关闭预警；可在下方补充后再操作。
                </p>
                <div className="quick-disposition-grid">
                  {QUICK_ACTIONS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="button secondary small-button"
                      disabled={saving}
                      onClick={() => void quickHandle(item)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <h2>处置</h2>
            {alert.severity === 'S2' && alert.status !== 'closed' ? (
              <>
                <div className="alert alert-info small">
                  随访提示由当前登录医护认领并记录；完成后自动关闭 S2 提示，不进入
                  S0/S1 急救队列。
                </div>
                <label className="field">
                  <span>随访方式</span>
                  <select
                    className="input"
                    value={followUpType}
                    onChange={(e) => setFollowUpType(e.target.value)}
                  >
                    <option value="phone">电话</option>
                    <option value="clinic">门诊</option>
                    <option value="home">家庭</option>
                    <option value="message">消息</option>
                    <option value="video">视频</option>
                  </select>
                </label>
                <label className="field">
                  <span>随访结果</span>
                  <select
                    className="input"
                    value={followUpOutcome}
                    onChange={(e) => setFollowUpOutcome(e.target.value)}
                  >
                    <option value="completed">已完成</option>
                    <option value="declined">患者拒绝</option>
                    <option value="unable_to_contact">无法联系</option>
                  </select>
                </label>
                <label className="field">
                  <span>随访记录（必填）</span>
                  <textarea
                    className="input textarea"
                    rows={4}
                    id="alert-followup-note"
                    value={followUpNote}
                    onChange={(e) => setFollowUpNote(e.target.value)}
                    placeholder="例如：已电话联系，确认近期饮食变化，建议复测并预约门诊。"
                  />
                </label>
                <label className="field">
                  <span>下次随访（可选）</span>
                  <input
                    className="input"
                    type="datetime-local"
                    value={followUpNextAt}
                    onChange={(e) => setFollowUpNextAt(e.target.value)}
                  />
                </label>
                <button
                  className="button primary block"
                  type="button"
                  onClick={completeFollowUp}
                  disabled={followUpSaving}
                >
                  {followUpSaving ? '保存中…' : '记录随访并关闭提示'}
                </button>
              </>
            ) : null}

            {alert.severity !== 'S2' && alert.status === 'open' ? (
              <>
                <label className="field">
                  <span>处置动作</span>
                  <select className="input" value={action} onChange={(e) => setAction(e.target.value)}>
                    {ACTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>备注（必填）</span>
                  <textarea
                    className="input textarea"
                    rows={4}
                    id="alert-ack-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="例如：已电话联系患者，复测 178/104，安排今日门诊。"
                  />
                </label>
                <button className="button primary block" type="button" onClick={acknowledge} disabled={saving}>
                  {saving ? '保存中…' : '认领并记录'}
                </button>
              </>
            ) : null}

            {alert.severity !== 'S2' && alert.status === 'acknowledged' ? (
              <>
                <label className="field">
                  <span>关闭结果</span>
                  <select
                    className="input"
                    value={disposition}
                    onChange={(e) => setDisposition(e.target.value)}
                  >
                    {DISPOSITIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>关闭说明（必填）</span>
                  <textarea
                    className="input textarea"
                    rows={4}
                    id="alert-close-note"
                    value={closeNote}
                    onChange={(e) => setCloseNote(e.target.value)}
                    placeholder="记录复测结果、转诊/就诊安排、患者反馈。"
                  />
                </label>
                <button className="button primary block" type="button" onClick={close} disabled={saving}>
                  {saving ? '保存中…' : '关闭预警'}
                </button>
              </>
            ) : null}

            {alert.status === 'closed' ? (
              <div className="closed-box">
                <strong>已关闭</strong>
                <p className="muted small">
                  结果：{dispositionLabel(alert.disposition)}
                </p>
                <p className="muted small">说明：{alert.closeNote ?? '—'}</p>
                <p className="muted small">关闭时间：{formatDateTime(alert.closedAt)}</p>
              </div>
            ) : null}

            {events.length ? (
              <div className="event-timeline">
                <h3>升级/处置事件</h3>
                {events.map((event) => {
                  const text = alertEventText(event);
                  return (
                    <div className="event-item" key={event.id}>
                      <strong>{text.title}</strong>
                      <span className="muted small">{text.detail}</span>
                      <span className="muted tiny">
                        {event.actorName ??
                          (event.actorId === 'system'
                            ? '系统'
                            : event.actorId ?? '系统')}{' '}
                        · {formatDateTime(event.createdAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}

            <Link className="button ghost block" to={`/patients/${alert.patientId}`}>
              查看患者 360
            </Link>
          </aside>
        </div>
      ) : null}
    </Layout>
  );
}
