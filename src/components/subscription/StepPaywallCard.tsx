import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, KeyRound, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { ExerciseAccessGate } from '../../../shared/subscriptionTypes';
import { useAuthStore } from '../../store/authStore';
import { VoucherRedeemModal } from './VoucherRedeemModal';

interface StepPaywallCardProps {
  accessGate: ExerciseAccessGate;
  onUnlocked: () => void;
}

export function StepPaywallCard({ accessGate, onUnlocked }: StepPaywallCardProps) {
  const { isAuthenticated } = useAuthStore();
  const [voucherOpen, setVoucherOpen] = useState(false);

  const totalSteps = Math.max(2, accessGate.totalStepsCount);
  const isTrialLimit = accessGate.lockReason === 'TRIAL_EXERCISE_LIMIT';

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#D8CFE8] bg-[#FFFFFF] shadow-[0_12px_36px_-12px_rgba(77,60,130,0.18)]">
      {/* Authentic frosted blurred math preview lines underneath */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none space-y-4 p-6 blur-[5px]"
      >
        <div className="flex items-center justify-between">
          <div className="h-6 w-28 rounded-md bg-[#EAE6F7]" />
          <div className="h-4 w-20 rounded bg-[#E5E3F0]" />
        </div>
        <div className="space-y-2.5 text-sm text-[#4D3C82]/70">
          <p>الخطوة 2: نعوّض القيم في المعادلة ونبسّط الحدود المتشابهة للوصول للصيغة القياسية:</p>
          <div
            dir="ltr"
            className="rounded-xl border border-[#ECEAF4] bg-[#F8F7FC] py-4 text-center font-serif text-lg tracking-wide text-[#231B42]"
          >
            z = (a + bi)² = a² − b² + 2abi = 7 + 24i
          </div>
          <p>الخطوة 3: نساوي الجزء الحقيقي بالحقيقي والتخيلي بالتخيلي ثم نحل النظام لإيجاد الجذور.</p>
          <div
            dir="ltr"
            className="rounded-xl border border-[#ECEAF4] bg-[#F8F7FC] py-4 text-center font-serif text-lg tracking-wide text-[#231B42]"
          >
            x = ±4 ,  y = ±3  ⇒  √(7+24i) = ±(4 + 3i)
          </div>
        </div>
        <div className="h-16 rounded-xl bg-[#F4F1FA]" />
      </div>

      {/* Elevated frosted conversion overlay */}
      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-[#FFFFFF]/65 via-[#FFFFFF]/88 to-[#F8F7FC]/98 p-4 sm:p-6">
        <div className="w-full max-w-lg rounded-2xl border border-[#DDD8EE] bg-[#FFFFFF]/95 p-5 text-center shadow-[0_18px_48px_-14px_rgba(77,60,130,0.28)] backdrop-blur-md sm:p-7">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4D3C82] text-[#F0B775] shadow-md">
            <Lock className="h-6 w-6" />
          </div>

          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#F0B775]/60 bg-[#FDF4E7] px-3 py-1 text-[11px] font-bold text-[#7A4A0B]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {isTrialLimit
                ? `متبقي ${accessGate.trialDaysRemaining} أيام في فترتك التجريبية`
                : 'محتوى حصري للمشتركين'}
            </span>
          </div>

          <h3 className="font-cairo text-lg font-black text-[#231B42] sm:text-xl">
            شاهدت الخطوة 1 من {totalSteps} — افتح باقي الخطوات والنتيجة النهائية الآن
          </h3>

          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#5E5875] sm:text-sm">
            {isTrialLimit
              ? 'خلال التجربة المجانية تتوفر أول درس وأول 3 تمارين كاملة. اشترك الآن لفتح جميع الحلول الموثّقة والتحقق الرمزي والمعلم الذكي.'
              : 'اشترك للوصول غير المحدود لكل خطوات الحل التفصيلية، والنتائج النهائية، والأخطاء الشائعة، والملخصات الصوتية.'}
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-[11px] font-semibold text-[#4D3C82]">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#1F7A4D]" />
              تفعيل فوري
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-[#4D3C82]" />
              زين كاش / ماستركارد / بطاقة اشتراك
            </span>
          </div>

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              to={isAuthenticated ? '/student/subscription' : '/login'}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3 font-cairo text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#3E306B]"
            >
              <span>
                {isAuthenticated ? 'اشترك الآن (زين كاش / ماستركارد)' : 'سجّل دخولك واشترك الآن'}
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setVoucherOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#8B85C9]/60 bg-[#F5F3FB] px-4 py-3 font-cairo text-sm font-bold text-[#4D3C82] transition-colors hover:border-[#4D3C82] hover:bg-[#ECE8F8] cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>لدي كود تفعيل اشتراك</span>
            </button>
          </div>
        </div>
      </div>

      <VoucherRedeemModal
        open={voucherOpen}
        onClose={() => setVoucherOpen(false)}
        onSuccess={() => {
          setVoucherOpen(false);
          onUnlocked();
        }}
      />
    </div>
  );
}
