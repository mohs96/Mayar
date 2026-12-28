import { GoogleGenAI } from '@google/genai';
import type {
  GeminiAttemptDiagnostic,
  GeminiHealthResponse,
} from '../../shared/smartCurriculumTypes';
import { recordPlatformIncident } from './errorTelemetry';

/**
 * Single-source-of-truth self-healing Gemini Client for ALL Miyar server endpoints.
 * Features:
 * - Normalizes model IDs (strips whitespace and leading `models/`)
 * - Candidate priority: explicit preferred/env override -> cachedWorkingModel -> active default chain
 * - Automatic `ai.models.list()` discovery (cached 15 min) on HTTP 404 / NOT_FOUND
 * - Fast-fail on genuine 401/403 API key errors (`GEMINI_INVALID_API_KEY`)
 * - Multi-model fallback on 404 / 429 / 503 / 504 / transient errors
 * - Strips deprecated `thinkingBudget` / unsupported `thinkingConfig` on structured JSON calls
 * - Redacts API keys & secrets from all error messages
 */

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-3.8-flash';
export const DEFAULT_GEMINI_SECONDARY_MODEL = 'gemini-3.6-flash';
export const DEFAULT_GEMINI_LITE_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_STABLE_FALLBACK = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const DEFAULT_GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const DEFAULT_GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';

export const DEFAULT_GEMINI_AUTO_CHAIN: readonly string[] = [
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_SECONDARY_MODEL,
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_STABLE_FALLBACK,
] as const;

const DISCOVERY_TTL_MS = 15 * 60 * 1000;
const EXCLUDED_MODEL_RE =
  /(?:embedding|tts|imagen|veo|audio|aqa|bison|gecko|robotics|computer-use|learnlm|live-translate|transcribe)/i;
const RETIRED_ENV_MODEL_RE =
  /^(?:gemini-1\.5(?:-|$)|gemini-2\.0(?:-|$)|gemini-3-pro-preview$|gemini-helium$|gemini-4-hydrogen$)/i;

let cachedAiInstance: GoogleGenAI | null = null;
let cachedApiKey = '';
let cachedWorkingModel: string | null = null;
let cachedDiscoveredModels: { models: string[]; fetchedAt: number } | null = null;

export type GeminiClientErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_INVALID_API_KEY'
  | 'GEMINI_RATE_LIMITED'
  | 'GEMINI_MODEL_UNAVAILABLE'
  | 'GEMINI_BAD_REQUEST'
  | 'GEMINI_TIMEOUT';

export function sanitizeGeminiErrorMessage(raw: unknown, maxLen = 240): string {
  let msg = String(raw || '').trim();
  msg = msg.replace(/AIza[0-9A-Za-z\-_]{15,}/g, '[REDACTED_KEY]');
  msg = msg.replace(/key=[0-9A-Za-z\-_]{10,}/gi, 'key=[REDACTED]');
  msg = msg.replace(/Bearer\s+[0-9A-Za-z\-_.]{12,}/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/\s+/g, ' ').trim();
  if (msg.length > maxLen) {
    msg = `${msg.slice(0, maxLen)}...`;
  }
  return msg;
}

export function extractGeminiErrorStatus(err: any): number | null {
  const candidates = [err?.status, err?.statusCode, err?.code, err?.error?.code];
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
  return raw.trim().replace(/^models\//i, '').trim();
}

export function isRetiredModelId(modelId: string): boolean {
  const norm = normalizeModelId(modelId);
  if (!norm) return true;
  return RETIRED_ENV_MODEL_RE.test(norm);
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
      code: this.code,
      error: this.message,
      detail: this.detail,
      attemptedModels: this.attemptedModels,
    };
  }
}

export function isGeminiApiKeyConfigured(): boolean {
  return Boolean(String(process.env.GEMINI_API_KEY || '').trim());
}

export function getSharedGeminiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiAutoDiscoveryError({
      code: 'GEMINI_NOT_CONFIGURED',
      status: 503,
      message: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في إعدادات البيئة.',
      detail: 'GEMINI_API_KEY is empty',
      attemptedModels: [],
      isTransient: false,
    });
  }
  if (!cachedAiInstance || cachedApiKey !== apiKey) {
    cachedAiInstance = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
    cachedWorkingModel = null;
    cachedDiscoveredModels = null;
  }
  return cachedAiInstance;
}

export function getCachedWorkingModel(): string | null {
  return cachedWorkingModel;
}

export function isInvalidKeyError(err: any): boolean {
  const status = extractGeminiErrorStatus(err);
  const msg = String(err?.message || '').toUpperCase();
  const code = String(extractGeminiErrorCode(err) || '').toUpperCase();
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

export function isModelNotFoundErr(err: any): boolean {
  const status = extractGeminiErrorStatus(err);
  const msg = String(err?.message || '').toLowerCase();
  const code = String(extractGeminiErrorCode(err) || '').toUpperCase();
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

export function isRateOrTransientErr(err: any): boolean {
  const status = extractGeminiErrorStatus(err);
  const msg = String(err?.message || '').toLowerCase();
  const code = String(extractGeminiErrorCode(err) || '').toUpperCase();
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

function rankDiscoveredModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  // Prefer newest flash over pro, penalize experimental/preview slightly unless newer major version
  const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
  const major = verMatch ? Number(verMatch[1]) : 0;
  const minor = verMatch && verMatch[2] ? Number(verMatch[2]) : 0;
  const isFlash = lower.includes('flash');
  const isLite = lower.includes('lite');
  const isPreview = lower.includes('preview') || lower.includes('exp');

  let score = major * 1000 + minor * 100;
  if (isFlash && !isLite) score += 80;
  else if (isFlash && isLite) score += 50;
  else if (lower.includes('pro')) score += 30;
  if (!isPreview) score += 15;
  return score;
}

/**
 * Calls `ai.models.list()` (cached 15 minutes) to discover active Gemini text/vision models.
 */
export async function discoverAvailableGeminiModels(
  ai?: GoogleGenAI,
  forceRefresh = false
): Promise<string[]> {
  if (
    !forceRefresh &&
    cachedDiscoveredModels &&
    Date.now() - cachedDiscoveredModels.fetchedAt < DISCOVERY_TTL_MS
  ) {
    return cachedDiscoveredModels.models;
  }

  const client = ai || getSharedGeminiClient();
  const collected: string[] = [];

  try {
    const pager: any = await client.models.list();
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

    if (pager && typeof pager[Symbol.asyncIterator] === 'function') {
      let guard = 0;
      for await (const item of pager) {
        processEntry(item);
        if (++guard >= 120) break;
      }
    } else if (Array.isArray(pager?.models)) {
      pager.models.forEach(processEntry);
    } else if (Array.isArray(pager?.page)) {
      pager.page.forEach(processEntry);
    }
  } catch (err: any) {
    if (isInvalidKeyError(err)) {
      throw err;
    }
    console.warn(
      '[GeminiAutoDiscovery] models.list() failed:',
      sanitizeGeminiErrorMessage(err?.message || err)
    );
    return cachedDiscoveredModels?.models || [];
  }

  const unique = Array.from(new Set(collected)).sort(
    (a, b) => rankDiscoveredModel(b) - rankDiscoveredModel(a)
  );
  cachedDiscoveredModels = { models: unique, fetchedAt: Date.now() };
  return unique;
}

export function buildCandidateModelChain(preferredModels?: string | string[]): string[] {
  const allowLegacy =
    String(process.env.GEMINI_ALLOW_LEGACY_MODELS || '').toLowerCase() === 'true';

  const rawList: Array<string | null | undefined> = [];
  if (Array.isArray(preferredModels)) {
    rawList.push(...preferredModels);
  } else if (preferredModels) {
    rawList.push(preferredModels);
  }

  rawList.push(
    process.env.GEMINI_VISION_MODEL,
    process.env.PRIMARY_GEMINI_MODEL,
    process.env.GEMINI_PRIMARY_MODEL,
    process.env.GEMINI_MODEL,
    cachedWorkingModel,
    process.env.GEMINI_SECONDARY_MODEL,
    process.env.GEMINI_FALLBACK_MODEL,
    ...DEFAULT_GEMINI_AUTO_CHAIN
  );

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

  return out.length > 0 ? out : [...DEFAULT_GEMINI_AUTO_CHAIN];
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

function buildExhaustedError(
  attempted: GeminiAttemptDiagnostic[],
  lastError: any
): GeminiAutoDiscoveryError {
  const detail =
    attempted
      .map((a) => `${a.model}: ${a.status ?? a.code ?? 'ERR'} (${a.message.slice(0, 90)})`)
      .join(' | ') || sanitizeGeminiErrorMessage(lastError?.message || lastError);

  const allRateLimited =
    attempted.length > 0 &&
    attempted.every((a) => a.status === 429 || a.code === 'RESOURCE_EXHAUSTED');

  if (allRateLimited) {
    return new GeminiAutoDiscoveryError({
      code: 'GEMINI_RATE_LIMITED',
      status: 429,
      message: 'تم تجاوز حصة طلبات Gemini على جميع النماذج المتاحة مؤقتاً. يرجى الانتظار دقيقة ثم إعادة المحاولة.',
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
      code: 'GEMINI_TIMEOUT',
      status: 504,
      message: 'انتهت مهلة الاتصال بجميع نماذج Gemini المتاحة. جرّب تقليل عدد الصفحات في الدفعة الواحدة.',
      detail,
      attemptedModels: attempted,
      isTransient: true,
    });
  }

  return new GeminiAutoDiscoveryError({
    code: 'GEMINI_MODEL_UNAVAILABLE',
    status: 502,
    message:
      'تعذر العثور على نموذج Gemini متاح للاستجابة حالياً رغم الاكتشاف التلقائي. تحقق من صلاحيات GEMINI_API_KEY أو إعدادات نماذج البيئة.',
    detail,
    attemptedModels: attempted,
    isTransient: true,
  });
}

export interface AutoDiscoveryCallOptions {
  ai?: GoogleGenAI;
  preferredModels?: string | string[];
  timeoutMs?: number;
  perModelTimeoutMs?: Record<string, number>;
  contextLabel?: string;
  stripThinking?: boolean;
}

export interface AutoDiscoveryCallResult<T = any> {
  response: T;
  modelUsed: string;
  attemptedModels: GeminiAttemptDiagnostic[];
}

/**
 * Resilient `ai.models.generateContent` runner with automatic `models.list()` discovery
 * whenever candidate models return HTTP 404 / NOT_FOUND.
 */
export async function generateContentWithAutoDiscovery(
  paramsBuilder: (model: string) => Record<string, any>,
  options?: AutoDiscoveryCallOptions
): Promise<AutoDiscoveryCallResult<any>> {
  const ai = options?.ai || getSharedGeminiClient();
  const label = options?.contextLabel || 'GeminiAuto';
  const attempted: GeminiAttemptDiagnostic[] = [];
  const triedKeys = new Set<string>();
  const queue = [...buildCandidateModelChain(options?.preferredModels)];
  let discoveredOnce = false;
  let lastError: any = null;

  while (queue.length > 0) {
    const model = queue.shift()!;
    const key = model.toLowerCase();
    if (triedKeys.has(key)) continue;
    triedKeys.add(key);

    const timeoutMs =
      options?.perModelTimeoutMs?.[model] ?? options?.timeoutMs ?? 60000;

    const rawParams = paramsBuilder(model);
    const cleanedConfig = stripUnsupportedThinkingConfig(
      rawParams.config,
      Boolean(options?.stripThinking)
    );
    let allowNoThinkingRetry = Boolean(cleanedConfig?.thinkingConfig);

    for (let attempt = 0; attempt < 2; attempt++) {
      const cfg =
        attempt === 1 && cleanedConfig
          ? (() => {
              const c = { ...cleanedConfig };
              delete c.thinkingConfig;
              return c;
            })()
          : cleanedConfig;

      try {
        const response = await withTimeout(
          ai.models.generateContent({
            ...rawParams,
            model,
            ...(cfg ? { config: cfg } : {}),
          } as any),
          timeoutMs
        );
        cachedWorkingModel = model;
        return { response, modelUsed: model, attemptedModels: attempted };
      } catch (err: any) {
        lastError = err;
        const status = extractGeminiErrorStatus(err);
        const code = extractGeminiErrorCode(err);
        const safeMsg = sanitizeGeminiErrorMessage(err?.message || err);
        const msgLower = safeMsg.toLowerCase();

        // Fail fast on genuine invalid API key
        if (isInvalidKeyError(err)) {
          const diag: GeminiAttemptDiagnostic = { model, status, code, message: safeMsg };
          attempted.push(diag);
          console.error(`[${label}] Invalid GEMINI_API_KEY:`, diag);
          recordPlatformIncident({
            code: 'GEMINI_INVALID_API_KEY',
            route: label,
            status: status === 403 ? 403 : 401,
            modelUsed: model,
            message: 'مفتاح GEMINI_API_KEY غير صالح أو مرفوض الصلاحية.',
            detail: safeMsg,
          });
          throw new GeminiAutoDiscoveryError({
            code: 'GEMINI_INVALID_API_KEY',
            status: status === 403 ? 403 : 401,
            message:
              'مفتاح GEMINI_API_KEY غير صالح أو لا يملك صلاحية الوصول إلى Gemini API. تحقق من إعدادات المفتاح على الخادم.',
            detail: `${model}: ${status ?? 'AUTH_ERROR'} (${safeMsg})`,
            attemptedModels: attempted,
            isTransient: false,
          });
        }

        // Retry once without thinkingConfig if model rejects it
        if (
          attempt === 0 &&
          allowNoThinkingRetry &&
          status === 400 &&
          (msgLower.includes('thinking') || msgLower.includes('thinkinglevel') || msgLower.includes('thinkingbudget'))
        ) {
          allowNoThinkingRetry = false;
          continue;
        }

        const diag: GeminiAttemptDiagnostic = { model, status, code, message: safeMsg };
        attempted.push(diag);
        console.warn(`[${label}] Model failed:`, diag);

        // On 404 / NOT_FOUND, dynamically discover active models once and append unseen candidates
        if (isModelNotFoundErr(err)) {
          if (cachedWorkingModel && cachedWorkingModel.toLowerCase() === key) {
            cachedWorkingModel = null;
          }
          if (!discoveredOnce) {
            discoveredOnce = true;
            try {
              const discovered = await discoverAvailableGeminiModels(ai, false);
              for (const dModel of discovered) {
                if (!triedKeys.has(dModel.toLowerCase())) {
                  queue.push(dModel);
                }
              }
            } catch (discErr: any) {
              if (isInvalidKeyError(discErr)) {
                throw new GeminiAutoDiscoveryError({
                  code: 'GEMINI_INVALID_API_KEY',
                  status: 401,
                  message:
                    'مفتاح GEMINI_API_KEY غير صالح أو لا يملك صلاحية الوصول إلى قائمة نماذج Gemini.',
                  detail: sanitizeGeminiErrorMessage(discErr?.message || discErr),
                  attemptedModels: attempted,
                  isTransient: false,
                });
              }
            }
          }
          break;
        }

        // On 429 / transient / timeout, continue to next model
        if (isRateOrTransientErr(err)) {
          break;
        }

        // Non-retryable client validation/schema/image error
        if (status && status >= 400 && status < 500) {
          throw new GeminiAutoDiscoveryError({
            code: 'GEMINI_BAD_REQUEST',
            status,
            message: `رفضت خدمة Gemini الطلب (HTTP ${status}). تحقق من صحة وحجم الملف أو النص المرسل.`,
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
 * Health probe for `/api/admin/hybrid-ingestion/health`. Never leaks secrets.
 */
export async function probeGeminiHealth(): Promise<GeminiHealthResponse> {
  if (!isGeminiApiKeyConfigured()) {
    return {
      ok: false,
      activeModel: null,
      availableModels: [],
      errorCode: 'GEMINI_NOT_CONFIGURED',
      detail: 'GEMINI_API_KEY غير مضبوط على الخادم.',
    };
  }

  try {
    const ai = getSharedGeminiClient();
    const availableModels = await discoverAvailableGeminiModels(ai, true);

    const { modelUsed } = await generateContentWithAutoDiscovery(
      () => ({
        contents: 'أجب بكلمة واحدة فقط: OK',
        config: {
          maxOutputTokens: 8,
        },
      }),
      {
        ai,
        preferredModels: availableModels.slice(0, 2),
        timeoutMs: 12000,
        stripThinking: true,
        contextLabel: 'GeminiHealthProbe',
      }
    );

    return {
      ok: true,
      activeModel: modelUsed,
      availableModels: availableModels.slice(0, 12),
    };
  } catch (err: any) {
    if (err instanceof GeminiAutoDiscoveryError) {
      return {
        ok: false,
        activeModel: null,
        availableModels: cachedDiscoveredModels?.models.slice(0, 12) || [],
        errorCode: err.code,
        detail: err.detail || err.message,
      };
    }
    return {
      ok: false,
      activeModel: null,
      availableModels: cachedDiscoveredModels?.models.slice(0, 12) || [],
      errorCode: 'GEMINI_HEALTH_FAILED',
      detail: sanitizeGeminiErrorMessage(err?.message || err),
    };
  }
}
