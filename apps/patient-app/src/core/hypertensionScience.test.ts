import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildHypertensionSeriesUrl,
  readHypertensionSeriesProgress,
} from './hypertensionScience';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
}

describe('hypertensionScience', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage(),
      configurable: true,
    });
  });

  it('builds a patient-scoped series link with return context', () => {
    const url = new URL(buildHypertensionSeriesUrl('pat-001'));
    expect(url.pathname).toBe('/hypertension-science/');
    expect(url.searchParams.get('from')).toBe('app');
    expect(url.searchParams.get('uid')).toBe('pat-001');
  });

  it('reads progress only for the matching patient key', () => {
    window.localStorage.setItem(
      'hypertension_series_read_ids_v1:pat-001',
      JSON.stringify([1, 2, 3]),
    );
    expect(readHypertensionSeriesProgress('pat-001')).toBe(3);
    expect(readHypertensionSeriesProgress('pat-002')).toBe(0);
    expect(readHypertensionSeriesProgress(undefined)).toBe(0);
  });

  it('treats malformed stored progress as zero', () => {
    window.localStorage.setItem(
      'hypertension_series_read_ids_v1:pat-001',
      '{bad json',
    );
    expect(readHypertensionSeriesProgress('pat-001')).toBe(0);
  });
});
