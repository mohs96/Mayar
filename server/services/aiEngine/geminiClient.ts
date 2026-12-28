import { GoogleGenAI, Schema, ThinkingLevel } from '@google/genai';
import type { AiEngineUsageTokens } from './types';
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

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

export function isGeminiConfigured(): boolean {
  return Boolean(String(process.env.GEMINI_API_KEY || '').trim());
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new AiEngineError(
      'GEMINI_NOT_CONFIGURED',
      503,
      'خدمة الذكاء الاصطناعي غير مهيأة حالياً لعدم توفر مفتاح الخادم.',
      false
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function isTransientError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('unavailable') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function extractBalancedJson(rawText: string): string {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('استجابة فارغة من نموذج الذكاء الاصطناعي.');
  }

  // Strip optional code fences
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

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new AiEngineError('GEMINI_TIMEOUT', 504, 'انتهت مهلة الاتصال بمحرك الذكاء الاصطناعي.', true));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function generateStructuredWithGemini<T>(
  options: StructuredGeminiCallOptions
): Promise<StructuredGeminiCallResult<T>> {
  const ai = getGeminiClient();
  const timeoutMs = options.timeoutMs ?? 55000;
  const primaryThinking = options.thinkingLevel ?? ThinkingLevel.LOW;
  const fallbackThinking = options.fallbackThinkingLevel ?? ThinkingLevel.MINIMAL;

  try {
    const { response, modelUsed } = await generateContentWithFallback(
      ai,
      (modelName) => {
        const activeThinking: ThinkingLevel | undefined =
          modelName === FALLBACK_GEMINI_MODEL ? fallbackThinking : primaryThinking;
        const config: Record<string, any> = {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
          ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
        };
        if (activeThinking) {
          config.thinkingConfig = { thinkingLevel: activeThinking };
        }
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
      err?.message || 'تعذر إتمام الطلب عبر محرك الذكاء الاصطناعي حالياً. يرجى المحاولة مجدداً.',
      true
    );
  }
}
