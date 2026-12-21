import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading } from '../components/ui';
import { FamilyTrendChart } from '../components/FamilyTrendChart';
import { formatDateTime } from '../core/format';

type Member = {
  id: string;
  patientId: string;
  patientName: string;
  relationship: string;
  status: string;
  encouragedAt?: string;
  encouragementCount?: number;
  encouragementStreak?: number;
  shareHealth?: boolean;
  weeklyReportEnabled?: boolean;
  quietHoursEnabled?: boolean;
  quietStart?: string;
  quietEnd?: string;
};
type Application = {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectReason?: string;
};
type WeeklyMember = {
  patientId: string;
  name: string;
  relationship: string;
  shared: boolean;
  records: number;
  bpCount: number;
  bpInTarget: number;
  bpRate: number | null;
  glucoseCount: number;
  glucoseAverage: number | null;
  lowGlucoseCount: number;
  weightKg: number | null;
  weightChangeKg: number | null;
  alertCount: number;
  seriousAlertCount: number;
  actionCompleted: number;
  actionTotal: number;
  tasksCompleted: number;
  openFollowUps: number;
  encouragementCount: number;
  encouragementStreak: number;
  attention: string[];
};
type WeeklyReport = {
  approved: boolean;
  week: { start: string; end: string; label: string };
  generatedAt: string;
  summary: {
    members: number;
    sharedMembers: number;
    records: number;
    bpCount: number;
    bpInTarget: number;
    bpRate: number | null;
    glucoseCount: number;
    lowGlucoseCount: number;
    alertCount: number;
    seriousAlertCount: number;
    actionCompleted: number;
    actionTotal: number;
    tasksCompleted: number;
    encouragementCount: number;
  };
  members: WeeklyMember[];
  attention: string[];
  disclaimer: string;
};

type FamilyTimeline = {
  patientId: string;
  name: string;
  days: number;
  generatedAt: string;
  bp: Array<{ at: string; systolic: number; diastolic: number; pulse?: number }>;
  glucose: Array<{
    at: string;
    value: number;
    unit: string;
    context?: Record<string, unknown>;
    evaluation?: { status?: string };
  }>;
  weight: Array<{ at: string; weightKg: number }>;
  labs: Array<{
    at: string;
    hba1c?: number | null;
    cPeptide?: number | null;
    totalCholesterol?: number | null;
    triglycerides?: number | null;
    ldl?: number | null;
    hdl?: number | null;
    uricAcid?: number | null;
  }>;
  alerts: Array<{ at: string; severity: string; ruleId: string }>;
};

type FamilyAlertItem = {
  id: string;
  patientId: string;
  patientName: string;
  severity: string;
  ruleId: string;
  message: string;
  createdAt: string;
  status: string;
  statusLabel: string;
  respondedAt?: string;
};

type FamilyCareTask = {
  id: string;
  patientId: string;
  assignedToPatientId: string;
  type: string;
  typeLabel: string;
  sourceType?: string;
  sourceId?: string;
  title: string;
  note?: string;
  dueAt?: string;
  status: string;
  patientName: string;
  assignedToName: string;
  createdByName: string;
  completedAt?: string;
  createdAt: string;
};

type TaskSuggestion = {
  sourceType: string;
  sourceId: string;
  patientId: string;
  patientName: string;
  title: string;
  dueAt: string;
  suggestedType: string;
};

type ProxyType =
  | 'blood_pressure'
  | 'glucose'
  | 'weight'
  | 'spo2'
  | 'other';

type FamilyState = {
  application: Application | null;
  approved: boolean;
  canManage: boolean;
  familyId: string | null;
  currentPatientId?: string;
  members: Member[];
};
type OverviewMember = {
  patientId: string;
  name: string;
  relationship: string;
  sex?: string;
  age?: number;
  diseases: string[];
  latestBp?: Record<string, unknown> | null;
  latestGlucose?: Record<string, unknown> | null;
  latestWeight?: Record<string, unknown> | null;
  latestSpo2?: Record<string, unknown> | null;
  latestOther?: {
    hba1c?: number | null;
    cPeptide?: number | null;
    totalCholesterol?: number | null;
    triglycerides?: number | null;
    ldl?: number | null;
    hdl?: number | null;
    uricAcid?: number | null;
  } | null;
  latestOtherAt?: string | null;
  healthUpdatedAt?: string | null;
  shared?: boolean;
  bmi?: number | null;
  waistCm?: number | null;
  encouragementCount?: number;
  encouragedAt?: string | null;
  encouragementStreak?: number;
  planTitle?: string | null;
  actionCompleted: number;
  actionTotal: number;
  openFollowUps: number;
  nextService?: { title: string; dueAt: string; channel?: string } | null;
};

const RELATIONSHIPS = ['配偶', '父亲', '母亲', '子女', '兄弟姐妹', '其他'];
const DISEASE_MANAGEMENT_CATEGORIES = [
  { value: 'hypertension', label: '高血压' },
  { value: 'diabetes', label: '糖尿病' },
  { value: 'dyslipidemia', label: '高脂血症' },
  { value: 'hyperuricemia', label: '高尿酸血症' },
  { value: 'obesity', label: '肥胖症' },
];

const FAMILY_CARE_TASK_TYPES = [
  { value: 'accompany_visit', label: '陪诊' },
  { value: 'pick_up_medicine', label: '取药' },
  { value: 'remind_measurement', label: '提醒测量' },
  { value: 'remind_medication', label: '提醒服药' },
  { value: 'upload_report', label: '上传报告' },
  { value: 'book_appointment', label: '预约复诊' },
  { value: 'exercise', label: '陪同运动' },
  { value: 'other', label: '其他' },
];

const PROXY_TYPES: Array<{ value: ProxyType; label: string }> = [
  { value: 'blood_pressure', label: '血压' },
  { value: 'glucose', label: '血糖' },
  { value: 'weight', label: '体重' },
  { value: 'spo2', label: '血氧' },
  { value: 'other', label: '其他健康记录' },
];

const FAMILY_ALERT_ACTIONS = [
  { value: 'follow_up', label: '我来跟进' },
  { value: 'contacted', label: '已联系患者' },
  { value: 'needs_clinician', label: '需要医生处理' },
  { value: 'unable', label: '暂时无法处理' },
];

function encouragementBadges(count = 0, streak = 0): string[] {
  const badges: string[] = [];
  if (count >= 1) badges.push('暖心鼓励');
  if (count >= 5) badges.push('家庭加油官');
  if (count >= 10) badges.push('鼓励达人');
  if (streak >= 3) badges.push('连续 3 天');
  if (streak >= 7) badges.push('连续 7 天');
  if (streak >= 30) badges.push('月度坚持');
  return badges;
}

function careTaskStatusLabel(status: string): string {
  if (status === 'completed') return '已完成';
  if (status === 'cancelled') return '已取消';
  if (status === 'in_progress') return '进行中';
  return '待处理';
}

function localDateTimeValue(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function metric(value: unknown, unit = ''): string {
  return value === null || value === undefined || value === ''
    ? '暂无'
    : `${value}${unit}`;
}

export function FamilyPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<FamilyState | null>(null);
  const [overview, setOverview] = useState<OverviewMember[]>([]);
  const [weekly, setWeekly] = useState<WeeklyReport | null>(null);
  const [familyAlerts, setFamilyAlerts] = useState<FamilyAlertItem[]>([]);
  const [careTasks, setCareTasks] = useState<FamilyCareTask[]>([]);
  const [taskSuggestions, setTaskSuggestions] = useState<TaskSuggestion[]>([]);
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [taskForm, setTaskForm] = useState({
    patientId: '',
    assignedToPatientId: '',
    type: 'accompany_visit',
    title: '',
    dueAt: '',
    note: '',
  });
  const [timelines, setTimelines] = useState<Record<string, FamilyTimeline>>({});
  const [proxyMemberId, setProxyMemberId] = useState('');
  const [proxyType, setProxyType] = useState<ProxyType>('blood_pressure');
  const [proxyMeasuredAt, setProxyMeasuredAt] = useState(localDateTimeValue());
  const [proxyValues, setProxyValues] = useState<Record<string, string>>({});
  const [proxySaving, setProxySaving] = useState(false);
  const [timelineLoading, setTimelineLoading] = useState<Record<string, boolean>>({});
  const [timelineErrors, setTimelineErrors] = useState<Record<string, string>>({});
  const [expandedMemberId, setExpandedMemberId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sharingSaving, setSharingSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    idNumber: '',
    relationship: '',
    sex: '',
    birthDate: '',
    managementCategories: [] as string[],
    generalCategory: '',
  });

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [
        nextState,
        nextOverview,
        nextWeekly,
        nextAlerts,
        nextTasks,
        nextSuggestions,
      ] = await Promise.all([
        api.get<FamilyState>('/me/family'),
        api.get<{ members: OverviewMember[] }>('/me/family/overview').catch(() => ({ members: [] })),
        api.get<WeeklyReport>('/me/family/weekly-report').catch(() => null),
        api.get<{ alerts: FamilyAlertItem[] }>('/me/family/alerts?days=7').catch(() => ({ alerts: [] })),
        api.get<{ tasks: FamilyCareTask[] }>('/me/family/tasks?status=all').catch(() => ({ tasks: [] })),
        api.get<{ suggestions: TaskSuggestion[] }>('/me/family/tasks/suggestions?days=30').catch(() => ({ suggestions: [] })),
      ]);
      setState(nextState);
      setOverview(nextOverview.members ?? []);
      setWeekly(nextWeekly);
      setFamilyAlerts(nextAlerts.alerts ?? []);
      setCareTasks(nextTasks.tasks ?? []);
      setTaskSuggestions(nextSuggestions.suggestions ?? []);
      setTaskForm((current) => ({
        ...current,
        patientId: current.patientId || nextState.currentPatientId || '',
        assignedToPatientId:
          current.assignedToPatientId || nextState.currentPatientId || '',
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '家庭健康管理加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function apply() {
    if (!window.confirm('提交家庭健康管理申请？需医疗机构管理员审核通过后生效。')) return;
    try {
      await api.post('/me/family/application', {});
      setNotice('申请已提交，等待医疗机构管理员审核。');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '申请提交失败');
    }
  }

  async function addMember(event: React.FormEvent) {
    event.preventDefault();
    if (!form.idNumber.trim()) {
      setError('身份证号必填');
      return;
    }
    if (!form.relationship) {
      setError('与本人关系必填');
      return;
    }
    try {
      const managementCategories = [
        ...form.managementCategories,
        ...(form.generalCategory ? [form.generalCategory] : []),
      ];
      await api.post('/me/family/members', {
        name: form.name.trim(),
        idNumber: form.idNumber.trim(),
        relationship: form.relationship,
        sex: form.sex || undefined,
        birthDate: form.birthDate || undefined,
        managementCategories,
      });
      setNotice('家庭成员已添加。初始登录密码为 12345678，请提醒本人首次登录后修改。');
      setForm({
        name: '',
        idNumber: '',
        relationship: '',
        sex: '',
        birthDate: '',
        managementCategories: [],
        generalCategory: '',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加家庭成员失败');
    }
  }

  async function encourage(patientId: string) {
    try {
      const result = await api.post<{ to: string }>(
        `/me/family/members/${encodeURIComponent(patientId)}/encourage`,
        {},
      );
      setNotice(`已给 ${result.to} 发送鼓励。`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送鼓励失败');
    }
  }

  async function updateSharing(shareHealth: boolean) {
    setSharingSaving(true);
    setError('');
    try {
      await api.patch('/me/family/sharing', { shareHealth });
      setNotice(
        shareHealth
          ? '已开启共享：家庭成员可以查看您的健康数据。'
          : '已关闭共享：家庭成员将看不到您的健康指标。',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '共享设置保存失败');
    } finally {
      setSharingSaving(false);
    }
  }

  async function updateWeeklyReport(enabled: boolean) {
    setSharingSaving(true);
    setError('');
    try {
      await api.patch('/me/family/preferences', {
        weeklyReportEnabled: enabled,
      });
      setNotice(
        enabled
          ? '已开启周报提醒：每周一上午通过消息中心提醒您查看。'
          : '已关闭周报提醒。',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '周报提醒设置失败');
    } finally {
      setSharingSaving(false);
    }
  }

  async function updateQuietHours(
    enabled: boolean,
    start: string,
    end: string,
  ) {
    setSharingSaving(true);
    setError('');
    try {
      await api.patch('/me/family/preferences', {
        quietHoursEnabled: enabled,
        quietStart: start,
        quietEnd: end,
      });
      setNotice('夜间免打扰设置已保存。');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '免打扰设置保存失败');
    } finally {
      setSharingSaving(false);
    }
  }

  async function loadTimeline(patientId: string) {
    setTimelineLoading((current) => ({ ...current, [patientId]: true }));
    setTimelineErrors((current) => ({ ...current, [patientId]: '' }));
    try {
      const result = await api.get<FamilyTimeline>(
        `/me/family/members/${encodeURIComponent(patientId)}/timeline?days=90`,
      );
      setTimelines((current) => ({ ...current, [patientId]: result }));
    } catch (err) {
      setTimelineErrors((current) => ({
        ...current,
        [patientId]: err instanceof Error ? err.message : '趋势加载失败',
      }));
    } finally {
      setTimelineLoading((current) => ({ ...current, [patientId]: false }));
    }
  }

  function toggleMember(patientId: string, shared?: boolean) {
    const opening = expandedMemberId !== patientId;
    setExpandedMemberId(opening ? patientId : '');
    if (opening && shared !== false && !timelines[patientId]) {
      void loadTimeline(patientId);
    }
  }

  async function respondToAlert(alertId: string, action: string) {
    setError('');
    try {
      await api.post(`/me/family/alerts/${encodeURIComponent(alertId)}/respond`, {
        action,
      });
      setNotice('家属跟进状态已记录。');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '跟进状态保存失败');
    }
  }

  async function createCareTask(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await api.post('/me/family/tasks', {
        patientId: taskForm.patientId,
        assignedToPatientId: taskForm.assignedToPatientId,
        type: taskForm.type,
        title: taskForm.title.trim(),
        note: taskForm.note.trim() || undefined,
        dueAt: taskForm.dueAt
          ? new Date(taskForm.dueAt).toISOString()
          : undefined,
      });
      setNotice('家庭照护任务已创建，负责人会收到消息提醒。');
      setTaskForm((current) => ({
        ...current,
        title: '',
        dueAt: '',
        note: '',
      }));
      setShowTaskForm(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '任务创建失败');
    }
  }

  async function updateCareTask(id: string, status: string) {
    setError('');
    try {
      await api.patch(`/me/family/tasks/${encodeURIComponent(id)}`, { status });
      setNotice(status === 'completed' ? '任务已完成。' : '任务已取消。');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '任务更新失败');
    }
  }

  async function createTaskFromSuggestion(suggestion: TaskSuggestion) {
    setError('');
    try {
      await api.post('/me/family/tasks', {
        patientId: suggestion.patientId,
        assignedToPatientId:
          state?.currentPatientId ?? suggestion.patientId,
        type: suggestion.suggestedType || 'accompany_visit',
        title: `陪诊：${suggestion.title}`,
        dueAt: suggestion.dueAt,
        sourceType: 'service',
        sourceId: suggestion.sourceId,
      });
      setNotice('已根据服务安排创建陪诊任务。');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '任务创建失败');
    }
  }

  async function saveProxyMeasurement(event: React.FormEvent) {
    event.preventDefault();
    if (!proxyMemberId) return;
    setProxySaving(true);
    setError('');
    try {
      const numeric = (key: string) => {
        const value = proxyValues[key];
        return value === undefined || value.trim() === ''
          ? undefined
          : Number(value);
      };
      const values: Record<string, unknown> = {};
      if (proxyType === 'blood_pressure') {
        values.systolic = numeric('systolic');
        values.diastolic = numeric('diastolic');
        if (numeric('pulse') !== undefined) values.pulse = numeric('pulse');
      } else if (proxyType === 'glucose') {
        values.value = numeric('value');
        values.unit = 'mmol/L';
      } else if (proxyType === 'weight') {
        values.weightKg = numeric('weightKg');
      } else if (proxyType === 'spo2') {
        values.spo2 = numeric('spo2');
      } else {
        for (const key of [
          'hba1c',
          'cPeptide',
          'totalCholesterol',
          'triglycerides',
          'ldl',
          'hdl',
          'uricAcid',
        ]) {
          const value = numeric(key);
          if (value !== undefined) values[key] = value;
        }
      }
      const result = await api.post<{
        alert?: { severity?: string } | null;
      }>(`/me/family/members/${encodeURIComponent(proxyMemberId)}/measurements`, {
        type: proxyType,
        measuredAt: new Date(proxyMeasuredAt).toISOString(),
        values,
      });
      setNotice(
        result.alert?.severity
          ? `代记已保存，已触发 ${result.alert.severity} 医护预警。`
          : '代记已保存。',
      );
      setProxyValues({});
      setProxyMemberId('');
      await load();
      if (timelines[proxyMemberId]) {
        await loadTimeline(proxyMemberId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '代记保存失败');
    } finally {
      setProxySaving(false);
    }
  }

  async function removeMember(id: string) {
    if (!window.confirm('确认移除该家庭成员？')) return;
    try {
      await api.delete(`/me/family/members/${id}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除失败');
    }
  }

  const currentMember = state?.members.find(
    (member) => member.patientId === state.currentPatientId,
  );
  const rankedMembers = [...(state?.members ?? [])]
    .filter(
      (member) =>
        (member.encouragementCount ?? 0) > 0 ||
        (member.encouragementStreak ?? 0) > 0,
    )
    .sort(
      (a, b) =>
        (b.encouragementCount ?? 0) - (a.encouragementCount ?? 0) ||
        (b.encouragementStreak ?? 0) - (a.encouragementStreak ?? 0),
    )
    .slice(0, 3);

  return (
    <AppFrame title="家庭健康管理">
      {loading ? <Loading /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <section className="card"><p className="small">{notice}</p></section> : null}

      {!loading && state ? (
        <>
          {!state.approved ? (
            <section className="card">
              <h2 className="card-title">家庭健康管理</h2>
              <p className="small">
                开通后可以添加家庭成员，成员使用身份证号和初始密码登录，互相查看健康信息与服务，共同监督鼓励。
              </p>
              {state.application?.status === 'pending' ? (
                <p className="badge badge-warning">申请审核中</p>
              ) : state.application?.status === 'rejected' ? (
                <>
                  <p className="small" style={{ color: '#b45309' }}>
                    上次申请未通过：{state.application.rejectReason || '请联系管理机构'}
                  </p>
                  <button className="btn btn-primary btn-block" type="button" onClick={() => void apply()}>
                    重新申请
                  </button>
                </>
              ) : (
                <button className="btn btn-primary btn-block" type="button" onClick={() => void apply()}>
                  申请开通家庭健康管理
                </button>
              )}
            </section>
          ) : (
            <>
              <section className="card">
                <div className="row-between">
                  <h2 className="card-title">家庭成员</h2>
                  <span className="badge badge-success">已开通</span>
                </div>
                <p className="muted small">
                  家庭成员使用身份证号 + 初始密码 12345678 登录患者端。
                </p>
                <div className="stack">
                  {state.members.map((member) => (
                    <div key={member.id} className="row-between">
                      <span>
                        <strong>{member.patientName}</strong>
                        <span className="muted small"> · {member.relationship}</span>
                        {member.relationship !== '本人' && (member.encouragementCount ?? 0) > 0 ? (
                          <span className="muted tiny" style={{ display: 'block' }}>
                            家庭已鼓励 {member.encouragementCount} 次
                            {member.encouragementStreak
                              ? ` · 连续 ${member.encouragementStreak} 天`
                              : ''}
                            {encouragementBadges(
                              member.encouragementCount,
                              member.encouragementStreak,
                            ).length ? (
                              <span className="encouragement-badges">
                                {encouragementBadges(
                                  member.encouragementCount,
                                  member.encouragementStreak,
                                ).map((badge) => (
                                  <span className="badge badge-success" key={badge}>
                                    {badge}
                                  </span>
                                ))}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                      {member.relationship !== '本人' ? (
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary small-button"
                            disabled={Boolean(member.encouragedAt)}
                            onClick={() => void encourage(member.patientId)}
                          >
                            {member.encouragedAt ? '已鼓励' : '我已鼓励'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small-button"
                            onClick={() => void removeMember(member.id)}
                          >
                            移除
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>

              {currentMember ? (
                <section className="card">
                  <h2 className="card-title">我的共享设置</h2>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={currentMember.shareHealth !== false}
                      disabled={sharingSaving}
                      onChange={(event) => void updateSharing(event.target.checked)}
                    />
                    <span>
                      允许家庭成员查看我的健康数据
                      <small className="muted tiny" style={{ display: 'block' }}>
                        关闭后家属只能看到姓名和关系，无法查看健康指标；仍可发送鼓励。
                      </small>
                    </span>
                  </label>
                  <label className="check-row" style={{ marginTop: 10 }}>
                    <input
                      type="checkbox"
                      checked={currentMember.weeklyReportEnabled !== false}
                      disabled={sharingSaving}
                      onChange={(event) =>
                        void updateWeeklyReport(event.target.checked)
                      }
                    />
                    <span>
                      每周一上午接收家庭健康周报提醒
                      <small className="muted tiny" style={{ display: 'block' }}>
                        仅通过 App 消息中心提醒，不带具体健康数值；可随时关闭。
                      </small>
                    </span>
                  </label>
                  <label className="check-row" style={{ marginTop: 10 }}>
                    <input
                      type="checkbox"
                      checked={currentMember.quietHoursEnabled !== false}
                      disabled={sharingSaving}
                      onChange={(event) =>
                        void updateQuietHours(
                          event.target.checked,
                          currentMember.quietStart ?? '22:00',
                          currentMember.quietEnd ?? '07:00',
                        )
                      }
                    />
                    <span>
                      夜间免打扰
                      <small className="muted tiny" style={{ display: 'block' }}>
                        仅影响 S2 家属提醒；S1 不受影响，周报固定在周一 08:00。
                      </small>
                    </span>
                  </label>
                  {currentMember.quietHoursEnabled !== false ? (
                    <div className="row-actions quiet-hours-row">
                      <label className="field" style={{ flex: 1 }}>
                        <span>开始</span>
                        <input
                          className="input"
                          type="time"
                          value={currentMember.quietStart ?? '22:00'}
                          disabled={sharingSaving}
                          onChange={(event) =>
                            void updateQuietHours(
                              true,
                              event.target.value,
                              currentMember.quietEnd ?? '07:00',
                            )
                          }
                        />
                      </label>
                      <label className="field" style={{ flex: 1 }}>
                        <span>结束</span>
                        <input
                          className="input"
                          type="time"
                          value={currentMember.quietEnd ?? '07:00'}
                          disabled={sharingSaving}
                          onChange={(event) =>
                            void updateQuietHours(
                              true,
                              currentMember.quietStart ?? '22:00',
                              event.target.value,
                            )
                          }
                        />
                      </label>
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section className="card">
                <h2 className="card-title">家庭异常提醒</h2>
                <p className="muted small">
                  近 7 天 S1/S2 提醒；只显示开启健康数据共享的家庭成员。
                </p>
                {familyAlerts.length ? (
                  <div className="stack">
                    {familyAlerts.map((alert) => (
                      <div className="family-alert-row" key={alert.id}>
                        <div className="row-between">
                          <strong>{alert.patientName}</strong>
                          <span
                            className={`badge ${
                              alert.severity === 'S1' ? 'badge-danger' : 'badge-warning'
                            }`}
                          >
                            {alert.severity}
                          </span>
                        </div>
                        <p className="small">{alert.message}</p>
                        <p className="muted tiny">
                          {formatDateTime(alert.createdAt)} · {alert.statusLabel}
                          {alert.respondedAt
                            ? ` · ${formatDateTime(alert.respondedAt)}`
                            : ''}
                        </p>
                        <div className="row-actions family-alert-actions">
                          {FAMILY_ALERT_ACTIONS.map((action) => (
                            <button
                              key={action.value}
                              type="button"
                              className="btn btn-secondary small-button"
                              onClick={() =>
                                void respondToAlert(alert.id, action.value)
                              }
                            >
                              {action.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted small">近 7 天没有需要家属跟进的异常提醒。</p>
                )}
              </section>

              <section className="card">
                <div className="row-between">
                  <h2 className="card-title">家庭照护任务</h2>
                  <button
                    type="button"
                    className="btn btn-ghost small-button"
                    onClick={() => setShowTaskForm((value) => !value)}
                  >
                    {showTaskForm ? '收起' : '添加任务'}
                  </button>
                </div>
                <p className="muted small">
                  仅用于家庭分工，不替代医嘱；可安排陪诊、取药、提醒测量等。
                </p>
                {taskSuggestions.length ? (
                  <div className="task-suggestions">
                    <p className="muted tiny">待安排的服务/随访</p>
                    {taskSuggestions.map((suggestion) => (
                      <div className="task-suggestion-row" key={suggestion.sourceId}>
                        <span className="small">
                          {suggestion.patientName} · {suggestion.title}
                          <small className="muted tiny" style={{ display: 'block' }}>
                            {formatDateTime(suggestion.dueAt)}
                          </small>
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary small-button"
                          onClick={() => void createTaskFromSuggestion(suggestion)}
                        >
                          创建陪诊任务
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                {showTaskForm ? (
                  <form className="stack" onSubmit={(event) => void createCareTask(event)}>
                    <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <label className="field" style={{ flex: '1 1 45%' }}>
                        <span>为谁</span>
                        <select
                          className="input"
                          value={taskForm.patientId}
                          onChange={(event) =>
                            setTaskForm({ ...taskForm, patientId: event.target.value })
                          }
                          required
                        >
                          {state.members.map((member) => (
                            <option key={member.patientId} value={member.patientId}>
                              {member.patientName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field" style={{ flex: '1 1 45%' }}>
                        <span>谁负责</span>
                        <select
                          className="input"
                          value={taskForm.assignedToPatientId}
                          onChange={(event) =>
                            setTaskForm({
                              ...taskForm,
                              assignedToPatientId: event.target.value,
                            })
                          }
                          required
                        >
                          {state.members.map((member) => (
                            <option key={member.patientId} value={member.patientId}>
                              {member.patientName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field" style={{ flex: '1 1 45%' }}>
                        <span>类型</span>
                        <select
                          className="input"
                          value={taskForm.type}
                          onChange={(event) =>
                            setTaskForm({ ...taskForm, type: event.target.value })
                          }
                        >
                          {FAMILY_CARE_TASK_TYPES.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field" style={{ flex: '1 1 45%' }}>
                        <span>截止时间（可选）</span>
                        <input
                          className="input"
                          type="datetime-local"
                          value={taskForm.dueAt}
                          onChange={(event) =>
                            setTaskForm({ ...taskForm, dueAt: event.target.value })
                          }
                        />
                      </label>
                    </div>
                    <label className="field">
                      <span>任务标题</span>
                      <input
                        className="input"
                        value={taskForm.title}
                        onChange={(event) =>
                          setTaskForm({ ...taskForm, title: event.target.value })
                        }
                        placeholder="例如：周六陪妈妈复诊"
                        required
                        minLength={2}
                        maxLength={120}
                      />
                    </label>
                    <label className="field">
                      <span>备注（可选）</span>
                      <input
                        className="input"
                        value={taskForm.note}
                        onChange={(event) =>
                          setTaskForm({ ...taskForm, note: event.target.value })
                        }
                        placeholder="例如：带上医保卡和检查报告"
                        maxLength={500}
                      />
                    </label>
                    <button className="btn btn-primary btn-block" type="submit">
                      创建照护任务
                    </button>
                  </form>
                ) : null}
                {careTasks.length ? (
                  <div className="stack">
                    {careTasks.map((task) => (
                      <div className="care-task-row" key={task.id}>
                        <div className="row-between">
                          <strong>{task.title}</strong>
                          <span
                            className={`badge ${
                              task.status === 'completed'
                                ? 'badge-success'
                                : task.status === 'cancelled'
                                  ? 'badge-info'
                                  : 'badge-warning'
                            }`}
                          >
                            {careTaskStatusLabel(task.status)}
                          </span>
                        </div>
                        <p className="small">
                          {task.typeLabel} · 对象 {task.patientName} · 负责人 {task.assignedToName}
                          {task.sourceType === 'service' ? ' · 来自服务安排' : ''}
                        </p>
                        {task.dueAt ? (
                          <p className="muted tiny">截止：{formatDateTime(task.dueAt)}</p>
                        ) : null}
                        {task.note ? <p className="muted tiny">{task.note}</p> : null}
                        {['pending', 'in_progress'].includes(task.status) ? (
                          <div className="row-actions" style={{ marginTop: 6 }}>
                            <button
                              type="button"
                              className="btn btn-primary small-button"
                              onClick={() => void updateCareTask(task.id, 'completed')}
                            >
                              完成
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost small-button"
                              onClick={() => void updateCareTask(task.id, 'cancelled')}
                            >
                              取消
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted small">还没有照护任务。</p>
                )}
              </section>

              {weekly ? (
                <section className="card">
                  <div className="row-between">
                    <h2 className="card-title">家庭健康周报</h2>
                    <button
                      type="button"
                      className="btn btn-ghost small-button"
                      onClick={() => void load()}
                    >
                      刷新
                    </button>
                  </div>
                  <p className="muted small">
                    {weekly.week.label} · 生成于 {formatDateTime(weekly.generatedAt)}
                  </p>
                  <div className="weekly-summary">
                    <span>成员 {weekly.summary.sharedMembers}/{weekly.summary.members}</span>
                    <span>健康记录 {weekly.summary.records}</span>
                    <span>
                      血压达标
                      {weekly.summary.bpRate === null
                        ? ' --'
                        : ` ${Math.round(weekly.summary.bpRate * 100)}%`}
                    </span>
                    <span>需要关注 {weekly.summary.seriousAlertCount}</span>
                    <span>
                      健康行动 {weekly.summary.actionCompleted}/{weekly.summary.actionTotal}
                    </span>
                    <span>协作完成 {weekly.summary.tasksCompleted} 项</span>
                    <span>鼓励 {weekly.summary.encouragementCount} 次</span>
                  </div>
                  {weekly.attention.length ? (
                    <div className="alert alert-warning" style={{ marginTop: 10 }}>
                      {weekly.attention.join('；')}
                    </div>
                  ) : null}
                  <div className="stack" style={{ marginTop: 10 }}>
                    {weekly.members.map((member) => (
                      <div key={member.patientId} className="weekly-member">
                        <div className="row-between">
                          <strong>{member.name}</strong>
                          <span className="badge badge-info">{member.relationship}</span>
                        </div>
                        {member.shared ? (
                          <p className="small">
                            记录 {member.records} 次；血压 {member.bpCount} 次
                            {member.bpRate === null
                              ? ''
                              : `，达标 ${Math.round(member.bpRate * 100)}%`}
                            ；血糖 {member.glucoseCount} 次
                            {member.glucoseAverage === null
                              ? ''
                              : `，均值 ${member.glucoseAverage} mmol/L`}
                            {member.lowGlucoseCount ? `；低血糖 ${member.lowGlucoseCount} 次` : ''}
                            ；行动 {member.actionCompleted}/{member.actionTotal}
                            ；任务完成 {member.tasksCompleted}
                            ；预警 {member.alertCount}
                          </p>
                        ) : (
                          <p className="muted small">已关闭健康数据共享</p>
                        )}
                        {encouragementBadges(
                          member.encouragementCount,
                          member.encouragementStreak,
                        ).length ? (
                          <div className="encouragement-badges">
                            {encouragementBadges(
                              member.encouragementCount,
                              member.encouragementStreak,
                            ).map((badge) => (
                              <span className="badge badge-success" key={badge}>
                                {badge}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {member.attention.length ? (
                          <p className="muted tiny">{member.attention.join('；')}</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <p className="muted tiny" style={{ marginTop: 8 }}>
                    {weekly.disclaimer}
                  </p>
                </section>
              ) : null}

              <section className="card">
                <h2 className="card-title">家庭鼓励榜</h2>
                <p className="muted small">
                  只统计家庭鼓励，不排名血压、血糖等健康指标。连续天数按家庭收到的鼓励计算。
                </p>
                {rankedMembers.length ? (
                  <div className="stack">
                    {rankedMembers.map((member, index) => (
                      <div className="leaderboard-row" key={member.patientId}>
                        <strong className="leaderboard-rank">#{index + 1}</strong>
                        <span className="leaderboard-name">
                          {member.patientName}
                          {member.patientId === state.currentPatientId ? '（我）' : ''}
                          <small className="muted tiny" style={{ display: 'block' }}>
                            {member.relationship} · 鼓励 {member.encouragementCount ?? 0} 次
                            {member.encouragementStreak
                              ? ` · 连续 ${member.encouragementStreak} 天`
                              : ''}
                          </small>
                        </span>
                        <span className="encouragement-badges">
                          {encouragementBadges(
                            member.encouragementCount,
                            member.encouragementStreak,
                          )
                            .slice(0, 2)
                            .map((badge) => (
                              <span className="badge badge-success" key={badge}>
                                {badge}
                              </span>
                            ))}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted small">还没有家庭鼓励记录，先给家人打卡吧。</p>
                )}
              </section>

              {state.canManage ? (
              <section className="card">
                <h2 className="card-title">添加家庭成员</h2>
                <form className="stack" onSubmit={(event) => void addMember(event)}>
                  <label className="field">
                    <span>姓名</span>
                    <input
                      className="input"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="家庭成员姓名"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>身份证号（必填）</span>
                    <input
                      className="input"
                      value={form.idNumber}
                      onChange={(e) => setForm({ ...form, idNumber: e.target.value })}
                      placeholder="18 位身份证号"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>与本人关系（必填）</span>
                    <select
                      className="input"
                      value={form.relationship}
                      onChange={(e) => setForm({ ...form, relationship: e.target.value })}
                      required
                    >
                      <option value="">请选择</option>
                      {RELATIONSHIPS.map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <div className="field">
                    <span>疾病管理分类（可多选）</span>
                    <div className="chip-row">
                      {DISEASE_MANAGEMENT_CATEGORIES.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          className={`chip${
                            form.managementCategories.includes(item.value) ? ' active' : ''
                          }`}
                          aria-pressed={form.managementCategories.includes(item.value)}
                          onClick={() =>
                            setForm((current) => {
                              const selected = current.managementCategories.includes(item.value);
                              return {
                                ...current,
                                managementCategories: selected
                                  ? current.managementCategories.filter((value) => value !== item.value)
                                  : [...current.managementCategories, item.value],
                                generalCategory: selected ? current.generalCategory : '',
                              };
                            })
                          }
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="field">
                    <span>一般管理分类（单选）</span>
                    <select
                      className="input"
                      value={form.generalCategory}
                      onChange={(e) =>
                        setForm((current) => ({
                          ...current,
                          generalCategory: e.target.value,
                          managementCategories: e.target.value ? [] : current.managementCategories,
                        }))
                      }
                    >
                      <option value="">未选择</option>
                      <option value="suboptimal_health">亚健康状态</option>
                      <option value="health_management">健康管理</option>
                    </select>
                    <small className="muted tiny">
                      亚健康状态 / 健康管理与疾病管理分类互斥。
                    </small>
                  </label>
                  <div className="row-actions">
                    <label className="field" style={{ flex: 1 }}>
                      <span>性别</span>
                      <select
                        className="input"
                        value={form.sex}
                        onChange={(e) => setForm({ ...form, sex: e.target.value })}
                      >
                        <option value="">未知</option>
                        <option value="male">男</option>
                        <option value="female">女</option>
                      </select>
                    </label>
                    <label className="field" style={{ flex: 1 }}>
                      <span>出生日期</span>
                      <input
                        className="input"
                        type="date"
                        value={form.birthDate}
                        onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                      />
                    </label>
                  </div>
                  <button className="btn btn-primary btn-block" type="submit">
                    添加家庭成员
                  </button>
                </form>
              </section>
              ) : (
                <section className="card">
                  <p className="muted small">
                    家庭成员信息由家庭管理员维护；您可以查看共享健康信息。
                  </p>
                </section>
              )}

              <section className="card">
                <h2 className="card-title">家属健康状况</h2>
                <p className="muted small">
                  家庭成员相互可见最近健康记录、管理计划和服务安排，用于相互监督鼓励。
                  仅家庭成员可见；退出家庭后停止共享。
                </p>
                <div className="stack">
                  {overview.map((member) => {
                    const memberState = state.members.find(
                      (item) => item.patientId === member.patientId,
                    );
                    const expanded = expandedMemberId === member.patientId;
                    const isSelf = member.patientId === state.currentPatientId;
                    return (
                      <div key={member.patientId} className="card family-health-card">
                        <div className="row-between">
                          <strong>{member.name}</strong>
                          <div className="row-actions">
                            <span className="badge badge-info">{member.relationship}</span>
                            <button
                              type="button"
                              className="btn btn-secondary small-button"
                              aria-expanded={expanded}
                              onClick={() =>
                                toggleMember(member.patientId, member.shared)
                              }
                            >
                              {expanded ? '收起' : '查看家属状况'}
                            </button>
                          </div>
                        </div>
                        <p className="muted small">
                          {member.sex === 'male' ? '男' : member.sex === 'female' ? '女' : '性别未录'}
                          {member.age ? ` · ${member.age} 岁` : ''}
                          {member.diseases.length ? ` · ${member.diseases.join('、')}` : ''}
                        </p>
                        {member.shared === false ? (
                          <p className="muted small" style={{ marginTop: 8 }}>
                            该成员已关闭健康数据共享，仅显示姓名和家庭关系。
                          </p>
                        ) : (
                          <>
                            <p className="small">
                              最近血压：
                              {member.latestBp
                                ? `${member.latestBp.systolic ?? '-'}/${member.latestBp.diastolic ?? '-'} mmHg`
                                : '暂无'}
                              ；最近血糖：
                              {member.latestGlucose
                                ? `${member.latestGlucose.value ?? '-'} mmol/L`
                                : '暂无'}
                            </p>
                            {expanded ? (
                              <div className="family-health-detail">
                                <p className="small">
                                  体重：{metric(member.latestWeight?.weightKg, ' kg')}
                                  ；BMI：{metric(member.bmi)}
                                  ；腰围：{metric(member.waistCm, ' cm')}
                                </p>
                                <p className="small">
                                  血氧：{metric(member.latestSpo2?.spo2, '%')}
                                </p>
                                <p className="small">
                                  血脂：TC {metric(member.latestOther?.totalCholesterol, ' mmol/L')}
                                  ；TG {metric(member.latestOther?.triglycerides, ' mmol/L')}
                                  ；LDL-C {metric(member.latestOther?.ldl, ' mmol/L')}
                                  ；HDL-C {metric(member.latestOther?.hdl, ' mmol/L')}
                                </p>
                                <p className="small">
                                  HbA1c：{metric(member.latestOther?.hba1c, '%')}
                                  ；C 肽：{metric(member.latestOther?.cPeptide, ' ng/mL')}
                                  ；尿酸：{metric(member.latestOther?.uricAcid, ' μmol/L')}
                                </p>
                                <p className="muted tiny">
                                  最近检查更新：
                                  {member.latestOtherAt
                                    ? formatDateTime(member.latestOtherAt)
                                    : '暂无'}
                                </p>
                                <div className="family-timeline">
                                  <div className="row-between">
                                    <strong className="small">健康趋势（近 90 天）</strong>
                                    <button
                                      type="button"
                                      className="btn btn-ghost small-button"
                                      disabled={timelineLoading[member.patientId]}
                                      onClick={() => void loadTimeline(member.patientId)}
                                    >
                                      {timelineLoading[member.patientId] ? '加载中…' : '刷新'}
                                    </button>
                                  </div>
                                  {timelineErrors[member.patientId] ? (
                                    <p className="alert alert-warning small">
                                      {timelineErrors[member.patientId]}
                                    </p>
                                  ) : null}
                                  {timelines[member.patientId] ? (
                                    <>
                                      {timelines[member.patientId].bp.length ? (
                                        <FamilyTrendChart
                                          title="血压"
                                          unit="mmHg"
                                          series={[
                                            {
                                              label: '收缩压',
                                              color: '#0f766e',
                                              points: timelines[member.patientId].bp.map((item) => ({
                                                at: item.at,
                                                value: item.systolic,
                                              })),
                                            },
                                            {
                                              label: '舒张压',
                                              color: '#2563eb',
                                              points: timelines[member.patientId].bp.map((item) => ({
                                                at: item.at,
                                                value: item.diastolic,
                                              })),
                                            },
                                          ]}
                                        />
                                      ) : null}
                                      {timelines[member.patientId].glucose.length ? (
                                        <FamilyTrendChart
                                          title="血糖"
                                          unit="mmol/L"
                                          variant="glucose-bars"
                                          series={[
                                            {
                                              label: '血糖',
                                              color: '#b45309',
                                              points: timelines[member.patientId].glucose.map((item) => ({
                                                at: item.at,
                                                value: item.value,
                                                context: item.context,
                                                flag: item.evaluation?.status,
                                              })),
                                            },
                                          ]}
                                        />
                                      ) : null}
                                      {timelines[member.patientId].weight.length ? (
                                        <FamilyTrendChart
                                          title="体重"
                                          unit="kg"
                                          series={[
                                            {
                                              label: '体重',
                                              color: '#7c3aed',
                                              points: timelines[member.patientId].weight.map((item) => ({
                                                at: item.at,
                                                value: item.weightKg,
                                              })),
                                            },
                                          ]}
                                        />
                                      ) : null}
                                      {!timelines[member.patientId].bp.length &&
                                      !timelines[member.patientId].glucose.length &&
                                      !timelines[member.patientId].weight.length ? (
                                        <p className="muted small">近 90 天暂无可绘制的趋势数据。</p>
                                      ) : null}
                                      {timelines[member.patientId].labs.length ? (
                                        <div className="family-lab-timeline">
                                          <p className="muted tiny">最近检验</p>
                                          {timelines[member.patientId].labs
                                            .slice(-3)
                                            .reverse()
                                            .map((lab) => (
                                              <p className="small" key={lab.at}>
                                                {formatDateTime(lab.at)}：HbA1c {metric(lab.hba1c, '%')}
                                                ；C 肽 {metric(lab.cPeptide, ' ng/mL')}
                                                ；TC {metric(lab.totalCholesterol, ' mmol/L')}
                                                ；LDL-C {metric(lab.ldl, ' mmol/L')}
                                                ；尿酸 {metric(lab.uricAcid, ' μmol/L')}
                                              </p>
                                            ))}
                                        </div>
                                      ) : null}
                                      {timelines[member.patientId].alerts.length ? (
                                        <p className="muted tiny">
                                          近 90 天异常提醒 {timelines[member.patientId].alerts.length} 次
                                        </p>
                                      ) : null}
                                    </>
                                  ) : timelineLoading[member.patientId] ? (
                                    <p className="muted small">趋势加载中…</p>
                                  ) : null}
                                </div>
                                <div className="proxy-record">
                                  <div className="row-between">
                                    <strong className="small">家属代记</strong>
                                    <button
                                      type="button"
                                      className="btn btn-secondary small-button"
                                      onClick={() =>
                                        setProxyMemberId(
                                          proxyMemberId === member.patientId
                                            ? ''
                                            : member.patientId,
                                        )
                                      }
                                    >
                                      {proxyMemberId === member.patientId ? '收起' : '代记健康'}
                                    </button>
                                  </div>
                                  <p className="muted tiny">
                                    默认已授权；异常将按慢病管理规则触发医护预警。
                                  </p>
                                  {proxyMemberId === member.patientId ? (
                                    <form className="stack" onSubmit={(event) => void saveProxyMeasurement(event)}>
                                      <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                                        <label className="field" style={{ flex: '1 1 45%' }}>
                                          <span>指标</span>
                                          <select
                                            className="input"
                                            value={proxyType}
                                            onChange={(event) => {
                                              setProxyType(event.target.value as ProxyType);
                                              setProxyValues({});
                                            }}
                                          >
                                            {PROXY_TYPES.map((item) => (
                                              <option key={item.value} value={item.value}>
                                                {item.label}
                                              </option>
                                            ))}
                                          </select>
                                        </label>
                                        <label className="field" style={{ flex: '1 1 45%' }}>
                                          <span>记录时间</span>
                                          <input
                                            className="input"
                                            type="datetime-local"
                                            value={proxyMeasuredAt}
                                            onChange={(event) => setProxyMeasuredAt(event.target.value)}
                                            required
                                          />
                                        </label>
                                      </div>
                                      {proxyType === 'blood_pressure' ? (
                                        <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                                          <label className="field" style={{ flex: '1 1 30%' }}>
                                            <span>收缩压</span>
                                            <input className="input" type="number" min="40" max="300" required value={proxyValues.systolic ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, systolic: event.target.value })} />
                                          </label>
                                          <label className="field" style={{ flex: '1 1 30%' }}>
                                            <span>舒张压</span>
                                            <input className="input" type="number" min="20" max="200" required value={proxyValues.diastolic ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, diastolic: event.target.value })} />
                                          </label>
                                          <label className="field" style={{ flex: '1 1 30%' }}>
                                            <span>脉搏（可选）</span>
                                            <input className="input" type="number" min="20" max="250" value={proxyValues.pulse ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, pulse: event.target.value })} />
                                          </label>
                                        </div>
                                      ) : null}
                                      {proxyType === 'glucose' ? (
                                        <label className="field">
                                          <span>血糖（mmol/L）</span>
                                          <input className="input" type="number" step="0.1" min="0.5" max="50" required value={proxyValues.value ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, value: event.target.value })} />
                                        </label>
                                      ) : null}
                                      {proxyType === 'weight' ? (
                                        <label className="field">
                                          <span>体重（kg）</span>
                                          <input className="input" type="number" step="0.1" min="2" max="500" required value={proxyValues.weightKg ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, weightKg: event.target.value })} />
                                        </label>
                                      ) : null}
                                      {proxyType === 'spo2' ? (
                                        <label className="field">
                                          <span>血氧（%）</span>
                                          <input className="input" type="number" min="50" max="100" required value={proxyValues.spo2 ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, spo2: event.target.value })} />
                                        </label>
                                      ) : null}
                                      {proxyType === 'other' ? (
                                        <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                                          {[
                                            ['hba1c', 'HbA1c %'],
                                            ['cPeptide', 'C 肽 ng/mL'],
                                            ['totalCholesterol', 'TC mmol/L'],
                                            ['triglycerides', 'TG mmol/L'],
                                            ['ldl', 'LDL-C mmol/L'],
                                            ['hdl', 'HDL-C mmol/L'],
                                            ['uricAcid', '尿酸 μmol/L'],
                                          ].map(([key, label]) => (
                                            <label className="field" style={{ flex: '1 1 45%' }} key={key}>
                                              <span>{label}</span>
                                              <input className="input" type="number" step="0.01" value={proxyValues[key] ?? ''} onChange={(event) => setProxyValues({ ...proxyValues, [key]: event.target.value })} />
                                            </label>
                                          ))}
                                        </div>
                                      ) : null}
                                      <button className="btn btn-primary btn-block" type="submit" disabled={proxySaving}>
                                        {proxySaving ? '保存中…' : '保存代记'}
                                      </button>
                                    </form>
                                  ) : null}
                                </div>
                                {!isSelf ? (
                                  <div className="row-between" style={{ marginTop: 8 }}>
                                    <span className="muted tiny">
                                      家庭已鼓励 {member.encouragementCount ?? 0} 次
                                      {member.encouragementStreak
                                        ? ` · 连续 ${member.encouragementStreak} 天`
                                        : ''}
                                    </span>
                                    <button
                                      type="button"
                                      className="btn btn-primary small-button"
                                      disabled={Boolean(memberState?.encouragedAt)}
                                      onClick={() => void encourage(member.patientId)}
                                    >
                                      {memberState?.encouragedAt ? '已鼓励' : '鼓励打卡'}
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                            <p className="small">
                              管理计划：{member.planTitle || '暂无'}；待随访 {member.openFollowUps} 项
                            </p>
                            <p className="small">
                              本周健康行动：{member.actionCompleted}/{member.actionTotal} 项
                            </p>
                            {member.nextService ? (
                              <p className="small">
                                下次服务：{formatDateTime(member.nextService.dueAt)} {member.nextService.title}
                              </p>
                            ) : null}
                            {member.healthUpdatedAt ? (
                              <p className="muted tiny">
                                最近记录：{formatDateTime(member.healthUpdatedAt)}
                              </p>
                            ) : null}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </>
      ) : null}

      <button className="btn btn-ghost" type="button" onClick={() => navigate('/')}>
        返回首页
      </button>
    </AppFrame>
  );
}
