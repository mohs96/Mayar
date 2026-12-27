-- ============================================================================
-- 0012_subscriptions_and_vouchers.sql
-- Idempotent migration for Miyar (مِعيار) Paid Subscriptions, 7-Day Teaser Trial,
-- Iraqi Payments (ZainCash / MasterCard / QiCard Auto & Manual),
-- Separate Subscription Activation Vouchers (strictly SUB- prefix, NEVER student_codes),
-- and Server-Enforced Daily AI Usage Quotas.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Subscription Plans (IQD pricing, editable live from Admin Panel)
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id text PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  name_ar text NOT NULL,
  description_ar text NOT NULL DEFAULT '',
  price_iqd integer NOT NULL CHECK (price_iqd >= 0),
  duration_days integer NOT NULL CHECK (duration_days > 0),
  ai_daily_limit integer NOT NULL DEFAULT 50 CHECK (ai_daily_limit > 0),
  features_ar jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_popular boolean NOT NULL DEFAULT false,
  is_best_value boolean NOT NULL DEFAULT false,
  voucher_prefix_tag text NOT NULL DEFAULT 'M30',
  order_index integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed default 3 IQD plans (idempotent)
INSERT INTO public.subscription_plans (
  id, slug, name_ar, description_ar, price_iqd, duration_days, ai_daily_limit,
  features_ar, is_popular, is_best_value, voucher_prefix_tag, order_index, is_active
) VALUES
  (
    'plan_monthly',
    'monthly',
    'الباقة الشهرية',
    'مثالية للمراجعة المكثفة والامتحانات الشهرية.',
    15000,
    30,
    60,
    '["فتح جميع حلول الكتب الموثّقة خطوة بخطوة", "الوصول الكامل لبنك الأسئلة الوزارية", "60 سؤالاً يومياً للمعلم الذكي واستوديو مِعيار", "ملخصات صوتية كاملة وخرائط ذهنية"]'::jsonb,
    false,
    false,
    'M30',
    1,
    true
  ),
  (
    'plan_semester',
    'semester',
    'باقة الكورس الدراسي',
    'أكثر الباقات توفيراً وطلباً طوال الفصل الدراسي.',
    40000,
    120,
    100,
    '["فتح جميع حلول الكتب الموثّقة خطوة بخطوة", "تغطية كاملة للوزاريات والمراجعات المركّزة", "100 سؤال يومياً للمعلم الذكي واستوديو مِعيار", "توفير 33% مقارنة بالاشتراك الشهري", "ملخصات صوتية كاملة بدون قيود"]'::jsonb,
    true,
    false,
    'S120',
    2,
    true
  ),
  (
    'plan_annual',
    'annual',
    'الباقة السنوية VIP',
    'اشتراك كامل حتى نهاية الامتحانات الوزارية بأفضل قيمة.',
    85000,
    365,
    200,
    '["وصول غير محدود لجميع الكتب والحلول الموثّقة", "أولوية في استوديو مِعيار والملخصات الصوتية الكاملة", "200 سؤال يومياً للمعلم الذكي (استخدام مفتوح)", "جميع التحديثات والإضافات الوزارية خلال العام", "توفير أكثر من 50% مقارنة بالاشتراك الشهري"]'::jsonb,
    false,
    true,
    'Y365',
    3,
    true
  )
ON CONFLICT (id) DO NOTHING;

-- 2. Singleton Payment & Trial Settings (editable live from Admin Panel)
CREATE TABLE IF NOT EXISTS public.payment_settings (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  trial_days integer NOT NULL DEFAULT 7 CHECK (trial_days >= 0 AND trial_days <= 60),
  trial_ai_daily_limit integer NOT NULL DEFAULT 5 CHECK (trial_ai_daily_limit >= 0),
  expired_ai_daily_limit integer NOT NULL DEFAULT 1 CHECK (expired_ai_daily_limit >= 0),
  trial_free_first_exercises integer NOT NULL DEFAULT 3 CHECK (trial_free_first_exercises >= 0),
  zaincash_wallet_number text NOT NULL DEFAULT '',
  zaincash_wallet_name text NOT NULL DEFAULT 'منصة مِعيار التعليمية',
  zaincash_instructions text NOT NULL DEFAULT 'حوّل مبلغ الباقة إلى محفظة زين كاش ثم أرفق صورة وصل التحويل أو رقم العملية للتفعيل الفوري.',
  card_number text NOT NULL DEFAULT '',
  card_holder_name text NOT NULL DEFAULT 'منصة مِعيار التعليمية',
  card_provider_label text NOT NULL DEFAULT 'ماستركارد / كي كارد (QiCard)',
  card_instructions text NOT NULL DEFAULT 'حوّل مبلغ الباقة إلى البطاقة أدناه ثم أرفق صورة إيصال التحويل ورقم المرجع للتفعيل السريع.',
  whatsapp_support_number text NOT NULL DEFAULT '',
  bookshops_note text NOT NULL DEFAULT 'تتوفر بطاقات تفعيل اشتراك مِعيار (تبدأ بـ SUB-) لدى المكتبات المعتمدة أو عبر الطلب المباشر على واتساب.',
  manual_payments_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.payment_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 3. User Subscriptions (1 row per student UID, auto-starts 7-day trial on first access)
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  user_id text PRIMARY KEY,
  student_code text,
  full_name text,
  email text,
  plan_id text REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'trial_active'
    CHECK (status IN ('trial_active', 'trial_expired', 'paid_active', 'subscription_expired')),
  trial_started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  paid_starts_at timestamptz,
  paid_ends_at timestamptz,
  activation_source text NOT NULL DEFAULT 'trial'
    CHECK (activation_source IN ('trial', 'voucher', 'zaincash_auto', 'zaincash_manual', 'card_auto', 'card_manual', 'admin_manual')),
  last_voucher_code text,
  last_transaction_id text,
  updated_by text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status
  ON public.user_subscriptions (status, paid_ends_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_student_code
  ON public.user_subscriptions (student_code);

-- 4. Subscription Activation Vouchers (strictly SUB- prefix, SEPARATE from student_codes!)
CREATE TABLE IF NOT EXISTS public.subscription_vouchers (
  code text PRIMARY KEY CHECK (code ~ '^SUB-[A-Z0-9-]{4,56}$'),
  plan_id text NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  duration_days integer NOT NULL CHECK (duration_days > 0),
  status text NOT NULL DEFAULT 'unused'
    CHECK (status IN ('unused', 'redeemed', 'revoked')),
  batch_id text,
  batch_label text,
  distributor_name text,
  expires_at timestamptz,
  redeemed_by_user_id text,
  redeemed_by_student_code text,
  redeemed_by_name text,
  redeemed_by_email text,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  revoked_by text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_vouchers_status
  ON public.subscription_vouchers (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_vouchers_batch
  ON public.subscription_vouchers (batch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_vouchers_distributor
  ON public.subscription_vouchers (distributor_name);
CREATE INDEX IF NOT EXISTS idx_subscription_vouchers_redeemed_student
  ON public.subscription_vouchers (redeemed_by_student_code);

-- 5. Payment Transactions (Auto ZainCash / Card + Manual Transfer Receipts)
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  student_code text,
  full_name text,
  email text,
  student_phone text,
  plan_id text NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  amount_iqd integer NOT NULL CHECK (amount_iqd >= 0),
  currency text NOT NULL DEFAULT 'IQD',
  payment_method text NOT NULL
    CHECK (payment_method IN ('zaincash_auto', 'zaincash_manual', 'card_auto', 'card_manual')),
  provider_ref text,
  sender_phone_or_ref text,
  receipt_storage_key text,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_payment', 'pending_review', 'approved', 'rejected', 'failed')),
  admin_note text,
  reviewed_by text,
  reviewed_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_user
  ON public.payment_transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_status
  ON public.payment_transactions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_provider_ref
  ON public.payment_transactions (provider_ref)
  WHERE provider_ref IS NOT NULL;

-- 6. Daily AI Quota Counter (server-enforced per student per UTC date)
CREATE TABLE IF NOT EXISTS public.subscription_ai_usage (
  user_id text NOT NULL,
  usage_date date NOT NULL DEFAULT CURRENT_DATE,
  requests_used integer NOT NULL DEFAULT 0 CHECK (requests_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

-- 7. Atomic Subscription Voucher Redemption RPC (row-locked, prevents double spend)
CREATE OR REPLACE FUNCTION public.redeem_subscription_voucher(
  p_code text,
  p_user_id text,
  p_student_code text DEFAULT NULL,
  p_full_name text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_voucher public.subscription_vouchers%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_now timestamptz := now();
  v_base_start timestamptz;
  v_new_end timestamptz;
BEGIN
  v_code := upper(trim(COALESCE(p_code, '')));

  IF p_user_id IS NULL OR trim(p_user_id) = '' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'UNAUTHENTICATED', 'message', 'يرجى تسجيل الدخول أولاً.');
  END IF;

  IF v_code LIKE 'MYR-%' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'IS_REGISTRATION_CODE',
      'message', 'هذا كود تسجيل حساب وليس كود تفعيل اشتراك. يرجى إدخال كود بطاقة الاشتراك الذي يبدأ بـ SUB-'
    );
  END IF;

  IF v_code !~ '^SUB-[A-Z0-9-]{4,56}$' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_FORMAT',
      'message', 'صيغة كود الاشتراك غير صحيحة. يجب أن يبدأ الكود بـ SUB-'
    );
  END IF;

  -- Lock voucher row to eliminate race conditions / double redemption
  SELECT * INTO v_voucher
  FROM public.subscription_vouchers
  WHERE code = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND', 'message', 'كود تفعيل الاشتراك غير موجود. يرجى التأكد من الأحرف والشرطات.');
  END IF;

  IF v_voucher.status = 'redeemed' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'ALREADY_REDEEMED', 'message', 'تم استخدام هذا الكود مسبقاً.');
  END IF;

  IF v_voucher.status = 'revoked' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'REVOKED', 'message', 'تم إيقاف هذا الكود من قبل الإدارة.');
  END IF;

  IF v_voucher.expires_at IS NOT NULL AND v_voucher.expires_at < v_now THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'EXPIRED', 'message', 'انتهت صلاحية هذا الكود.');
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_voucher.plan_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PLAN_MISSING', 'message', 'الباقة المرتبطة بهذا الكود غير متوفرة حالياً.');
  END IF;

  -- Lock or fetch existing subscription row
  SELECT * INTO v_sub
  FROM public.user_subscriptions
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF FOUND AND v_sub.paid_ends_at IS NOT NULL AND v_sub.paid_ends_at > v_now THEN
    v_base_start := v_sub.paid_ends_at;
  ELSE
    v_base_start := v_now;
  END IF;

  v_new_end := v_base_start + make_interval(days => v_voucher.duration_days);

  -- Mark voucher redeemed
  UPDATE public.subscription_vouchers
  SET status = 'redeemed',
      redeemed_by_user_id = p_user_id,
      redeemed_by_student_code = NULLIF(trim(COALESCE(p_student_code, '')), ''),
      redeemed_by_name = NULLIF(trim(COALESCE(p_full_name, '')), ''),
      redeemed_by_email = NULLIF(trim(COALESCE(p_email, '')), ''),
      redeemed_at = v_now,
      updated_at = v_now
  WHERE code = v_code;

  -- Upsert user subscription
  INSERT INTO public.user_subscriptions (
    user_id, student_code, full_name, email, plan_id, status,
    trial_started_at, trial_ends_at, paid_starts_at, paid_ends_at,
    activation_source, last_voucher_code, updated_at
  ) VALUES (
    p_user_id,
    NULLIF(trim(COALESCE(p_student_code, '')), ''),
    NULLIF(trim(COALESCE(p_full_name, '')), ''),
    NULLIF(trim(COALESCE(p_email, '')), ''),
    v_plan.id,
    'paid_active',
    COALESCE(v_sub.trial_started_at, v_now),
    COALESCE(v_sub.trial_ends_at, v_now + interval '7 days'),
    COALESCE(CASE WHEN v_sub.paid_ends_at > v_now THEN v_sub.paid_starts_at ELSE v_now END, v_now),
    v_new_end,
    'voucher',
    v_code,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE SET
    student_code = COALESCE(NULLIF(trim(COALESCE(p_student_code, '')), ''), user_subscriptions.student_code),
    full_name = COALESCE(NULLIF(trim(COALESCE(p_full_name, '')), ''), user_subscriptions.full_name),
    email = COALESCE(NULLIF(trim(COALESCE(p_email, '')), ''), user_subscriptions.email),
    plan_id = v_plan.id,
    status = 'paid_active',
    paid_starts_at = CASE
      WHEN user_subscriptions.paid_ends_at IS NOT NULL AND user_subscriptions.paid_ends_at > v_now
        THEN COALESCE(user_subscriptions.paid_starts_at, v_now)
      ELSE v_now
    END,
    paid_ends_at = v_new_end,
    activation_source = 'voucher',
    last_voucher_code = v_code,
    updated_at = v_now;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_code,
    'plan_id', v_plan.id,
    'plan_name_ar', v_plan.name_ar,
    'duration_days', v_voucher.duration_days,
    'paid_ends_at', v_new_end,
    'ai_daily_limit', v_plan.ai_daily_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_subscription_voucher(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_subscription_voucher(text, text, text, text, text) TO service_role;

-- 8. Atomic Daily AI Quota Check & Increment RPC
CREATE OR REPLACE FUNCTION public.consume_subscription_ai_quota(
  p_user_id text,
  p_daily_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := CURRENT_DATE;
  v_limit integer := GREATEST(0, COALESCE(p_daily_limit, 0));
  v_used integer;
BEGIN
  IF p_user_id IS NULL OR trim(p_user_id) = '' THEN
    RETURN jsonb_build_object('allowed', false, 'used', 0, 'limit', v_limit, 'remaining', 0);
  END IF;

  INSERT INTO public.subscription_ai_usage (user_id, usage_date, requests_used, updated_at)
  VALUES (p_user_id, v_today, 0, now())
  ON CONFLICT (user_id, usage_date) DO NOTHING;

  SELECT requests_used INTO v_used
  FROM public.subscription_ai_usage
  WHERE user_id = p_user_id AND usage_date = v_today
  FOR UPDATE;

  IF v_used >= v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'used', v_used, 'limit', v_limit, 'remaining', 0);
  END IF;

  UPDATE public.subscription_ai_usage
  SET requests_used = requests_used + 1, updated_at = now()
  WHERE user_id = p_user_id AND usage_date = v_today
  RETURNING requests_used INTO v_used;

  RETURN jsonb_build_object(
    'allowed', true,
    'used', v_used,
    'limit', v_limit,
    'remaining', GREATEST(0, v_limit - v_used)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_subscription_ai_quota(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_subscription_ai_quota(text, integer) TO service_role;

-- 9. updated_at triggers (reuses public.set_updated_at if present)
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_updated_at') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'subscription_plans',
      'payment_settings',
      'user_subscriptions',
      'subscription_vouchers',
      'payment_transactions'
    ]
    LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
        tbl, tbl
      );
    END LOOP;
  END IF;
END $$;

-- 10. Row Level Security (strict server-enforced access)
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_ai_usage ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.subscription_plans TO service_role;
GRANT SELECT ON public.subscription_plans TO anon, authenticated;
GRANT ALL ON public.payment_settings TO service_role;
GRANT ALL ON public.user_subscriptions TO service_role;
GRANT ALL ON public.subscription_vouchers TO service_role;
GRANT ALL ON public.payment_transactions TO service_role;
GRANT ALL ON public.subscription_ai_usage TO service_role;

DROP POLICY IF EXISTS "public_read_active_plans" ON public.subscription_plans;
CREATE POLICY "public_read_active_plans" ON public.subscription_plans
  FOR SELECT USING (is_active = true);

NOTIFY pgrst, 'reload schema';
