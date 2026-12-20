/**
 * Centralized super-admin email allowlist helper.
 * Reads comma-separated emails from process.env.SUPER_ADMIN_EMAILS (case-insensitive).
 * Never hardcode owner emails directly inside middleware or route handlers.
 */
export function getSuperAdminEmails(): Set<string> {
  const raw = String(process.env.SUPER_ADMIN_EMAILS || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isSuperAdminEmail(email: unknown, emailVerified?: boolean): boolean {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return false;
  if (emailVerified === false) return false;
  const allowlist = getSuperAdminEmails();
  return allowlist.has(normalized);
}
