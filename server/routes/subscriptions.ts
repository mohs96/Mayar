import crypto from 'node:crypto';
import express, { Response } from 'express';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import {
  createSignedSupabaseDownloadUrl,
  createSignedSupabaseUploadUrl,
  headObjectInSupabaseStorage,
} from '../lib/supabaseStorage';
import {
  activateUserSubscription,
  computeEffectiveStatus,
  generateSubscriptionVoucherCode,
  getActivePlans,
  getOrInitUserEntitlement,
  getPaymentSettings,
  invalidatePaymentSettingsCache,
  normalizeVoucherCode,
  resolveStudentProfileMeta,
} from '../lib/entitlements';
import {
  createCardCheckoutSession,
  createZainCashCheckoutSession,
  getGatewayAvailability,
  resolvePublicAppUrl,
  verifyCardWebhookSignature,
  verifyZainCashCallbackToken,
} from '../lib/paymentGateways';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import { adminDb } from '../lib/firebaseAdmin';
import type {
  AdminStudentSubscriptionRow,
  AdminSubscriptionOverview,
  PaymentMethodType,
  SubscriptionPlan,
} from '../../shared/subscriptionTypes';

export const subscriptionsRouter = express.Router();

const SAFE_RECEIPT_KEY_RE = /^payment-receipts\/[A-Za-z0-9_-]{3,128}\/[A-Za-z0-9._-]{3,180}$/;
const ALLOWED_RECEIPT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // 10 MB

function requireSupabase(res: Response) {
  const client = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: 'قاعدة بيانات Supabase غير مهيأة حالياً لإدارة الاشتراكات.',
      code: 'SUPABASE_NOT_CONFIGURED',
    });
    return null;
  }
  return client;
}

function sanitizeReceiptFileName(name: string): string {
  const dotIdx = name.lastIndexOf('.');
  const rawExt = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '.jpg';
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf'].includes(rawExt)
    ? rawExt
    : '.jpg';
  const base = (dotIdx >= 0 ? name.slice(0, dotIdx) : name)
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 40) || 'receipt';
  return `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${base}${safeExt}`;
}

function buildPublicPaymentInfo(settings: Awaited<ReturnType<typeof getPaymentSettings>>) {
  return {
    zaincashWalletNumber: settings.zaincash_wallet_number,
    zaincashWalletName: settings.zaincash_wallet_name,
    zaincashInstructions: settings.zaincash_instructions,
    cardNumber: settings.card_number,
    cardHolderName: settings.card_holder_name,
    cardProviderLabel: settings.card_provider_label,
    cardInstructions: settings.card_instructions,
    whatsappSupportNumber: settings.whatsapp_support_number,
    bookshopsNote: settings.bookshops_note,
  };
}

function csvCell(val: unknown): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

/* ============================================================================
 * PUBLIC CALLBACKS / WEBHOOKS (Cryptographically verified — NO unauth mutation)
 * ============================================================================ */

/**
 * GET /api/subscriptions/callback/zaincash?token=...
 * Verifies ZainCash Iraq HS256 JWT token strictly with ZAINCASH_SECRET before activating.
 */
subscriptionsRouter.get('/callback/zaincash', async (req, res: Response) => {
  const rawToken = String(req.query.token || '').trim();
  const appUrl = resolvePublicAppUrl(`${req.protocol}://${req.get('host') || 'localhost:3000'}`);
  const failRedirect = `${appUrl}/student/subscription?status=failed`;

  const verified = verifyZainCashCallbackToken(rawToken);
  if (!verified) {
    return res.redirect(failRedirect);
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) return res.redirect(failRedirect);

  const { data: tx } = await supabase
    .from('payment_transactions')
    .select('*')
    .eq('id', verified.orderId)
    .maybeSingle();

  if (!tx) {
    return res.redirect(failRedirect);
  }

  if (tx.status === 'approved') {
    return res.redirect(`${appUrl}/student/subscription?status=success`);
  }

  const isSuccess = verified.status === 'success' || verified.status === 'completed';
  if (!isSuccess) {
    await supabase
      .from('payment_transactions')
      .update({
        status: 'failed',
        provider_ref: verified.providerTransactionId || tx.provider_ref,
        metadata: { ...(tx.metadata || {}), callback: verified.rawPayload },
      })
      .eq('id', tx.id);
    return res.redirect(failRedirect);
  }

  try {
    await activateUserSubscription({
      supabase,
      userId: tx.user_id,
      planId: tx.plan_id,
      activationSource: 'zaincash_auto',
      transactionId: tx.id,
      studentCode: tx.student_code,
      fullName: tx.full_name,
      email: tx.email,
      notes: 'تفعيل تلقائي عبر بوابة زين كاش العراق',
    });

    await supabase
      .from('payment_transactions')
      .update({
        status: 'approved',
        provider_ref: verified.providerTransactionId || tx.provider_ref,
        reviewed_at: new Date().toISOString(),
        reviewed_by: 'zaincash_auto_gateway',
        metadata: { ...(tx.metadata || {}), callback: verified.rawPayload },
      })
      .eq('id', tx.id);

    return res.redirect(`${appUrl}/student/subscription?status=success`);
  } catch (err) {
    console.error('[Subscriptions:ZainCashCallback]', err);
    return res.redirect(failRedirect);
  }
});

/**
 * POST /api/subscriptions/webhook/card
 * Verifies HMAC-SHA256 signature from card provider before activating subscription.
 */
subscriptionsRouter.post('/webhook/card', async (req, res: Response) => {
  const sig = String(
    req.headers['x-webhook-signature'] ||
      req.headers['x-signature'] ||
      req.headers['x-hub-signature-256'] ||
      ''
  ).trim();

  const rawBody = JSON.stringify(req.body || {});
  if (!verifyCardWebhookSignature(rawBody, sig)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  const supabase = requireSupabase(res);
  if (!supabase) return;

  const orderId = String(req.body?.orderId || req.body?.order_id || '').trim();
  const status = String(req.body?.status || '').trim().toLowerCase();
  const providerRef = String(req.body?.reference || req.body?.id || '').trim();

  if (!orderId) return res.status(400).json({ error: 'Missing orderId' });

  const { data: tx } = await supabase
    .from('payment_transactions')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (!tx) return res.status(404).json({ error: 'Transaction not found' });
  if (tx.status === 'approved') return res.json({ ok: true, idempotent: true });

  if (status === 'paid' || status === 'success' || status === 'succeeded' || status === 'completed') {
    await activateUserSubscription({
      supabase,
      userId: tx.user_id,
      planId: tx.plan_id,
      activationSource: 'card_auto',
      transactionId: tx.id,
      studentCode: tx.student_code,
      fullName: tx.full_name,
      email: tx.email,
      notes: 'تفعيل تلقائي عبر بوابة البطاقات الإلكترونية',
    });

    await supabase
      .from('payment_transactions')
      .update({
        status: 'approved',
        provider_ref: providerRef || tx.provider_ref,
        reviewed_at: new Date().toISOString(),
        reviewed_by: 'card_auto_gateway',
        metadata: { ...(tx.metadata || {}), webhook: req.body },
      })
      .eq('id', tx.id);
    return res.json({ ok: true, activated: true });
  }

  await supabase
    .from('payment_transactions')
    .update({
      status: 'failed',
      provider_ref: providerRef || tx.provider_ref,
      metadata: { ...(tx.metadata || {}), webhook: req.body },
    })
    .eq('id', tx.id);
  return res.json({ ok: true, activated: false });
});

/* ============================================================================
 * STUDENT / AUTHENTICATED ENDPOINTS
 * ============================================================================ */

subscriptionsRouter.get('/plans', async (_req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const plans = await getActivePlans(supabase, false);
  return res.json({ plans });
});

subscriptionsRouter.get(
  '/me',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const user = req.platformUser!;

    try {
      const [entitlement, plans, settings, txRes] = await Promise.all([
        getOrInitUserEntitlement(user),
        getActivePlans(supabase, false),
        getPaymentSettings(supabase),
        supabase
          .from('payment_transactions')
          .select('id, user_id, plan_id, amount_iqd, currency, payment_method, provider_ref, sender_phone_or_ref, receipt_storage_key, status, admin_note, created_at, updated_at')
          .eq('user_id', user.uid)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      const planMap = new Map(plans.map((p) => [p.id, p.name_ar]));
      const transactions = (txRes.data || []).map((t: any) => ({
        ...t,
        plan_name_ar: planMap.get(t.plan_id) || t.plan_id,
      }));

      return res.json({
        entitlement,
        plans,
        gateways: getGatewayAvailability(
          settings.manual_payments_enabled,
          settings.card_provider_label
        ),
        paymentInfo: buildPublicPaymentInfo(settings),
        transactions,
      });
    } catch (err: any) {
      console.error('[Subscriptions:me]', err);
      return res.status(500).json({ error: 'تعذر تحميل بيانات الاشتراك حالياً.' });
    }
  }
);

/**
 * POST /api/subscriptions/redeem-voucher
 * Redeems a SUB-... subscription activation voucher strictly separated from MYR-... registration codes.
 */
subscriptionsRouter.post(
  '/redeem-voucher',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const user = req.platformUser!;

    const code = normalizeVoucherCode(req.body?.code);
    if (!code) {
      return res.status(400).json({ error: 'يرجى إدخال كود تفعيل الاشتراك.' });
    }

    if (code.startsWith('MYR-')) {
      return res.status(400).json({
        error:
          'هذا كود تسجيل حساب وليس كود تفعيل اشتراك. يرجى إدخال كود بطاقة الاشتراك الذي يبدأ بـ SUB-',
        code: 'IS_REGISTRATION_CODE',
      });
    }

    if (!/^SUB-[A-Z0-9-]{4,56}$/.test(code)) {
      return res.status(400).json({
        error: 'صيغة كود الاشتراك غير صحيحة. يجب أن يبدأ الكود بـ SUB-',
        code: 'INVALID_FORMAT',
      });
    }

    try {
      const profileMeta = await resolveStudentProfileMeta(user);
      const { data, error } = await supabase.rpc('redeem_subscription_voucher', {
        p_code: code,
        p_user_id: user.uid,
        p_student_code: profileMeta.studentCode,
        p_full_name: profileMeta.fullName,
        p_email: profileMeta.email,
      });

      if (error) {
        console.error('[Subscriptions:redeem-voucher]', error);
        return res.status(500).json({
          error: 'تعذر التحقق من كود التفعيل حالياً. تأكد من تنفيذ ترحيل قاعدة البيانات 0012.',
        });
      }

      const result = data as any;
      if (!result?.ok) {
        return res.status(400).json({
          error: result?.message || 'تعذر تفعيل الكود.',
          code: result?.error_code || 'VOUCHER_REJECTED',
        });
      }

      const entitlement = await getOrInitUserEntitlement(user);
      return res.json({
        ok: true,
        message: `تم تفعيل ${result.plan_name_ar || 'اشتراكك'} بنجاح!`,
        redemption: result,
        entitlement,
      });
    } catch (err: any) {
      console.error('[Subscriptions:redeem-voucher:err]', err);
      return res.status(500).json({ error: 'حدث خطأ أثناء تفعيل الكود.' });
    }
  }
);

/**
 * POST /api/subscriptions/receipt-presign
 * Student-scoped signed upload URL strictly confined to `payment-receipts/<uid>/...`.
 */
subscriptionsRouter.post(
  '/receipt-presign',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const user = req.platformUser!;

    const fileName = String(req.body?.fileName || 'receipt.jpg').trim();
    const mimeType = String(req.body?.mimeType || 'image/jpeg').trim().toLowerCase();
    const totalBytes = Number(req.body?.totalBytes || 0);

    if (!ALLOWED_RECEIPT_MIMES.has(mimeType)) {
      return res.status(400).json({
        error: 'يرجى رفع صورة وصل (JPG, PNG, WEBP) أو ملف PDF فقط.',
      });
    }
    if (!Number.isFinite(totalBytes) || totalBytes <= 0 || totalBytes > MAX_RECEIPT_BYTES) {
      return res.status(400).json({
        error: 'حجم صورة الوصل يجب أن يكون بين 1 بايت و 10 ميجابايت.',
      });
    }

    const safeUid = user.uid.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
    const objectKey = `payment-receipts/${safeUid}/${sanitizeReceiptFileName(fileName)}`;

    try {
      const signed = await createSignedSupabaseUploadUrl(supabase, {
        objectKey,
        mimeType,
      });
      return res.json({
        uploadUrl: signed.signedUrl,
        token: signed.token,
        objectKey: signed.objectKey,
        bucket: signed.bucket,
        expiresAt: signed.expiresAt,
      });
    } catch (err: any) {
      console.error('[Subscriptions:receipt-presign]', err);
      return res.status(500).json({ error: 'تعذر تجهيز رابط رفع صورة الوصل حالياً.' });
    }
  }
);

/**
 * POST /api/subscriptions/checkout/zaincash
 */
subscriptionsRouter.post(
  '/checkout/zaincash',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const user = req.platformUser!;

    const planId = String(req.body?.planId || '').trim();
    const { data: plan } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .eq('is_active', true)
      .maybeSingle();

    if (!plan) {
      return res.status(404).json({ error: 'الباقة المطلوبة غير متاحة.' });
    }

    const gateways = getGatewayAvailability();
    if (!gateways.zaincashAutoEnabled) {
      return res.status(409).json({
        error: 'الدفع التلقائي عبر زين كاش غير مهيأ حالياً. يرجى استخدام التحويل اليدوي وإرفاق صورة الوصل.',
        code: 'GATEWAY_NOT_CONFIGURED',
      });
    }

    const profileMeta = await resolveStudentProfileMeta(user);
    const txId = crypto.randomUUID();
    const appUrl = resolvePublicAppUrl(req.headers.origin || `${req.protocol}://${req.get('host') || 'localhost:3000'}`);

    await supabase.from('payment_transactions').insert({
      id: txId,
      user_id: user.uid,
      student_code: profileMeta.studentCode,
      full_name: profileMeta.fullName,
      email: profileMeta.email,
      plan_id: plan.id,
      amount_iqd: Number(plan.price_iqd),
      currency: 'IQD',
      payment_method: 'zaincash_auto',
      status: 'pending_payment',
    });

    try {
      const session = await createZainCashCheckoutSession({
        orderId: txId,
        amountIqd: Number(plan.price_iqd),
        serviceType: `اشتراك مِعيار - ${plan.name_ar}`,
        redirectUrl: `${appUrl}/api/subscriptions/callback/zaincash`,
      });

      await supabase
        .from('payment_transactions')
        .update({ provider_ref: session.providerTransactionId })
        .eq('id', txId);

      return res.json({
        transactionId: txId,
        checkoutUrl: session.checkoutUrl,
      });
    } catch (err: any) {
      await supabase
        .from('payment_transactions')
        .update({ status: 'failed', metadata: { error: err?.message } })
        .eq('id', txId);
      return res.status(502).json({ error: err?.message || 'تعذر فتح بوابة زين كاش.' });
    }
  }
);

/**
 * POST /api/subscriptions/checkout/card
 */
subscriptionsRouter.post(
  '/checkout/card',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const user = req.platformUser!;

    const planId = String(req.body?.planId || '').trim();
    const { data: plan } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .eq('is_active', true)
      .maybeSingle();

    if (!plan) {
      return res.status(404).json({ error: 'الباقة المطلوبة غير متاحة.' });
    }

    const gateways = getGatewayAvailability();
    if (!gateways.cardAutoEnabled) {
      return res.status(409).json({
        error: 'الدفع التلقائي بالبطاقة غير مهيأ حالياً. يرجى استخدام التحويل اليدوي وإرفاق صورة الوصل.',
        code: 'GATEWAY_NOT_CONFIGURED',
      });
    }

    const profileMeta = await resolveStudentProfileMeta(user);
    const txId = crypto.randomUUID();
    const appUrl = resolvePublicAppUrl(req.headers.origin || `${req.protocol}://${req.get('host') || 'localhost:3000'}`);

    await supabase.from('payment_transactions').insert({
      id: txId,
      user_id: user.uid,
      student_code: profileMeta.studentCode,
      full_name: profileMeta.fullName,
      email: profileMeta.email,
      plan_id: plan.id,
      amount_iqd: Number(plan.price_iqd),
      currency: 'IQD',
      payment_method: 'card_auto',
      status: 'pending_payment',
    });

    try {
      const session = await createCardCheckoutSession({
        orderId: txId,
        amountIqd: Number(plan.price_iqd),
        description: `اشتراك مِعيار - ${plan.name_ar}`,
        customerEmail: profileMeta.email,
        customerName: profileMeta.fullName,
        returnUrl: `${appUrl}/student/subscription?status=pending`,
        webhookUrl: `${appUrl}/api/subscriptions/webhook/card`,
      });

      await supabase
        .from('payment_transactions')
        .update({ provider_ref: session.providerRef })
        .eq('id', txId);

      return res.json({
        transactionId: txId,
        checkoutUrl: session.checkoutUrl,
      });
    } catch (err: any) {
      await supabase
        .from('payment_transactions')
        .update({ status: 'failed', metadata: { error: err?.message } })
        .eq('id', txId);
      return res.status(502).json({ error: err?.message || 'تعذر فتح بوابة البطاقات.' });
    }
  }
);

/**
 * POST /api/subscriptions/submit-manual-payment
 */
subscriptionsRouter.post(
  '/submit-manual-payment',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const user = req.platformUser!;

    const planId = String(req.body?.planId || '').trim();
    const paymentMethod = String(req.body?.paymentMethod || '').trim() as PaymentMethodType;
    const senderPhoneOrRef = String(req.body?.senderPhoneOrRef || '').trim().slice(0, 120);
    const receiptStorageKey = String(req.body?.receiptStorageKey || '').trim().replace(/^sb:\/\//i, '');
    const studentPhone = String(req.body?.studentPhone || '').trim().slice(0, 32);

    if (paymentMethod !== 'zaincash_manual' && paymentMethod !== 'card_manual') {
      return res.status(400).json({ error: 'طريقة الدفع غير صالحة.' });
    }

    if (!senderPhoneOrRef && !receiptStorageKey) {
      return res.status(400).json({
        error: 'يرجى إرفاق صورة وصل التحويل أو إدخال رقم المحفظة/العملية.',
      });
    }

    const safeUid = user.uid.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
    if (receiptStorageKey) {
      if (
        !SAFE_RECEIPT_KEY_RE.test(receiptStorageKey) ||
        !receiptStorageKey.startsWith(`payment-receipts/${safeUid}/`)
      ) {
        return res.status(400).json({ error: 'مسار صورة الوصل غير صالح.' });
      }
      const head = await headObjectInSupabaseStorage(supabase, receiptStorageKey).catch(() => ({
        exists: false,
      }));
      if (!head.exists) {
        return res.status(400).json({
          error: 'لم يتم العثور على صورة الوصل في التخزين. يرجى إعادة رفع الصورة.',
        });
      }
    }

    const { data: plan } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .eq('is_active', true)
      .maybeSingle();

    if (!plan) {
      return res.status(404).json({ error: 'الباقة المطلوبة غير موجودة.' });
    }

    const profileMeta = await resolveStudentProfileMeta(user);
    const txId = crypto.randomUUID();

    const { data: created, error: insertErr } = await supabase
      .from('payment_transactions')
      .insert({
        id: txId,
        user_id: user.uid,
        student_code: profileMeta.studentCode,
        full_name: profileMeta.fullName,
        email: profileMeta.email,
        student_phone: studentPhone || null,
        plan_id: plan.id,
        amount_iqd: Number(plan.price_iqd),
        currency: 'IQD',
        payment_method: paymentMethod,
        sender_phone_or_ref: senderPhoneOrRef || null,
        receipt_storage_key: receiptStorageKey || null,
        status: 'pending_review',
      })
      .select('*')
      .single();

    if (insertErr) {
      console.error('[Subscriptions:submit-manual-payment]', insertErr);
      return res.status(500).json({ error: 'تعذر حفظ طلب التفعيل اليدوي حالياً.' });
    }

    return res.status(201).json({
      ok: true,
      message: 'تم إرسال طلب التفعيل بنجاح! ستتم مراجعة الوصل وتفعيل اشتراكك قريباً.',
      transaction: { ...created, plan_name_ar: plan.name_ar },
    });
  }
);

/* ============================================================================
 * ADMIN-ONLY COMMAND CENTER ENDPOINTS
 * ============================================================================ */

const adminOnly = [authenticatePlatformUser, requirePlatformRoles(['admin'])];

subscriptionsRouter.get('/admin/overview', ...adminOnly, async (_req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  try {
    const [subsRes, txRes, vouchersRes] = await Promise.all([
      supabase.from('user_subscriptions').select('status, trial_ends_at, paid_ends_at'),
      supabase.from('payment_transactions').select('status, amount_iqd'),
      supabase.from('subscription_vouchers').select('status'),
    ]);

    let paidActiveCount = 0;
    let trialActiveCount = 0;
    let trialExpiredCount = 0;
    let subscriptionExpiredCount = 0;
    for (const row of (subsRes.data || []) as any[]) {
      const eff = computeEffectiveStatus(row);
      if (eff.status === 'paid_active') paidActiveCount++;
      else if (eff.status === 'trial_active') trialActiveCount++;
      else if (eff.status === 'subscription_expired') subscriptionExpiredCount++;
      else trialExpiredCount++;
    }

    let pendingManualReceiptsCount = 0;
    let totalRevenueIqd = 0;
    for (const tx of (txRes.data || []) as any[]) {
      if (tx.status === 'pending_review') pendingManualReceiptsCount++;
      if (tx.status === 'approved') totalRevenueIqd += Number(tx.amount_iqd || 0);
    }

    let vouchersTotal = 0;
    let vouchersRedeemed = 0;
    let vouchersUnused = 0;
    let vouchersRevoked = 0;
    for (const v of (vouchersRes.data || []) as any[]) {
      vouchersTotal++;
      if (v.status === 'redeemed') vouchersRedeemed++;
      else if (v.status === 'revoked') vouchersRevoked++;
      else vouchersUnused++;
    }

    const overview: AdminSubscriptionOverview = {
      paidActiveCount,
      trialActiveCount,
      trialExpiredCount,
      subscriptionExpiredCount,
      pendingManualReceiptsCount,
      totalRevenueIqd,
      vouchersTotal,
      vouchersRedeemed,
      vouchersUnused,
      vouchersRevoked,
    };

    return res.json({ overview });
  } catch (err) {
    console.error('[Subscriptions:admin:overview]', err);
    return res.status(500).json({ error: 'تعذر تحميل ملخص الاشتراكات.' });
  }
});

subscriptionsRouter.get('/admin/students', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const filter = String(req.query.filter || 'all').trim();
  const search = String(req.query.search || '').trim().toLowerCase();
  const page = Math.max(1, Number(req.query.page || 1) || 1);
  const limit = Math.min(100, Math.max(10, Number(req.query.limit || 40) || 40));

  try {
    const [subsRes, plans] = await Promise.all([
      supabase
        .from('user_subscriptions')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1000),
      getActivePlans(supabase, true),
    ]);
    const planMap = new Map(plans.map((p) => [p.id, p.name_ar]));

    const rows: AdminStudentSubscriptionRow[] = [];
    const seenUserIds = new Set<string>();

    for (const s of (subsRes.data || []) as any[]) {
      seenUserIds.add(String(s.user_id));
      const eff = computeEffectiveStatus(s);
      rows.push({
        user_id: s.user_id,
        student_code: s.student_code || null,
        full_name: s.full_name || null,
        email: s.email || null,
        effective_status: eff.status,
        plan_id: s.plan_id || null,
        plan_name_ar: s.plan_id ? planMap.get(s.plan_id) || s.plan_id : null,
        activation_source: s.activation_source || 'trial',
        last_voucher_code: s.last_voucher_code || null,
        trial_ends_at: s.trial_ends_at || null,
        paid_ends_at: s.paid_ends_at || null,
        updated_at: s.updated_at || s.created_at,
      });
    }

    // Merge Firebase student accounts that haven't initialized a subscription row yet
    if (adminDb && rows.length < 500) {
      try {
        const snap = await adminDb
          .collection('users')
          .where('role', '==', 'student')
          .limit(300)
          .get();
        snap.forEach((doc) => {
          if (seenUserIds.has(doc.id)) return;
          const d = doc.data() || {};
          rows.push({
            user_id: doc.id,
            student_code: d.studentCode || null,
            full_name: d.fullName || null,
            email: d.email || null,
            effective_status: 'trial_active',
            plan_id: null,
            plan_name_ar: 'لم يبدأ التصفح بعد',
            activation_source: 'trial',
            last_voucher_code: null,
            trial_ends_at: null,
            paid_ends_at: null,
            updated_at: d.createdAt || new Date().toISOString(),
          });
        });
      } catch {
        // Non-fatal fallback
      }
    }

    const filtered = rows.filter((r) => {
      if (filter !== 'all' && r.effective_status !== filter) return false;
      if (search) {
        const hay = `${r.full_name || ''} ${r.student_code || ''} ${r.email || ''} ${r.last_voucher_code || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return res.json({ items, total, page, limit });
  } catch (err) {
    console.error('[Subscriptions:admin:students]', err);
    return res.status(500).json({ error: 'تعذر تحميل تصنيف الطلبة.' });
  }
});

subscriptionsRouter.post(
  '/admin/vouchers/generate',
  ...adminOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const planId = String(req.body?.planId || '').trim();
    const count = Math.min(1000, Math.max(1, Math.floor(Number(req.body?.count || 10))));
    const distributorName = String(req.body?.distributorName || '').trim().slice(0, 120) || null;
    const batchLabel = String(req.body?.batchLabel || '').trim().slice(0, 120) || null;
    const rawExpires = String(req.body?.expiresAt || '').trim();

    const { data: plan } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .maybeSingle();

    if (!plan) {
      return res.status(404).json({ error: 'الباقة المحددة غير موجودة.' });
    }

    let expiresAt: string | null = null;
    if (rawExpires) {
      const parsed = new Date(rawExpires.length === 10 ? `${rawExpires}T23:59:59.999Z` : rawExpires);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'تاريخ انتهاء صلاحية الأكواد غير صالح.' });
      }
      expiresAt = parsed.toISOString();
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
      plan_id: plan.id,
      duration_days: Number(plan.duration_days),
      status: 'unused',
      batch_id: batchId,
      batch_label: batchLabel || `${plan.name_ar} — ${new Date().toISOString().slice(0, 10)}`,
      distributor_name: distributorName,
      expires_at: expiresAt,
      created_by: req.platformUser?.email || req.platformUser?.uid || 'admin',
    }));

    const { data: inserted, error } = await supabase
      .from('subscription_vouchers')
      .insert(rows)
      .select('*');

    if (error) {
      console.error('[Subscriptions:admin:vouchers:generate]', error);
      return res.status(500).json({ error: 'تعذر توليد دفعة الأكواد حالياً.' });
    }

    return res.status(201).json({
      ok: true,
      batchId,
      count: (inserted || []).length,
      vouchers: (inserted || []).map((v: any) => ({ ...v, plan_name_ar: plan.name_ar })),
    });
  }
);

subscriptionsRouter.get('/admin/vouchers', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const statusFilter = String(req.query.status || 'all').trim();
  const distributor = String(req.query.distributorName || '').trim();
  const batchId = String(req.query.batchId || '').trim();
  const search = String(req.query.search || '').trim();
  const format = String(req.query.format || '').trim().toLowerCase();

  let query = supabase
    .from('subscription_vouchers')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(format === 'csv' ? 2000 : 300);

  if (statusFilter === 'unused' || statusFilter === 'redeemed' || statusFilter === 'revoked') {
    query = query.eq('status', statusFilter);
  }
  if (distributor) {
    query = query.ilike('distributor_name', `%${distributor}%`);
  }
  if (batchId) {
    query = query.eq('batch_id', batchId);
  }

  const [{ data, error }, plans] = await Promise.all([query, getActivePlans(supabase, true)]);
  if (error) {
    return res.status(500).json({ error: 'تعذر جلب أكواد التفعيل.' });
  }

  const planMap = new Map(plans.map((p) => [p.id, p.name_ar]));
  const nowMs = Date.now();
  let items = (data || []).map((v: any) => ({
    ...v,
    plan_name_ar: planMap.get(v.plan_id) || v.plan_id,
    is_expired: Boolean(v.status === 'unused' && v.expires_at && new Date(v.expires_at).getTime() < nowMs),
  }));

  if (statusFilter === 'expired') {
    items = items.filter((v) => v.is_expired);
  }

  if (search) {
    const q = search.toLowerCase();
    items = items.filter((v) =>
      `${v.code} ${v.redeemed_by_student_code || ''} ${v.redeemed_by_name || ''} ${v.distributor_name || ''} ${v.batch_id || ''}`
        .toLowerCase()
        .includes(q)
    );
  }

  if (format === 'csv') {
    const header = ['الكود', 'الباقة', 'المدة (يوم)', 'الحالة', 'المكتبة / الموزع', 'الدفعة', 'الطالب المفعّل', 'كود تسجيل الطالب', 'تاريخ التفعيل', 'تاريخ انتهاء الكود'];
    const lines = [
      header.map(csvCell).join(','),
      ...items.map((v) =>
        [
          v.code,
          v.plan_name_ar,
          v.duration_days,
          v.status === 'redeemed' ? 'تم التفعيل' : v.status === 'revoked' ? 'موقوف' : v.is_expired ? 'منتهي' : 'متاح',
          v.distributor_name || '',
          v.batch_label || v.batch_id || '',
          v.redeemed_by_name || '',
          v.redeemed_by_student_code || '',
          v.redeemed_at || '',
          v.expires_at || '',
        ]
          .map(csvCell)
          .join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="miyar-subscription-vouchers.csv"');
    return res.send(`\uFEFF${lines.join('\r\n')}`);
  }

  return res.json({ items });
});

subscriptionsRouter.patch(
  '/admin/vouchers/:code/revoke',
  ...adminOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const code = normalizeVoucherCode(req.params.code);
    const { data: existing } = await supabase
      .from('subscription_vouchers')
      .select('code, status')
      .eq('code', code)
      .maybeSingle();

    if (!existing) return res.status(404).json({ error: 'الكود غير موجود.' });
    if (existing.status === 'redeemed') {
      return res.status(400).json({ error: 'لا يمكن إيقاف كود تم استخدامه مسبقاً.' });
    }

    const { data, error } = await supabase
      .from('subscription_vouchers')
      .update({
        status: 'revoked',
        revoked_at: new Date().toISOString(),
        revoked_by: req.platformUser?.email || req.platformUser?.uid || 'admin',
      })
      .eq('code', code)
      .select('*')
      .single();

    if (error) return res.status(500).json({ error: 'تعذر إيقاف الكود.' });
    return res.json({ ok: true, voucher: data });
  }
);

subscriptionsRouter.get('/admin/payments', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const statusFilter = String(req.query.status || 'all').trim();
  let query = supabase
    .from('payment_transactions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (['pending_review', 'approved', 'rejected', 'pending_payment', 'failed'].includes(statusFilter)) {
    query = query.eq('status', statusFilter);
  }

  const [{ data, error }, plans] = await Promise.all([query, getActivePlans(supabase, true)]);
  if (error) return res.status(500).json({ error: 'تعذر جلب المعاملات المالية.' });

  const planMap = new Map(plans.map((p) => [p.id, p.name_ar]));
  const items = await Promise.all(
    (data || []).map(async (tx: any) => {
      let receiptSignedUrl: string | null = null;
      if (tx.receipt_storage_key && SAFE_RECEIPT_KEY_RE.test(String(tx.receipt_storage_key))) {
        const signed = await createSignedSupabaseDownloadUrl(supabase, {
          objectKey: String(tx.receipt_storage_key),
          fileName: `receipt-${tx.id}`,
          disposition: 'inline',
          expiresInSeconds: 600,
        }).catch(() => null);
        receiptSignedUrl = signed?.url || null;
      }
      return {
        ...tx,
        plan_name_ar: planMap.get(tx.plan_id) || tx.plan_id,
        receipt_signed_url: receiptSignedUrl,
      };
    })
  );

  return res.json({ items });
});

subscriptionsRouter.post(
  '/admin/payments/:id/review',
  ...adminOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const txId = String(req.params.id || '').trim();
    const action = String(req.body?.action || '').trim();
    const adminNote = String(req.body?.adminNote || '').trim().slice(0, 500) || null;

    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).json({ error: 'إجراء المراجعة غير صالح.' });
    }

    const { data: tx } = await supabase
      .from('payment_transactions')
      .select('*')
      .eq('id', txId)
      .maybeSingle();

    if (!tx) return res.status(404).json({ error: 'المعاملة غير موجودة.' });
    if (tx.status === 'approved') {
      return res.status(400).json({ error: 'تم اعتماد هذه المعاملة مسبقاً.' });
    }

    if (action === 'reject') {
      const { data: updated, error } = await supabase
        .from('payment_transactions')
        .update({
          status: 'rejected',
          admin_note: adminNote || 'تعذر التحقق من وصل التحويل.',
          reviewed_by: req.platformUser?.email || req.platformUser?.uid || 'admin',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', txId)
        .select('*')
        .single();
      if (error) return res.status(500).json({ error: 'تعذر رفض الطلب.' });
      return res.json({ ok: true, transaction: updated });
    }

    try {
      const activation = await activateUserSubscription({
        supabase,
        userId: tx.user_id,
        planId: tx.plan_id,
        activationSource: tx.payment_method,
        transactionId: tx.id,
        studentCode: tx.student_code,
        fullName: tx.full_name,
        email: tx.email,
        updatedBy: req.platformUser?.email || req.platformUser?.uid || 'admin',
        notes: adminNote || 'اعتماد وصل دفع يدوي',
      });

      const { data: updated } = await supabase
        .from('payment_transactions')
        .update({
          status: 'approved',
          admin_note: adminNote || 'تم التحقق وتفعيل الاشتراك.',
          reviewed_by: req.platformUser?.email || req.platformUser?.uid || 'admin',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', txId)
        .select('*')
        .single();

      return res.json({ ok: true, transaction: updated, activation });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'تعذر اعتماد الدفع وتفعيل الاشتراك.' });
    }
  }
);

subscriptionsRouter.post(
  '/admin/manual-grant',
  ...adminOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const action = String(req.body?.action || 'grant').trim();
    let userId = String(req.body?.userId || '').trim();
    const studentCode = String(req.body?.studentCode || '').trim().toUpperCase();
    const planId = String(req.body?.planId || '').trim();
    const durationDays = req.body?.durationDays ? Number(req.body.durationDays) : undefined;
    const notes = String(req.body?.notes || '').trim().slice(0, 300) || null;
    let fullName: string | null = null;
    let email: string | null = null;

    if (!userId && studentCode && adminDb) {
      const snap = await adminDb
        .collection('users')
        .where('studentCode', '==', studentCode)
        .limit(1)
        .get()
        .catch(() => null);
      if (snap && !snap.empty) {
        userId = snap.docs[0].id;
        fullName = snap.docs[0].data()?.fullName || null;
        email = snap.docs[0].data()?.email || null;
      }
    }

    if (!userId && studentCode) {
      const { data: sub } = await supabase
        .from('user_subscriptions')
        .select('user_id, full_name, email')
        .eq('student_code', studentCode)
        .maybeSingle();
      if (sub) {
        userId = sub.user_id;
        fullName = sub.full_name;
        email = sub.email;
      }
    }

    if (!userId) {
      return res.status(404).json({ error: 'لم يتم العثور على الطالب المطلوب.' });
    }

    if (action === 'revoke') {
      const pastIso = new Date(Date.now() - 1000).toISOString();
      await supabase
        .from('user_subscriptions')
        .upsert(
          {
            user_id: userId,
            student_code: studentCode || null,
            full_name: fullName,
            email,
            status: 'subscription_expired',
            paid_ends_at: pastIso,
            activation_source: 'admin_manual',
            updated_by: req.platformUser?.email || req.platformUser?.uid || 'admin',
            notes: notes || 'إيقاف اشتراك إداري',
          },
          { onConflict: 'user_id' }
        );
      return res.json({ ok: true, revoked: true });
    }

    if (!planId) {
      return res.status(400).json({ error: 'يرجى اختيار الباقة المطلوبة للتفعيل.' });
    }

    try {
      const activation = await activateUserSubscription({
        supabase,
        userId,
        planId,
        durationDays,
        activationSource: 'admin_manual',
        studentCode: studentCode || null,
        fullName,
        email,
        updatedBy: req.platformUser?.email || req.platformUser?.uid || 'admin',
        notes: notes || 'تفعيل/تمديد يدوي من الإدارة',
      });
      return res.json({ ok: true, activation });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'تعذر تنفيذ التفعيل اليدوي.' });
    }
  }
);

subscriptionsRouter.get('/admin/plans', ...adminOnly, async (_req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const plans = await getActivePlans(supabase, true);
  return res.json({ plans });
});

subscriptionsRouter.patch('/admin/plans/:id', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const planId = String(req.params.id || '').trim();
  const patch: Partial<SubscriptionPlan> = {};

  if (typeof req.body?.name_ar === 'string' && req.body.name_ar.trim()) {
    patch.name_ar = req.body.name_ar.trim().slice(0, 100);
  }
  if (typeof req.body?.description_ar === 'string') {
    patch.description_ar = req.body.description_ar.trim().slice(0, 300);
  }
  if (req.body?.price_iqd !== undefined) {
    const p = Math.round(Number(req.body.price_iqd));
    if (!Number.isFinite(p) || p < 0) return res.status(400).json({ error: 'السعر غير صالح.' });
    patch.price_iqd = p;
  }
  if (req.body?.duration_days !== undefined) {
    const d = Math.round(Number(req.body.duration_days));
    if (!Number.isFinite(d) || d <= 0) return res.status(400).json({ error: 'المدة غير صالحة.' });
    patch.duration_days = d;
  }
  if (req.body?.ai_daily_limit !== undefined) {
    const l = Math.round(Number(req.body.ai_daily_limit));
    if (!Number.isFinite(l) || l <= 0) return res.status(400).json({ error: 'حد الأسئلة الذكية غير صالح.' });
    patch.ai_daily_limit = l;
  }
  if (typeof req.body?.is_active === 'boolean') patch.is_active = req.body.is_active;
  if (typeof req.body?.is_popular === 'boolean') patch.is_popular = req.body.is_popular;
  if (typeof req.body?.is_best_value === 'boolean') patch.is_best_value = req.body.is_best_value;
  if (Array.isArray(req.body?.features_ar)) {
    patch.features_ar = req.body.features_ar.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 12);
  }

  const { data, error } = await supabase
    .from('subscription_plans')
    .update(patch)
    .eq('id', planId)
    .select('*')
    .single();

  if (error) return res.status(500).json({ error: 'تعذر تحديث الباقة.' });
  return res.json({ ok: true, plan: data });
});

subscriptionsRouter.get('/admin/settings', ...adminOnly, async (_req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const settings = await getPaymentSettings(supabase);
  return res.json({
    settings,
    gateways: getGatewayAvailability(settings.manual_payments_enabled, settings.card_provider_label),
  });
});

subscriptionsRouter.patch('/admin/settings', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const allowedStrings = [
    'zaincash_wallet_number',
    'zaincash_wallet_name',
    'zaincash_instructions',
    'card_number',
    'card_holder_name',
    'card_provider_label',
    'card_instructions',
    'whatsapp_support_number',
    'bookshops_note',
  ] as const;

  const payload: Record<string, any> = { id: 'default' };
  for (const key of allowedStrings) {
    if (typeof req.body?.[key] === 'string') {
      payload[key] = req.body[key].trim().slice(0, 600);
    }
  }
  if (req.body?.trial_days !== undefined) {
    payload.trial_days = Math.min(60, Math.max(0, Math.round(Number(req.body.trial_days) || 0)));
  }
  if (req.body?.trial_ai_daily_limit !== undefined) {
    payload.trial_ai_daily_limit = Math.max(0, Math.round(Number(req.body.trial_ai_daily_limit) || 0));
  }
  if (req.body?.expired_ai_daily_limit !== undefined) {
    payload.expired_ai_daily_limit = Math.max(0, Math.round(Number(req.body.expired_ai_daily_limit) || 0));
  }
  if (req.body?.trial_free_first_exercises !== undefined) {
    payload.trial_free_first_exercises = Math.max(0, Math.round(Number(req.body.trial_free_first_exercises) || 0));
  }
  if (typeof req.body?.manual_payments_enabled === 'boolean') {
    payload.manual_payments_enabled = req.body.manual_payments_enabled;
  }

  const { data, error } = await supabase
    .from('payment_settings')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) return res.status(500).json({ error: 'تعذر حفظ إعدادات الدفع.' });
  invalidatePaymentSettingsCache();
  return res.json({ ok: true, settings: data });
});
