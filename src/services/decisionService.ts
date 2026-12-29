import { auth } from '../firebase/config';
import { getSupabaseClient } from '../lib/supabase/client';
import type {
  ClassifyQuestionRequest,
  ClassifyQuestionResponse,
  EvaluateSolutionRequest,
  EvaluateSolutionResponse,
} from '../../shared/decisionTypes';

async function getBearerToken(): Promise<string> {
  if (auth.currentUser) {
    return auth.currentUser.getIdToken();
  }
  const sb = getSupabaseClient();
  if (sb) {
    const { data } = await sb.auth.getSession();
    if (data?.session?.access_token) {
      return data.session.access_token;
    }
  }
  throw new Error('يرجى تسجيل الدخول للمتابعة.');
}

async function postDecision<T>(url: string, body: unknown): Promise<T> {
  const token = await getBearerToken();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: Error & { status?: number; code?: string; detail?: string } = new Error(
      data?.error || 'تعذر تنفيذ الفحص حالياً.'
    );
    err.status = res.status;
    err.code = data?.code;
    err.detail = data?.detail;
    throw err;
  }
  return data as T;
}

export function evaluateSolutionWithDecisions(
  payload: EvaluateSolutionRequest
): Promise<EvaluateSolutionResponse> {
  return postDecision<EvaluateSolutionResponse>('/api/decisions/evaluate-solution', payload);
}

export function classifyQuestionWithDecisions(
  payload: ClassifyQuestionRequest
): Promise<ClassifyQuestionResponse> {
  return postDecision<ClassifyQuestionResponse>('/api/decisions/classify-question', payload);
}
