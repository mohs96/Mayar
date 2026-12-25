import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import type { StudentCognitiveProfile } from '../lib/cortex/neuralEngine';

interface CortexProfileResponse {
  initialized: boolean;
  profile: StudentCognitiveProfile | null;
}

/**
 * Fetches the authenticated student's own cognitive profile from Miyar Cortex.
 * Returns null cleanly if uninitialized or temporarily unreachable so UI stays resilient.
 */
export async function getMyCortexProfile(): Promise<StudentCognitiveProfile | null> {
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return null;
    const res = await fetch('/api/cortex/profile/me', { method: 'GET', headers });
    if (!res.ok) return null;
    const data = await parseJsonResponse<CortexProfileResponse>(res);
    return data?.profile || null;
  } catch {
    return null;
  }
}

/**
 * Fetches a specific student's cognitive profile (authorized server-side for
 * owner, teachers/admins, or actively linked parents).
 */
export async function getStudentCortexProfile(
  studentId: string
): Promise<StudentCognitiveProfile | null> {
  if (!studentId) return null;
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return null;
    const res = await fetch(`/api/cortex/profile/${encodeURIComponent(studentId)}`, {
      method: 'GET',
      headers,
    });
    if (!res.ok) return null;
    const data = await parseJsonResponse<CortexProfileResponse>(res);
    return data?.profile || null;
  } catch {
    return null;
  }
}

export const cortexProfileService = {
  getMyCortexProfile,
  getStudentCortexProfile,
};
