import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { PatientTask } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

export function TasksPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<PatientTask[]>([]);
  const [status, setStatus] = useState<'open' | 'completed'>('open');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [responding, setResponding] = useState('');

  const responseLabels = {
    acknowledged: '我已知晓',
    reschedule: '需要改约',
    unavailable: '暂不方便',
  } as const;

  async function respond(
    taskId: string,
    response: 'acknowledged' | 'reschedule' | 'unavailable',
  ) {
    if (responding) return;
    setResponding(taskId);
    setError('');
    try {
      const result = await api.post<{
        taskId: string;
        response: 'acknowledged' | 'reschedule' | 'unavailable';
        respondedAt: string;
      }>(`/me/tasks/${taskId}/response`, { response });
      setTasks((items) =>
        items.map((item) =>
          item.id === taskId
            ? {
                ...item,
                patientResponse: {
                  response: result.response,
                  respondedAt: result.respondedAt,
                },
              }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '反馈提交失败');
    } finally {
      setResponding('');
    }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api
      .get<PatientTask[]>(`/me/tasks?status=${status}`)
      .then((data) => {
        if (active) setTasks(data);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          navigate('/login', { replace: true });
          return;
        }
        if (active) setError(err instanceof Error ? err.message : '任务加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [logout, navigate, status]);

  return (
    <AppFrame title="待办任务">
      {error ? <ErrorBanner message={error} /> : null}
      <div className="segmented" role="tablist" aria-label="任务状态">
        <button
          type="button"
          role="tab"
          aria-selected={status === 'open'}
          className={status === 'open' ? 'active' : ''}
          onClick={() => setStatus('open')}
        >
          待办
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={status === 'completed'}
          className={status === 'completed' ? 'active' : ''}
          onClick={() => setStatus('completed')}
        >
          历史
        </button>
      </div>
      {loading ? (
        <Loading />
      ) : tasks.length === 0 ? (
        <section className="card">
          <p className="muted small">
            {status === 'open'
              ? '当前没有待办任务。'
              : '还没有已完成的任务。'}
          </p>
        </section>
      ) : (
        <div className="stack">
          {tasks.map((task) => (
            <section className="card" key={task.id}>
              <div className="row-between">
                <h2 className="card-title">{task.title}</h2>
                <span
                  className={`badge ${task.overdue ? 'badge-warning' : ''}`}
                >
                  {task.overdue ? '已到期' : '待完成'}
                </span>
              </div>
              {task.description ? (
                <p className="muted small">{task.description}</p>
              ) : null}
              {task.patientResponse ? (
                <p className="muted small">
                  已反馈：{responseLabels[task.patientResponse.response]}
                  {task.patientResponse.note
                    ? `（${task.patientResponse.note}）`
                    : ''}
                  {' · '}
                  {formatDateTime(task.patientResponse.respondedAt)}
                </p>
              ) : null}
              <p className="muted tiny">
                {task.status === 'completed' && task.completedAt
                  ? `完成时间：${formatDateTime(task.completedAt)}`
                  : task.scheduledAt
                    ? `计划时间：${formatDateTime(task.scheduledAt)}`
                    : '未设置计划时间'}
                {task.status === 'open' && task.reminderCount > 0
                  ? ` · 已提醒 ${task.reminderCount} 次`
                  : ''}
              </p>
              {task.status === 'open' && !task.patientResponse ? (
                <div className="row-actions" style={{ gap: 6 }}>
                  {(
                    [
                      ['acknowledged', '我已知晓'],
                      ['reschedule', '需要改约'],
                      ['unavailable', '暂不方便'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="btn btn-ghost"
                      disabled={responding === task.id}
                      onClick={() => void respond(task.id, value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              {task.action?.type === 'record_weight' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('/record?type=weight')}
                >
                  {task.action.label}
                </button>
              ) : task.action?.type === 'record_blood_pressure' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('/record?type=blood_pressure')}
                >
                  {task.action.label}
                </button>
              ) : task.action?.type === 'upload_report' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('/documents')}
                >
                  {task.action.label}
                </button>
              ) : task.action?.type === 'contact_clinician' ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => navigate('/messages')}
                >
                  {task.action.label}
                </button>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </AppFrame>
  );
}
