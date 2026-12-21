import { describe, expect, it } from 'vitest';
import { buildBars, glucoseTimingClass, summary } from './trend';

const rows = [
  { at: '2026-10-01T00:00:00.000Z', value: 128, flag: 'within_target' },
  { at: '2026-10-02T00:00:00.000Z', value: 142, flag: 'above_target' },
  { at: '2026-10-03T00:00:00.000Z', value: 120, flag: 'within_target' },
];

describe('trend', () => {
  it('builds bars', () => {
    const bars = buildBars(rows);
    expect(bars).toHaveLength(3);
    expect(bars[0].value).toBe(128);
    expect(bars.every((bar) => bar.height >= 12 && bar.height <= 100)).toBe(true);
  });

  it('uses a zero baseline for glucose bars', () => {
    const glucose = [
      { at: '2026-12-01T00:00:00.000Z', value: 5.8, flag: 'within_target' },
      { at: '2026-12-02T00:00:00.000Z', value: 9.1, flag: 'within_target' },
    ];
    const bars = buildBars(glucose, 'glucose');
    expect(bars[0].height).toBe(39);
    expect(bars[1].height).toBe(61);
    expect(bars[0].height).toBeLessThan(bars[1].height);
  });

  it('limits to the latest 7', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({
      at: `2026-10-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
      value: 120 + index,
    }));
    const bars = buildBars(many);
    expect(bars).toHaveLength(7);
    expect(bars.map((bar) => bar.value)).toEqual([
      123, 124, 125, 126, 127, 128, 129,
    ]);
  });

  it('returns empty for no rows', () => {
    expect(buildBars([])).toEqual([]);
  });

  it('summarizes average and target rate', () => {
    const result = summary('blood_pressure', rows);
    expect(result.count).toBe(3);
    expect(result.average).toBe(130);
    expect(result.targetRate).toBeCloseTo(2 / 3);
  });
});

describe('glucose timing colors', () => {
  it('maps common glucose timings to distinct classes', () => {
    expect(glucoseTimingClass({ glucoseTiming: 'fasting' })).toBe('glucose-fasting');
    expect(glucoseTimingClass({ glucoseTiming: 'post_meal_2h' })).toBe('glucose-postmeal');
    expect(glucoseTimingClass({ glucoseTiming: 'pre_meal' })).toBe('glucose-premeal');
    expect(glucoseTimingClass({ glucoseTiming: 'random' })).toBe('glucose-random');
    expect(glucoseTimingClass({})).toBe('');
  });
});
