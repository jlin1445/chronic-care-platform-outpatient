import type { Measurement, PatientDetail } from '../api/types';

type Point = { at: string; value: number };
type GlucosePoint = Point & { timing: string };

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

const GLUCOSE_COLORS: Record<string, string> = {
  fasting: '#0f766e',
  pre_meal: '#1d4ed8',
  post_meal_2h: '#b45309',
  random: '#7c3aed',
  bedtime: '#64748b',
  nocturnal: '#475569',
  ogtt_2h: '#0891b2',
  unknown: '#94a3b8',
};
type DualPoint = { at: string; first: number; second: number };

function dateLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(5, 10);
  return date.toLocaleDateString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
  });
}

function measurementsByType(
  patient: PatientDetail,
  type: string,
): Measurement[] {
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  return (patient.measurements ?? [])
    .filter(
      (item) =>
        item.type === type &&
        new Date(item.measuredAt).getTime() >= cutoff,
    )
    .sort(
      (a, b) =>
        new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime(),
    );
}

function LineChart({
  points,
  unit,
  color,
  second,
  secondColor,
  label,
}: {
  points: Point[];
  unit: string;
  color: string;
  second?: Point[];
  secondColor?: string;
  label: string;
}) {
  if (points.length < 2) {
    return <p className="muted small">至少需要 2 次记录才能生成趋势。</p>;
  }
  const width = 460;
  const height = 150;
  const left = 32;
  const right = 14;
  const top = 16;
  const bottom = 28;
  const all = [...points, ...(second ?? [])].map((item) => item.value);
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = Math.max((max - min) * 0.12, 0.5);
  min -= pad;
  max += pad;
  const x = (index: number, total: number) =>
    left + (index / Math.max(1, total - 1)) * (width - left - right);
  const y = (value: number) =>
    top + ((max - value) / Math.max(0.1, max - min)) * (height - top - bottom);
  const path = (items: Point[]) =>
    items
      .map(
        (item, index) =>
          `${index === 0 ? 'M' : 'L'} ${x(index, items.length).toFixed(1)} ${y(item.value).toFixed(1)}`,
      )
      .join(' ');
  return (
    <div style={{ marginTop: 8 }}>
      <div className="row-between" style={{ gap: 10, marginBottom: 2 }}>
        <strong className="small">{label}</strong>
        <span className="muted tiny">单位：{unit} · 近 90 天</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${label}趋势`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        {[0, 1, 2, 3].map((line) => {
          const value = max - ((max - min) / 3) * line;
          return (
            <g key={line}>
              <line
                x1={left}
                x2={width - right}
                y1={y(value)}
                y2={y(value)}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text x={0} y={y(value) + 4} fontSize="9" fill="#64748b">
                {Math.round(value * 10) / 10}
              </text>
            </g>
          );
        })}
        <path d={path(points)} fill="none" stroke={color} strokeWidth="2.5" />
        {second ? (
          <path
            d={path(second)}
            fill="none"
            stroke={secondColor ?? '#1d4ed8'}
            strokeWidth="2.5"
          />
        ) : null}
        {points.map((item, index) => (
          <circle
            key={`${item.at}-${index}`}
            cx={x(index, points.length)}
            cy={y(item.value)}
            r="3"
            fill={color}
          />
        ))}
        <text x={left} y={height - 8} fontSize="9" fill="#64748b">
          {dateLabel(points[0].at)}
        </text>
        <text
          x={width - right}
          y={height - 8}
          fontSize="9"
          fill="#64748b"
          textAnchor="end"
        >
          {dateLabel(points[points.length - 1].at)}
        </text>
      </svg>
      <div className="row-actions" style={{ gap: 12, flexWrap: 'wrap' }}>
        <span className="muted tiny">
          <span
            style={{
              display: 'inline-block',
              width: 8,
              height: 8,
              borderRadius: 4,
              background: color,
              marginRight: 4,
            }}
          />
          {label.includes('血压') ? '收缩压' : label}
        </span>
        {second ? (
          <span className="muted tiny">
            <span
              style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                borderRadius: 4,
                background: secondColor ?? '#1d4ed8',
                marginRight: 4,
              }}
            />
            舒张压
          </span>
        ) : null}
      </div>
    </div>
  );
}

function GlucoseBarChart({ points }: { points: GlucosePoint[] }) {
  if (points.length < 2) {
    return <p className="muted small">至少需要 2 次记录才能生成血糖趋势。</p>;
  }
  const recent = points.slice(-14);
  const values = recent.map((item) => item.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  // Match the patient app's bar scale: the lowest value is 12% high,
  // the highest is 100%, so small differences remain readable without
  // making every glucose reading look almost the same height.
  const heightFor = (value: number) =>
    Math.round(12 + ((value - min) / span) * 88);
  const legend = ['fasting', 'pre_meal', 'post_meal_2h'];
  return (
    <div style={{ marginTop: 8 }}>
      <div className="row-between" style={{ gap: 10, marginBottom: 2 }}>
        <strong className="small">血糖</strong>
        <span className="muted tiny">单位：mmol/L · 近 90 天</span>
      </div>
      <div
        role="img"
        aria-label="血糖趋势柱状图，按空腹、餐前、餐后2小时区分颜色"
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 5,
          height: 168,
          marginTop: 10,
          padding: '0 2px',
        }}
      >
        {recent.map((item, index) => {
          const height = heightFor(item.value);
          const color = GLUCOSE_COLORS[item.timing] ?? GLUCOSE_COLORS.unknown;
          return (
            <div
              key={`${item.at}-${index}`}
              title={`${item.at.slice(0, 10)} · ${GLUCOSE_TIMING_LABELS[item.timing] ?? '时点未记录'} · ${item.value} mmol/L`}
              style={{
                flex: 1,
                minWidth: 0,
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span style={{ fontSize: 10, color: '#334155', whiteSpace: 'nowrap' }}>
                {item.value.toFixed(1)}
              </span>
              <div
                style={{
                  width: '100%',
                  maxWidth: 26,
                  height: `${height}%`,
                  background: color,
                  borderRadius: '6px 6px 2px 2px',
                }}
              />
              <span style={{ fontSize: 9, color: '#64748b', whiteSpace: 'nowrap' }}>
                {dateLabel(item.at)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="row-actions" style={{ gap: 12, flexWrap: 'wrap' }}>
        {legend.map((timing) => (
          <span className="muted tiny" key={timing}>
            <span
              style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                borderRadius: 4,
                background: GLUCOSE_COLORS[timing],
                marginRight: 4,
              }}
            />
            {GLUCOSE_TIMING_LABELS[timing]}
          </span>
        ))}
        <span className="muted tiny">颜色区分测量时点</span>
      </div>
    </div>
  );
}

export function HealthTrendPanel({ patient }: { patient: PatientDetail }) {
  if (!patient.healthDataConsent) {
    return (
      <section className="panel" aria-label="患者健康数据趋势">
        <div className="panel-heading">
          <div>
            <h2>健康数据趋势</h2>
            <p>患者授权后可查看家庭自测的血压、血糖、体重变化。</p>
          </div>
          <span className="badge warn">未授权</span>
        </div>
        <div className="empty" style={{ padding: 18 }}>
          <strong>患者尚未授权共享健康数据</strong>
          <p className="muted small" style={{ margin: '6px 0 0' }}>
            请在患者端“我的 → 授权管理”中取得血压、血糖、体重趋势授权后查看。
          </p>
        </div>
      </section>
    );
  }

  const bpRows = measurementsByType(patient, 'blood_pressure')
    .map((item) => ({
      at: item.measuredAt,
      systolic: Number(item.values.systolic),
      diastolic: Number(item.values.diastolic),
    }))
    .filter(
      (item) =>
        Number.isFinite(item.systolic) && Number.isFinite(item.diastolic),
    );
  const glucoseRows: GlucosePoint[] = measurementsByType(patient, 'glucose')
    .map((item) => ({
      at: item.measuredAt,
      value: Number(item.values.value ?? item.values.glucose),
      timing: String(item.context?.glucoseTiming ?? 'unknown'),
    }))
    .filter((item) => Number.isFinite(item.value));
  const weightRows = measurementsByType(patient, 'weight')
    .map((item) => ({
      at: item.measuredAt,
      value: Number(item.values.weightKg),
    }))
    .filter((item) => Number.isFinite(item.value));
  const latestBp = bpRows.at(-1);
  const latestGlucose = glucoseRows.at(-1);
  const latestWeight = weightRows.at(-1);
  const latestBmi = patient.bmiTrend?.latestBmi;

  return (
    <section className="panel" aria-label="患者健康数据趋势">
      <div className="panel-heading">
        <div>
          <h2>健康数据趋势</h2>
          <p>仅展示患者授权共享的家庭自测数据，不替代诊疗。</p>
        </div>
        <span className="badge ok">已授权</span>
      </div>

      <div className="baseline-grid">
        <div>
          <span>最新血压</span>
          <strong>
            {latestBp
              ? `${latestBp.systolic}/${latestBp.diastolic} mmHg`
              : '—'}
          </strong>
        </div>
        <div>
          <span>最新血糖</span>
          <strong>
            {latestGlucose ? `${latestGlucose.value} mmol/L` : '—'}
          </strong>
        </div>
        <div>
          <span>最新体重 / BMI</span>
          <strong>
            {latestWeight ? `${latestWeight.value} kg` : '—'}
            {latestBmi ? ` · BMI ${latestBmi}` : ''}
          </strong>
        </div>
        <div>
          <span>记录次数</span>
          <strong>
            血压 {bpRows.length} · 血糖 {glucoseRows.length} · 体重{' '}
            {weightRows.length}
          </strong>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 18,
          marginTop: 14,
        }}
      >
        <div>
          <LineChart
            points={bpRows.map((item) => ({
              at: item.at,
              value: item.systolic,
            }))}
            second={bpRows.map((item) => ({
              at: item.at,
              value: item.diastolic,
            }))}
            unit="mmHg"
            color="#0f766e"
            secondColor="#1d4ed8"
            label="血压"
          />
        </div>
        <div>
          <GlucoseBarChart points={glucoseRows} />
          <LineChart
            points={weightRows}
            unit="kg"
            color="#7c3aed"
            label="体重"
          />
        </div>
      </div>
      <p className="muted tiny" style={{ marginTop: 12 }}>
        数据来源：患者家庭自测；时间窗 90 天。异常值请结合患者症状、用药和复测结果判断。
      </p>
    </section>
  );
}
