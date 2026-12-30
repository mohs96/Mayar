import { getAuthHeaders } from '../lib/api';
import type {
  GeminiAttemptDiagnostic,
  GeminiHealthResponse,
  HybridReviewResponse,
  QuizletStudyPayload,
  SmartBatchIngestRequest,
  SmartBatchIngestResponse,
} from '../../shared/smartCurriculumTypes';

export class HybridApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly detail?: string;
  public readonly attemptedModels?: GeminiAttemptDiagnostic[];

  constructor(params: {
    status: number;
    code: string;
    message: string;
    detail?: string;
    attemptedModels?: GeminiAttemptDiagnostic[];
  }) {
    super(params.message);
    this.name = 'HybridApiError';
    this.status = params.status;
    this.code = params.code;
    this.detail = params.detail;
    this.attemptedModels = params.attemptedModels;
  }
}

function tryParseJson(rawText: string): any {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

async function parseHybridResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text().catch(() => '');
  const data: any = tryParseJson(rawText);

  if (!res.ok) {
    if (data && typeof data === 'object') {
      throw new HybridApiError({
        status: res.status,
        code: String(data.code || data.errorCode || `HTTP_${res.status}`),
        message: String(
          data.error || data.message || `فشل الطلب إلى الخادم (HTTP ${res.status}).`
        ),
        detail: data.detail ? String(data.detail) : undefined,
        attemptedModels: Array.isArray(data.attemptedModels)
          ? data.attemptedModels
          : undefined,
      });
    }
    throw new HybridApiError({
      status: res.status,
      code: `NON_JSON_HTTP_${res.status}`,
      message: `الخادم أعاد استجابة غير متوقعة (${res.status})`,
      detail: rawText.slice(0, 240) || undefined,
    });
  }
  if (!data) {
    throw new HybridApiError({
      status: res.status,
      code: `NON_JSON_HTTP_${res.status}`,
      message: `الخادم أعاد استجابة غير متوقعة (${res.status})`,
      detail: rawText.slice(0, 240) || undefined,
    });
  }
  return data as T;
}

export async function probeHybridGeminiHealth(): Promise<GeminiHealthResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/hybrid-ingestion/health', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const rawText = await res.text().catch(() => '');
  const data = tryParseJson(rawText);
  if (data && typeof data === 'object' && typeof data.ok === 'boolean') {
    const resolvedModel = data.model ?? data.activeModel ?? null;
    const resolvedCode = data.code ?? data.errorCode;
    return {
      ok: data.ok,
      provider: data.provider === 'groq' || data.provider === 'gemini' ? data.provider : null,
      model: resolvedModel,
      activeModel: data.activeModel ?? resolvedModel,
      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
      availableModels: Array.isArray(data.availableModels) ? data.availableModels : [],
      keyConfigured: typeof data.keyConfigured === 'boolean' ? data.keyConfigured : undefined,
      keySource: data.keySource ?? null,
      code: resolvedCode ? String(resolvedCode) : undefined,
      errorCode: resolvedCode ? String(resolvedCode) : undefined,
      error: data.error ? String(data.error) : undefined,
      detail: data.detail ? String(data.detail) : undefined,
      retryAfter: data.retryAfter ? String(data.retryAfter) : undefined,
      attemptedModels: Array.isArray(data.attemptedModels) ? data.attemptedModels : [],
      checkedAt: data.checkedAt ? String(data.checkedAt) : new Date().toISOString(),
    };
  }
  if (!data) {
    return {
      ok: false,
      provider: null,
      model: null,
      activeModel: null,
      availableModels: [],
      code: `NON_JSON_HTTP_${res.status}`,
      errorCode: `NON_JSON_HTTP_${res.status}`,
      error: `الخادم أعاد استجابة غير متوقعة (${res.status})`,
      detail: rawText.slice(0, 240) || undefined,
      attemptedModels: [],
      checkedAt: new Date().toISOString(),
    };
  }
  const fallbackCode = String(data.code || data.errorCode || `HTTP_${res.status}`);
  return {
    ok: false,
    provider: data.provider === 'groq' || data.provider === 'gemini' ? data.provider : null,
    model: null,
    activeModel: null,
    availableModels: [],
    code: fallbackCode,
    errorCode: fallbackCode,
    error: String(data.error || data.message || `تعذر فحص اتصال مزوّد الذكاء الاصطناعي (HTTP ${res.status}).`),
    detail: data.detail ? String(data.detail) : undefined,
    attemptedModels: Array.isArray(data.attemptedModels) ? data.attemptedModels : [],
    checkedAt: data.checkedAt ? String(data.checkedAt) : new Date().toISOString(),
  };
}

export async function createHybridChapter(params: {
  textbookId: string;
  title: string;
  unitCode?: string;
  summary?: string;
}): Promise<{ ok: true; chapter: any }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/hybrid-ingestion/chapters', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  return parseHybridResponse(res);
}

export async function submitHybridBatch(
  payload: SmartBatchIngestRequest
): Promise<SmartBatchIngestResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/hybrid-ingestion/batch', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseHybridResponse<SmartBatchIngestResponse>(res);
}

export async function fetchHybridReview(
  chapterUnitId: string,
  textbookId?: string
): Promise<HybridReviewResponse> {
  const headers = await getAuthHeaders();
  const q = textbookId ? `?textbookId=${encodeURIComponent(textbookId)}` : '';
  const res = await fetch(
    `/api/admin/hybrid-ingestion/review/${encodeURIComponent(chapterUnitId)}${q}`,
    {
      method: 'GET',
      headers,
    }
  );
  return parseHybridResponse<HybridReviewResponse>(res);
}

export async function updateHybridItem(
  kind: 'chunk' | 'exercise' | 'solution' | 'flashcard' | 'unit',
  id: string,
  patch: Record<string, any>
): Promise<{ ok: true; item: any }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/hybrid-ingestion/items/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patch),
    }
  );
  return parseHybridResponse(res);
}

export async function deleteHybridItem(
  kind: 'chunk' | 'exercise' | 'solution' | 'flashcard' | 'unit',
  id: string
): Promise<{ ok: true; deletedId: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/hybrid-ingestion/items/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers,
    }
  );
  return parseHybridResponse(res);
}

export async function generateHybridChapterSummary(
  chapterUnitId: string
): Promise<{ ok: true; modelUsed: string; summary: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/hybrid-ingestion/chapter-summary', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ chapterUnitId }),
  });
  return parseHybridResponse(res);
}

export async function publishHybridChapter(params: {
  chapterUnitId?: string;
  textbookId?: string;
}): Promise<{ ok: true; publishedUnits: number; publishedExercises?: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/hybrid-ingestion/publish', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  return parseHybridResponse(res);
}

export async function fetchChapterStudySuite(
  chapterId: string
): Promise<QuizletStudyPayload> {
  const res = await fetch(
    `/api/curriculum/chapters/${encodeURIComponent(chapterId)}/study-suite`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    }
  );
  return parseHybridResponse<QuizletStudyPayload>(res);
}
