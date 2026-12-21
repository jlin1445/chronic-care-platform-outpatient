import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, isNetworkError } from '../api/client';
import type { LifestyleAdviceResponse, LifestyleRecord } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, Loading, OfflineBanner } from '../components/ui';
import { formatDateTime } from '../core/format';

const GOALS = [
  { key: 'reduce_salt', label: '减盐' },
  { key: 'lose_weight', label: '减重' },
  { key: 'walk_more', label: '多运动' },
  { key: 'quit_smoking', label: '戒烟' },
  { key: 'limit_alcohol', label: '限酒' },
  { key: 'sleep_better', label: '改善睡眠' },
];

export function LifestylePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [latest, setLatest] = useState<LifestyleRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [advice, setAdvice] = useState<LifestyleAdviceResponse | null>(null);

  const [saltLevel, setSaltLevel] = useState('unknown');
  const [vegetables, setVegetables] = useState('');
  const [sugaryDrinks, setSugaryDrinks] = useState('');
  const [oilLevel, setOilLevel] = useState('unknown');
  const [dietPreferences, setDietPreferences] = useState('');
  const [foodTaboos, setFoodTaboos] = useState('');
  const [chewing, setChewing] = useState('unknown');
  const [activityDays, setActivityDays] = useState('');
  const [activityMinutes, setActivityMinutes] = useState('');
  const [steps, setSteps] = useState('');
  const [sedentaryHours, setSedentaryHours] = useState('');
  const [smokingStatus, setSmokingStatus] = useState('unknown');
  const [cigarettes, setCigarettes] = useState('');
  const [alcoholFrequency, setAlcoholFrequency] = useState('unknown');
  const [drinks, setDrinks] = useState('');
  const [sleepHours, setSleepHours] = useState('');
  const [sleepQuality, setSleepQuality] = useState('unknown');
  const [stress, setStress] = useState('');
  const [goals, setGoals] = useState<string[]>([]);

  useEffect(() => {
    void load();
    void api
      .get<LifestyleAdviceResponse>('/me/education/lifestyle-advice')
      .then((result) => setAdvice(result))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await api.get<{
        latest: LifestyleRecord | null;
        records: LifestyleRecord[];
      }>('/me/lifestyle');
      setLatest(result.latest);
      if (result.latest) {
        const data = result.latest.data;
        setSaltLevel(data.diet?.saltLevel ?? 'unknown');
        setVegetables(data.diet?.vegetablesServings?.toString() ?? '');
        setSugaryDrinks(data.diet?.sugaryDrinksPerWeek?.toString() ?? '');
        setOilLevel(data.diet?.oilLevel ?? 'unknown');
        setDietPreferences(data.diet?.preferences ?? '');
        setFoodTaboos(data.diet?.taboos ?? '');
        setChewing(data.diet?.chewing ?? 'unknown');
        setActivityDays(data.activity?.daysPerWeek?.toString() ?? '');
        setActivityMinutes(data.activity?.minutesPerDay?.toString() ?? '');
        setSteps(data.activity?.stepsPerDay?.toString() ?? '');
        setSedentaryHours(data.activity?.sedentaryHours?.toString() ?? '');
        setSmokingStatus(data.smoking?.status ?? 'unknown');
        setCigarettes(data.smoking?.cigarettesPerDay?.toString() ?? '');
        setAlcoholFrequency(data.alcohol?.frequency ?? 'unknown');
        setDrinks(data.alcohol?.drinksPerWeek?.toString() ?? '');
        setSleepHours(data.sleep?.hours?.toString() ?? '');
        setSleepQuality(data.sleep?.quality ?? 'unknown');
        setStress(data.stress?.score?.toString() ?? '');
        setGoals(data.goals ?? []);
      }
      setOffline(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      if (isNetworkError(err)) setOffline(true);
      else setError(err instanceof Error ? err.message : '健康生活加载失败');
    } finally {
      setLoading(false);
    }
  }

  function numberOrUndefined(value: string): number | undefined {
    const number = Number(value);
    return value.trim() && Number.isFinite(number) ? number : undefined;
  }

  function toggleGoal(key: string) {
    setGoals((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : current.length < 5
          ? [...current, key]
          : current,
    );
  }

  async function save() {
    if (!user || saving) return;
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const record = await api.post<LifestyleRecord>('/me/lifestyle', {
        diet: {
          saltLevel,
          vegetablesServings: numberOrUndefined(vegetables),
          sugaryDrinksPerWeek: numberOrUndefined(sugaryDrinks),
          oilLevel,
          preferences: dietPreferences.trim() || undefined,
          taboos: foodTaboos.trim() || undefined,
          chewing,
        },
        activity: {
          daysPerWeek: numberOrUndefined(activityDays),
          minutesPerDay: numberOrUndefined(activityMinutes),
          stepsPerDay: numberOrUndefined(steps),
          sedentaryHours: numberOrUndefined(sedentaryHours),
        },
        smoking: {
          status: smokingStatus,
          cigarettesPerDay: numberOrUndefined(cigarettes),
        },
        alcohol: {
          frequency: alcoholFrequency,
          drinksPerWeek: numberOrUndefined(drinks),
        },
        sleep: {
          hours: numberOrUndefined(sleepHours),
          quality: sleepQuality,
        },
        stress: { score: numberOrUndefined(stress) },
        goals,
      });
      setLatest(record);
      setSaved(true);
    } catch (err) {
      if (isNetworkError(err)) setOffline(true);
      else setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppFrame title="健康生活">
      {offline ? <OfflineBanner /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      {loading ? (
        <Loading />
      ) : (
        <div className="stack">
          {advice ? (
            <section className="card lifestyle-advice">
              <div className="row-between">
                <div>
                  <h2 className="card-title">来自慢病知识库的生活建议</h2>
                  <p className="card-subtitle">
                    运动、饮食、作息与心理；具体强度和方案请医护结合病情评估。
                  </p>
                </div>
                <span className="badge">健康教育</span>
              </div>
              <div className="lifestyle-advice-grid">
                {advice.categories.map((category) => (
                  <article className="lifestyle-advice-card" key={category.key}>
                    <h3>{category.title}</h3>
                    {category.items.map((item, index) => (
                      <div className="lifestyle-advice-item" key={`${category.key}-${index}`}>
                        <p>{item.text}</p>
                        <p className="muted tiny">
                          {item.general
                            ? '通用健康管理提示 · 非知识库原文'
                            : `依据：${item.diseaseName}${item.version ? ` · 版本 ${item.version}` : ''}`}
                          {item.reviewDue ? ` · 复审 ${item.reviewDue}` : ''}
                        </p>
                      </div>
                    ))}
                  </article>
                ))}
              </div>
              <p className="muted tiny" style={{ marginBottom: 0 }}>
                {advice.disclaimer}
              </p>
            </section>
          ) : null}

          <section className="card">
            <div className="row-between">
              <div>
                <h2 className="card-title">每周健康生活打卡</h2>
                <p className="card-subtitle">
                  约 2 分钟；用于健康管理和教育，不替代医生诊疗。
                </p>
              </div>
              {latest ? (
                <span className="muted tiny">
                  上次 {formatDateTime(latest.recordedAt)}
                </span>
              ) : null}
            </div>
            {saved ? (
              <div className="alert alert-success" role="status">
                已记录。医护端可在患者 360 查看摘要。
              </div>
            ) : null}

            <h3 className="section-label">饮食</h3>
            <div className="input-row">
              <label className="field">
                <span>盐摄入</span>
                <select
                  className="input"
                  value={saltLevel}
                  onChange={(event) => setSaltLevel(event.target.value)}
                >
                  <option value="unknown">未记录</option>
                  <option value="low">清淡</option>
                  <option value="medium">一般</option>
                  <option value="high">偏咸</option>
                </select>
              </label>
              <label className="field">
                <span>蔬果份/天</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={vegetables}
                  onChange={(event) => setVegetables(event.target.value)}
                  placeholder="如 3"
                />
              </label>
            </div>
            <div className="input-row">
              <label className="field">
                <span>含糖饮料/周</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={sugaryDrinks}
                  onChange={(event) => setSugaryDrinks(event.target.value)}
                  placeholder="如 1"
                />
              </label>
              <label className="field">
                <span>食用油</span>
                <select
                  className="input"
                  value={oilLevel}
                  onChange={(event) => setOilLevel(event.target.value)}
                >
                  <option value="unknown">未记录</option>
                  <option value="low">清淡</option>
                  <option value="medium">一般</option>
                  <option value="high">偏多</option>
                </select>
              </label>
            </div>

            <div className="input-row">
              <label className="field">
                <span>饮食偏好</span>
                <input
                  className="input"
                  value={dietPreferences}
                  onChange={(event) => setDietPreferences(event.target.value)}
                  placeholder="如 素食、不吃辣、偏好面食"
                  maxLength={200}
                />
              </label>
              <label className="field">
                <span>忌口/过敏</span>
                <input
                  className="input"
                  value={foodTaboos}
                  onChange={(event) => setFoodTaboos(event.target.value)}
                  placeholder="如 海鲜、牛奶、花生"
                  maxLength={200}
                />
              </label>
            </div>
            <label className="field">
              <span>咀嚼/吞咽</span>
              <select
                className="input"
                value={chewing}
                onChange={(event) => setChewing(event.target.value)}
              >
                <option value="unknown">未记录</option>
                <option value="normal">正常</option>
                <option value="difficult">咀嚼或吞咽困难</option>
              </select>
            </label>

            <h3 className="section-label">运动</h3>
            <div className="input-row">
              <label className="field">
                <span>运动天数/周</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={activityDays}
                  onChange={(event) => setActivityDays(event.target.value)}
                  placeholder="如 3"
                />
              </label>
              <label className="field">
                <span>每次分钟</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={activityMinutes}
                  onChange={(event) => setActivityMinutes(event.target.value)}
                  placeholder="如 30"
                />
              </label>
            </div>
            <div className="input-row">
              <label className="field">
                <span>步数/天</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={steps}
                  onChange={(event) => setSteps(event.target.value)}
                  placeholder="如 6000"
                />
              </label>
              <label className="field">
                <span>久坐小时/天</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={sedentaryHours}
                  onChange={(event) => setSedentaryHours(event.target.value)}
                  placeholder="如 6"
                />
              </label>
            </div>

            <h3 className="section-label">吸烟与饮酒</h3>
            <div className="input-row">
              <label className="field">
                <span>吸烟</span>
                <select
                  className="input"
                  value={smokingStatus}
                  onChange={(event) => setSmokingStatus(event.target.value)}
                >
                  <option value="unknown">未记录</option>
                  <option value="never">从不</option>
                  <option value="former">已戒</option>
                  <option value="current">目前吸烟</option>
                </select>
              </label>
              <label className="field">
                <span>每天支数</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={cigarettes}
                  onChange={(event) => setCigarettes(event.target.value)}
                  placeholder="如 10"
                />
              </label>
            </div>
            <div className="input-row">
              <label className="field">
                <span>饮酒</span>
                <select
                  className="input"
                  value={alcoholFrequency}
                  onChange={(event) => setAlcoholFrequency(event.target.value)}
                >
                  <option value="unknown">未记录</option>
                  <option value="none">不饮</option>
                  <option value="occasional">偶尔</option>
                  <option value="regular">经常</option>
                </select>
              </label>
              <label className="field">
                <span>标准杯/周</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={drinks}
                  onChange={(event) => setDrinks(event.target.value)}
                  placeholder="如 2"
                />
              </label>
            </div>

            <h3 className="section-label">睡眠与压力</h3>
            <div className="input-row">
              <label className="field">
                <span>睡眠小时/天</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={sleepHours}
                  onChange={(event) => setSleepHours(event.target.value)}
                  placeholder="如 7"
                />
              </label>
              <label className="field">
                <span>睡眠质量</span>
                <select
                  className="input"
                  value={sleepQuality}
                  onChange={(event) => setSleepQuality(event.target.value)}
                >
                  <option value="unknown">未记录</option>
                  <option value="good">好</option>
                  <option value="fair">一般</option>
                  <option value="poor">差</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>压力自评（0-10）</span>
              <input
                className="input"
                inputMode="decimal"
                value={stress}
                onChange={(event) => setStress(event.target.value)}
                placeholder="0 = 没有压力，10 = 压力很大"
              />
            </label>

            <h3 className="section-label">我的目标</h3>
            <div className="chip-row">
              {GOALS.map((goal) => (
                <button
                  key={goal.key}
                  type="button"
                  className={`chip${goals.includes(goal.key) ? ' active' : ''}`}
                  aria-pressed={goals.includes(goal.key)}
                  onClick={() => toggleGoal(goal.key)}
                >
                  {goal.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn btn-block"
              style={{ marginTop: 16 }}
              onClick={save}
              disabled={saving}
            >
              {saving ? '保存中…' : '保存本周打卡'}
            </button>
          </section>

          <div className="card" style={{ background: '#f0fdfa' }}>
            <h2 className="card-title">健康生活不是诊断</h2>
            <p className="muted small" style={{ marginBottom: 0 }}>
              这些记录用于生活方式提醒、健康教育和服务跟进，不替代医生诊疗。如出现胸痛、呼吸困难、意识改变等急症，请立即拨打 120。
            </p>
          </div>
        </div>
      )}
    </AppFrame>
  );
}
