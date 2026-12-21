import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, isNetworkError } from '../api/client';
import type {
  LastResult,
  MeasurementResponse,
  MeasurementType,
  PatientBaseline,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppFrame } from '../components/AppFrame';
import { ErrorBanner, OfflineBanner } from '../components/ui';
import { WaistGuide } from '../components/WaistGuide';
import { localStorageMessages } from '../core/messages';
import { localStorageQueue } from '../core/offlineQueue';
import { evaluateLocal, hasCriticalSymptom, localToEvaluation } from '../core/safety';
import {
  loadLastMeasurementType,
  saveLastMeasurementType,
  saveLastResult,
} from '../core/storage';
import { validateBloodPressure, validateGlucose } from '../core/validation';
import { newClientRequestId } from '../core/id';

const symptoms = [
  { key: 'chest_pain', label: '胸痛/胸闷' },
  { key: 'dyspnea', label: '呼吸困难' },
  { key: 'neuro_deficit', label: '言语不清/一侧无力' },
  { key: 'visual_change', label: '视物模糊' },
  { key: 'confusion', label: '意识改变/意识模糊' },
];

function toDateTimeLocalValue(value: Date = new Date()): string {
  const offset = value.getTimezoneOffset();
  return new Date(value.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function RecordPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('type');
  const initialType: MeasurementType =
    requested === 'glucose'
      ? 'glucose'
      : requested === 'weight'
        ? 'weight'
        : requested === 'blood_pressure'
          ? 'blood_pressure'
          : (loadLastMeasurementType() ?? 'blood_pressure');
  const [type, setType] = useState<MeasurementType>(initialType);
  const [measuredAt, setMeasuredAt] = useState(() => toDateTimeLocalValue());

  useEffect(() => {
    saveLastMeasurementType(type);
  }, [type]);
  const isBp = type === 'blood_pressure';
  const isWeight = type === 'weight';

  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [pulse, setPulse] = useState('');
  const [glucose, setGlucose] = useState('');
  const [weight, setWeight] = useState('');
  const [waist, setWaist] = useState('');
  const [waistFasting, setWaistFasting] = useState(false);
  const [waistEndExpiration, setWaistEndExpiration] = useState(false);
  const [waistTapeSnug, setWaistTapeSnug] = useState(false);
  const [heightCm, setHeightCm] = useState<number | undefined>();
  const [sex, setSex] = useState<string | undefined>();
  const [unit, setUnit] = useState<'mmol/L' | 'mg/dL'>('mmol/L');
  const [glucoseTiming, setGlucoseTiming] = useState('');
  const [medicationTaken, setMedicationTaken] = useState('');
  const [bpMedicationState, setBpMedicationState] = useState('');
  const [bpSetting, setBpSetting] = useState('');
  const [bpPosition, setBpPosition] = useState('sitting');
  const [bpArm, setBpArm] = useState('left');
  const [doseInterval, setDoseInterval] = useState('');
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [conscious, setConscious] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void api
      .get<PatientBaseline>('/me/baseline')
      .then((baseline) => {
        if (active) {
          setHeightCm(baseline.heightCm);
          setSex(baseline.sex);
          if (baseline.waistCm) setWaist(String(baseline.waistCm));
        }
      })
      .catch(() => {
        // BMI is optional; keep the record form usable without baseline data.
      });
    return () => {
      active = false;
    };
  }, []);

  const weightNumber = Number(weight);
  const bmi =
    heightCm && Number.isFinite(weightNumber) && weightNumber > 0
      ? Math.round(
          (weightNumber / ((heightCm / 100) * (heightCm / 100))) * 10,
        ) / 10
      : undefined;
  const bmiCategory =
    bmi === undefined
      ? ''
      : bmi < 18.5
        ? '偏低'
        : bmi < 24
          ? '正常'
          : bmi < 28
            ? '超重'
            : '肥胖';
  const waistNumber = Number(waist);
  const waistThreshold =
    sex === 'male' ? 90 : sex === 'female' ? 85 : undefined;
  const centralObesity =
    waistThreshold && Number.isFinite(waistNumber) && waistNumber > 0
      ? waistNumber >= waistThreshold
      : undefined;
  const waistHeightRatio =
    heightCm && Number.isFinite(waistNumber) && waistNumber > 0
      ? Math.round((waistNumber / heightCm) * 1000) / 1000
      : undefined;
  const waistHeightLabel =
    waistHeightRatio === undefined
      ? '待计算'
      : waistHeightRatio < 0.5
        ? '正常'
        : waistHeightRatio < 0.6
          ? '风险升高'
          : '高风险';
  const waistChecks = [
    waistFasting,
    waistEndExpiration,
    waistTapeSnug,
  ].filter(Boolean).length;
  const waistQualityLabel = waist
    ? waistChecks === 3
      ? '标准测量'
      : waistChecks > 0
        ? '方法不完整'
        : '未记录测量方法'
    : '待记录';
  const waistRetestSuggested = Boolean(waist) && waistChecks < 3;

  function toggleSymptom(key: string) {
    setSelectedSymptoms((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  }

  function makePayload() {
    if (isBp) {
      const result = validateBloodPressure({ systolic, diastolic, pulse });
      if (!result.ok) {
        setError(result.errors.join('；'));
        return null;
      }
      if (!bpMedicationState) {
        setError('请选择本次测量在服药前还是服药后');
        return null;
      }
      if (!bpSetting) {
        setError('请选择测量场景');
        return null;
      }
      return {
        type: 'blood_pressure' as const,
        values: {
          systolic: result.values.systolic,
          diastolic: result.values.diastolic,
          ...(result.values.pulse !== undefined
            ? { pulse: result.values.pulse }
            : {}),
        },
        context: {
          symptoms: selectedSymptoms,
          bpMedicationState,
          bpSetting,
          bpPosition,
          bpArm,
          ...(bpMedicationState === 'after' && doseInterval
            ? { doseInterval }
            : {}),
        },
      };
    }

    if (isWeight) {
      const value = Number(weight);
      if (!Number.isFinite(value) || value < 2 || value > 500) {
        setError('体重需在 2-500 kg 之间');
        return null;
      }
      const waistValue = Number(waist);
      if (waist && (!Number.isFinite(waistValue) || waistValue < 30 || waistValue > 250)) {
        setError('腰围需在 30-250 cm 之间');
        return null;
      }
      return {
        type: 'weight' as const,
        values: { weightKg: Math.round(value * 10) / 10 },
        context: waist
          ? {
              waistCm: Math.round(waistValue * 10) / 10,
              waistContext: {
                fasting: waistFasting,
                endExpiration: waistEndExpiration,
                tapeSnug: waistTapeSnug,
              },
            }
          : {},
      };
    }

    const result = validateGlucose({ value: glucose, unit });
    if (!result.ok) {
      setError(result.errors.join('；'));
      return null;
    }
    if (!glucoseTiming) {
      setError('请选择本次血糖的测量时点');
      return null;
    }
    if (!medicationTaken) {
      setError('请选择是否使用降糖药或胰岛素');
      return null;
    }
    if (glucoseTiming === 'post_meal_2h' && Number.isNaN(new Date(measuredAt).getTime())) {
      setError('请选择有效的测量时间');
      return null;
    }
    return {
      type: 'glucose' as const,
      values: {
        value: result.values.value,
        unit: 'mmol/L' as const,
        originalValue: result.values.originalValue,
        originalUnit: result.values.originalUnit,
      },
      context: {
        symptoms: selectedSymptoms,
        conscious,
        glucoseTiming,
        medicationTaken,
        ...(glucoseTiming === 'post_meal_2h'
          ? {
              mealStartedAt: new Date(
                new Date(measuredAt).getTime() - 2 * 60 * 60_000,
              ).toISOString(),
            }
          : {}),
      },
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!user || saving) return;
    setError('');
    const payload = makePayload();
    if (!payload) return;

    const measuredDate = new Date(measuredAt);
    if (!measuredAt || Number.isNaN(measuredDate.getTime())) {
      setError('请选择有效的测量时间');
      return;
    }
    if (measuredDate.getTime() > Date.now() + 60_000) {
      setError('测量时间不能晚于当前时间');
      return;
    }
    const local = evaluateLocal(payload.type, payload.values, payload.context);
    const body = {
      type: payload.type,
      measuredAt: measuredDate.toISOString(),
      source: 'patient',
      values: payload.values,
      context: payload.context,
      clientRequestId: newClientRequestId(),
    };

    setSaving(true);

    const saveOffline = () => {
      localStorageQueue(user.id).enqueue(body);
      const result: LastResult = {
        offline: true,
        payload: body,
        local: localToEvaluation(local),
        createdAt: new Date().toISOString(),
      };
      saveLastResult(result);
      localStorageMessages(user.id).add({
        title: '记录已离线保存',
        body: '联网后会自动同步；如出现胸痛、呼吸困难、意识改变，请立即拨打 120。',
        severity: local.severity,
      });
      setSaving(false);
      navigate('/result');
    };

    if (!navigator.onLine) {
      saveOffline();
      return;
    }

    try {
      const response = await api.post<MeasurementResponse>('/me/measurements', body);
      const result: LastResult = {
        offline: false,
        payload: body,
        local: localToEvaluation(local),
        response,
        createdAt: new Date().toISOString(),
      };
      saveLastResult(result);
      localStorageMessages(user.id).add({
        title: response.alert ? '已记录异常，医护端已生成预警' : '已经记下了',
        body: response.alert
          ? '医护会在工作台看到这条预警；如为急症，请立即拨打 120，不要等待回复。'
          : '医护会在工作时间内查看；如出现急症，请直接拨打 120。',
        severity: response.alert?.severity ?? null,
      });
      navigate('/result');
    } catch (err) {
      if (isNetworkError(err)) {
        setOffline(true);
        saveOffline();
        return;
      }
      if (err instanceof ApiError && err.status === 401) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      if (err instanceof ApiError && err.code === 'CONSENT_REQUIRED') {
        navigate('/consent', { replace: true });
        return;
      }
      setError(err instanceof Error ? err.message : '提交失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppFrame title="记录">
      {offline ? <OfflineBanner /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      <div className="segmented" style={{ marginBottom: 14 }} role="tablist" aria-label="记录类型">
        <button
          type="button"
          role="tab"
          aria-selected={isBp}
          className={isBp ? 'active' : ''}
          onClick={() => {
            setType('blood_pressure');
            setError('');
          }}
        >
          血压
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={type === 'glucose'}
          className={type === 'glucose' ? 'active' : ''}
          onClick={() => {
            setType('glucose');
            setError('');
          }}
        >
          血糖
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isWeight}
          className={isWeight ? 'active' : ''}
          onClick={() => {
            setType('weight');
            setError('');
          }}
        >
          体重
        </button>
      </div>

      <form className="stack" onSubmit={submit}>
        <div className="card">
          <h2 className="card-title">
            {isBp ? '记录一次血压' : isWeight ? '记录一次体重' : '记录一次血糖'}
          </h2>
          <div className="field" style={{ marginTop: 10, marginBottom: 14 }}>
            <label className="label" htmlFor="measured-at">
              测量时间
            </label>
            <input
              id="measured-at"
              className="input"
              type="datetime-local"
              value={measuredAt}
              max={toDateTimeLocalValue()}
              onChange={(event) => setMeasuredAt(event.target.value)}
            />
            <p className="muted tiny" style={{ margin: '5px 0 0' }}>
              补录时请选择实际测量时间，不要用当前时间代替。
            </p>
          </div>

          {isBp ? (
            <>
              <div className="input-row" style={{ marginTop: 14 }}>
                <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                  <label className="label" htmlFor="systolic">
                    收缩压（高压）
                  </label>
                  <input
                    id="systolic"
                    className="input"
                    inputMode="numeric"
                    maxLength={3}
                    placeholder="如 130"
                    value={systolic}
                    onChange={(event) => setSystolic(event.target.value.replace(/\D/g, ''))}
                  />
                </div>
                <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                  <label className="label" htmlFor="diastolic">
                    舒张压（低压）
                  </label>
                  <input
                    id="diastolic"
                    className="input"
                    inputMode="numeric"
                    maxLength={3}
                    placeholder="如 80"
                    value={diastolic}
                    onChange={(event) => setDiastolic(event.target.value.replace(/\D/g, ''))}
                  />
                </div>
              </div>

              <div className="field" style={{ marginTop: 14 }}>
                <label className="label" htmlFor="pulse">
                  脉搏（可选）
                </label>
                <input
                  id="pulse"
                  className="input"
                  inputMode="numeric"
                  maxLength={3}
                  placeholder="如 72"
                  value={pulse}
                  onChange={(event) => setPulse(event.target.value.replace(/\D/g, ''))}
                />
              </div>

              <div className="field" style={{ marginTop: 14 }}>
                <label className="label" htmlFor="bp-medication">
                  本次测量在服药前还是服药后？
                </label>
                <select
                  id="bp-medication"
                  className="input"
                  aria-label="服药状态"
                  value={bpMedicationState}
                  onChange={(event) => setBpMedicationState(event.target.value)}
                >
                  <option value="">请选择</option>
                  <option value="before">服药前</option>
                  <option value="after">服药后</option>
                  <option value="not_taken">未服药</option>
                  <option value="unknown">记不清</option>
                </select>
              </div>

              {bpMedicationState === 'after' ? (
                <div className="field">
                  <label className="label" htmlFor="dose-interval">
                    服药后多久？
                  </label>
                  <select
                    id="dose-interval"
                    className="input"
                    aria-label="距服药时间"
                    value={doseInterval}
                    onChange={(event) => setDoseInterval(event.target.value)}
                  >
                    <option value="">请选择</option>
                    <option value="lt_2h">2 小时以内</option>
                    <option value="2_6h">2–6 小时</option>
                    <option value="gt_6h">超过 6 小时</option>
                    <option value="unknown">记不清</option>
                  </select>
                </div>
              ) : null}

              <div className="field">
                <label className="label" htmlFor="bp-setting">
                  测量场景
                </label>
                <select
                  id="bp-setting"
                  className="input"
                  aria-label="测量场景"
                  value={bpSetting}
                  onChange={(event) => setBpSetting(event.target.value)}
                >
                  <option value="">请选择</option>
                  <option value="home">家庭</option>
                  <option value="clinic">诊室</option>
                  <option value="community">社区</option>
                  <option value="ambulatory">动态血压</option>
                  <option value="unknown">记不清</option>
                </select>
              </div>

              <div className="input-row">
                <div className="field" style={{ flex: 1 }}>
                  <label className="label" htmlFor="bp-position">
                    测量体位
                  </label>
                  <select
                    id="bp-position"
                    className="input"
                    aria-label="测量体位"
                    value={bpPosition}
                    onChange={(event) => setBpPosition(event.target.value)}
                  >
                    <option value="sitting">坐位</option>
                    <option value="lying">卧位</option>
                    <option value="unknown">记不清</option>
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label className="label" htmlFor="bp-arm">
                    测量手臂
                  </label>
                  <select
                    id="bp-arm"
                    className="input"
                    aria-label="测量手臂"
                    value={bpArm}
                    onChange={(event) => setBpArm(event.target.value)}
                  >
                    <option value="left">左臂</option>
                    <option value="right">右臂</option>
                    <option value="both">双上肢</option>
                    <option value="unknown">记不清</option>
                  </select>
                </div>
              </div>

              <div className="alert alert-info small">
                测量前静坐 5 分钟，袖带与心脏同高，上臂支撑；两次测量间隔 1 分钟。
              </div>
            </>
          ) : isWeight ? (
            <>
              <div className="field" style={{ marginTop: 14 }}>
                <label className="label" htmlFor="weight">
                  体重（kg）
                </label>
                <input
                  id="weight"
                  className="input"
                  inputMode="decimal"
                  placeholder="如 68.5"
                  value={weight}
                  onChange={(event) => setWeight(event.target.value)}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="waist">
                  腰围（cm，可选）
                </label>
                <input
                  id="waist"
                  className="input"
                  inputMode="decimal"
                  placeholder="如 88"
                  value={waist}
                  onChange={(event) => setWaist(event.target.value)}
                />
              </div>
              <WaistGuide />
              <div className="stack-sm" style={{ marginTop: 8 }}>
                <span className="label">本次测量方法（建议逐项确认）</span>
                <label className="small">
                  <input
                    type="checkbox"
                    checked={waistFasting}
                    onChange={(event) => setWaistFasting(event.target.checked)}
                  />{' '}
                  空腹并排空膀胱
                </label>
                <label className="small">
                  <input
                    type="checkbox"
                    checked={waistEndExpiration}
                    onChange={(event) =>
                      setWaistEndExpiration(event.target.checked)
                    }
                  />{' '}
                  正常呼气末测量，未收腹屏气
                </label>
                <label className="small">
                  <input
                    type="checkbox"
                    checked={waistTapeSnug}
                    onChange={(event) => setWaistTapeSnug(event.target.checked)}
                  />{' '}
                  软尺贴合皮肤但不勒紧
                </label>
              </div>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-cell">
                  <strong>{bmi ?? '—'}</strong>
                  <span>BMI</span>
                </div>
                <div className="metric-cell">
                  <strong>{bmiCategory || '待计算'}</strong>
                  <span>体重分类</span>
                </div>
                <div className="metric-cell">
                  <strong>{waist || '—'}</strong>
                  <span>腰围 cm</span>
                </div>
                <div className="metric-cell">
                  <strong>
                    {centralObesity === undefined
                      ? '待评估'
                      : centralObesity
                        ? '中心性肥胖'
                        : '正常'}
                  </strong>
                  <span>
                    腰围评估
                    {waistThreshold ? `（阈值 ${waistThreshold} cm）` : ''}
                  </span>
                </div>
                <div className="metric-cell">
                  <strong>{waistHeightRatio ?? '—'}</strong>
                  <span>腰高比</span>
                </div>
                <div className="metric-cell">
                  <strong>{waistHeightLabel}</strong>
                  <span>腰高比评估</span>
                </div>
                <div className="metric-cell">
                  <strong>{waistQualityLabel}</strong>
                  <span>测量质量</span>
                </div>
              </div>
              {waistRetestSuggested ? (
                <div className="alert alert-info small">
                  本次腰围测量方法不完整，建议按“空腹、呼气末、软尺贴合”标准方法复测一次。
                </div>
              ) : null}
              <div className="alert alert-info small">
                {heightCm
                  ? 'BMI 按基础档案身高自动计算，提交后同步到健康档案和体重/BMI 趋势。'
                  : '基础档案还没有身高，暂不能计算 BMI。请先在“我的 → 基础档案”填写身高。'}
                {!sex
                  ? ' 性别未填写，腰围中心性肥胖暂不能判定。'
                  : ''}
              </div>
            </>
          ) : (
            <>
              <div className="field" style={{ marginTop: 14 }}>
                <label className="label" htmlFor="glucose-timing">
                  这次血糖是什么时间？
                </label>
                <select
                  id="glucose-timing"
                  className="input"
                  aria-label="血糖测量时点"
                  value={glucoseTiming}
                  onChange={(event) => setGlucoseTiming(event.target.value)}
                >
                  <option value="">请选择</option>
                  <option value="fasting">空腹</option>
                  <option value="pre_meal">餐前</option>
                  <option value="post_meal_2h">餐后 2 小时</option>
                  <option value="random">随机</option>
                  <option value="bedtime">睡前</option>
                  <option value="nocturnal">夜间</option>
                  <option value="ogtt_2h">OGTT 2 小时</option>
                  <option value="unknown">记不清</option>
                </select>
                {glucoseTiming === 'post_meal_2h' ? (
                  <p className="muted tiny" style={{ margin: '6px 0 0' }}>
                    系统将按测量时间前 2 小时自动计算进餐开始时间。
                  </p>
                ) : null}

              </div>

              <div className="field">
                <label className="label" htmlFor="glucose">
                  血糖值
                </label>
                <div className="input-row">
                  <input
                    id="glucose"
                    className="input"
                    inputMode="decimal"
                    placeholder="如 6.2"
                    value={glucose}
                    onChange={(event) => setGlucose(event.target.value)}
                  />
                  <select
                    className="input"
                    style={{ maxWidth: 120 }}
                    value={unit}
                    onChange={(event) => setUnit(event.target.value as 'mmol/L' | 'mg/dL')}
                    aria-label="血糖单位"
                  >
                    <option value="mmol/L">mmol/L</option>
                    <option value="mg/dL">mg/dL</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label className="label" htmlFor="glucose-medication">
                  是否使用降糖药或胰岛素？
                </label>
                <select
                  id="glucose-medication"
                  className="input"
                  aria-label="降糖药使用情况"
                  value={medicationTaken}
                  onChange={(event) => setMedicationTaken(event.target.value)}
                >
                  <option value="">请选择</option>
                  <option value="yes">使用</option>
                  <option value="no">未使用</option>
                  <option value="unknown">记不清</option>
                </select>
              </div>

              <label className="check-row" style={{ borderBottom: 0 }}>
                <input
                  type="checkbox"
                  checked={!conscious}
                  onChange={(event) => setConscious(!event.target.checked)}
                />
                <span>
                  <strong>意识不清、抽搐或无法吞咽</strong>
                  <span className="muted small">如勾选，按严重低血糖处理，立即拨打 120。</span>
                </span>
              </label>

              <div className="alert alert-info small">
                低血糖处理：清醒时吃 15 克快速碳水，15 分钟后复测；意识不清或无法吞咽时不要强行喂食。
              </div>
            </>
          )}
        </div>

        {!isWeight ? (
          <div className="card">
            <h2 className="card-title">有没有这些症状？</h2>
            <p className="card-subtitle">
              有胸痛、呼吸困难、言语不清、意识改变时，先拨打 120，不要等待 App。
            </p>
            <div className="chip-row" style={{ marginTop: 12 }}>
              {symptoms.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`chip danger${selectedSymptoms.includes(item.key) ? ' active' : ''}`}
                  aria-pressed={selectedSymptoms.includes(item.key)}
                  onClick={() => toggleSymptom(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <button className="btn btn-block" type="submit" disabled={saving}>
          {saving ? '提交中…' : '提交记录'}
        </button>
        <p className="footer-note">
          提交后会得到“已记录 / 需复测 / 联系医护 / 立即 120”的反馈。系统不诊断、不开药。
        </p>
      </form>
    </AppFrame>
  );
}
