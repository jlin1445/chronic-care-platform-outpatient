export type WaistQuality = 'standard' | 'partial' | 'unknown';

export interface WaistContext {
  fasting?: boolean;
  endExpiration?: boolean;
  tapeSnug?: boolean;
  note?: string;
}

export function assessWaistQuality(context?: WaistContext): {
  quality: WaistQuality;
  label: string;
  retestSuggested: boolean;
} {
  const checks = [
    context?.fasting === true,
    context?.endExpiration === true,
    context?.tapeSnug === true,
  ].filter(Boolean).length;
  if (checks === 3) {
    return {
      quality: 'standard',
      label: '标准测量',
      retestSuggested: false,
    };
  }
  if (checks > 0) {
    return {
      quality: 'partial',
      label: '方法不完整',
      retestSuggested: true,
    };
  }
  return {
    quality: 'unknown',
    label: '未记录测量方法',
    retestSuggested: true,
  };
}
