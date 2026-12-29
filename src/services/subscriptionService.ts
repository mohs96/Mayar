import { auth } from '../firebase/config';
import { getSupabaseClient } from '../lib/supabase/client';
import type {
  AdminStudentSubscriptionRow,
  AdminSubscriptionOverview,
  MySubscriptionResponse,
  PaymentSettings,
  PaymentTransaction,
  SubscriptionGatewayStatus,
  SubscriptionPlan,
  SubscriptionVoucher,
  UserEntitlement,
} from '../../shared/subscriptionTypes';

const SUBSCRIPTION_CHANGED_EVENT = 'miyar:subscription-changed';

export function emitSubscriptionChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SUBSCRIPTION_CHANGED_EVENT));
  }
}

export function onSubscriptionChanged(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(SUBSCRIPTION_CHANGED_EVENT, callback);
  return () => window.removeEventListener(SUBSCRIPTION_CHANGED_EVENT, callback);
}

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

async function apiJson<T>(url: string, init?: RequestInit, requireAuth = true): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };

  if (requireAuth) {
    const token = await getBearerToken();
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: Error & {
      status?: number;
      code?: string;
      pgCode?: string;
      detail?: string;
      upgradeRequired?: boolean;
    } = new Error(data?.error || 'حدث خطأ أثناء تنفيذ الطلب.');
    err.status = res.status;
    err.code = data?.code;
    err.pgCode = data?.pgCode;
    err.detail = data?.detail;
    err.upgradeRequired = Boolean(data?.upgradeRequired);
    throw err;
  }
  return data as T;
}

/* ── Student Endpoints ── */

export function fetchMySubscription(): Promise<MySubscriptionResponse> {
  return apiJson<MySubscriptionResponse>('/api/subscriptions/me');
}

export function fetchPublicPlans(): Promise<{ plans: SubscriptionPlan[] }> {
  return apiJson<{ plans: SubscriptionPlan[] }>('/api/subscriptions/plans', undefined, false);
}

export interface VoucherRedemptionResult {
  ok: boolean;
  message: string;
  redemption?: {
    code: string;
    plan_id: string;
    plan_name_ar: string;
    duration_days: number;
    paid_ends_at: string;
    ai_daily_limit: number;
  };
  plan?: {
    id: string;
    name_ar: string;
    duration_days: number;
    ai_daily_limit: number;
  };
  entitlement: UserEntitlement;
}

export function verifySubscriptionVoucher(code: string): Promise<{
  ok: boolean;
  code: string;
  plan_id: string;
  plan_name_ar: string;
  duration_days: number;
  ai_daily_limit: number;
  expires_at?: string | null;
}> {
  return apiJson('/api/subscriptions/verify-voucher', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function redeemSubscriptionVoucher(code: string): Promise<VoucherRedemptionResult> {
  const res = await apiJson<VoucherRedemptionResult>('/api/subscriptions/redeem-voucher', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  emitSubscriptionChanged();
  return res;
}

export function startZainCashCheckout(planId: string): Promise<{
  transactionId: string;
  checkoutUrl: string;
}> {
  return apiJson('/api/subscriptions/checkout/zaincash', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  });
}

export function startCardCheckout(planId: string): Promise<{
  transactionId: string;
  checkoutUrl: string;
}> {
  return apiJson('/api/subscriptions/checkout/card', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  });
}

export async function submitManualPayment(payload: {
  planId: string;
  paymentMethod: 'zaincash_manual' | 'card_manual';
  senderPhoneOrRef: string;
  receiptStorageKey?: string;
  studentPhone?: string;
}): Promise<{ ok: boolean; message: string; transaction: PaymentTransaction }> {
  const res = await apiJson<any>('/api/subscriptions/submit-manual-payment', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  emitSubscriptionChanged();
  return res;
}

/* ── Admin Command Center Endpoints ── */

export function fetchAdminSubscriptionOverview(): Promise<{ overview: AdminSubscriptionOverview }> {
  return apiJson('/api/subscriptions/admin/overview');
}

export function fetchAdminStudents(params: {
  filter?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: AdminStudentSubscriptionRow[]; total: number; page: number; limit: number }> {
  const qs = new URLSearchParams();
  if (params.filter) qs.set('filter', params.filter);
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiJson(`/api/subscriptions/admin/students?${qs.toString()}`);
}

export function generateAdminVouchers(payload: {
  planId: string;
  count: number;
  distributorName?: string;
  batchLabel?: string;
  expiresAt?: string;
}): Promise<{ ok: boolean; batchId: string; count: number; vouchers: SubscriptionVoucher[] }> {
  return apiJson('/api/subscriptions/admin/vouchers/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminVouchers(params: {
  status?: string;
  distributorName?: string;
  batchId?: string;
  search?: string;
}): Promise<{ items: Array<SubscriptionVoucher & { is_expired?: boolean }> }> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.distributorName) qs.set('distributorName', params.distributorName);
  if (params.batchId) qs.set('batchId', params.batchId);
  if (params.search) qs.set('search', params.search);
  return apiJson(`/api/subscriptions/admin/vouchers?${qs.toString()}`);
}

export async function downloadAdminVouchersCsv(params: {
  status?: string;
  distributorName?: string;
  batchId?: string;
}): Promise<void> {
  const token = await getBearerToken();
  const qs = new URLSearchParams({ format: 'csv' });
  if (params.status) qs.set('status', params.status);
  if (params.distributorName) qs.set('distributorName', params.distributorName);
  if (params.batchId) qs.set('batchId', params.batchId);

  const res = await fetch(`/api/subscriptions/admin/vouchers?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('تعذر تصدير ملف CSV.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `miyar-subscription-vouchers-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function revokeAdminVoucher(code: string): Promise<{ ok: boolean; voucher: SubscriptionVoucher }> {
  return apiJson(`/api/subscriptions/admin/vouchers/${encodeURIComponent(code)}/revoke`, {
    method: 'PATCH',
  });
}

export function fetchAdminPayments(status = 'all'): Promise<{ items: PaymentTransaction[] }> {
  const qs = new URLSearchParams({ status });
  return apiJson(`/api/subscriptions/admin/payments?${qs.toString()}`);
}

export function reviewAdminPayment(
  id: string,
  action: 'approve' | 'reject',
  adminNote?: string
): Promise<{ ok: boolean; transaction: PaymentTransaction }> {
  return apiJson(`/api/subscriptions/admin/payments/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify({ action, adminNote }),
  });
}

export function adminManualGrantSubscription(payload: {
  action: 'grant' | 'revoke';
  userId?: string;
  studentCode?: string;
  planId?: string;
  durationDays?: number;
  notes?: string;
}): Promise<{ ok: boolean }> {
  return apiJson('/api/subscriptions/admin/manual-grant', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminPlans(): Promise<{ plans: SubscriptionPlan[] }> {
  return apiJson('/api/subscriptions/admin/plans');
}

export function updateAdminPlan(
  id: string,
  patch: Partial<SubscriptionPlan>
): Promise<{ ok: boolean; plan: SubscriptionPlan }> {
  return apiJson(`/api/subscriptions/admin/plans/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function fetchAdminPaymentSettings(): Promise<{
  settings: PaymentSettings;
  gateways: SubscriptionGatewayStatus;
}> {
  return apiJson('/api/subscriptions/admin/settings');
}

export function updateAdminPaymentSettings(
  patch: Partial<PaymentSettings>
): Promise<{ ok: boolean; settings: PaymentSettings }> {
  return apiJson('/api/subscriptions/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}
