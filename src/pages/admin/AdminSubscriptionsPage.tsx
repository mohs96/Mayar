import React, { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  Download,
  ExternalLink,
  Eye,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatIqd,
  getActivationSourceLabel,
  getStatusBadgeMeta,
  type AdminStudentSubscriptionRow,
  type AdminSubscriptionOverview,
  type PaymentSettings,
  type PaymentTransaction,
  type SubscriptionGatewayStatus,
  type SubscriptionPlan,
  type SubscriptionVoucher,
} from '../../../shared/subscriptionTypes';
import {
  adminManualGrantSubscription,
  downloadAdminVouchersCsv,
  fetchAdminPaymentSettings,
  fetchAdminPayments,
  fetchAdminPlans,
  fetchAdminStudents,
  fetchAdminSubscriptionOverview,
  fetchAdminVouchers,
  generateAdminVouchers,
  reviewAdminPayment,
  revokeAdminVoucher,
  updateAdminPaymentSettings,
  updateAdminPlan,
} from '../../services/subscriptionService';

type AdminTab = 'students' | 'vouchers' | 'payments' | 'settings';

export function AdminSubscriptionsPage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('students');
  const [overview, setOverview] = useState<AdminSubscriptionOverview | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Tab 1: Students
  const [studentFilter, setStudentFilter] = useState('all');
  const [studentSearch, setStudentSearch] = useState('');
  const [students, setStudents] = useState<AdminStudentSubscriptionRow[]>([]);
  const [studentsTotal, setStudentsTotal] = useState(0);
  const [studentsLoading, setStudentsLoading] = useState(false);

  // Manual Grant Modal
  const [grantTarget, setGrantTarget] = useState<AdminStudentSubscriptionRow | null>(null);
  const [grantPlanId, setGrantPlanId] = useState('plan_semester');
  const [grantDays, setGrantDays] = useState('');
  const [grantNotes, setGrantNotes] = useState('');
  const [grantBusy, setGrantBusy] = useState(false);

  // Tab 2: Vouchers
  const [vouchers, setVouchers] = useState<Array<SubscriptionVoucher & { is_expired?: boolean }>>([]);
  const [voucherStatus, setVoucherStatus] = useState('all');
  const [voucherSearch, setVoucherSearch] = useState('');
  const [vouchersLoading, setVouchersLoading] = useState(false);
  const [genPlanId, setGenPlanId] = useState('plan_monthly');
  const [genCount, setGenCount] = useState('50');
  const [genDistributor, setGenDistributor] = useState('');
  const [genBatchLabel, setGenBatchLabel] = useState('');
  const [genExpiresAt, setGenExpiresAt] = useState('');
  const [genBusy, setGenBusy] = useState(false);
  const [copiedVoucherCode, setCopiedVoucherCode] = useState<string | null>(null);

  // Tab 3: Payments
  const [payments, setPayments] = useState<PaymentTransaction[]>([]);
  const [paymentStatus, setPaymentStatus] = useState('pending_review');
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PaymentTransaction | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  // Tab 4: Settings
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [gateways, setGateways] = useState<SubscriptionGatewayStatus | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  const loadOverviewAndPlans = async () => {
    try {
      const [ov, pl] = await Promise.all([
        fetchAdminSubscriptionOverview(),
        fetchAdminPlans(),
      ]);
      setOverview(ov.overview);
      setPlans(pl.plans);
      if (pl.plans[0]?.id) {
        setGenPlanId((prev) => prev || pl.plans[0].id);
        setGrantPlanId((prev) => prev || pl.plans[0].id);
      }
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر تحميل ملخص الاشتراكات.');
    }
  };

  const loadStudents = async () => {
    setStudentsLoading(true);
    try {
      const res = await fetchAdminStudents({
        filter: studentFilter,
        search: studentSearch.trim(),
        page: 1,
        limit: 80,
      });
      setStudents(res.items);
      setStudentsTotal(res.total);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر جلب تصنيف الطلبة.');
    } finally {
      setStudentsLoading(false);
    }
  };

  const loadVouchers = async () => {
    setVouchersLoading(true);
    try {
      const res = await fetchAdminVouchers({
        status: voucherStatus,
        search: voucherSearch.trim(),
      });
      setVouchers(res.items);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر جلب أكواد التفعيل.');
    } finally {
      setVouchersLoading(false);
    }
  };

  const loadPayments = async () => {
    setPaymentsLoading(true);
    try {
      const res = await fetchAdminPayments(paymentStatus);
      setPayments(res.items);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر جلب طلبات الدفع.');
    } finally {
      setPaymentsLoading(false);
    }
  };

  const loadSettings = async () => {
    try {
      const res = await fetchAdminPaymentSettings();
      setSettings(res.settings);
      setGateways(res.gateways);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر تحميل إعدادات الدفع.');
    }
  };

  useEffect(() => {
    loadOverviewAndPlans();
    loadStudents();
  }, []);

  useEffect(() => {
    if (activeTab === 'students') loadStudents();
    else if (activeTab === 'vouchers') loadVouchers();
    else if (activeTab === 'payments') loadPayments();
    else if (activeTab === 'settings') loadSettings();
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'students') loadStudents();
  }, [studentFilter]);

  useEffect(() => {
    if (activeTab === 'vouchers') loadVouchers();
  }, [voucherStatus]);

  useEffect(() => {
    if (activeTab === 'payments') loadPayments();
  }, [paymentStatus]);

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantTarget) return;
    setGrantBusy(true);
    try {
      await adminManualGrantSubscription({
        action: 'grant',
        userId: grantTarget.user_id,
        studentCode: grantTarget.student_code || undefined,
        planId: grantPlanId,
        durationDays: grantDays ? Number(grantDays) : undefined,
        notes: grantNotes || undefined,
      });
      showToast('ok', `تم تفعيل/تمديد اشتراك ${grantTarget.full_name || grantTarget.student_code || 'الطالب'} بنجاح.`);
      setGrantTarget(null);
      setGrantDays('');
      setGrantNotes('');
      await Promise.all([loadStudents(), loadOverviewAndPlans()]);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر التفعيل اليدوي.');
    } finally {
      setGrantBusy(false);
    }
  };

  const handleRevokeStudentSub = async () => {
    if (!grantTarget) return;
    setGrantBusy(true);
    try {
      await adminManualGrantSubscription({
        action: 'revoke',
        userId: grantTarget.user_id,
        studentCode: grantTarget.student_code || undefined,
        notes: grantNotes || 'إيقاف إداري',
      });
      showToast('ok', 'تم إيقاف اشتراك الطالب.');
      setGrantTarget(null);
      await Promise.all([loadStudents(), loadOverviewAndPlans()]);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر إيقاف الاشتراك.');
    } finally {
      setGrantBusy(false);
    }
  };

  const handleGenerateVouchers = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenBusy(true);
    try {
      const countNum = Math.min(1000, Math.max(1, Number(genCount) || 10));
      const res = await generateAdminVouchers({
        planId: genPlanId,
        count: countNum,
        distributorName: genDistributor.trim() || undefined,
        batchLabel: genBatchLabel.trim() || undefined,
        expiresAt: genExpiresAt || undefined,
      });
      showToast('ok', `تم توليد ${res.count} كود اشتراك SUB- بنجاح (دفعة ${res.batchId}).`);
      setGenDistributor('');
      setGenBatchLabel('');
      await Promise.all([loadVouchers(), loadOverviewAndPlans()]);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر توليد دفعة الأكواد.');
    } finally {
      setGenBusy(false);
    }
  };

  const handleRevokeVoucher = async (code: string) => {
    try {
      await revokeAdminVoucher(code);
      showToast('ok', `تم إيقاف الكود ${code}.`);
      await Promise.all([loadVouchers(), loadOverviewAndPlans()]);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر إيقاف الكود.');
    }
  };

  const handleCopyVoucher = (code: string) => {
    navigator.clipboard?.writeText(code).then(() => {
      setCopiedVoucherCode(code);
      setTimeout(() => setCopiedVoucherCode((prev) => (prev === code ? null : prev)), 1800);
    });
  };

  const handleApprovePayment = async (tx: PaymentTransaction) => {
    setReviewingId(tx.id);
    try {
      await reviewAdminPayment(tx.id, 'approve', 'تم التحقق من وصل التحويل وتفعيل الاشتراك.');
      showToast('ok', `تم اعتماد دفعة ${tx.full_name || tx.student_code || ''} وتفعيل اشتراكه فوراً!`);
      await Promise.all([loadPayments(), loadOverviewAndPlans()]);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر اعتماد الدفعة.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleRejectPayment = async () => {
    if (!rejectTarget) return;
    setReviewingId(rejectTarget.id);
    try {
      await reviewAdminPayment(rejectTarget.id, 'reject', rejectNote || 'تعذر التحقق من وصل التحويل.');
      showToast('ok', 'تم رفض الطلب مع إرسال سبب الرفض.');
      setRejectTarget(null);
      setRejectNote('');
      await Promise.all([loadPayments(), loadOverviewAndPlans()]);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر رفض الطلب.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleSavePlan = async (plan: SubscriptionPlan) => {
    setSavingPlanId(plan.id);
    try {
      await updateAdminPlan(plan.id, {
        name_ar: plan.name_ar,
        description_ar: plan.description_ar,
        price_iqd: plan.price_iqd,
        duration_days: plan.duration_days,
        ai_daily_limit: plan.ai_daily_limit,
        is_active: plan.is_active,
        is_popular: plan.is_popular,
        is_best_value: plan.is_best_value,
      });
      showToast('ok', `تم حفظ تحديثات "${plan.name_ar}".`);
      await loadOverviewAndPlans();
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر حفظ الباقة.');
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSettingsSaving(true);
    try {
      await updateAdminPaymentSettings(settings);
      showToast('ok', 'تم حفظ إعدادات الدفع والفترة التجريبية بنجاح.');
      await loadSettings();
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر حفظ الإعدادات.');
    } finally {
      setSettingsSaving(false);
    }
  };

  return (
    <div dir="rtl" className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-cairo text-2xl font-black text-[#231B42]">
            الاشتراكات والأكواد والمدفوعات
          </h1>
          <p className="mt-0.5 text-sm text-[#6B6682]">
            إدارة المشتركين، بطاقات تفعيل الاشتراك (SUB-)، ومراجعة إيصالات زين كاش وماستركارد/كي كارد.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            loadOverviewAndPlans();
            if (activeTab === 'students') loadStudents();
            if (activeTab === 'vouchers') loadVouchers();
            if (activeTab === 'payments') loadPayments();
            if (activeTab === 'settings') loadSettings();
          }}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-[#E5E3F0] bg-white px-4 py-2 text-xs font-bold text-[#4D3C82] hover:bg-[#F5F3FB] cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {/* Toast */}
      {toast ? (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-bold ${
            toast.type === 'ok'
              ? 'border-[#B6DCC7] bg-[#EEF7F2] text-[#1C5D3B]'
              : 'border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* KPI Summary Cards */}
      {overview ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <KpiCard label="مشتركون فعّالون" value={overview.paidActiveCount} tone="green" />
          <KpiCard label="تجربة 7 أيام" value={overview.trialActiveCount} tone="amber" />
          <KpiCard label="منتهي التجربة" value={overview.trialExpiredCount} tone="slate" />
          <KpiCard label="وصولات قيد المراجعة" value={overview.pendingManualReceiptsCount} tone="iris" />
          <KpiCard label="أكواد SUB- متاحة" value={overview.vouchersUnused} tone="lavender" />
          <KpiCard label="إجمالي الإيرادات" value={formatIqd(overview.totalRevenueIqd)} tone="green" />
        </div>
      ) : null}

      {/* 4 Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-[#E5E3F0] bg-white p-1.5">
        {[
          { key: 'students' as const, label: 'تصنيف الطلبة والأكواد', icon: Users },
          { key: 'vouchers' as const, label: 'أكواد تفعيل الاشتراك (SUB-)', icon: KeyRound },
          {
            key: 'payments' as const,
            label: `طلبات التفعيل اليدوي والمدفوعات${
              overview?.pendingManualReceiptsCount ? ` (${overview.pendingManualReceiptsCount})` : ''
            }`,
            icon: CreditCard,
          },
          { key: 'settings' as const, label: 'إعدادات الباقات ووسائل الدفع', icon: Settings },
        ].map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 font-cairo text-xs font-bold transition-colors cursor-pointer sm:text-sm ${
                active
                  ? 'bg-[#4D3C82] text-white'
                  : 'text-[#5E5875] hover:bg-[#F5F3FB] hover:text-[#231B42]'
              }`}
            >
              <tab.icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: STUDENTS CLASSIFICATION */}
      {activeTab === 'students' ? (
        <section className="space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'paid_active', label: 'مفعل اشتراك' },
                { id: 'trial_active', label: 'مجاني - تجربة 7 أيام' },
                { id: 'trial_expired', label: 'مجاني - منتهي التجربة' },
                { id: 'subscription_expired', label: 'منتهي الاشتراك' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStudentFilter(f.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    studentFilter === f.id
                      ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                      : 'border-[#E5E3F0] bg-[#FAF9FE] text-[#5E5875] hover:border-[#8B85C9]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadStudents();
              }}
              className="flex items-center gap-2"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B85C9]" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="ابحث بالاسم أو كود MYR- أو SUB-..."
                  className="w-64 rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] py-2 ps-9 pe-3 text-xs focus:border-[#4D3C82] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[#4D3C82] px-4 py-2 text-xs font-bold text-white hover:bg-[#3E306B] cursor-pointer"
              >
                بحث
              </button>
            </form>
          </div>

          <p className="text-xs text-[#6B6682]">إجمالي النتائج: {studentsTotal} طالب</p>

          {studentsLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-[#4D3C82]" />
            </div>
          ) : students.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#6B6682]">
              لا توجد حسابات مطابقة لهذا التصنيف حالياً.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#ECEAF4] text-[#6B6682]">
                    <th className="py-2.5 font-semibold">اسم الطالب</th>
                    <th className="py-2.5 font-semibold">كود التسجيل (MYR-)</th>
                    <th className="py-2.5 font-semibold">تصنيف الاشتراك</th>
                    <th className="py-2.5 font-semibold">مصدر التفعيل</th>
                    <th className="py-2.5 font-semibold">الباقة / الانتهاء</th>
                    <th className="py-2.5 font-semibold">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F1F8]">
                  {students.map((s) => {
                    const badge = getStatusBadgeMeta(s.effective_status);
                    return (
                      <tr key={s.user_id} className="hover:bg-[#FAF9FE]">
                        <td className="py-3">
                          <div className="font-bold text-[#231B42]">{s.full_name || 'طالب'}</div>
                          <div className="text-[11px] text-[#6B6682]">{s.email || s.user_id}</div>
                        </td>
                        <td dir="ltr" className="py-3 font-mono font-bold text-[#4D3C82]">
                          {s.student_code || '—'}
                        </td>
                        <td className="py-3">
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3">
                          <div className="font-semibold text-[#352C59]">
                            {getActivationSourceLabel(s.activation_source)}
                          </div>
                          {s.last_voucher_code ? (
                            <div dir="ltr" className="font-mono text-[10px] text-[#6B6682]">
                              {s.last_voucher_code}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 text-[#5E5875]">
                          <div className="font-semibold text-[#231B42]">{s.plan_name_ar || '—'}</div>
                          <div className="text-[11px] tabular-nums">
                            {s.paid_ends_at
                              ? `ينتهي: ${new Date(s.paid_ends_at).toLocaleDateString('ar-IQ')}`
                              : s.trial_ends_at
                                ? `نهاية التجربة: ${new Date(s.trial_ends_at).toLocaleDateString('ar-IQ')}`
                                : '—'}
                          </div>
                        </td>
                        <td className="py-3">
                          <button
                            type="button"
                            onClick={() => {
                              setGrantTarget(s);
                              setGrantPlanId(s.plan_id || plans[0]?.id || 'plan_monthly');
                              setGrantDays('');
                              setGrantNotes('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#F5F3FB] px-3 py-1.5 text-[11px] font-bold text-[#4D3C82] hover:bg-[#4D3C82] hover:text-white cursor-pointer"
                          >
                            <Crown className="h-3 w-3" />
                            <span>تفعيل/تمديد يدوي</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 2: SUB- VOUCHERS */}
      {activeTab === 'vouchers' ? (
        <div className="space-y-5">
          {/* Batch Generator */}
          <form
            onSubmit={handleGenerateVouchers}
            className="rounded-2xl border border-[#DDD8EE] bg-white p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-[#4D3C82]" />
              <h2 className="font-cairo text-base font-black text-[#231B42]">
                توليد دفعة أكواد تفعيل اشتراك جديدة (SUB-)
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#352C59]">الباقة</label>
                <select
                  value={genPlanId}
                  onChange={(e) => setGenPlanId(e.target.value)}
                  className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs font-semibold focus:border-[#4D3C82] focus:outline-none"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name_ar} ({p.duration_days} يوم - {formatIqd(p.price_iqd)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#352C59]">العدد (1-1000)</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={genCount}
                  onChange={(e) => setGenCount(e.target.value)}
                  className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs font-bold tabular-nums focus:border-[#4D3C82] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#352C59]">اسم المكتبة / الموزع</label>
                <input
                  type="text"
                  value={genDistributor}
                  onChange={(e) => setGenDistributor(e.target.value)}
                  placeholder="مثال: مكتبة المتنبي - بغداد"
                  className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#352C59]">اسم الدفعة</label>
                <input
                  type="text"
                  value={genBatchLabel}
                  onChange={(e) => setGenBatchLabel(e.target.value)}
                  placeholder="دفعة الفصل الأول"
                  className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#352C59]">صلاحية البطاقة (اختياري)</label>
                <input
                  type="date"
                  value={genExpiresAt}
                  onChange={(e) => setGenExpiresAt(e.target.value)}
                  className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs focus:border-[#4D3C82] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={genBusy}
                className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-2.5 font-cairo text-xs font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
              >
                {genBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                <span>توليد الأكواد الآن</span>
              </button>
              <button
                type="button"
                onClick={() => downloadAdminVouchersCsv({ status: voucherStatus }).catch((e) => showToast('err', e.message))}
                className="inline-flex items-center gap-2 rounded-xl border border-[#8B85C9]/50 bg-[#F5F3FB] px-4 py-2.5 font-cairo text-xs font-bold text-[#4D3C82] hover:bg-[#EAE6F7] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>تصدير Excel / CSV للطباعة</span>
              </button>
            </div>
          </form>

          {/* Vouchers Table */}
          <section className="space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'الكل' },
                  { id: 'unused', label: 'متاح' },
                  { id: 'redeemed', label: 'تم التفعيل' },
                  { id: 'revoked', label: 'موقوف' },
                  { id: 'expired', label: 'منتهي' },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setVoucherStatus(s.id)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      voucherStatus === s.id
                        ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                        : 'border-[#E5E3F0] bg-[#FAF9FE] text-[#5E5875]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadVouchers();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={voucherSearch}
                  onChange={(e) => setVoucherSearch(e.target.value)}
                  placeholder="بحث بكود SUB- أو كود الطالب..."
                  className="w-60 rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2 text-xs focus:border-[#4D3C82] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#4D3C82] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  بحث
                </button>
              </form>
            </div>

            {vouchersLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-[#4D3C82]" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#ECEAF4] text-[#6B6682]">
                      <th className="py-2.5 font-semibold">كود الاشتراك</th>
                      <th className="py-2.5 font-semibold">الباقة / المدة</th>
                      <th className="py-2.5 font-semibold">الحالة</th>
                      <th className="py-2.5 font-semibold">الموزع / الدفعة</th>
                      <th className="py-2.5 font-semibold">الطالب المفعّل</th>
                      <th className="py-2.5 font-semibold">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F1F8]">
                    {vouchers.map((v) => (
                      <tr key={v.code}>
                        <td dir="ltr" className="py-3 font-mono font-bold text-[#231B42]">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{v.code}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyVoucher(v.code)}
                              title="نسخ الكود"
                              aria-label={`نسخ الكود ${v.code}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#E5E3F0] bg-[#FAF9FE] text-[#4D3C82] hover:bg-[#EAE6F7] cursor-pointer"
                            >
                              {copiedVoucherCode === v.code ? (
                                <Check className="h-3.5 w-3.5 text-[#1C5D3B]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 text-[#5E5875]">
                          <div className="font-bold text-[#352C59]">{v.plan_name_ar || v.plan_id}</div>
                          <div className="text-[11px]">{v.duration_days} يوم</div>
                        </td>
                        <td className="py-3">
                          {v.status === 'redeemed' ? (
                            <span className="rounded-full bg-[#EEF7F2] px-2.5 py-0.5 text-[11px] font-bold text-[#1C5D3B]">
                              تم التفعيل
                            </span>
                          ) : v.status === 'revoked' ? (
                            <span className="rounded-full bg-[#FDF2F0] px-2.5 py-0.5 text-[11px] font-bold text-[#9A3C2E]">
                              موقوف
                            </span>
                          ) : v.is_expired ? (
                            <span className="rounded-full bg-[#F5F4FA] px-2.5 py-0.5 text-[11px] font-bold text-[#5E5875]">
                              منتهي
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#FDF4E7] px-2.5 py-0.5 text-[11px] font-bold text-[#7A4A0B]">
                              متاح
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-[#5E5875]">
                          <div>{v.distributor_name || '—'}</div>
                          <div className="text-[10px] text-[#8B85C9]">{v.batch_label || v.batch_id}</div>
                        </td>
                        <td className="py-3 text-[#5E5875]">
                          {v.status === 'redeemed' ? (
                            <>
                              <div className="font-bold text-[#231B42]">{v.redeemed_by_name || 'طالب'}</div>
                              <div dir="ltr" className="font-mono text-[10px] text-[#4D3C82]">
                                {v.redeemed_by_student_code || v.redeemed_by_email}
                              </div>
                              <div className="text-[10px] text-[#6B6682]">
                                {v.redeemed_at ? new Date(v.redeemed_at).toLocaleString('ar-IQ') : ''}
                              </div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3">
                          {v.status === 'unused' ? (
                            <button
                              type="button"
                              onClick={() => handleRevokeVoucher(v.code)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E8C5BF] bg-[#FDF2F0] px-2.5 py-1 text-[11px] font-bold text-[#9A3C2E] hover:bg-[#FCE4DF] cursor-pointer"
                            >
                              <Ban className="h-3 w-3" />
                              <span>إيقاف</span>
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* TAB 3: PAYMENTS QUEUE */}
      {activeTab === 'payments' ? (
        <section className="space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-5">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'pending_review', label: 'بانتظار المراجعة' },
              { id: 'approved', label: 'مقبولة ومفعّلة' },
              { id: 'rejected', label: 'مرفوضة' },
              { id: 'all', label: 'الكل' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setPaymentStatus(st.id)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                  paymentStatus === st.id
                    ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                    : 'border-[#E5E3F0] bg-[#FAF9FE] text-[#5E5875]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {paymentsLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-[#4D3C82]" />
            </div>
          ) : payments.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#6B6682]">
              لا توجد طلبات دفع في هذا القسم حالياً.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {payments.map((tx) => (
                <article
                  key={tx.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E3F0] bg-[#FAF9FE] p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-cairo text-sm font-black text-[#231B42]">
                          {tx.full_name || 'طالب'}{' '}
                          {tx.student_code ? (
                            <span dir="ltr" className="ms-1 font-mono text-xs text-[#4D3C82]">
                              ({tx.student_code})
                            </span>
                          ) : null}
                        </h3>
                        <p className="text-[11px] text-[#6B6682]">{tx.email || tx.student_phone || tx.user_id}</p>
                      </div>
                      <span className="rounded-lg bg-[#4D3C82] px-2.5 py-1 font-cairo text-xs font-bold text-white tabular-nums">
                        {formatIqd(tx.amount_iqd)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-[#352C59]">
                      <div>
                        <span className="text-[#6B6682]">الباقة: </span>
                        <strong>{tx.plan_name_ar || tx.plan_id}</strong>
                      </div>
                      <div>
                        <span className="text-[#6B6682]">الطريقة: </span>
                        <strong>{getActivationSourceLabel(tx.payment_method)}</strong>
                      </div>
                      {tx.sender_phone_or_ref ? (
                        <div className="col-span-2">
                          <span className="text-[#6B6682]">رقم المحوّل / المرجع: </span>
                          <strong dir="ltr" className="font-mono">
                            {tx.sender_phone_or_ref}
                          </strong>
                        </div>
                      ) : null}
                    </div>

                    {tx.receipt_signed_url ? (
                      <button
                        type="button"
                        onClick={() => setPreviewUrl(tx.receipt_signed_url || null)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#8B85C9]/50 bg-white px-3 py-2 text-xs font-bold text-[#4D3C82] hover:bg-[#F5F3FB] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>معاينة صورة الوصل</span>
                      </button>
                    ) : null}

                    {tx.admin_note ? (
                      <p className="rounded-lg bg-white px-3 py-2 text-[11px] text-[#5E5875]">
                        ملاحظة الإدارة: {tx.admin_note}
                      </p>
                    ) : null}
                  </div>

                  {tx.status === 'pending_review' ? (
                    <div className="flex items-center gap-2 border-t border-[#E5E3F0] pt-3">
                      <button
                        type="button"
                        disabled={reviewingId === tx.id}
                        onClick={() => handleApprovePayment(tx)}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1C5D3B] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#164A2F] disabled:opacity-60 cursor-pointer"
                      >
                        {reviewingId === tx.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>اعتماد وتفعيل فوري</span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewingId === tx.id}
                        onClick={() => {
                          setRejectTarget(tx);
                          setRejectNote('');
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#E8C5BF] bg-white px-4 py-2.5 text-xs font-bold text-[#9A3C2E] hover:bg-[#FDF2F0] cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>رفض</span>
                      </button>
                    </div>
                  ) : (
                    <div className="border-t border-[#E5E3F0] pt-2 text-[11px] font-bold text-[#5E5875]">
                      الحالة:{' '}
                      {tx.status === 'approved'
                        ? 'مقبول ومفعّل ✓'
                        : tx.status === 'rejected'
                          ? 'مرفوض'
                          : tx.status}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 4: PLANS & PAYMENT SETTINGS */}
      {activeTab === 'settings' ? (
        <div className="space-y-6">
          {/* Gateway Env Status */}
          {gateways ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#E5E3F0] bg-white p-4 text-xs">
                <div className="font-bold text-[#231B42]">بوابة زين كاش التلقائية (API)</div>
                <p className="mt-1 text-[#6B6682]">
                  {gateways.zaincashAutoEnabled
                    ? 'مفعّلة وجاهزة للدفع التلقائي ✓'
                    : 'غير مفعّلة بعد — يعمل حالياً التحويل اليدوي + إرفاق صورة الوصل (أضف مفاتيح ZAINCASH_* للتشغيل التلقائي).'}
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E3F0] bg-white p-4 text-xs">
                <div className="font-bold text-[#231B42]">بوابة البطاقات التلقائية ({gateways.cardProviderLabel})</div>
                <p className="mt-1 text-[#6B6682]">
                  {gateways.cardAutoEnabled
                    ? 'مفعّلة وجاهزة للدفع التلقائي ✓'
                    : 'غير مفعّلة بعد — يعمل حالياً التحويل اليدوي + إرفاق صورة الوصل (أضف مفاتيح PAYMENT_CARD_* للتشغيل التلقائي).'}
                </p>
              </div>
            </div>
          ) : null}

          {/* Plans Editor */}
          <section className="space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-5">
            <h2 className="font-cairo text-base font-black text-[#231B42]">
              إدارة الباقات والأسعار (د.ع)
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {plans.map((plan, idx) => (
                <div key={plan.id} className="space-y-3 rounded-2xl border border-[#E5E3F0] bg-[#FAF9FE] p-4">
                  <input
                    type="text"
                    value={plan.name_ar}
                    onChange={(e) => {
                      const next = [...plans];
                      next[idx] = { ...plan, name_ar: e.target.value };
                      setPlans(next);
                    }}
                    className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2 text-xs font-bold"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#6B6682]">السعر (د.ع)</label>
                      <input
                        type="number"
                        value={plan.price_iqd}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...plan, price_iqd: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#6B6682]">المدة (أيام)</label>
                      <input
                        type="number"
                        value={plan.duration_days}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...plan, duration_days: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2 text-xs font-bold tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#6B6682]">حد الأسئلة الذكية / يوم</label>
                    <input
                      type="number"
                      value={plan.ai_daily_limit}
                      onChange={(e) => {
                        const next = [...plans];
                        next[idx] = { ...plan, ai_daily_limit: Number(e.target.value) };
                        setPlans(next);
                      }}
                      className="w-full rounded-xl border border-[#D8D4E8] bg-white px-3 py-2 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={savingPlanId === plan.id}
                    onClick={() => handleSavePlan(plan)}
                    className="w-full rounded-xl bg-[#4D3C82] py-2 text-xs font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
                  >
                    {savingPlanId === plan.id ? 'جاري الحفظ...' : 'حفظ الباقة'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Manual Payment & Trial Settings Form */}
          {settings ? (
            <form
              onSubmit={handleSaveSettings}
              className="space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-5"
            >
              <h2 className="font-cairo text-base font-black text-[#231B42]">
                إعدادات المحافظ والتجربة المجانية
              </h2>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">أيام التجربة المجانية</label>
                  <input
                    type="number"
                    value={settings.trial_days}
                    onChange={(e) => setSettings({ ...settings, trial_days: Number(e.target.value) })}
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">حد AI يومي للتجربة</label>
                  <input
                    type="number"
                    value={settings.trial_ai_daily_limit}
                    onChange={(e) =>
                      setSettings({ ...settings, trial_ai_daily_limit: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">حد AI بعد الانتهاء</label>
                  <input
                    type="number"
                    value={settings.expired_ai_daily_limit}
                    onChange={(e) =>
                      setSettings({ ...settings, expired_ai_daily_limit: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">أول تمارين مجانية</label>
                  <input
                    type="number"
                    value={settings.trial_free_first_exercises}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        trial_free_first_exercises: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">رقم محفظة زين كاش</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={settings.zaincash_wallet_number}
                    onChange={(e) =>
                      setSettings({ ...settings, zaincash_wallet_number: e.target.value })
                    }
                    placeholder="0780XXXXXXX"
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">اسم صاحب محفظة زين كاش</label>
                  <input
                    type="text"
                    value={settings.zaincash_wallet_name}
                    onChange={(e) =>
                      setSettings({ ...settings, zaincash_wallet_name: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">رقم بطاقة ماستركارد / كي كارد</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={settings.card_number}
                    onChange={(e) => setSettings({ ...settings, card_number: e.target.value })}
                    placeholder="XXXX XXXX XXXX XXXX"
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">اسم صاحب البطاقة</label>
                  <input
                    type="text"
                    value={settings.card_holder_name}
                    onChange={(e) => setSettings({ ...settings, card_holder_name: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">رقم واتساب الدعم والطلبات</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={settings.whatsapp_support_number}
                    onChange={(e) =>
                      setSettings({ ...settings, whatsapp_support_number: e.target.value })
                    }
                    placeholder="9647XXXXXXXXX"
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#352C59]">ملاحظة المكتبات المعتمدة</label>
                  <input
                    type="text"
                    value={settings.bookshops_note}
                    onChange={(e) => setSettings({ ...settings, bookshops_note: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={settingsSaving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-6 py-3 font-cairo text-sm font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
              >
                {settingsSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                <span>حفظ جميع الإعدادات</span>
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* Manual Grant Modal */}
      {grantTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#18122E]/60 p-4 backdrop-blur-xs"
          onClick={() => setGrantTarget(null)}
        >
          <form
            onSubmit={handleGrantSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-cairo text-lg font-black text-[#231B42]">تفعيل/تمديد اشتراك طالب</h3>
                <p className="text-xs text-[#6B6682]">
                  {grantTarget.full_name || grantTarget.email} {grantTarget.student_code ? `(${grantTarget.student_code})` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setGrantTarget(null)} className="cursor-pointer">
                <X className="h-5 w-5 text-[#6B6682]" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#352C59]">الباقة</label>
              <select
                value={grantPlanId}
                onChange={(e) => setGrantPlanId(e.target.value)}
                className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs font-bold"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name_ar} ({p.duration_days} يوم)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#352C59]">
                تخصيص عدد الأيام (اختياري)
              </label>
              <input
                type="number"
                value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}
                placeholder="اتركه فارغاً لاستخدام مدة الباقة"
                className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#352C59]">ملاحظة إدارية</label>
              <input
                type="text"
                value={grantNotes}
                onChange={(e) => setGrantNotes(e.target.value)}
                placeholder="مثال: منحة / تعويض / تفعيل نقدي"
                className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] px-3 py-2.5 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={grantBusy}
                className="flex-1 rounded-xl bg-[#4D3C82] py-2.5 text-xs font-bold text-white hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
              >
                {grantBusy ? 'جاري التنفيذ...' : 'تفعيل / تمديد الآن'}
              </button>
              <button
                type="button"
                disabled={grantBusy}
                onClick={handleRevokeStudentSub}
                className="rounded-xl border border-[#E8C5BF] bg-[#FDF2F0] px-4 py-2.5 text-xs font-bold text-[#9A3C2E] cursor-pointer"
              >
                إيقاف الاشتراك
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Reject Reason Modal */}
      {rejectTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#18122E]/60 p-4 backdrop-blur-xs"
          onClick={() => setRejectTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#E5E3F0] bg-white p-6 shadow-2xl"
          >
            <h3 className="font-cairo text-lg font-black text-[#231B42]">سبب رفض الوصل</h3>
            <textarea
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="مثال: صورة الوصل غير واضحة أو المبلغ غير مطابق..."
              className="w-full rounded-xl border border-[#D8D4E8] bg-[#FAF9FE] p-3 text-xs focus:border-[#4D3C82] focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleRejectPayment}
                className="flex-1 rounded-xl bg-[#9A3C2E] py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                تأكيد الرفض
              </button>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-[#E5E3F0] px-4 py-2.5 text-xs font-bold text-[#5E5875] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Receipt Image Zoom Modal */}
      {previewUrl ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#18122E]/80 p-4 backdrop-blur-xs"
          onClick={() => setPreviewUrl(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-3xl overflow-auto rounded-2xl bg-white p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-bold text-[#4D3C82] hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                فتح في نافذة جديدة
              </a>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="rounded-lg border border-[#E5E3F0] p-1.5 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={previewUrl} alt="صورة وصل التحويل" className="max-h-[75vh] w-auto rounded-xl" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: 'green' | 'amber' | 'slate' | 'iris' | 'lavender';
}) {
  const styles: Record<typeof tone, string> = {
    green: 'border-[#CBE6D6] bg-[#EEF7F2] text-[#1C5D3B]',
    amber: 'border-[#F0B775]/60 bg-[#FDF4E7] text-[#7A4A0B]',
    slate: 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561]',
    iris: 'border-[#8B85C9]/45 bg-[#F2EFFA] text-[#4D3C82]',
    lavender: 'border-[#DDD8EE] bg-[#FAF9FE] text-[#4D3C82]',
  };
  return (
    <div className={`rounded-2xl border p-4 ${styles[tone]}`}>
      <div className="text-[11px] font-bold opacity-85">{label}</div>
      <div className="mt-1 font-cairo text-lg font-black tabular-nums">{value}</div>
    </div>
  );
}
