import { auth } from '../firebase/config';

/**
 * Utility functions for safe API calls and JSON parsing.
 * Prevents "Unexpected token '<', <html>..." errors when the server returns HTML (e.g. 404, 502, or error pages).
 */

export async function getAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Leave header unset if token fetch fails; server will return 401 cleanly
    }
  }
  return headers;
}

export async function parseJsonResponse<T = any>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  
  if (!contentType.includes('application/json')) {
    const text = await response.text().catch(() => '');
    if (text.trim().startsWith('<') || text.includes('<html')) {
      throw new Error(`استجابة غير متوقعة من الخادم (رمز الحالة: ${response.status})`);
    }
    throw new Error(text || `استجابة غير صالحة من الخادم (رمز الحالة: ${response.status})`);
  }

  try {
    return await response.json();
  } catch (err: any) {
    throw new Error(`فشل في معالجة بيانات الاستجابة من الخادم (رمز الحالة: ${response.status})`);
  }
}

export function isTransientConnectionError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { name?: string; code?: string; message?: string };
  const code = String(anyErr.code || '').toLowerCase();
  const name = String(anyErr.name || '').toLowerCase();
  const msg = String(anyErr.message || err || '').toLowerCase();

  if (
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    code === 'invalid-argument' ||
    code === 'not-found' ||
    code === 'already-exists'
  ) {
    return false;
  }

  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'network-request-failed'
  ) {
    return true;
  }

  if (name === 'typeerror' && (msg.includes('fetch') || msg.includes('network') || msg.includes('load failed'))) {
    return true;
  }

  return (
    msg.includes('connection failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('the client is offline') ||
    msg.includes('load failed') ||
    msg.includes('unavailable') ||
    msg.includes('transport errored')
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryOnTransientError<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 450
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (attempt >= maxRetries || isOffline || !isTransientConnectionError(err)) {
        throw err;
      }
      await waitMs(baseDelayMs * Math.pow(2, attempt));
    }
  }
  throw lastError;
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  maxRetries = 2,
  baseDelayMs = 450
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(input, init);
      const isRetryableStatus = res.status === 502 || res.status === 503 || res.status === 504;
      if (!isRetryableStatus || attempt >= maxRetries) {
        return res;
      }
      await waitMs(baseDelayMs * Math.pow(2, attempt));
    } catch (err) {
      lastError = err;
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (attempt >= maxRetries || isOffline || !isTransientConnectionError(err)) {
        throw err;
      }
      await waitMs(baseDelayMs * Math.pow(2, attempt));
    }
  }
  throw lastError;
}

