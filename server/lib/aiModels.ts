import type { GoogleGenAI } from '@google/genai';
import {
  buildCandidateModelChain,
  classifyGeminiError,
  DEFAULT_GEMINI_EMBEDDING_MODEL as CLIENT_EMBEDDING_MODEL,
  DEFAULT_GEMINI_LITE_MODEL as CLIENT_LITE_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL as CLIENT_PRIMARY_MODEL,
  DEFAULT_GEMINI_SECONDARY_MODEL as CLIENT_SECONDARY_MODEL,
  DEFAULT_GEMINI_TRANSCRIBE_MODEL as CLIENT_TRANSCRIBE_MODEL,
  DEFAULT_GEMINI_TTS_MODEL as CLIENT_TTS_MODEL,
  extractGeminiErrorCode,
  extractGeminiErrorStatus,
  GeminiAutoDiscoveryError,
  generateContentWithAutoDiscovery,
  isInvalidKeyError,
  isModelNotFoundErr,
  isRateOrTransientErr,
  isRetiredModelId,
  normalizeModelId,
  SAFE_DISCOVERY_FALLBACK_MODELS,
  sanitizeGeminiErrorMessage,
} from './geminiClient';

/**
 * Compatibility facade over `server/lib/geminiClient.ts` (single source of truth).
 * Preserves all existing exported symbols for legacy callers while delegating
 * key/model resolution, retired-model filtering, error classification, and
 * secret redaction to `geminiClient.ts`.
 */

export const DEFAULT_GEMINI_PRIMARY_MODEL = CLIENT_PRIMARY_MODEL;
export const DEFAULT_GEMINI_SECONDARY_MODEL = CLIENT_SECONDARY_MODEL;
export const DEFAULT_GEMINI_LITE_MODEL = CLIENT_LITE_MODEL;
export const DEFAULT_GEMINI_TTS_MODEL = CLIENT_TTS_MODEL;
export const DEFAULT_GEMINI_TRANSCRIBE_MODEL = CLIENT_TRANSCRIBE_MODEL;
export const DEFAULT_GEMINI_EMBEDDING_MODEL = CLIENT_EMBEDDING_MODEL;

export const DEFAULT_GEMINI_MODEL_CHAIN: readonly string[] = SAFE_DISCOVERY_FALLBACK_MODELS;

export interface AttemptedModelDiagnostic {
  model: string;
  status: number | null;
  code?: string;
  message: string;
}

export type GeminiChainErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_API_KEY_MISSING'
  | 'GEMINI_INVALID_API_KEY'
  | 'GEMINI_KEY_RESTRICTED'
  | 'GEMINI_QUOTA_EXCEEDED'
  | 'GEMINI_MODEL_NOT_FOUND'
  | 'GEMINI_BAD_REQUEST'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_NETWORK_TIMEOUT'
  | 'GEMINI_UNAVAILABLE'
  | 'GEMINI_UPSTREAM_ERROR';

export function sanitizeUpstreamErrorMessage(raw: unknown, maxLen = 220): string {
  return sanitizeGeminiErrorMessage(raw, maxLen);
}

export function extractErrorStatus(err: any): number | null {
  return extractGeminiErrorStatus(err);
}

export function extractErrorCode(err: any): string | undefined {
  return extractGeminiErrorCode(err);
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
      ok: false,
      code: this.code,
      error: this.message,
      detail: this.detail,
      attemptedModels: this.attemptedModels,
    };
  }
}

export function normalizeGeminiModelId(raw?: string | null): string {
  return normalizeModelId(raw);
}

export function isRetiredGeminiModel(modelId: string): boolean {
  return isRetiredModelId(modelId);
}

export function getGeminiModelChain(preferredEnvModel?: string | string[]): string[] {
  return buildCandidateModelChain(preferredEnvModel);
}

export function isInvalidApiKeyError(err: any): boolean {
  return isInvalidKeyError(err);
}

export function isModelNotFoundError(err: any): boolean {
  return isModelNotFoundErr(err);
}

export function isQuotaOrTransientError(err: any): boolean {
  return isRateOrTransientErr(err);
}

function mapAutoDiscoveryErrorToChainError(err: GeminiAutoDiscoveryError): GeminiChainError {
  const codeMap: Record<string, GeminiChainErrorCode> = {
    GEMINI_API_KEY_MISSING: 'GEMINI_NOT_CONFIGURED',
    GEMINI_NOT_CONFIGURED: 'GEMINI_NOT_CONFIGURED',
    GEMINI_INVALID_API_KEY: 'GEMINI_INVALID_API_KEY',
    GEMINI_KEY_RESTRICTED: 'GEMINI_KEY_RESTRICTED',
    GEMINI_RATE_LIMITED: 'GEMINI_QUOTA_EXCEEDED',
    GEMINI_MODEL_UNAVAILABLE:
      err.attemptedModels.length > 0 &&
      err.attemptedModels.every((a) => a.status === 404 || a.code === 'NOT_FOUND')
        ? 'GEMINI_MODEL_NOT_FOUND'
        : 'GEMINI_UNAVAILABLE',
    GEMINI_BAD_REQUEST: 'GEMINI_BAD_REQUEST',
    GEMINI_NETWORK_TIMEOUT: 'GEMINI_TIMEOUT',
    GEMINI_TIMEOUT: 'GEMINI_TIMEOUT',
    GEMINI_UPSTREAM_ERROR: 'GEMINI_UNAVAILABLE',
  };

  return new GeminiChainError({
    code: codeMap[err.code] || 'GEMINI_UNAVAILABLE',
    status: err.status,
    message: err.message,
    detail: err.detail,
    attemptedModels: err.attemptedModels,
    isTransient: err.isTransient,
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

export async function generateContentWithFallback(
  ai: GoogleGenAI | undefined,
  paramsBuilder: (model: string) => Record<string, any>,
  options?: GenerateContentFallbackOptions
): Promise<GenerateContentFallbackResult<any>> {
  try {
    return await generateContentWithAutoDiscovery(paramsBuilder, {
      ...(ai ? { ai } : {}),
      preferredModels: options?.preferredModels,
      timeoutMs: options?.timeoutMs,
      perModelTimeoutMs: options?.perModelTimeoutMs,
      contextLabel: options?.contextLabel || 'GeminiCall',
    });
  } catch (err: any) {
    if (err instanceof GeminiAutoDiscoveryError) {
      throw mapAutoDiscoveryErrorToChainError(err);
    }
    throw err;
  }
}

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
      const classified = classifyGeminiError(err);

      if (isInvalidApiKeyError(err)) {
        const diag: AttemptedModelDiagnostic = { model, status, code: classified.code, message: safeMsg };
        attemptedModels.push(diag);
        console.error(`[${label}] Invalid/restricted Gemini API key:`, diag);
        throw new GeminiChainError({
          code: classified.code === 'GEMINI_KEY_RESTRICTED' ? 'GEMINI_KEY_RESTRICTED' : 'GEMINI_INVALID_API_KEY',
          status: classified.status,
          message: classified.message,
          detail: `${model}: ${status ?? classified.code} (${safeMsg})`,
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
        if (classified.code === 'GEMINI_BAD_REQUEST') {
          throw new GeminiChainError({
            code: 'GEMINI_BAD_REQUEST',
            status: classified.status,
            message: classified.message,
            detail: `${model}: ${status ?? 400} (${safeMsg})`,
            attemptedModels,
            isTransient: false,
          });
        }
        break;
      }
    }
  }

  const classified = classifyGeminiError(lastError);
  const detail =
    attemptedModels
      .map((a) => `${a.model}: ${a.status ?? a.code ?? 'ERR'} (${a.message.slice(0, 90)})`)
      .join(' | ') || sanitizeUpstreamErrorMessage(lastError?.message || lastError);

  const codeMap: Record<string, GeminiChainErrorCode> = {
    GEMINI_API_KEY_MISSING: 'GEMINI_NOT_CONFIGURED',
    GEMINI_INVALID_API_KEY: 'GEMINI_INVALID_API_KEY',
    GEMINI_KEY_RESTRICTED: 'GEMINI_KEY_RESTRICTED',
    GEMINI_RATE_LIMITED: 'GEMINI_QUOTA_EXCEEDED',
    GEMINI_MODEL_UNAVAILABLE: 'GEMINI_MODEL_NOT_FOUND',
    GEMINI_BAD_REQUEST: 'GEMINI_BAD_REQUEST',
    GEMINI_NETWORK_TIMEOUT: 'GEMINI_TIMEOUT',
    GEMINI_TIMEOUT: 'GEMINI_TIMEOUT',
    GEMINI_UPSTREAM_ERROR: 'GEMINI_UNAVAILABLE',
  };

  throw new GeminiChainError({
    code: codeMap[classified.code] || 'GEMINI_UNAVAILABLE',
    status: classified.status,
    message: classified.message,
    detail,
    attemptedModels,
    isTransient: classified.isTransient,
  });
}
