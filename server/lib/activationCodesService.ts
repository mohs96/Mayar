import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from './supabaseAdmin';
import { adminDb } from './firebaseAdmin';
import type { PlatformAuthenticatedUser } from '../middleware/platformAuth';
import type {
  ActivationSource,
  SubscriptionPlan,
  SubscriptionVoucher,
} from '../../shared/subscriptionTypes';

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const VOUCHER_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUB_CODE_RE = /^SUB-[A-Z0-9-]{4,56}$/;

const SCHEMA_OR_RPC_ERROR_CODES = new Set([
  'PGRST202', // PostgREST: function not found in schema cache
  'PGRST205', // PostgREST: table not found in schema cache
  'PGRST204', // PostgREST: column not found in schema cache
  '42883', // PostgreSQL: undefined_function
  '42703', // PostgreSQL: undefined_column
  '42P01', // PostgreSQL: undefined_table
  '42501', // PostgreSQL: insufficient_privilege (e.g. EXECUTE not granted on RPC)
]);

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'plan_monthly',
    slug: 'monthly',
    name_ar: 'الباقة الشهرية',
    description_ar: 'مثالية للمراجعة المكثفة والامتحانات الشهرية.',
    price_iqd: 15000,
    duration_days: 30,
    ai_daily_limit: 60,
    features_ar: [
      'فتح جميع حلول الكتب الموثّقة خطوة بخطوة',
      'الوصول الكامل لبنك الأسئلة الوزارية',
      '60 سؤالاً يومياً للمعلم الذكي واستوديو مِعيار',
      'ملخصات صوتية كاملة وخرائط ذهنية',
    ],
    is_popular: false,
    is_best_value: false,
    voucher_prefix_tag: 'M30',
    order_index: 1,
    is_active: true,
  },
  {
    id: 'plan_semester',
    slug: 'semester',
    name_ar: 'باقة الكورس الدراسي',
    description_ar: 'أكثر الباقات توفيراً وطلباً طوال الفصل الدراسي.',
    price_iqd: 40000,
    duration_days: 120,
    ai_daily_limit: 100,
    features_ar: [
      'فتح جميع حلول الكتب الموثّقة خطوة بخطوة',
      'تغطية كاملة للوزاريات والمراجعات المركّزة',
      '100 سؤال يومياً للمعلم الذكي واستوديو مِعيار',
      'توفير 33% مقارنة بالاشتراك الشهري',
      'ملخصات صوتية كاملة بدون قيود',
    ],
    is_popular: true,
    is_best_value: false,
    voucher_prefix_tag: 'S120',
    order_index: 2,
    is_active: true,
  },
  {
    id: 'plan_annual',
    slug: 'annual',
    name_ar: 'الباقة السنوية VIP',
    description_ar: 'اشتراك كامل حتى نهاية الامتحانات الوزارية بأفضل قيمة.',
    price_iqd: 85000,
    duration_days: 365,
    ai_daily_limit: 200,
    features_ar: [
      'وصول غير محدود لجميع الكتب والحلول الموثّقة',
      'أولوية في استوديو مِعيار والملخصات الصوتية الكاملة',
      '200 سؤال يومياً للمعلم الذكي (استخدام مفتوح)',
      'جميع التحديثات والإضافات الوزارية خلال العام',
      'توفير أكثر من 50% مقارنة بالاشتراك الشهري',
    ],
    is_popular: false,
    is_best_value: true,
    voucher_prefix_tag: 'Y365',
    order_index: 3,
    is_active: true,
  },
];

export type ActivationErrorCode =
  | 'INVALID_FORMAT'
  | 'IS_REGISTRATION_CODE'
  | 'NOT_FOUND'
  | 'ALREADY_REDEEMED'
  | 'ALREADY_REDEEMED_BY_USER'
  | 'EXPIRED'
  | 'REVOKED'
  | 'PLAN_MISSING'
  | 'SUPABASE_NOT_CONFIGURED'
  | 'UNAUTHENTICATED'
  | 'GRANT_FAILED'
  | 'DB_ERROR';

export interface ActivationFailure {
  ok: false;
  httpStatus: number;
  code: ActivationErrorCode;
  error: string;
  pgCode?: string;
  detail?: string;
}

export function isActivationFailure(
  value: { ok: boolean } | ActivationFailure
): value is ActivationFailure {
  return value.ok === false;
}

export interface ActivationPlanSummary {
  id: string;
  name_ar: string;
  duration_days: number;
  ai_daily_limit: number;
}

export interface FallbackSubscriptionRecord {
  user_id: string;
  student_code: string | null;
  full_name: string | null;
  email: string | null;
  plan_id: string | null;
  status: 'trial_active' | 'trial_expired' | 'paid_active' | 'subscription_expired';
  trial_started_at: string | null;
  trial_ends_at: string | null;
  paid_starts_at: string | null;
  paid_ends_at: string | null;
  activation_source: ActivationSource;
  last_voucher_code: string | null;
  last_transaction_id: string | null;
  updated_by?: string | null;
  notes?: string | null;
}

export interface VerifyActivationSuccess {
  ok: true;
  valid: true;
  code: string;
  status: 'unused';
  plan: ActivationPlanSummary;
  expiresAt: string | null;
}

export interface RedeemActivationSuccess {
  ok: true;
  source: 'rpc' | 'table_fallback';
  message: string;
  code: string;
  plan: ActivationPlanSummary;
  expiresAt: string;
  paidStartsAt: string;
  paidEndsAt: string;
  redemption: {
    code: string;
    plan_id: string;
    plan_name_ar: string;
    duration_days: number;
    paid_ends_at: string;
    ai_daily_limit: number;
  };
  subscription: {
    user_id: string;
    plan_id: string;
    status: 'paid_active';
    paid_starts_at: string;
    paid_ends_at: string;
    activation_source: 'voucher';
    last_voucher_code: string;
    persisted_to: string[];
  };
}

export interface GenerateVouchersSuccess {
  ok: true;
  batchId: string;
  count: number;
  vouchers: SubscriptionVoucher[];
}

export interface RevokeVoucherSuccess {
  ok: true;
  voucher: SubscriptionVoucher;
}

export interface VoucherMetaInput {
  studentCode: string | null;
  fullName: string | null;
  email: string | null;
}

export function isUuid(value: string | null | undefined): boolean {
  return UUID_RE.test(String(value || '').trim());
}

/**
 * Deterministic normalization applied identically during generation, verification,
 * redemption, and revocation so Arabic digits, smart dashes, bidi markers, lowercase
 * input, or accidental spaces never trigger false mismatches.
 */
export function normalizeActivationCode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .trim()
    .toUpperCase()
    .replace(/[‐‑‒–—−﹣－]/g, '-')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Canonical alphanumeric comparison key stripping dashes/spaces so copy-paste
 * without hyphens (e.g. `SUBS120XXXXXXXX`) still resolves accurately.
 */
export function canonicalCodeKey(raw: unknown): string {
  return normalizeActivationCode(raw).replace(/[^A-Z0-9]/g, '');
}

export function generateSubscriptionVoucherCode(prefixTag = 'M30'): string {
  const cleanTag =
    String(prefixTag || 'M30')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'M30';
  const seg = () => {
    const bytes = crypto.randomBytes(4);
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += VOUCHER_ALPHABET[bytes[i] % VOUCHER_ALPHABET.length];
    }
    return out;
  };
  return normalizeActivationCode(`SUB-${cleanTag}-${seg()}-${seg()}`);
}

export function extractPgErrorMeta(err: unknown): {
  pgCode: string;
  message: string;
  detail: string;
} {
  if (!err || typeof err !== 'object') {
    return { pgCode: '', message: String(err || 'unknown_error'), detail: '' };
  }
  const e = err as Record<string, any>;
  return {
    pgCode: String(e.code || '').trim(),
    message: String(e.message || '').trim(),
    detail: String(e.details || e.hint || '').trim(),
  };
}

export function isSchemaOrRpcMissingError(err: unknown): boolean {
  const { pgCode, message } = extractPgErrorMeta(err);
  if (pgCode && SCHEMA_OR_RPC_ERROR_CODES.has(pgCode)) return true;
  const hay = message.toLowerCase();
  return (
    hay.includes('could not find the function') ||
    hay.includes('could not find the table') ||
    hay.includes('schema cache') ||
    hay.includes('undefined function') ||
    hay.includes('undefined column') ||
    hay.includes('undefined table') ||
    (hay.includes('function') && hay.includes('does not exist')) ||
    (hay.includes('relation') && hay.includes('does not exist')) ||
    (hay.includes('column') && hay.includes('does not exist'))
  );
}

function validateNormalizedCode(rawCode: unknown):
  | { ok: true; code: string }
  | ActivationFailure {
  const code = normalizeActivationCode(rawCode);
  if (!code) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_FORMAT',
      error: 'كود التفعيل غير صالح، تأكد من كتابته بشكل صحيح.',
    };
  }
  if (code.startsWith('MYR-') || (code.startsWith('MYR') && code.length >= 8 && !code.startsWith('SUB'))) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'IS_REGISTRATION_CODE',
      error:
        'هذا كود تسجيل حساب وليس كود تفعيل اشتراك. يرجى إدخال كود بطاقة الاشتراك الذي يبدأ بـ SUB-',
    };
  }
  if (!SUB_CODE_RE.test(code)) {
    // Allow dashless SUB codes to be matched safely (e.g. SUBS120XXXXYYYY -> canonical lookup)
    const compact = canonicalCodeKey(code);
    if (compact.startsWith('SUB') && compact.length >= 7 && compact.length <= 48) {
      return { ok: true, code };
    }
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_FORMAT',
      error: 'كود التفعيل غير صالح، تأكد من كتابته بشكل صحيح.',
    };
  }
  return { ok: true, code };
}

function mapDbFailure(err: unknown, fallbackError: string): ActivationFailure {
  const { pgCode, message, detail } = extractPgErrorMeta(err);
  const safeDetail = [message, detail].filter(Boolean).join(' | ').slice(0, 240);
  return {
    ok: false,
    httpStatus: 500,
    code: 'DB_ERROR',
    pgCode: pgCode || undefined,
    error: fallbackError,
    detail: safeDetail || undefined,
  };
}

function getDefaultPlanById(planId?: string | null): SubscriptionPlan | null {
  if (!planId) return null;
  return (
    DEFAULT_SUBSCRIPTION_PLANS.find((p) => p.id === planId || p.slug === planId) || null
  );
}

async function resolvePlanSummary(
  supabase: SupabaseClient,
  planId: string,
  durationDaysOverride?: number | null
): Promise<ActivationPlanSummary | null> {
  const { data, error } = await supabase
    .from('subscription_plans')
    .select('id, name_ar, duration_days, ai_daily_limit')
    .eq('id', planId)
    .maybeSingle();

  if (data) {
    return {
      id: String(data.id),
      name_ar: String(data.name_ar || 'باقة مِعيار'),
      duration_days: Math.max(1, Number(durationDaysOverride || data.duration_days || 30)),
      ai_daily_limit: Math.max(1, Number(data.ai_daily_limit || 60)),
    };
  }

  if (error && !isSchemaOrRpcMissingError(error)) {
    // Still attempt default plan match if table returned an unexpected transient error?
    // Return null only if no default plan matches.
    const defOnErr = getDefaultPlanById(planId);
    if (defOnErr) {
      return {
        id: defOnErr.id,
        name_ar: defOnErr.name_ar,
        duration_days: Math.max(1, Number(durationDaysOverride || defOnErr.duration_days)),
        ai_daily_limit: defOnErr.ai_daily_limit,
      };
    }
    return null;
  }

  const def = getDefaultPlanById(planId);
  if (def) {
    return {
      id: def.id,
      name_ar: def.name_ar,
      duration_days: Math.max(1, Number(durationDaysOverride || def.duration_days)),
      ai_daily_limit: def.ai_daily_limit,
    };
  }

  if (durationDaysOverride && Number(durationDaysOverride) > 0) {
    return {
      id: planId,
      name_ar: 'باقة مِعيار',
      duration_days: Math.max(1, Number(durationDaysOverride)),
      ai_daily_limit: 60,
    };
  }

  return null;
}

function getRowStatus(row: Record<string, any>): 'unused' | 'redeemed' | 'revoked' {
  const s = String(row.status || '').trim().toLowerCase();
  if (s === 'redeemed' || s === 'used') return 'redeemed';
  if (s === 'revoked' || s === 'disabled' || s === 'suspended') return 'revoked';
  return 'unused';
}

function checkVoucherEligibility(
  row: Record<string, any>,
  userId?: string,
  nowMs = Date.now()
): ActivationFailure | null {
  const status = getRowStatus(row);
  if (status === 'redeemed') {
    if (userId && row.redeemed_by_user_id && String(row.redeemed_by_user_id) === String(userId)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ALREADY_REDEEMED_BY_USER',
        error: 'هذا الكود مُفعّل بالفعل على حسابك.',
      };
    }
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_REDEEMED',
      error: 'تم استخدام كود التفعيل هذا مسبقاً.',
    };
  }

  if (status === 'revoked') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'REVOKED',
      error: 'تم إيقاف كود التفعيل هذا من الإدارة.',
    };
  }

  const maxUses = row.max_uses != null ? Number(row.max_uses) : NaN;
  const usedCount = row.used_count != null ? Number(row.used_count) : NaN;
  if (Number.isFinite(maxUses) && maxUses > 0 && Number.isFinite(usedCount) && usedCount >= maxUses) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_REDEEMED',
      error: 'تم استخدام كود التفعيل هذا مسبقاً.',
    };
  }

  if (row.expires_at) {
    const expMs = new Date(String(row.expires_at)).getTime();
    if (Number.isFinite(expMs) && expMs < nowMs) {
      return {
        ok: false,
        httpStatus: 410,
        code: 'EXPIRED',
        error: 'انتهت صلاحية كود التفعيل هذا.',
      };
    }
  }

  return null;
}

/**
 * Looks up a voucher row by exact normalized code first, then case-insensitive match,
 * then canonical dashless comparison against matching prefix candidates.
 */
async function findVoucherRow(
  supabase: SupabaseClient,
  normalizedCode: string
): Promise<{ row: Record<string, any> | null; error?: unknown }> {
  // 1. Exact match (primary key fast path)
  const exactRes = await supabase
    .from('subscription_vouchers')
    .select('*')
    .eq('code', normalizedCode)
    .maybeSingle();

  if (exactRes.error) {
    return { row: null, error: exactRes.error };
  }
  if (exactRes.data) {
    return { row: exactRes.data as Record<string, any> };
  }

  // 2. Case-insensitive match (in case older rows had lowercase chars)
  const ilikeRes = await supabase
    .from('subscription_vouchers')
    .select('*')
    .ilike('code', normalizedCode)
    .maybeSingle();

  if (!ilikeRes.error && ilikeRes.data) {
    return { row: ilikeRes.data as Record<string, any> };
  }

  // 3. Canonical dashless match (handles pasted codes missing/misplacing dashes)
  const targetKey = canonicalCodeKey(normalizedCode);
  if (targetKey.length >= 7) {
    const prefixHint = targetKey.slice(0, 6);
    const scanRes = await supabase
      .from('subscription_vouchers')
      .select('*')
      .ilike('code', `${prefixHint.slice(0, 3)}%`)
      .limit(500);

    if (!scanRes.error && Array.isArray(scanRes.data)) {
      const found = scanRes.data.find(
        (candidate: any) => canonicalCodeKey(candidate?.code) === targetKey
      );
      if (found) {
        return { row: found as Record<string, any> };
      }
    }
  }

  return { row: null };
}

/**
 * Reads fallback subscription state when `public.user_subscriptions` is missing
 * or inaccessible due to unapplied migration 0012.
 */
export async function readFallbackSubscriptionRecord(params: {
  supabase?: SupabaseClient | null;
  userId: string;
  supabaseUserId?: string | null;
  authProvider?: 'firebase' | 'supabase';
}): Promise<FallbackSubscriptionRecord | null> {
  const { supabase, userId, supabaseUserId } = params;

  // 1. Check Firestore user record (Firebase-primary accounts)
  if (adminDb && userId) {
    try {
      const doc = await adminDb.collection('users').doc(userId).get();
      const sub = doc.exists ? doc.data()?.miyarSubscription : null;
      if (sub && typeof sub === 'object' && sub.paid_ends_at) {
        return {
          user_id: userId,
          student_code: sub.student_code || doc.data()?.studentCode || null,
          full_name: sub.full_name || doc.data()?.fullName || null,
          email: sub.email || doc.data()?.email || null,
          plan_id: sub.plan_id || null,
          status: sub.status || 'paid_active',
          trial_started_at: sub.trial_started_at || null,
          trial_ends_at: sub.trial_ends_at || null,
          paid_starts_at: sub.paid_starts_at || null,
          paid_ends_at: sub.paid_ends_at || null,
          activation_source: (sub.activation_source as ActivationSource) || 'voucher',
          last_voucher_code: sub.last_voucher_code || null,
          last_transaction_id: sub.last_transaction_id || null,
        };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  // 2. Check Supabase Auth user_metadata (UUID Supabase Auth users)
  const sbUid = supabaseUserId || (isUuid(userId) ? userId : null);
  if (supabase && sbUid) {
    try {
      const { data } = await supabase.auth.admin.getUserById(sbUid);
      const metaSub = data?.user?.user_metadata?.miyar_subscription;
      if (metaSub && typeof metaSub === 'object' && metaSub.paid_ends_at) {
        return {
          user_id: userId,
          student_code: metaSub.student_code || null,
          full_name: metaSub.full_name || data?.user?.user_metadata?.full_name || null,
          email: metaSub.email || data?.user?.email || null,
          plan_id: metaSub.plan_id || null,
          status: metaSub.status || 'paid_active',
          trial_started_at: metaSub.trial_started_at || null,
          trial_ends_at: metaSub.trial_ends_at || null,
          paid_starts_at: metaSub.paid_starts_at || null,
          paid_ends_at: metaSub.paid_ends_at || null,
          activation_source: (metaSub.activation_source as ActivationSource) || 'voucher',
          last_voucher_code: metaSub.last_voucher_code || null,
          last_transaction_id: metaSub.last_transaction_id || null,
        };
      }
    } catch {
      // Non-fatal fallback
    }

    // 3. Check `profiles` subscription columns if present
    try {
      const { data: prof } = await supabase
        .from('profiles')
        .select('id, student_code, full_name, email, status, is_active')
        .eq('id', sbUid)
        .maybeSingle();
      if (prof && (prof as any).subscription_ends_at) {
        return {
          user_id: userId,
          student_code: prof.student_code || null,
          full_name: prof.full_name || null,
          email: prof.email || null,
          plan_id: (prof as any).subscription_plan_id || null,
          status: 'paid_active',
          trial_started_at: null,
          trial_ends_at: null,
          paid_starts_at: (prof as any).activated_at || null,
          paid_ends_at: (prof as any).subscription_ends_at,
          activation_source: 'voucher',
          last_voucher_code: (prof as any).last_voucher_code || null,
          last_transaction_id: null,
        };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return null;
}

/**
 * Mirrors an activated subscription into fallback stores (`profiles`, Supabase Auth
 * `user_metadata`, and Firestore `users/{uid}`) preserving all existing metadata keys.
 */
export async function writeFallbackSubscriptionGrant(params: {
  supabase: SupabaseClient;
  record: FallbackSubscriptionRecord;
  supabaseUserId?: string | null;
  includeProfilesUpdate?: boolean;
}): Promise<string[]> {
  const { supabase, record, supabaseUserId, includeProfilesUpdate = true } = params;
  const persistedTo: string[] = [];

  const sbUid = supabaseUserId || (isUuid(record.user_id) ? record.user_id : null);

  if (includeProfilesUpdate && sbUid) {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          is_active: true,
          status: 'active',
          activated_at: record.paid_starts_at || new Date().toISOString(),
        })
        .eq('id', sbUid);
      if (!error) {
        persistedTo.push('profiles');
      }
    } catch {
      // Non-fatal
    }
  }

  if (sbUid && supabase.auth?.admin?.updateUserById) {
    try {
      const currentRes = await supabase.auth.admin.getUserById(sbUid);
      const existingMeta = (currentRes?.data?.user?.user_metadata || {}) as Record<string, any>;
      const { error } = await supabase.auth.admin.updateUserById(sbUid, {
        user_metadata: {
          ...existingMeta,
          miyar_subscription: {
            plan_id: record.plan_id,
            status: record.status,
            paid_starts_at: record.paid_starts_at,
            paid_ends_at: record.paid_ends_at,
            activation_source: record.activation_source,
            last_voucher_code: record.last_voucher_code,
            student_code: record.student_code,
            updated_at: new Date().toISOString(),
          },
        },
      });
      if (!error) {
        persistedTo.push('auth_user_metadata');
      }
    } catch {
      // Non-fatal
    }
  }

  if (adminDb && record.user_id) {
    try {
      await adminDb
        .collection('users')
        .doc(record.user_id)
        .set(
          {
            miyarSubscription: {
              plan_id: record.plan_id,
              status: record.status,
              paid_starts_at: record.paid_starts_at,
              paid_ends_at: record.paid_ends_at,
              activation_source: record.activation_source,
              last_voucher_code: record.last_voucher_code,
              student_code: record.student_code,
              full_name: record.full_name,
              email: record.email,
              updated_at: new Date().toISOString(),
            },
          },
          { merge: true }
        );
      persistedTo.push('firestore_users');
    } catch {
      // Non-fatal
    }
  }

  return persistedTo;
}

/**
 * Student-facing non-mutating code verification / preview.
 */
export async function verifyActivationCode(params: {
  rawCode: unknown;
  userId?: string;
  supabase?: SupabaseClient | null;
}): Promise<VerifyActivationSuccess | ActivationFailure> {
  const supabase = params.supabase ?? getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات الاشتراكات غير مهيأة حالياً.',
    };
  }

  const normalized = validateNormalizedCode(params.rawCode);
  if (isActivationFailure(normalized)) return normalized;

  try {
    const found = await findVoucherRow(supabase, normalized.code);
    if (found.error) {
      return mapDbFailure(found.error, 'تعذر التحقق من كود التفعيل حالياً.');
    }
    if (!found.row) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'NOT_FOUND',
        error: 'كود التفعيل غير موجود، تأكد من الكود وحاول مرة أخرى.',
      };
    }

    const eligibilityErr = checkVoucherEligibility(found.row, params.userId);
    if (eligibilityErr) return eligibilityErr;

    const plan = await resolvePlanSummary(
      supabase,
      String(found.row.plan_id || ''),
      found.row.duration_days ? Number(found.row.duration_days) : null
    );
    if (!plan) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'PLAN_MISSING',
        error: 'الباقة المرتبطة بهذا الكود غير متوفرة حالياً.',
      };
    }

    return {
      ok: true,
      valid: true,
      code: String(found.row.code),
      status: 'unused',
      plan,
      expiresAt: found.row.expires_at ? String(found.row.expires_at) : null,
    };
  } catch (err) {
    return mapDbFailure(err, 'تعذر التحقق من كود التفعيل حالياً.');
  }
}

function mapRpcErrorCode(
  errorCode: string,
  fallbackMessage?: string
): { httpStatus: number; code: ActivationErrorCode; error: string } {
  switch (errorCode) {
    case 'UNAUTHENTICATED':
      return { httpStatus: 401, code: 'UNAUTHENTICATED', error: 'يرجى تسجيل الدخول أولاً.' };
    case 'IS_REGISTRATION_CODE':
      return {
        httpStatus: 400,
        code: 'IS_REGISTRATION_CODE',
        error:
          'هذا كود تسجيل حساب وليس كود تفعيل اشتراك. يرجى إدخال كود بطاقة الاشتراك الذي يبدأ بـ SUB-',
      };
    case 'INVALID_FORMAT':
      return {
        httpStatus: 400,
        code: 'INVALID_FORMAT',
        error: 'كود التفعيل غير صالح، تأكد من كتابته بشكل صحيح.',
      };
    case 'NOT_FOUND':
      return {
        httpStatus: 404,
        code: 'NOT_FOUND',
        error: 'كود التفعيل غير موجود، تأكد من الكود وحاول مرة أخرى.',
      };
    case 'ALREADY_REDEEMED_BY_USER':
      return {
        httpStatus: 409,
        code: 'ALREADY_REDEEMED_BY_USER',
        error: 'هذا الكود مُفعّل بالفعل على حسابك.',
      };
    case 'ALREADY_REDEEMED':
      return {
        httpStatus: 409,
        code: 'ALREADY_REDEEMED',
        error: 'تم استخدام كود التفعيل هذا مسبقاً.',
      };
    case 'REVOKED':
      return {
        httpStatus: 403,
        code: 'REVOKED',
        error: 'تم إيقاف كود التفعيل هذا من الإدارة.',
      };
    case 'EXPIRED':
      return {
        httpStatus: 410,
        code: 'EXPIRED',
        error: 'انتهت صلاحية كود التفعيل هذا.',
      };
    case 'PLAN_MISSING':
      return {
        httpStatus: 404,
        code: 'PLAN_MISSING',
        error: 'الباقة المرتبطة بهذا الكود غير متوفرة حالياً.',
      };
    default:
      return {
        httpStatus: 400,
        code: 'INVALID_FORMAT',
        error: fallbackMessage || 'تعذر تفعيل الكود.',
      };
  }
}

/**
 * Atomic, zero-drift redemption of a SUB- subscription voucher.
 * 1. Normalizes code deterministically.
 * 2. Attempts RPC `redeem_subscription_voucher` when compatible.
 * 3. On missing RPC / schema mismatch (PGRST202, 42883, 42703, 42P01, 42501),
 *    seamlessly runs atomic optimistic-locked table fallback on `subscription_vouchers`.
 * 4. Guarantees subscription persistence across `user_subscriptions` OR fallback
 *    stores (`profiles`, Supabase Auth `user_metadata`, Firestore `users/{uid}`).
 */
export async function redeemActivationCode(params: {
  rawCode: unknown;
  user: Pick<PlatformAuthenticatedUser, 'uid' | 'email' | 'displayName' | 'authProvider' | 'supabaseUserId'>;
  profileMeta: VoucherMetaInput;
  supabase?: SupabaseClient | null;
  skipRpc?: boolean;
}): Promise<RedeemActivationSuccess | ActivationFailure> {
  const supabase = params.supabase ?? getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات الاشتراكات غير مهيأة حالياً.',
    };
  }

  const userId = String(params.user?.uid || '').trim();
  if (!userId) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'UNAUTHENTICATED',
      error: 'يرجى تسجيل الدخول أولاً.',
    };
  }

  const normalized = validateNormalizedCode(params.rawCode);
  if (isActivationFailure(normalized)) return normalized;

  const profileMeta = params.profileMeta;

  // Step 1: Try the Postgres RPC when available and compatible
  if (!params.skipRpc && typeof supabase.rpc === 'function') {
    const rpcRes = await supabase.rpc('redeem_subscription_voucher', {
      p_code: normalized.code,
      p_user_id: userId,
      p_student_code: profileMeta.studentCode,
      p_full_name: profileMeta.fullName,
      p_email: profileMeta.email,
    });

    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
      const result = rpcRes.data as Record<string, any>;
      if (result.ok) {
        const redeemedCode = String(result.code || normalized.code);
        const planSummary: ActivationPlanSummary = {
          id: String(result.plan_id || ''),
          name_ar: String(result.plan_name_ar || 'باقة مِعيار'),
          duration_days: Math.max(1, Number(result.duration_days || 30)),
          ai_daily_limit: Math.max(1, Number(result.ai_daily_limit || 60)),
        };
        const paidEndsAt = String(result.paid_ends_at || '');
        const paidStartsAt = new Date().toISOString();

        // Best-effort mirror to Auth user_metadata / Firestore to keep all reads aligned
        const mirroredTo = await writeFallbackSubscriptionGrant({
          supabase,
          record: {
            user_id: userId,
            student_code: profileMeta.studentCode,
            full_name: profileMeta.fullName,
            email: profileMeta.email,
            plan_id: planSummary.id,
            status: 'paid_active',
            trial_started_at: null,
            trial_ends_at: null,
            paid_starts_at: paidStartsAt,
            paid_ends_at: paidEndsAt,
            activation_source: 'voucher',
            last_voucher_code: redeemedCode,
            last_transaction_id: null,
          },
          supabaseUserId: params.user.supabaseUserId,
          includeProfilesUpdate: true,
        });

        return {
          ok: true,
          source: 'rpc',
          message: `تم تفعيل ${planSummary.name_ar} بنجاح!`,
          code: redeemedCode,
          plan: planSummary,
          expiresAt: paidEndsAt,
          paidStartsAt,
          paidEndsAt,
          redemption: {
            code: redeemedCode,
            plan_id: planSummary.id,
            plan_name_ar: planSummary.name_ar,
            duration_days: planSummary.duration_days,
            paid_ends_at: paidEndsAt,
            ai_daily_limit: planSummary.ai_daily_limit,
          },
          subscription: {
            user_id: userId,
            plan_id: planSummary.id,
            status: 'paid_active',
            paid_starts_at: paidStartsAt,
            paid_ends_at: paidEndsAt,
            activation_source: 'voucher',
            last_voucher_code: redeemedCode,
            persisted_to: ['user_subscriptions', ...mirroredTo],
          },
        };
      }

      const rawErrCode = String(result.error_code || 'INVALID_FORMAT');
      // If NOT_FOUND came from strict dash matching, check canonical dashless match via fallback
      if (rawErrCode === 'NOT_FOUND') {
        const canonicalCheck = await findVoucherRow(supabase, normalized.code);
        if (!canonicalCheck.row) {
          const mapped = mapRpcErrorCode('NOT_FOUND');
          return { ok: false, ...mapped };
        }
        // Found via canonical dashless match! Fall through to Step 2 with exact stored code.
      } else if (rawErrCode === 'ALREADY_REDEEMED') {
        const found = await findVoucherRow(supabase, normalized.code);
        const sameUser =
          found.row &&
          found.row.redeemed_by_user_id &&
          String(found.row.redeemed_by_user_id) === userId;
        const mapped = mapRpcErrorCode(sameUser ? 'ALREADY_REDEEMED_BY_USER' : 'ALREADY_REDEEMED');
        return { ok: false, ...mapped };
      } else {
        const mapped = mapRpcErrorCode(rawErrCode, result.message);
        return { ok: false, ...mapped };
      }
    } else if (rpcRes.error && !isSchemaOrRpcMissingError(rpcRes.error)) {
      // Real non-schema DB/network failure — surface exact pgCode & detail instead of masking
      console.error('[ActivationCodes:rpc]', rpcRes.error);
      return mapDbFailure(rpcRes.error, 'تعذر تفعيل كود الاشتراك بسبب خطأ في قاعدة البيانات.');
    }
    // Otherwise: RPC missing / schema mismatch (PGRST202 / 42883 / 42703 / 42P01 / 42501) -> fall through!
  }

  // Step 2: Safe atomic server-side table fallback directly on `public.subscription_vouchers`
  try {
    const found = await findVoucherRow(supabase, normalized.code);
    if (found.error) {
      console.error('[ActivationCodes:fallback:lookup]', found.error);
      return mapDbFailure(found.error, 'تعذر الوصول إلى جدول أكواد التفعيل حالياً.');
    }
    if (!found.row) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'NOT_FOUND',
        error: 'كود التفعيل غير موجود، تأكد من الكود وحاول مرة أخرى.',
      };
    }

    const voucherRow = found.row;
    const storedCode = String(voucherRow.code);

    const eligibilityErr = checkVoucherEligibility(voucherRow, userId);
    if (eligibilityErr) return eligibilityErr;

    const plan = await resolvePlanSummary(
      supabase,
      String(voucherRow.plan_id || ''),
      voucherRow.duration_days ? Number(voucherRow.duration_days) : null
    );
    if (!plan) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'PLAN_MISSING',
        error: 'الباقة المرتبطة بهذا الكود غير متوفرة حالياً.',
      };
    }

    const now = new Date();
    const nowIso = now.toISOString();

    // Atomic optimistic locking: update ONLY if still 'unused'
    const updatePayload: Record<string, any> = {
      status: 'redeemed',
      redeemed_by_user_id: userId,
      redeemed_by_student_code: profileMeta.studentCode || null,
      redeemed_by_name: profileMeta.fullName || null,
      redeemed_by_email: profileMeta.email || null,
      redeemed_at: nowIso,
      updated_at: nowIso,
    };

    const claimRes = await supabase
      .from('subscription_vouchers')
      .update(updatePayload)
      .eq('code', storedCode)
      .eq('status', 'unused')
      .select('*')
      .maybeSingle();

    if (claimRes.error) {
      // Retry with minimal update payload if optional metadata columns differ (42703)
      if (isSchemaOrRpcMissingError(claimRes.error)) {
        const minimalClaim = await supabase
          .from('subscription_vouchers')
          .update({
            status: 'redeemed',
            redeemed_by_user_id: userId,
            redeemed_at: nowIso,
          })
          .eq('code', storedCode)
          .eq('status', 'unused')
          .select('*')
          .maybeSingle();

        if (minimalClaim.error) {
          console.error('[ActivationCodes:fallback:claim_minimal]', minimalClaim.error);
          return mapDbFailure(minimalClaim.error, 'تعذر تحديث حالة كود التفعيل.');
        }
        if (!minimalClaim.data) {
          const latest = await findVoucherRow(supabase, storedCode);
          const err = latest.row ? checkVoucherEligibility(latest.row, userId) : null;
          return (
            err || {
              ok: false,
              httpStatus: 409,
              code: 'ALREADY_REDEEMED',
              error: 'تم استخدام كود التفعيل هذا مسبقاً.',
            }
          );
        }
      } else {
        console.error('[ActivationCodes:fallback:claim]', claimRes.error);
        return mapDbFailure(claimRes.error, 'تعذر تحديث حالة كود التفعيل.');
      }
    } else if (!claimRes.data) {
      // Optimistic lock lost: another request redeemed or revoked this code simultaneously!
      const latest = await findVoucherRow(supabase, storedCode);
      const err = latest.row ? checkVoucherEligibility(latest.row, userId) : null;
      return (
        err || {
          ok: false,
          httpStatus: 409,
          code: 'ALREADY_REDEEMED',
          error: 'تم استخدام كود التفعيل هذا مسبقاً.',
        }
      );
    }

    // Calculate stacked subscription window (extending existing active paid subscription if any)
    let existingSub: Record<string, any> | null = null;
    let userSubscriptionsTableAvailable = true;

    const existingSubRes = await supabase
      .from('user_subscriptions')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (existingSubRes.error) {
      if (isSchemaOrRpcMissingError(existingSubRes.error)) {
        userSubscriptionsTableAvailable = false;
        existingSub = await readFallbackSubscriptionRecord({
          supabase,
          userId,
          supabaseUserId: params.user.supabaseUserId,
          authProvider: params.user.authProvider,
        });
      } else {
        console.warn('[ActivationCodes:fallback:read_sub]', existingSubRes.error);
      }
    } else {
      existingSub = (existingSubRes.data as Record<string, any> | null) || null;
      if (!existingSub) {
        existingSub = await readFallbackSubscriptionRecord({
          supabase,
          userId,
          supabaseUserId: params.user.supabaseUserId,
          authProvider: params.user.authProvider,
        });
      }
    }

    const existingEndMs = existingSub?.paid_ends_at
      ? new Date(String(existingSub.paid_ends_at)).getTime()
      : NaN;
    const isExtending = Number.isFinite(existingEndMs) && existingEndMs > now.getTime();
    const baseStart = isExtending ? new Date(existingEndMs) : now;
    const newEndIso = new Date(baseStart.getTime() + plan.duration_days * 86_400_000).toISOString();
    const paidStartsAt =
      isExtending && existingSub?.paid_starts_at ? String(existingSub.paid_starts_at) : nowIso;

    const subRecord: FallbackSubscriptionRecord = {
      user_id: userId,
      student_code: profileMeta.studentCode || existingSub?.student_code || null,
      full_name: profileMeta.fullName || existingSub?.full_name || null,
      email: profileMeta.email || existingSub?.email || null,
      plan_id: plan.id,
      status: 'paid_active',
      trial_started_at: existingSub?.trial_started_at || nowIso,
      trial_ends_at: existingSub?.trial_ends_at || new Date(now.getTime() + 7 * 86_400_000).toISOString(),
      paid_starts_at: paidStartsAt,
      paid_ends_at: newEndIso,
      activation_source: 'voucher',
      last_voucher_code: storedCode,
      last_transaction_id: existingSub?.last_transaction_id || null,
    };

    const persistedTo: string[] = [];

    if (userSubscriptionsTableAvailable) {
      const upsertRes = await supabase
        .from('user_subscriptions')
        .upsert(
          {
            user_id: subRecord.user_id,
            student_code: subRecord.student_code,
            full_name: subRecord.full_name,
            email: subRecord.email,
            plan_id: subRecord.plan_id,
            status: 'paid_active',
            trial_started_at: subRecord.trial_started_at,
            trial_ends_at: subRecord.trial_ends_at,
            paid_starts_at: subRecord.paid_starts_at,
            paid_ends_at: subRecord.paid_ends_at,
            activation_source: 'voucher',
            last_voucher_code: storedCode,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );

      if (!upsertRes.error) {
        persistedTo.push('user_subscriptions');
      } else if (!isSchemaOrRpcMissingError(upsertRes.error)) {
        // Real non-schema DB failure: roll back voucher so student does not lose their paid code
        await supabase
          .from('subscription_vouchers')
          .update({
            status: 'unused',
            redeemed_by_user_id: null,
            redeemed_by_student_code: null,
            redeemed_by_name: null,
            redeemed_by_email: null,
            redeemed_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('code', storedCode)
          .eq('status', 'redeemed')
          .eq('redeemed_by_user_id', userId)
          .then(() => undefined, () => undefined);

        console.error('[ActivationCodes:fallback:upsert_sub]', upsertRes.error);
        return mapDbFailure(upsertRes.error, 'تعذر حفظ تفعيل الاشتراك، تم استرجاع حالة الكود تلقائياً.');
      }
    }

    // Mirror/persist to fallback stores (profiles, Auth user_metadata, Firestore users)
    const fallbackPersisted = await writeFallbackSubscriptionGrant({
      supabase,
      record: subRecord,
      supabaseUserId: params.user.supabaseUserId,
      includeProfilesUpdate: true,
    });
    persistedTo.push(...fallbackPersisted);

    if (persistedTo.length === 0) {
      // Compensating rollback so voucher isn't burned if literally zero targets persisted
      await supabase
        .from('subscription_vouchers')
        .update({
          status: 'unused',
          redeemed_by_user_id: null,
          redeemed_by_student_code: null,
          redeemed_by_name: null,
          redeemed_by_email: null,
          redeemed_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('code', storedCode)
        .eq('status', 'redeemed')
        .eq('redeemed_by_user_id', userId)
        .then(() => undefined, () => undefined);

      return {
        ok: false,
        httpStatus: 500,
        code: 'GRANT_FAILED',
        error: 'تعذر حفظ حالة الاشتراك في الحساب، تم الحفاظ على صلاحية الكود. يرجى المحاولة لاحقاً.',
      };
    }

    return {
      ok: true,
      source: 'table_fallback',
      message: `تم تفعيل ${plan.name_ar} بنجاح!`,
      code: storedCode,
      plan,
      expiresAt: newEndIso,
      paidStartsAt,
      paidEndsAt: newEndIso,
      redemption: {
        code: storedCode,
        plan_id: plan.id,
        plan_name_ar: plan.name_ar,
        duration_days: plan.duration_days,
        paid_ends_at: newEndIso,
        ai_daily_limit: plan.ai_daily_limit,
      },
      subscription: {
        user_id: userId,
        plan_id: plan.id,
        status: 'paid_active',
        paid_starts_at: paidStartsAt,
        paid_ends_at: newEndIso,
        activation_source: 'voucher',
        last_voucher_code: storedCode,
        persisted_to: persistedTo,
      },
    };
  } catch (err) {
    console.error('[ActivationCodes:fallback:unexpected]', err);
    return mapDbFailure(err, 'حدث خطأ غير متوقع أثناء تفعيل الكود.');
  }
}

/**
 * Generates normalized subscription vouchers for Admin batch export.
 */
export async function generateSubscriptionVouchers(params: {
  planId: string;
  count: number;
  distributorName?: string | null;
  batchLabel?: string | null;
  expiresAt?: string | null;
  createdBy: string;
  supabase?: SupabaseClient | null;
}): Promise<GenerateVouchersSuccess | ActivationFailure> {
  const supabase = params.supabase ?? getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات الاشتراكات غير مهيأة حالياً.',
    };
  }

  const planId = String(params.planId || '').trim();
  const count = Math.min(1000, Math.max(1, Math.floor(Number(params.count || 10))));

  let plan: SubscriptionPlan | null = null;
  const planRes = await supabase
    .from('subscription_plans')
    .select('*')
    .eq('id', planId)
    .maybeSingle();

  if (planRes.data) {
    plan = planRes.data as SubscriptionPlan;
  } else if (!planRes.error || isSchemaOrRpcMissingError(planRes.error)) {
    plan = getDefaultPlanById(planId);
  }

  if (!plan) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'PLAN_MISSING',
      error: 'الباقة المحددة غير موجودة.',
    };
  }

  let expiresAtIso: string | null = null;
  if (params.expiresAt) {
    const raw = String(params.expiresAt).trim();
    const parsed = new Date(raw.length === 10 ? `${raw}T23:59:59.999Z` : raw);
    if (Number.isNaN(parsed.getTime())) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'INVALID_FORMAT',
        error: 'تاريخ انتهاء صلاحية الأكواد غير صالح.',
      };
    }
    expiresAtIso = parsed.toISOString();
  }

  const batchId = `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const generatedCodes = new Set<string>();
  const maxAttempts = count * 5;
  let attempts = 0;
  while (generatedCodes.size < count && attempts < maxAttempts) {
    attempts++;
    generatedCodes.add(generateSubscriptionVoucherCode(plan.voucher_prefix_tag || 'SUB'));
  }

  const rows = Array.from(generatedCodes).map((code) => ({
    code,
    plan_id: plan!.id,
    duration_days: Number(plan!.duration_days),
    status: 'unused',
    batch_id: batchId,
    batch_label:
      String(params.batchLabel || '').trim().slice(0, 120) ||
      `${plan!.name_ar} — ${new Date().toISOString().slice(0, 10)}`,
    distributor_name: String(params.distributorName || '').trim().slice(0, 120) || null,
    expires_at: expiresAtIso,
    created_by: params.createdBy || 'admin',
  }));

  const { data: inserted, error } = await supabase
    .from('subscription_vouchers')
    .insert(rows)
    .select('*');

  if (error) {
    console.error('[ActivationCodes:generate]', error);
    return mapDbFailure(error, 'تعذر توليد دفعة الأكواد حالياً.');
  }

  return {
    ok: true,
    batchId,
    count: (inserted || []).length,
    vouchers: (inserted || []).map((v: any) => ({
      ...v,
      plan_name_ar: plan!.name_ar,
    })) as SubscriptionVoucher[],
  };
}

/**
 * Lists subscription vouchers with normalized search matching.
 */
export async function listSubscriptionVouchers(params: {
  status?: string;
  distributorName?: string;
  batchId?: string;
  search?: string;
  limit?: number;
  plans: SubscriptionPlan[];
  supabase?: SupabaseClient | null;
}): Promise<{ ok: true; items: Array<SubscriptionVoucher & { is_expired?: boolean }> } | ActivationFailure> {
  const supabase = params.supabase ?? getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات الاشتراكات غير مهيأة حالياً.',
    };
  }

  const statusFilter = String(params.status || 'all').trim();
  const distributor = String(params.distributorName || '').trim();
  const batchId = String(params.batchId || '').trim();
  const search = String(params.search || '').trim();
  const limit = Math.min(2000, Math.max(1, Number(params.limit || 300)));

  let query = supabase
    .from('subscription_vouchers')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (statusFilter === 'unused' || statusFilter === 'redeemed' || statusFilter === 'revoked') {
    query = query.eq('status', statusFilter);
  }
  if (distributor) {
    query = query.ilike('distributor_name', `%${distributor}%`);
  }
  if (batchId) {
    query = query.eq('batch_id', batchId);
  }

  const { data, error } = await query;
  if (error) {
    console.error('[ActivationCodes:list]', error);
    return mapDbFailure(error, 'تعذر جلب أكواد التفعيل.');
  }

  const planMap = new Map(params.plans.map((p) => [p.id, p.name_ar]));
  const nowMs = Date.now();

  let items = (data || []).map((v: any) => ({
    ...v,
    plan_name_ar:
      planMap.get(v.plan_id) || getDefaultPlanById(v.plan_id)?.name_ar || v.plan_id,
    is_expired: Boolean(
      getRowStatus(v) === 'unused' && v.expires_at && new Date(v.expires_at).getTime() < nowMs
    ),
  })) as Array<SubscriptionVoucher & { is_expired?: boolean }>;

  if (statusFilter === 'expired') {
    items = items.filter((v) => v.is_expired);
  }

  if (search) {
    const qLower = search.toLowerCase();
    const qKey = canonicalCodeKey(search);
    items = items.filter((v) => {
      const hay = `${v.code} ${v.redeemed_by_student_code || ''} ${v.redeemed_by_name || ''} ${v.distributor_name || ''} ${v.batch_id || ''}`.toLowerCase();
      if (hay.includes(qLower)) return true;
      return qKey.length >= 4 && canonicalCodeKey(v.code).includes(qKey);
    });
  }

  return { ok: true, items };
}

/**
 * Atomically revokes an unused voucher code.
 */
export async function revokeSubscriptionVoucher(params: {
  rawCode: unknown;
  actor: string;
  supabase?: SupabaseClient | null;
}): Promise<RevokeVoucherSuccess | ActivationFailure> {
  const supabase = params.supabase ?? getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات الاشتراكات غير مهيأة حالياً.',
    };
  }

  const normalized = validateNormalizedCode(params.rawCode);
  if (isActivationFailure(normalized)) return normalized;

  const found = await findVoucherRow(supabase, normalized.code);
  if (found.error) {
    return mapDbFailure(found.error, 'تعذر الوصول إلى الكود.');
  }
  if (!found.row) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'NOT_FOUND',
      error: 'كود التفعيل غير موجود، تأكد من الكود وحاول مرة أخرى.',
    };
  }

  const status = getRowStatus(found.row);
  if (status === 'redeemed') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_REDEEMED',
      error: 'لا يمكن إيقاف كود تم استخدامه مسبقاً.',
    };
  }
  if (status === 'revoked') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'REVOKED',
      error: 'تم إيقاف هذا الكود مسبقاً.',
    };
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('subscription_vouchers')
    .update({
      status: 'revoked',
      revoked_at: nowIso,
      revoked_by: params.actor || 'admin',
      updated_at: nowIso,
    })
    .eq('code', String(found.row.code))
    .eq('status', 'unused')
    .select('*')
    .maybeSingle();

  if (error) {
    return mapDbFailure(error, 'تعذر إيقاف الكود.');
  }
  if (!data) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_REDEEMED',
      error: 'لا يمكن إيقاف الكود لأنه تم استخدامه أو تعديله للتو.',
    };
  }

  return { ok: true, voucher: data as SubscriptionVoucher };
}
