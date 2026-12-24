import { GoogleGenAI, Schema, ThinkingLevel } from '@google/genai';
import type { AiEngineUsageTokens } from './types';

export const PRIMARY_GEMINI_MODEL =
  String(process.env.GEMINI_PRIMARY_MODEL || '').trim() || 'gemini-4-hydrogen';
export const FALLBACK_GEMINI_MODEL =
  String(process.env.GEMINI_FALLBACK_MODEL || '').trim() || 'gemini-3.5-flash-lite';
export const TTS_GEMINI_MODEL =
  String(process.env.GEMINI_TTS_MODEL || '').trim() || 'gemini-3.8-flash-lite-tts';
export const TRANSCRIBE_GEMINI_MODEL =
  String(process.env.GEMINI_TRANSCRIBE_MODEL || '').trim() || 'gemini-3.5-transcribe';
export const TEXT_MODEL_FALLBACKS = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

export class AiEngineError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly isTransient: boolean;

  constructor(code: string, status: number, message: string, isTransient = false) {
    super(message);
    this.name = 'AiEngineError';
    this.code = code;
    this.status = status;
    this.isTransient = isTransient;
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
  const modelsToTry = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

  let lastError: any = null;

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    const modelName = modelsToTry[mIdx];
    const maxAttemptsForModel = mIdx === 0 ? 2 : 1;
    let activeThinking: ThinkingLevel | undefined =
      modelName === FALLBACK_GEMINI_MODEL ? fallbackThinking : primaryThinking;

    for (let attempt = 1; attempt <= maxAttemptsForModel; attempt++) {
      try {
        const config: Record<string, any> = {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
          ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
        };
        if (activeThinking) {
          config.thinkingConfig = { thinkingLevel: activeThinking };
        }

        const response = await runWithTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: options.contents,
            config,
          }),
          timeoutMs
        );

        const rawText = response.text || '';
        const jsonText = extractBalancedJson(rawText);
        const parsed = JSON.parse(jsonText) as T;
        const usage = response.usageMetadata;

        return {
          data: parsed,
          modelUsed: modelName,
          tokensUsed: {
            promptTokens: usage?.promptTokenCount,
            outputTokens: usage?.candidatesTokenCount,
            totalTokens: usage?.totalTokenCount,
          },
        };
      } catch (err: any) {
        lastError = err;
        const transient = err instanceof AiEngineError ? err.isTransient : isTransientError(err);
        const statusNum = Number(err?.status || err?.code || 0);
        const errMsg = String(err?.message || '').toLowerCase();

        // Automatically downgrade unsupported thinkingLevel before failing
        if (
          statusNum === 400 &&
          (errMsg.includes('thinking') || errMsg.includes('thinkinglevel')) &&
          activeThinking &&
          attempt < maxAttemptsForModel
        ) {
          activeThinking =
            activeThinking === ThinkingLevel.MEDIUM ? ThinkingLevel.LOW : undefined;
          continue;
        }

        // If client error (4xx validation/schema/bad image), fail immediately without retry
        if (statusNum >= 400 && statusNum < 500 && statusNum !== 429) {
          throw new AiEngineError(
            'GEMINI_BAD_REQUEST',
            400,
            'تعذر معالجة المدخلات بواسطة نموذج الذكاء الاصطناعي. يرجى مراجعة النص أو الصورة المرسلة.',
            false
          );
        }

        if (attempt < maxAttemptsForModel && transient) {
          const delayMs = 600 * attempt;
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        break;
      }
    }
  }

  const isRate = Number(lastError?.status || 0) === 429;
  throw new AiEngineError(
    isRate ? 'GEMINI_UPSTREAM_RATE_LIMIT' : 'GEMINI_UNAVAILABLE',
    isRate ? 429 : 503,
    isRate
      ? 'الضغط مرتفع حالياً على خدمة الذكاء الاصطناعي، يرجى المحاولة بعد قليل.'
      : 'تعذر إتمام الطلب عبر محرك الذكاء الاصطناعي حالياً. يرجى المحاولة مجدداً.',
    true
  );
}
