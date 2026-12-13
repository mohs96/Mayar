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

export const parentService = {
  // Student side
  async generateInviteCode(): Promise<{ invite: any }> {
    const res = await fetch('/api/parent/invites/generate', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({}),
    });
    return handleJson(res);
  },

  async getStudentInvitesAndLinks(): Promise<{ invites: any[]; links: any[]; maxParentsPerStudent: number }> {
    const res = await fetch('/api/parent/invites/student', {
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  // Parent side
  async redeemInviteCode(code: string, relationship: 'father' | 'mother' | 'guardian', parentName?: string) {
    const res = await fetch('/api/parent/links/redeem-code', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ code, relationship, parentName }),
    });
    return handleJson(res);
  },

  async updateLinkConsent(linkId: string, action: 'approve' | 'reject' | 'revoke') {
    const res = await fetch(`/api/parent/links/${linkId}/consent`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ action }),
    });
    return handleJson(res);
  },

  async getChildren(): Promise<{ children: any[]; pendingRequests: any[] }> {
    const res = await fetch('/api/parent/children', {
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  async getChildOverview(studentId: string): Promise<any> {
    const res = await fetch(`/api/parent/children/${studentId}/overview`, {
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  async getChildReport(studentId: string, period: 'weekly' | 'monthly'): Promise<any> {
    const res = await fetch(`/api/parent/children/${studentId}/report?period=${period}`, {
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  async getNotifications(): Promise<{ notifications: any[] }> {
    const res = await fetch('/api/parent/notifications', {
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  async markNotificationRead(id: string) {
    const res = await fetch(`/api/parent/notifications/${id}/read`, {
      method: 'POST',
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  // Admin side
  async adminGetAllLinks(): Promise<{ links: any[] }> {
    const res = await fetch('/api/parent/admin/links', {
      headers: await authHeaders(),
    });
    return handleJson(res);
  },

  async adminUpsertLink(payload: { parentId: string; studentId: string; relationship: string; status: string }) {
    const res = await fetch('/api/parent/admin/links', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },
};
