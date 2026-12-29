import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Loader2,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatIqd,
  getActivationSourceLabel,
  getStatusBadgeMeta,
  type MySubscriptionResponse,
  type SubscriptionPlan,
} from '../../../shared/subscriptionTypes';
import {
  fetchMySubscription,
  redeemSubscriptionVoucher,
  startCardCheckout,
  startZainCashCheckout,
  submitManualPayment,
} from '../../services/subscriptionService';
import { uploadReceiptToSupabase } from '../../services/unifiedUploadService';

type CheckoutTab = 'zaincash' | 'card' | 'voucher';

function normalizeCodeInput(raw: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  return raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[‐‑‒–—―−ـ]/g, '-')
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function StudentSubscriptionPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<MySubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Quick voucher redemption box
  const [quickCode, setQuickCode] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickMsg, setQuickMsg] = useState<{ type: 'ok' | 'err'; text: string; detail?: string } | null>(null);

  // Checkout Drawer
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [checkoutTab, setCheckoutTab] = useState<CheckoutTab>('zaincash');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Manual transfer state
  const [senderRef, setSenderRef] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const callbackStatus = searchParams.get('status');

  const loadData = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchMySubscription();
      setData(res);
    } catch (err: any) {
      setLoadError(err?.message || 'تعذر تحميل بيانات اشتراكك حالياً.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCopy = (label: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 2000);
    });
  };

  const handleQuickRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeCodeInput(quickCode);
    if (!cleaned) {
      setQuickMsg({ type: 'err', text: 'يرجى إدخال كود تفعيل الاشتراك.' });
      return;
    }
    if (cleaned.startsWith('MYR-')) {
      setQuickMsg({
        type: 'err',
        text: 'هذا كود تسجيل حساب وليس كود تفعيل اشتراك. يرجى إدخال كود بطاقة الاشتراك الذي يبدأ بـ SUB-',
      });
      return;
    }
    setQuickBusy(true);
    setQuickMsg(null);
    try {
      const res = await redeemSubscriptionVoucher(cleaned);
      setQuickCode('');
      if (res.entitlement) {
        setData((prev) => (prev ? { ...prev, entitlement: res.entitlement } : prev));
      }
      const planName = res.redemption?.plan_name_ar || res.plan?.name_ar || res.entitlement.planNameAr || 'باقة مِعيار';
      const durationDays = res.redemption?.duration_days ?? res.plan?.duration_days ?? res.entitlement.paidDaysRemaining;
      setQuickMsg({
        type: 'ok',
        text: `تم تفعيل ${planName} بنجاح لمدة ${durationDays} يوماً!`,
      });
      await loadData();
    } catch (err: any) {
      const detail =
        err?.status >= 500 && (err?.pgCode || err?.detail)
          ? [err.pgCode ? `رمز: ${err.pgCode}` : '', err.detail || ''].filter(Boolean).join(' — ')
          : undefined;
      setQuickMsg({ type: 'err', text: err?.message || 'تعذر تفعيل الكود.', detail });
    } finally {
      setQuickBusy(false);
    }
  };

  const handleOpenCheckout = (plan: SubscriptionPlan) => {
    setSelectedPlan(plan);
    setCheckoutTab('zaincash');
    setCheckoutMsg(null);
    setSenderRef('');
    setReceiptFile(null);
    setUploadPct(0);
  };

  const handleAutoZainCash = async () => {
    if (!selectedPlan) return;
    setSubmitting(true);
    setCheckoutMsg(null);
    try {
      const res = await startZainCashCheckout(selectedPlan.id);
      window.location.assign(res.checkoutUrl);
    } catch (err: any) {
      setCheckoutMsg({ type: 'err', text: err?.message || 'تعذر فتح بوابة زين كاش.' });
      setSubmitting(false);
    }
  };

  const handleAutoCard = async () => {
    if (!selectedPlan) return;
    setSubmitting(true);
    setCheckoutMsg(null);
    try {
      const res = await startCardCheckout(selectedPlan.id);
      window.location.assign(res.checkoutUrl);
    } catch (err: any) {
      setCheckoutMsg({ type: 'err', text: err?.message || 'تعذر فتح بوابة البطاقات.' });
      setSubmitting(false);
    }
  };

  const handleSubmitManual = async (method: 'zaincash_manual' | 'card_manual') => {
    if (!selectedPlan) return;
    if (!senderRef.trim() && !receiptFile) {
      setCheckoutMsg({
        type: 'err',
        text: 'يرجى إرفاق صورة وصل التحويل أو إدخال رقم المحفظة/العملية.',
      });
      return;
    }

    setSubmitting(true);
    setCheckoutMsg(null);
    try {
      let receiptStorageKey: string | undefined;
      if (receiptFile) {
        const uploaded = await uploadReceiptToSupabase(receiptFile, (pct) => setUploadPct(pct));
        receiptStorageKey = uploaded.objectKey;
      }

      const res = await submitManualPayment({
        planId: selectedPlan.id,
        paymentMethod: method,
        senderPhoneOrRef: senderRef.trim(),
        receiptStorageKey,
        studentPhone: studentPhone.trim() || undefined,
      });

      setCheckoutMsg({ type: 'ok', text: res.message });
      setReceiptFile(null);
      setSenderRef('');
      await loadData();
    } catch (err: any) {
      setCheckoutMsg({ type: 'err', text: err?.message || 'تعذر إرسال طلب التفعيل.' });
    } finally {
      setSubmitting(false);
      setUploadPct(0);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-[#5E5875]">
        <Loader2 className="h-7 w-7 animate-spin text-[#4D3C82]" />
        <p className="text-sm font-medium">جاري تحميل بيانات الاشتراك والباقات...</p>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#E8C5BF] bg-white p-8 text-center">
        <XCircle className="mx-auto mb-3 h-10 w-10 text-[#9A3C2E]" />
        <h1 className="font-cairo text-lg font-bold text-[#231B42]">تعذر تحميل صفحة الاشتراكات</h1>
        <p className="mt-2 text-sm text-[#5E5875]">{loadError || 'حدث خطأ غير متوقع.'}</p>
        <button
          type="button"
          onClick={loadData}
          className="mt-5 rounded-xl bg-[#4D3C82] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#3E306B] cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const { entitlement, plans, gateways, paymentInfo, transactions } = data;
  const statusMeta = getStatusBadgeMeta(entitlement.status);
  const aiPct = entitlement.aiDailyLimit > 0
    ? Math.min(100, Math.round((entitlement.aiUsedToday / entitlement.aiDailyLimit) * 100))
    : 0;
  const whatsappClean = paymentInfo.whatsappSupportNumber.replace(/[^\d]/g, '');
  const whatsappHref = whatsappClean
    ? `https://wa.me/${whatsappClean}?text=${encodeURIComponent(
        `مرحباً فريق مِعيار، أرغب بالاشتراك${selectedPlan ? ` في ${selectedPlan.name_ar}` : ''}. كود حسابي: ${entitlement.studentCode || entitlement.email || ''}`
      )}`
    : null;

  return (
    <div dir="rtl" className="mx-auto max-w-6xl space-y-6 pb-8">
      {/* Redirect Status Notification */}
      {callbackStatus === 'success' ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#B6DCC7] bg-[#EEF7F2] px-5 py-4 text-sm font-bold text-[#1C5D3B]">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>تم استلام دفعتك وتفعيل اشتراكك بنجاح! جميع الحلول والميزات مفتوحة الآن.</span>
          </div>
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="text-xs underline cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      ) : callbackStatus === 'failed' ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E8C5BF] bg-[#FDF2F0] px-5 py-4 text-sm font-bold text-[#9A3C2E]">
          <div className="flex items-center gap-2.5">
            <XCircle className="h-5 w-5 shrink-0" />
            <span>لم تكتمل عملية الدفع الإلكتروني. يمكنك إعادة المحاولة أو استخدام التحويل اليدوي.</span>
          </div>
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="text-xs underline cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      ) : null}

      {/* Top Status Card */}
      <section className="rounded-3xl border border-[#E5E3F0] bg-[#FFFFFF] p-6 shadow-[0_6px_28px_-12px_rgba(77,60,130,0.14)] sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.className}`}
              >
                <Crown className="h-3.5 w-3.5" />
                {entitlement.isPaid ? 'مفعل اشتراك VIP' : statusMeta.label}
              </span>
              {entitlement.studentCode ? (
                <span
                  dir="ltr"
                  className="rounded-full border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-1 font-mono text-xs font-bold text-[#4D3C82]"
                >
                  {entitlement.studentCode}
                </span>
              ) : null}
            </div>

            <h1 className="font-cairo text-2xl font-black text-[#231B42]">
              {entitlement.isPaid
                ? entitlement.planNameAr || 'اشتراك مِعيار الفعّال'
                : 'مركز الاشتراكات وتفعيل الحساب'}
            </h1>

            <p className="text-sm text-[#5E5875]">
              {entitlement.isPaid && entitlement.paidEndsAt ? (
                <>
                  صالح حتى{' '}
                  <strong className="text-[#231B42]">
                    {new Date(entitlement.paidEndsAt).toLocaleDateString('ar-IQ')}
                  </strong>{' '}
                  (متبقي{' '}
                  <strong className="text-[#4D3C82] tabular-nums">
                    {entitlement.paidDaysRemaining} يوم
                  </strong>
                  ) · المصدر: {getActivationSourceLabel(entitlement.activationSource)}
                </>
              ) : entitlement.status === 'trial_active' ? (
                <>
                  تستخدم حالياً التجربة المجانية (متبقي{' '}
                  <strong className="text-[#4D3C82] tabular-nums">
                    {entitlement.trialDaysRemaining} أيام
                  </strong>
                  ). رقّي حسابك لفتح جميع الحلول والأسئلة الذكية.
                </>
              ) : (
                'اشترك الآن لإعادة فتح كافة خطوات الحلول الموثّقة والاستوديو التفاعلي.'
              )}
            </p>
          </div>

          {/* Daily AI Quota Meter */}
          <div className="w-full rounded-2xl border border-[#ECEAF4] bg-[#FAF9FE] p-4 lg:w-72">
            <div className="mb-2 flex items-center justify-between text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 text-[#352C59]">
                <Sparkles className="h-3.5 w-3.5 text-[#4D3C82]" />
                الأسئلة الذكية اليوم
              </span>
              <span className="text-[#4D3C82] tabular-nums">
                {entitlement.aiUsedToday} / {entitlement.aiDailyLimit}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#E5E3F0]">
              <div
                className="h-full rounded-full bg-[#4D3C82] transition-all duration-300"
                style={{ width: `${aiPct}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-[#6B6682]">
              متبقي اليوم:{' '}
              <strong className="text-[#231B42] tabular-nums">{entitlement.aiRemainingToday}</strong>{' '}
              سؤال
            </p>
          </div>
        </div>
      </section>

      {/* Prominent Quick Voucher Redemption Box */}
      <section className="rounded-2xl border border-[#8B85C9]/45 bg-gradient-to-l from-[#4D3C82] to-[#3B2C69] p-5 text-white shadow-[0_12px_32px_-12px_rgba(77,60,130,0.45)] sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F0B775]/20 px-3 py-0.5 text-[11px] font-bold text-[#F0B775]">
              <KeyRound className="h-3.5 w-3.5" />
              <span>تفعيل فوري ببطاقة الاشتراك</span>
            </div>
            <h2 className="font-cairo text-lg font-black">هل لديك كود تفعيل اشتراك (SUB-)؟</h2>
            <p className="text-xs text-[#E4E0F5]">
              أدخل كود بطاقة الاشتراك المطبوعة هنا لفتح جميع المميزات فوراً (منفصل عن كود التسجيل MYR-).
            </p>
          </div>

          <form onSubmit={handleQuickRedeem} className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
            <input
              type="text"
              dir="ltr"
              value={quickCode}
              onChange={(e) => {
                setQuickCode(e.target.value.toUpperCase());
                setQuickMsg(null);
              }}
              placeholder="SUB-S120-XXXX-XXXX"
              className="w-full rounded-xl border border-white/25 bg-white/10 px-4 py-3 text-center font-mono text-sm font-bold tracking-wider text-white placeholder:text-white/50 focus:border-[#F0B775] focus:bg-white/15 focus:outline-none sm:w-64"
            />
            <button
              type="submit"
              disabled={quickBusy}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#F0B775] px-5 py-3 font-cairo text-sm font-black text-[#231B42] transition-colors hover:bg-[#E7A85D] disabled:opacity-60 cursor-pointer"
            >
              {quickBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>تفعيل الآن</span>
            </button>
          </form>
        </div>

        {quickMsg ? (
          <div
            className={`mt-3 rounded-xl px-4 py-2.5 text-xs font-bold ${
              quickMsg.type === 'ok'
                ? 'bg-[#EEF7F2] text-[#1C5D3B]'
                : 'bg-[#FDF2F0] text-[#9A3C2E]'
            }`}
          >
            <div>{quickMsg.text}</div>
            {quickMsg.detail ? (
              <div dir="ltr" className="mt-1 font-mono text-[11px] font-normal opacity-80">
                {quickMsg.detail}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 3 IQD Pricing Cards */}
      <section className="space-y-4">
        <div className="text-center">
          <h2 className="font-cairo text-2xl font-black text-[#231B42]">اختر باقتك المناسبة</h2>
          <p className="mt-1 text-sm text-[#6B6682]">
            جميع الأسعار بالدينار العراقي — الدفع عبر زين كاش، ماستركارد/كي كارد، أو بطاقات الاشتراك
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {plans.map((plan) => {
            const highlighted = plan.is_popular;
            const isBest = plan.is_best_value;
            return (
              <article
                key={plan.id}
                className={`relative flex flex-col justify-between rounded-2xl border bg-[#FFFFFF] p-6 transition-all ${
                  highlighted
                    ? 'border-[#4D3C82] ring-2 ring-[#4D3C82]/15 shadow-[0_14px_38px_-14px_rgba(77,60,130,0.28)]'
                    : isBest
                      ? 'border-[#F0B775] shadow-[0_10px_28px_-12px_rgba(240,183,117,0.3)]'
                      : 'border-[#E5E3F0] hover:border-[#C9C2E3]'
                }`}
              >
                {highlighted ? (
                  <span className="absolute -top-3 start-1/2 -translate-x-1/2 rounded-full bg-[#4D3C82] px-3.5 py-1 text-[11px] font-bold text-white whitespace-nowrap">
                    الأكثر طلباً
                  </span>
                ) : isBest ? (
                  <span className="absolute -top-3 start-1/2 -translate-x-1/2 rounded-full bg-[#F0B775] px-3.5 py-1 text-[11px] font-black text-[#231B42] whitespace-nowrap">
                    أفضل قيمة
                  </span>
                ) : null}

                <div>
                  <h3 className="font-cairo text-lg font-black text-[#231B42]">{plan.name_ar}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#6B6682]">
                    {plan.description_ar}
                  </p>

                  <div className="my-5 border-y border-[#F0EEF7] py-4">
                    <div className="font-cairo text-3xl font-black text-[#4D3C82] tabular-nums">
                      {formatIqd(plan.price_iqd)}
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[#5E5875]">
                      لمدة {plan.duration_days} يوماً · حتى {plan.ai_daily_limit} سؤال ذكي/يوم
                    </p>
                  </div>

                  <ul className="space-y-2.5 text-xs text-[#352C59]">
                    {plan.features_ar.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2 leading-relaxed">
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF7F2] text-[#1C5D3B]">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenCheckout(plan)}
                  className={`mt-6 w-full rounded-xl px-4 py-3 font-cairo text-sm font-bold transition-colors cursor-pointer ${
                    highlighted
                      ? 'bg-[#4D3C82] text-white hover:bg-[#3E306B]'
                      : isBest
                        ? 'bg-[#F0B775] text-[#231B42] hover:bg-[#E7A85D]'
                        : 'border border-[#4D3C82] bg-[#F5F3FB] text-[#4D3C82] hover:bg-[#4D3C82] hover:text-white'
                  }`}
                >
                  اختر هذه الباقة
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Student Transaction History */}
      {transactions.length > 0 ? (
        <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 sm:p-6">
          <h2 className="mb-4 font-cairo text-base font-bold text-[#231B42]">سجل طلبات الدفع والتفعيل</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-right text-xs">
              <thead>
                <tr className="border-b border-[#ECEAF4] text-[#6B6682]">
                  <th className="py-2.5 font-semibold">الباقة</th>
                  <th className="py-2.5 font-semibold">المبلغ</th>
                  <th className="py-2.5 font-semibold">طريقة الدفع</th>
                  <th className="py-2.5 font-semibold">التاريخ</th>
                  <th className="py-2.5 font-semibold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F1F8]">
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-3 font-bold text-[#231B42]">{tx.plan_name_ar || tx.plan_id}</td>
                    <td className="py-3 font-semibold text-[#4D3C82] tabular-nums">
                      {formatIqd(tx.amount_iqd)}
                    </td>
                    <td className="py-3 text-[#5E5875]">
                      {getActivationSourceLabel(tx.payment_method)}
                    </td>
                    <td className="py-3 text-[#6B6682] tabular-nums">
                      {new Date(tx.created_at).toLocaleDateString('ar-IQ')}
                    </td>
                    <td className="py-3">
                      {tx.status === 'approved' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF7F2] px-2.5 py-0.5 font-bold text-[#1C5D3B]">
                          <CheckCircle2 className="h-3 w-3" />
                          مقبول ومفعّل
                        </span>
                      ) : tx.status === 'pending_review' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF4E7] px-2.5 py-0.5 font-bold text-[#7A4A0B]">
                          <Clock className="h-3 w-3" />
                          قيد المراجعة
                        </span>
                      ) : tx.status === 'rejected' ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-[#FDF2F0] px-2.5 py-0.5 font-bold text-[#9A3C2E]"
                          title={tx.admin_note || ''}
                        >
                          <XCircle className="h-3 w-3" />
                          مرفوض {tx.admin_note ? `— ${tx.admin_note}` : ''}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#F5F4FA] px-2.5 py-0.5 font-semibold text-[#5E5875]">
                          {tx.status === 'pending_payment' ? 'بانتظار الدفع' : 'غير مكتمل'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Checkout Drawer / Modal */}
      {selectedPlan ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#18122E]/60 p-3 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          onClick={() => !submitting && setSelectedPlan(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#F0EEF7] pb-4">
              <div>
                <p className="text-xs font-semibold text-[#6B6682]">إتمام الاشتراك</p>
                <h3 className="font-cairo text-xl font-black text-[#231B42]">
                  {selectedPlan.name_ar} —{' '}
                  <span className="text-[#4D3C82]">{formatIqd(selectedPlan.price_iqd)}</span>
                </h3>
                <p className="mt-0.5 text-xs text-[#6B6682]">
                  المدة: {selectedPlan.duration_days} يوماً
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlan(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E3F0] text-[#5E5875] hover:bg-[#F8F7FC] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Payment Method Tabs */}
            <div className="mb-5 grid grid-cols-3 gap-2 rounded-2xl border border-[#ECEAF4] bg-[#F8F7FC] p-1.5">
              <button
                type="button"
                onClick={() => {
                  setCheckoutTab('zaincash');
                  setCheckoutMsg(null);
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                  checkoutTab === 'zaincash'
                    ? 'bg-[#4D3C82] text-white'
                    : 'text-[#5E5875] hover:bg-white'
                }`}
              >
                <Wallet className="h-4 w-4" />
                <span>زين كاش</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCheckoutTab('card');
                  setCheckoutMsg(null);
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                  checkoutTab === 'card'
                    ? 'bg-[#4D3C82] text-white'
                    : 'text-[#5E5875] hover:bg-white'
                }`}
              >
                <CreditCard className="h-4 w-4" />
                <span>ماستركارد / كي كارد</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCheckoutTab('voucher');
                  setCheckoutMsg(null);
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                  checkoutTab === 'voucher'
                    ? 'bg-[#4D3C82] text-white'
                    : 'text-[#5E5875] hover:bg-white'
                }`}
              >
                <KeyRound className="h-4 w-4" />
                <span>كود الاشتراك</span>
              </button>
            </div>

            {/* Tab 1: ZainCash */}
            {checkoutTab === 'zaincash' ? (
              <div className="space-y-4">
                {gateways.zaincashAutoEnabled ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleAutoZainCash}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3.5 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                    <span>الدفع الفوري عبر زين كاش العراق</span>
                  </button>
                ) : null}

                {gateways.manualPaymentsEnabled ? (
                  <div className="space-y-3 rounded-2xl border border-[#ECEAF4] bg-[#FAF9FE] p-4">
                    <p className="text-xs font-bold text-[#352C59]">
                      التحويل اليدوي عبر محفظة زين كاش:
                    </p>
                    <p className="text-xs leading-relaxed text-[#5E5875]">
                      {paymentInfo.zaincashInstructions}
                    </p>

                    {paymentInfo.zaincashWalletNumber ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DDD8EE] bg-white px-4 py-3">
                        <div>
                          <div className="text-[11px] text-[#6B6682]">{paymentInfo.zaincashWalletName}</div>
                          <div dir="ltr" className="font-mono text-base font-black text-[#231B42]">
                            {paymentInfo.zaincashWalletNumber}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy('zc', paymentInfo.zaincashWalletNumber)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#F5F3FB] px-3 py-1.5 text-xs font-bold text-[#4D3C82] hover:bg-[#EAE6F7] cursor-pointer"
                        >
                          {copiedKey === 'zc' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedKey === 'zc' ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-[#F0B775]/60 bg-[#FDF4E7] px-3.5 py-2.5 text-xs text-[#7A4A0B]">
                        لم تُضبط بيانات المحفظة بعد من الإدارة. يمكنك التواصل مباشرة عبر واتساب أو استخدام كود الاشتراك SUB-.
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-[#352C59]">
                          رقم المحفظة المحوّل منها / رقم العملية
                        </label>
                        <input
                          type="text"
                          value={senderRef}
                          onChange={(e) => setSenderRef(e.target.value)}
                          placeholder="مثال: 0780XXXXXXX"
                          className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-[#352C59]">
                          رقم هاتفك للتواصل (اختياري)
                        </label>
                        <input
                          type="tel"
                          value={studentPhone}
                          onChange={(e) => setStudentPhone(e.target.value)}
                          placeholder="0770XXXXXXX"
                          className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                        />
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#C9C2E3] bg-white px-4 py-4 text-xs font-bold text-[#4D3C82] hover:bg-[#F5F3FB]">
                      <ImagePlus className="h-4 w-4" />
                      <span className="truncate">
                        {receiptFile ? `تم اختيار: ${receiptFile.name}` : 'ارفع صورة وصل التحويل (JPG/PNG/PDF)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="sr-only"
                        onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                      />
                    </label>

                    {uploadPct > 0 && uploadPct < 100 ? (
                      <div className="h-2 overflow-hidden rounded-full bg-[#E5E3F0]">
                        <div
                          className="h-full rounded-full bg-[#4D3C82] transition-all"
                          style={{ width: `${uploadPct}%` }}
                        />
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmitManual('zaincash_manual')}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                      <span>إرسال الوصل وتفعيل الاشتراك</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Tab 2: MasterCard / QiCard */}
            {checkoutTab === 'card' ? (
              <div className="space-y-4">
                {gateways.cardAutoEnabled ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleAutoCard}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3.5 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
                    <span>الدفع الإلكتروني ({gateways.cardProviderLabel})</span>
                  </button>
                ) : null}

                <div className="space-y-3 rounded-2xl border border-[#ECEAF4] bg-[#FAF9FE] p-4">
                  <p className="text-xs font-bold text-[#352C59]">
                    التحويل عبر {paymentInfo.cardProviderLabel}:
                  </p>
                  <p className="text-xs leading-relaxed text-[#5E5875]">
                    {paymentInfo.cardInstructions}
                  </p>

                  {paymentInfo.cardNumber ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DDD8EE] bg-white px-4 py-3">
                      <div>
                        <div className="text-[11px] text-[#6B6682]">{paymentInfo.cardHolderName}</div>
                        <div dir="ltr" className="font-mono text-base font-black text-[#231B42]">
                          {paymentInfo.cardNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('card', paymentInfo.cardNumber)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F5F3FB] px-3 py-1.5 text-xs font-bold text-[#4D3C82] hover:bg-[#EAE6F7] cursor-pointer"
                      >
                        {copiedKey === 'card' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedKey === 'card' ? 'تم النسخ' : 'نسخ'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#F0B775]/60 bg-[#FDF4E7] px-3.5 py-2.5 text-xs text-[#7A4A0B]">
                      لم تُضبط أرقام البطاقة بعد من الإدارة. يمكنك التواصل مباشرة عبر واتساب أو استخدام كود الاشتراك SUB-.
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#352C59]">
                        رقم المرجع / آخر 4 أرقام
                      </label>
                      <input
                        type="text"
                        value={senderRef}
                        onChange={(e) => setSenderRef(e.target.value)}
                        placeholder="رقم عملية التحويل"
                        className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#352C59]">
                        رقم هاتفك للتواصل (اختياري)
                      </label>
                      <input
                        type="tel"
                        value={studentPhone}
                        onChange={(e) => setStudentPhone(e.target.value)}
                        placeholder="0770XXXXXXX"
                        className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#C9C2E3] bg-white px-4 py-4 text-xs font-bold text-[#4D3C82] hover:bg-[#F5F3FB]">
                    <ImagePlus className="h-4 w-4" />
                    <span className="truncate">
                      {receiptFile ? `تم اختيار: ${receiptFile.name}` : 'ارفع صورة إيصال التحويل'}
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="sr-only"
                      onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    />
                  </label>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmitManual('card_manual')}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                    <span>إرسال الوصل وتفعيل الاشتراك</span>
                  </button>
                </div>
              </div>
            ) : null}

            {/* Tab 3: Subscription Voucher */}
            {checkoutTab === 'voucher' ? (
              <div className="space-y-4">
                <form onSubmit={handleQuickRedeem} className="space-y-3 rounded-2xl border border-[#ECEAF4] bg-[#FAF9FE] p-4">
                  <p className="text-xs leading-relaxed text-[#5E5875]">
                    {paymentInfo.bookshopsNote}
                  </p>
                  <input
                    type="text"
                    dir="ltr"
                    value={quickCode}
                    onChange={(e) => {
                      setQuickCode(e.target.value.toUpperCase());
                      setQuickMsg(null);
                    }}
                    placeholder="SUB-S120-XXXX-XXXX"
                    className="w-full rounded-xl border border-[#D8D4E8] bg-white px-4 py-3 text-center font-mono text-base font-bold tracking-wider text-[#231B42] focus:border-[#4D3C82] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={quickBusy}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
                  >
                    {quickBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                    <span>تفعيل كود الاشتراك فوراً</span>
                  </button>
                </form>

                {whatsappHref ? (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#B6DCC7] bg-[#EEF7F2] px-4 py-3 text-xs font-bold text-[#1C5D3B] hover:bg-[#E1F3E8]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>اطلب بطاقة اشتراك عبر واتساب الآن</span>
                  </a>
                ) : null}
              </div>
            ) : null}

            {checkoutMsg ? (
              <div
                className={`mt-4 rounded-xl px-4 py-3 text-xs font-bold ${
                  checkoutMsg.type === 'ok'
                    ? 'border border-[#B6DCC7] bg-[#EEF7F2] text-[#1C5D3B]'
                    : 'border border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]'
                }`}
              >
                {checkoutMsg.text}
              </div>
            ) : null}

            {quickMsg && checkoutTab === 'voucher' ? (
              <div
                className={`mt-3 rounded-xl px-4 py-3 text-xs font-bold ${
                  quickMsg.type === 'ok'
                    ? 'border border-[#B6DCC7] bg-[#EEF7F2] text-[#1C5D3B]'
                    : 'border border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]'
                }`}
              >
                <div>{quickMsg.text}</div>
                {quickMsg.detail ? (
                  <div dir="ltr" className="mt-1 font-mono text-[11px] font-normal opacity-80">
                    {quickMsg.detail}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
