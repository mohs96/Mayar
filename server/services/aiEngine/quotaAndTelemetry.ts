import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../lib/firebaseAdmin';
import { getSupabaseAdminClient } from '../../lib/supabaseAdmin';
import { AiEngineError } from './geminiClient';
import type {
  AiActorContext,
  AiAssistantId,
  AiEngineUsageTokens,
  QuotaSnapshot,
} from './types';

const DEFAULT_STUDENT_DAILY_LIMIT = Number(process.env.AI_ENGINE_STUDENT_DAILY_LIMIT || 40);
const DEFAULT_STAFF_DAILY_LIMIT = Number(process.env.AI_ENGINE_STAFF_DAILY_LIMIT || 160);
const DEFAULT_MINUTE_LIMIT = Number(process.env.AI_ENGINE_MINUTE_LIMIT || 12);

// Per-user async mutex to prevent parallel request quota races
const userQuotaLocks = new Map<string, Promise<void>>();

// In-memory fallback daily + minute counters so quota enforcement stays active
// even when Firestore/Supabase is unavailable or in unit/integration tests
const memoryDailyCounters = new Map<string, number>();
const memoryMinuteWindows = new Map<string, number[]>();

export async function withUserQuotaLock<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const prev = userQuotaLocks.get(uid) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  userQuotaLocks.set(uid, current);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (userQuotaLocks.get(uid) === current) {
      userQuotaLocks.delete(uid);
    }
  }
}

export function getTodayQuotaDateKey(): string {
  // Use Iraq time (UTC+3) so daily resets align with Iraqi midnight
  const now = new Date();
  const iraqMs = now.getTime() + 3 * 60 * 60 * 1000;
  return new Date(iraqMs).toISOString().slice(0, 10);
}

export function getNextQuotaResetIso(): string {
  const dateKey = getTodayQuotaDateKey();
  const [y, m, d] = dateKey.split('-').map(Number);
  // Next Iraqi midnight in UTC
  const nextMidnightUtcMs = Date.UTC(y, m - 1, d + 1, 0, 0, 0) - 3 * 60 * 60 * 1000;
  return new Date(nextMidnightUtcMs).toISOString();
}

export async function getSystemQuotaConfig(): Promise<{
  studentDailyLimit: number;
  staffDailyLimit: number;
  minuteLimit: number;
  enabled: boolean;
}> {
  let studentDailyLimit = DEFAULT_STUDENT_DAILY_LIMIT;
  let staffDailyLimit = DEFAULT_STAFF_DAILY_LIMIT;
  const minuteLimit = DEFAULT_MINUTE_LIMIT;
  let enabled = true;

  if (adminDb) {
    try {
      const doc = await adminDb.collection('aiSettings').doc('system').get();
      if (doc.exists) {
        const data = doc.data() || {};
        if (typeof data.dailyLimit === 'number' && data.dailyLimit > 0) {
          studentDailyLimit = data.dailyLimit;
          staffDailyLimit = Math.max(data.dailyLimit * 4, DEFAULT_STAFF_DAILY_LIMIT);
        }
        if (typeof data.enabled === 'boolean') {
          enabled = data.enabled;
        }
      }
    } catch {
      // keep env defaults
    }
  }

  return { studentDailyLimit, staffDailyLimit, minuteLimit, enabled };
}

function getMinuteWindowStats(uid: string, limit: number): { used: number; remaining: number } {
  const now = Date.now();
  const windowStart = now - 60_000;
  const entries = (memoryMinuteWindows.get(uid) || []).filter((ts) => ts > windowStart);
  memoryMinuteWindows.set(uid, entries);
  return {
    used: entries.length,
    remaining: Math.max(0, limit - entries.length),
  };
}

function recordMinuteRequest(uid: string, limit: number): number {
  const now = Date.now();
  const windowStart = now - 60_000;
  const entries = (memoryMinuteWindows.get(uid) || []).filter((ts) => ts > windowStart);
  entries.push(now);
  memoryMinuteWindows.set(uid, entries);
  return entries.length;
}

function unrecordLastMinuteRequest(uid: string): void {
  const entries = memoryMinuteWindows.get(uid) || [];
  if (entries.length > 0) {
    entries.pop();
    memoryMinuteWindows.set(uid, entries);
  }
}

export async function readUserQuotaSnapshot(
  actor: Pick<AiActorContext, 'uid' | 'role'>
): Promise<QuotaSnapshot> {
  const cfg = await getSystemQuotaConfig();
  const limit = actor.role === 'student' ? cfg.studentDailyLimit : cfg.staffDailyLimit;
  const dateKey = getTodayQuotaDateKey();
  const quotaDocId = `${actor.uid}_${dateKey}`;

  let used = memoryDailyCounters.get(quotaDocId) || 0;

  if (adminDb) {
    try {
      const snap = await adminDb.collection('aiDailyQuotas').doc(quotaDocId).get();
      if (snap.exists) {
        const dbUsed = Number(snap.data()?.used || 0);
        used = Math.max(used, dbUsed);
        memoryDailyCounters.set(quotaDocId, used);
      }
    } catch {
      // use memory counter
    }
  }

  const minuteStats = getMinuteWindowStats(actor.uid, cfg.minuteLimit);

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    minuteUsed: minuteStats.used,
    minuteLimit: cfg.minuteLimit,
    minuteRemaining: minuteStats.remaining,
    enabled: cfg.enabled,
    resetAtIso: getNextQuotaResetIso(),
  };
}

/**
 * Atomically checks both per-minute and daily limits and reserves 1 quota slot.
 * Throws AiEngineError(429) if exceeded or AiEngineError(503) if AI is disabled.
 */
export async function reserveQuotaSlot(actor: AiActorContext): Promise<{
  quota: QuotaSnapshot;
  quotaDocId: string;
  dateKey: string;
}> {
  return withUserQuotaLock(actor.uid, async () => {
    const cfg = await getSystemQuotaConfig();
    if (!cfg.enabled) {
      throw new AiEngineError(
        'AI_DISABLED',
        503,
        'تم إيقاف خدمة الذكاء الاصطناعي مؤقتاً من قبل إدارة المنصة.',
        false
      );
    }

    const limit = actor.role === 'student' ? cfg.studentDailyLimit : cfg.staffDailyLimit;
    const dateKey = getTodayQuotaDateKey();
    const quotaDocId = `${actor.uid}_${dateKey}`;

    const minuteStats = getMinuteWindowStats(actor.uid, cfg.minuteLimit);
    if (minuteStats.used >= cfg.minuteLimit) {
      throw new AiEngineError(
        'RATE_LIMIT_MINUTE_EXCEEDED',
        429,
        `تم تجاوز الحد المسموح به في الدقيقة (${cfg.minuteLimit} طلبات). يرجى الانتظار دقيقة واحدة ثم المحاولة مجدداً.`,
        false
      );
    }

    let currentUsed = memoryDailyCounters.get(quotaDocId) || 0;
    if (adminDb) {
      try {
        const snap = await adminDb.collection('aiDailyQuotas').doc(quotaDocId).get();
        if (snap.exists) {
          currentUsed = Math.max(currentUsed, Number(snap.data()?.used || 0));
        }
      } catch {
        // continue with memory counter
      }
    }

    if (currentUsed >= limit) {
      throw new AiEngineError(
        'DAILY_QUOTA_EXCEEDED',
        429,
        `لقد استهلكت الحد اليومي المتاح من طلبات الذكاء الاصطناعي (${limit} طلباً). سيتجدد الرصيد تلقائياً غداً.`,
        false
      );
    }

    const newUsed = currentUsed + 1;
    memoryDailyCounters.set(quotaDocId, newUsed);
    const minuteUsed = recordMinuteRequest(actor.uid, cfg.minuteLimit);

    if (adminDb) {
      await adminDb
        .collection('aiDailyQuotas')
        .doc(quotaDocId)
        .set(
          {
            studentId: actor.uid,
            role: actor.role,
            date: dateKey,
            used: newUsed,
            dailyLimit: limit,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    // Best-effort mirror into Supabase ai_daily_quotas when caller has a Supabase user UUID
    if (actor.supabaseUserId) {
      const sbAdmin = getSupabaseAdminClient();
      if (sbAdmin) {
        Promise.resolve(
          sbAdmin.from('ai_daily_quotas').upsert(
            {
              id: `${actor.supabaseUserId}_${dateKey}`,
              student_id: actor.supabaseUserId,
              quota_date: dateKey,
              requests_used: newUsed,
              daily_limit: limit,
            },
            { onConflict: 'student_id,quota_date' }
          )
        ).catch(() => {});
      }
    }

    return {
      quotaDocId,
      dateKey,
      quota: {
        used: newUsed,
        limit,
        remaining: Math.max(0, limit - newUsed),
        minuteUsed,
        minuteLimit: cfg.minuteLimit,
        minuteRemaining: Math.max(0, cfg.minuteLimit - minuteUsed),
        enabled: cfg.enabled,
        resetAtIso: getNextQuotaResetIso(),
      },
    };
  });
}

/**
 * Refunds the daily quota slot ONLY if Gemini upstream fails with a transient 5xx outage
 * so students do not lose quota on upstream errors.
 */
export async function refundQuotaSlot(
  actor: AiActorContext,
  quotaDocId: string,
  dateKey: string
): Promise<void> {
  await withUserQuotaLock(actor.uid, async () => {
    const current = memoryDailyCounters.get(quotaDocId) || 0;
    const decremented = Math.max(0, current - 1);
    memoryDailyCounters.set(quotaDocId, decremented);
    unrecordLastMinuteRequest(actor.uid);

    if (adminDb) {
      await adminDb
        .collection('aiDailyQuotas')
        .doc(quotaDocId)
        .set(
          {
            used: decremented,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    if (actor.supabaseUserId) {
      const sbAdmin = getSupabaseAdminClient();
      if (sbAdmin) {
        Promise.resolve(
          sbAdmin
            .from('ai_daily_quotas')
            .update({ requests_used: decremented })
            .eq('student_id', actor.supabaseUserId)
            .eq('quota_date', dateKey)
        ).catch(() => {});
      }
    }
  });
}

export async function logAiEngineUsage(params: {
  actor: AiActorContext;
  assistantId: AiAssistantId;
  modelUsed: string;
  ragSourcesCount: number;
  hasSufficientSources: boolean;
  piiRedactedCount: number;
  durationMs: number;
  tokensUsed?: AiEngineUsageTokens;
}): Promise<void> {
  if (!adminDb) return;
  try {
    await adminDb.collection('aiUsageLogs').add({
      studentId: params.actor.uid,
      role: params.actor.role,
      endpoint: `engine:${params.assistantId}`,
      assistantId: params.assistantId,
      modelUsed: params.modelUsed,
      ragSourcesCount: params.ragSourcesCount,
      hasSufficientSources: params.hasSufficientSources,
      piiRedactedCount: params.piiRedactedCount,
      promptTokens: params.tokensUsed?.promptTokens ?? null,
      outputTokens: params.tokensUsed?.outputTokens ?? null,
      totalTokens: params.tokensUsed?.totalTokens ?? null,
      durationMs: params.durationMs,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn('[AI Engine] Failed to log usage:', err);
  }
}

export async function logAiEngineError(params: {
  actor: AiActorContext;
  assistantId: AiAssistantId;
  errorCode: string;
  message: string;
}): Promise<void> {
  if (!adminDb) return;
  try {
    await adminDb.collection('aiErrorLogs').add({
      studentId: params.actor.uid,
      role: params.actor.role,
      endpoint: `engine:${params.assistantId}`,
      assistantId: params.assistantId,
      errorCode: params.errorCode,
      message: String(params.message || '').slice(0, 400),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

/**
 * Helper used in tests to reset per-user memory quota state for isolated test assertions.
 */
export function __resetInMemoryQuotaForTesting(uid?: string): void {
  if (!uid) {
    memoryDailyCounters.clear();
    memoryMinuteWindows.clear();
    return;
  }
  const dateKey = getTodayQuotaDateKey();
  memoryDailyCounters.delete(`${uid}_${dateKey}`);
  memoryMinuteWindows.delete(uid);
}
