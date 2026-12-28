import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { enqueueOfflineEvent } from '../lib/offlineSyncQueue';
import type {
  DailyMinutesOption,
  DiagnosticResponse,
  DiagnosticSubmitAnswer,
  DiagnosticSubmitResponse,
  PracticeSignalPayload,
  StudentTrack,
  StudyOsStateResponse,
} from '../../shared/studyOsTypes';

const CACHE_KEY = 'miyar_study_os_cache_v1';

export class StudyOsApiError extends Error {
  code?: string;
  detail?: string;
  status: number;
  constructor(message: string, status: number, code?: string, detail?: string) {
    super(message);
    this.name = 'StudyOsApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function readStudyOsCache(): StudyOsStateResponse | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'scoreBreakdown' in parsed) {
      return parsed as StudyOsStateResponse;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStudyOsCache(state: StudyOsStateResponse | null): void {
  try {
    if (!state) localStorage.removeItem(CACHE_KEY);
    else localStorage.setItem(CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
      ...(init?.headers || {}),
    },
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) {
    throw new StudyOsApiError(
      data?.error || 'حدث خطأ أثناء الاتصال بخدمة الخطة الدراسية.',
      res.status,
      data?.code,
      data?.detail
    );
  }
  return data as T;
}

export async function fetchStudyOsState(): Promise<StudyOsStateResponse> {
  const data = await requestJson<StudyOsStateResponse>('/api/student/study-os/state');
  writeStudyOsCache(data);
  return data;
}

export async function submitStudyOsOnboarding(payload: {
  textbookId: string;
  studentTrack: StudentTrack;
  dailyMinutes: DailyMinutesOption;
  examDateIso: string;
}): Promise<StudyOsStateResponse> {
  const data = await requestJson<StudyOsStateResponse>('/api/student/study-os/onboarding', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  writeStudyOsCache(data);
  return data;
}

export async function fetchStudyOsDiagnostic(textbookId: string): Promise<DiagnosticResponse> {
  const qs = textbookId ? `?textbookId=${encodeURIComponent(textbookId)}` : '';
  return requestJson<DiagnosticResponse>(`/api/student/study-os/diagnostic${qs}`);
}

export async function submitStudyOsDiagnostic(payload: {
  textbookId: string;
  answers: DiagnosticSubmitAnswer[];
}): Promise<DiagnosticSubmitResponse> {
  const data = await requestJson<DiagnosticSubmitResponse>('/api/student/study-os/diagnostic/submit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (data?.state) writeStudyOsCache(data.state);
  return data;
}

export async function toggleStudyOsTaskComplete(
  taskId: string,
  performancePct?: number
): Promise<StudyOsStateResponse> {
  const data = await requestJson<StudyOsStateResponse>('/api/student/study-os/mission/complete-task', {
    method: 'POST',
    body: JSON.stringify({ taskId, performancePct }),
  });
  writeStudyOsCache(data);
  return data;
}

export async function replanStudyOsMission(payload: {
  dailyMinutes?: DailyMinutesOption;
  examDateIso?: string;
  studentTrack?: StudentTrack;
}): Promise<StudyOsStateResponse> {
  const data = await requestJson<StudyOsStateResponse>('/api/student/study-os/mission/replan', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  writeStudyOsCache(data);
  return data;
}

/**
 * Non-blocking practice signal hook called from QuizletStudySuite
 * so the student's Expected Ministerial Score & Weak-Point Radar update live.
 */
export function sendStudyOsPracticeSignal(payload: PracticeSignalPayload): void {
  void (async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueueOfflineEvent({
        endpoint: '/api/student/study-os/practice-signal',
        payload: payload as unknown as Record<string, any>,
      });
      return;
    }
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization && !headers.authorization) return;
      const res = await fetch('/api/student/study-os/practice-signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        if (res.status >= 500) {
          await enqueueOfflineEvent({
            endpoint: '/api/student/study-os/practice-signal',
            payload: payload as unknown as Record<string, any>,
          });
        }
        return;
      }
      const data = await parseJsonResponse(res);
      if (data?.scoreBreakdown) {
        const cached = readStudyOsCache();
        if (cached) {
          writeStudyOsCache({
            ...cached,
            scoreBreakdown: data.scoreBreakdown,
          });
        }
      }
    } catch {
      await enqueueOfflineEvent({
        endpoint: '/api/student/study-os/practice-signal',
        payload: payload as unknown as Record<string, any>,
      });
    }
  })();
}
