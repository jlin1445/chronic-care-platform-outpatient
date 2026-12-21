import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type {
  PatientReferral,
  ReferralSlotOption,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

const STATUS_LABEL: Record<string, string> = {
  sent: '待接收',
  accepted: '已接收',
  scheduled: '已预约',
  completed: '已完成',
  declined: '已拒绝',
  cancelled: '已取消',
};

const DIRECTION_LABEL: Record<string, string> = {
  up: '上转',
  down: '下转',
  peer: '同级转诊',
};

export function ReferralsPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<PatientReferral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rebookFor, setRebookFor] = useState('');
  const [rebookAt, setRebookAt] = useState('');
  const [rebookNote, setRebookNote] = useState('');
  const [slots, setSlots] = useState<ReferralSlotOption[]>([]);
  const [slotId, setSlotId] = useState('');

  async function confirm(item: PatientReferral) {
    try {
      const updated = await api.post<PatientReferral>(
        `/me/referrals/${item.id}/confirm`,
        {},
      );
      setItems((current) =>
        current.map((entry) => (entry.id === item.id ? updated : entry)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '确认失败');
    }
  }

  async function cancel(item: PatientReferral) {
    const reason = window.prompt('取消预约原因（可选）', '');
    if (reason === null) return;
    try {
      const updated = await api.post<PatientReferral>(
        `/me/referrals/${item.id}/cancel`,
        { reason: reason.trim() || undefined },
      );
      setItems((current) =>
        current.map((entry) => (entry.id === item.id ? updated : entry)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '取消失败');
    }
  }

  async function openRebook(item: PatientReferral) {
    const next = rebookFor === item.id;
    setRebookFor(next ? '' : item.id);
    setSlotId('');
    setSlots([]);
    if (next) return;
    try {
      setSlots(
        await api.get<ReferralSlotOption[]>(
          `/me/referrals/${item.id}/slots`,
        ),
      );
    } catch {
      setSlots([]);
    }
  }

  async function requestRebook(item: PatientReferral) {
    if (!slotId && !rebookAt) {
      setError('请选择可约号源或希望复约的时间');
      return;
    }
    try {
      const updated = await api.post<PatientReferral>(
        `/me/referrals/${item.id}/rebook`,
        {
          slotId: slotId || undefined,
          preferredAt: slotId
            ? undefined
            : new Date(rebookAt).toISOString(),
          note: rebookNote.trim() || undefined,
        },
      );
      setItems((current) =>
        current.map((entry) => (entry.id === item.id ? updated : entry)),
      );
      setRebookFor('');
      setRebookAt('');
      setRebookNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '复约申请失败');
    }
  }

  useEffect(() => {
    let active = true;
    void api
      .get<PatientReferral[]>('/me/referrals')
      .then((data) => {
        if (active) setItems(data);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          navigate('/login', { replace: true });
          return;
        }
        if (active) setError(err instanceof Error ? err.message : '转诊加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [logout, navigate]);

  return (
    <AppFrame title="我的转诊">
      {error ? <ErrorBanner message={error} /> : null}
      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <section className="card">
          <p className="muted small">暂无转诊记录。</p>
        </section>
      ) : (
        <div className="stack">
          {items.map((item) => (
            <section className="card" key={item.id}>
              <div className="row-between">
                <h2 className="card-title">
                  {item.fromOrgName ?? item.fromOrgId} →{' '}
                  {item.toOrgName ?? item.toOrgId}
                </h2>
                <span className="badge">
                  {STATUS_LABEL[item.status] ?? item.status}
                </span>
              </div>
              <p className="muted small">
                {DIRECTION_LABEL[item.direction ?? ''] ?? '转诊'} ·{' '}
                {item.reason}
              </p>
              {item.appointmentAt ? (
                <div className="alert alert-info" style={{ margin: '8px 0' }}>
                  <strong>
                    预约时间
                    {item.appointmentStatus === 'cancelled'
                      ? '（已取消）'
                      : item.appointmentStatus === 'confirmed'
                        ? '（已确认）'
                        : ''}
                    {item.visitStatus === 'checked_in'
                      ? '（已签到）'
                      : item.visitStatus === 'visited'
                        ? '（已就诊）'
                        : item.visitStatus === 'no_show'
                          ? '（爽约）'
                          : ''}
                  </strong>
                  <p className="small" style={{ margin: '4px 0 0' }}>
                    {formatDateTime(item.appointmentAt)}
                    {item.toDepartment ? ` · ${item.toDepartment}` : ''}
                  </p>
                  {item.appointmentStatus === 'cancelled' ? (
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      取消原因：{item.appointmentCancelReason ?? '未说明'}
                    </p>
                  ) : (
                    <div className="row-actions" style={{ marginTop: 8 }}>
                      {item.appointmentStatus !== 'confirmed' ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => void confirm(item)}
                        >
                          确认按时到
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => void cancel(item)}
                      >
                        取消预约
                      </button>
                    </div>
                  )}
                </div>
              ) : null}
              {item.visitStatus === 'no_show' ||
              item.appointmentStatus === 'cancelled' ? (
                <div style={{ margin: '8px 0' }}>
                  {item.rebookStatus === 'pending' ? (
                    <p className="muted small">
                      复约申请已提交：{formatDateTime(item.rebookPreferredAt!)}
                      {item.rebookNote ? ` · ${item.rebookNote}` : ''}
                    </p>
                  ) : item.rebookStatus === 'accepted' ? (
                    <p className="small">
                      复约申请已接受，请按更新后的预约时间就诊。
                    </p>
                  ) : item.rebookStatus === 'declined' ? (
                    <p className="muted small">
                      复约申请未通过：{item.rebookDeclineReason ?? '未说明'}
                    </p>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void openRebook(item)}
                      >
                        {rebookFor === item.id ? '收起复约' : '申请复约'}
                      </button>
                      {rebookFor === item.id ? (
                        <div style={{ marginTop: 8 }}>
                          {slots.length ? (
                            <label className="field">
                              <span>可约号源</span>
                              <select
                                className="input"
                                value={slotId}
                                onChange={(event) =>
                                  setSlotId(event.target.value)
                                }
                              >
                                <option value="">选择号源</option>
                                {slots.map((slot) => (
                                  <option key={slot.id} value={slot.id}>
                                    {formatDateTime(slot.startsAt)} ·{' '}
                                    {slot.department}（余 {slot.remaining}）
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <p className="muted small">
                              暂无可选号源，可提交希望时间由医护协调。
                            </p>
                          )}
                          {!slotId ? (
                            <label className="field">
                              <span>希望复约时间</span>
                              <input
                                className="input"
                                type="datetime-local"
                                value={rebookAt}
                                onChange={(event) =>
                                  setRebookAt(event.target.value)
                                }
                              />
                            </label>
                          ) : null}
                          <label className="field">
                            <span>备注（可选）</span>
                            <input
                              className="input"
                              value={rebookNote}
                              onChange={(event) =>
                                setRebookNote(event.target.value)
                              }
                              placeholder="如：上午方便，需家属陪同"
                            />
                          </label>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => void requestRebook(item)}
                          >
                            提交复约申请
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
              {item.diagnosis ? (
                <p className="small">诊断：{item.diagnosis}</p>
              ) : null}
              {item.treatment ? (
                <p className="small">处理：{item.treatment}</p>
              ) : null}
              {item.returnPlan ? (
                <p className="small">下转计划：{item.returnPlan}</p>
              ) : null}
              {item.outcome ? (
                <p className="muted small">结论：{item.outcome}</p>
              ) : null}
              <p className="muted tiny">
                发起时间：{formatDateTime(item.createdAt)}
              </p>
            </section>
          ))}
        </div>
      )}
    </AppFrame>
  );
}
