/**
 * Unified provider-agnostic server-side AI Client (Single Source of Truth).
 *
 * Primary default provider: Groq (OpenAI-compatible REST API via native fetch).
 * Optional fallback provider: Gemini (`@google/genai`, delegated via geminiClient.ts).
 *
 * Verified production Groq env vars & defaults:
 * - GROQ_API_KEY (required when provider is groq)
 * - AI_PROVIDER ("groq" | "gemini"; defaults to "groq" if GROQ_API_KEY is non-empty,
 *   else "gemini" if GEMINI_API_KEY or GOOGLE_API_KEY is non-empty)
 * - GROQ_MODEL (default "openai/gpt-oss-120b")
 * - GROQ_FAST_MODEL (default "openai/gpt-oss-20b")
 * - GROQ_VISION_MODEL (default "" — never hardcodes unavailable vision models)
 */

export const GROQ_CHAT_COMPLETIONS_URL =
  'https://api.groq.com/openai/v1/chat/completions' as const;

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
export const DEFAULT_GROQ_FAST_MODEL = 'openai/gpt-oss-20b';
export const DEFAULT_GROQ_TIMEOUT_MS = 45_000;
export const DEFAULT_GROQ_HEALTH_TIMEOUT_MS = 12_000;
export const DEFAULT_GROQ_MAX_COMPLETION_TOKENS = 4096;
export const HEALTH_CHECK_MIN_COMPLETION_TOKENS = 128;

export type AiProvider = 'groq' | 'gemini';
export type AiKeySource = 'GROQ_API_KEY' | 'GEMINI_API_KEY' | 'GOOGLE_API_KEY' | null;

export type AiClientErrorCode =
  | 'AI_KEY_MISSING'
  | 'AI_KEY_INVALID'
  | 'AI_KEY_RESTRICTED'
  | 'AI_RATE_LIMITED'
  | 'AI_MODEL_UNAVAILABLE'
  | 'AI_EMPTY_RESPONSE'
  | 'AI_INVALID_JSON'
  | 'AI_VISION_UNSUPPORTED'
  | 'AI_PDF_TEXT_REQUIRED'
  | 'AI_PDF_SCANNED_NO_TEXT'
  | 'AI_DOC_LEGACY_UNSUPPORTED'
  | 'AI_DOCUMENT_INVALID'
  | 'AI_DOCUMENT_TOO_LARGE'
  | 'AI_DOCUMENT_UNSUPPORTED_FORMAT'
  | 'AI_AUDIO_UNSUPPORTED'
  | 'AI_UPSTREAM_ERROR';

export interface AiAttemptDiagnostic {
  model: string;
  status: number | null;
  code?: string;
  message: string;
}

export interface AiHealthResult {
  ok: boolean;
  provider: AiProvider | null;
  model: string | null;
  activeModel: string | null;
  latencyMs?: number;
  availableModels: string[];
  keyConfigured: boolean;
  keySource: AiKeySource;
  code?: string;
  errorCode?: string;
  error?: string;
  detail?: string;
  attemptedModels: AiAttemptDiagnostic[];
  checkedAt: string;
  retryAfter?: string;
}

export interface AiUsageTokens {
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface ResolvedGroqConfig {
  apiKey: string;
  model: string;
  fastModel: string;
  visionModel: string;
}

export interface AiClientErrorParams {
  code: AiClientErrorCode;
  status: number;
  message: string;
  detail: string;
  provider: AiProvider | null;
  isTransient?: boolean;
  retryAfter?: string;
  attemptedModels?: AiAttemptDiagnostic[];
}

export class AiClientError extends Error {
  public readonly code: AiClientErrorCode;
  public readonly status: number;
  public readonly detail: string;
  public readonly provider: AiProvider | null;
  public readonly isTransient: boolean;
  public readonly retryAfter?: string;
  public readonly attemptedModels: AiAttemptDiagnostic[];

  constructor(params: AiClientErrorParams) {
    super(params.message);
    this.name = 'AiClientError';
    this.code = params.code;
    this.status = params.status;
    this.detail = params.detail;
    this.provider = params.provider;
    this.isTransient = Boolean(params.isTransient);
    this.retryAfter = params.retryAfter;
    this.attemptedModels = params.attemptedModels || [];
  }

  toJSONPayload() {
    return {
      ok: false as const,
      code: this.code,
      error: this.message,
      detail: this.detail,
      provider: this.provider,
      ...(this.retryAfter ? { retryAfter: this.retryAfter } : {}),
      ...(this.attemptedModels.length > 0 ? { attemptedModels: this.attemptedModels } : {}),
    };
  }
}

export function stripEnvQuotes(raw: string | undefined): string {
  const trimmed = String(raw || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function getRawGroqApiKey(): string {
  return stripEnvQuotes(process.env.GROQ_API_KEY);
}

export function getRawGeminiApiKey(): { key: string; source: 'GEMINI_API_KEY' | 'GOOGLE_API_KEY' | null } {
  const primary = stripEnvQuotes(process.env.GEMINI_API_KEY);
  if (primary) return { key: primary, source: 'GEMINI_API_KEY' };
  const fallback = stripEnvQuotes(process.env.GOOGLE_API_KEY);
  if (fallback) return { key: fallback, source: 'GOOGLE_API_KEY' };
  return { key: '', source: null };
}

export function resolveGroqConfig(): ResolvedGroqConfig {
  return {
    apiKey: getRawGroqApiKey(),
    model: stripEnvQuotes(process.env.GROQ_MODEL) || DEFAULT_GROQ_MODEL,
    fastModel: stripEnvQuotes(process.env.GROQ_FAST_MODEL) || DEFAULT_GROQ_FAST_MODEL,
    visionModel: stripEnvQuotes(process.env.GROQ_VISION_MODEL) || '',
  };
}

/**
 * Resolves the active AI provider without throwing. Returns `null` if no provider key is set
 * and `AI_PROVIDER` is unset.
 */
export function resolveAiProviderOrNull(): AiProvider | null {
  const explicit = stripEnvQuotes(process.env.AI_PROVIDER).toLowerCase();
  if (explicit === 'groq') return 'groq';
  if (explicit === 'gemini') return 'gemini';

  if (getRawGroqApiKey().length > 0) return 'groq';
  if (getRawGeminiApiKey().key.length > 0) return 'gemini';
  return null;
}

/**
 * Resolves the active AI provider or throws structured `AI_KEY_MISSING` (HTTP 503).
 */
export function resolveAiProvider(): AiProvider {
  const explicit = stripEnvQuotes(process.env.AI_PROVIDER).toLowerCase();
  if (explicit === 'groq') {
    if (!getRawGroqApiKey()) {
      throw new AiClientError({
        code: 'AI_KEY_MISSING',
        status: 503,
        provider: 'groq',
        message: 'مفتاح GROQ_API_KEY غير مضبوط على الخادم. يرجى إضافته في إعدادات البيئة.',
        detail: 'AI_PROVIDER=groq is set, but GROQ_API_KEY is empty or missing.',
        isTransient: false,
      });
    }
    return 'groq';
  }
  if (explicit === 'gemini') {
    if (!getRawGeminiApiKey().key) {
      throw new AiClientError({
        code: 'AI_KEY_MISSING',
        status: 503,
        provider: 'gemini',
        message: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في إعدادات البيئة.',
        detail: 'AI_PROVIDER=gemini is set, but GEMINI_API_KEY and GOOGLE_API_KEY are empty or missing.',
        isTransient: false,
      });
    }
    return 'gemini';
  }

  if (getRawGroqApiKey().length > 0) return 'groq';
  if (getRawGeminiApiKey().key.length > 0) return 'gemini';

  throw new AiClientError({
    code: 'AI_KEY_MISSING',
    status: 503,
    provider: null,
    message:
      'لا يوجد مفتاح مزوّد ذكاء اصطناعي مضبوط على الخادم (GROQ_API_KEY أو GEMINI_API_KEY).',
    detail: 'Neither GROQ_API_KEY nor GEMINI_API_KEY / GOOGLE_API_KEY is configured in server environment.',
    isTransient: false,
  });
}

export function isAnyAiProviderConfigured(): boolean {
  const explicit = stripEnvQuotes(process.env.AI_PROVIDER).toLowerCase();
  if (explicit === 'groq') return getRawGroqApiKey().length > 0;
  if (explicit === 'gemini') return getRawGeminiApiKey().key.length > 0;
  return getRawGroqApiKey().length > 0 || getRawGeminiApiKey().key.length > 0;
}

/**
 * Returns true only when the active provider supports vision/image OCR directly
 * (`GROQ_VISION_MODEL` set on Groq, or Gemini key configured when Gemini is active).
 */
export function hasConfiguredVisionSupport(): boolean {
  const provider = resolveAiProviderOrNull();
  if (provider === 'groq') {
    return resolveGroqConfig().visionModel.length > 0;
  }
  if (provider === 'gemini') {
    return getRawGeminiApiKey().key.length > 0;
  }
  return false;
}

export function getActiveKeyInfo(): {
  provider: AiProvider | null;
  keyConfigured: boolean;
  keySource: AiKeySource;
} {
  const provider = resolveAiProviderOrNull();
  if (provider === 'groq') {
    const key = getRawGroqApiKey();
    return {
      provider: 'groq',
      keyConfigured: key.length > 0,
      keySource: key.length > 0 ? 'GROQ_API_KEY' : null,
    };
  }
  if (provider === 'gemini') {
    const { key, source } = getRawGeminiApiKey();
    return {
      provider: 'gemini',
      keyConfigured: key.length > 0,
      keySource: source,
    };
  }
  return {
    provider: null,
    keyConfigured: false,
    keySource: null,
  };
}

/**
 * Redacts API keys, Authorization Bearer tokens, and secret header values from any error text.
 */
export function sanitizeAiErrorMessage(raw: unknown, maxLen = 320): string {
  let msg = String(raw || '').trim();

  const groqKey = getRawGroqApiKey();
  if (groqKey && groqKey.length >= 6) {
    msg = msg.split(groqKey).join('[REDACTED_KEY]');
  }
  const { key: geminiKey } = getRawGeminiApiKey();
  if (geminiKey && geminiKey.length >= 6) {
    msg = msg.split(geminiKey).join('[REDACTED_KEY]');
  }

  msg = msg.replace(/gsk_[0-9A-Za-z\-_]{8,}/g, '[REDACTED_KEY]');
  msg = msg.replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]');
  msg = msg.replace(/AQ\.[0-9A-Za-z\-_]{8,}/g, '[REDACTED_KEY]');
  msg = msg.replace(/x-goog-api-key\s*[:=]\s*[^\s,;'"&}]+/gi, 'x-goog-api-key=[REDACTED]');
  msg = msg.replace(/key=[0-9A-Za-z\-_]{8,}/gi, 'key=[REDACTED]');
  msg = msg.replace(/Bearer\s+[0-9A-Za-z\-_.]{6,}/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/Authorization\s*[:=]\s*[^\s,;'"&}]+/gi, 'Authorization=[REDACTED]');
  msg = msg.replace(/\s+/g, ' ').trim();

  if (msg.length > maxLen) {
    msg = `${msg.slice(0, maxLen)}...`;
  }
  return msg;
}

/**
 * Strips `<think>...</think>` reasoning blocks and surrounding markdown code fences.
 */
export function stripReasoningAndFences(raw: string): string {
  let text = String(raw || '');
  // Remove paired <think>...</think> blocks emitted by reasoning models
  text = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  // If an unclosed <think> tag somehow leaked at the start with no closing tag, keep text after removing tag marker
  text = text.replace(/^\s*<think\b[^>]*>/i, '').trim();

  // Strip surrounding ```json ... ``` or ``` ... ``` fences
  const fenceMatch = text.match(/^```(?:json|JSON|text|markdown)?\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/);
  if (fenceMatch && typeof fenceMatch[1] === 'string') {
    text = fenceMatch[1].trim();
  }
  return text.trim();
}

/**
 * Defensively parses JSON from LLM output after stripping reasoning tags and markdown fences.
 */
export function parseDefensiveJson<T = any>(raw: string, provider: AiProvider | null = 'groq'): T {
  const cleaned = stripReasoningAndFences(raw);
  if (!cleaned) {
    throw new AiClientError({
      code: 'AI_EMPTY_RESPONSE',
      status: 502,
      provider,
      message: 'أعاد مزوّد الذكاء الاصطناعي استجابة فارغة.',
      detail: 'Model output was empty after stripping reasoning tags.',
      isTransient: true,
    });
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Try extracting the outermost JSON object or array
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
      try {
        return JSON.parse(cleaned.slice(objStart, objEnd + 1)) as T;
      } catch {
        // fall through to array attempt
      }
    }
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) {
      try {
        return JSON.parse(cleaned.slice(arrStart, arrEnd + 1)) as T;
      } catch {
        // fall through to structured error
      }
    }

    throw new AiClientError({
      code: 'AI_INVALID_JSON',
      status: 502,
      provider,
      message: 'أعاد مزوّد الذكاء الاصطناعي استجابة غير مطابقة لصيغة JSON المطلوبة.',
      detail: `Failed to parse JSON response: ${sanitizeAiErrorMessage(cleaned, 180)}`,
      isTransient: true,
    });
  }
}

export function getHttpStatusForAiErrorCode(code?: string): number {
  switch (code) {
    case 'AI_KEY_MISSING':
    case 'GEMINI_API_KEY_MISSING':
    case 'GEMINI_NOT_CONFIGURED':
      return 503;
    case 'AI_KEY_INVALID':
      return 401;
    case 'AI_KEY_RESTRICTED':
      return 403;
    case 'AI_RATE_LIMITED':
    case 'GEMINI_RATE_LIMITED':
    case 'GEMINI_QUOTA_EXCEEDED':
      return 429;
    case 'AI_VISION_UNSUPPORTED':
    case 'AI_PDF_TEXT_REQUIRED':
    case 'AI_PDF_SCANNED_NO_TEXT':
    case 'AI_DOC_LEGACY_UNSUPPORTED':
    case 'AI_AUDIO_UNSUPPORTED':
      return 422;
    case 'AI_DOCUMENT_TOO_LARGE':
      return 413;
    case 'AI_DOCUMENT_INVALID':
    case 'AI_DOCUMENT_UNSUPPORTED_FORMAT':
      return 400;
    case 'GEMINI_NETWORK_TIMEOUT':
    case 'GEMINI_TIMEOUT':
      return 504;
    case 'AI_MODEL_UNAVAILABLE':
    case 'AI_EMPTY_RESPONSE':
    case 'AI_INVALID_JSON':
    case 'AI_UPSTREAM_ERROR':
    case 'GEMINI_INVALID_API_KEY':
    case 'GEMINI_KEY_RESTRICTED':
    case 'GEMINI_MODEL_UNAVAILABLE':
    case 'GEMINI_MODEL_NOT_FOUND':
    case 'GEMINI_BAD_REQUEST':
    case 'GEMINI_UNAVAILABLE':
    case 'GEMINI_UPSTREAM_ERROR':
    default:
      return 502;
  }
}

/**
 * Normalizes Groq HTTP/network errors into structured `AiClientError`.
 */
export function normalizeGroqError(params: {
  status?: number | null;
  errorBody?: any;
  rawText?: string;
  err?: any;
  retryAfter?: string;
  model?: string;
}): AiClientError {
  const { status, errorBody, rawText, err, retryAfter, model } = params;
  const apiErr = errorBody?.error || {};
  const errCode = String(apiErr?.code || err?.code || '').toLowerCase();
  const errType = String(apiErr?.type || '').toLowerCase();
  const rawMessage = String(apiErr?.message || rawText || err?.message || err || '');
  const lower = rawMessage.toLowerCase();
  const safeDetail = sanitizeAiErrorMessage(
    model ? `${model}: ${status ?? 'ERR'} (${rawMessage})` : rawMessage
  );
  const attemptedModels: AiAttemptDiagnostic[] = model
    ? [{ model, status: status ?? null, code: errCode || undefined, message: sanitizeAiErrorMessage(rawMessage, 220) }]
    : [];

  if (status === 401 || errCode === 'invalid_api_key' || lower.includes('invalid api key')) {
    return new AiClientError({
      code: 'AI_KEY_INVALID',
      status: 401,
      provider: 'groq',
      message: 'مفتاح GROQ_API_KEY غير صالح أو منتهي الصلاحية. تحقق من قيمته في متغيرات البيئة.',
      detail: safeDetail,
      isTransient: false,
      attemptedModels,
    });
  }

  if (status === 403 || errCode === 'forbidden' || lower.includes('permission') || lower.includes('access denied')) {
    return new AiClientError({
      code: 'AI_KEY_RESTRICTED',
      status: 403,
      provider: 'groq',
      message: 'مفتاح Groq مقيّد أو لا يملك صلاحية الوصول إلى النموذج المطلوب.',
      detail: safeDetail,
      isTransient: false,
      attemptedModels,
    });
  }

  if (status === 429 || errCode === 'rate_limit_exceeded' || errType === 'tokens' || lower.includes('rate limit')) {
    return new AiClientError({
      code: 'AI_RATE_LIMITED',
      status: 429,
      provider: 'groq',
      message: 'تم تجاوز حد طلبات Groq مؤقتاً (HTTP 429). يرجى الانتظار قليلاً ثم إعادة المحاولة.',
      detail: safeDetail,
      isTransient: true,
      ...(retryAfter ? { retryAfter } : {}),
      attemptedModels,
    });
  }

  if (
    ((status === 400 || status === 404) &&
      (errCode === 'model_not_found' ||
        errCode === 'model_decommissioned' ||
        lower.includes('model_not_found') ||
        lower.includes('does not exist') ||
        lower.includes('model not found') ||
        lower.includes('decommissioned'))) ||
    status === 404
  ) {
    return new AiClientError({
      code: 'AI_MODEL_UNAVAILABLE',
      status: 502,
      provider: 'groq',
      message: `النموذج المطلوب (${model || 'GROQ_MODEL'}) غير متاح على حساب Groq الحالي.`,
      detail: safeDetail,
      isTransient: false,
      attemptedModels,
    });
  }

  if (err?.name === 'AbortError' || lower.includes('aborted') || lower.includes('timed out') || lower.includes('timeout')) {
    return new AiClientError({
      code: 'AI_UPSTREAM_ERROR',
      status: 502,
      provider: 'groq',
      message: 'انتهت مهلة الاتصال بخدمة Groq. يرجى إعادة المحاولة.',
      detail: safeDetail || 'Groq request timed out.',
      isTransient: true,
      attemptedModels,
    });
  }

  return new AiClientError({
    code: 'AI_UPSTREAM_ERROR',
    status: 502,
    provider: 'groq',
    message: 'تعذر إتمام الطلب عبر خدمة Groq بسبب خطأ غير متوقع من المزوّد.',
    detail: safeDetail || `HTTP ${status ?? 'NETWORK_ERROR'}`,
    isTransient: true,
    attemptedModels,
  });
}

/**
 * Extracts text from a PDF base64 payload server-side via the unified `documentTextExtractor`.
 */
export async function extractTextFromPdfBase64(base64Data: string, maxPages = 40): Promise<string> {
  const { base64ToDocumentBuffer, extractPdfTextFromBuffer } = await import(
    '../lib/documentTextExtractor'
  );
  const buffer = base64ToDocumentBuffer(base64Data);
  const result = await extractPdfTextFromBuffer(buffer, { maxPages });
  return result.text;
}

function summarizeGeminiSchemaForPrompt(schema: any, depth = 0): string {
  if (!schema || typeof schema !== 'object' || depth > 8) return 'any';
  const rawType = String(schema.type || '').toUpperCase();

  if (rawType === 'ARRAY') {
    return `[${summarizeGeminiSchemaForPrompt(schema.items, depth + 1)}]`;
  }
  if (rawType === 'OBJECT' || schema.properties) {
    const props = schema.properties || {};
    const required = new Set<string>(Array.isArray(schema.required) ? schema.required : []);
    const entries = Object.entries(props).map(([k, v]: [string, any]) => {
      const opt = required.has(k) ? '' : '?';
      return `"${k}"${opt}: ${summarizeGeminiSchemaForPrompt(v, depth + 1)}`;
    });
    return `{ ${entries.join(', ')} }`;
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum.map((e: any) => JSON.stringify(e)).join(' | ');
  }
  if (rawType === 'INTEGER' || rawType === 'NUMBER') return 'number';
  if (rawType === 'BOOLEAN') return 'boolean';
  return 'string';
}

function stripDataUrlPrefix(b64: string): string {
  const s = String(b64 || '').trim();
  const idx = s.indexOf(',');
  if (s.startsWith('data:') && idx >= 0) {
    return s.slice(idx + 1).replace(/\s+/g, '');
  }
  return s.replace(/\s+/g, '');
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiContentPart[];
}

interface NormalizedGroqInput {
  messages: OpenAiMessage[];
  usesVision: boolean;
  expectsJson: boolean;
}

/**
 * Converts Gemini-style `contents` & `config` into OpenAI-compatible Groq `messages`.
 * Enforces explicit handling for `image/*`, `application/pdf`, `audio/*`, and `fileData`.
 */
export async function convertGeminiContentsToGroqMessages(
  contents: any,
  config?: Record<string, any>
): Promise<NormalizedGroqInput> {
  const groqCfg = resolveGroqConfig();
  const expectsJson =
    config?.responseMimeType === 'application/json' || Boolean(config?.responseSchema);
  let usesVision = false;

  const messages: OpenAiMessage[] = [];

  // Build system instruction
  let systemText = '';
  if (typeof config?.systemInstruction === 'string') {
    systemText = config.systemInstruction.trim();
  } else if (Array.isArray(config?.systemInstruction?.parts)) {
    systemText = config.systemInstruction.parts
      .map((p: any) => (typeof p === 'string' ? p : p?.text || ''))
      .join('\n')
      .trim();
  }

  if (expectsJson) {
    const schemaSummary = config?.responseSchema
      ? summarizeGeminiSchemaForPrompt(config.responseSchema)
      : '';
    const jsonRules = [
      'أخرج كائن JSON صالحاً فقط بدون أي نص خارج JSON أو علامات Markdown أو وسوم تفكير.',
      schemaSummary ? `Required JSON schema structure:\n${schemaSummary}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    systemText = systemText ? `${systemText}\n\n${jsonRules}` : jsonRules;
  }

  if (systemText) {
    messages.push({ role: 'system', content: systemText });
  }

  const normalizeSingleRole = (rawRole?: string): 'user' | 'assistant' =>
    String(rawRole || '').toLowerCase() === 'model' || String(rawRole || '').toLowerCase() === 'assistant'
      ? 'assistant'
      : 'user';

  const processPart = async (part: any): Promise<OpenAiContentPart | null> => {
    if (part == null) return null;
    if (typeof part === 'string') {
      return { type: 'text', text: part };
    }
    if (typeof part.text === 'string') {
      return { type: 'text', text: part.text };
    }
    if (part.inlineData) {
      const mimeType = String(part.inlineData.mimeType || '').toLowerCase().trim();
      const data = stripDataUrlPrefix(String(part.inlineData.data || ''));

      if (mimeType.startsWith('image/')) {
        if (!groqCfg.visionModel) {
          throw new AiClientError({
            code: 'AI_VISION_UNSUPPORTED',
            status: 422,
            provider: 'groq',
            message:
              'مزوّد Groq الحالي لا يدعم تحليل الصور مباشرة؛ يرجى إدخال النص أو تفعيل موديل رؤية في GROQ_VISION_MODEL.',
            detail: 'GROQ_VISION_MODEL is not configured.',
            isTransient: false,
          });
        }
        usesVision = true;
        return {
          type: 'image_url',
          image_url: { url: `data:${mimeType};base64,${data}` },
        };
      }

      if (
        mimeType === 'application/pdf' ||
        mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        mimeType === 'application/msword'
      ) {
        const {
          base64ToDocumentBuffer,
          createLegacyDocError,
          createScannedPdfError,
          DocumentExtractionError,
          extractDocumentText,
        } = await import('../lib/documentTextExtractor');

        if (mimeType === 'application/msword') {
          const docErr = createLegacyDocError();
          throw new AiClientError({
            code: docErr.code,
            status: docErr.status,
            provider: 'groq',
            message: docErr.message,
            detail: docErr.detail,
            isTransient: false,
          });
        }

        try {
          const docBuf = base64ToDocumentBuffer(data);
          const extracted = await extractDocumentText({
            buffer: docBuf,
            mimeType,
          });
          if (extracted.isEmptyText) {
            if (extracted.format === 'pdf') {
              const scannedErr = createScannedPdfError();
              throw new AiClientError({
                code: scannedErr.code,
                status: scannedErr.status,
                provider: 'groq',
                message: scannedErr.message,
                detail: scannedErr.detail,
                isTransient: false,
              });
            }
            throw new AiClientError({
              code: 'AI_DOCUMENT_INVALID',
              status: 422,
              provider: 'groq',
              message:
                'مستند Word (.docx) المرفق لا يحتوي على نص قابل للاستخراج. يرجى التحقق من الملف أو لصق النص مباشرة.',
              detail: 'DOCX extracted text is empty or below minimum length.',
              isTransient: false,
            });
          }
          const label =
            extracted.format === 'docx'
              ? '[محتوى نصي مستخرج من مستند Word (.docx) المرفق]'
              : '[محتوى نصي مستخرج من ملف PDF المرفق]';
          return {
            type: 'text',
            text: `${label}\n${extracted.text}`,
          };
        } catch (err: any) {
          if (err instanceof AiClientError) throw err;
          if (err instanceof DocumentExtractionError) {
            if (mimeType === 'application/pdf' && err.code === 'AI_DOCUMENT_INVALID') {
              throw new AiClientError({
                code: 'AI_PDF_TEXT_REQUIRED',
                status: 422,
                provider: 'groq',
                message: err.message,
                detail: err.detail,
                isTransient: false,
              });
            }
            throw new AiClientError({
              code: err.code,
              status: err.status,
              provider: 'groq',
              message: err.message,
              detail: err.detail,
              isTransient: false,
            });
          }
          const scannedErr = createScannedPdfError();
          throw new AiClientError({
            code: scannedErr.code,
            status: scannedErr.status,
            provider: 'groq',
            message: scannedErr.message,
            detail: sanitizeAiErrorMessage(err?.message || scannedErr.detail),
            isTransient: false,
          });
        }
      }

      if (mimeType.startsWith('audio/')) {
        throw new AiClientError({
          code: 'AI_AUDIO_UNSUPPORTED',
          status: 422,
          provider: 'groq',
          message:
            'مزوّد Groq النصي الحالي لا يدعم التفريغ المباشر للملفات الصوتية عبر واجهة المحادثة.',
          detail: `Unsupported inlineData audio mimeType (${mimeType}) on Groq chat/completions.`,
          isTransient: false,
        });
      }

      throw new AiClientError({
        code: 'AI_PDF_TEXT_REQUIRED',
        status: 422,
        provider: 'groq',
        message: 'صيغة المرفق غير مدعومة مباشرة على مزوّد Groq؛ يرجى إرسال النص المستخرج.',
        detail: `Unsupported inlineData mimeType (${mimeType || 'unknown'}) on Groq chat/completions.`,
        isTransient: false,
      });
    }

    if (part.fileData) {
      throw new AiClientError({
        code: 'AI_PDF_TEXT_REQUIRED',
        status: 422,
        provider: 'groq',
        message:
          'مزوّد Groq لا يقبل ملفات PDF الخام مباشرة؛ يرجى استخراج النص أو إدخاله أولاً.',
        detail: 'Raw application/pdf binary is unsupported on Groq chat/completions.',
        isTransient: false,
      });
    }

    return null;
  };

  const pushPartsMessage = async (role: 'user' | 'assistant', rawParts: any[]) => {
    const converted: OpenAiContentPart[] = [];
    for (const p of rawParts) {
      const item = await processPart(p);
      if (item) converted.push(item);
    }
    if (converted.length === 0) return;
    if (converted.every((c) => c.type === 'text')) {
      messages.push({
        role,
        content: converted.map((c) => (c as { type: 'text'; text: string }).text).join('\n\n'),
      });
    } else {
      messages.push({ role, content: converted });
    }
  };

  if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
  } else if (Array.isArray(contents)) {
    const isContentObjects = contents.every(
      (item) => item && typeof item === 'object' && ('parts' in item || 'role' in item)
    );
    if (isContentObjects) {
      for (const item of contents) {
        const role = normalizeSingleRole(item.role);
        const rawParts = Array.isArray(item.parts) ? item.parts : [item];
        await pushPartsMessage(role, rawParts);
      }
    } else {
      await pushPartsMessage('user', contents);
    }
  } else if (contents && typeof contents === 'object') {
    if (Array.isArray(contents.parts)) {
      await pushPartsMessage(normalizeSingleRole(contents.role), contents.parts);
    } else {
      await pushPartsMessage(normalizeSingleRole(contents.role), [contents]);
    }
  }

  if (!messages.some((m) => m.role === 'user')) {
    messages.push({ role: 'user', content: 'يرجى الاستجابة للمحتوى.' });
  }

  // Ensure Groq json_object constraint sees the word "json" in at least one message
  if (expectsJson && !messages.some((m) => typeof m.content === 'string' && /json/i.test(m.content))) {
    messages.unshift({
      role: 'system',
      content: 'Respond strictly with a valid JSON object.',
    });
  }

  return { messages, usesVision, expectsJson };
}

export interface GroqCompletionOptions {
  messages: OpenAiMessage[];
  model?: string;
  fast?: boolean;
  temperature?: number;
  maxCompletionTokens?: number;
  expectsJson?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface GroqCompletionResult {
  text: string;
  rawContent: string;
  modelUsed: string;
  latencyMs: number;
  usage: AiUsageTokens;
}

/**
 * Low-level Groq REST caller via native `fetch` with `AbortController` timeout,
 * `max_completion_tokens`, `<think>` stripping, and normalized error mapping.
 */
export async function callGroqChatCompletions(
  options: GroqCompletionOptions
): Promise<GroqCompletionResult> {
  const cfg = resolveGroqConfig();
  if (!cfg.apiKey) {
    throw new AiClientError({
      code: 'AI_KEY_MISSING',
      status: 503,
      provider: 'groq',
      message: 'مفتاح GROQ_API_KEY غير مضبوط على الخادم. يرجى إضافته في إعدادات البيئة.',
      detail: 'GROQ_API_KEY is missing or empty.',
      isTransient: false,
    });
  }

  const model = options.model || (options.fast ? cfg.fastModel : cfg.model);
  const timeoutMs = options.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS;
  const maxCompletionTokens = Math.max(
    options.maxCompletionTokens ?? DEFAULT_GROQ_MAX_COMPLETION_TOKENS,
    HEALTH_CHECK_MIN_COMPLETION_TOKENS
  );
  const fetchFn = options.fetchImpl || fetch;

  const bodyPayload: Record<string, any> = {
    model,
    messages: options.messages,
    max_completion_tokens: maxCompletionTokens,
  };
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    bodyPayload.temperature = options.temperature;
  }
  if (options.expectsJson) {
    bodyPayload.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const response = await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    const retryAfter = response.headers?.get?.('retry-after') || undefined;
    const rawText = await response.text().catch(() => '');

    let parsedBody: any = null;
    try {
      parsedBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsedBody = null;
    }

    if (!response.ok) {
      throw normalizeGroqError({
        status: response.status,
        errorBody: parsedBody,
        rawText,
        retryAfter,
        model,
      });
    }

    const rawContent = parsedBody?.choices?.[0]?.message?.content;
    if (typeof rawContent !== 'string' || !rawContent.trim()) {
      throw new AiClientError({
        code: 'AI_EMPTY_RESPONSE',
        status: 502,
        provider: 'groq',
        message: 'أعاد مزوّد Groq استجابة فارغة.',
        detail: `${model}: choices[0].message.content was empty or null.`,
        isTransient: true,
        attemptedModels: [
          { model, status: response.status, code: 'AI_EMPTY_RESPONSE', message: 'Empty message content' },
        ],
      });
    }

    const cleanedText = stripReasoningAndFences(rawContent);
    if (!cleanedText) {
      throw new AiClientError({
        code: 'AI_EMPTY_RESPONSE',
        status: 502,
        provider: 'groq',
        message: 'أعاد مزوّد Groq استجابة فارغة بعد إزالة وسوم التفكير.',
        detail: `${model}: content empty after stripping <think> tags.`,
        isTransient: true,
        attemptedModels: [
          { model, status: response.status, code: 'AI_EMPTY_RESPONSE', message: 'Empty after <think> strip' },
        ],
      });
    }

    const usageObj = parsedBody?.usage || {};
    return {
      text: cleanedText,
      rawContent,
      modelUsed: String(parsedBody?.model || model),
      latencyMs,
      usage: {
        promptTokens: typeof usageObj.prompt_tokens === 'number' ? usageObj.prompt_tokens : undefined,
        outputTokens:
          typeof usageObj.completion_tokens === 'number' ? usageObj.completion_tokens : undefined,
        totalTokens: typeof usageObj.total_tokens === 'number' ? usageObj.total_tokens : undefined,
      },
    };
  } catch (err: any) {
    if (err instanceof AiClientError) throw err;
    throw normalizeGroqError({ err, model });
  } finally {
    clearTimeout(timer);
  }
}

export interface UnifiedGenerateOptions {
  prompt?: string;
  contents?: any;
  systemInstruction?: string;
  responseSchema?: Record<string, any>;
  temperature?: number;
  maxCompletionTokens?: number;
  fast?: boolean;
  timeoutMs?: number;
  contextLabel?: string;
}

/**
 * Generates sanitized plain text via the active provider (Groq primary, Gemini fallback).
 */
export async function generateText(options: UnifiedGenerateOptions): Promise<{
  text: string;
  modelUsed: string;
  provider: AiProvider;
  usage: AiUsageTokens;
}> {
  const provider = resolveAiProvider();
  if (provider === 'groq') {
    const config: Record<string, any> = {};
    if (options.systemInstruction) config.systemInstruction = options.systemInstruction;
    const { messages, usesVision } = await convertGeminiContentsToGroqMessages(
      options.contents ?? options.prompt ?? '',
      config
    );
    const groqCfg = resolveGroqConfig();
    const res = await callGroqChatCompletions({
      messages,
      model: usesVision ? groqCfg.visionModel : options.fast ? groqCfg.fastModel : groqCfg.model,
      temperature: options.temperature,
      maxCompletionTokens: options.maxCompletionTokens,
      expectsJson: false,
      timeoutMs: options.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS,
    });
    return {
      text: res.text,
      modelUsed: res.modelUsed,
      provider: 'groq',
      usage: res.usage,
    };
  }

  // Lazy dynamic import breaks circular dependency with geminiClient.ts
  const { generateContentWithAutoDiscovery } = await import('../lib/geminiClient');
  const { response, modelUsed } = await generateContentWithAutoDiscovery(
    () => ({
      contents: options.contents ?? options.prompt ?? '',
      config: {
        ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
        ...(typeof options.temperature === 'number' ? { temperature: options.temperature } : {}),
        ...(options.maxCompletionTokens ? { maxOutputTokens: options.maxCompletionTokens } : {}),
      },
    }),
    {
      contextLabel: options.contextLabel || 'AiClient:text',
      timeoutMs: options.timeoutMs,
      forceGemini: true,
    } as any
  );
  const text = stripReasoningAndFences(String(response?.text || ''));
  if (!text) {
    throw new AiClientError({
      code: 'AI_EMPTY_RESPONSE',
      status: 502,
      provider: 'gemini',
      message: 'أعاد مزوّد Gemini استجابة فارغة.',
      detail: `${modelUsed}: empty response text.`,
      isTransient: true,
    });
  }
  return {
    text,
    modelUsed,
    provider: 'gemini',
    usage: {
      promptTokens: response?.usageMetadata?.promptTokenCount,
      outputTokens: response?.usageMetadata?.candidatesTokenCount,
      totalTokens: response?.usageMetadata?.totalTokenCount,
    },
  };
}

/**
 * Generates validated JSON via the active provider (Groq primary, Gemini fallback).
 */
export async function generateJson<T = any>(options: UnifiedGenerateOptions): Promise<{
  data: T;
  text: string;
  modelUsed: string;
  provider: AiProvider;
  usage: AiUsageTokens;
}> {
  const provider = resolveAiProvider();
  if (provider === 'groq') {
    const config: Record<string, any> = {
      responseMimeType: 'application/json',
      ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
      ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
    };
    const { messages, usesVision } = await convertGeminiContentsToGroqMessages(
      options.contents ?? options.prompt ?? '',
      config
    );
    const groqCfg = resolveGroqConfig();
    const res = await callGroqChatCompletions({
      messages,
      model: usesVision ? groqCfg.visionModel : options.fast ? groqCfg.fastModel : groqCfg.model,
      temperature: options.temperature,
      maxCompletionTokens: options.maxCompletionTokens,
      expectsJson: true,
      timeoutMs: options.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS,
    });
    const parsed = parseDefensiveJson<T>(res.text, 'groq');
    return {
      data: parsed,
      text: JSON.stringify(parsed),
      modelUsed: res.modelUsed,
      provider: 'groq',
      usage: res.usage,
    };
  }

  const { generateContentWithAutoDiscovery } = await import('../lib/geminiClient');
  const { response, modelUsed } = await generateContentWithAutoDiscovery(
    () => ({
      contents: options.contents ?? options.prompt ?? '',
      config: {
        responseMimeType: 'application/json',
        ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
        ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
        ...(typeof options.temperature === 'number' ? { temperature: options.temperature } : {}),
        ...(options.maxCompletionTokens ? { maxOutputTokens: options.maxCompletionTokens } : {}),
      },
    }),
    {
      contextLabel: options.contextLabel || 'AiClient:json',
      timeoutMs: options.timeoutMs,
      forceGemini: true,
    } as any
  );
  const parsed = parseDefensiveJson<T>(String(response?.text || ''), 'gemini');
  return {
    data: parsed,
    text: JSON.stringify(parsed),
    modelUsed,
    provider: 'gemini',
    usage: {
      promptTokens: response?.usageMetadata?.promptTokenCount,
      outputTokens: response?.usageMetadata?.candidatesTokenCount,
      totalTokens: response?.usageMetadata?.totalTokenCount,
    },
  };
}

/**
 * Executes a Gemini-shaped request against Groq and returns a Gemini-compatible response object
 * so existing callers across `server/routes/*` require zero contract rewrites.
 */
export async function executeGeminiRequestOnGroq(
  rawParams: Record<string, any>,
  options?: {
    timeoutMs?: number;
    deadlineAtMs?: number;
    fast?: boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<{
  response: {
    text: string;
    candidates: Array<{ content: { role: 'model'; parts: Array<{ text: string }> } }>;
    usageMetadata: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };
  modelUsed: string;
  attemptedModels: AiAttemptDiagnostic[];
}> {
  const cfg = resolveGroqConfig();
  const config = rawParams?.config || {};
  const { messages, usesVision, expectsJson } = await convertGeminiContentsToGroqMessages(
    rawParams?.contents,
    config
  );

  const remainingMs = options?.deadlineAtMs
    ? Math.max(1000, Math.min(options?.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS, options.deadlineAtMs - Date.now()))
    : options?.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS;

  const model = usesVision
    ? cfg.visionModel
    : options?.fast
    ? cfg.fastModel
    : cfg.model;

  const result = await callGroqChatCompletions({
    messages,
    model,
    temperature: typeof config.temperature === 'number' ? config.temperature : undefined,
    maxCompletionTokens:
      typeof config.maxOutputTokens === 'number' && config.maxOutputTokens > 0
        ? Math.max(config.maxOutputTokens, HEALTH_CHECK_MIN_COMPLETION_TOKENS)
        : DEFAULT_GROQ_MAX_COMPLETION_TOKENS,
    expectsJson,
    timeoutMs: remainingMs,
    fetchImpl: options?.fetchImpl,
  });

  // Defensive JSON validation for structured callers
  const finalText = expectsJson
    ? JSON.stringify(parseDefensiveJson(result.text, 'groq'))
    : result.text;

  return {
    response: {
      text: finalText,
      candidates: [
        {
          content: {
            role: 'model',
            parts: [{ text: finalText }],
          },
        },
      ],
      usageMetadata: {
        promptTokenCount: result.usage.promptTokens,
        candidatesTokenCount: result.usage.outputTokens,
        totalTokenCount: result.usage.totalTokens,
      },
    },
    modelUsed: result.modelUsed,
    attemptedModels: [],
  };
}

/**
 * Live diagnostic health probe for `/api/admin/hybrid-ingestion/health`.
 * Probes Groq with a live generation call (`max_completion_tokens: 128`, `"Reply with OK only."`)
 * or Gemini when Gemini is the active provider.
 */
export async function probeAiHealth(options?: {
  timeoutBudgetMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<AiHealthResult> {
  const checkedAt = new Date().toISOString();
  let provider: AiProvider;
  try {
    provider = resolveAiProvider();
  } catch (err: any) {
    const keyInfo = getActiveKeyInfo();
    const code = err instanceof AiClientError ? err.code : 'AI_KEY_MISSING';
    return {
      ok: false,
      provider: keyInfo.provider,
      model: null,
      activeModel: null,
      availableModels: [],
      keyConfigured: false,
      keySource: keyInfo.keySource,
      code,
      errorCode: code,
      error:
        err?.message ||
        'لا يوجد مفتاح مزوّد ذكاء اصطناعي مضبوط على الخادم (GROQ_API_KEY أو GEMINI_API_KEY).',
      detail:
        err instanceof AiClientError
          ? err.detail
          : sanitizeAiErrorMessage(err?.message || err),
      attemptedModels: [],
      checkedAt,
    };
  }

  if (provider === 'groq') {
    const cfg = resolveGroqConfig();
    const availableModels = Array.from(
      new Set([cfg.model, cfg.fastModel, ...(cfg.visionModel ? [cfg.visionModel] : [])])
    );
    const timeoutMs = Math.min(options?.timeoutBudgetMs ?? DEFAULT_GROQ_HEALTH_TIMEOUT_MS, DEFAULT_GROQ_HEALTH_TIMEOUT_MS);

    try {
      const res = await callGroqChatCompletions({
        messages: [{ role: 'user', content: 'Reply with OK only.' }],
        model: cfg.model,
        maxCompletionTokens: HEALTH_CHECK_MIN_COMPLETION_TOKENS,
        timeoutMs,
        fetchImpl: options?.fetchImpl,
      });

      return {
        ok: true,
        provider: 'groq',
        model: res.modelUsed,
        activeModel: res.modelUsed,
        latencyMs: res.latencyMs,
        availableModels,
        keyConfigured: true,
        keySource: 'GROQ_API_KEY',
        attemptedModels: [],
        checkedAt,
      };
    } catch (err: any) {
      const normalized =
        err instanceof AiClientError ? err : normalizeGroqError({ err, model: cfg.model });
      return {
        ok: false,
        provider: 'groq',
        model: null,
        activeModel: null,
        availableModels,
        keyConfigured: Boolean(cfg.apiKey),
        keySource: cfg.apiKey ? 'GROQ_API_KEY' : null,
        code: normalized.code,
        errorCode: normalized.code,
        error: normalized.message,
        detail: normalized.detail,
        attemptedModels: normalized.attemptedModels,
        checkedAt,
        ...(normalized.retryAfter ? { retryAfter: normalized.retryAfter } : {}),
      };
    }
  }

  // Gemini fallback probe
  const startedAt = Date.now();
  const { probeGeminiHealth } = await import('../lib/geminiClient');
  const gemHealth = await probeGeminiHealth({
    timeoutBudgetMs: options?.timeoutBudgetMs,
  });
  const latencyMs = Date.now() - startedAt;

  if (gemHealth.ok) {
    return {
      ok: true,
      provider: 'gemini',
      model: gemHealth.activeModel,
      activeModel: gemHealth.activeModel,
      latencyMs,
      availableModels: gemHealth.availableModels,
      keyConfigured: Boolean(gemHealth.keyConfigured),
      keySource: gemHealth.keySource ?? null,
      attemptedModels: gemHealth.attemptedModels || [],
      checkedAt: gemHealth.checkedAt || checkedAt,
    };
  }

  // Normalize Gemini error codes to unified AI_* codes while preserving detail
  const gemCodeMap: Record<string, AiClientErrorCode> = {
    GEMINI_API_KEY_MISSING: 'AI_KEY_MISSING',
    GEMINI_NOT_CONFIGURED: 'AI_KEY_MISSING',
    GEMINI_INVALID_API_KEY: 'AI_KEY_INVALID',
    GEMINI_KEY_RESTRICTED: 'AI_KEY_RESTRICTED',
    GEMINI_RATE_LIMITED: 'AI_RATE_LIMITED',
    GEMINI_MODEL_UNAVAILABLE: 'AI_MODEL_UNAVAILABLE',
    GEMINI_NETWORK_TIMEOUT: 'AI_UPSTREAM_ERROR',
    GEMINI_TIMEOUT: 'AI_UPSTREAM_ERROR',
  };
  const unifiedCode = gemCodeMap[gemHealth.errorCode || ''] || 'AI_UPSTREAM_ERROR';

  return {
    ok: false,
    provider: 'gemini',
    model: null,
    activeModel: null,
    availableModels: gemHealth.availableModels,
    keyConfigured: Boolean(gemHealth.keyConfigured),
    keySource: gemHealth.keySource ?? null,
    code: unifiedCode,
    errorCode: unifiedCode,
    error: gemHealth.error,
    detail: gemHealth.detail,
    attemptedModels: gemHealth.attemptedModels || [],
    checkedAt: gemHealth.checkedAt || checkedAt,
  };
}
