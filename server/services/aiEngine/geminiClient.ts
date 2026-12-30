import { GoogleGenAI, Schema, ThinkingLevel } from '@google/genai';
import type { AiEngineUsageTokens } from './types';
import {
  GeminiAutoDiscoveryError,
  getSharedGeminiClient,
  isGeminiApiKeyConfigured,
  sanitizeGeminiErrorMessage,
} from '../../lib/geminiClient';
import {
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_SECONDARY_MODEL,
  DEFAULT_GEMINI_TRANSCRIBE_MODEL,
  DEFAULT_GEMINI_TTS_MODEL,
  GeminiChainError,
  generateContentWithFallback,
  getGeminiModelChain,
  type AttemptedModelDiagnostic,
} from '../../lib/aiModels';
import {
  AiClientError,
  isAnyAiProviderConfigured,
  resolveAiProviderOrNull,
} from '../aiClient';

export {
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_SECONDARY_MODEL,
  DEFAULT_GEMINI_TRANSCRIBE_MODEL,
  DEFAULT_GEMINI_TTS_MODEL,
  GeminiChainError,
  generateContentWithFallback,
  getGeminiModelChain,
};

export const TEXT_MODEL_FALLBACKS = getGeminiModelChain();
export const PRIMARY_GEMINI_MODEL = TEXT_MODEL_FALLBACKS[0] || DEFAULT_GEMINI_PRIMARY_MODEL;
export const SECONDARY_GEMINI_MODEL = TEXT_MODEL_FALLBACKS[1] || DEFAULT_GEMINI_SECONDARY_MODEL;
export const FALLBACK_GEMINI_MODEL =
  TEXT_MODEL_FALLBACKS[TEXT_MODEL_FALLBACKS.length - 1] || DEFAULT_GEMINI_LITE_MODEL;
export const TTS_GEMINI_MODEL =
  String(process.env.GEMINI_TTS_MODEL || '').trim() || DEFAULT_GEMINI_TTS_MODEL;
export const TRANSCRIBE_GEMINI_MODEL =
  String(process.env.GEMINI_TRANSCRIBE_MODEL || '').trim() || DEFAULT_GEMINI_TRANSCRIBE_MODEL;

export class AiEngineError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly isTransient: boolean;
  public readonly detail?: string;
  public readonly attemptedModels?: AttemptedModelDiagnostic[];

  constructor(
    code: string,
    status: number,
    message: string,
    isTransient = false,
    detail?: string,
    attemptedModels?: AttemptedModelDiagnostic[]
  ) {
    super(message);
    this.name = 'AiEngineError';
    this.code = code;
    this.status = status;
    this.isTransient = isTransient;
    this.detail = detail;
    this.attemptedModels = attemptedModels;
  }
}

export function isGeminiConfigured(): boolean {
  return isAnyAiProviderConfigured();
}

export function getGeminiClient(): GoogleGenAI {
  try {
    return getSharedGeminiClient();
  } catch (err: any) {
    if (err instanceof GeminiAutoDiscoveryError) {
      throw new AiEngineError(
        'GEMINI_NOT_CONFIGURED',
        err.status,
        err.message,
        err.isTransient,
        err.detail,
        err.attemptedModels
      );
    }
    throw err;
  }
}

function extractBalancedJson(rawText: string): string {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('استجابة فارغة من نموذج الذكاء الاصطناعي.');
  }

  const unfenced = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    JSON.parse(unfenced);
    return unfenced;
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const sliced = unfenced.slice(firstBrace, lastBrace + 1);
      JSON.parse(sliced);
      return sliced;
    }
    throw new Error('تعذر تحليل استجابة JSON المنظمة من النموذج.');
  }
}

export interface StructuredGeminiCallOptions {
  systemInstruction: string;
  contents: any[];
  responseSchema: Schema;
  thinkingLevel?: ThinkingLevel;
  fallbackThinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  maxOutputTokens?: number;
}

export interface StructuredGeminiCallResult<T> {
  data: T;
  modelUsed: string;
  tokensUsed: AiEngineUsageTokens;
}

export async function generateStructuredWithGemini<T>(
  options: StructuredGeminiCallOptions
): Promise<StructuredGeminiCallResult<T>> {
  const activeProvider = resolveAiProviderOrNull();
  const ai = activeProvider === 'groq' ? (undefined as unknown as GoogleGenAI) : getGeminiClient();
  const timeoutMs = options.timeoutMs ?? 55000;

  try {
    const { response, modelUsed } = await generateContentWithFallback(
      ai,
      () => {
        const config: Record<string, any> = {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
          ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
        };
        return {
          contents: options.contents,
          config,
        };
      },
      {
        timeoutMs,
        contextLabel: 'AiEngine:structured',
      }
    );

    const rawText = response.text || '';
    const jsonText = extractBalancedJson(rawText);
    const parsed = JSON.parse(jsonText) as T;
    const usage = response.usageMetadata;

    return {
      data: parsed,
      modelUsed,
      tokensUsed: {
        promptTokens: usage?.promptTokenCount,
        outputTokens: usage?.candidatesTokenCount,
        totalTokens: usage?.totalTokenCount,
      },
    };
  } catch (err: any) {
    if (err instanceof AiClientError) {
      throw new AiEngineError(
        err.code,
        err.status,
        err.message,
        err.isTransient,
        err.detail,
        err.attemptedModels
      );
    }
    if (err instanceof GeminiChainError) {
      throw new AiEngineError(
        err.code,
        err.status,
        err.message,
        err.isTransient,
        err.detail,
        err.attemptedModels
      );
    }
    if (err instanceof AiEngineError) {
      throw err;
    }
    throw new AiEngineError(
      'GEMINI_UNAVAILABLE',
      503,
      sanitizeGeminiErrorMessage(err?.message || err) ||
        'تعذر إتمام الطلب عبر محرك الذكاء الاصطناعي حالياً. يرجى المحاولة مجدداً.',
      true
    );
  }
}
