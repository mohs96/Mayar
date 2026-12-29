import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import type {
  MistakeCategory,
  MistakeRetestPackResponse,
  MistakeRetestSubmitResponse,
  MistakesListResponse,
  PaperGradeResponse,
  StartCueResponse,
  TwinExercisePayload,
} from '../../shared/activeThinkingTypes';

export class ActiveThinkingApiError extends Error {
  code?: string;
  detail?: string;
  status: number;
  constructor(message: string, status: number, code?: string, detail?: string) {
    super(message);
    this.name = 'ActiveThinkingApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) {
    throw new ActiveThinkingApiError(
      data?.error || 'حدث خطأ أثناء تنفيذ الطلب الذكي.',
      res.status,
      data?.code,
      data?.detail
    );
  }
  return data as T;
}

export async function requestStartCue(payload: {
  exerciseId: string;
  statement?: string;
  steps?: any[];
  commonMistake?: string;
}): Promise<StartCueResponse> {
  return postJson<StartCueResponse>('/api/student/active-thinking/start-cue', payload);
}

export async function requestTwinQuestion(exerciseId: string): Promise<TwinExercisePayload> {
  return postJson<TwinExercisePayload>('/api/student/active-thinking/twin-question', {
    exerciseId,
  });
}

export async function submitNotebookPaperForGrading(payload: {
  mode?: 'exercise' | 'freeform';
  exerciseId?: string | null;
  subjectTopicAr?: string;
  questionHintText?: string;
  customProblem?: {
    statement: string;
    finalAnswer: string;
    steps?: any[];
    unitId: string;
    chapterId: string;
    marks?: number;
  };
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}): Promise<PaperGradeResponse> {
  return postJson<PaperGradeResponse>('/api/student/active-thinking/grade-paper', payload);
}

export async function submitFreeformPaperForGrading(payload: {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  subjectTopicAr?: string;
  questionHintText?: string;
}): Promise<PaperGradeResponse> {
  return submitNotebookPaperForGrading({
    mode: 'freeform',
    imageBase64: payload.imageBase64,
    mimeType: payload.mimeType,
    subjectTopicAr: payload.subjectTopicAr?.trim() || undefined,
    questionHintText: payload.questionHintText?.trim() || undefined,
  });
}

export async function fetchPersonalMistakes(): Promise<MistakesListResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/student/active-thinking/mistakes', { headers });
  const data = await parseJsonResponse(res);
  if (!res.ok) {
    throw new ActiveThinkingApiError(
      data?.error || 'تعذر تحميل سجل الأخطاء الحيّ.',
      res.status,
      data?.code,
      data?.detail
    );
  }
  return data as MistakesListResponse;
}

export async function requestMistakeRetestPack(payload?: {
  mistakeIds?: string[];
  maxCount?: number;
}): Promise<MistakeRetestPackResponse> {
  return postJson<MistakeRetestPackResponse>(
    '/api/student/active-thinking/mistakes/retest-pack',
    payload || {}
  );
}

export async function submitMistakeRetestResults(
  results: Array<{ mistakeId: string; isCorrect: boolean }>
): Promise<MistakeRetestSubmitResponse> {
  return postJson<MistakeRetestSubmitResponse>(
    '/api/student/active-thinking/mistakes/retest-submit',
    { results }
  );
}

/**
 * Non-blocking hook fired when student misses a Quizlet question with a known common mistake.
 */
export function logMistakeSignal(payload: {
  unitId: string;
  chapterId: string;
  lessonTitle?: string;
  exerciseId?: string | null;
  category?: MistakeCategory;
  titleAr?: string;
  whatWentWrongAr: string;
  howToAvoidAr?: string;
  textbookId?: string;
}): void {
  void (async () => {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization && !headers.authorization) return;
      await fetch('/api/student/active-thinking/mistakes/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(payload),
      });
    } catch {
      // Non-blocking background log
    }
  })();
}
