export type ReminderWindow = 'morning' | 'afternoon' | 'evening';

export interface PatientPreferences {
  preferredName: string;
  reminderWindow: ReminderWindow;
  largeText: boolean;
  contentTopics: string[];
}

export const DEFAULT_PATIENT_PREFERENCES: PatientPreferences = {
  preferredName: '',
  reminderWindow: 'morning',
  largeText: false,
  contentTopics: [],
};

function key(userId: string) {
  return `cc.patient.preferences.${userId}`;
}

export function loadPatientPreferences(userId: string): PatientPreferences {
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return DEFAULT_PATIENT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<PatientPreferences>;
    return {
      preferredName: String(parsed.preferredName ?? '').slice(0, 20),
      reminderWindow:
        parsed.reminderWindow === 'afternoon' ||
        parsed.reminderWindow === 'evening'
          ? parsed.reminderWindow
          : 'morning',
      largeText: Boolean(parsed.largeText),
      contentTopics: Array.isArray(parsed.contentTopics)
        ? parsed.contentTopics.filter((item): item is string =>
            [
              'blood_pressure',
              'glucose',
              'diet',
              'exercise',
              'sleep',
              'psych',
            ].includes(String(item)),
          )
        : [],
    };
  } catch {
    return DEFAULT_PATIENT_PREFERENCES;
  }
}

export function savePatientPreferences(
  userId: string,
  preferences: PatientPreferences,
) {
  localStorage.setItem(key(userId), JSON.stringify(preferences));
  applyPatientTextSize(preferences.largeText);
}

export function applyPatientTextSize(largeText: boolean) {
  document.documentElement.dataset.patientTextSize = largeText
    ? 'large'
    : 'standard';
}

export function greetingFor(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function reminderWindowLabel(window: ReminderWindow): string {
  return {
    morning: '早饭后',
    afternoon: '午饭后',
    evening: '晚饭后',
  }[window];
}
