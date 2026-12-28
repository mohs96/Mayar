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

async function parseHybridResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const data: any = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : null;

  if (!res.ok) {
    throw new HybridApiError({
      status: res.status,
      code: String(data?.code || `HTTP_${res.status}`),
      message: String(
        data?.error || data?.message || `فشل الطلب إلى الخادم (HTTP ${res.status}).`
      ),
      detail: data?.detail ? String(data.detail) : undefined,
      attemptedModels: Array.isArray(data?.attemptedModels)
        ? data.attemptedModels
        : undefined,
    });
  }
  if (!data) {
    throw new HybridApiError({
      status: res.status,
      code: 'INVALID_JSON_RESPONSE',
      message: 'استجابة غير متوقعة من الخادم.',
    });
  }
  return data as T;
}

export async function probeHybridGeminiHealth(): Promise<GeminiHealthResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/hybrid-ingestion/health', {
    method: 'GET',
    headers,
  });
  const data = await res.json().catch(() => null);
  if (data && typeof data.ok === 'boolean') {
    return data as GeminiHealthResponse;
  }
  throw new HybridApiError({
    status: res.status,
    code: String(data?.code || `HTTP_${res.status}`),
    message: String(data?.error || 'تعذر فحص اتصال Gemini.'),
    detail: data?.detail,
  });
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
