/**
 * Chinese mainland ID number helpers.
 *
 * We intentionally do not validate the checksum here: the source of truth is
 * the admin-entered identity document, and rejecting a valid legacy/foreign
 * document at the API boundary would block patient onboarding. We normalize
 * full-width digits/X, spaces and hyphens, then require an 18- or 15-character
 * shape. The number is only ever stored as a SHA-256 hash.
 */
export function normalizeIdNumber(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/[\s\-]/g, '')
    .replace(/[０-９]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0xfee0),
    )
    .replace(/[xXｘＸ]/g, 'X')
    .toUpperCase();
}

export function isIdNumberShape(value: unknown): boolean {
  const normalized = normalizeIdNumber(value);
  return /^\d{17}[\dX]$/.test(normalized) || /^\d{15}$/.test(normalized);
}

export function normalizeLoginIdentifier(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return isIdNumberShape(text) ? normalizeIdNumber(text) : text;
}

export function isPhoneOrIdNumber(value: unknown): boolean {
  const normalized = String(value ?? '').trim();
  return (
    /^1[3-9]\d{9}$/.test(normalized) ||
    isIdNumberShape(normalized)
  );
}
