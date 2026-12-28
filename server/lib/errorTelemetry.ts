/**
 * Lightweight, secret-scrubbed runtime error telemetry ring buffer (max 80 entries).
 * Groups recurring incidents by `code + route` with hit counters.
 * NEVER stores API keys, Bearer tokens, emails, passwords, or student PII.
 */

export interface PlatformIncidentRecord {
  id: string;
  code: string;
  route: string;
  status: number | null;
  modelUsed?: string;
  message: string;
  detail?: string;
  hitCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

const MAX_INCIDENTS = 80;
const incidentsBuffer: PlatformIncidentRecord[] = [];

export function scrubSecretsAndPii(raw: unknown, maxLen = 280): string {
  let msg = String(raw || '').trim();
  // API keys & Google keys
  msg = msg.replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]');
  msg = msg.replace(/sb_secret_[0-9A-Za-z\-_]{8,}/gi, '[REDACTED_SB_SECRET]');
  msg = msg.replace(/key=[0-9A-Za-z\-_]{6,}/gi, 'key=[REDACTED]');
  // Bearer / JWT tokens
  msg = msg.replace(/Bearer\s+[0-9A-Za-z\-_.]{8,}/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/eyJ[0-9A-Za-z\-_]+\.[0-9A-Za-z\-_]+\.[0-9A-Za-z\-_]+/g, '[REDACTED_JWT]');
  // Sensitive query/body key=value pairs
  msg = msg.replace(
    /(password|token|secret|api_?key|authorization)\s*[:=]\s*["']?[^\s"',}]+/gi,
    '$1=[REDACTED]'
  );
  // Emails
  msg = msg.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');
  // Collapse whitespace
  msg = msg.replace(/\s+/g, ' ').trim();
  if (msg.length > maxLen) {
    msg = `${msg.slice(0, maxLen)}...`;
  }
  return msg;
}

export function recordPlatformIncident(input: {
  code?: string;
  route?: string;
  status?: number | null;
  modelUsed?: string | null;
  message?: unknown;
  detail?: unknown;
}): void {
  try {
    const code = scrubSecretsAndPii(input.code || 'RUNTIME_ERROR', 64)
      .toUpperCase()
      .replace(/[^A-Z0-9_:-]/g, '_') || 'RUNTIME_ERROR';
    const route = scrubSecretsAndPii(input.route || 'internal', 120) || 'internal';
    const status =
      typeof input.status === 'number' && Number.isFinite(input.status)
        ? Math.round(input.status)
        : null;
    const message = scrubSecretsAndPii(input.message || 'Runtime incident', 240);
    const detail = input.detail ? scrubSecretsAndPii(input.detail, 300) : undefined;
    const modelUsed = input.modelUsed ? scrubSecretsAndPii(input.modelUsed, 80) : undefined;
    const now = new Date().toISOString();

    const existing = incidentsBuffer.find((it) => it.code === code && it.route === route);
    if (existing) {
      existing.hitCount += 1;
      existing.lastSeenAt = now;
      existing.status = status ?? existing.status;
      if (modelUsed) existing.modelUsed = modelUsed;
      if (message) existing.message = message;
      if (detail) existing.detail = detail;
      return;
    }

    const rec: PlatformIncidentRecord = {
      id: `inc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      code,
      route,
      status,
      ...(modelUsed ? { modelUsed } : {}),
      message,
      ...(detail ? { detail } : {}),
      hitCount: 1,
      firstSeenAt: now,
      lastSeenAt: now,
    };

    incidentsBuffer.unshift(rec);
    if (incidentsBuffer.length > MAX_INCIDENTS) {
      incidentsBuffer.length = MAX_INCIDENTS;
    }
  } catch {
    // Telemetry must never crash the caller
  }
}

export function getRecentPlatformIncidents(limit = 30): PlatformIncidentRecord[] {
  const safeLimit = Math.max(1, Math.min(limit, MAX_INCIDENTS));
  return incidentsBuffer.slice(0, safeLimit).map((it) => ({ ...it }));
}
