import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from './supabaseAdmin';
import { adminDb } from './firebaseAdmin';
import {
  DEFAULT_SUBSCRIPTION_PLANS,
  generateSubscriptionVoucherCode as generateVoucherCodeCore,
  isSchemaOrRpcMissingError,
  normalizeActivationCode,
  readFallbackSubscriptionRecord,
  writeFallbackSubscriptionGrant,
} from './activationCodesService';
import type { PlatformAuthenticatedUser } from '../middleware/platformAuth';
import type {
  ActivationSource,
  ExerciseAccessGate,
  PaymentSettings,
  SubscriptionPlan,
  SubscriptionStatus,
  SubscriptionTier,
  UserEntitlement,
} from '../../shared/subscriptionTypes';

const DEFAULT_SETTINGS: PaymentSettings = {
  id: 'default',
  trial_days: 7,
  trial_ai_daily_limit: 5,
  expired_ai_daily_limit: 1,
  trial_free_first_exercises: 3,
  zaincash_wallet_number: '',
  zaincash_wallet_name: 'منصة مِعيار التعليمية',
  zaincash_instructions:
    'حوّل مبلغ الباقة إلى محفظة زين كاش ثم أرفق صورة وصل التحويل أو رقم العملية للتفعيل السريع.',
  card_number: '',
  card_holder_name: 'منصة مِعيار التعليمية',
  card_provider_label: 'ماستركارد / كي كارد (QiCard)',
  card_instructions:
    'حوّل مبلغ الباقة إلى البطاقة أدناه ثم أرفق صورة إيصال التحويل ورقم المرجع للتفعيل السريع.',
  whatsapp_support_number: '',
  bookshops_note:
    'تتوفر بطاقات تفعيل اشتراك مِعيار (تبدأ بـ SUB-) لدى المكتبات المعتمدة أو عبر الطلب المباشر على واتساب.',
  manual_payments_enabled: true,
};

export function normalizeVoucherCode(raw: unknown): string {
  return normalizeActivationCode(raw);
}

export function generateSubscriptionVoucherCode(prefixTag = 'M30'): string {
  return generateVoucherCodeCore(prefixTag);
}

export function isStaffRole(role?: string | null): boolean {
  const r = String(role || '').trim().toLowerCase();
  return r === 'admin' || r === 'super_admin' || r === 'teacher' || r === 'supervisor' || r === 'editor';
}

export function computeEffectiveStatus(row: {
  trial_ends_at?: string | null;
  paid_ends_at?: string | null;
}, nowMs = Date.now()): {
  status: SubscriptionStatus;
  tier: SubscriptionTier;
  isPaid: boolean;
  trialDaysRemaining: number;
  paidDaysRemaining: number;
} {
  const paidEndMs = row.paid_ends_at ? new Date(row.paid_ends_at).getTime() : NaN;
  const trialEndMs = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : NaN;

  if (Number.isFinite(paidEndMs) && paidEndMs > nowMs) {
    return {
      status: 'paid_active',
      tier: 'paid',
      isPaid: true,
      trialDaysRemaining: 0,
      paidDaysRemaining: Math.max(1, Math.ceil((paidEndMs - nowMs) / 86_400_000)),
    };
  }

  if (Number.isFinite(paidEndMs) && paidEndMs <= nowMs) {
    return {
      status: 'subscription_expired',
      tier: 'free',
      isPaid: false,
      trialDaysRemaining: 0,
      paidDaysRemaining: 0,
    };
  }

  if (Number.isFinite(trialEndMs) && trialEndMs > nowMs) {
    return {
      status: 'trial_active',
      tier: 'trial',
      isPaid: false,
      trialDaysRemaining: Math.max(1, Math.ceil((trialEndMs - nowMs) / 86_400_000)),
      paidDaysRemaining: 0,
    };
  }

  return {
    status: 'trial_expired',
    tier: 'free',
    isPaid: false,
    trialDaysRemaining: 0,
    paidDaysRemaining: 0,
  };
}

let cachedSettings: { data: PaymentSettings; fetchedAt: number } | null = null;
const SETTINGS_CACHE_TTL_MS = 30_000;

export function invalidatePaymentSettingsCache(): void {
  cachedSettings = null;
}

export async function getPaymentSettings(
  supabaseOverride?: SupabaseClient | null
): Promise<PaymentSettings> {
  if (cachedSettings && Date.now() - cachedSettings.fetchedAt < SETTINGS_CACHE_TTL_MS) {
    return cachedSettings.data;
  }
  const supabase = supabaseOverride ?? getSupabaseAdminClient();
  if (!supabase) return DEFAULT_SETTINGS;

  try {
    const { data, error } = await supabase
      .from('payment_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (error || !data) return DEFAULT_SETTINGS;

    const merged: PaymentSettings = {
      id: 'default',
      trial_days: Number.isFinite(Number(data.trial_days)) ? Number(data.trial_days) : 7,
      trial_ai_daily_limit: Number.isFinite(Number(data.trial_ai_daily_limit))
        ? Number(data.trial_ai_daily_limit)
        : 5,
      expired_ai_daily_limit: Number.isFinite(Number(data.expired_ai_daily_limit))
        ? Number(data.expired_ai_daily_limit)
        : 1,
      trial_free_first_exercises: Number.isFinite(Number(data.trial_free_first_exercises))
        ? Number(data.trial_free_first_exercises)
        : 3,
      zaincash_wallet_number: String(data.zaincash_wallet_number || ''),
      zaincash_wallet_name: String(data.zaincash_wallet_name || 'منصة مِعيار التعليمية'),
      zaincash_instructions: String(data.zaincash_instructions || DEFAULT_SETTINGS.zaincash_instructions),
      card_number: String(data.card_number || ''),
      card_holder_name: String(data.card_holder_name || 'منصة مِعيار التعليمية'),
      card_provider_label: String(data.card_provider_label || DEFAULT_SETTINGS.card_provider_label),
      card_instructions: String(data.card_instructions || DEFAULT_SETTINGS.card_instructions),
      whatsapp_support_number: String(data.whatsapp_support_number || ''),
      bookshops_note: String(data.bookshops_note || DEFAULT_SETTINGS.bookshops_note),
      manual_payments_enabled: data.manual_payments_enabled !== false,
      updated_at: data.updated_at,
    };
    cachedSettings = { data: merged, fetchedAt: Date.now() };
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function getActivePlans(
  supabaseOverride?: SupabaseClient | null,
  includeInactive = false
): Promise<SubscriptionPlan[]> {
  const supabase = supabaseOverride ?? getSupabaseAdminClient();
  if (!supabase) return DEFAULT_SUBSCRIPTION_PLANS;

  let query = supabase
    .from('subscription_plans')
    .select('*')
    .order('order_index', { ascending: true });
  if (!includeInactive) {
    query = query.eq('is_active', true);
  }
  const { data, error } = await query;
  if (error) {
    if (isSchemaOrRpcMissingError(error)) {
      return DEFAULT_SUBSCRIPTION_PLANS;
    }
    return [];
  }
  if (!Array.isArray(data) || data.length === 0) {
    return DEFAULT_SUBSCRIPTION_PLANS;
  }
  return data.map((row: any) => ({
    ...row,
    price_iqd: Number(row.price_iqd || 0),
    duration_days: Number(row.duration_days || 30),
    ai_daily_limit: Number(row.ai_daily_limit || 50),
    features_ar: Array.isArray(row.features_ar) ? row.features_ar.map(String) : [],
    is_popular: Boolean(row.is_popular),
    is_best_value: Boolean(row.is_best_value),
    is_active: row.is_active !== false,
  }));
}

export async function resolveStudentProfileMeta(
  platformUser: PlatformAuthenticatedUser
): Promise<{ studentCode: string | null; fullName: string | null; email: string | null }> {
  let studentCode: string | null = null;
  let fullName: string | null = platformUser.displayName || null;
  let email: string | null = platformUser.email || null;

  if (adminDb && platformUser.uid) {
    try {
      const snap = await adminDb.collection('users').doc(platformUser.uid).get();
      if (snap.exists) {
        const d = snap.data() || {};
        if (typeof d.studentCode === 'string' && d.studentCode.trim()) {
          studentCode = d.studentCode.trim().toUpperCase();
        }
        if (typeof d.fullName === 'string' && d.fullName.trim()) {
          fullName = d.fullName.trim();
        }
        if (typeof d.email === 'string' && d.email.trim()) {
          email = d.email.trim();
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }
  return { studentCode, fullName, email };
}

function getUtcDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Returns guest preview entitlement when no authenticated session is present.
 * Guests see Step 1 preview only (no free full solutions bypassing paywall).
 */
export function getGuestEntitlement(settings?: PaymentSettings): UserEntitlement {
  const s = settings || DEFAULT_SETTINGS;
  return {
    userId: 'guest',
    studentCode: null,
    fullName: null,
    email: null,
    status: 'trial_expired',
    tier: 'free',
    isPaid: false,
    isStaff: false,
    planId: null,
    planNameAr: null,
    trialStartedAt: null,
    trialEndsAt: null,
    trialDaysRemaining: 0,
    paidStartsAt: null,
    paidEndsAt: null,
    paidDaysRemaining: 0,
    activationSource: 'trial',
    lastVoucherCode: null,
    aiDailyLimit: 0,
    aiUsedToday: 0,
    aiRemainingToday: 0,
    trialFreeFirstExercises: s.trial_free_first_exercises,
  };
}

export async function getOrInitUserEntitlement(
  platformUser: PlatformAuthenticatedUser
): Promise<UserEntitlement> {
  // Admins, teachers, supervisors, and editors always bypass all paywalls & quotas
  if (isStaffRole(platformUser.rawRole) || isStaffRole(platformUser.role)) {
    return {
      userId: platformUser.uid,
      studentCode: null,
      fullName: platformUser.displayName || null,
      email: platformUser.email || null,
      status: 'paid_active',
      tier: 'paid',
      isPaid: true,
      isStaff: true,
      planId: 'staff_unlimited',
      planNameAr: 'صلاحية الكادر الإداري والتعليمي',
      trialStartedAt: null,
      trialEndsAt: null,
      trialDaysRemaining: 0,
      paidStartsAt: null,
      paidEndsAt: null,
      paidDaysRemaining: 3650,
      activationSource: 'admin_manual',
      lastVoucherCode: null,
      aiDailyLimit: 9999,
      aiUsedToday: 0,
      aiRemainingToday: 9999,
      trialFreeFirstExercises: 999,
    };
  }

  const supabase = getSupabaseAdminClient();
  const settings = await getPaymentSettings(supabase);

  if (!supabase) {
    return getGuestEntitlement(settings);
  }

  const profileMeta = await resolveStudentProfileMeta(platformUser);

  const { data: existing, error: fetchErr } = await supabase
    .from('user_subscriptions')
    .select('*')
    .eq('user_id', platformUser.uid)
    .maybeSingle();

  let subRow: any = existing;
  const subTableMissing = Boolean(fetchErr && isSchemaOrRpcMissingError(fetchErr));

  if (subTableMissing || (!subRow && !fetchErr)) {
    const fallbackSub = await readFallbackSubscriptionRecord({
      supabase,
      userId: platformUser.uid,
      supabaseUserId: platformUser.supabaseUserId,
      authProvider: platformUser.authProvider,
    });
    if (fallbackSub) {
      subRow = fallbackSub;
    }
  } else if (subRow) {
    // Check if a newer fallback paid record exists when DB row isn't paid yet
    const currentEff = computeEffectiveStatus(subRow);
    if (!currentEff.isPaid) {
      const fallbackSub = await readFallbackSubscriptionRecord({
        supabase,
        userId: platformUser.uid,
        supabaseUserId: platformUser.supabaseUserId,
        authProvider: platformUser.authProvider,
      });
      if (fallbackSub && computeEffectiveStatus(fallbackSub).isPaid) {
        subRow = { ...subRow, ...fallbackSub };
      }
    }
  }

  if (!subRow && !fetchErr && !subTableMissing) {
    const now = new Date();
    const trialEnds = new Date(now.getTime() + settings.trial_days * 86_400_000);
    const { data: inserted } = await supabase
      .from('user_subscriptions')
      .insert({
        user_id: platformUser.uid,
        student_code: profileMeta.studentCode,
        full_name: profileMeta.fullName,
        email: profileMeta.email,
        status: settings.trial_days > 0 ? 'trial_active' : 'trial_expired',
        trial_started_at: now.toISOString(),
        trial_ends_at: trialEnds.toISOString(),
        activation_source: 'trial',
      })
      .select('*')
      .maybeSingle();
    subRow = inserted || {
      user_id: platformUser.uid,
      student_code: profileMeta.studentCode,
      full_name: profileMeta.fullName,
      email: profileMeta.email,
      status: settings.trial_days > 0 ? 'trial_active' : 'trial_expired',
      trial_started_at: now.toISOString(),
      trial_ends_at: trialEnds.toISOString(),
      activation_source: 'trial',
    };
  } else if (!subRow && subTableMissing) {
    const now = new Date();
    const trialEnds = new Date(now.getTime() + settings.trial_days * 86_400_000);
    subRow = {
      user_id: platformUser.uid,
      student_code: profileMeta.studentCode,
      full_name: profileMeta.fullName,
      email: profileMeta.email,
      status: settings.trial_days > 0 ? 'trial_active' : 'trial_expired',
      trial_started_at: now.toISOString(),
      trial_ends_at: trialEnds.toISOString(),
      activation_source: 'trial',
    };
  } else if (subRow && !subTableMissing) {
    // Keep student metadata fresh when newly populated in Firebase profile
    const needsMetaUpdate =
      (profileMeta.studentCode && !subRow.student_code) ||
      (profileMeta.fullName && !subRow.full_name) ||
      (profileMeta.email && !subRow.email);
    const eff = computeEffectiveStatus(subRow);
    const needsStatusSync = subRow.status !== eff.status;
    if (needsMetaUpdate || needsStatusSync) {
      await supabase
        .from('user_subscriptions')
        .update({
          ...(profileMeta.studentCode && !subRow.student_code
            ? { student_code: profileMeta.studentCode }
            : {}),
          ...(profileMeta.fullName && !subRow.full_name ? { full_name: profileMeta.fullName } : {}),
          ...(profileMeta.email && !subRow.email ? { email: profileMeta.email } : {}),
          status: eff.status,
        })
        .eq('user_id', platformUser.uid)
        .then(() => undefined, () => undefined);
    }
  }

  const effective = computeEffectiveStatus(subRow || {});

  let plan: SubscriptionPlan | null = null;
  if (subRow?.plan_id) {
    const { data: planData } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', subRow.plan_id)
      .maybeSingle();
    if (planData) {
      plan = {
        ...planData,
        price_iqd: Number(planData.price_iqd || 0),
        duration_days: Number(planData.duration_days || 30),
        ai_daily_limit: Number(planData.ai_daily_limit || 50),
        features_ar: Array.isArray(planData.features_ar) ? planData.features_ar : [],
      } as SubscriptionPlan;
    } else {
      plan =
        DEFAULT_SUBSCRIPTION_PLANS.find(
          (p) => p.id === subRow.plan_id || p.slug === subRow.plan_id
        ) || null;
    }
  }

  const aiDailyLimit = effective.isPaid
    ? plan?.ai_daily_limit || 60
    : effective.status === 'trial_active'
      ? settings.trial_ai_daily_limit
      : settings.expired_ai_daily_limit;

  const { data: usageRow } = await supabase
    .from('subscription_ai_usage')
    .select('requests_used')
    .eq('user_id', platformUser.uid)
    .eq('usage_date', getUtcDateString())
    .maybeSingle();

  const aiUsedToday = Number(usageRow?.requests_used || 0);

  return {
    userId: platformUser.uid,
    studentCode: subRow?.student_code || profileMeta.studentCode,
    fullName: subRow?.full_name || profileMeta.fullName,
    email: subRow?.email || profileMeta.email,
    status: effective.status,
    tier: effective.tier,
    isPaid: effective.isPaid,
    isStaff: false,
    planId: subRow?.plan_id || null,
    planNameAr: plan?.name_ar || (effective.status === 'trial_active' ? 'فترة تجريبية مجانية' : null),
    trialStartedAt: subRow?.trial_started_at || null,
    trialEndsAt: subRow?.trial_ends_at || null,
    trialDaysRemaining: effective.trialDaysRemaining,
    paidStartsAt: subRow?.paid_starts_at || null,
    paidEndsAt: subRow?.paid_ends_at || null,
    paidDaysRemaining: effective.paidDaysRemaining,
    activationSource: (subRow?.activation_source as ActivationSource) || 'trial',
    lastVoucherCode: subRow?.last_voucher_code || null,
    aiDailyLimit,
    aiUsedToday,
    aiRemainingToday: Math.max(0, aiDailyLimit - aiUsedToday),
    trialFreeFirstExercises: settings.trial_free_first_exercises,
  };
}

/**
 * Server-side exercise access check:
 * - Paid / Staff -> full access
 * - trial_active -> full access ONLY if first lesson of chapter (unitOrderIndex <= 1)
 *   OR within first 3 exercises of problem set (exerciseOrderIndex <= 3).
 *   (Note: DB order_index is often 0-based, so we accept `isFirstLesson` or 1-based position!)
 * - trial_expired / subscription_expired / guest -> Step 1 preview only.
 */
export function canAccessFullExercise(
  entitlement: UserEntitlement,
  exerciseMeta: {
    unitOrderIndex: number;
    exercisePositionOneBased: number;
    totalStepsCount: number;
  }
): ExerciseAccessGate {
  if (entitlement.isPaid || entitlement.isStaff) {
    return {
      locked: false,
      previewStepsAllowed: exerciseMeta.totalStepsCount,
      lockedStepsCount: 0,
      totalStepsCount: exerciseMeta.totalStepsCount,
      lockReason: null,
      trialDaysRemaining: entitlement.trialDaysRemaining,
      tier: entitlement.tier,
      status: entitlement.status,
    };
  }

  const maxFreeExercises = Math.max(1, entitlement.trialFreeFirstExercises || 3);

  if (entitlement.status === 'trial_active') {
    const allowedInTrial =
      exerciseMeta.unitOrderIndex <= 1 ||
      exerciseMeta.exercisePositionOneBased <= maxFreeExercises;

    if (allowedInTrial) {
      return {
        locked: false,
        previewStepsAllowed: exerciseMeta.totalStepsCount,
        lockedStepsCount: 0,
        totalStepsCount: exerciseMeta.totalStepsCount,
        lockReason: null,
        trialDaysRemaining: entitlement.trialDaysRemaining,
        tier: entitlement.tier,
        status: entitlement.status,
      };
    }

    const lockedStepsCount = Math.max(0, exerciseMeta.totalStepsCount - 1);
    return {
      locked: exerciseMeta.totalStepsCount > 1,
      previewStepsAllowed: 1,
      lockedStepsCount,
      totalStepsCount: exerciseMeta.totalStepsCount,
      lockReason: 'TRIAL_EXERCISE_LIMIT',
      trialDaysRemaining: entitlement.trialDaysRemaining,
      tier: entitlement.tier,
      status: entitlement.status,
    };
  }

  // trial_expired / subscription_expired / guest
  const lockedStepsCount = Math.max(0, exerciseMeta.totalStepsCount - 1);
  return {
    locked: exerciseMeta.totalStepsCount > 1,
    previewStepsAllowed: 1,
    lockedStepsCount,
    totalStepsCount: exerciseMeta.totalStepsCount,
    lockReason: 'SUBSCRIPTION_REQUIRED',
    trialDaysRemaining: 0,
    tier: entitlement.tier,
    status: entitlement.status,
  };
}

/**
 * Atomically checks and increments today's AI usage for the authenticated user.
 * Staff accounts always succeed without consuming quota.
 */
export async function consumeAiQuota(platformUser: PlatformAuthenticatedUser): Promise<{
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  entitlement: UserEntitlement;
  message?: string;
}> {
  const entitlement = await getOrInitUserEntitlement(platformUser);

  if (entitlement.isStaff) {
    return {
      allowed: true,
      used: 0,
      limit: 9999,
      remaining: 9999,
      entitlement,
    };
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return {
      allowed: true,
      used: entitlement.aiUsedToday,
      limit: entitlement.aiDailyLimit,
      remaining: entitlement.aiRemainingToday,
      entitlement,
    };
  }

  const { data, error } = await supabase.rpc('consume_subscription_ai_quota', {
    p_user_id: platformUser.uid,
    p_daily_limit: entitlement.aiDailyLimit,
  });

  if (error || !data) {
    // Graceful fallback using direct read/upsert only if RPC missing
    const today = getUtcDateString();
    const { data: row } = await supabase
      .from('subscription_ai_usage')
      .select('requests_used')
      .eq('user_id', platformUser.uid)
      .eq('usage_date', today)
      .maybeSingle();
    const used = Number(row?.requests_used || 0);
    if (used >= entitlement.aiDailyLimit) {
      return {
        allowed: false,
        used,
        limit: entitlement.aiDailyLimit,
        remaining: 0,
        entitlement,
        message: entitlement.isPaid
          ? `لقد استهلكت حصتك اليومية (${entitlement.aiDailyLimit} سؤال). تتجدد الحصة غداً أو يمكنك الترقية لباقة أعلى.`
          : `وصلت للحد اليومي للأسئلة الذكية في الخطة المجانية (${entitlement.aiDailyLimit} أسئلة/يوم). اشترك الآن لفتح حتى 200 سؤال يومياً.`,
      };
    }
    await supabase
      .from('subscription_ai_usage')
      .upsert(
        {
          user_id: platformUser.uid,
          usage_date: today,
          requests_used: used + 1,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,usage_date' }
      )
      .then(() => undefined, () => undefined);
    return {
      allowed: true,
      used: used + 1,
      limit: entitlement.aiDailyLimit,
      remaining: Math.max(0, entitlement.aiDailyLimit - (used + 1)),
      entitlement,
    };
  }

  const allowed = Boolean((data as any).allowed);
  const used = Number((data as any).used || 0);
  const limit = Number((data as any).limit || entitlement.aiDailyLimit);
  const remaining = Number((data as any).remaining || 0);

  return {
    allowed,
    used,
    limit,
    remaining,
    entitlement,
    ...(allowed
      ? {}
      : {
          message: entitlement.isPaid
            ? `لقد استهلكت حصتك اليومية (${limit} سؤال). تتجدد الحصة غداً أو يمكنك الترقية لباقة أعلى.`
            : `وصلت للحد اليومي للأسئلة الذكية (${limit} أسئلة/يوم). اشترك الآن لفتح حتى 200 سؤال يومياً.`,
        }),
  };
}

/**
 * Activates or extends a student's paid subscription cleanly (used by ZainCash auto callback,
 * card webhook, manual receipt approval, and admin manual grant).
 */
export async function activateUserSubscription(params: {
  supabase: SupabaseClient;
  userId: string;
  planId: string;
  durationDays?: number;
  activationSource: ActivationSource;
  transactionId?: string | null;
  studentCode?: string | null;
  fullName?: string | null;
  email?: string | null;
  updatedBy?: string | null;
  notes?: string | null;
}): Promise<{ paidStartsAt: string; paidEndsAt: string; planNameAr: string }> {
  const { data: planRow, error: planErr } = await params.supabase
    .from('subscription_plans')
    .select('id, name_ar, duration_days')
    .eq('id', params.planId)
    .maybeSingle();

  const fallbackPlan = DEFAULT_SUBSCRIPTION_PLANS.find(
    (p) => p.id === params.planId || p.slug === params.planId
  );
  const plan = planRow || (planErr && isSchemaOrRpcMissingError(planErr) ? fallbackPlan : fallbackPlan);

  if (!plan) {
    throw new Error('الباقة المحددة غير موجودة.');
  }

  const days = Math.max(1, Number(params.durationDays || plan.duration_days || 30));
  const now = new Date();

  const { data: existing, error: existingErr } = await params.supabase
    .from('user_subscriptions')
    .select('*')
    .eq('user_id', params.userId)
    .maybeSingle();

  const existingRecord: any =
    existing ||
    (existingErr && isSchemaOrRpcMissingError(existingErr)
      ? await readFallbackSubscriptionRecord({
          supabase: params.supabase,
          userId: params.userId,
        })
      : null);

  const existingEndMs = existingRecord?.paid_ends_at
    ? new Date(existingRecord.paid_ends_at).getTime()
    : NaN;
  const isExtending = Number.isFinite(existingEndMs) && existingEndMs > now.getTime();
  const baseStart = isExtending ? new Date(existingEndMs) : now;
  const newEnd = new Date(baseStart.getTime() + days * 86_400_000);
  const paidStartsAt =
    isExtending && existingRecord?.paid_starts_at
      ? String(existingRecord.paid_starts_at)
      : now.toISOString();

  const { error: upsertErr } = await params.supabase
    .from('user_subscriptions')
    .upsert(
      {
        user_id: params.userId,
        student_code: params.studentCode || existingRecord?.student_code || null,
        full_name: params.fullName || existingRecord?.full_name || null,
        email: params.email || existingRecord?.email || null,
        plan_id: plan.id,
        status: 'paid_active',
        trial_started_at: existingRecord?.trial_started_at || now.toISOString(),
        trial_ends_at:
          existingRecord?.trial_ends_at || new Date(now.getTime() + 7 * 86_400_000).toISOString(),
        paid_starts_at: paidStartsAt,
        paid_ends_at: newEnd.toISOString(),
        activation_source: params.activationSource,
        last_transaction_id: params.transactionId || existingRecord?.last_transaction_id || null,
        updated_by: params.updatedBy || null,
        notes: params.notes || existingRecord?.notes || null,
      },
      { onConflict: 'user_id' }
    );

  if (upsertErr && !isSchemaOrRpcMissingError(upsertErr)) {
    throw new Error(`تعذر تفعيل الاشتراك في قاعدة البيانات: ${upsertErr.message}`);
  }

  // Always mirror/fallback so auth guards stay consistent even if migration 0012 is partial
  await writeFallbackSubscriptionGrant({
    supabase: params.supabase,
    record: {
      user_id: params.userId,
      student_code: params.studentCode || existingRecord?.student_code || null,
      full_name: params.fullName || existingRecord?.full_name || null,
      email: params.email || existingRecord?.email || null,
      plan_id: plan.id,
      status: 'paid_active',
      trial_started_at: existingRecord?.trial_started_at || now.toISOString(),
      trial_ends_at:
        existingRecord?.trial_ends_at || new Date(now.getTime() + 7 * 86_400_000).toISOString(),
      paid_starts_at: paidStartsAt,
      paid_ends_at: newEnd.toISOString(),
      activation_source: params.activationSource,
      last_voucher_code: existingRecord?.last_voucher_code || null,
      last_transaction_id: params.transactionId || existingRecord?.last_transaction_id || null,
    },
    includeProfilesUpdate: true,
  });

  return {
    paidStartsAt,
    paidEndsAt: newEnd.toISOString(),
    planNameAr: String(plan.name_ar || 'باقة مِعيار'),
  };
}
