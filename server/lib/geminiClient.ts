import { GoogleGenAI } from '@google/genai';
import type {
  GeminiAttemptDiagnostic,
  GeminiHealthResponse,
} from '../../shared/smartCurriculumTypes';
import { recordPlatformIncident } from './errorTelemetry';
import {
  AiClientError,
  executeGeminiRequestOnGroq,
  getHttpStatusForAiErrorCode,
  resolveAiProviderOrNull,
  sanitizeAiErrorMessage,
  stripEnvQuotes,
} from '../services/aiClient';

/**
 * Single-source-of-truth self-healing Gemini Client for ALL Miyar server endpoints.
 * Features:
 * - Unified key resolution (`GEMINI_API_KEY` or `GOOGLE_API_KEY`, strips accidental quotes, ignores `VITE_*`)
 * - Live `ai.models.list()` discovery (handles async-iterable Pager, `.page`, `.models`, and direct arrays)
 * - Candidate priority: explicit preferred/env override -> cachedWorkingModel -> live discovered -> safe fallback
 * - Strict error classification (missing/invalid/restricted key, rate limit, unavailable model, timeout, upstream)
 * - Secret redaction across all messages and diagnostics
 * - Strips deprecated `thinkingBudget` / unsupported `thinkingConfig` on structured JSON calls
 */

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_SECONDARY_MODEL = 'gemini-2.5-flash-lite';
export const DEFAULT_GEMINI_LITE_MODEL = 'gemini-2.5-flash-lite';
export const DEFAULT_GEMINI_STABLE_FALLBACK = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
export const DEFAULT_GEMINI_TRANSCRIBE_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_EMBEDDING_MODEL = 'text-embedding-004';

export const SAFE_DISCOVERY_FALLBACK_MODELS: readonly string[] = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
] as const;

export const DEFAULT_GEMINI_AUTO_CHAIN: readonly string[] = SAFE_DISCOVERY_FALLBACK_MODELS;

const DISCOVERY_TTL_MS = 15 * 60 * 1000;
const HEALTH_PROBE_BUDGET_MS = 9500;
const EXCLUDED_MODEL_RE =
  /(?:embedding|tts|imagen|veo|audio|aqa|bison|gecko|robotics|computer-use|learnlm|translate|transcribe)/i;
const RETIRED_ENV_MODEL_RE =
  /^(?:gemini-1\.5(?:-|$)|gemini-2\.0(?:-|$)|gemini-3-pro-preview$|gemini-helium$|gemini-4-hydrogen$)/i;

export type GeminiKeySource = 'GEMINI_API_KEY' | 'GOOGLE_API_KEY' | null;

export interface ResolvedGeminiApiKey {
  key: string;
  source: GeminiKeySource;
}

export type GeminiClientErrorCode =
  | 'GEMINI_API_KEY_MISSING'
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_INVALID_API_KEY'
  | 'GEMINI_KEY_RESTRICTED'
  | 'GEMINI_RATE_LIMITED'
  | 'GEMINI_MODEL_UNAVAILABLE'
  | 'GEMINI_BAD_REQUEST'
  | 'GEMINI_NETWORK_TIMEOUT'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_UPSTREAM_ERROR';

interface DiscoveryErrorRecord {
  code: GeminiClientErrorCode;
  status: number | null;
  message: string;
  detail: string;
  at: number;
}

let cachedAiInstance: GoogleGenAI | null = null;
let cachedApiKey = '';
let cachedWorkingModel: string | null = null;
let cachedDiscoveredModels: { models: string[]; fetchedAt: number } | null = null;
let lastDiscoveryError: DiscoveryErrorRecord | null = null;

function stripSurroundingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Resolves the server-side Gemini API key from environment variables.
 * Strictly ignores any `VITE_*` variables so client keys are never used on the server.
 */
export function resolveGeminiApiKey(): ResolvedGeminiApiKey {
  const primary = stripSurroundingQuotes(String(process.env.GEMINI_API_KEY || ''));
  if (primary) {
    return { key: primary, source: 'GEMINI_API_KEY' };
  }
  const fallback = stripSurroundingQuotes(String(process.env.GOOGLE_API_KEY || ''));
  if (fallback) {
    return { key: fallback, source: 'GOOGLE_API_KEY' };
  }
  return { key: '', source: null };
}

export function resetGeminiClientCacheForTests(): void {
  cachedAiInstance = null;
  cachedApiKey = '';
  cachedWorkingModel = null;
  cachedDiscoveredModels = null;
  lastDiscoveryError = null;
}

export function getLastDiscoveryError(): DiscoveryErrorRecord | null {
  return lastDiscoveryError ? { ...lastDiscoveryError } : null;
}

export function getCachedDiscoveredModels(): string[] {
  return cachedDiscoveredModels ? [...cachedDiscoveredModels.models] : [];
}

export function sanitizeGeminiErrorMessage(raw: unknown, maxLen = 280): string {
  return sanitizeAiErrorMessage(raw, maxLen);
}

export function extractGeminiErrorStatus(err: any): number | null {
  const candidates = [
    err?.status,
    err?.statusCode,
    err?.response?.status,
    err?.code,
    err?.error?.code,
  ];
  for (const val of candidates) {
    const n = Number(val);
    if (Number.isInteger(n) && n >= 100 && n <= 599) return n;
  }
  const msg = String(err?.message || '');
  const match = msg.match(/\b(400|401|403|404|408|409|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

export function extractGeminiErrorCode(err: any): string | undefined {
  const raw = err?.error?.status || err?.code || err?.error?.code;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().toUpperCase().slice(0, 64);
  }
  return undefined;
}

export function normalizeModelId(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return stripSurroundingQuotes(raw).replace(/^models\//i, '').trim();
}

export function isRetiredModelId(modelId: string): boolean {
  const norm = normalizeModelId(modelId);
  if (!norm) return true;
  return RETIRED_ENV_MODEL_RE.test(norm);
}

export interface ClassifiedGeminiError {
  code: GeminiClientErrorCode;
  status: number;
  message: string;
  isTransient: boolean;
}

export function classifyGeminiError(err: any): ClassifiedGeminiError {
  if (err instanceof GeminiAutoDiscoveryError) {
    return {
      code: err.code,
      status: err.status,
      message: err.message,
      isTransient: err.isTransient,
    };
  }

  const rawStatus = extractGeminiErrorStatus(err);
  const rawCode = String(extractGeminiErrorCode(err) || '').toUpperCase();
  const msgRaw = String(err?.message || err || '');
  const msgUpper = msgRaw.toUpperCase();
  const msgLower = msgRaw.toLowerCase();

  // 1. Invalid / expired / unauthenticated key
  if (
    msgUpper.includes('API_KEY_INVALID') ||
    msgUpper.includes('API KEY NOT VALID') ||
    msgUpper.includes('INVALID API KEY') ||
    msgUpper.includes('API_KEY_EXPIRED') ||
    msgUpper.includes('API KEY EXPIRED') ||
    rawCode === 'API_KEY_INVALID' ||
    rawCode === 'UNAUTHENTICATED' ||
    rawStatus === 401
  ) {
    return {
      code: 'GEMINI_INVALID_API_KEY',
      status: 502,
      message:
        'مفتاح GEMINI_API_KEY غير صالح أو منتهي الصلاحية. تحقق من قيمة المفتاح في متغيرات البيئة على الخادم.',
      isTransient: false,
    };
  }

  // 2. Restricted key / referrer / IP / disabled API / billing / permission denied
  if (
    rawStatus === 403 ||
    rawCode === 'PERMISSION_DENIED' ||
    msgUpper.includes('PERMISSION_DENIED') ||
    msgUpper.includes('API_KEY_SERVICE_BLOCKED') ||
    msgUpper.includes('API_KEY_HTTP_REFERRER_BLOCKED') ||
    msgUpper.includes('API_KEY_IP_ADDRESS_BLOCKED') ||
    msgUpper.includes('SERVICE_DISABLED') ||
    msgLower.includes('requests from referer') ||
    msgLower.includes('has not been used in project') ||
    msgLower.includes('billing') ||
    msgLower.includes('api key restricted') ||
    msgLower.includes('forbidden')
  ) {
    return {
      code: 'GEMINI_KEY_RESTRICTED',
      status: 502,
      message:
        'مفتاح Gemini مقيّد أو لا يملك صلاحية الوصول إلى Generative Language API (تحقق من قيود IP/Referrer وتفعيل الفوترة والخدمة في Google Cloud).',
      isTransient: false,
    };
  }

  // 3. Rate limit / quota
  if (
    rawStatus === 429 ||
    rawCode === 'RESOURCE_EXHAUSTED' ||
    msgLower.includes('resource_exhausted') ||
    msgLower.includes('quota') ||
    msgLower.includes('rate limit')
  ) {
    return {
      code: 'GEMINI_RATE_LIMITED',
      status: 429,
      message:
        'تم تجاوز حصة طلبات Gemini مؤقتاً (HTTP 429). يرجى الانتظار دقيقة ثم إعادة المحاولة.',
      isTransient: true,
    };
  }

  // 4. Model not found / unavailable
  if (
    rawStatus === 404 ||
    rawCode === 'NOT_FOUND' ||
    msgLower.includes('not_found') ||
    msgLower.includes('not found for api version') ||
    msgLower.includes('no longer available') ||
    msgLower.includes('is not found') ||
    msgLower.includes('does not exist') ||
    msgLower.includes('model not found')
  ) {
    return {
      code: 'GEMINI_MODEL_UNAVAILABLE',
      status: 502,
      message:
        'تعذر العثور على نموذج Gemini متاح للاستجابة حالياً رغم الاكتشاف التلقائي. تحقق من صلاحيات المفتاح أو احذف متغيرات نماذج البيئة القديمة.',
      isTransient: true,
    };
  }

  // 5. Timeout / deadline exceeded
  if (
    rawStatus === 504 ||
    rawStatus === 408 ||
    rawCode === 'DEADLINE_EXCEEDED' ||
    rawCode === 'ETIMEDOUT' ||
    err?.name === 'AbortError' ||
    msgLower.includes('timed out') ||
    msgLower.includes('timeout') ||
    msgLower.includes('deadline')
  ) {
    return {
      code: 'GEMINI_NETWORK_TIMEOUT',
      status: 504,
      message:
        'انتهت مهلة الاتصال بخدمة Gemini. تحقق من الشبكة أو جرّب تقليل عدد الصفحات في الدفعة الواحدة.',
      isTransient: true,
    };
  }

  // 6. Client validation / bad request
  if (rawStatus === 400 || rawCode === 'INVALID_ARGUMENT') {
    return {
      code: 'GEMINI_BAD_REQUEST',
      status: 502,
      message:
        'رفضت خدمة Gemini الطلب (HTTP 400). تحقق من صحة إعدادات النموذج وحجم/صيغة الملف أو النص المرسل.',
      isTransient: false,
    };
  }

  // 7. Generic upstream error
  return {
    code: 'GEMINI_UPSTREAM_ERROR',
    status: 502,
    message:
      'تعذر إتمام الاتصال بخدمة Gemini بسبب خطأ غير متوقع من المزوّد. راجع التفاصيل التقنية أدناه.',
    isTransient: true,
  };
}

export function getHttpStatusForGeminiErrorCode(code?: string): number {
  return getHttpStatusForAiErrorCode(code);
}

export class GeminiAutoDiscoveryError extends Error {
  public readonly code: GeminiClientErrorCode;
  public readonly status: number;
  public readonly detail: string;
  public readonly attemptedModels: GeminiAttemptDiagnostic[];
  public readonly isTransient: boolean;

  constructor(params: {
    code: GeminiClientErrorCode;
    status: number;
    message: string;
    detail: string;
    attemptedModels: GeminiAttemptDiagnostic[];
    isTransient?: boolean;
  }) {
    super(params.message);
    this.name = 'GeminiAutoDiscoveryError';
    this.code = params.code;
    this.status = params.status;
    this.detail = params.detail;
    this.attemptedModels = params.attemptedModels;
    this.isTransient = Boolean(params.isTransient);
  }

  toJSONPayload() {
    return {
      ok: false,
      code: this.code,
      error: this.message,
      detail: this.detail,
      attemptedModels: this.attemptedModels,
    };
  }
}

export function isGeminiApiKeyConfigured(): boolean {
  return resolveGeminiApiKey().key.length > 0;
}

export function getSharedGeminiClient(): GoogleGenAI {
  const { key } = resolveGeminiApiKey();
  if (!key) {
    throw new GeminiAutoDiscoveryError({
      code: 'GEMINI_API_KEY_MISSING',
      status: 503,
      message:
        'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في إعدادات البيئة (Vercel / Server Env).',
      detail: 'Neither GEMINI_API_KEY nor GOOGLE_API_KEY is configured in server environment.',
      attemptedModels: [],
      isTransient: false,
    });
  }
  if (!cachedAiInstance || cachedApiKey !== key) {
    cachedAiInstance = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = key;
    cachedWorkingModel = null;
    cachedDiscoveredModels = null;
    lastDiscoveryError = null;
  }
  return cachedAiInstance;
}

export function getCachedWorkingModel(): string | null {
  return cachedWorkingModel;
}

export function isInvalidKeyError(err: any): boolean {
  const classified = classifyGeminiError(err);
  return (
    classified.code === 'GEMINI_INVALID_API_KEY' ||
    classified.code === 'GEMINI_KEY_RESTRICTED'
  );
}

export function isModelNotFoundErr(err: any): boolean {
  return classifyGeminiError(err).code === 'GEMINI_MODEL_UNAVAILABLE';
}

export function isRateOrTransientErr(err: any): boolean {
  const status = extractGeminiErrorStatus(err);
  const code = String(extractGeminiErrorCode(err) || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code === 'RESOURCE_EXHAUSTED' ||
    code === 'UNAVAILABLE' ||
    code === 'DEADLINE_EXCEEDED' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('deadline') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function rankDiscoveredModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
  const major = verMatch ? Number(verMatch[1]) : 0;
  const minor = verMatch && verMatch[2] ? Number(verMatch[2]) : 0;
  const isFlash = lower.includes('flash');
  const isLite = lower.includes('lite');
  const isPreview = lower.includes('preview') || lower.includes('exp');

  // Newest stable flash > flash-lite > pro
  let score = major * 1000 + minor * 100;
  if (!isPreview) score += 40;
  if (isFlash && !isLite) score += 30;
  else if (isFlash && isLite) score += 20;
  else if (lower.includes('pro')) score += 10;
  return score;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err: any = new Error(`Request timed out after ${timeoutMs}ms`);
      err.status = 504;
      err.code = 'DEADLINE_EXCEEDED';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Discovers active Gemini models supporting `generateContent`.
 * Handles async-iterable Pager, `.page`, `.models`, and direct arrays.
 * Preserves upstream errors on failure rather than silently swallowing them.
 */
export async function discoverAvailableModels(
  ai?: GoogleGenAI,
  forceRefresh = false,
  timeoutMs = 8000
): Promise<string[]> {
  if (
    !forceRefresh &&
    cachedDiscoveredModels &&
    Date.now() - cachedDiscoveredModels.fetchedAt < DISCOVERY_TTL_MS
  ) {
    return [...cachedDiscoveredModels.models];
  }

  const client = ai || getSharedGeminiClient();
  const collected: string[] = [];

  if (typeof (client as any)?.models?.list !== 'function') {
    lastDiscoveryError = {
      code: 'GEMINI_UPSTREAM_ERROR',
      status: null,
      message: 'models.list() is not available on client instance.',
      detail: 'models.list() missing',
      at: Date.now(),
    };
    return cachedDiscoveredModels ? [...cachedDiscoveredModels.models] : [];
  }

  try {
    const pager: any = await withTimeout(client.models.list(), timeoutMs);
    const processEntry = (m: any) => {
      const id = normalizeModelId(m?.name || m?.id || '');
      if (!id || !/gemini/i.test(id)) return;
      if (EXCLUDED_MODEL_RE.test(id) || isRetiredModelId(id)) return;
      const methods: string[] = Array.isArray(m?.supportedGenerationMethods)
        ? m.supportedGenerationMethods
        : Array.isArray(m?.supportedActions)
        ? m.supportedActions
        : [];
      if (
        methods.length > 0 &&
        !methods.some((act) => /generatecontent/i.test(String(act)))
      ) {
        return;
      }
      collected.push(id);
    };

    if (Array.isArray(pager)) {
      pager.forEach(processEntry);
    } else if (pager && typeof pager[Symbol.asyncIterator] === 'function') {
      let guard = 0;
      for await (const item of pager) {
        processEntry(item);
        if (++guard >= 150) break;
      }
    } else if (Array.isArray(pager?.page)) {
      pager.page.forEach(processEntry);
    } else if (Array.isArray(pager?.models)) {
      pager.models.forEach(processEntry);
    }

    lastDiscoveryError = null;
  } catch (err: any) {
    const classified = classifyGeminiError(err);
    const safeMsg = sanitizeGeminiErrorMessage(err?.message || err);
    lastDiscoveryError = {
      code: classified.code,
      status: extractGeminiErrorStatus(err),
      message: classified.message,
      detail: safeMsg,
      at: Date.now(),
    };

    if (
      classified.code === 'GEMINI_INVALID_API_KEY' ||
      classified.code === 'GEMINI_KEY_RESTRICTED'
    ) {
      throw new GeminiAutoDiscoveryError({
        code: classified.code,
        status: classified.status,
        message: classified.message,
        detail: `models.list(): ${extractGeminiErrorStatus(err) ?? 'AUTH_ERROR'} (${safeMsg})`,
        attemptedModels: [],
        isTransient: false,
      });
    }

    console.warn('[GeminiAutoDiscovery] models.list() failed:', safeMsg);
    return cachedDiscoveredModels ? [...cachedDiscoveredModels.models] : [];
  }

  const unique = Array.from(new Set(collected)).sort(
    (a, b) => rankDiscoveredModel(b) - rankDiscoveredModel(a)
  );
  cachedDiscoveredModels = { models: unique, fetchedAt: Date.now() };
  return unique;
}

/** Backward-compatible alias for `discoverAvailableModels`. */
export const discoverAvailableGeminiModels = discoverAvailableModels;

function getEnvOverrideModels(): string[] {
  const candidates = [
    process.env.GEMINI_VISION_MODEL,
    process.env.PRIMARY_GEMINI_MODEL,
    process.env.GEMINI_PRIMARY_MODEL,
    process.env.GEMINI_MODEL,
  ];
  const out: string[] = [];
  for (const c of candidates) {
    const norm = normalizeModelId(c);
    if (norm) out.push(norm);
  }
  return out;
}

export function buildCandidateModelChain(
  preferredModels?: string | string[],
  discoveredModels?: string[]
): string[] {
  const allowLegacy =
    String(process.env.GEMINI_ALLOW_LEGACY_MODELS || '').toLowerCase() === 'true';

  const rawList: Array<string | null | undefined> = [];
  if (Array.isArray(preferredModels)) {
    rawList.push(...preferredModels);
  } else if (preferredModels) {
    rawList.push(preferredModels);
  }

  // Priority: (1) env override, (2) cachedWorkingModel, (3) live discovered models
  rawList.push(...getEnvOverrideModels());
  rawList.push(cachedWorkingModel);

  const liveModels =
    discoveredModels !== undefined
      ? discoveredModels
      : cachedDiscoveredModels?.models || [];
  rawList.push(...liveModels);

  // (4) Safe fallback only if live discovery returned empty / transient error
  if (liveModels.length === 0) {
    rawList.push(...SAFE_DISCOVERY_FALLBACK_MODELS);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawList) {
    const id = normalizeModelId(raw);
    if (!id) continue;
    if (!allowLegacy && isRetiredModelId(id)) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }

  return out.length > 0 ? out : [...SAFE_DISCOVERY_FALLBACK_MODELS];
}

function stripUnsupportedThinkingConfig(
  config: Record<string, any> | undefined,
  stripAllThinking: boolean
): Record<string, any> | undefined {
  if (!config || typeof config !== 'object') return config;
  const next = { ...config };
  const isStructuredJson =
    next.responseMimeType === 'application/json' || Boolean(next.responseSchema);

  if (stripAllThinking || isStructuredJson) {
    delete next.thinkingConfig;
    delete next.thinkingBudget;
    return next;
  }

  if (next.thinkingConfig && typeof next.thinkingConfig === 'object') {
    const tc = { ...next.thinkingConfig };
    if ('thinkingBudget' in tc) delete tc.thinkingBudget;
    if (Object.keys(tc).length === 0) delete next.thinkingConfig;
    else next.thinkingConfig = tc;
  }
  return next;
}

function buildExhaustedError(
  attempted: GeminiAttemptDiagnostic[],
  lastError: any
): GeminiAutoDiscoveryError {
  const detailParts = attempted.map(
    (a) => `${a.model}: ${a.status ?? a.code ?? 'ERR'} (${a.message.slice(0, 120)})`
  );
  if (detailParts.length === 0 && lastDiscoveryError) {
    detailParts.push(
      `models.list(): ${lastDiscoveryError.status ?? lastDiscoveryError.code} (${lastDiscoveryError.detail})`
    );
  }
  const detail =
    detailParts.join(' | ') || sanitizeGeminiErrorMessage(lastError?.message || lastError);

  const allRateLimited =
    attempted.length > 0 &&
    attempted.every((a) => a.status === 429 || a.code === 'RESOURCE_EXHAUSTED');

  if (allRateLimited) {
    return new GeminiAutoDiscoveryError({
      code: 'GEMINI_RATE_LIMITED',
      status: 429,
      message:
        'تم تجاوز حصة طلبات Gemini على جميع النماذج المتاحة مؤقتاً. يرجى الانتظار دقيقة ثم إعادة المحاولة.',
      detail,
      attemptedModels: attempted,
      isTransient: true,
    });
  }

  const allTimeout =
    attempted.length > 0 &&
    attempted.every((a) => a.status === 504 || a.code === 'DEADLINE_EXCEEDED');

  if (allTimeout) {
    return new GeminiAutoDiscoveryError({
      code: 'GEMINI_NETWORK_TIMEOUT',
      status: 504,
      message:
        'انتهت مهلة الاتصال بجميع نماذج Gemini المتاحة. جرّب تقليل عدد الصفحات في الدفعة الواحدة.',
      detail,
      attemptedModels: attempted,
      isTransient: true,
    });
  }

  const allUnavailable =
    attempted.length > 0 &&
    attempted.every(
      (a) =>
        a.status === 404 ||
        a.code === 'NOT_FOUND' ||
        a.code === 'GEMINI_MODEL_UNAVAILABLE'
    );

  if (allUnavailable) {
    return new GeminiAutoDiscoveryError({
      code: 'GEMINI_MODEL_UNAVAILABLE',
      status: 502,
      message:
        'تعذر العثور على نموذج Gemini متاح للاستجابة حالياً رغم الاكتشاف التلقائي. تحقق من صلاحيات GEMINI_API_KEY أو احذف متغيرات نماذج البيئة القديمة.',
      detail,
      attemptedModels: attempted,
      isTransient: true,
    });
  }

  const classified = classifyGeminiError(lastError);
  return new GeminiAutoDiscoveryError({
    code: classified.code,
    status: classified.status,
    message: classified.message,
    detail,
    attemptedModels: attempted,
    isTransient: classified.isTransient,
  });
}

export interface AutoDiscoveryCallOptions {
  ai?: GoogleGenAI;
  preferredModels?: string | string[];
  timeoutMs?: number;
  perModelTimeoutMs?: Record<string, number>;
  contextLabel?: string;
  stripThinking?: boolean;
  /** Optional overall wall-clock deadline across all retries/fallbacks. */
  deadlineAtMs?: number;
  /** Skip pre-flight discovery (used when caller already refreshed discovery). */
  skipInitialDiscovery?: boolean;
  /** Force Gemini path (used internally by aiClient.ts when AI_PROVIDER=gemini). */
  forceGemini?: boolean;
  /** Prefer fast model (`GROQ_FAST_MODEL`) when executing on Groq. */
  fast?: boolean;
}

export interface AutoDiscoveryCallResult<T = any> {
  response: T;
  modelUsed: string;
  attemptedModels: GeminiAttemptDiagnostic[];
}

/**
 * Resilient AI runner that routes transparently to Groq (primary default via `aiClient.ts`)
 * or live auto-discovered Gemini models when Gemini is selected/injected.
 */
export async function generateContentWithAutoDiscovery(
  paramsBuilder: (model: string) => Record<string, any>,
  options?: AutoDiscoveryCallOptions
): Promise<AutoDiscoveryCallResult<any>> {
  const label = options?.contextLabel || 'GeminiAuto';

  if (!options?.forceGemini && !options?.ai) {
    const activeProvider = resolveAiProviderOrNull();
    const explicitProvider = stripEnvQuotes(process.env.AI_PROVIDER).toLowerCase();
    if (activeProvider === 'groq' || explicitProvider === 'groq') {
      try {
        const rawParams = paramsBuilder('groq');
        return await executeGeminiRequestOnGroq(rawParams, {
          timeoutMs: options?.timeoutMs,
          deadlineAtMs: options?.deadlineAtMs,
          fast: options?.fast,
        });
      } catch (err: any) {
        if (err instanceof AiClientError) {
          recordPlatformIncident({
            code: err.code,
            route: label,
            status: err.status,
            message: err.message,
            detail: err.detail,
          });
        }
        throw err;
      }
    }
  }

  const ai = options?.ai || getSharedGeminiClient();
  const attempted: GeminiAttemptDiagnostic[] = [];
  const triedKeys = new Set<string>();
  let discoveredOnce = Boolean(options?.skipInitialDiscovery);
  let discoveredModels: string[] = cachedDiscoveredModels?.models || [];

  const getRemainingMs = (fallbackMs: number): number => {
    if (!options?.deadlineAtMs) return fallbackMs;
    const rem = options.deadlineAtMs - Date.now();
    return Math.max(0, Math.min(fallbackMs, rem));
  };

  if (
    !options?.skipInitialDiscovery &&
    (!cachedDiscoveredModels || Date.now() - cachedDiscoveredModels.fetchedAt >= DISCOVERY_TTL_MS) &&
    !options?.preferredModels
  ) {
    discoveredOnce = true;
    const discBudget = getRemainingMs(6000);
    if (discBudget > 0) {
      discoveredModels = await discoverAvailableModels(ai, false, discBudget);
    }
  }

  const queue = [...buildCandidateModelChain(options?.preferredModels, discoveredModels)];
  let lastError: any = null;

  while (queue.length > 0) {
    if (options?.deadlineAtMs && Date.now() >= options.deadlineAtMs) {
      const timeoutErr: any = new Error('Overall Gemini request deadline exceeded');
      timeoutErr.status = 504;
      timeoutErr.code = 'DEADLINE_EXCEEDED';
      lastError = timeoutErr;
      break;
    }

    const model = queue.shift()!;
    const key = model.toLowerCase();
    if (triedKeys.has(key)) continue;
    triedKeys.add(key);

    const perModelDefault =
      options?.perModelTimeoutMs?.[model] ?? options?.timeoutMs ?? 60000;
    const timeoutMs = getRemainingMs(perModelDefault);
    if (timeoutMs <= 0) {
      const timeoutErr: any = new Error('Overall Gemini request deadline exceeded');
      timeoutErr.status = 504;
      timeoutErr.code = 'DEADLINE_EXCEEDED';
      lastError = timeoutErr;
      break;
    }

    const rawParams = paramsBuilder(model);
    let cleanedConfig = stripUnsupportedThinkingConfig(
      rawParams.config,
      Boolean(options?.stripThinking)
    );
    let allowNoThinkingRetry = Boolean(cleanedConfig?.thinkingConfig);
    let allowStripOptionalRetry = Boolean(
      cleanedConfig?.responseSchema || cleanedConfig?.responseMimeType
    );

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            ...rawParams,
            model,
            ...(cleanedConfig ? { config: cleanedConfig } : {}),
          } as any),
          getRemainingMs(timeoutMs)
        );
        cachedWorkingModel = model;
        return { response, modelUsed: model, attemptedModels: attempted };
      } catch (err: any) {
        lastError = err;
        const status = extractGeminiErrorStatus(err);
        const code = extractGeminiErrorCode(err);
        const safeMsg = sanitizeGeminiErrorMessage(err?.message || err);
        const msgLower = safeMsg.toLowerCase();
        const classified = classifyGeminiError(err);

        // Fail fast on genuine invalid or restricted API key
        if (
          classified.code === 'GEMINI_INVALID_API_KEY' ||
          classified.code === 'GEMINI_KEY_RESTRICTED'
        ) {
          const diag: GeminiAttemptDiagnostic = {
            model,
            status,
            code: classified.code,
            message: safeMsg,
          };
          attempted.push(diag);
          console.error(`[${label}] Key/auth error:`, diag);
          recordPlatformIncident({
            code: classified.code,
            route: label,
            status: classified.status,
            modelUsed: model,
            message: classified.message,
            detail: safeMsg,
          });
          throw new GeminiAutoDiscoveryError({
            code: classified.code,
            status: classified.status,
            message: classified.message,
            detail: `${model}: ${status ?? classified.code} (${safeMsg})`,
            attemptedModels: attempted,
            isTransient: false,
          });
        }

        // Retry once without thinkingConfig if model rejects thinking fields
        if (
          attempt === 0 &&
          allowNoThinkingRetry &&
          status === 400 &&
          (msgLower.includes('thinking') ||
            msgLower.includes('thinkinglevel') ||
            msgLower.includes('thinkingbudget'))
        ) {
          allowNoThinkingRetry = false;
          const c = { ...(cleanedConfig || {}) };
          delete c.thinkingConfig;
          delete c.thinkingBudget;
          cleanedConfig = c;
          continue;
        }

        // Retry once stripping unsupported optional schema fields if rejected with HTTP 400
        if (
          attempt === 0 &&
          allowStripOptionalRetry &&
          status === 400 &&
          (msgLower.includes('unknown name') ||
            msgLower.includes('invalid json payload') ||
            msgLower.includes('additionalproperties'))
        ) {
          allowStripOptionalRetry = false;
          const c = { ...(cleanedConfig || {}) };
          delete c.thinkingConfig;
          delete c.thinkingBudget;
          cleanedConfig = c;
          continue;
        }

        const diag: GeminiAttemptDiagnostic = { model, status, code, message: safeMsg };
        attempted.push(diag);
        console.warn(`[${label}] Model failed:`, diag);

        // On 404 / NOT_FOUND, force-refresh live discovery once and prepend unseen live models
        if (classified.code === 'GEMINI_MODEL_UNAVAILABLE') {
          if (cachedWorkingModel && cachedWorkingModel.toLowerCase() === key) {
            cachedWorkingModel = null;
          }
          if (!discoveredOnce) {
            discoveredOnce = true;
            const discBudget = getRemainingMs(5000);
            if (discBudget > 0) {
              const discovered = await discoverAvailableModels(ai, true, discBudget);
              const unseen = discovered.filter((dModel) => !triedKeys.has(dModel.toLowerCase()));
              if (unseen.length > 0) {
                queue.unshift(...unseen);
              }
            }
          }
          break;
        }

        // On 429 / transient / timeout, continue to next model
        if (isRateOrTransientErr(err)) {
          break;
        }

        // Non-retryable 400 validation error
        if (status && status >= 400 && status < 500) {
          throw new GeminiAutoDiscoveryError({
            code: classified.code,
            status: classified.status,
            message: classified.message,
            detail: `${model}: ${status} (${safeMsg})`,
            attemptedModels: attempted,
            isTransient: false,
          });
        }

        break;
      }
    }
  }

  const exhaustedErr = buildExhaustedError(attempted, lastError);
  recordPlatformIncident({
    code: exhaustedErr.code,
    route: label,
    status: exhaustedErr.status,
    message: exhaustedErr.message,
    detail: exhaustedErr.detail,
  });
  throw exhaustedErr;
}

/**
 * Live diagnostic health probe for `/api/admin/hybrid-ingestion/health`.
 * Strictly enforces a <= 10s budget, never leaks secrets, and never masks errors.
 */
export async function probeGeminiHealth(options?: {
  ai?: GoogleGenAI;
  timeoutBudgetMs?: number;
}): Promise<GeminiHealthResponse> {
  const checkedAt = new Date().toISOString();
  const resolved = resolveGeminiApiKey();

  if (!resolved.key && !options?.ai) {
    return {
      ok: false,
      activeModel: null,
      availableModels: [],
      keyConfigured: false,
      keySource: null,
      errorCode: 'GEMINI_API_KEY_MISSING',
      error:
        'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في إعدادات البيئة (Vercel / Server Env).',
      detail: 'Neither GEMINI_API_KEY nor GOOGLE_API_KEY is configured in server environment.',
      attemptedModels: [],
      checkedAt,
    };
  }

  const budgetMs = Math.min(options?.timeoutBudgetMs ?? HEALTH_PROBE_BUDGET_MS, 9800);
  const deadlineAtMs = Date.now() + budgetMs;
  let availableModels: string[] = [];

  try {
    const ai = options?.ai || getSharedGeminiClient();
    const discTimeout = Math.max(1500, Math.min(5000, deadlineAtMs - Date.now() - 2000));
    availableModels = await discoverAvailableModels(ai, true, discTimeout);

    const candidateList = buildCandidateModelChain(
      undefined,
      availableModels.slice(0, 3)
    ).slice(0, 4);

    const { modelUsed, attemptedModels } = await generateContentWithAutoDiscovery(
      () => ({
        contents: 'ping',
        config: {
          maxOutputTokens: 4,
        },
      }),
      {
        ai,
        preferredModels: candidateList,
        timeoutMs: Math.max(1500, deadlineAtMs - Date.now()),
        deadlineAtMs,
        stripThinking: true,
        skipInitialDiscovery: true,
        contextLabel: 'GeminiHealthProbe',
      }
    );

    return {
      ok: true,
      activeModel: modelUsed,
      availableModels: availableModels.slice(0, 12),
      keyConfigured: options?.ai ? true : Boolean(resolved.key),
      keySource: resolved.source,
      attemptedModels,
      checkedAt,
    };
  } catch (err: any) {
    const classified = classifyGeminiError(err);
    const attempted =
      err instanceof GeminiAutoDiscoveryError ? err.attemptedModels : [];
    const safeDetail =
      err instanceof GeminiAutoDiscoveryError
        ? err.detail
        : sanitizeGeminiErrorMessage(err?.message || err);
    const discErr = getLastDiscoveryError();
    const combinedDetail =
      discErr && !safeDetail.includes(discErr.detail)
        ? `${safeDetail} | discovery: ${discErr.code} (${discErr.detail})`
        : safeDetail;

    return {
      ok: false,
      activeModel: null,
      availableModels: (availableModels.length > 0
        ? availableModels
        : getCachedDiscoveredModels()
      ).slice(0, 12),
      keyConfigured: options?.ai ? true : Boolean(resolved.key),
      keySource: resolved.source,
      errorCode: classified.code,
      error: classified.message,
      detail: combinedDetail,
      attemptedModels: attempted,
      checkedAt,
    };
  }
}
