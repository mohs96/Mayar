import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Sparkles, Timer } from 'lucide-react';
import type { UserEntitlement } from '../../../shared/subscriptionTypes';
import { fetchMySubscription, onSubscriptionChanged } from '../../services/subscriptionService';
import { useAuthStore } from '../../store/authStore';

export function SubscriptionTrialBanner() {
  const { user, isAuthenticated } = useAuthStore();
  const [entitlement, setEntitlement] = useState<UserEntitlement | null>(null);

  const load = () => {
    if (!isAuthenticated || user?.role !== 'student') {
      setEntitlement(null);
      return;
    }
    fetchMySubscription()
      .then((res) => setEntitlement(res.entitlement))
      .catch(() => {
        // Silent banner failure when offline or unauthenticated
      });
  };

  useEffect(() => {
    load();
    return onSubscriptionChanged(load);
  }, [isAuthenticated, user?.uid, user?.role]);

  if (!entitlement || entitlement.isStaff || entitlement.isPaid) {
    return null;
  }

  if (entitlement.status === 'trial_active') {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#F0B775]/60 bg-gradient-to-l from-[#FDF4E7] via-[#FFFFFF] to-[#F5F3FB] px-4 py-2.5 text-xs shadow-[0_2px_10px_-4px_rgba(77,60,130,0.08)]">
        <div className="flex flex-wrap items-center gap-2 text-[#352C59]">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#F0B775]/30 text-[#7A4A0B]">
            <Timer className="h-3.5 w-3.5" />
          </span>
          <span className="font-bold">
            فترتك المجانية: متبقي{' '}
            <span className="text-[#4D3C82] tabular-nums">{entitlement.trialDaysRemaining} أيام</span>
          </span>
          <span className="text-[#A29BB8]">•</span>
          <span className="font-semibold text-[#5E5875]">
            متبقي{' '}
            <span className="font-bold text-[#4D3C82] tabular-nums">
              {entitlement.aiRemainingToday}
            </span>{' '}
            أسئلة ذكية اليوم
          </span>
        </div>

        <Link
          to="/student/subscription"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 font-cairo text-[11px] font-bold text-white transition-colors hover:bg-[#3E306B]"
        >
          <Sparkles className="h-3 w-3 text-[#F0B775]" />
          <span>رقّي حسابك</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#4D3C82]/25 bg-[#4D3C82] px-4 py-2.5 text-xs text-white shadow-sm">
      <div className="flex items-center gap-2">
        <Crown className="h-4 w-4 shrink-0 text-[#F0B775]" />
        <span className="font-bold">
          {entitlement.status === 'subscription_expired'
            ? 'انتهى اشتراكك — جدّد الآن لإعادة فتح كافة الحلول والأسئلة الذكية.'
            : 'انتهت فترتك التجريبية — اشترك الآن لفتح جميع خطوات الحلول الموثّقة.'}
        </span>
      </div>

      <Link
        to="/student/subscription"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#F0B775] px-3.5 py-1.5 font-cairo text-[11px] font-black text-[#231B42] transition-colors hover:bg-[#E7A85D]"
      >
        <span>تفعيل الاشتراك الآن</span>
      </Link>
    </div>
  );
}
