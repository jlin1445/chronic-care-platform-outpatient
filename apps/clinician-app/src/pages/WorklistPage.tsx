import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type {
  Alert,
  AssignableUser,
  EscalationPolicy,
  PatientSummary,
  Worklist,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading, SeverityBadge, StatusBadge } from '../components/ui';
import { diseaseLabel, formatDateTime, triggerSummary } from '../core/format';
import { slaText, sortAlerts } from '../core/severity';

export function WorklistPage() {
  const { user, logout } = useAuth();
  const [worklist, setWorklist] = useState<Worklist | null>(null);
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [policy, setPolicy] = useState<EscalationPolicy | null>(null);
  const [assignees, setAssignees] = useState<AssignableUser[]>([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [alertFilter, setAlertFilter] = useState<
    'all' | 'mine' | 'unassigned'
  >('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [runningEscalations, setRunningEscalations] = useState(false);
  const [runningFollowUps, setRunningFollowUps] = useState(false);
  const [resolvingPartnerId, setResolvingPartnerId] = useState('');
  const [notice, setNotice] = useState('');
  const [partnerTasks, setPartnerTasks] = useState<
    Array<{
      id: string;
      patientId: string;
      patientName?: string;
      title: string;
      dueAt: string;
      status: string;
      memberName?: string;
    }>
  >([]);
  const [lifestyleAdherence, setLifestyleAdherence] = useState<
    Array<{
      id: string;
      patientId: string;
      patientName?: string;
      completionRate: number;
      recordedDays: number;
      reviewAt?: string;
    }>
  >([]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load(manual = false) {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const [nextWorklist, nextPatients, nextPolicy, nextAssignees, nextAdherence, nextPartnerTasks] =
        await Promise.all([
          api.get<Worklist>('/clinician/worklist'),
          api.get<PatientSummary[]>('/clinician/patients'),
          api.get<EscalationPolicy>('/clinician/escalation-policy'),
          api
            .get<AssignableUser[]>('/clinician/assignable-users')
            .catch(() => []),
          api
            .get<Array<{
              id: string;
              patientId: string;
              patientName?: string;
              completionRate: number;
              recordedDays: number;
              reviewAt?: string;
            }>>('/clinician/lifestyle-prescriptions/adherence')
            .catch(() => []),
          api
            .get<Array<{
              id: string;
              patientId: string;
              patientName?: string;
              title: string;
              dueAt: string;
              status: string;
              memberName?: string;
            }>>('/clinician/partner-follow-up-tasks')
            .catch(() => []),
        ]);
      setLifestyleAdherence(nextAdherence);
      setPartnerTasks(nextPartnerTasks);
      setWorklist(nextWorklist);
      setPatients(nextPatients);
      setPolicy(nextPolicy);
      setAssignees(nextAssignees);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(err instanceof Error ? err.message : '工作台加载失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function batchClaimAlerts() {
    const ids = [...alerts, ...followUps].map((item) => item.id);
    if (!ids.length) return;
    if (
      !window.confirm(
        `确认认领当前 ${ids.length} 条预警？只会认领，不会关闭。`,
      )
    ) {
      return;
    }
    setNotice('');
    try {
      const result = await api.post<{ claimed: number; skipped: number }>(
        '/clinician/alerts/batch-claim',
        { alertIds: ids },
      );
      setNotice(
        `已认领 ${result.claimed} 条预警${
          result.skipped ? `，跳过 ${result.skipped} 条` : ''
        }。`,
      );
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量认领失败');
    }
  }

  async function batchAssignAlerts() {
    const ids = [...alerts, ...followUps].map((item) => item.id);
    if (!ids.length || !assigneeId) return;
    const target = assignees.find((item) => item.id === assigneeId);
    if (
      !window.confirm(
        `确认将 ${ids.length} 条预警转派给 ${target?.name ?? '所选医护'}？`,
      )
    ) {
      return;
    }
    setNotice('');
    try {
      const result = await api.post<{
        assigned: number;
        skipped: number;
        assigneeName: string;
      }>('/clinician/alerts/batch-assign', {
        alertIds: ids,
        assigneeId,
      });
      setNotice(
        `已转派 ${result.assigned} 条给 ${result.assigneeName}${
          result.skipped ? `，跳过 ${result.skipped} 条` : ''
        }。`,
      );
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量转派失败');
    }
  }

  async function runEscalations() {
    setRunningEscalations(true);
    setNotice('');
    try {
      const result = await api.post<{
        notified: Array<{ alertId: string; status: string }>;
      }>('/clinician/escalations/run', {});
      setNotice(
        result.notified.length
          ? `已处理 ${result.notified.length} 条 S0 通知（console/webhook 适配器）。`
          : '没有需要发送的新通知。',
      );
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '升级检查失败');
    } finally {
      setRunningEscalations(false);
    }
  }

  async function resolvePartnerEscalation(
    id: string,
    disposition: 'contacted' | 'follow_up' | 'no_action',
  ) {
    const labels = {
      contacted: '已联系患者',
      follow_up: '转随访',
      no_action: '无需处理',
    };
    const note = window.prompt(`${labels[disposition]}：请填写处理备注`, '');
    if (!note?.trim()) return;
    setResolvingPartnerId(id);
    setNotice('');
    try {
      await api.post(`/clinician/partner-escalations/${id}/resolve`, {
        disposition,
        note: note.trim(),
        ...(disposition === 'follow_up' ? { followUpType: 'phone' } : {}),
      });
      setNotice(
        disposition === 'follow_up'
          ? '已处理合作方升级并生成随访记录。'
          : '已处理合作方升级。',
      );
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '处理合作方升级失败');
    } finally {
      setResolvingPartnerId('');
    }
  }

  async function claimTransferFollowUp(requestId: string) {
    setNotice('');
    try {
      await api.post(`/clinician/transfer-follow-ups/${requestId}/claim`, {});
      setNotice('已认领首次随访任务，将由你负责完成。');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '认领失败');
    }
  }

  async function runFollowUpEscalations() {
    setRunningFollowUps(true);
    setNotice('');
    try {
      const result = await api.post<{
        overdue: number;
        escalated: Array<{ alertId: string; assignedToName: string | null }>;
        onCall: { name: string; userId: string | null };
      }>('/clinician/follow-ups/run', {});
      setNotice(
        result.escalated.length
          ? `已升级 ${result.escalated.length} 条 S2 随访，分配给 ${result.escalated[0].assignedToName ?? result.onCall.name}。`
          : `没有逾期的 S2 随访。当前值班：${result.onCall.name}。`,
      );
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'S2 逾期检查失败');
    } finally {
      setRunningFollowUps(false);
    }
  }

  const matchesAlertFilter = (alert: Alert) =>
    alertFilter === 'mine'
      ? alert.assignedTo === user?.id
      : alertFilter === 'unassigned'
        ? !alert.assignedTo
        : true;
  const alerts = sortAlerts(worklist?.urgent ?? []).filter(
    matchesAlertFilter,
  );
  const followUps = sortAlerts(worklist?.followUps ?? []).filter(
    matchesAlertFilter,
  );
  const transferFollowUps = worklist?.transferFollowUps ?? [];
  const coManagedAlerts = worklist?.coManagedAlerts ?? [];
  const coManagedPatients = worklist?.coManagedPatients ?? [];
  const recentClosed = worklist?.recentClosed ?? [];
  const partnerEscalations = worklist?.partnerEscalations ?? [];
  const counts = worklist?.counts ?? {
    s0: 0,
    s1: 0,
    s2: 0,
    s2Overdue: 0,
    overdue: 0,
    open: 0,
  };
  const workbench = worklist?.workbench;

  return (
    <Layout title="预警工作台">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      ) : null}

      {!loading ? (
        <>
          <div className="stat-grid">
            <div className="stat-card s0">
              <span>S0 急症</span>
              <strong>{counts.s0}</strong>
              <small>未认领 · 立即处置</small>
            </div>
            <div className="stat-card s1">
              <span>S1 当日</span>
              <strong>{counts.s1}</strong>
              <small>未认领 · 4 小时内</small>
            </div>
            <div className={`stat-card${counts.s2Overdue > 0 ? ' s2-overdue' : ''}`}>
              <span>S2 随访</span>
              <strong>{counts.s2}</strong>
              <small>
                {counts.s2Overdue > 0
                  ? `${counts.s2Overdue} 条已逾期`
                  : '体重变化等提示'}
              </small>
            </div>
            <div className="stat-card">
              <span>待处理</span>
              <strong>{counts.open}</strong>
              <small>全部开放预警</small>
            </div>
            <div className="stat-card">
              <span>在管患者</span>
              <strong>{patients.length}</strong>
              <small>当前租户</small>
            </div>
          </div>

          <div className="workbench-batch">
            <div className="row-actions">
              <span className="muted small">预警范围</span>
              {(
                [
                  ['all', '全部'],
                  ['mine', '我的'],
                  ['unassigned', '未分配'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`button small-button ${
                    alertFilter === value ? 'primary' : 'secondary'
                  }`}
                  onClick={() => setAlertFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="row-actions">
              <select
                className="input"
                value={assigneeId}
                onChange={(event) => setAssigneeId(event.target.value)}
                aria-label="选择转派医护"
              >
                <option value="">选择转派医护</option>
                {assignees.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.role === 'specialist' ? '（专科）' : '（全科）'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button secondary"
                onClick={() => void batchAssignAlerts()}
                disabled={!assigneeId || !(alerts.length + followUps.length)}
              >
                批量转派（{alerts.length + followUps.length}）
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => void batchClaimAlerts()}
                disabled={!(alerts.length + followUps.length)}
              >
                批量认领（{alerts.length + followUps.length}）
              </button>
            </div>
          </div>

          {workbench ? (
            <section className="panel workbench-panel">
              <div className="panel-header">
                <div>
                  <h2>今日待办</h2>
                  <p>预警之外，随访、复测和待签事项也集中在这里。</p>
                </div>
                <span className="muted tiny">实时统计</span>
              </div>
              <div className="workbench-grid">
                <Link
                  className="workbench-card"
                  to={
                    workbench.dueFollowUps.patients[0]
                      ? `/patients/${workbench.dueFollowUps.patients[0].patientId}`
                      : '/patients'
                  }
                >
                  <span>随访到期</span>
                  <strong>{workbench.dueFollowUps.count}</strong>
                  <small>按计划应完成</small>
                </Link>
                <Link
                  className="workbench-card"
                  to={
                    workbench.waistRetests.patients[0]
                      ? `/patients/${workbench.waistRetests.patients[0].patientId}`
                      : '/patients'
                  }
                >
                  <span>腰围复测</span>
                  <strong>{workbench.waistRetests.count}</strong>
                  <small>待患者完成</small>
                </Link>
                <Link className="workbench-card" to="/patients">
                  <span>待签管理计划</span>
                  <strong>{workbench.unsignedCarePlans}</strong>
                  <small>草稿/待审批</small>
                </Link>
                <Link className="workbench-card" to="/referrals">
                  <span>待处理转诊</span>
                  <strong>{workbench.pendingReferrals}</strong>
                  <small>已发出未接收</small>
                </Link>
                <Link className="workbench-card" to="/patients">
                  <span>待核验报告</span>
                  <strong>{workbench.unverifiedDocuments}</strong>
                  <small>患者上传资料</small>
                </Link>
                <Link
                  className="workbench-card"
                  to="/lab-reviews"
                >
                  <span>待录入检验</span>
                  <strong>{workbench.pendingLabReviews.count}</strong>
                  <small>报告待结构化</small>
                </Link>
              </div>
              {workbench.dueFollowUps.patients.length ||
              workbench.waistRetests.patients.length ||
              workbench.pendingLabReviews.patients.length ? (
                <div className="workbench-patients">
                  {[
                    ...workbench.dueFollowUps.patients.map((item) => ({
                      ...item,
                      reason: '随访到期',
                    })),
                    ...workbench.waistRetests.patients.map((item) => ({
                      ...item,
                      reason: '腰围复测',
                    })),
                    ...workbench.pendingLabReviews.patients.map((item) => ({
                      ...item,
                      reason: '待录入检验',
                    })),
                  ]
                    .sort(
                      (a, b) =>
                        new Date(a.nextAt || 0).getTime() -
                        new Date(b.nextAt || 0).getTime(),
                    )
                    .slice(0, 6)
                    .map((item) => (
                      <Link
                        key={`${item.reason}-${item.patientId}`}
                        className="workbench-patient"
                        to={`/patients/${item.patientId}`}
                      >
                        <span>
                          <strong>{item.name}</strong>
                          <small>
                            {item.reason}
                            {item.nextAt
                              ? ` · ${formatDateTime(item.nextAt)}`
                              : ''}
                          </small>
                        </span>
                        <span className="count-badge">{item.count}</span>
                      </Link>
                    ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {policy?.onCallCurrent ? (
            <div className="oncall-bar">
              <div>
                <strong>当前值班：{policy.onCallCurrent.name}</strong>
                <span>
                  {policy.onCallCurrent.phone ?? '电话未配置'} · SLA{' '}
                  {policy.ackSlaMinutes} 分钟
                </span>
              </div>
              <span className="muted tiny">通知渠道按机构值班安排执行</span>
            </div>
          ) : null}

          {transferFollowUps.length ? (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>新转入患者首次随访</h2>
                  <p>患者转机构接收后 7 天内完成首次随访。</p>
                </div>
              </div>
              <div className="alert-list">
                {transferFollowUps.map((item) => (
                  <Link
                    key={item.requestId}
                    className="alert-row"
                    to={`/patients/${item.patientId}`}
                  >
                    <div>
                      <strong>{item.patientName}</strong>
                      <p>
                        转入时间 {formatDateTime(item.acceptedAt)} · 首访截止{' '}
                        {formatDateTime(item.dueAt)}
                        {item.assigneeName ? ` · 负责医护：${item.assigneeName}` : ''}
                        {item.escalationCount
                          ? ` · 已升级 ${item.escalationCount} 次`
                          : ''}
                      </p>
                    </div>
                    <div className="row-actions">
                      {!item.assignedToMe ? (
                        <button
                          type="button"
                          className="button secondary small-button"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void claimTransferFollowUp(item.requestId);
                          }}
                        >
                          认领任务
                        </button>
                      ) : null}
                      <span
                        className={`status ${item.overdue ? 'status-open' : 'status-acknowledged'}`}
                      >
                        {item.assignedToMe ? '我的任务' : item.overdue ? '已超时' : '待认领'}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {coManagedPatients.length ? (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>共管患者</h2>
                  <p>其他机构管理、当前机构参与共管的患者。</p>
                </div>
              </div>
              <div className="co-managed-patient-list">
                {coManagedPatients.map((patient) => (
                  <Link
                    key={`co-managed-patient-${patient.id}`}
                    className="co-managed-patient"
                    to={`/patients/${patient.id}`}
                  >
                    <div>
                      <strong>{patient.displayName}</strong>
                      <p className="muted small">
                        {patient.diseases.length
                          ? patient.diseases.map(diseaseLabel).join('、')
                          : '未记录疾病'}
                      </p>
                      <p className="muted tiny">
                        管理：{patient.managingOrgName ?? '未绑定'} · 最近记录：
                        {patient.lastMeasurementAt
                          ? formatDateTime(patient.lastMeasurementAt)
                          : '无'}
                      </p>
                    </div>
                    <span
                      className={`count-badge${patient.openAlerts ? ' danger' : ''}`}
                    >
                      {patient.openAlerts} 预警
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {coManagedAlerts.length ? (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>共管患者预警</h2>
                  <p>这些患者由其他机构管理，当前机构拥有共管授权。</p>
                </div>
              </div>
              <div className="alert-list">
                {coManagedAlerts.map((alert) => (
                  <Link
                    key={`co-managed-${alert.id}`}
                    className={`alert-row alert-${alert.severity}`}
                    to={`/alerts/${alert.id}`}
                  >
                    <div className="alert-row-main">
                      <div className="row-between">
                        <strong>{alert.patientName ?? alert.patientId}</strong>
                        <SeverityBadge severity={alert.severity} />
                      </div>
                      <span className="muted small">{triggerSummary(alert.trigger)}</span>
                      <span className="muted tiny">
                        {formatDateTime(alert.createdAt)}
                      </span>
                    </div>
                    <span className="access-tag co-managed">共管</span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>需要优先处理</h2>
                <p>按 S0 → S1 排序；S0 不可静默关闭。</p>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="button secondary"
                  onClick={runEscalations}
                  disabled={runningEscalations}
                >
                  {runningEscalations ? '检查中…' : '运行超时升级'}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => load(true)}
                  disabled={refreshing}
                >
                  {refreshing ? '刷新中…' : '刷新'}
                </button>
              </div>
            </div>

            {alerts.length === 0 ? (
              <Empty>当前没有 S0/S1 预警。患者端产生异常后会出现在这里。</Empty>
            ) : (
              <div className="alert-list">
                {alerts.map((alert) => (
                  <AlertRow key={alert.id} alert={alert} />
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>随访提示</h2>
                <p>S2 提示不进入 S0/S1 急救队列；请结合体重、症状和复诊计划处理。</p>
              </div>
              <button
                type="button"
                className="button secondary"
                onClick={runFollowUpEscalations}
                disabled={runningFollowUps}
              >
                {runningFollowUps ? '检查中…' : '检查 S2 逾期'}
              </button>
            </div>
            {followUps.length === 0 ? (
              <Empty>当前没有体重变化等随访提示。</Empty>
            ) : (
              <div className="alert-list">
                {followUps.map((alert) => (
                  <AlertRow key={alert.id} alert={alert} />
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>合作方跟进任务</h2>
                <p>合作方负责的执行跟进任务；医护可查看逾期情况，不替代临床判断。</p>
              </div>
            </div>
            {partnerTasks.length === 0 ? (
              <Empty>当前没有合作方跟进任务。</Empty>
            ) : (
              <div className="stack">
                {partnerTasks.slice(0, 8).map((task) => {
                  const overdue =
                    new Date(task.dueAt).getTime() < Date.now() &&
                    task.status !== 'completed';
                  return (
                    <Link
                      key={task.id}
                      to={`/patients/${task.patientId}`}
                      className="workbench-patient"
                    >
                      <span>
                        <strong>{task.patientName ?? task.patientId}</strong>
                        <small>{task.title}</small>
                      </span>
                      <span
                        className={`badge ${overdue ? 'badge-warning' : 'badge-info'}`}
                      >
                        {overdue
                          ? '已逾期'
                          : task.status === 'in_progress'
                            ? '跟进中'
                            : '待开始'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>生活方式处方依从性</h2>
                <p>近 28 天患者逐领域完成情况；完成率低或未记录的患者优先跟进。</p>
              </div>
              <Link to="/partner-suggestions" className="button ghost small-button">
                查看处方
              </Link>
            </div>
            {lifestyleAdherence.length === 0 ? (
              <Empty>当前没有需要跟进的处方依从性问题。</Empty>
            ) : (
              <div className="stack">
                {lifestyleAdherence
                  .filter((item) => item.completionRate < 50 || item.recordedDays === 0)
                  .slice(0, 8)
                  .map((item) => (
                    <Link
                      key={item.id}
                      to={`/patients/${item.patientId}`}
                      className="workbench-patient"
                    >
                      <span>
                        <strong>{item.patientName ?? item.patientId}</strong>
                        <small>
                          完成率 {item.completionRate}% · 记录 {item.recordedDays} 天
                        </small>
                      </span>
                      <span className="muted tiny">
                        {item.reviewAt ? `复评 ${item.reviewAt}` : '未设复评'}
                      </span>
                    </Link>
                  ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>合作方升级</h2>
                <p>第三方健康管理机构提交的服务升级，由医护决定是否处理。</p>
              </div>
            </div>
            {partnerEscalations.length === 0 ? (
              <Empty>当前没有合作方升级。</Empty>
            ) : (
              <div className="alert-list">
                {partnerEscalations.map((item) => (
                  <div key={item.id} className="partner-escalation">
                    <Link
                      to={`/patients/${item.patientId}`}
                      className="alert-row alert-S2"
                    >
                      <span className="severity S2">
                        {item.urgency === 'urgent' ? '加急' : '常规'}
                      </span>
                      <div className="alert-row-main">
                        <div className="row-between">
                          <strong>
                            {item.patientName ?? item.patientId}
                          </strong>
                          <span className="muted tiny">
                            {item.partnerOrgName ?? item.partnerOrgId}
                          </span>
                        </div>
                        <span className="alert-message">{item.reason}</span>
                        <span className="muted tiny">
                          {item.note} · {formatDateTime(item.createdAt)}
                        </span>
                      </div>
                    </Link>
                    <div className="row-actions partner-escalation-actions">
                      <button
                        type="button"
                        className="button secondary"
                        disabled={resolvingPartnerId === item.id}
                        onClick={() =>
                          resolvePartnerEscalation(item.id, 'contacted')
                        }
                      >
                        已联系
                      </button>
                      <button
                        type="button"
                        className="button primary"
                        disabled={resolvingPartnerId === item.id}
                        onClick={() =>
                          resolvePartnerEscalation(item.id, 'follow_up')
                        }
                      >
                        转随访
                      </button>
                      <button
                        type="button"
                        className="button ghost"
                        disabled={resolvingPartnerId === item.id}
                        onClick={() =>
                          resolvePartnerEscalation(item.id, 'no_action')
                        }
                      >
                        无需处理
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>最近关闭</h2>
                <p>关闭后的预警不再进入急救/随访队列，但保留可追溯记录。</p>
              </div>
              <Link to="/history" className="button ghost">
                查看全部
              </Link>
            </div>
            {recentClosed.length === 0 ? (
              <Empty>还没有已关闭的预警。</Empty>
            ) : (
              <div className="history-list">
                {recentClosed.map((alert) => (
                  <Link
                    key={alert.id}
                    to={`/alerts/${alert.id}`}
                    className="history-row"
                  >
                    <SeverityBadge severity={alert.severity} />
                    <div>
                      <strong>{alert.patientName ?? alert.patientId}</strong>
                      <span className="muted small">
                        {alert.message}
                      </span>
                    </div>
                    <span className="muted tiny">
                      {formatDateTime(alert.closedAt ?? alert.createdAt)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>患者概览</h2>
                <p>点击进入患者 360；不展示无关个人信息。</p>
              </div>
              <Link to="/patients" className="button ghost">
                查看全部
              </Link>
            </div>
            <div className="patient-grid">
              {patients.slice(0, 6).map((patient) => (
                <Link key={patient.id} to={`/patients/${patient.id}`} className="patient-card">
                  <div className="patient-card-head">
                    <strong>{patient.displayName}</strong>
                    {patient.openAlerts > 0 ? (
                      <span className="count-badge">{patient.openAlerts} 预警</span>
                    ) : null}
                  </div>
                  <span className="muted small">
                    {patient.diseases.length ? patient.diseases.join(' · ') : '未记录疾病'}
                  </span>
                  <span className="muted tiny">
                    最近记录：{formatDateTime(patient.lastMeasurementAt)}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </Layout>
  );
}

function AlertRow({ alert }: { alert: Alert }) {
  const snoozed =
    alert.status !== 'closed' &&
    Boolean(alert.snoozedUntil) &&
    new Date(alert.snoozedUntil!).getTime() > Date.now();
  const overdue =
    alert.status !== 'closed' &&
    !snoozed &&
    new Date(alert.slaDueAt).getTime() < Date.now();
  return (
    <Link
      to={`/alerts/${alert.id}`}
      className={`alert-row alert-${alert.severity}${overdue ? ' alert-overdue' : ''}`}
    >
      <SeverityBadge severity={alert.severity} />
      <div className="alert-row-main">
        <div className="row-between">
          <strong>{alert.patientName ?? alert.patientId}</strong>
          {snoozed ? (
            <span className="status status-acknowledged">
              暂缓至 {formatDateTime(alert.snoozedUntil!)}
            </span>
          ) : (
            <StatusBadge status={alert.status} />
          )}
        </div>
        <span className="muted tiny">{alert.patientId}</span>
        <span className="alert-message">{alert.message}</span>
        <span className={`muted tiny${overdue ? ' overdue-text' : ''}`}>
          {alert.ruleId} · {triggerSummary(alert.trigger)} · {slaText(alert.slaDueAt)}
          {alert.assignedToName || alert.assignedTo
            ? ` · 责任：${alert.assignedToName ?? alert.assignedTo}`
            : ' · 未分配'}
          {overdue ? ' · 已超时' : ''}
        </span>
      </div>
      <span className="muted tiny">{formatDateTime(alert.createdAt)}</span>
    </Link>
  );
}
