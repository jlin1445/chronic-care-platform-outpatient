import { buildBars, glucoseTimingClass, type Bar } from '../core/trend';

export type FamilyTrendSeries = {
  label: string;
  color: string;
  points: Array<{
    at: string;
    value: number;
    context?: Record<string, unknown>;
    flag?: string;
  }>;
};

type Props = {
  title: string;
  unit: string;
  series: FamilyTrendSeries[];
  variant?: 'line' | 'glucose-bars';
};

const WIDTH = 320;
const HEIGHT = 150;
const LEFT = 34;
const RIGHT = 12;
const TOP = 16;
const BOTTOM = 26;

function dateLabel(value: string): string {
  return value.slice(5, 10);
}

export function FamilyTrendChart({ title, unit, series, variant = 'line' }: Props) {
  if (variant === 'glucose-bars') {
    const bars = buildBars(
      series[0]?.points.map((point) => ({
        at: point.at,
        value: point.value,
        context: point.context,
        flag: point.flag,
      })) ?? [],
      'glucose',
    );
    if (!bars.length) return null;
    return (
      <div className="family-trend">
        <div className="row-between">
          <strong className="small">{title}</strong>
          <span className="muted tiny">{unit}</span>
        </div>
        <div
          className="family-glucose-chart"
          role="img"
          aria-label={`${title}，最近 ${bars.length} 次，单位 ${unit}`}
          style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
        >
          {bars.map((bar: Bar, index: number) => (
            <div className="family-glucose-item" key={`${bar.at}-${index}`}>
              <div className="family-glucose-track">
                <div
                  className={`family-glucose-bar ${glucoseTimingClass(bar.context)} ${
                    bar.flag === 'emergency'
                      ? 'glucose-emergency'
                      : bar.flag === 'above_target'
                        ? 'glucose-above'
                        : ''
                  }`}
                  style={{ height: `${Math.max(4, bar.height)}%` }}
                />
              </div>
              <strong className="family-glucose-value">
                {bar.value === null ? '—' : bar.value.toFixed(1)}
              </strong>
              <span className="family-glucose-date">{bar.label}</span>
            </div>
          ))}
        </div>
        <div className="family-glucose-legend">
          <span><i className="legend-dot glucose-fasting" /> 空腹</span>
          <span><i className="legend-dot glucose-postmeal" /> 餐后 2 小时</span>
          <span><i className="legend-dot glucose-premeal" /> 餐前</span>
          <span><i className="legend-dot glucose-random" /> 其他</span>
        </div>
        <p className="muted tiny" style={{ margin: '4px 0 0' }}>
          显示最近 7 次血糖记录，颜色区分测量时点。
        </p>
      </div>
    );
  }

  const all = series.flatMap((line) => line.points);
  if (!all.length) return null;
  const values = all.map((point) => point.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = Math.max(1, (rawMax - rawMin) * 0.15);
  const min = Math.floor(rawMin - pad);
  const max = Math.ceil(rawMax + pad);
  const start = Math.min(...all.map((point) => new Date(point.at).getTime()));
  const end = Math.max(...all.map((point) => new Date(point.at).getTime()));
  const x = (at: string) => {
    if (end === start) return LEFT + (WIDTH - LEFT - RIGHT) / 2;
    return (
      LEFT +
      ((new Date(at).getTime() - start) / (end - start)) *
        (WIDTH - LEFT - RIGHT)
    );
  };
  const y = (value: number) =>
    TOP +
    ((max - value) / Math.max(1, max - min)) * (HEIGHT - TOP - BOTTOM);

  return (
    <div className="family-trend">
      <div className="row-between">
        <strong className="small">{title}</strong>
        <span className="muted tiny">{unit}</span>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${title}，单位 ${unit}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        {[0, 1, 2, 3].map((line) => (
          <line
            key={line}
            x1={LEFT}
            x2={WIDTH - RIGHT}
            y1={TOP + (line / 3) * (HEIGHT - TOP - BOTTOM)}
            y2={TOP + (line / 3) * (HEIGHT - TOP - BOTTOM)}
            stroke="#e2e8f0"
            strokeWidth="1"
          />
        ))}
        <text x={4} y={TOP + 4} fontSize="10" fill="#64748b">
          {max}
        </text>
        <text x={4} y={HEIGHT - BOTTOM} fontSize="10" fill="#64748b">
          {min}
        </text>
        {series.map((line) => (
          <g key={line.label}>
            <polyline
              points={line.points
                .map((point) => `${x(point.at)},${y(point.value)}`)
                .join(' ')}
              fill="none"
              stroke={line.color}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {line.points.map((point, index) => (
              <circle
                key={`${line.label}-${point.at}-${index}`}
                cx={x(point.at)}
                cy={y(point.value)}
                r="3"
                fill="#fff"
                stroke={line.color}
                strokeWidth="2"
              />
            ))}
          </g>
        ))}
        <text x={LEFT} y={HEIGHT - 8} fontSize="10" fill="#64748b">
          {dateLabel(all[0].at)}
        </text>
        <text
          x={WIDTH - RIGHT}
          y={HEIGHT - 8}
          fontSize="10"
          fill="#64748b"
          textAnchor="end"
        >
          {dateLabel(all[all.length - 1].at)}
        </text>
      </svg>
      <div className="row-actions small">
        {series.map((line) => (
          <span key={line.label} style={{ color: line.color }}>
            ● {line.label}
          </span>
        ))}
      </div>
    </div>
  );
}
