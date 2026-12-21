import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  api,
  ApiError,
  downloadFile,
  isNetworkError,
} from '../api/client';
import type {
  BmiTrend,
  Measurement,
  MeasurementType,
  Trend,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { saveOrShareBlob } from '../core/fileDelivery';
import { AppFrame } from '../components/AppFrame';
import {
  ErrorBanner,
  Loading,
  Modal,
  OfflineBanner,
} from '../components/ui';
import {
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../core/format';
import { buildBars, glucoseTimingClass, type Bar } from '../core/trend';
import {
  abnormalReading,
  abnormalSuffix,
  type HealthAbnormal,
} from '../core/health-flags';

const BP_MEDICATION_LABELS: Record<string, string> = {
  before: '服药前',
  after: '服药后',
  not_taken: '未服药',
  unknown: '服药状态未记录',
};
const BP_SETTING_LABELS: Record<string, string> = {
  home: '家庭',
  clinic: '诊室',
};
const SYMPTOM_LABELS: Record<string, string> = {
  chest_pain: '胸痛/胸闷',
  dyspnea: '呼吸困难',
  palpitations: '心悸',
  dizziness: '头晕',
  headache: '头痛',
  edema: '水肿',
  fatigue: '乏力',
  blurred_vision: '视物模糊',
  numbness: '肢体麻木',
  confusion: '意识改变',
  speech_difficulty: '言语不清',
};

const ALERT_STATUS_LABELS: Record<string, string> = {
  open: '待处理',
  acknowledged: '医护已确认',
  closed: '已关闭',
};

const MEASUREMENT_TYPE_LABELS: Record<string, string> = {
  blood_pressure: '血压',
  glucose: '血糖',
  weight: '体重',
  spo2: '血氧',
  symptom: '症状',
  other: '其他检查',
};

const OTHER_LAB_FIELDS: Array<{
  key: string;
  label: string;
  unit: string;
  group?: string;
}> = [
  { key: 'totalCholesterol', label: '总胆固醇', unit: 'mmol/L', group: '血脂' },
  { key: 'triglycerides', label: '甘油三酯', unit: 'mmol/L', group: '血脂' },
  { key: 'ldl', label: 'LDL-C', unit: 'mmol/L', group: '血脂' },
  { key: 'hdl', label: 'HDL-C', unit: 'mmol/L', group: '血脂' },
  { key: 'uricAcid', label: '尿酸', unit: 'μmol/L' },
  { key: 'hba1c', label: 'HbA1c', unit: '%' },
  { key: 'cPeptide', label: 'C 肽', unit: 'ng/mL' },
];

function symptomText(value: unknown): string {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items
    .map((item) => SYMPTOM_LABELS[String(item)] ?? String(item))
    .filter(Boolean)
    .join('、');
}

function otherMeasurementText(values: Record<string, unknown>): {
  result: string;
  symptoms: string;
} {
  const parts: string[] = [];
  const groups = new Map<string, string[]>();
  for (const field of OTHER_LAB_FIELDS) {
    const raw = values[field.key];
    if (raw === undefined || raw === null || raw === '') continue;
    const label = `${field.label} ${formatNumber(Number(raw), 1)} ${field.unit}`;
    if (field.group) {
      groups.set(field.group, [...(groups.get(field.group) ?? []), label]);
    } else {
      parts.push(label);
    }
  }
  for (const [group, labels] of groups) {
    parts.push(`${group}：${labels.join('、')}`);
  }
  const symptoms = symptomText(values.symptoms);
  if (values.otherSymptom !== undefined) {
    const extra = String(values.otherSymptom).trim();
    if (extra) parts.push(`其他症状：${extra}`);
  }
  return {
    result: parts.join('；') || (symptoms ? '症状记录' : '已记录'),
    symptoms,
  };
}

const EVALUATION_LABELS: Record<string, string> = {
  within_target: '达标',
  above_target: '高于目标',
  emergency: '紧急',
  unknown: '待评估',
};

const GLUCOSE_TIMING_LABELS: Record<string, string> = {
  fasting: '空腹',
  pre_meal: '餐前',
  post_meal_2h: '餐后 2 小时',
  random: '随机',
  bedtime: '睡前',
  nocturnal: '夜间',
  ogtt_2h: 'OGTT 2 小时',
  unknown: '时点未记录',
};

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="row-between small">
      <span className="muted">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function WeightBmiChart({
  series,
  onSelect,
}: {
  series: BmiTrend['series'];
  onSelect: (point: BmiTrend['series'][number]) => void;
}) {
  const width = 680;
  const height = 240;
  const left = 34;
  const right = 18;
  const top = 22;
  const bottom = 38;
  const weights = series.map((item) => item.weightKg);
  const bmis = series
    .map((item) => item.bmi)
    .filter((value): value is number => value !== undefined);
  const hasBmi = bmis.length > 0;
  const waists = series
    .map((item) => item.waistCm)
    .filter((value): value is number => value !== undefined);
  const hasWaist = waists.length >= 2;
  const minWeight = Math.min(...weights) - 1;
  const maxWeight = Math.max(...weights) + 1;
  const minBmi = hasBmi ? Math.min(...bmis) - 1 : 0;
  const maxBmi = hasBmi ? Math.max(...bmis) + 1 : 1;
  const minWaist = hasWaist ? Math.min(...waists) - 2 : 0;
  const maxWaist = hasWaist ? Math.max(...waists) + 2 : 1;
  const x = (index: number) =>
    left +
    (index / Math.max(1, series.length - 1)) *
      (width - left - right);
  const yWeight = (value: number) =>
    top +
    ((maxWeight - value) / Math.max(0.1, maxWeight - minWeight)) *
      (height - top - bottom);
  const yBmi = (value: number) =>
    top +
    ((maxBmi - value) / Math.max(0.1, maxBmi - minBmi)) *
      (height - top - bottom);
  const weightPoints = series
    .map((item, index) => `${x(index)},${yWeight(item.weightKg)}`)
    .join(' ');
  const bmiPoints = series
    .map((item, index) =>
      item.bmi !== undefined ? `${x(index)},${yBmi(item.bmi)}` : '',
    )
    .filter(Boolean)
    .join(' ');
  const yWaist = (value: number) =>
    top +
    ((maxWaist - value) / Math.max(0.1, maxWaist - minWaist)) *
      (height - top - bottom);
  const waistPoints = series
    .filter((item) => item.waistCm !== undefined)
    .map(
      (item) =>
        `${x(series.indexOf(item))},${yWaist(item.waistCm as number)}`,
    )
    .join(' ');
  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="近 30 天体重与 BMI 双折线图"
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        {[0, 1, 2, 3].map((line) => (
          <line
            key={line}
            x1={left}
            x2={width - right}
            y1={top + (line * (height - top - bottom)) / 3}
            y2={top + (line * (height - top - bottom)) / 3}
            stroke="#e2e8f0"
            strokeWidth="1"
          />
        ))}
        <polyline
          points={weightPoints}
          fill="none"
          stroke="#0f766e"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {hasBmi ? (
          <polyline
            points={bmiPoints}
            fill="none"
            stroke="#d97706"
            strokeWidth="2.5"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {hasWaist ? (
          <polyline
            points={waistPoints}
            fill="none"
            stroke="#2563eb"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {series.map((item, index) => (
          <g
            key={`${item.at}-${index}`}
            role="button"
            tabIndex={0}
            aria-label={`${item.at} 体重 ${item.weightKg} 千克`}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelect(item)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(item);
              }
            }}
          >
            <text
              x={x(index)}
              y={yWeight(item.weightKg) - 9}
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill="#0f766e"
            >
              {formatNumber(item.weightKg, 1)}
            </text>
            <circle
              cx={x(index)}
              cy={yWeight(item.weightKg)}
              r="4"
              fill="#0f766e"
            />
            {item.bmi !== undefined ? (
              <circle
                cx={x(index)}
                cy={yBmi(item.bmi)}
                r="3.5"
                fill="#d97706"
              />
            ) : null}
          </g>
        ))}
        <text x={left} y={height - 10} fontSize="11" fill="#64748b">
          {series[0]?.at?.slice(5, 10)}
        </text>
        <text
          x={width - right}
          y={height - 10}
          textAnchor="end"
          fontSize="11"
          fill="#64748b"
        >
          {series[series.length - 1]?.at?.slice(5, 10)}
        </text>
      </svg>
      <div className="row-actions small">
        <span style={{ color: '#0f766e' }}>━ 体重 kg</span>
        {hasBmi ? (
          <span style={{ color: '#d97706' }}>┅ BMI kg/m²</span>
        ) : null}
        {hasWaist ? (
          <span style={{ color: '#2563eb' }}>━ 腰围 cm</span>
        ) : null}
        <span className="muted">
          最新 {formatNumber(weights[weights.length - 1], 1)} kg · BMI{' '}
          {hasBmi
            ? `${formatNumber(bmis[bmis.length - 1], 1)} kg/m²`
            : '—'}
        </span>
      </div>
    </div>
  );
}

function measurementTableRow(item: Measurement): {
  value: string;
  bmi?: string;
  detail: string;
  evaluation: string;
  abnormal: HealthAbnormal;
} {
  const abnormal = abnormalReading(item);
  const symptoms = symptomText(item.context?.symptoms);
  if (item.type === 'blood_pressure') {
    const systolic = item.values.systolic;
    const diastolic = item.values.diastolic;
    const pulse = item.values.pulse;
    return {
      value: `${systolic ?? '—'}/${diastolic ?? '—'} mmHg`,
      detail: [
        pulse !== undefined ? `脉搏 ${pulse} 次/分` : '',
        BP_MEDICATION_LABELS[
          String(item.context?.bpMedicationState ?? 'unknown')
        ],
        BP_SETTING_LABELS[String(item.context?.bpSetting ?? '')],
        symptoms ? `症状 ${symptoms}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      evaluation:
        EVALUATION_LABELS[item.evaluation?.status ?? 'unknown'] ?? '待评估',
      abnormal,
    };
  }
  if (item.type === 'glucose') {
    const glucoseValue = Number(
      item.values.value ?? item.values.glucoseMmol ?? item.values.glucose,
    );
    return {
      value: `${formatNumber(glucoseValue, 1)} mmol/L`,
      detail: [
        GLUCOSE_TIMING_LABELS[
          String(item.context?.glucoseTiming ?? 'unknown')
        ] ?? '时点未记录',
        symptoms ? `症状 ${symptoms}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      evaluation:
        EVALUATION_LABELS[item.evaluation?.status ?? 'unknown'] ?? '待评估',
      abnormal,
    };
  }
  if (item.type === 'spo2') {
    const value = Number(item.values.spo2 ?? item.values.value);
    return {
      value: `${formatNumber(value, 0)} %`,
      detail: symptoms ? `症状 ${symptoms}` : '',
      evaluation:
        EVALUATION_LABELS[item.evaluation?.status ?? 'unknown'] ?? '待评估',
      abnormal,
    };
  }
  if (item.type === 'symptom') {
    const value = symptomText(item.values.symptoms ?? item.values.symptom);
    return {
      value: value || '症状记录',
      detail: item.values.otherSymptom
        ? `其他症状：${String(item.values.otherSymptom)}`
        : '',
      evaluation:
        EVALUATION_LABELS[item.evaluation?.status ?? 'unknown'] ?? '待评估',
      abnormal,
    };
  }
  if (item.type === 'other') {
    const summary = otherMeasurementText(item.values);
    return {
      value: summary.result,
      detail: summary.symptoms ? `症状 ${summary.symptoms}` : '',
      evaluation:
        EVALUATION_LABELS[item.evaluation?.status ?? 'unknown'] ?? '待评估',
      abnormal,
    };
  }
  const bmi = Number(item.values.bmi);
  return {
    value: `${formatNumber(Number(item.values.weightKg), 1)} kg`,
    bmi: Number.isFinite(bmi) ? `${formatNumber(bmi, 1)} kg/m²` : '—',
    detail:
      item.context?.waistCm !== undefined
        ? `腰围 ${formatNumber(Number(item.context.waistCm), 1)} cm`
        : '',
    evaluation:
      EVALUATION_LABELS[item.evaluation?.status ?? 'unknown'] ?? '待评估',
    abnormal,
  };
}

export function TrendsPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [metric, setMetric] = useState<MeasurementType>('blood_pressure');
  const [contextFilter, setContextFilter] = useState('');
  const [trend, setTrend] = useState<Trend | null>(null);
  const averageDiastolic =
    trend?.metric === 'blood_pressure'
      ? (() => {
          const values = (trend.series ?? [])
            .map((item) => item.secondaryValue)
            .filter((value): value is number => Number.isFinite(value));
          return values.length
            ? values.reduce((sum, value) => sum + value, 0) / values.length
            : null;
        })()
      : null;
  const [bmiTrend, setBmiTrend] = useState<BmiTrend | null>(null);
  const [bars, setBars] = useState<Bar[]>([]);
  const [windowEnd, setWindowEnd] = useState(0);
  const [selectedBar, setSelectedBar] = useState<Bar | null>(null);
  const [selectedWeight, setSelectedWeight] = useState<
    BmiTrend['series'][number] | null
  >(null);
  const selectedBarIndex = selectedBar ? bars.indexOf(selectedBar) : -1;
  const selectedWeightIndex =
    selectedWeight && bmiTrend
      ? bmiTrend.series.indexOf(selectedWeight)
      : -1;
  const detailIndex = selectedBar ? selectedBarIndex : selectedWeightIndex;
  const detailTotal = selectedBar
    ? bars.length
    : bmiTrend?.series.length ?? 0;

  function moveDetail(step: number) {
    if (selectedBar) {
      const next = bars[selectedBarIndex + step];
      if (next) setSelectedBar(next);
    } else if (selectedWeight && bmiTrend) {
      const next = bmiTrend.series[selectedWeightIndex + step];
      if (next) setSelectedWeight(next);
    }
  }
  useEffect(() => {
    // New readings always open on the latest page; older pages are explicit.
    setWindowEnd(bars.length);
  }, [bars]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailRows, setDetailRows] = useState<Measurement[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailScope, setDetailScope] = useState<'metric' | 'all'>('metric');
  const [detailDays, setDetailDays] = useState(90);
  const [detailFrom, setDetailFrom] = useState('');
  const [detailTo, setDetailTo] = useState('');
  const [detailRangeLabel, setDetailRangeLabel] = useState('近 90 天');
  const [detailPage, setDetailPage] = useState(1);
  const [detailRowTotal, setDetailRowTotal] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [detailPageSize, setDetailPageSize] = useState(20);
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    void load(metric, contextFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metric, contextFilter]);

  async function load(nextMetric: MeasurementType, nextFilter: string) {
    setLoading(true);
    setError('');
    try {
      if (nextMetric === 'weight') {
        const data = await api.get<BmiTrend>('/me/bmi-trend?days=30');
        setBmiTrend(data);
        setTrend(null);
        setBars([]);
        setOffline(false);
        return;
      }
      const params = new URLSearchParams({
        metric: nextMetric,
        days: '30',
      });
      if (nextFilter) {
        params.set(
          nextMetric === 'glucose' ? 'timing' : 'medicationState',
          nextFilter,
        );
      }
      const data = await api.get<Trend>(`/me/trends?${params.toString()}`);
      setTrend(data);
      setBmiTrend(null);
      setBars(buildBars(data.series ?? [], nextMetric));
      setOffline(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      if (isNetworkError(err)) {
        setOffline(true);
      } else {
        setError(err instanceof Error ? err.message : '趋势加载失败');
      }
    } finally {
      setLoading(false);
    }
  }

  const isBp = metric === 'blood_pressure';
  const isWeight = metric === 'weight';
  const filterOptions = isBp
    ? [
        { value: '', label: '全部' },
        { value: 'before', label: '服药前' },
        { value: 'after', label: '服药后' },
        { value: 'not_taken', label: '未服药' },
        { value: 'unknown', label: '服药未记录' },
      ]
    : [
        { value: '', label: '全部' },
        { value: 'fasting', label: '空腹' },
        { value: 'post_meal_2h', label: '餐后2小时' },
        { value: 'random', label: '随机' },
        { value: 'bedtime', label: '睡前' },
        { value: 'unknown', label: '时点未记录' },
      ];
  const filterLabel =
    filterOptions.find((item) => item.value === contextFilter)?.label ?? '';
  const metricLabel =
    metric === 'blood_pressure'
      ? '血压'
      : metric === 'glucose'
        ? '血糖'
        : '体重 / BMI';

  async function fetchDetailPage(
    scope: 'metric' | 'all',
    days: number,
    from: string | undefined,
    to: string | undefined,
    page: number,
    size: number,
  ) {
    setDetailLoading(true);
    setDetailError('');
    try {
      const params = new URLSearchParams();
      if (scope === 'metric') params.set('type', metric);
      if (from && to) {
        params.set('from', from);
        params.set('to', to);
      } else {
        params.set('days', String(days));
      }
      if (scope === 'metric' && metric === 'blood_pressure' && contextFilter) {
        params.set('medicationState', contextFilter);
      }
      if (scope === 'metric' && metric === 'glucose' && contextFilter) {
        params.set('timing', contextFilter);
      }
      params.set('page', String(page));
      params.set('pageSize', String(size));
      const result = await api.get<{
        items: Measurement[];
        total: number;
        page: number;
        pageSize: number;
      }>(`/me/measurements/page?${params.toString()}`);
      setDetailRows(result.items);
      setDetailRowTotal(result.total);
      setDetailPage(result.page);
      setDetailPageSize(result.pageSize);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : '详细列表加载失败',
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function openDetailTable(
    scope: 'metric' | 'all' = 'metric',
    days = detailDays,
    from?: string,
    to?: string,
  ) {
    setDetailScope(scope);
    setDetailDays(days);
    setDetailRangeLabel(
      from && to ? `${from} 至 ${to}` : `近 ${days} 天`,
    );
    if (from && to) {
      setDetailFrom(from);
      setDetailTo(to);
    } else {
      setDetailFrom('');
      setDetailTo('');
    }
    setDetailOpen(true);
    setDetailRows([]);
    setDetailRowTotal(0);
    setDetailPage(1);
    await fetchDetailPage(scope, days, from, to, 1, detailPageSize);
  }

  async function loadDetailPage(page: number, size = detailPageSize) {
    await fetchDetailPage(
      detailScope,
      detailDays,
      detailFrom || undefined,
      detailTo || undefined,
      page,
      size,
    );
  }

  function applyDetailRange() {
    if (!detailFrom || !detailTo) {
      setDetailError('请选择开始日期和结束日期');
      return;
    }
    if (detailFrom > detailTo) {
      setDetailError('开始日期不能晚于结束日期');
      return;
    }
    void openDetailTable(detailScope, detailDays, detailFrom, detailTo);
  }

  async function exportDetailCsv() {
    if (detailRowTotal === 0 || exporting) return;
    setExporting(true);
    setDetailError('');
    try {
      const params = new URLSearchParams();
      if (detailScope === 'metric') params.set('type', metric);
      if (detailFrom && detailTo) {
        params.set('from', detailFrom);
        params.set('to', detailTo);
      } else {
        params.set('days', String(detailDays));
      }
      if (detailScope === 'metric' && metric === 'blood_pressure' && contextFilter) {
        params.set('medicationState', contextFilter);
      }
      if (detailScope === 'metric' && metric === 'glucose' && contextFilter) {
        params.set('timing', contextFilter);
      }
      const blob = await downloadFile(
        `/me/measurements/export.csv?${params.toString()}`,
      );
      const rangePart =
        detailFrom && detailTo
          ? `${detailFrom.replaceAll('-', '')}-${detailTo.replaceAll('-', '')}`
          : `${detailDays}d`;
      const filename =
        detailScope === 'all'
          ? `trend-all-${rangePart}.csv`
          : `trend-${metric}-${rangePart}.csv`;
      await saveOrShareBlob(blob, filename);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : '导出失败，请稍后重试',
      );
    } finally {
      setExporting(false);
    }
  }

  const detailPageCount = Math.max(
    1,
    Math.ceil(detailRowTotal / detailPageSize),
  );
  const detailStart =
    detailRowTotal === 0 ? 0 : (detailPage - 1) * detailPageSize + 1;
  const detailEnd = Math.min(detailPage * detailPageSize, detailRowTotal);

  function barAbnormal(bar: Bar): HealthAbnormal {
    return abnormalReading({
      type: isBp ? 'blood_pressure' : 'glucose',
      values:
        bar.values ??
        (isBp
          ? { systolic: bar.value, diastolic: bar.secondaryValue }
          : { value: bar.value }),
      context: bar.context,
      evaluation: { status: bar.flag },
    });
  }

  const effectiveEnd = Math.min(bars.length, windowEnd || bars.length);
  const visibleStart = Math.max(0, effectiveEnd - 7);
  const visibleBars = bars.slice(visibleStart, effectiveEnd);
  const hasOlder = visibleStart > 0;
  const hasNewer = effectiveEnd < bars.length;

  return (
    <AppFrame title="趋势">
      {offline ? <OfflineBanner /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      <div className="segmented" style={{ marginBottom: 14 }} role="tablist" aria-label="趋势类型">
        <button
          type="button"
          role="tab"
          aria-selected={isBp}
          className={isBp ? 'active' : ''}
          onClick={() => {
            setMetric('blood_pressure');
            setContextFilter('');
          }}
        >
          血压
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={metric === 'glucose'}
          className={metric === 'glucose' ? 'active' : ''}
          onClick={() => {
            setMetric('glucose');
            setContextFilter('');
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
            setMetric('weight');
            setContextFilter('');
          }}
        >
          体重 / BMI
        </button>
      </div>

      <div className="row-between" style={{ marginBottom: 12 }}>
        <p className="muted small" style={{ margin: 0 }}>
          查看最近 90 天{metricLabel}记录
        </p>
        <div className="row-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void openDetailTable('metric', 90)}
          >
            详细列表
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void openDetailTable('all', 90)}
          >
            全部健康数据
          </button>
        </div>
      </div>

      {!isWeight ? (
      <div className="chip-row" style={{ marginBottom: 12 }} aria-label="按测量条件筛选">
        {filterOptions.map((item) => (
          <button
            key={item.value || 'all'}
            type="button"
            className={`chip${contextFilter === item.value ? ' active' : ''}`}
            aria-pressed={contextFilter === item.value}
            onClick={() => setContextFilter(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
      ) : null}

      {loading ? (
        <Loading />
      ) : (
        <div className="stack">
          {isWeight ? (
            <>
              <section className="card">
                <div className="row-between">
                  <h2 className="card-title">近 30 天体重与 BMI</h2>
                  <span className="muted small">
                    {bmiTrend?.count ?? 0} 次记录
                  </span>
                </div>
                <p className="muted tiny" style={{ margin: '0 0 4px' }}>
                  单位：体重 kg · BMI kg/m² · 腰围 cm
                </p>
                {bmiTrend && bmiTrend.series.length >= 2 ? (
                  <WeightBmiChart
                    series={bmiTrend.series}
                    onSelect={setSelectedWeight}
                  />
                ) : (
                  <div className="empty">
                    至少需要 2 次体重记录才能生成趋势。
                  </div>
                )}
                <p className="muted small" style={{ marginBottom: 0 }}>
                  目标 BMI {bmiTrend?.targetRange ?? '18.5-23.9'}；以医护设定为准。
                </p>
              </section>
              <section className="card">
                <h2 className="card-title">这段时间</h2>
                <div className="metric-grid">
                  <div className="metric-cell">
                    <strong>
                      {bmiTrend?.series.at(-1)?.weightKg ?? '—'}
                      <span className="metric-unit"> kg</span>
                    </strong>
                    <span>最新体重</span>
                  </div>
                  <div className="metric-cell">
                    <strong>
                      {bmiTrend?.bmi ?? '—'}
                      <span className="metric-unit"> kg/m²</span>
                    </strong>
                    <span>最新 BMI</span>
                  </div>
                  <div className="metric-cell">
                    <strong>{bmiTrend?.bmiCategory ?? '—'}</strong>
                    <span>体重分类</span>
                  </div>
                  <div className="metric-cell">
                    <strong>
                      {bmiTrend?.waistCm ?? '—'}
                      <span className="metric-unit"> cm</span>
                    </strong>
                    <span>最新腰围</span>
                  </div>
                  <div className="metric-cell">
                    <strong>{bmiTrend?.waistLabel ?? '待评估'}</strong>
                    <span>
                      腰围评估
                      {bmiTrend?.waistThreshold
                        ? `（阈值 ${bmiTrend.waistThreshold} cm）`
                        : ''}
                    </span>
                  </div>
                  <div className="metric-cell">
                    <strong>{bmiTrend?.waistHeightRatio ?? '—'}</strong>
                    <span>腰高比</span>
                  </div>
                  <div className="metric-cell">
                    <strong>
                      {bmiTrend?.waistHeightLabel ?? '待评估'}
                    </strong>
                    <span>腰高比评估</span>
                  </div>
                  <div className="metric-cell">
                    <strong>
                      {bmiTrend?.waistQualityLabel ?? '待评估'}
                    </strong>
                    <span>测量质量</span>
                  </div>
                </div>
                {bmiTrend?.waistRetestSuggested ? (
                  <div className="alert alert-info small">
                    最近一次腰围测量方法不完整，建议按标准方法复测。
                  </div>
                ) : null}
                {bmiTrend?.weightAdvice ? (
                  <p className="muted small" style={{ marginBottom: 0 }}>
                    {bmiTrend.weightAdvice}
                  </p>
                ) : null}
                {bmiTrend?.waistHeightAdvice ? (
                  <p className="muted small" style={{ marginBottom: 0 }}>
                    {bmiTrend.waistHeightAdvice}
                  </p>
                ) : null}
              </section>
            </>
          ) : (
            <>
          <section className="card">
            <div className="row-between">
              <h2 className="card-title">
                近 30 天{isBp ? '血压' : '血糖'}
                {filterLabel && filterLabel !== '全部' ? ` · ${filterLabel}` : ''}
              </h2>
              <span className="muted small">{trend?.count ?? 0} 次记录</span>
            </div>

            <p className="muted tiny" style={{ margin: '0 0 4px' }}>
              单位：{isBp ? 'mmHg' : 'mmol/L'} ·{' '}
              {isBp ? '数值为收缩压/舒张压' : '柱值为血糖'}
            </p>
            {isBp ? (
              <div className="chart-legend">
                <span>
                  <i className="legend-dot systolic" /> 收缩压
                </span>
                <span>
                  <i className="legend-dot diastolic" /> 舒张压
                </span>
              </div>
            ) : (
              <div className="chart-legend glucose-legend">
                <span>
                  <i className="legend-dot glucose-fasting" /> 空腹
                </span>
                <span>
                  <i className="legend-dot glucose-postmeal" /> 餐后 2 小时
                </span>
                <span>
                  <i className="legend-dot glucose-premeal" /> 餐前
                </span>
                <span className="muted">颜色区分测量时点</span>
              </div>
            )}
            {bars.length > 7 ? (
              <div className="trend-window-controls">
                <span className="muted tiny">
                  显示第 {visibleStart + 1}–{effectiveEnd} 次，共 {bars.length} 次
                </span>
                <div className="row-actions">
                  {hasOlder ? (
                    <button
                      type="button"
                      className="button ghost small-button"
                      onClick={() =>
                        setWindowEnd(Math.max(7, effectiveEnd - 7))
                      }
                    >
                      查看更早
                    </button>
                  ) : null}
                  {hasNewer ? (
                    <button
                      type="button"
                      className="button ghost small-button"
                      onClick={() => setWindowEnd(bars.length)}
                    >
                      回到最新
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            {bars.length >= 2 ? (
              <div
                className="chart"
                aria-label={`近 30 天${isBp ? '血压' : '血糖'}趋势柱状图，当前显示第 ${
                  visibleStart + 1
                } 至 ${effectiveEnd} 次，单位 ${isBp ? 'mmHg' : 'mmol/L'}`}
              >
                {visibleBars.map((bar, index) => {
                  const abnormal = barAbnormal(bar);
                  return (
                  <div
                    className="bar-wrap"
                    key={`${bar.label}-${visibleStart + index}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${formatDateTime(bar.at)} ${
                      isBp
                        ? `血压 ${bar.value ?? '—'}/${bar.secondaryValue ?? '—'}`
                        : `血糖 ${bar.value ?? '—'}`
                    }${abnormal ? `（${abnormalSuffix(abnormal)}）` : ''}`}
                    style={{
                      cursor: 'pointer',
                      flex: `0 0 calc((100% - ${Math.max(0, Math.min(7, visibleBars.length) - 1) * 8}px) / ${Math.min(7, visibleBars.length) || 1})`,
                    }}
                    onClick={() => setSelectedBar(bar)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedBar(bar);
                      }
                    }}
                  >
                    <div className={`bar-pair${isBp ? ' dual' : ''}`}>
                      <div
                        className={`bar ${
                          isBp
                            ? 'bar-systolic'
                            : [
                                glucoseTimingClass(bar.context) ||
                                  (bar.flag === 'emergency'
                                    ? 'danger'
                                    : bar.flag === 'above_target'
                                      ? 'warning'
                                      : ''),
                                bar.flag === 'emergency' ? 'glucose-emergency' : '',
                                bar.flag === 'above_target' ? 'glucose-above' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')
                        }${abnormal ? ` bar-abnormal-${abnormal}` : ''}`}
                        style={{ height: `${bar.height}%` }}
                      />
                      {isBp && bar.secondaryHeight !== null ? (
                        <div
                          className="bar bar-secondary"
                          style={{ height: `${bar.secondaryHeight}%` }}
                        />
                      ) : null}
                    </div>
                    <span className="bar-label">
                      <strong className={abnormal ? 'bar-value-abnormal' : ''}>
                        {bar.value === null
                          ? '—'
                          : isBp
                            ? `${Math.round(bar.value)}${
                                bar.secondaryValue !== null &&
                                bar.secondaryValue !== undefined
                                  ? `/${Math.round(bar.secondaryValue)}`
                                  : ''
                              }`
                            : formatNumber(bar.value, 1)}
                      </strong>
                      <span className="bar-date">{bar.label}</span>
                    </span>
                  </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty">还没有足够的记录。</div>
            )}
            {(trend?.count ?? 0) > bars.length ? (
              <p className="muted tiny" style={{ margin: '2px 0 0' }}>
                图表显示最近 {bars.length} 次；完整记录请使用“详细列表”。
              </p>
            ) : null}

            <p className="muted small" style={{ marginBottom: 0 }}>
              {isBp
                ? '红色为超出参考范围；目标 <130/80 mmHg，以医护设定为准。'
                : '红色为超出参考范围；空腹 3.9–6.1、餐后 2 小时 <7.8 mmol/L，以医护设定为准。'}
            </p>
          </section>

          <section className="card">
            <h2 className="card-title">这段时间</h2>
            <div className="metric-grid">
              <div className="metric-cell">
                <strong>
                  {formatNumber(trend?.average ?? null, isBp ? 0 : 1)}
                  {isBp && averageDiastolic !== null
                    ? `/${formatNumber(averageDiastolic, 0)}`
                    : ''}
                  <span className="metric-unit">
                    {' '}
                    {isBp ? 'mmHg' : 'mmol/L'}
                  </span>
                </strong>
                <span>平均值</span>
              </div>
              <div className="metric-cell">
                <strong>{formatPercent(trend?.targetRate ?? null)}</strong>
                <span>达标率</span>
              </div>
              <div className="metric-cell">
                <strong>{trend?.count ?? 0}</strong>
                <span>记录次数</span>
              </div>
            </div>
          </section>
            </>
          )}

          <div className="card" style={{ background: '#f0fdfa' }}>
            <h2 className="card-title">趋势不是诊断</h2>
            <p className="muted small" style={{ marginBottom: 0 }}>
              单次异常不等于诊断，趋势也不能替代复诊。请按医护计划测量和复诊；如出现急症，先拨打 120。
            </p>
          </div>
        </div>
      )}
      <Modal
        open={detailOpen}
        title={
          detailScope === 'all'
            ? `${detailRangeLabel}全部健康数据`
            : `${detailRangeLabel}${metricLabel}${
                filterLabel ? `（${filterLabel}）` : ''
              }详细列表`
        }
        onClose={() => setDetailOpen(false)}
        wide
      >
      <div className="chip-row" style={{ marginTop: 10 }}>
        {[7, 30, 90, 180, 365].map((days) => (
          <button
            key={days}
            type="button"
            className={`chip${
              !detailFrom && detailDays === days ? ' active' : ''
            }`}
            aria-pressed={!detailFrom && detailDays === days}
            onClick={() => void openDetailTable(detailScope, days)}
          >
            近 {days} 天
          </button>
        ))}
      </div>
      <div className="row-actions" style={{ marginTop: 8 }}>
        <input
          className="input"
          type="date"
          aria-label="开始日期"
          value={detailFrom}
          onChange={(event) => setDetailFrom(event.target.value)}
        />
        <span className="muted small">至</span>
        <input
          className="input"
          type="date"
          aria-label="结束日期"
          value={detailTo}
          onChange={(event) => setDetailTo(event.target.value)}
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={applyDetailRange}
        >
          查询
        </button>
      </div>

        {detailLoading ? (
          <Loading />
        ) : detailError ? (
          <ErrorBanner message={detailError} />
        ) : detailRowTotal === 0 ? (
          <p className="muted small">
            {detailRangeLabel}
            {detailScope === 'all'
              ? '暂无健康数据。'
              : `${filterLabel ? `（${filterLabel}）` : ''}暂无${metricLabel}记录。`}
          </p>
        ) : (
          <>
          <div className="row-between" style={{ marginTop: 8 }}>
            <span className="muted small">
              第 {detailStart}–{detailEnd} 条，共 {detailRowTotal} 条
              {detailScope === 'all'
                ? ' · 全部健康记录'
                : filterLabel
                  ? ` · ${filterLabel}`
                  : ''}
              <label style={{ marginLeft: 8 }}>
                每页
                <select
                  className="input"
                  value={detailPageSize}
                  aria-label="每页条数"
                  style={{ width: 64, margin: '0 4px', padding: '3px 4px' }}
                  onChange={(event) => {
                    const size = Number(event.target.value);
                    setDetailPageSize(size);
                    setDetailPage(1);
                    void loadDetailPage(1, size);
                  }}
                >
                  {[10, 20, 50, 100].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
                条
              </label>
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={exporting}
              onClick={() => void exportDetailCsv()}
            >
              {exporting ? '导出中…' : '导出 CSV'}
            </button>
          </div>
          <div className="detail-table-wrap">
            <table className="detail-table">
              <thead>
                <tr>
                  <th>时间</th>
                  {detailScope === 'all' ? <th>指标</th> : null}
                  <th>结果</th>
                  {detailScope === 'all' || metric === 'weight' ? (
                    <th>BMI</th>
                  ) : null}
                  <th>情况</th>
                  <th>评价</th>
                </tr>
              </thead>
              <tbody>
                {detailRows.map((item) => {
                  const row = measurementTableRow(item);
                  return (
                    <tr
                      key={item.id}
                      className={row.abnormal ? 'health-row-abnormal' : ''}
                    >
                      <td>{formatDateTime(item.measuredAt)}</td>
                      {detailScope === 'all' ? (
                        <td>
                          {MEASUREMENT_TYPE_LABELS[item.type] ?? item.type}
                        </td>
                      ) : null}
                      <td>
                        <strong className={row.abnormal ? 'health-value-abnormal' : ''}>
                          {row.value}
                        </strong>
                      </td>
                      {detailScope === 'all' || metric === 'weight' ? (
                        <td>{row.bmi ?? '—'}</td>
                      ) : null}
                      <td>{row.detail || '—'}</td>
                      <td className={row.abnormal ? 'health-eval-abnormal' : ''}>
                        {row.evaluation}
                        {row.abnormal
                          ? ` · 参考范围${abnormalSuffix(row.abnormal)}`
                          : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {detailPageCount > 1 ? (
            <div className="row-between" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={detailPage <= 1}
                onClick={() => void loadDetailPage(Math.max(1, detailPage - 1))}
              >
                上一页
              </button>
              <span className="muted small">
                第
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={detailPageCount}
                  value={detailPage}
                  aria-label="跳转页码"
                  style={{ width: 58, margin: '0 4px', padding: '5px 6px' }}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next)) {
                      void loadDetailPage(
                        Math.min(detailPageCount, Math.max(1, next)),
                      );
                    }
                  }}
                />
                / {detailPageCount} 页
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={detailPage >= detailPageCount}
                onClick={() =>
                  void loadDetailPage(
                    Math.min(detailPageCount, detailPage + 1),
                  )
                }
              >
                下一页
              </button>
            </div>
          ) : null}
          </>
        )}
      </Modal>

      <Modal
        open={Boolean(selectedBar || selectedWeight)}
        title="测量明细"
        onClose={() => {
          setSelectedBar(null);
          setSelectedWeight(null);
        }}
      >
        {selectedBar ? (
          <div className="stack-sm">
            <DetailRow
              label="测量时间"
              value={formatDateTime(selectedBar.at)}
            />
            {selectedBar.values?.systolic !== undefined ||
            selectedBar.values?.diastolic !== undefined ? (
              <>
                <div className="metric-cell" style={{ marginTop: 4 }}>
                  <strong>
                    {selectedBar.value ?? '—'}/
                    {selectedBar.secondaryValue ?? '—'}
                    <span className="metric-unit"> mmHg</span>
                  </strong>
                  <span>收缩压 / 舒张压</span>
                </div>
                {selectedBar.values?.pulse !== undefined ? (
                  <DetailRow
                    label="脉搏"
                    value={`${selectedBar.values.pulse} 次/分`}
                  />
                ) : null}
                <DetailRow
                  label="服药状态"
                  value={
                    BP_MEDICATION_LABELS[
                      String(
                        selectedBar.context?.bpMedicationState ?? 'unknown',
                      )
                    ] ?? '未记录'
                  }
                />
                <DetailRow
                  label="测量场景"
                  value={
                    BP_SETTING_LABELS[
                      String(selectedBar.context?.bpSetting ?? '')
                    ] ?? '未记录'
                  }
                />
                {Array.isArray(selectedBar.context?.symptoms) &&
                selectedBar.context.symptoms.length ? (
                  <DetailRow
                    label="伴随症状"
                    value={selectedBar.context.symptoms
                      .map(
                        (item) =>
                          SYMPTOM_LABELS[String(item)] ?? String(item),
                      )
                      .join('、')}
                  />
                ) : null}
                {Array.isArray(selectedBar.context?.readings) &&
                selectedBar.context.readings.length ? (
                  <div>
                    <p className="muted small" style={{ marginBottom: 4 }}>
                      原始读数
                    </p>
                    {(selectedBar.context.readings as Array<Record<string, unknown>>).map(
                      (reading, index) => (
                        <DetailRow
                          key={index}
                          label={`第 ${index + 1} 次`}
                          value={`${reading.systolic ?? '—'}/${
                            reading.diastolic ?? '—'
                          } mmHg${
                            reading.pulse !== undefined
                              ? ` · ${reading.pulse} 次/分`
                              : ''
                          }`}
                        />
                      ),
                    )}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="metric-cell" style={{ marginTop: 4 }}>
                  <strong>
                    {selectedBar.value === null
                      ? '—'
                      : formatNumber(selectedBar.value, 1)}
                    <span className="metric-unit"> mmol/L</span>
                  </strong>
                  <span>血糖</span>
                </div>
                <DetailRow
                  label="测量时点"
                  value={
                    GLUCOSE_TIMING_LABELS[
                      String(selectedBar.context?.glucoseTiming ?? 'unknown')
                    ] ?? '未记录'
                  }
                />
                {selectedBar.context?.mealStartedAt ? (
                  <DetailRow
                    label="进餐开始"
                    value={formatDateTime(
                      String(selectedBar.context.mealStartedAt),
                    )}
                  />
                ) : null}
                <DetailRow
                  label="服药情况"
                  value={String(
                    selectedBar.context?.medicationTaken ?? '未记录',
                  )}
                />
              </>
            )}
            {selectedBar.alert ? (
              <div
                className={`alert ${
                  selectedBar.alert.status === 'closed'
                    ? 'alert-info'
                    : 'alert-warning'
                }`}
              >
                <div className="row-between">
                  <strong>
                    {selectedBar.alert.severity} 预警 ·{' '}
                    {ALERT_STATUS_LABELS[selectedBar.alert.status] ??
                      selectedBar.alert.status}
                  </strong>
                  <span className="muted tiny">
                    {selectedBar.alert.ruleId}
                  </span>
                </div>
                <p className="small" style={{ margin: '5px 0 8px' }}>
                  {selectedBar.alert.message}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setSelectedBar(null);
                    navigate('/messages');
                  }}
                >
                  查看消息
                </button>
              </div>
            ) : null}
            <p className="muted tiny" style={{ marginBottom: 0 }}>
              评估：
              {EVALUATION_LABELS[selectedBar.flag] ?? selectedBar.flag}
            </p>
          </div>
        ) : selectedWeight ? (
          <div className="stack-sm">
            <DetailRow
              label="测量时间"
              value={formatDateTime(selectedWeight.at)}
            />
            <DetailRow
              label="体重"
              value={`${formatNumber(selectedWeight.weightKg, 1)} kg`}
            />
            <DetailRow
              label="BMI"
              value={
                selectedWeight.bmi !== undefined
                  ? `${formatNumber(selectedWeight.bmi, 1)} kg/m²`
                  : '需先填写身高'
              }
            />
            {selectedWeight.waistCm !== undefined ? (
              <DetailRow
                label="腰围"
                value={`${selectedWeight.waistCm} cm`}
              />
            ) : null}
            <p className="muted tiny" style={{ marginBottom: 0 }}>
              体重与 BMI 仅用于趋势观察，不替代诊断。
            </p>
          </div>
        ) : null}
        <div className="detail-nav">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={detailIndex <= 0}
            onClick={() => moveDetail(-1)}
          >
            上一条
          </button>
          <span className="muted small">
            {detailIndex >= 0 ? detailIndex + 1 : 0} / {detailTotal}
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={detailIndex < 0 || detailIndex >= detailTotal - 1}
            onClick={() => moveDetail(1)}
          >
            下一条
          </button>
        </div>
      </Modal>
    </AppFrame>
  );
}

