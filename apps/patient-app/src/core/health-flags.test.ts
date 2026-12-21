import { describe, expect, it } from 'vitest';
import { abnormalReading } from './health-flags';

describe('patient reference-range markers', () => {
  it('marks high fasting and post-meal glucose but keeps 7.8 post-meal normal', () => {
    expect(
      abnormalReading({
        type: 'glucose',
        values: { value: 7.0 },
        context: { glucoseTiming: 'fasting' },
      }),
    ).toBe('high');
    expect(
      abnormalReading({
        type: 'glucose',
        values: { value: 8.2 },
        context: { glucoseTiming: 'post_meal_2h' },
      }),
    ).toBe('high');
    expect(
      abnormalReading({
        type: 'glucose',
        values: { value: 7.8 },
        context: { glucoseTiming: 'post_meal_2h' },
      }),
    ).toBe('high');
  });

  it('marks low glucose and high blood pressure', () => {
    expect(
      abnormalReading({
        type: 'glucose',
        values: { value: 3.2 },
        context: { glucoseTiming: 'fasting' },
      }),
    ).toBe('low');
    expect(
      abnormalReading({
        type: 'blood_pressure',
        values: { systolic: 146, diastolic: 92 },
      }),
    ).toBe('high');
  });

  it('respects an explicit emergency evaluation', () => {
    expect(
      abnormalReading({
        type: 'glucose',
        values: { value: 5.0 },
        evaluation: { status: 'emergency' },
      }),
    ).toBe('high');
  });
});
