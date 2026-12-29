import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Sparkles, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { redeemSubscriptionVoucher } from '../../services/subscriptionService';
import { useAuthStore } from '../../store/authStore';

interface VoucherRedeemModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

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

export function VoucherRedeemModal({ open, onClose, onSuccess }: VoucherRedeemModalProps) {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthStore();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ text: string; detail?: string } | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    planName: string;
    durationDays: number;
    endsAt: string;
  } | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onClose();
      navigate('/login');
      return;
    }
    const cleaned = normalizeCodeInput(code);
    if (!cleaned) {
      setError({ text: 'يرجى كتابة كود بطاقة الاشتراك الذي يبدأ بـ SUB-' });
      return;
    }
    if (cleaned.startsWith('MYR-')) {
      setError({
        text: 'هذا كود تسجيل حساب وليس كود تفعيل اشتراك. يرجى إدخال كود بطاقة الاشتراك الذي يبدأ بـ SUB-',
      });
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await redeemSubscriptionVoucher(cleaned);
      setSuccessInfo({
        planName: res.redemption?.plan_name_ar || res.plan?.name_ar || res.entitlement.planNameAr || 'باقة مِعيار',
        durationDays: res.redemption?.duration_days ?? res.plan?.duration_days ?? res.entitlement.paidDaysRemaining,
        endsAt: res.redemption?.paid_ends_at || res.entitlement.paidEndsAt || new Date().toISOString(),
      });
      onSuccess?.();
    } catch (err: any) {
      const detail =
        err?.status >= 500 && (err?.pgCode || err?.detail)
          ? [err.pgCode ? `رمز: ${err.pgCode}` : '', err.detail || ''].filter(Boolean).join(' — ')
          : undefined;
      setError({
        text: err?.message || 'تعذر تفعيل الكود، يرجى التأكد من صحته.',
        detail,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setError(null);
    setCode('');
    setSuccessInfo(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18122E]/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="تفعيل كود الاشتراك"
      onClick={handleClose}
    >
      <div
        dir="rtl"
        className="w-full max-w-md rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-6 shadow-[0_24px_60px_-16px_rgba(24,18,46,0.4)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F2EFFA] text-[#4D3C82]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-cairo text-lg font-bold text-[#231B42]">تفعيل كود الاشتراك</h2>
              <p className="text-xs text-[#6B6682]">مخصص لبطاقات الاشتراك التي تبدأ بـ SUB-</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E3F0] text-[#5E5875] hover:bg-[#F8F7FC] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {successInfo ? (
          <div className="space-y-4 py-3 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF7F2] text-[#1C5D3B]">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1 rounded-full bg-[#FDF4E7] px-3 py-1 text-xs font-bold text-[#7A4A0B]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>تم التفعيل بنجاح</span>
              </div>
              <h3 className="font-cairo text-xl font-black text-[#231B42]">
                مرحباً بك في {successInfo.planName}
              </h3>
              <p className="text-sm text-[#5E5875]">
                تم فتح جميع الحلول الموثّقة والأسئلة الذكية لمدة{' '}
                <strong className="text-[#4D3C82]">{successInfo.durationDays} يوماً</strong>
                {' '}(حتى {new Date(successInfo.endsAt).toLocaleDateString('ar-IQ')}).
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full rounded-xl bg-[#4D3C82] px-5 py-3 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] cursor-pointer"
            >
              متابعة الحل الآن
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="voucher-code-input" className="block text-xs font-bold text-[#352C59]">
                أدخل كود بطاقة الاشتراك
              </label>
              <input
                id="voucher-code-input"
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase());
                  setError(null);
                }}
                placeholder="SUB-S120-XXXX-XXXX"
                autoComplete="off"
                className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-4 py-3 text-center font-mono text-base font-bold tracking-wider text-[#231B42] placeholder:text-[#A29BB8] focus:border-[#4D3C82] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8B85C9]/25"
              />
              <p className="text-[11px] leading-relaxed text-[#6B6682]">
                ملاحظة: كود تسجيل الحساب (MYR-) يُستخدم لإنشاء الحساب فقط، بينما كود الاشتراك يبدأ دائماً بـ{' '}
                <strong dir="ltr" className="font-mono text-[#4D3C82]">
                  SUB-
                </strong>
                .
              </p>
            </div>

            {error ? (
              <div className="rounded-xl border border-[#E8C5BF] bg-[#FDF2F0] px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-[#9A3C2E]">
                <div>{error.text}</div>
                {error.detail ? (
                  <div dir="ltr" className="mt-1 font-mono text-[11px] font-normal opacity-80">
                    {error.detail}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3 font-cairo text-sm font-bold text-white transition-colors hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>جاري التحقق...</span>
                  </>
                ) : (
                  <span>تفعيل الاشتراك فوراً</span>
                )}
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] px-4 py-3 text-xs font-bold text-[#5E5875] hover:bg-[#F8F7FC] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
