import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Referral, ReferralTarget } from '../api/types';
import { ErrorBanner } from './ui';
import { formatDateTime } from '../core/format';

const STATUS_LABEL: Record<string, string> = {
  sent: '待接收',
  accepted: '已接收',
  scheduled: '已预约',
  completed: '已完成',
  declined: '已拒绝',
  cancelled: '已取消',
};

const URGENCY_LABEL: Record<string, string> = {
  routine: '常规',
  urgent: '紧急',
  emergency: '急症',
};

const DIRECTION_LABEL: Record<string, string> = {
  up: '上转',
  down: '下转',
  peer: '同级',
};

export function ReferralPanel({ patientId }: { patientId: string }) {
  const [items, setItems] = useState<Referral[]>([]);
  const [targets, setTargets] = useState<ReferralTarget[]>([]);
  const [open, setOpen] = useState(false);
  const [toOrgId, setToOrgId] = useState('');
  const [directionFilter, setDirectionFilter] = useState('all');
  const [urgency, setUrgency] = useState('routine');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  async function load() {
    try {
      const [nextItems, nextTargets] = await Promise.all([
        api.get<Referral[]>(`/clinician/patients/${patientId}/referrals`),
        api.get<ReferralTarget[]>('/clinician/referral-targets'),
      ]);
      setItems(nextItems);
      setTargets(nextTargets);
      const active = nextItems.find(
        (item) => item.status === 'sent' || item.status === 'accepted',
      );
      if (!toOrgId && nextTargets.length) {
        setToOrgId(active?.toOrgId ?? nextTargets[0].id);
      }
      if (directionFilter !== 'all') {
        const visible = nextTargets.filter(
          (target) => target.direction === directionFilter,
        );
        if (visible.length && !visible.some((target) => target.id === toOrgId)) {
          setToOrgId(visible[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '转诊信息加载失败');
    }
  }

  async function submit() {
    if (!toOrgId || reason.trim().length < 5) {
      setError('请选择目标机构，并填写至少 5 个字的转诊理由');
      return;
    }
    const active = items.find(
      (item) => item.status === 'sent' || item.status === 'accepted',
    );
    let confirmDifferentOrg = false;
    if (active && active.toOrgId !== toOrgId) {
      const ok = window.confirm(
        `该患者已有活动转诊至「${active.toOrgName ?? active.toOrgId}」。\n多专科应优先在同一机构完成，减少患者往返。\n如确需转到不同机构，请确认。`,
      );
      if (!ok) return;
      confirmDifferentOrg = true;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await api.post(`/clinician/patients/${patientId}/referrals`, {
        toOrgId,
        urgency,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
        confirmDifferentOrg,
      });
      setReason('');
      setNotes('');
      setOpen(false);
      setMessage('转诊已发出，等待接收机构处理。');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '转诊发送失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>转诊</h2>
          <p>上转、接收与结局记录；转诊不会自动关闭 S0/S1 预警。</p>
        </div>
        <button
          className="button secondary"
          type="button"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? '收起' : '发起转诊'}
        </button>
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {message ? <p className="muted small">{message}</p> : null}

      {open ? (
        <div style={{ marginTop: 12 }}>
          <label className="field">
            <span>转诊方向</span>
            <select
              className="input"
              value={directionFilter}
              onChange={(event) => {
                const value = event.target.value;
                setDirectionFilter(value);
                const visible =
                  value === 'all'
                    ? targets
                    : targets.filter((target) => target.direction === value);
                if (visible.length) setToOrgId(visible[0].id);
              }}
            >
              <option value="all">全部方向</option>
              <option value="up">上转</option>
              <option value="down">下转</option>
              <option value="peer">同级转诊</option>
            </select>
          </label>
          {items.some(
            (item) => item.status === 'sent' || item.status === 'accepted',
          ) ? (
            <p className="muted small" style={{ marginBottom: 0 }}>
              该患者已有活动转诊。多专科优先选择同一接收机构，减少往返；如确需不同机构，提交时会二次确认。
            </p>
          ) : null}
          <label className="field">
            <span>目标机构</span>
            <select
              className="input"
              value={toOrgId}
              onChange={(event) => setToOrgId(event.target.value)}
            >
              {targets
                .filter(
                  (target) =>
                    directionFilter === 'all' ||
                    target.direction === directionFilter,
                )
                .map((target) => (
                  <option key={target.id} value={target.id}>
                    {DIRECTION_LABEL[target.direction ?? ''] ?? '转诊'} ·{' '}
                    {target.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            <span>紧急程度</span>
            <select
              className="input"
              value={urgency}
              onChange={(event) => setUrgency(event.target.value)}
            >
              <option value="routine">常规</option>
              <option value="urgent">紧急</option>
              <option value="emergency">急症</option>
            </select>
          </label>
          <label className="field">
            <span>转诊理由</span>
            <textarea
              className="input textarea"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="例如：血压持续不达标，请专科评估"
            />
          </label>
          <label className="field">
            <span>补充说明</span>
            <textarea
              className="input textarea"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <button
            className="button primary"
            type="button"
            onClick={() => void submit()}
            disabled={saving}
          >
            发送转诊
          </button>
        </div>
      ) : null}

      <div className="followup-list" style={{ marginTop: 12 }}>
        {items.length === 0 ? (
          <p className="muted small">暂无转诊记录。</p>
        ) : (
          items.map((item) => (
            <article className="followup-item" key={item.id}>
              <div className="row-between">
                <strong>
                  {item.fromOrgName ?? item.fromOrgId} →{' '}
                  {item.toOrgName ?? item.toOrgId}
                </strong>
                <div className="row-actions">
                  {item.direction ? (
                    <span className="badge badge-info">
                      {DIRECTION_LABEL[item.direction]}
                    </span>
                  ) : null}
                  <span className="badge">
                    {STATUS_LABEL[item.status] ?? item.status}
                  </span>
                </div>
              </div>
              <p className="small" style={{ margin: '4px 0' }}>
                {URGENCY_LABEL[item.urgency] ?? item.urgency} · {item.reason}
              </p>
              {item.appointmentAt ? (
                <p className="small">
                  预约：{formatDateTime(item.appointmentAt)}
                  {item.toDepartment ? ` · ${item.toDepartment}` : ''}
                </p>
              ) : null}
              {item.outcome ? (
                <p className="muted small">结局：{item.outcome}</p>
              ) : null}
              {item.diagnosis ? (
                <p className="muted small">诊断：{item.diagnosis}</p>
              ) : null}
              {item.treatment ? (
                <p className="muted small">处理：{item.treatment}</p>
              ) : null}
              {item.returnPlan ? (
                <p className="muted small">下转计划：{item.returnPlan}</p>
              ) : null}
              <p className="muted tiny">
                {formatDateTime(item.createdAt)}
                {item.events?.length
                  ? ` · ${item.events.map((event) => event.action).join(' → ')}`
                  : ''}
              </p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
