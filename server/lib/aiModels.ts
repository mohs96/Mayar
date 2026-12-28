import type { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_GEMINI_EMBEDDING_MODEL as CLIENT_EMBEDDING_MODEL,
  DEFAULT_GEMINI_LITE_MODEL as CLIENT_LITE_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL as CLIENT_PRIMARY_MODEL,
  DEFAULT_GEMINI_SECONDARY_MODEL as CLIENT_SECONDARY_MODEL,
  DEFAULT_GEMINI_TRANSCRIBE_MODEL as CLIENT_TRANSCRIBE_MODEL,
  DEFAULT_GEMINI_TTS_MODEL as CLIENT_TTS_MODEL,
  GeminiAutoDiscoveryError,
  generateContentWithAutoDiscovery,
} from './geminiClient';

/**
 * Single source of truth for all Gemini model IDs and resilient multi-model
 * fallback execution across Miyar server endpoints.
 */

export const DEFAULT_GEMINI_PRIMARY_MODEL = CLIENT_PRIMARY_MODEL;
export const DEFAULT_GEMINI_SECONDARY_MODEL = CLIENT_SECONDARY_MODEL;
export const DEFAULT_GEMINI_LITE_MODEL = CLIENT_LITE_MODEL;
export const DEFAULT_GEMINI_TTS_MODEL = CLIENT_TTS_MODEL;
export const DEFAULT_GEMINI_TRANSCRIBE_MODEL = CLIENT_TRANSCRIBE_MODEL;
export const DEFAULT_GEMINI_EMBEDDING_MODEL = CLIENT_EMBEDDING_MODEL;

export const DEFAULT_GEMINI_MODEL_CHAIN: readonly string[] = [
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_SECONDARY_MODEL,
  DEFAULT_GEMINI_LITE_MODEL,
] as const;

const RETIRED_OR_BROKEN_MODEL_RE =
  /^(?:gemini-1\.5(?:-|$)|gemini-2\.0(?:-|$)|gemini-2\.5-flash$|gemini-2\.5-pro$|gemini-2\.5-flash-preview-tts$|gemini-3-pro-preview$|gemini-3\.5-flash$)/i;

export interface AttemptedModelDiagnostic {
  model: string;
  status: number | null;
  code?: string;
  message: string;
}

export type GeminiChainErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_INVALID_API_KEY'
  | 'GEMINI_QUOTA_EXCEEDED'
  | 'GEMINI_MODEL_NOT_FOUND'
  | 'GEMINI_BAD_REQUEST'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_UNAVAILABLE';

export function sanitizeUpstreamErrorMessage(raw: unknown, maxLen = 220): string {
  let msg = String(raw || '').trim();
  // Strip anything resembling API keys or bearer tokens
  msg = msg.replace(/AIza[0-9A-Za-z\-_]{15,}/g, '[REDACTED_KEY]');
  msg = msg.replace(/key=[0-9A-Za-z\-_]{10,}/gi, 'key=[REDACTED]');
  msg = msg.replace(/Bearer\s+[0-9A-Za-z\-_.]{12,}/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/\s+/g, ' ').trim();
  if (msg.length > maxLen) {
    msg = `${msg.slice(0, maxLen)}...`;
  }
  return msg;
}

export function extractErrorStatus(err: any): number | null {
  const candidates = [err?.status, err?.statusCode, err?.code, err?.error?.code];
  for (const val of candidates) {
    const n = Number(val);
    if (Number.isInteger(n) && n >= 100 && n <= 599) {
      return n;
    }
  }
  const msg = String(err?.message || '');
  const match = msg.match(/\b(400|401|403|404|408|409|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

export function extractErrorCode(err: any): string | undefined {
  const raw = err?.error?.status || err?.code || err?.error?.code;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toUpperCase().slice(0, 64);
  return undefined;
}

export class GeminiChainError extends Error {
  public readonly code: GeminiChainErrorCode;
  public readonly status: number;
  public readonly detail: string;
  public readonly attemptedModels: AttemptedModelDiagnostic[];
  public readonly isTransient: boolean;

  constructor(params: {
    code: GeminiChainErrorCode;
    status: number;
    message: string;
    detail: string;
    attemptedModels: AttemptedModelDiagnostic[];
    isTransient?: boolean;
  }) {
    super(params.message);
    this.name = 'GeminiChainError';
    this.code = params.code;
    this.status = params.status;
    this.detail = params.detail;
    this.attemptedModels = params.attemptedModels;
    this.isTransient = Boolean(params.isTransient);
  }

  toJSONPayload() {
    return {
      code: this.code,
      error: this.message,
      detail: this.detail,
      attemptedModels: this.attemptedModels,
    };
  }
}

export function normalizeGeminiModelId(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  let id = raw.trim();
  if (!id) return '';
  id = id.replace(/^models\//i, '').trim();
  return id;
}

export function isRetiredGeminiModel(modelId: string): boolean {
  const normalized = normalizeGeminiModelId(modelId);
  if (!normalized) return true;
  return RETIRED_OR_BROKEN_MODEL_RE.test(normalized);
}

/**
 * Builds a deduplicated, ordered candidate list of Gemini models.
 * Known retired/broken model IDs are filtered out unless GEMINI_ALLOW_LEGACY_MODELS=true.
 * Active defaults ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']
 * are ALWAYS appended as guaranteed fallbacks.
 */
export function getGeminiModelChain(preferredEnvModel?: string | string[]): string[] {
  const allowLegacy = String(process.env.GEMINI_ALLOW_LEGACY_MODELS || '').toLowerCase() === 'true';

  const rawCandidates: Array<string | undefined> = [];
  if (Array.isArray(preferredEnvModel)) {
    rawCandidates.push(...preferredEnvModel);
  } else if (preferredEnvModel) {
    rawCandidates.push(preferredEnvModel);
  }

  rawCandidates.push(
    process.env.GEMINI_PRIMARY_MODEL,
    process.env.GEMINI_MODEL,
    process.env.GEMINI_SECONDARY_MODEL,
    process.env.GEMINI_FALLBACK_MODEL,
    ...DEFAULT_GEMINI_MODEL_CHAIN
  );

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawCandidates) {
    const normalized = normalizeGeminiModelId(raw);
    if (!normalized) continue;
    if (!allowLegacy && isRetiredGeminiModel(normalized)) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }

  return result.length > 0 ? result : [...DEFAULT_GEMINI_MODEL_CHAIN];
}

export function isInvalidApiKeyError(err: any): boolean {
  const status = extractErrorStatus(err);
  const msg = String(err?.message || '').toUpperCase();
  const code = String(extractErrorCode(err) || '').toUpperCase();

  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API KEY NOT VALID') ||
    msg.includes('INVALID API KEY') ||
    msg.includes('API_KEY_EXPIRED') ||
    msg.includes('API KEY EXPIRED') ||
    code === 'API_KEY_INVALID'
  ) {
    return true;
  }

  if (
    (status === 401 || status === 403) &&
    (msg.includes('PERMISSION_DENIED') ||
      msg.includes('UNAUTHENTICATED') ||
      msg.includes('CREDENTIALS') ||
      msg.includes('API_KEY') ||
      msg.includes('API KEY') ||
      code === 'PERMISSION_DENIED' ||
      code === 'UNAUTHENTICATED')
  ) {
    return true;
  }

  return false;
}

export function isModelNotFoundError(err: any): boolean {
  const status = extractErrorStatus(err);
  const msg = String(err?.message || '').toLowerCase();
  const code = String(extractErrorCode(err) || '').toUpperCase();
  return (
    status === 404 ||
    code === 'NOT_FOUND' ||
    msg.includes('not_found') ||
    msg.includes('not found for api version') ||
    msg.includes('no longer available') ||
    msg.includes('is not found') ||
    msg.includes('does not exist') ||
    msg.includes('model not found')
  );
}

export function isQuotaOrTransientError(err: any): boolean {
  const status = extractErrorStatus(err);
  const msg = String(err?.message || '').toLowerCase();
  const code = String(extractErrorCode(err) || '').toUpperCase();
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code === 'RESOURCE_EXHAUSTED' ||
    code === 'UNAVAILABLE' ||
    code === 'DEADLINE_EXCEEDED' ||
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

function sanitizeThinkingConfig(config: Record<string, any> | undefined): Record<string, any> | undefined {
  if (!config || typeof config !== 'object') return config;
  if (!config.thinkingConfig || typeof config.thinkingConfig !== 'object') return config;
  const cleanedThinking = { ...config.thinkingConfig };
  // Never send deprecated thinkingBudget to Gemini 3.x models (prevents HTTP 400)
  if ('thinkingBudget' in cleanedThinking) {
    delete cleanedThinking.thinkingBudget;
  }
  const nextConfig = { ...config };
  if (Object.keys(cleanedThinking).length === 0) {
    delete nextConfig.thinkingConfig;
  } else {
    nextConfig.thinkingConfig = cleanedThinking;
  }
  return nextConfig;
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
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

function buildFinalChainError(
  attemptedModels: AttemptedModelDiagnostic[],
  lastError: any
): GeminiChainError {
  const summaryParts = attemptedModels.map((a) => {
    const statusLabel = a.status ?? a.code ?? 'ERR';
    return `${a.model}: ${statusLabel}${a.message ? ` (${a.message.slice(0, 90)})` : ''}`;
  });
  const detail = summaryParts.join(' | ') || sanitizeUpstreamErrorMessage(lastError?.message);

  const all404 =
    attemptedModels.length > 0 &&
    attemptedModels.every((a) => a.status === 404 || a.code === 'NOT_FOUND');
  const any429 = attemptedModels.some((a) => a.status === 429 || a.code === 'RESOURCE_EXHAUSTED');
  const any504 = attemptedModels.some((a) => a.status === 504 || a.code === 'DEADLINE_EXCEEDED');

  if (all404) {
    return new GeminiChainError({
      code: 'GEMINI_MODEL_NOT_FOUND',
      status: 404,
      message:
        'تعذر العثور على أي نموذج Gemini متاح ضمن السلسلة المعتمدة (HTTP 404). تحقق من صلاحيات المفتاح أو متغيرات نماذج البيئة.',
      detail,
      attemptedModels,
      isTransient: false,
    });
  }

  if (any429) {
    return new GeminiChainError({
      code: 'GEMINI_QUOTA_EXCEEDED',
      status: 429,
      message:
        'تم تجاوز حصة طلبات Gemini مؤقتاً (HTTP 429). يرجى الانتظار قليلاً أو ترقية حصة مفتاح API.',
      detail,
      attemptedModels,
      isTransient: true,
    });
  }

  if (any504) {
    return new GeminiChainError({
      code: 'GEMINI_TIMEOUT',
      status: 504,
      message: 'انتهت مهلة الاتصال بجميع نماذج Gemini الاحتياطية (HTTP 504). يرجى المحاولة مرة أخرى.',
      detail,
      attemptedModels,
      isTransient: true,
    });
  }

  const lastStatus = extractErrorStatus(lastError);
  if (lastStatus && lastStatus >= 400 && lastStatus < 500) {
    return new GeminiChainError({
      code: 'GEMINI_BAD_REQUEST',
      status: lastStatus,
      message: `رفضت خدمة Gemini الطلب (HTTP ${lastStatus}). يرجى مراجعة حجم أو صيغة المدخلات.`,
      detail,
      attemptedModels,
      isTransient: false,
    });
  }

  return new GeminiChainError({
    code: 'GEMINI_UNAVAILABLE',
    status: lastStatus && lastStatus >= 500 ? lastStatus : 503,
    message: 'تعذر إتمام الطلب عبر جميع نماذج Gemini المتاحة حالياً. يرجى المحاولة بعد قليل.',
    detail,
    attemptedModels,
    isTransient: true,
  });
}

export interface GenerateContentFallbackOptions {
  preferredModels?: string | string[];
  timeoutMs?: number;
  perModelTimeoutMs?: Record<string, number>;
  contextLabel?: string;
}

export interface GenerateContentFallbackResult<T = any> {
  response: T;
  modelUsed: string;
  attemptedModels: AttemptedModelDiagnostic[];
}

/**
 * Executes `ai.models.generateContent` across the deduplicated Gemini 3.x fallback chain.
 * - Immediately fails with GEMINI_INVALID_API_KEY on genuine 401/403 API key errors.
 * - Automatically strips deprecated `thinkingBudget` and retries once without `thinkingConfig`
 *   if a model returns HTTP 400 mentioning `thinking`.
 * - Falls back automatically on 404 / NOT_FOUND / 429 / 503 / 504 / unavailable errors.
 * - Never swallows upstream errors: throws `GeminiChainError` with `attemptedModels` & `detail`.
 */
export async function generateContentWithFallback(
  ai: GoogleGenAI,
  paramsBuilder: (model: string) => Record<string, any>,
  options?: GenerateContentFallbackOptions
): Promise<GenerateContentFallbackResult<any>> {
  try {
    const preferred =
      options?.preferredModels !== undefined
        ? options.preferredModels
        : getGeminiModelChain();
    return await generateContentWithAutoDiscovery(paramsBuilder, {
      ai,
      preferredModels: preferred,
      timeoutMs: options?.timeoutMs,
      perModelTimeoutMs: options?.perModelTimeoutMs,
      contextLabel: options?.contextLabel || 'GeminiCall',
    });
  } catch (err: any) {
    if (err instanceof GeminiAutoDiscoveryError) {
      const codeMap: Record<string, GeminiChainErrorCode> = {
        GEMINI_NOT_CONFIGURED: 'GEMINI_NOT_CONFIGURED',
        GEMINI_INVALID_API_KEY: 'GEMINI_INVALID_API_KEY',
        GEMINI_RATE_LIMITED: 'GEMINI_QUOTA_EXCEEDED',
        GEMINI_MODEL_UNAVAILABLE:
          err.attemptedModels.length > 0 &&
          err.attemptedModels.every((a) => a.status === 404 || a.code === 'NOT_FOUND')
            ? 'GEMINI_MODEL_NOT_FOUND'
            : 'GEMINI_UNAVAILABLE',
        GEMINI_BAD_REQUEST: 'GEMINI_BAD_REQUEST',
        GEMINI_TIMEOUT: 'GEMINI_TIMEOUT',
      };
      throw new GeminiChainError({
        code: codeMap[err.code] || 'GEMINI_UNAVAILABLE',
        status: err.status,
        message: err.message,
        detail: err.detail,
        attemptedModels: err.attemptedModels,
        isTransient: err.isTransient,
      });
    }
    throw err;
  }
}

/**
 * Generic runner for non-generateContent calls (e.g., streaming or custom SDK calls)
 * sharing the exact same model chain, invalid-key fast-fail, and diagnostic reporting.
 */
export async function runWithModelFallback<T>(
  operation: (model: string) => Promise<T>,
  options?: {
    preferredModels?: string | string[];
    contextLabel?: string;
  }
): Promise<{ result: T; modelUsed: string; attemptedModels: AttemptedModelDiagnostic[] }> {
  const chain = getGeminiModelChain(options?.preferredModels);
  const attemptedModels: AttemptedModelDiagnostic[] = [];
  const label = options?.contextLabel || 'GeminiOperation';
  let lastError: any = null;

  for (let i = 0; i < chain.length; i++) {
    const model = chain[i];
    try {
      const result = await operation(model);
      return { result, modelUsed: model, attemptedModels };
    } catch (err: any) {
      lastError = err;
      const status = extractErrorStatus(err);
      const code = extractErrorCode(err);
      const safeMsg = sanitizeUpstreamErrorMessage(err?.message || err);

      if (isInvalidApiKeyError(err)) {
        const diag: AttemptedModelDiagnostic = { model, status, code, message: safeMsg };
        attemptedModels.push(diag);
        console.error(`[${label}] Invalid Gemini API key:`, diag);
        throw new GeminiChainError({
          code: 'GEMINI_INVALID_API_KEY',
          status: status === 403 ? 403 : 401,
          message:
            'مفتاح GEMINI_API_KEY غير صالح أو لا يملك صلاحية الوصول إلى Gemini API. تحقق من إعدادات المفتاح على الخادم.',
          detail: `${model}: ${status ?? 'AUTH_ERROR'} (${safeMsg})`,
          attemptedModels,
          isTransient: false,
        });
      }

      const diag: AttemptedModelDiagnostic = { model, status, code, message: safeMsg };
      attemptedModels.push(diag);
      console.warn(`[${label}] Model attempt failed:`, diag);

      const canFallback =
        i < chain.length - 1 && (isModelNotFoundError(err) || isQuotaOrTransientError(err));
      if (!canFallback) {
        if (status && status >= 400 && status < 500 && !isModelNotFoundError(err) && status !== 429) {
          throw new GeminiChainError({
            code: 'GEMINI_BAD_REQUEST',
            status,
            message: `رفضت خدمة Gemini الطلب (HTTP ${status}).`,
            detail: `${model}: ${status} (${safeMsg})`,
            attemptedModels,
            isTransient: false,
          });
        }
        break;
      }
    }
  }

  throw buildFinalChainError(attemptedModels, lastError);
}
