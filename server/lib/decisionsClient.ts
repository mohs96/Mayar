import { GoogleGenAI } from '@google/genai';

/**
 * Dedicated server-side Gemini Decisions API client (`v1beta`).
 * ALWAYS uses bare `model: "gemini-decision-2"` and `User-Agent: "aistudio-build"`.
 * Never called from browser code; never returns simulated fallback answers.
 */
export const GEMINI_DECISION_MODEL = 'gemini-decision-2' as const;

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

export class DecisionsApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly detail?: string;

  constructor(params: { status: number; code: string; message: string; detail?: string }) {
    super(params.message);
    this.name = 'DecisionsApiError';
    this.status = params.status;
    this.code = params.code;
    this.detail = params.detail;
  }
}

export function getDecisionsClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new DecisionsApiError({
      status: 503,
      code: 'GEMINI_NOT_CONFIGURED',
      message: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم لتشغيل محرك القرار الذكي.',
    });
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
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

export function sanitizeDecisionErrorDetail(raw: unknown, maxLen = 240): string {
  return String(raw || '')
    .replace(/AIza[0-9A-Za-z\-_]{15,}/g, '[REDACTED_KEY]')
    .replace(/key=[0-9A-Za-z\-_]{10,}/gi, 'key=[REDACTED]')
    .replace(/Bearer\s+[0-9A-Za-z\-_.]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function mapDecisionsApiError(err: unknown): DecisionsApiError {
  if (err instanceof DecisionsApiError) return err;
  const e = (err || {}) as Record<string, any>;
  const statusCandidate = Number(e.status || e.statusCode || e?.error?.code);
  const status =
    Number.isInteger(statusCandidate) && statusCandidate >= 400 && statusCandidate <= 599
      ? statusCandidate
      : 502;
  const rawMessage = String(e.message || '');
  const safeDetail = sanitizeDecisionErrorDetail(rawMessage);
  const lower = rawMessage.toLowerCase();

  if (
    status === 400 &&
    (lower.includes('safety') ||
      lower.includes('prohibited_content') ||
      lower.includes('blocklist') ||
      lower.includes('content_blocked') ||
      lower.includes('image_safety'))
  ) {
    return new DecisionsApiError({
      status: 400,
      code: 'INPUT_BLOCKED',
      message: 'تم رفض المدخلات بواسطة مرشح الأمان. يرجى مراجعة النص أو الصورة والمحاولة مجدداً.',
      detail: safeDetail,
    });
  }

  if (status === 401 || status === 403) {
    return new DecisionsApiError({
      status,
      code: 'GEMINI_INVALID_API_KEY',
      message: 'مفتاح Gemini API غير صالح أو لا يمتلك صلاحية الوصول إلى Decisions API.',
      detail: safeDetail,
    });
  }

  if (status === 429) {
    return new DecisionsApiError({
      status: 429,
      code: 'GEMINI_RATE_LIMITED',
      message: 'تم تجاوز حد الطلبات المؤقت لخدمة التقييم الذكي. حاول بعد لحظات.',
      detail: safeDetail,
    });
  }

  return new DecisionsApiError({
    status,
    code: 'DECISIONS_API_ERROR',
    message: 'تعذر إتمام التقييم الفوري عبر محرك القرار الذكي.',
    detail: safeDetail,
  });
}
