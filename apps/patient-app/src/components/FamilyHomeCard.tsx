import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';

type Application = {
  status: 'pending' | 'approved' | 'rejected';
  rejectReason?: string;
};

type FamilyState = {
  application: Application | null;
  approved: boolean;
  members: Array<{ patientId: string }>;
};

export function FamilyHomeCard() {
  const navigate = useNavigate();
  const [application, setApplication] = useState<Application | null>(null);
  const [approved, setApproved] = useState(false);
  const [taskCount, setTaskCount] = useState(0);
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    let active = true;
    api
      .get<FamilyState>('/me/family')
      .then(async (result) => {
        if (!active) return;
        setApplication(result.application);
        setApproved(Boolean(result.approved));
        if (!result.approved) return;
        const [tasks, alerts] = await Promise.all([
          api
            .get<{ tasks: Array<{ status: string }> }>(
              '/me/family/tasks?status=all',
            )
            .catch(() => ({ tasks: [] })),
          api
            .get<{ alerts: unknown[] }>('/me/family/alerts?days=7')
            .catch(() => ({ alerts: [] })),
        ]);
        if (!active) return;
        setTaskCount(
          tasks.tasks.filter((task) =>
            ['pending', 'in_progress'].includes(task.status),
          ).length,
        );
        setAlertCount(alerts.alerts.length);
      })
      .catch(() => {
        // Keep the card usable; the family page shows a detailed error.
      });
    return () => {
      active = false;
    };
  }, []);

  const status = application?.status;
  const badge =
    status === 'approved'
      ? { text: '已开通', className: 'badge badge-success' }
      : status === 'pending'
        ? { text: '审核中', className: 'badge badge-warning' }
        : status === 'rejected'
          ? { text: '未通过', className: 'badge badge-danger' }
          : { text: '可申请', className: 'badge badge-info' };
  const button =
    status === 'approved'
      ? '进入家庭健康管理'
      : status === 'pending'
        ? '查看审核进度'
        : status === 'rejected'
          ? '查看原因并重新申请'
          : '申请开通家庭健康管理';
  const hint =
    status === 'approved'
      ? taskCount || alertCount
        ? `家人关怀：${taskCount} 项照护任务待处理，${alertCount} 条异常提醒需要关注。`
        : '已开通，可查看家人健康、照护任务和家庭周报。'
      : status === 'pending'
        ? '申请已提交，等待医疗机构管理员审核，审核通过后才能添加成员。'
        : status === 'rejected'
          ? application?.rejectReason || '申请未通过，可查看原因后重新申请。'
          : '申请开通后可添加家庭成员，互相查看健康信息和服务。';

  return (
    <section className="card family-home-card" aria-labelledby="family-home-title">
      <div className="row-between">
        <h2 className="card-title" id="family-home-title">
          家人关怀
        </h2>
        <span className={badge.className}>{badge.text}</span>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>{hint}</p>
      {approved ? (
        <div className="family-home-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate('/family')}
          >
            查看家人
            {taskCount || alertCount ? (
              <span className="family-home-dot" aria-label="有待处理事项">
                {taskCount + alertCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate('/record')}
          >
            记录健康
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate('/messages')}
          >
            消息
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => navigate('/family')}
        >
          {button}
        </button>
      )}
    </section>
  );
}
