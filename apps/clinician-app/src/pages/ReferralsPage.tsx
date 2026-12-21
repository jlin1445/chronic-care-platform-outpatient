import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type {
  AssignableUser,
  Referral,
  ReferralSlot,
} from '../api/types';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

const STATUS_LABEL: Record<string, string> = {
  sent: '待接收',
  accepted: '已接收',
  scheduled: '已预约',
  completed: '已完成',
  declined: '已拒绝',
};

const DIRECTION_LABEL: Record<string, string> = {
  up: '上转',
  down: '下转',
  peer: '同级',
};

function localDateTimeInput(value: string): string {
  const date = new Date(value);
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ReferralsPage() {
  const [items, setItems] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [assignees, setAssignees] = useState<AssignableUser[]>([]);
  const [slots, setSlots] = useState<ReferralSlot[]>([]);
  const [slotDepartment, setSlotDepartment] = useState('');
  const [slotAt, setSlotAt] = useState('');
  const [slotCapacity, setSlotCapacity] = useState('1');
  const [slotSaving, setSlotSaving] = useState(false);
  const [scheduleFor, setScheduleFor] = useState('');
  const [appointmentAt, setAppointmentAt] = useState('');
  const [toDepartment, setToDepartment] = useState('');
  const [toDoctorId, setToDoctorId] = useState('');
  const [reportFor, setReportFor] = useState('');
  const [reportMode, setReportMode] = useState<'complete' | 'return'>(
    'complete',
  );
  const [outcome, setOutcome] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [treatment, setTreatment] = useState('');
  const [medicationPlan, setMedicationPlan] = useState('');
  const [returnPlan, setReturnPlan] = useState('');
  const [followUpAt, setFollowUpAt] = useState('');

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [nextItems, nextAssignees, nextSlots] = await Promise.all([
        api.get<Referral[]>('/clinician/referrals/inbox'),
        api
          .get<AssignableUser[]>('/clinician/assignable-users')
          .catch(() => []),
        api.get<ReferralSlot[]>('/clinician/referral-slots').catch(() => []),
      ]);
      setItems(nextItems);
      setAssignees(nextAssignees);
      setSlots(nextSlots);
    } catch (err) {
      setError(err instanceof Error ? err.message : '转诊列表加载失败');
    } finally {
      setLoading(false);
    }
  }

  async function createSlot() {
    if (!slotDepartment.trim() || !slotAt) {
      setError('请填写科室和号源时间');
      return;
    }
    setSlotSaving(true);
    setError('');
    try {
      await api.post('/clinician/referral-slots', {
        department: slotDepartment.trim(),
        startsAt: new Date(slotAt).toISOString(),
        capacity: Number(slotCapacity) || 1,
      });
      setSlotDepartment('');
      setSlotAt('');
      setSlotCapacity('1');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '号源创建失败');
    } finally {
      setSlotSaving(false);
    }
  }

  async function accept(item: Referral) {
    setBusy(item.id);
    setError('');
    try {
      await api.post(`/clinician/referrals/${item.id}/accept`, {});
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '接收失败');
    } finally {
      setBusy('');
    }
  }

  async function schedule(item: Referral) {
    if (!appointmentAt) {
      setError('请选择预约时间');
      return;
    }
    setBusy(item.id);
    setError('');
    try {
      await api.post(
        `/clinician/referrals/${item.id}/${
          item.appointmentAt ? 'reschedule' : 'schedule'
        }`,
        {
          appointmentAt: new Date(appointmentAt).toISOString(),
          toDepartment: toDepartment.trim() || undefined,
          toDoctorId: toDoctorId || undefined,
        },
      );
      setScheduleFor('');
      setAppointmentAt('');
      setToDepartment('');
      setToDoctorId('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '预约失败');
    } finally {
      setBusy('');
    }
  }

  async function cancelAppointment(item: Referral) {
    const reason = prompt('取消预约原因：', '');
    if (!reason || reason.trim().length < 3) return;
    setBusy(item.id);
    setError('');
    try {
      await api.post(
        `/clinician/referrals/${item.id}/cancel-appointment`,
        { reason: reason.trim() },
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '取消预约失败');
    } finally {
      setBusy('');
    }
  }

  async function markVisit(item: Referral, action: 'check-in' | 'no-show') {
    let reason: string | undefined;
    if (action === 'no-show') {
      const entered = prompt('爽约原因（可选）：', '');
      if (entered === null) return;
      reason = entered.trim() || undefined;
    }
    setBusy(item.id);
    setError('');
    try {
      await api.post(`/clinician/referrals/${item.id}/${action}`, {
        ...(reason ? { reason } : {}),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '状态更新失败');
    } finally {
      setBusy('');
    }
  }

  async function submitReport(item: Referral) {
    if (outcome.trim().length < 3) {
      setError('请填写接诊结论（至少 3 个字）');
      return;
    }
    setBusy(item.id);
    setError('');
    try {
      await api.post(
        `/clinician/referrals/${item.id}/${
          reportMode === 'return' ? 'return' : 'complete'
        }`,
        {
          outcome: outcome.trim(),
          diagnosis: diagnosis.trim() || undefined,
          treatment: treatment.trim() || undefined,
          medicationPlan: medicationPlan.trim() || undefined,
          returnPlan:
            reportMode === 'return' ? returnPlan.trim() || undefined : undefined,
          followUpAt:
            reportMode === 'return' && followUpAt
              ? new Date(followUpAt).toISOString()
              : undefined,
        },
      );
      setReportFor('');
      setOutcome('');
      setDiagnosis('');
      setTreatment('');
      setMedicationPlan('');
      setReturnPlan('');
      setFollowUpAt('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '接诊报告保存失败');
    } finally {
      setBusy('');
    }
  }

  async function decline(item: Referral) {
    const reason = prompt('请输入拒绝理由：', '');
    if (!reason || reason.trim().length < 3) return;
    setBusy(item.id);
    setError('');
    try {
      await api.post(`/clinician/referrals/${item.id}/decline`, {
        reason: reason.trim(),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '拒绝失败');
    } finally {
      setBusy('');
    }
  }

  return (
    <Layout title="转诊接收">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {!loading && items.length === 0 ? (
        <Empty>当前机构没有待处理转诊。</Empty>
      ) : null}
      <details className="panel" style={{ marginBottom: 14 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
          号源管理（复约可选时段）
        </summary>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="field">
            <span>科室</span>
            <input
              className="input"
              value={slotDepartment}
              onChange={(event) => setSlotDepartment(event.target.value)}
              placeholder="如：心内科门诊"
            />
          </label>
          <label className="field">
            <span>号源时间</span>
            <input
              className="input"
              type="datetime-local"
              value={slotAt}
              onChange={(event) => setSlotAt(event.target.value)}
            />
          </label>
          <label className="field">
            <span>可约人数</span>
            <input
              className="input"
              type="number"
              min={1}
              max={100}
              value={slotCapacity}
              onChange={(event) => setSlotCapacity(event.target.value)}
            />
          </label>
          <button
            className="button primary"
            type="button"
            onClick={() => void createSlot()}
            disabled={slotSaving}
          >
            {slotSaving ? '创建中…' : '创建号源'}
          </button>
        </div>
        <div className="followup-list" style={{ marginTop: 10 }}>
          {slots.length === 0 ? (
            <p className="muted small">暂未创建号源。</p>
          ) : (
            slots.map((slot) => (
              <div className="followup-item" key={slot.id}>
                <div className="row-between">
                  <strong>
                    {formatDateTime(slot.startsAt)} · {slot.department}
                  </strong>
                  <span className="badge">
                    {slot.booked}/{slot.capacity}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </details>

      <div className="followup-list">
        {items.map((item) => (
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
              {item.urgency === 'urgent'
                ? '紧急'
                : item.urgency === 'emergency'
                  ? '急症'
                  : '常规'}{' '}
              · {item.reason}
            </p>
            <p className="muted tiny">
              患者 {item.patientId} · {formatDateTime(item.createdAt)}
            </p>
            {item.summary?.latestMeasurement ? (
              <p className="muted small">
                最近记录：{item.summary.latestMeasurement}
              </p>
            ) : null}
            {item.appointmentAt ? (
              <p className="small">
                预约：{formatDateTime(item.appointmentAt)}
                {item.toDepartment ? ` · ${item.toDepartment}` : ''}
                {item.appointmentStatus === 'cancelled'
                  ? '（已取消）'
                  : item.appointmentStatus === 'confirmed'
                    ? '（患者已确认）'
                    : ''}
                {item.visitStatus === 'checked_in'
                  ? ' · 已签到'
                  : item.visitStatus === 'visited'
                    ? ' · 已就诊'
                    : item.visitStatus === 'no_show'
                      ? ' · 爽约'
                      : ''}
              </p>
            ) : null}
            {item.appointmentAt &&
            item.appointmentStatus !== 'cancelled' &&
            !['visited', 'no_show', 'checked_in'].includes(
              item.visitStatus ?? '',
            ) ? (
              <div className="row-actions" style={{ marginTop: 6 }}>
                <button
                  className="button secondary small-button"
                  type="button"
                  onClick={() => void markVisit(item, 'check-in')}
                  disabled={busy === item.id}
                >
                  签到
                </button>
                <button
                  className="button ghost small-button"
                  type="button"
                  onClick={() => void markVisit(item, 'no-show')}
                  disabled={busy === item.id}
                >
                  标记爽约
                </button>
              </div>
            ) : null}
            {item.rebookStatus === 'pending' ? (
              <div className="alert alert-info" style={{ margin: '6px 0' }}>
                <strong>患者申请复约</strong>
                <p className="small" style={{ margin: '4px 0 0' }}>
                  {item.rebookPreferredAt
                    ? formatDateTime(item.rebookPreferredAt)
                    : '时间待定'}
                  {item.rebookNote ? ` · ${item.rebookNote}` : ''}
                </p>
                <div className="row-actions" style={{ marginTop: 6 }}>
                  <button
                    className="button ghost small-button"
                    type="button"
                    onClick={() => {
                      const reason = prompt('拒绝复约原因：', '');
                      if (!reason || reason.trim().length < 3) return;
                      setBusy(item.id);
                      setError('');
                      void api
                        .post(
                          `/clinician/referrals/${item.id}/rebook/decline`,
                          { reason: reason.trim() },
                        )
                        .then(() => load())
                        .catch((err: unknown) =>
                          setError(
                            err instanceof Error
                              ? err.message
                              : '拒绝复约失败',
                          ),
                        )
                        .finally(() => setBusy(''));
                    }}
                    disabled={busy === item.id}
                  >
                    拒绝复约
                  </button>
                </div>
              </div>
            ) : null}
            {item.noShowReason ? (
              <p className="muted small">爽约原因：{item.noShowReason}</p>
            ) : null}
            {item.appointmentAt && item.appointmentStatus !== 'cancelled' ? (
              <div className="row-actions" style={{ marginTop: 6 }}>
                <button
                  className="button ghost small-button"
                  type="button"
                  onClick={() => {
                    setScheduleFor(scheduleFor === item.id ? '' : item.id);
                    setAppointmentAt(
                      item.rebookStatus === 'pending' &&
                        item.rebookPreferredAt
                        ? localDateTimeInput(item.rebookPreferredAt)
                        : '',
                    );
                    setToDepartment(item.toDepartment ?? '');
                    setToDoctorId(item.toDoctorId ?? '');
                  }}
                >
                  改约
                </button>
                <button
                  className="button danger small-button"
                  type="button"
                  onClick={() => void cancelAppointment(item)}
                  disabled={busy === item.id}
                >
                  取消预约
                </button>
              </div>
            ) : null}
            {['sent', 'accepted'].includes(item.status) ? (
              <button
                className="button ghost small-button"
                type="button"
                onClick={() => {
                  setScheduleFor(scheduleFor === item.id ? '' : item.id);
                  setAppointmentAt('');
                  setToDepartment('');
                  setToDoctorId('');
                }}
              >
                {scheduleFor === item.id ? '收起预约' : '预约接诊'}
              </button>
            ) : null}
            {scheduleFor === item.id ? (
              <div className="form-grid" style={{ marginTop: 8 }}>
                <label className="field">
                  <span>预约时间</span>
                  <input
                    className="input"
                    type="datetime-local"
                    value={appointmentAt}
                    onChange={(event) => setAppointmentAt(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>接收科室</span>
                  <input
                    className="input"
                    value={toDepartment}
                    onChange={(event) => setToDepartment(event.target.value)}
                    placeholder="如：心内科门诊"
                  />
                </label>
                <label className="field">
                  <span>接诊医生</span>
                  <select
                    className="input"
                    value={toDoctorId}
                    onChange={(event) => setToDoctorId(event.target.value)}
                  >
                    <option value="">暂不指定</option>
                    {assignees.map((doctor) => (
                      <option key={doctor.id} value={doctor.id}>
                        {doctor.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="button primary"
                  type="button"
                  onClick={() => void schedule(item)}
                  disabled={busy === item.id}
                >
                  保存预约
                </button>
              </div>
            ) : null}
            {item.status === 'sent' ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="button primary small-button"
                  type="button"
                  onClick={() => void accept(item)}
                  disabled={busy === item.id}
                >
                  接收
                </button>
                <button
                  className="button secondary small-button"
                  type="button"
                  onClick={() => void decline(item)}
                  disabled={busy === item.id}
                >
                  拒绝
                </button>
              </div>
            ) : null}
            {['accepted', 'scheduled'].includes(item.status) ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="button secondary small-button"
                  type="button"
                  onClick={() => {
                    setReportFor(item.id);
                    setReportMode('complete');
                  }}
                  disabled={busy === item.id}
                >
                  填写接诊报告
                </button>
                <button
                  className="button primary small-button"
                  type="button"
                  onClick={() => {
                    setReportFor(item.id);
                    setReportMode('return');
                  }}
                  disabled={busy === item.id}
                >
                  完成并转回社区
                </button>
              </div>
            ) : null}
            {reportFor === item.id ? (
              <div className="form-grid" style={{ marginTop: 8 }}>
                <label className="field">
                  <span>接诊结论</span>
                  <textarea
                    className="input textarea"
                    rows={2}
                    value={outcome}
                    onChange={(event) => setOutcome(event.target.value)}
                    placeholder="如：血压控制不佳，已调整用药"
                  />
                </label>
                <label className="field">
                  <span>诊断</span>
                  <input
                    className="input"
                    value={diagnosis}
                    onChange={(event) => setDiagnosis(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>处理意见</span>
                  <textarea
                    className="input textarea"
                    rows={2}
                    value={treatment}
                    onChange={(event) => setTreatment(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>用药调整</span>
                  <textarea
                    className="input textarea"
                    rows={2}
                    value={medicationPlan}
                    onChange={(event) => setMedicationPlan(event.target.value)}
                  />
                </label>
                {reportMode === 'return' ? (
                  <>
                    <label className="field">
                      <span>下转计划</span>
                      <textarea
                        className="input textarea"
                        rows={2}
                        value={returnPlan}
                        onChange={(event) => setReturnPlan(event.target.value)}
                        placeholder="社区随访、用药核对、康复建议"
                      />
                    </label>
                    <label className="field">
                      <span>社区随访时间</span>
                      <input
                        className="input"
                        type="datetime-local"
                        value={followUpAt}
                        onChange={(event) => setFollowUpAt(event.target.value)}
                      />
                    </label>
                  </>
                ) : null}
                <button
                  className="button primary"
                  type="button"
                  onClick={() => void submitReport(item)}
                  disabled={busy === item.id}
                >
                  {reportMode === 'return' ? '保存并转回社区' : '保存接诊报告'}
                </button>
              </div>
            ) : null}
            {item.diagnosis || item.treatment || item.returnPlan ? (
              <div className="muted small">
                {item.diagnosis ? <p>诊断：{item.diagnosis}</p> : null}
                {item.treatment ? <p>处理：{item.treatment}</p> : null}
                {item.returnPlan ? <p>下转计划：{item.returnPlan}</p> : null}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </Layout>
  );
}
