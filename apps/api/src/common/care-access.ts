export function isCareAccessActive(
  access: { status: string; expiresAt?: string },
  at = Date.now(),
): boolean {
  if (access.status !== 'active') return false;
  if (!access.expiresAt) return true;
  const expires = new Date(access.expiresAt).getTime();
  return Number.isFinite(expires) && expires > at;
}
