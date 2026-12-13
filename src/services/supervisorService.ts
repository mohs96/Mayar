import { auth } from '../firebase/config';

async function authHeaders() {
  const user = auth.currentUser;
  if (!user) throw new Error('يرجى تسجيل الدخول أولاً.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function handleJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const supervisorService = {
  async getScope() {
    const res = await fetch('/api/supervisor/scope', { headers: await authHeaders() });
    return handleJson(res);
  },

  async getOverview() {
    const res = await fetch('/api/supervisor/overview', { headers: await authHeaders() });
    return handleJson(res);
  },

  async getStudentsAndGroups() {
    const res = await fetch('/api/supervisor/students-groups', { headers: await authHeaders() });
    return handleJson(res);
  },

  async getStudentDetail(studentId: string) {
    const res = await fetch(`/api/supervisor/students/${studentId}`, { headers: await authHeaders() });
    return handleJson(res);
  },

  async getQuestionQuality() {
    const res = await fetch('/api/supervisor/question-quality', { headers: await authHeaders() });
    return handleJson(res);
  },

  async getCurriculumReview() {
    const res = await fetch('/api/supervisor/curriculum-review', { headers: await authHeaders() });
    return handleJson(res);
  },

  async createReview(payload: {
    targetType: string;
    targetId: string;
    targetTitle?: string;
    decision: 'approved' | 'needs_revision' | 'error_reported';
    errorType?: string;
    notes?: string;
  }) {
    const res = await fetch('/api/supervisor/reviews', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async resolveReview(reviewId: string) {
    const res = await fetch(`/api/supervisor/reviews/${reviewId}/resolve`, {
      method: 'PATCH',
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  async getTeachers() {
    const res = await fetch('/api/supervisor/teachers', { headers: await authHeaders() });
    return handleJson(res);
  },

  async getRecommendations() {
    const res = await fetch('/api/supervisor/recommendations', { headers: await authHeaders() });
    return handleJson(res);
  },

  async createRecommendation(payload: {
    targetType: 'teacher' | 'student' | 'group' | 'curriculum';
    targetId: string;
    targetName?: string;
    title: string;
    message: string;
    priority?: 'low' | 'normal' | 'high';
    notifyParent?: boolean;
  }) {
    const res = await fetch('/api/supervisor/recommendations', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async downloadCsvReport() {
    const res = await fetch('/api/supervisor/reports/export?format=csv', { headers: await authHeaders() });
    if (!res.ok) throw new Error('تعذر تصدير التقرير');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meyar-supervisor-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Admin management
  async adminGetSupervisors() {
    const res = await fetch('/api/supervisor/admin/supervisors', { headers: await authHeaders() });
    return handleJson(res);
  },

  async adminUpdateSupervisorScope(supervisorId: string, scopePayload: any) {
    const res = await fetch(`/api/supervisor/admin/scopes/${supervisorId}`, {
      method: 'PUT',
      headers: await authHeaders(),
      body: JSON.stringify(scopePayload),
    });
    return handleJson(res);
  },
};
