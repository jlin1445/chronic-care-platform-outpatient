// Link + local learning progress for the 12-episode diabetes handbook.
// The handbook is a separate static app on the same care domain, so its
// reader progress lives in the browser under a per-user localStorage key.

const DEFAULT_SERIES_URL = '/diabetes-science/';
const READ_KEY_PREFIX = 'diabetes_series_read_ids_v1';

function configuredSeriesUrl(): string {
  const value = (
    import.meta.env.VITE_DIABETES_SERIES_URL as string | undefined
  )?.trim();
  return value || DEFAULT_SERIES_URL;
}

function normalizeUserId(userId: string | undefined): string {
  return (userId ?? '').trim().slice(0, 120);
}

export function buildDiabetesSeriesUrl(userId: string | undefined): string {
  const configured = configuredSeriesUrl();
  const base = configured.endsWith('/') ? configured : `${configured}/`;
  const url = new URL(base, window.location.origin);
  url.searchParams.set('from', 'app');
  const uid = normalizeUserId(userId);
  if (uid) url.searchParams.set('uid', uid);
  return url.toString();
}

/** Count episodes the current browser has marked as read for this patient. */
export function readDiabetesSeriesProgress(userId: string | undefined): number {
  const uid = normalizeUserId(userId);
  if (!uid) return 0;
  try {
    const raw = window.localStorage.getItem(`${READ_KEY_PREFIX}:${uid}`);
    if (!raw) return 0;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export const DIABETES_SERIES_EPISODE_COUNT = 12;
