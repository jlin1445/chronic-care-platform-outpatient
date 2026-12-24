import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, isNetworkError } from '../api/client';
import type {
  LifestyleRecord,
  Measurement,
  PatientCarePlan,
  PatientEducationCard,
  PatientEducationResponse,
  PatientProfile,
  PatientReferral,
  PatientTask,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { FamilyHomeCard } from '../components/FamilyHomeCard';
import { Icon } from '../components/Icon';
import { ErrorBanner, Loading, OfflineBanner } from '../components/ui';
import {
  buildDiabetesSeriesUrl,
  DIABETES_SERIES_EPISODE_COUNT,
  readDiabetesSeriesProgress,
} from '../core/diabetesScience';
import {
  buildHypertensionSeriesUrl,
  HYPERTENSION_SERIES_EPISODE_COUNT,
  readHypertensionSeriesProgress,
} from '../core/hypertensionScience';
import { formatDateTime } from '../core/format';
import { localStorageQueue } from '../core/offlineQueue';
import { localStorageMessages } from '../core/messages';
import { homeCacheKey } from '../core/storage';
import { speakText, stopSpeaking } from '../core/speech';
import {
  DEFAULT_PATIENT_PREFERENCES,
  applyPatientTextSize,
  greetingFor,
  loadPatientPreferences,
  reminderWindowLabel,
  type PatientPreferences,
} from '../core/patientPreferences';

function sameLocalDay(value: string, now = new Date()): boolean {
  const date = new Date(value);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function startOfLocalWeek(now = new Date()): Date {
  const start = new Date(now);
  const day = start.getDay();
  start.setDate(start.getDate() - ((day + 6) % 7));
  start.setHours(0, 0, 0, 0);
  return start;
}

interface ServiceStatus {
  tier: 'free' | 'paid';
  packageName: string | null;
  startAt: string | null;
  endAt: string | null;
  status: string;
  benefits: string[];
  benefitFrequencies: Record<string, number>;
  durationMonths: number | null;
  frequencyPolicy: 'package' | 'national_guideline';
}

const SERVICE_BENEFIT_LABELS: Record<string, string> = {
  basic_followup: '基础随访',
  health_education: '健康教育',
  lifestyle: '生活方式指导',
  report_review: '报告解读',
  priority_followup: '优先随访',
  psych_care: '心理关怀',
  nutrition: '营养指导',
  exercise: '运动指导',
  medication_reminder: '用药提醒',
  family_management: '家庭健康管理',
  partner_service: '合作方健康服务',
  annual_review: '年度健康评估',
};

function serviceWeeksLabel(weeks: number | undefined): string {
  return String(Number(weeks) || 4);
}

interface CachedHome {
  profile: PatientProfile;
  carePlan?: PatientCarePlan | null;
}

export function HomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [carePlan, setCarePlan] = useState<PatientCarePlan | null>(null);
  const [service, setService] = useState<ServiceStatus | null>(null);
  const [referrals, setReferrals] = useState<PatientReferral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);
  const [queueSize, setQueueSize] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [todayDone, setTodayDone] = useState<Record<string, boolean>>({});
  const [lifestyleDone, setLifestyleDone] = useState(false);
  const [openTasks, setOpenTasks] = useState<PatientTask[]>([]);
  const [education, setEducation] = useState<PatientEducationCard[]>([]);
  const [educationDisclaimer, setEducationDisclaimer] = useState('');
  const [educationFeedback, setEducationFeedback] = useState<
    Record<string, 'helpful' | 'not_helpful'>
  >({});
  const [feedbackComposer, setFeedbackComposer] = useState<string | null>(null);
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackSending, setFeedbackSending] = useState<string | null>(null);
  const [recentMeasurements, setRecentMeasurements] = useState<Measurement[]>([]);
  const [preferences, setPreferences] = useState<PatientPreferences>(
    DEFAULT_PATIENT_PREFERENCES,
  );
  const [deferredToday, setDeferredToday] = useState(false);
  const [showMoreHome, setShowMoreHome] = useState(false);
  const [voiceHint, setVoiceHint] = useState('');
  const [, setScienceProgressTick] = useState(0);

  useEffect(() => {
    void load().then(() => {
      if (navigator.onLine) void syncQueue();
    });
    const onOnline = () => {
      setOffline(false);
      void syncQueue();
    };
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!user) return;
    const next = loadPatientPreferences(user.id);
    setPreferences(next);
    applyPatientTextSize(next.largeText);
  }, [user?.id]);

  // The handbook microsites are separate static documents. Re-read local
  // progress when the page is restored from bfcache or returns to foreground,
  // so the "继续互动学习" cards reflect a newly completed episode.
  useEffect(() => {
    const refresh = () => setScienceProgressTick((value) => value + 1);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  async function load() {
    if (!user) return;
    setLoading(true);
    setError('');
    setQueueSize(localStorageQueue(user.id).size());

    try {
      const [
        nextProfile,
        measurements,
        nextCarePlan,
        nextReferrals,
        nextTasks,
        nextLifestyle,
        nextEducation,
        nextService,
      ] = await Promise.all([
        api.get<PatientProfile>('/me'),
        api.get<Measurement[]>('/me/measurements'),
        api.get<{ plan: PatientCarePlan | null }>('/me/care-plan'),
        api.get<PatientReferral[]>('/me/referrals'),
        api.get<PatientTask[]>('/me/tasks').catch(() => []),
        api
          .get<{ latest: LifestyleRecord | null }>('/me/lifestyle')
          .catch(() => ({ latest: null })),
        api
          .get<PatientEducationResponse>('/me/education/recommendations')
          .catch(() => ({ data: [], meta: {}, disclaimer: '' })),
        api
          .get<ServiceStatus>('/me/service')
          .catch(() => ({ tier: 'free' as const, packageName: null, startAt: null, endAt: null, status: 'free', benefits: [], benefitFrequencies: {}, durationMonths: null, frequencyPolicy: 'national_guideline' as const })),
      ]);

      if (!nextProfile.consentActive) {
        navigate('/consent', { replace: true });
        return;
      }

      const todayTypes = new Set(
        measurements
          .filter((item) => sameLocalDay(item.measuredAt))
          .map((item) => item.type),
      );
      const weekAgo = Date.now() - 7 * 86_400_000;
      const weightDone = measurements.some(
        (item) =>
          item.type === 'weight' &&
          new Date(item.measuredAt).getTime() >= weekAgo,
      );
      const latestLifestyle = nextLifestyle.latest;
      const cached: CachedHome = {
        profile: nextProfile,
        carePlan: nextCarePlan.plan,
      };
      localStorage.setItem(homeCacheKey(user.id), JSON.stringify(cached));
      setProfile(nextProfile);
      setRecentMeasurements(measurements);
      setCarePlan(nextCarePlan.plan);
      setReferrals(nextReferrals);
      setTodayDone({
        blood_pressure: todayTypes.has('blood_pressure'),
        glucose: todayTypes.has('glucose'),
        weight: weightDone,
      });
      setLifestyleDone(
        Boolean(
          latestLifestyle &&
            new Date(latestLifestyle.recordedAt).getTime() >=
              startOfLocalWeek().getTime(),
        ),
      );
      setOpenTasks(nextTasks);
      setEducation(nextEducation.data ?? []);
      setEducationDisclaimer(nextEducation.disclaimer ?? '');
      setService(nextService);
      setOffline(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      if (isNetworkError(err)) {
        setOffline(true);
        const raw = localStorage.getItem(homeCacheKey(user.id));
        if (raw) {
          try {
            const cached = JSON.parse(raw) as CachedHome;
            setProfile(cached.profile);
            setCarePlan(cached.carePlan ?? null);
          } catch {
            // Ignore malformed cache.
          }
        }
      } else {
        setError(err instanceof Error ? err.message : '加载失败，请重试');
      }
    } finally {
      setLoading(false);
    }
  }

  async function syncQueue() {
    if (!user || syncing) return;
    const queue = localStorageQueue(user.id);
    if (queue.size() === 0) {
      setQueueSize(0);
      return;
    }
    setSyncing(true);
    try {
      const result = await queue.sync((payload) => api.post('/me/measurements', payload));
      if (result.synced > 0) {
        localStorageMessages(user.id).add({
          title: '离线记录已同步',
          body: `已同步 ${result.synced} 条记录。`,
        });
        await load();
      }
      setQueueSize(queue.size());
    } finally {
      setSyncing(false);
    }
  }

  async function sendEducationFeedback(
    cardId: string,
    helpful: boolean,
    note?: string,
  ): Promise<void> {
    setFeedbackSending(cardId);
    try {
      await api.post('/me/education/feedback', {
        cardId,
        helpful,
        note: note?.trim() || undefined,
      });
      setEducationFeedback((current) => ({
        ...current,
        [cardId]: helpful ? 'helpful' : 'not_helpful',
      }));
      setFeedbackComposer(null);
      setFeedbackNote('');
    } catch {
      // Keep the card usable; the patient can retry from the same button.
    } finally {
      setFeedbackSending(null);
    }
  }

  function playVoice(text: string) {
    const started = speakText(text);
    setVoiceHint(
      started
        ? ''
        : '当前浏览器不支持语音播报。请使用手机系统“朗读屏幕”，或升级微信/浏览器后再试。',
    );
  }

  const displayName =
    preferences.preferredName.trim() || profile?.displayName || '朋友';
  const todayActions = [
    {
      key: 'blood_pressure',
      title: '测血压',
      subtitle: '静坐 5 分钟，再测一次',
      why: '医护想看看这周的血压变化，判断现在的药是否合适。',
      done: todayDone.blood_pressure,
      to: '/record?type=blood_pressure',
    },
    {
      key: 'glucose',
      title: '测血糖',
      subtitle: '按医护约定的时间测量',
      why: '记录餐前、餐后血糖，医护才能判断饮食和用药是否合适。',
      done: todayDone.glucose,
      to: '/record?type=glucose',
    },
    {
      key: 'weight',
      title: '称体重',
      subtitle: '每周至少记录 1 次',
      why: '体重变化能帮助医护了解近期状态。',
      done: todayDone.weight,
      to: '/record?type=weight',
    },
    {
      key: 'lifestyle',
      title: '健康生活方式',
      subtitle: '用 2 分钟打卡今天的情况',
      why: '睡眠、饮食和活动会影响血压血糖，医护会一起看。',
      done: lifestyleDone,
      to: '/lifestyle',
    },
  ];
  const primaryAction = todayActions.find((item) => !item.done);
  const allTodayDone = todayActions.every((item) => item.done);
  const weekStart = startOfLocalWeek();
  const previousWeekStart = new Date(weekStart);
  previousWeekStart.setDate(previousWeekStart.getDate() - 7);
  const weekMeasurements = recentMeasurements.filter(
    (item) => new Date(item.measuredAt).getTime() >= weekStart.getTime(),
  );
  const previousWeekMeasurements = recentMeasurements.filter((item) => {
    const at = new Date(item.measuredAt).getTime();
    return (
      at >= previousWeekStart.getTime() && at < weekStart.getTime()
    );
  });
  const weekDayKeys = new Set(
    weekMeasurements.map((item) => {
      const date = new Date(item.measuredAt);
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    }),
  );
  const previousWeekDays = new Set(
    previousWeekMeasurements.map((item) => {
      const date = new Date(item.measuredAt);
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    }),
  ).size;
  const weekDayLabels = ['一', '二', '三', '四', '五', '六', '日'];
  const weekDayDots = weekDayLabels.map((label, index) => {
    const day = new Date(weekStart);
    day.setDate(day.getDate() + index);
    const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
    return { label, date: day, recorded: weekDayKeys.has(key) };
  });
  const weekRecordedDays = weekDayDots.filter((item) => item.recorded).length;
  const reminderLabel = reminderWindowLabel(preferences.reminderWindow);
  const weekBp = weekMeasurements.filter((item) => item.type === 'blood_pressure');
  const weekGlucose = weekMeasurements.filter((item) => item.type === 'glucose');
  const average = (values: number[]) =>
    values.length
      ? Math.round(
          (values.reduce((sum, value) => sum + value, 0) / values.length) * 10,
        ) / 10
      : null;
  const averageBpSystolic = average(
    weekBp.map((item) => Number(item.values.systolic)).filter(Number.isFinite),
  );
  const averageBpDiastolic = average(
    weekBp.map((item) => Number(item.values.diastolic)).filter(Number.isFinite),
  );
  const averageGlucose = average(
    weekGlucose
      .map((item) => Number(item.values.value ?? item.values.glucose))
      .filter(Number.isFinite),
  );
  const weeklySummaryText = [
    `这周您记录了 ${weekRecordedDays} 天。`,
    averageBpSystolic !== null && averageBpDiastolic !== null
      ? `血压平均 ${averageBpSystolic}/${averageBpDiastolic} mmHg，共 ${weekBp.length} 次。`
      : '本周还没有血压记录，下次早饭后测一次就好。',
    averageGlucose !== null
      ? `血糖平均 ${averageGlucose} mmol/L，共 ${weekGlucose.length} 次。`
      : '本周还没有血糖记录，按医护约定的时间测一次就好。',
    '按自己的节奏来，不用追求完美。',
  ].join(' ');
  const topicMatchers: Record<string, RegExp> = {
    blood_pressure: /血压|高血压/,
    glucose: /血糖|糖尿病/,
    diet: /饮食|营养|盐|膳食|吃/,
    exercise: /运动|活动|走|锻炼/,
    sleep: /睡眠|打鼾|失眠/,
    psych: /心理|情绪|压力|焦虑|抑郁/,
  };
  const visibleEducation = preferences.contentTopics.length
    ? education.filter(
        (item) =>
          item.safety ||
          preferences.contentTopics.some((topic) =>
            topicMatchers[topic]?.test(
              `${item.title} ${item.summary} ${item.diseaseName} ${item.sectionKey}`,
            ),
          ),
      )
    : education;
  const diabetesSeriesUrl = buildDiabetesSeriesUrl(user?.id);
  const diabetesSeriesSameOrigin =
    new URL(diabetesSeriesUrl).origin === window.location.origin;
  const diabetesSeriesReadCount = diabetesSeriesSameOrigin
    ? readDiabetesSeriesProgress(user?.id)
    : 0;
  const hypertensionSeriesUrl = buildHypertensionSeriesUrl(user?.id);
  const hypertensionSeriesSameOrigin =
    new URL(hypertensionSeriesUrl).origin === window.location.origin;
  const hypertensionSeriesReadCount = hypertensionSeriesSameOrigin
    ? readHypertensionSeriesProgress(user?.id)
    : 0;

  useEffect(() => () => stopSpeaking(), []);

  if (loading && !profile) {
    return (
      <AppFrame title="顺心健康 · 以家庭为中心的健康管家">
        <Loading />
      </AppFrame>
    );
  }

  return (
    <AppFrame title="顺心健康 · 以家庭为中心的健康管家">
      {offline ? <OfflineBanner /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      <section style={{ padding: '4px 2px 14px' }}>
        <h2 style={{ margin: 0, fontSize: 26, lineHeight: 1.25 }}>
          您好，{displayName}
        </h2>
        <p className="muted small" style={{ margin: '4px 0 0' }}>
          {greetingFor()}，慢慢来就好。
        </p>
        <p className="muted small" style={{ margin: '6px 0 0' }}>
          {primaryAction
            ? `今天先做一件小事：${primaryAction.title}`
            : '今天的记录已经完成，辛苦了。'}
        </p>
      </section>

      <div className="alert alert-error home-emergency" role="note">
        <strong>紧急情况：</strong>
        胸痛、呼吸困难、言语不清、意识改变或严重低血糖无法吞咽时，请立即
        <a href="tel:120">拨打 120</a>，不要等待 App 回复，不要自行加药。
      </div>

      <section className="card today-hero" aria-labelledby="today-hero-title">
        {deferredToday ? (
          <>
            <span className="badge badge-info">今天先休息</span>
            <h2 className="card-title" id="today-hero-title" style={{ marginTop: 8 }}>
              没关系，明天再继续
            </h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              健康管理不是考试，少做一天也不会前功尽弃。今天可以先看看自己的计划。
            </p>
            <div className="row-actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeferredToday(false)}
              >
                还是做一下
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => navigate('/tasks')}
              >
                查看今天的小计划
              </button>
            </div>
          </>
        ) : primaryAction ? (
          <>
            <div className="row-between" style={{ alignItems: 'flex-start' }}>
              <span className="badge badge-info">今天最重要</span>
              <span className="muted tiny">建议 {reminderLabel}</span>
            </div>
            <h2 className="card-title" id="today-hero-title" style={{ marginTop: 10, fontSize: 23 }}>
              {primaryAction.title}
            </h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              {primaryAction.subtitle}
            </p>
            <p className="warm-why">
              为什么做：{primaryAction.why}
            </p>
            <div className="row-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(primaryAction.to)}
              >
                开始记录
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeferredToday(true)}
              >
                今天不方便
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() =>
                  playVoice(
                    `${primaryAction.title}。${primaryAction.subtitle}。${primaryAction.why}`,
                  )
                }
              >
                听一听
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="badge badge-success">今天已完成</span>
            <h2 className="card-title" id="today-hero-title" style={{ marginTop: 8 }}>
              今天的记录完成了，辛苦了
            </h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              不用再反复测量。看看这周的变化，或者给医护留句话。
            </p>
            <div className="row-actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate('/trends')}
              >
                看看本周变化
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate('/messages')}
              >
                给医护留言
              </button>
            </div>
          </>
        )}
      </section>

      <section className="card" aria-label="本周记录小进步">
        <div className="row-between">
          <h2 className="card-title" style={{ marginBottom: 0 }}>
            这周的小进步
          </h2>
          <span className="badge badge-success">{weekRecordedDays}/7 天</span>
        </div>
        <div className="week-dots" aria-label="本周记录情况">
          {weekDayDots.map((item) => (
            <div className="week-dot-item" key={item.label}>
              <span
                className={`week-dot ${item.recorded ? 'recorded' : ''}`}
                aria-label={`周${item.label}${item.recorded ? '已记录' : '未记录'}`}
              >
                {item.recorded ? '✓' : '·'}
              </span>
              <span className="muted tiny">周{item.label}</span>
            </div>
          ))}
        </div>
        <p className="muted small" style={{ margin: '10px 0 0' }}>
          {weekRecordedDays === 0
            ? '从今天开始记录，哪怕只记一次，也是照顾自己的开始。'
            : previousWeekDays > 0
              ? `本周已记录 ${weekRecordedDays} 天，上周 ${previousWeekDays} 天。按自己的节奏来就好。`
              : `本周已记录 ${weekRecordedDays} 天。按自己的节奏来就好。`}
        </p>
      </section>

      <section className="card" aria-labelledby="weekly-summary-title">
        <div className="row-between">
          <h2 className="card-title" id="weekly-summary-title">
            这周的身体小结
          </h2>
          <div className="row-actions" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => playVoice(weeklySummaryText)}
            >
              听一听
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => navigate('/trends')}
            >
              查看趋势
            </button>
          </div>
        </div>
        <p className="muted small" style={{ marginTop: 0, lineHeight: 1.8 }}>
          {weeklySummaryText}
        </p>
      </section>


      <section className="card today-card" aria-labelledby="today-title">
        <div className="row-between">
          <div>
            <h2 className="card-title" id="today-title">
              今天的小计划
            </h2>
            <p className="card-subtitle">做一件就好，不用全部完成。</p>
          </div>
          <span className="muted tiny">
            {new Date().toLocaleDateString('zh-CN', {
              month: 'numeric',
              day: 'numeric',
            })}
          </span>
        </div>

        <div className="today-list">
          {[
            {
              key: 'blood_pressure',
              title: '测血压',
              subtitle: '每天测量 · 静坐 5 分钟',
              done: todayDone.blood_pressure,
              optional: false,
              to: '/record?type=blood_pressure',
            },
            {
              key: 'glucose',
              title: '测血糖',
              subtitle: '每天按医护约定时间',
              done: todayDone.glucose,
              optional: false,
              to: '/record?type=glucose',
            },
            {
              key: 'weight',
              title: '测体重',
              subtitle: '每周至少记录 1 次',
              done: todayDone.weight,
              optional: false,
              to: '/record?type=weight',
            },
            {
              key: 'lifestyle',
              title: '健康生活方式',
              subtitle: '每周 2 分钟打卡',
              done: lifestyleDone,
              optional: false,
              to: '/lifestyle',
            },
            {
              key: 'other',
              title: '其他',
              subtitle: '血脂、尿酸、症状（可多选）',
              done: false,
              optional: true,
              to: '/other',
            },
          ].map((action) => {
            const optional = Boolean(action.optional);
            const badgeClass = action.done
              ? 'badge-success'
              : 'badge-info';
            const badgeText = action.done ? '已完成' : '去记录';
            return (
              <button
                key={action.key}
                type="button"
                className={`today-item ${
                  !action.done && !optional ? 'today-item-pending' : ''
                }`}
                aria-label={`${action.title}，${badgeText}`}
                onClick={() => navigate(action.to)}
              >
                <span>
                  <strong>{action.title}</strong>
                  <small>{action.subtitle}</small>
                </span>
                <span className={`badge ${badgeClass}`}>{badgeText}</span>
              </button>
            );
          })}
        </div>

        {openTasks.length ? (
          <>
            <p className="today-section-title">随访与复测</p>
            <div className="today-list">
              {openTasks.slice(0, 3).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className="today-item"
                  aria-label={`${task.title}，待完成`}
                  onClick={() =>
                    navigate(
                      task.action?.type === 'record_weight'
                        ? '/record?type=weight'
                        : task.action?.type === 'record_blood_pressure'
                          ? '/record?type=blood_pressure'
                          : task.action?.type === 'upload_report'
                            ? '/documents'
                            : '/tasks',
                    )
                  }
                >
                  <span>
                    <strong>{task.title}</strong>
                    <small>
                      {task.scheduledAt
                        ? `计划：${formatDateTime(task.scheduledAt)}`
                        : task.description}
                    </small>
                  </span>
                  <span className="badge">去处理</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => navigate('/tasks')}
            >
              查看全部待办
            </button>
          </>
        ) : null}
      </section>

      <FamilyHomeCard />

      <section className="card" aria-labelledby="diabetes-series-title">
        <div className="row-between">
          <h2 className="card-title" id="diabetes-series-title">
            糖尿病防控 12 期
          </h2>
          <span className="badge badge-info">互动学习</span>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          从血糖原理、体检指标、饮食运动到低血糖急救与辟谣，12 期图文、90
          秒视频提要和互动小工具。内容用于健康教育参考，不替代医生诊疗。
        </p>
        {diabetesSeriesReadCount > 0 ? (
          <p className="muted tiny" style={{ margin: '6px 0' }}>
            本设备已读 {diabetesSeriesReadCount} /{' '}
            {DIABETES_SERIES_EPISODE_COUNT} 期
          </p>
        ) : null}
        <a className="btn btn-primary btn-block" href={diabetesSeriesUrl}>
          {diabetesSeriesReadCount > 0 ? '继续互动学习' : '开始互动学习'}
        </a>
      </section>

      <section className="card" aria-labelledby="hypertension-series-title">
        <div className="row-between">
          <h2 className="card-title" id="hypertension-series-title">
            高血压防控 12 期
          </h2>
          <span className="badge badge-info">互动学习</span>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          从家庭测压、减盐餐盘、运动睡眠到用药安全和急症识别，12
          期图文、互动小测和动手小工具。内容用于健康教育参考，不替代医生诊疗。
        </p>
        {hypertensionSeriesReadCount > 0 ? (
          <p className="muted tiny" style={{ margin: '6px 0' }}>
            本设备已读 {hypertensionSeriesReadCount} /{' '}
            {HYPERTENSION_SERIES_EPISODE_COUNT} 期
          </p>
        ) : null}
        <a className="btn btn-primary btn-block" href={hypertensionSeriesUrl}>
          {hypertensionSeriesReadCount > 0 ? '继续互动学习' : '开始互动学习'}
        </a>
      </section>

      <button
        type="button"
        className="btn btn-secondary btn-block home-more-toggle"
        aria-expanded={showMoreHome}
        onClick={() => setShowMoreHome((value) => !value)}
      >
        {showMoreHome ? '收起更多健康管理' : '展开更多健康管理'}
      </button>

      {showMoreHome ? (
        <>
      {carePlan ? (
        <section className="card" aria-labelledby="care-plan-title">
          <div className="row-between">
            <h2 className="card-title" id="care-plan-title">
              我的管理计划
            </h2>
            <span className="badge badge-success">v{carePlan.version}</span>
          </div>
          <p className="muted small" style={{ marginTop: 0 }}>
            {carePlan.title}
            {carePlan.signedAt
              ? ` · 医师签名 ${formatDateTime(carePlan.signedAt)}`
              : ''}
          </p>
          {carePlan.goals.length ? (
            <>
              <strong className="small">我的目标</strong>
              <ul style={{ margin: '6px 0 10px', paddingLeft: 20 }}>
                {carePlan.goals.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          ) : null}
          {carePlan.monitoring.length ? (
            <p className="small" style={{ marginBottom: 6 }}>
              <strong>监测：</strong>
              {carePlan.monitoring.join('；')}
            </p>
          ) : null}
          {carePlan.lifestyle.length ? (
            <p className="small" style={{ marginBottom: 6 }}>
              <strong>生活方式：</strong>
              {carePlan.lifestyle.join('；')}
            </p>
          ) : null}
          {carePlan.dietPlan ? (
            <button
              type="button"
              className="btn btn-secondary btn-block"
              style={{ marginTop: 10 }}
              onClick={() => navigate('/diet-plan')}
            >
              查看我的膳食处方
            </button>
          ) : null}
          {carePlan.followUp ? (
            <p className="small" style={{ marginBottom: 6 }}>
              <strong>随访：</strong>
              {carePlan.followUp}
            </p>
          ) : null}
          {carePlan.escalation ? (
            <p className="small" style={{ marginBottom: 0, color: '#b91c1c' }}>
              <strong>需要联系医护：</strong>
              {carePlan.escalation}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="card">
        <div className="row-between">
          <h2 className="card-title">我的健康行动</h2>
          <span className="badge badge-info">本周清单</span>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          根据您的病种生成可执行动作，勾选完成，逐步形成习惯。
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => navigate('/health-actions')}
        >
          查看本周健康行动
        </button>
      </section>


      <section className="card">
        <div className="row-between">
          <h2 className="card-title">我的服务安排</h2>
          <span className="badge badge-info">可确认</span>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          查看健康管理师的联系时间与方式，确认、改约或反馈暂不方便。
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => navigate('/service-appointments')}
        >
          查看服务安排
        </button>
      </section>

      <section className="card">
        <div className="row-between">
          <h2 className="card-title">我的生活方式处方</h2>
          <span className="badge badge-success">医护签名</span>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          饮食、运动、睡眠、心理统一处方；仅显示医护审核签名后的内容。
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => navigate('/lifestyle-prescription')}
        >
          查看四领域处方
        </button>
      </section>

      <section className="card">
        <div className="row-between">
          <h2 className="card-title">医护确认的健康建议</h2>
          <span className="badge badge-success">已审核</span>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          来自合作方健康管理师的生活方式和健康教育建议，经医护审核签名后展示。
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => navigate('/partner-suggestions')}
        >
          查看健康建议
        </button>
      </section>

      {visibleEducation.length ? (
        <section className="card" aria-labelledby="education-title">
          <div className="row-between">
            <h2 className="card-title" id="education-title">
              健康知识
            </h2>
            <span className="badge badge-info">
              {preferences.contentTopics.length ? '按您的兴趣' : '按病种推荐'}
            </span>
          </div>
          <p className="muted small" style={{ marginTop: 0 }}>
            来自慢病知识库的健康教育内容，不替代医生诊疗。
          </p>
          <div className="stack" style={{ gap: 8 }}>
            {visibleEducation.map((item) => (
              <article
                key={item.id}
                className="card"
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  background: item.safety ? '#fef2f2' : '#f8fafc',
                  borderColor: item.safety ? '#fecaca' : '#e2e8f0',
                }}
              >
                <div className="row-between">
                  <strong className="small">
                    {item.safety ? '需要立即就医的信号' : item.title}
                  </strong>
                  <span className={`badge ${item.safety ? 'badge-danger' : 'badge-info'}`}>
                    {item.safety ? '安全提示' : '健康教育'}
                  </span>
                </div>
                <p className="small" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>
                  {item.summary}
                </p>
                <p className="muted tiny" style={{ margin: '6px 0 0' }}>
                  {item.diseaseName}
                  {item.reviewDue ? ` · 复审 ${item.reviewDue}` : ''}
                  {item.citations?.[0]?.title ? ` · 依据：${item.citations[0].title}` : ''}
                </p>
                <div
                  className="row-actions"
                  style={{ marginTop: 8, gap: 6, alignItems: 'center' }}
                >
                  {feedbackComposer === item.id ? (
                    <div style={{ width: '100%' }}>
                      <input
                        className="input"
                        value={feedbackNote}
                        maxLength={200}
                        onChange={(event) => setFeedbackNote(event.target.value)}
                        placeholder="哪里没看懂？可留空，医护会看到"
                      />
                      <div className="row-actions" style={{ marginTop: 6, gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={feedbackSending === item.id}
                          onClick={() =>
                            void sendEducationFeedback(item.id, false, feedbackNote)
                          }
                        >
                          {feedbackSending === item.id ? '提交中…' : '提交反馈'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setFeedbackComposer(null);
                            setFeedbackNote('');
                          }}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={`btn btn-ghost${educationFeedback[item.id] === 'helpful' ? ' active' : ''}`}
                        onClick={() => void sendEducationFeedback(item.id, true)}
                        disabled={feedbackSending === item.id}
                      >
                        有帮助
                      </button>
                      <button
                        type="button"
                        className={`btn btn-ghost${educationFeedback[item.id] === 'not_helpful' ? ' active' : ''}`}
                        onClick={() => {
                          setFeedbackComposer(item.id);
                          setFeedbackNote('');
                        }}
                        disabled={feedbackSending === item.id}
                      >
                        没看懂
                      </button>
                    </>
                  )}
                  {educationFeedback[item.id] ? (
                    <span className="muted tiny">
                      已反馈：
                      {educationFeedback[item.id] === 'helpful' ? '有帮助' : '没看懂'}
                    </span>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
          {educationDisclaimer ? (
            <p className="muted tiny" style={{ marginBottom: 0, marginTop: 8 }}>
              {educationDisclaimer}
            </p>
          ) : null}
        </section>
      ) : null}

      {referrals.length > 0 ? (
        <section className="card" aria-labelledby="referral-title">
          <div className="row-between">
            <h2 className="card-title" id="referral-title">
              转诊进度
            </h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => navigate('/referrals')}
            >
              查看全部
            </button>
          </div>
          {referrals
            .filter(
              (item) =>
                item.appointmentAt &&
                new Date(item.appointmentAt).getTime() >= Date.now() &&
                ['accepted', 'scheduled'].includes(item.status),
            )
            .sort(
              (a, b) =>
                new Date(a.appointmentAt!).getTime() -
                new Date(b.appointmentAt!).getTime(),
            )
            .slice(0, 1)
            .map((item) => (
              <div
                className="alert alert-info"
                key={`appointment-${item.id}`}
                style={{ marginBottom: 8 }}
              >
                <strong>预约提醒</strong>
                <p className="small" style={{ margin: '4px 0 0' }}>
                  {formatDateTime(item.appointmentAt!)} 到{' '}
                  {item.toOrgName ?? item.toOrgId}
                  {item.toDepartment ? ` · ${item.toDepartment}` : ''}
                </p>
              </div>
            ))}
          {referrals.slice(0, 3).map((item) => (
            <div
              key={item.id}
              style={{
                padding: '8px 0',
                borderTop: '1px solid #e2e8f0',
              }}
            >
              <div className="row-between">
                <strong className="small">
                  {item.fromOrgName ?? item.fromOrgId} →{' '}
                  {item.toOrgName ?? item.toOrgId}
                </strong>
                <span className="badge">
                  {{
                    sent: '待接收',
                    accepted: '已接收',
                    scheduled: '已预约',
                    completed: '已完成',
                    declined: '已拒绝',
                  }[item.status] ?? item.status}
                </span>
              </div>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                {item.direction === 'up'
                  ? '上转'
                  : item.direction === 'down'
                    ? '下转'
                    : item.direction === 'peer'
                      ? '同级'
                      : ''}{' '}
                {item.reason}
                {item.outcome ? ` · ${item.outcome}` : ''}
              </p>
              {item.appointmentAt ? (
                <p className="small" style={{ margin: '2px 0 0' }}>
                  预约：{formatDateTime(item.appointmentAt)}
                  {item.toDepartment ? ` · ${item.toDepartment}` : ''}
                </p>
              ) : null}
              <p className="muted tiny" style={{ margin: '2px 0 0' }}>
                {formatDateTime(item.createdAt)}
              </p>
            </div>
          ))}
        </section>
      ) : null}

        </>
      ) : null}

      {queueSize > 0 ? (
        <div className="card" style={{ borderColor: '#f59e0b' }}>
          <div className="row-between">
            <div>
              <strong>有 {queueSize} 条离线记录待同步</strong>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                联网后自动重试；不会重复入库。
              </p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={syncQueue} disabled={syncing}>
              {syncing ? '同步中…' : '同步'}
            </button>
          </div>
        </div>
      ) : null}

      <button type="button" className="btn btn-secondary btn-block" onClick={() => navigate('/messages')}>
        <Icon name="bell" size={18} /> 查看消息
      </button>
      {voiceHint ? (
        <div className="voice-hint" role="status">
          <span>{voiceHint}</span>
          <button type="button" onClick={() => setVoiceHint('')}>
            知道了
          </button>
        </div>
      ) : null}

    </AppFrame>
  );
}
