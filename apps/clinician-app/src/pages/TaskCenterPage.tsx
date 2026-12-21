import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import type {
  Alert,
  CareGapOverview,
  PatientHandover,
  PatientSummary,
  Referral,
  Worklist,
} from '../api/types';

interface PartnerSuggestionTask {
  id: string;
  patientId: string;
  patientName: string;
  title: string;
  status: string;
  submittedAt?: string;
  highRisk?: boolean;
}

interface PendingLabReview {
  patientId: string;
  patientName: string;
  documentCount: number;
  latestAt: string;
  gapIds: string[];
}

interface PendingLabReviewsResponse {
  items: PendingLabReview[];
  total: number;
}

type TaskKind =
  | 'alert'
  | 'followup'
  | 'partner'
  | 'referral'
  | 'handover'
  | 'lab'
  | 'care_gap';

interface TaskItem {
  id: string;
  patientId: string;
  patientName: string;
  kind: TaskKind;
  title: string;
  detail: string;
  priority: number;
  badge: string;
  href: string;
  action: string;
  dueAt?: string;
  overdue?: boolean;
}

const KIND_LABELS: Record<TaskKind, string> = {
  alert: '预警',
  followup: '随访',
  partner: '合作方',
  referral: '转介',
  handover: '移交',
  lab: '检验',
  care_gap: '缺口',
};

const KIND_FILTERS: Array<{ value: 'all' | TaskKind; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'alert', label: '预警' },
  { value: 'followup', label: '随访' },
  { value: 'care_gap', label: '管理缺口' },
  { value: 'partner', label: '合作方建议' },
  { value: 'lab', label: '检验复核' },
  { value: 'referral', label: '转介' },
  { value: 'handover', label: '移交' },
];

const SEVERITY_RANK: Record<string, number> = {
  S0: 0,
  S1: 1,
  S2: 2,
  S3: 3,
};

function priorityLabel(rank: number) {
  if (rank <= 0) return { text: 'S0', className: 'badge danger' };
  if (rank === 1) return { text: 'S1', className: 'badge danger' };
  if (rank === 2) return { text: '优先', className: 'badge warn' };
  if (rank === 3) return { text: '关注', className: 'badge' };
  return { text: '常规', className: 'badge' };
}

function formatDue(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function TaskCenterPage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | TaskKind>('all');
  const [query, setQuery] = useState('');

  async function load(manual = false) {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const [
        alerts,
        worklist,
        suggestions,
        handovers,
        referrals,
        labs,
        careGaps,
        patients,
      ] = await Promise.all([
        api.get<Alert[]>('/clinician/alerts?status=open').catch(() => []),
        api.get<Worklist>('/clinician/worklist').catch(() => null),
        api
          .get<PartnerSuggestionTask[]>('/clinician/partner-suggestions')
          .catch(() => []),
        api
          .get<PatientHandover[]>('/clinician/handovers?status=pending')
          .catch(() => []),
        api.get<Referral[]>('/clinician/referrals/inbox').catch(() => []),
        api
          .get<PendingLabReviewsResponse>(
            '/clinician/knowledge/pending-lab-reviews?pageSize=50',
          )
          .catch(() => ({ items: [], total: 0 })),
        api
          .get<CareGapOverview>('/clinician/care-gaps/overview')
          .catch(() => null),
        api.get<PatientSummary[]>('/clinician/patients').catch(() => []),
      ]);

      const patientNames = new Map<string, string>(
        patients.map((patient) => [patient.id, patient.displayName]),
      );
      const items: TaskItem[] = [];

      for (const alert of alerts) {
        const severity = String(alert.severity ?? 'S3');
        const rank = SEVERITY_RANK[severity] ?? 4;
        items.push({
          id: `alert:${alert.id}`,
          patientId: alert.patientId,
          patientName: alert.patientName ?? patientNames.get(alert.patientId) ?? '患者',
          kind: 'alert',
          title: alert.message || `预警 ${severity}`,
          detail: `${severity} · ${alert.ruleId}${alert.assignedToName ? ` · 已指派 ${alert.assignedToName}` : ' · 待认领'}`,
          priority: rank,
          badge: severity,
          href: `/patients/${encodeURIComponent(alert.patientId)}#alerts-section`,
          action: '处理预警',
          dueAt: alert.slaDueAt,
          overdue: new Date(alert.slaDueAt).getTime() < Date.now(),
        });
      }

      const worklistDue = worklist?.workbench?.dueFollowUps?.patients ?? [];
      const alertPatientIds = new Set(items.map((item) => item.patientId));
      for (const due of worklistDue) {
        if (alertPatientIds.has(due.patientId)) continue;
        items.push({
          id: `followup:${due.patientId}:${due.nextAt}`,
          patientId: due.patientId,
          patientName: due.name,
          kind: 'followup',
          title: `随访到期：${due.count} 条待处理`,
          detail: '按计划应完成随访，建议先联系患者并记录结果。',
          priority: 2,
          badge: '到期',
          href: `/patients/${encodeURIComponent(due.patientId)}`,
          action: '记录随访',
          dueAt: due.nextAt,
          overdue: new Date(due.nextAt).getTime() < Date.now(),
        });
      }

      for (const suggestion of suggestions) {
        items.push({
          id: `partner:${suggestion.id}`,
          patientId: suggestion.patientId,
          patientName:
            suggestion.patientName ??
            patientNames.get(suggestion.patientId) ??
            '患者',
          kind: 'partner',
          title: suggestion.highRisk
            ? `高风险合作方建议：${suggestion.title}`
            : `待审核合作方建议：${suggestion.title}`,
          detail: '合作方已提交生活方式/教育建议，审核通过后患者可见。',
          priority: suggestion.highRisk ? 1 : 2,
          badge: suggestion.highRisk ? '高风险' : '待审核',
          href: '/partner-suggestions',
          action: '去审核',
          dueAt: suggestion.submittedAt,
        });
      }

      for (const handover of handovers) {
        if (handover.direction === 'outgoing') continue;
        items.push({
          id: `handover:${handover.id}`,
          patientId: handover.patientId,
          patientName:
            handover.patientName ??
            patientNames.get(handover.patientId) ??
            '患者',
          kind: 'handover',
          title: `患者移交待接收：${handover.fromUserName ?? '同事'}`,
          detail: handover.reason || '接收后预警和随访任务会自动改派。',
          priority: 2,
          badge: '待接收',
          href: '/handovers',
          action: '处理移交',
          dueAt: handover.createdAt,
        });
      }

      for (const referral of referrals) {
        const status = String(referral.status ?? '');
        if (!['sent', 'accepted', 'scheduled'].includes(status)) continue;
        items.push({
          id: `referral:${referral.id}`,
          patientId: referral.patientId,
          patientName:
            patientNames.get(referral.patientId) ?? '患者',
          kind: 'referral',
          title: `转介${status === 'sent' ? '待接收' : '处理中'}：${referral.reason}`,
          detail: `${referral.fromOrgName ?? '本院'} → ${referral.toOrgName ?? '接收机构'} · ${referral.urgency === 'urgent' ? '紧急' : '常规'}`,
          priority: referral.urgency === 'urgent' ? 1 : 3,
          badge: status === 'sent' ? '待接收' : '处理中',
          href: '/referrals',
          action: '打开转介',
          dueAt: referral.appointmentAt,
        });
      }

      for (const lab of labs.items ?? []) {
        items.push({
          id: `lab:${lab.patientId}:${lab.latestAt}`,
          patientId: lab.patientId,
          patientName: lab.patientName,
          kind: 'lab',
          title: `待复核检验 ${lab.documentCount} 份`,
          detail: `涉及缺口：${lab.gapIds?.join('、') || '检验资料'}`,
          priority: 2,
          badge: '待复核',
          href: '/lab-reviews',
          action: '去复核',
          dueAt: lab.latestAt,
        });
      }

      for (const gap of careGaps?.items ?? []) {
        items.push({
          id: `care_gap:${gap.patientId}:${gap.gapId}`,
          patientId: gap.patientId,
          patientName: gap.patientName,
          kind: 'care_gap',
          title: gap.title,
          detail: `${gap.diseaseName} · ${gap.openTask ? '已创建任务' : '未创建任务'}`,
          priority:
            gap.priority === 'high' ? 2 : gap.priority === 'medium' ? 3 : 4,
          badge: gap.openTask ? '已建任务' : '待安排',
          href: '/care-gaps',
          action: '处理缺口',
        });
      }

      const seen = new Set<string>();
      setTasks(items.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '任务中心加载失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return tasks.filter(
      (task) =>
        (filter === 'all' || task.kind === filter) &&
        (!keyword || task.patientName.toLowerCase().includes(keyword)),
    );
  }, [filter, query, tasks]);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { patientId: string; patientName: string; tasks: TaskItem[] }
    >();
    for (const task of filtered) {
      const current = map.get(task.patientId) ?? {
        patientId: task.patientId,
        patientName: task.patientName,
        tasks: [],
      };
      current.tasks.push(task);
      map.set(task.patientId, current);
    }
    return [...map.values()]
      .map((group) => ({
        ...group,
        tasks: group.tasks.sort(
          (a, b) => a.priority - b.priority || String(a.dueAt).localeCompare(String(b.dueAt)),
        ),
        rank: Math.min(...group.tasks.map((item) => item.priority)),
      }))
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          a.patientName.localeCompare(b.patientName, 'zh-CN'),
      );
  }, [filtered]);

  const urgent = tasks.filter((task) => task.priority <= 1).length;
  const overdue = tasks.filter((task) => task.overdue).length;
  const openGapTasks = tasks.filter((task) => task.kind === 'care_gap').length;

  if (loading) return <Layout title="今日工作"><Loading /></Layout>;

  return (
    <Layout title="今日工作">
      {error ? <ErrorBanner message={error} /> : null}

      <section className="panel task-center-hero">
        <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0 }}>今天先处理谁</h2>
            <p className="muted small" style={{ margin: '5px 0 0' }}>
              预警、随访、合作方建议、检验复核和管理缺口已按患者合并；按风险和截止时间排序。
            </p>
          </div>
          <button
            type="button"
            className="button secondary"
            onClick={() => void load(true)}
            disabled={refreshing}
          >
            {refreshing ? '刷新中…' : '刷新任务'}
          </button>
        </div>

        <div className="task-center-metrics">
          <div><strong>{tasks.length}</strong><span>待处理事项</span></div>
          <div><strong>{groups.length}</strong><span>涉及患者</span></div>
          <div className={urgent ? 'danger-text' : ''}><strong>{urgent}</strong><span>S0/S1 优先</span></div>
          <div className={overdue ? 'danger-text' : ''}><strong>{overdue}</strong><span>已逾期</span></div>
          <div><strong>{openGapTasks}</strong><span>管理缺口</span></div>
        </div>

        <div className="task-center-toolbar">
          <div className="task-filter">
            {KIND_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`button ${filter === item.value ? 'primary' : 'ghost'} small-button`}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <input
            className="input search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索患者姓名"
            aria-label="搜索患者"
          />
        </div>
      </section>

      {groups.length === 0 ? (
        <Empty>当前没有待处理任务。可切换筛选或刷新。</Empty>
      ) : (
        <div className="task-patient-list">
          {groups.map((group) => (
            <section className="panel task-patient-card" key={group.patientId}>
              <div className="row-between task-patient-head">
                <div>
                  <Link to={`/patients/${encodeURIComponent(group.patientId)}`}>
                    <strong>{group.patientName}</strong>
                  </Link>
                  <span className="muted small" style={{ marginLeft: 8 }}>
                    {group.tasks.length} 项待处理
                  </span>
                </div>
                <div className="row-actions" style={{ gap: 6 }}>
                  <Link
                    className="button ghost small-button"
                    to={`/patients/${encodeURIComponent(group.patientId)}`}
                  >
                    打开患者 360
                  </Link>
                </div>
              </div>
              <div className="task-row-list">
                {group.tasks.map((task) => {
                  const badge = priorityLabel(task.priority);
                  return (
                    <article className="task-row" key={task.id}>
                      <div className="task-row-main">
                        <div className="task-row-title">
                          <span className={badge.className}>{badge.text}</span>
                          <span className="task-kind">{KIND_LABELS[task.kind]}</span>
                          <strong>{task.title}</strong>
                        </div>
                        <p className="muted small">{task.detail}</p>
                        {task.dueAt ? (
                          <p className={`tiny ${task.overdue ? 'danger-text' : 'muted'}`}>
                            {task.overdue ? '已逾期：' : '截止：'}
                            {formatDue(task.dueAt)}
                          </p>
                        ) : null}
                      </div>
                      <Link className="button secondary small-button" to={task.href}>
                        {task.action}
                      </Link>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </Layout>
  );
}
