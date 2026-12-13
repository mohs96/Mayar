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
