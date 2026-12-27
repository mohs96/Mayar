/**
 * Shared Subscription, Entitlement & Iraqi Payment Types for Miyar (مِعيار)
 * Maps strictly to supabase/migrations/0012_subscriptions_and_vouchers.sql
 */

export type SubscriptionStatus =
  | 'trial_active'
  | 'trial_expired'
  | 'paid_active'
  | 'subscription_expired';

export type SubscriptionTier = 'free' | 'trial' | 'paid';

export type ActivationSource =
  | 'trial'
  | 'voucher'
  | 'zaincash_auto'
  | 'zaincash_manual'
  | 'card_auto'
  | 'card_manual'
  | 'admin_manual';

export type PaymentMethodType =
  | 'zaincash_auto'
  | 'zaincash_manual'
  | 'card_auto'
  | 'card_manual';

export type PaymentTransactionStatus =
  | 'pending_payment'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'failed';

export type VoucherStatus = 'unused' | 'redeemed' | 'revoked';

export interface SubscriptionPlan {
  id: string;
  slug: string;
  name_ar: string;
  description_ar: string;
  price_iqd: number;
  duration_days: number;
  ai_daily_limit: number;
  features_ar: string[];
  is_popular: boolean;
  is_best_value: boolean;
  voucher_prefix_tag: string;
  order_index: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PaymentSettings {
  id: string;
  trial_days: number;
  trial_ai_daily_limit: number;
  expired_ai_daily_limit: number;
  trial_free_first_exercises: number;
  zaincash_wallet_number: string;
  zaincash_wallet_name: string;
  zaincash_instructions: string;
  card_number: string;
  card_holder_name: string;
  card_provider_label: string;
  card_instructions: string;
  whatsapp_support_number: string;
  bookshops_note: string;
  manual_payments_enabled: boolean;
  updated_at?: string;
}

export interface UserEntitlement {
  userId: string;
  studentCode: string | null;
  fullName: string | null;
  email: string | null;
  status: SubscriptionStatus;
  tier: SubscriptionTier;
  isPaid: boolean;
  isStaff: boolean;
  planId: string | null;
  planNameAr: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  paidStartsAt: string | null;
  paidEndsAt: string | null;
  paidDaysRemaining: number;
  activationSource: ActivationSource;
  lastVoucherCode: string | null;
  aiDailyLimit: number;
  aiUsedToday: number;
  aiRemainingToday: number;
  trialFreeFirstExercises: number;
}

export interface ExerciseAccessGate {
  locked: boolean;
  previewStepsAllowed: number;
  lockedStepsCount: number;
  totalStepsCount: number;
  lockReason: 'TRIAL_EXERCISE_LIMIT' | 'SUBSCRIPTION_REQUIRED' | null;
  trialDaysRemaining: number;
  tier: SubscriptionTier;
  status: SubscriptionStatus;
}

export interface PaymentTransaction {
  id: string;
  user_id: string;
  student_code?: string | null;
  full_name?: string | null;
  email?: string | null;
  student_phone?: string | null;
  plan_id: string;
  plan_name_ar?: string | null;
  amount_iqd: number;
  currency: string;
  payment_method: PaymentMethodType;
  provider_ref?: string | null;
  sender_phone_or_ref?: string | null;
  receipt_storage_key?: string | null;
  receipt_signed_url?: string | null;
  status: PaymentTransactionStatus;
  admin_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SubscriptionVoucher {
  code: string;
  plan_id: string;
  plan_name_ar?: string | null;
  duration_days: number;
  status: VoucherStatus;
  batch_id?: string | null;
  batch_label?: string | null;
  distributor_name?: string | null;
  expires_at?: string | null;
  redeemed_by_user_id?: string | null;
  redeemed_by_student_code?: string | null;
  redeemed_by_name?: string | null;
  redeemed_by_email?: string | null;
  redeemed_at?: string | null;
  revoked_at?: string | null;
  revoked_by?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface SubscriptionGatewayStatus {
  zaincashAutoEnabled: boolean;
  cardAutoEnabled: boolean;
  cardProviderLabel: string;
  manualPaymentsEnabled: boolean;
}

export interface MySubscriptionResponse {
  entitlement: UserEntitlement;
  plans: SubscriptionPlan[];
  gateways: SubscriptionGatewayStatus;
  paymentInfo: {
    zaincashWalletNumber: string;
    zaincashWalletName: string;
    zaincashInstructions: string;
    cardNumber: string;
    cardHolderName: string;
    cardProviderLabel: string;
    cardInstructions: string;
    whatsappSupportNumber: string;
    bookshopsNote: string;
  };
  transactions: PaymentTransaction[];
}

export interface AdminSubscriptionOverview {
  paidActiveCount: number;
  trialActiveCount: number;
  trialExpiredCount: number;
  subscriptionExpiredCount: number;
  pendingManualReceiptsCount: number;
  totalRevenueIqd: number;
  vouchersTotal: number;
  vouchersRedeemed: number;
  vouchersUnused: number;
  vouchersRevoked: number;
}

export interface AdminStudentSubscriptionRow {
  user_id: string;
  student_code: string | null;
  full_name: string | null;
  email: string | null;
  effective_status: SubscriptionStatus;
  plan_id: string | null;
  plan_name_ar: string | null;
  activation_source: ActivationSource;
  last_voucher_code: string | null;
  trial_ends_at: string | null;
  paid_ends_at: string | null;
  updated_at: string;
}

export function formatIqd(amount: number): string {
  const num = Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : 0;
  return `${num.toLocaleString('en-US')} د.ع`;
}

export function getActivationSourceLabel(source?: ActivationSource | string | null): string {
  switch (source) {
    case 'voucher':
      return 'كود تفعيل SUB-';
    case 'zaincash_auto':
      return 'زين كاش (تلقائي)';
    case 'zaincash_manual':
      return 'زين كاش (يدوي)';
    case 'card_auto':
      return 'بطاقة إلكترونية (تلقائي)';
    case 'card_manual':
      return 'ماستركارد / كي كارد (يدوي)';
    case 'admin_manual':
      return 'تفعيل إداري يدوي';
    case 'trial':
    default:
      return 'تجربة مجانية';
  }
}

export function getStatusBadgeMeta(status?: SubscriptionStatus | string | null): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'paid_active':
      return {
        label: 'مفعل اشتراك',
        className: 'bg-[#EEF7F2] text-[#1C5D3B] border-[#B6DCC7]',
      };
    case 'trial_active':
      return {
        label: 'مجاني - تجربة 7 أيام',
        className: 'bg-[#FDF4E7] text-[#7A4A0B] border-[#F0B775]/70',
      };
    case 'trial_expired':
      return {
        label: 'مجاني - منتهي التجربة',
        className: 'bg-[#F5F4FA] text-[#5E5875] border-[#D8D4E8]',
      };
    case 'subscription_expired':
      return {
        label: 'منتهي الاشتراك',
        className: 'bg-[#FDF2F0] text-[#9A3C2E] border-[#E8C5BF]',
      };
    default:
      return {
        label: 'غير محدد',
        className: 'bg-[#F5F4FA] text-[#5E5875] border-[#D8D4E8]',
      };
  }
}
