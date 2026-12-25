import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { parentService } from '../../services/parentService';
import { cortexProfileService } from '../../services/cortexProfileService';
import type { StudentCognitiveProfile } from '../../lib/cortex/neuralEngine';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  UserPlus,
  Users,
  Award,
  BookOpen,
  ClipboardCheck,
  AlertTriangle,
  Bell,
  FileText,
  Printer,
  CheckCircle2,
  XCircle,
  Loader2,
  Calendar,
  TrendingUp,
  TrendingDown,
  Unlink,
  Clock,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from '../../i18n';

type TabKey = 'overview' | 'grades' | 'analysis' | 'plan_books' | 'alerts' | 'reports';

export function ParentDashboard() {
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';
  const [searchParams, setSearchParams] = useSearchParams();
  const [children, setChildren] = useState<any[]>([]);
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [overview, setOverview] = useState<any>(null);
  const [cortexProfile, setCortexProfile] = useState<StudentCognitiveProfile | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [reportPeriod, setReportPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const [reportData, setReportData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  const [loadingChildren, setLoadingChildren] = useState(true);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);

  // Linking form
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [relationship, setRelationship] = useState<'father' | 'mother' | 'guardian'>('father');
  const [linking, setLinking] = useState(false);
  const [linkMsg, setLinkMsg] = useState('');
  const [linkErr, setLinkErr] = useState('');

  const loadChildrenAndNotifs = async () => {
    setLoadingChildren(true);
    try {
      const [cRes, nRes] = await Promise.all([
        parentService.getChildren(),
        parentService.getNotifications(),
      ]);
      const list = cRes.children || [];
      setChildren(list);
      setPendingRequests(cRes.pendingRequests || []);
      setNotifications(nRes.notifications || []);

      const qId = searchParams.get('studentId');
      if (qId && list.some((c: any) => c.studentId === qId)) {
        setSelectedStudentId(qId);
      } else if (list.length > 0 && (!selectedStudentId || !list.some((c: any) => c.studentId === selectedStudentId))) {
        setSelectedStudentId(list[0].studentId);
      } else if (list.length === 0) {
        setSelectedStudentId('');
        setOverview(null);
      }
    } catch (err) {
      console.error('Failed loading parent portal children:', err);
    } finally {
      setLoadingChildren(false);
    }
  };

  useEffect(() => {
    loadChildrenAndNotifs();
  }, []);

  useEffect(() => {
    if (!selectedStudentId) return;
    let mounted = true;
    setLoadingOverview(true);
    setCortexProfile(null);
    Promise.all([
      parentService.getChildOverview(selectedStudentId),
      cortexProfileService.getStudentCortexProfile(selectedStudentId).catch(() => null),
    ])
      .then(([data, insight]) => {
        if (mounted) {
          setOverview(data);
          setCortexProfile(insight);
          // refresh notifications silently in case overdue alerts were generated
          parentService.getNotifications().then((nr) => {
            if (mounted) setNotifications(nr.notifications || []);
          }).catch(() => {});
        }
      })
      .catch((err) => console.error('Failed loading child overview:', err))
      .finally(() => {
        if (mounted) setLoadingOverview(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedStudentId]);

  useEffect(() => {
    if (!selectedStudentId || activeTab !== 'reports') return;
    let mounted = true;
    setLoadingReport(true);
    parentService
      .getChildReport(selectedStudentId, reportPeriod)
      .then((data) => {
        if (mounted) setReportData(data);
      })
      .catch((err) => console.error('Failed loading report:', err))
      .finally(() => {
        if (mounted) setLoadingReport(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedStudentId, reportPeriod, activeTab]);

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkErr('');
    setLinkMsg('');
    setLinking(true);
    try {
      await parentService.redeemInviteCode(inviteCode.trim().toUpperCase(), relationship);
      setInviteCode('');
      setLinkMsg(
        isEn
          ? 'Link request sent successfully! The student must approve the request from their Profile page before data is shared.'
          : 'تم إرسال طلب الربط بنجاح! يجب على الطالب الدخول إلى «حسابي» والموافقة على طلب الارتباط لتظهر بياناته.'
      );
      await loadChildrenAndNotifs();
    } catch (err: any) {
      setLinkErr(err.message || (isEn ? 'Failed to verify invite code.' : 'تعذر التحقق من رمز الربط.'));
    } finally {
      setLinking(false);
    }
  };

  const handleRevokeSelf = async (linkId: string, studentName: string) => {
    try {
      await parentService.updateLinkConsent(linkId, 'revoke');
      await loadChildrenAndNotifs();
      setLinkMsg(
        isEn
          ? `Your account has been unlinked from ${studentName}.`
          : `تم إلغاء ارتباط حسابك بالطالب ${studentName}.`
      );
    } catch (err: any) {
      setLinkErr(err.message || (isEn ? 'Failed to unlink account.' : 'تعذر إلغاء الربط.'));
    }
  };

  const handleMarkRead = async (notifId: string) => {
    try {
      await parentService.markNotificationRead(notifId);
      setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)));
    } catch {
      // ignore
    }
  };

  const unreadAlertsCount = notifications.filter((n) => !n.isRead).length;
  const activeChildMeta = children.find((c) => c.studentId === selectedStudentId);

  if (loadingChildren) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        <p className="text-sm text-slate-500">{isEn ? 'Loading linked students...' : 'جاري تحميل بيانات الأبناء...'}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 max-w-full">
      {/* Top Bar: Child Switcher & Add Child */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 print:hidden">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-slate-500 me-1 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-primary-600 shrink-0" />
            {isEn ? 'Linked Students:' : 'الأبناء المرتبطون:'}
          </span>
          {children.length === 0 ? (
            <span className="text-sm text-slate-500">{isEn ? 'No active linked students yet' : 'لا يوجد أبناء مرتبطون ومفعّلون بعد'}</span>
          ) : (
            children.map((child) => {
              const selected = child.studentId === selectedStudentId;
              return (
                <button
                  key={child.studentId}
                  onClick={() => {
                    setSelectedStudentId(child.studentId);
                    setSearchParams({ studentId: child.studentId });
                  }}
                  className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-bold transition-colors border ${
                    selected
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {child.fullName}
                  {child.gradeLevel ? ` • ${child.gradeLevel}` : ''}
                </button>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeChildMeta && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleRevokeSelf(activeChildMeta.linkId, activeChildMeta.fullName)}
              className="text-red-600 border-red-200 hover:bg-red-50 gap-1.5 min-h-[44px] flex-1 sm:flex-none"
            >
              <Unlink className="w-4 h-4" />
              {isEn ? 'Unlink' : 'فك الارتباط'}
            </Button>
          )}
          <Button size="sm" onClick={() => setShowLinkModal((v) => !v)} className="gap-1.5 min-h-[44px] flex-1 sm:flex-none">
            <UserPlus className="w-4 h-4" />
            {isEn ? 'Link Student with Code' : 'ربط طالب جديد برمز'}
          </Button>
        </div>
      </div>

      {/* Link Student Panel (Always shown when no children, or toggled) */}
      {(showLinkModal || children.length === 0) && (
        <Card className="border-primary-200 bg-white print:hidden">
          <CardHeader>
            <CardTitle className="text-lg font-cairo">
              {isEn ? 'Link a Student to Parent Portal' : 'ربط حساب طالب ببوابة ولي الأمر'}
            </CardTitle>
            <CardDescription>
              {isEn
                ? 'Enter the 8-character invite code generated by the student from their Profile page. Once submitted, the student must approve it to enable access.'
                : 'أدخل رمز الربط المكوّن من 8 رموز الذي أصدره الطالب من صفحة «حسابي». بعد الإرسال، يجب أن يوافق الطالب لتفعيل المشاهدة.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {linkErr && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{linkErr}</div>
            )}
            {linkMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{linkMsg}</div>
            )}

            <form onSubmit={handleRedeemCode} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <Input
                label={isEn ? 'Invite Code (8 characters)' : 'رمز الربط (8 أحرف/أرقام)'}
                placeholder={isEn ? 'e.g. A9K4P7XZ' : 'مثال: A9K4P7XZ'}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                dir="ltr"
                className="font-mono uppercase tracking-wider text-center"
                required
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  {isEn ? 'Relationship' : 'صلة القرابة'}
                </label>
                <select
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value as any)}
                  className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 bg-white text-base sm:text-sm focus:ring-2 focus:ring-primary-500 outline-none"
                >
                  <option value="father">{isEn ? 'Father' : 'الأب'}</option>
                  <option value="mother">{isEn ? 'Mother' : 'الأم'}</option>
                  <option value="guardian">{isEn ? 'Guardian' : 'ولي الأمر'}</option>
                </select>
              </div>
              <Button type="submit" disabled={linking} className="min-h-[44px] h-11 w-full sm:w-auto">
                {linking
                  ? isEn ? 'Verifying...' : 'جاري التحقق...'
                  : isEn ? 'Send Link Request' : 'إرسال طلب الربط'}
              </Button>
            </form>

            {pendingRequests.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-bold text-amber-700">
                  {isEn ? 'Requests awaiting student approval:' : 'طلبات بانتظار موافقة الطالب:'}
                </p>
                {pendingRequests.map((req) => (
                  <div key={req.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800">{req.studentName}</span>
                    <span className="text-amber-800 font-medium">
                      {isEn ? 'Awaiting student approval' : 'بانتظار موافقة الطالب من حسابه'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Main Child Content */}
      {selectedStudentId && (
        <>
          {/* Navigation Tabs */}
          <div className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-slate-200 pb-3 print:hidden">
            {[
              { id: 'overview', label: isEn ? 'Overview & Charts' : 'نظرة عامة والرسوم البيانية', icon: TrendingUp },
              { id: 'grades', label: isEn ? 'Grades & Exams' : 'الدرجات والامتحانات', icon: Award },
              { id: 'analysis', label: isEn ? 'Strengths, Weaknesses & Mistakes' : 'نقاط القوة والضعف والأخطاء', icon: AlertTriangle },
              { id: 'plan_books', label: isEn ? 'Study Plan, Books & Tasks' : 'الخطة الدراسية والكتب والواجبات', icon: BookOpen },
              { id: 'alerts', label: isEn ? `Smart Alerts (${unreadAlertsCount})` : `الإشعارات الذكية (${unreadAlertsCount})`, icon: Bell },
              { id: 'reports', label: isEn ? 'Periodic Reports & Print' : 'التقارير الدورية والطباعة', icon: FileText },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as TabKey)}
                className={`flex items-center gap-2 px-3.5 py-2 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === t.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <t.icon className="w-4 h-4 shrink-0" />
                {t.label}
              </button>
            ))}
          </div>

          {loadingOverview ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="w-7 h-7 animate-spin text-primary-600" />
            </div>
          ) : overview ? (
            <div className="space-y-6">
              {/* Print Header (visible on print) */}
              <div className="hidden print:block border-b pb-4 mb-4">
                <h2 className="text-xl font-bold font-cairo">
                  {isEn ? 'Miyar Education Platform — Parent Report' : 'منصة مِعيار التعليمية — تقرير متابعة ولي الأمر'}
                </h2>
                <p className="text-sm text-slate-600">
                  {isEn
                    ? `Student: ${overview.student.fullName} | Grade: ${overview.student.gradeLevel || '—'} | School: ${overview.student.schoolName || '—'}`
                    : `الطالب: ${overview.student.fullName} | الصف: ${overview.student.gradeLevel || '—'} | المدرسة: ${overview.student.schoolName || '—'}`}
                </p>
              </div>

              {/* TAB 1: Overview & Charts */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Miyar Smart Insight — Calm, Human-Readable Summary */}
                  {cortexProfile && cortexProfile.totalInteractions > 0 && (
                    <Card className="border-[#8B85C9]/35 bg-gradient-to-br from-[#F8F7FC] via-white to-[#F0B775]/10 shadow-sm">
                      <CardContent className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="space-y-2 min-w-0">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-[#4D3C82]/10 text-[#4D3C82] flex items-center justify-center shrink-0">
                              <Sparkles className="w-4 h-4" />
                            </div>
                            <h3 className="text-sm sm:text-base font-bold font-cairo text-[#1E1B3A]">
                              {isEn ? 'Miyar Smart Insight' : 'رؤية مِعيار الذكية'}
                            </h3>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                            {isEn
                              ? `Based on recent practice and lesson review, ${overview.student.fullName}'s estimated ministerial readiness falls within the range below.`
                              : `بناءً على التدريب والمراجعة الأخيرة، يقع نطاق الجاهزية التقديري للطالب ${overview.student.fullName} للامتحان الوزاري ضمن المؤشر الموضح.`}
                          </p>
                          {(cortexProfile.focusTopics?.length > 0 || cortexProfile.rootCauseWeaknesses?.length > 0) && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <span className="text-xs font-bold text-[#4D3C82]">
                                {isEn ? 'Top focus areas:' : 'أبرز أولويات التركيز:'}
                              </span>
                              {(cortexProfile.rootCauseWeaknesses?.length > 0
                                ? cortexProfile.rootCauseWeaknesses.slice(0, 2).map((w) => ({
                                    id: w.skillId,
                                    label: isEn ? `${w.chapterTitleEn}: ${w.titleEn}` : `${w.chapterTitleAr}: ${w.titleAr}`,
                                  }))
                                : cortexProfile.focusTopics.slice(0, 2).map((t) => ({
                                    id: t.skillId,
                                    label: isEn ? `${t.chapterTitleEn}: ${t.titleEn}` : `${t.chapterTitleAr}: ${t.titleAr}`,
                                  }))
                              ).map((area) => (
                                <span
                                  key={area.id}
                                  className="text-xs font-medium px-2.5 py-1 rounded-lg bg-white border border-[#8B85C9]/30 text-[#1E1B3A]"
                                >
                                  {area.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="shrink-0 bg-white border border-[#8B85C9]/30 rounded-xl px-4 py-3 text-center min-w-[160px]">
                          <p className="text-[11px] font-semibold text-slate-500">
                            {isEn ? 'Estimated Readiness' : 'نطاق الجاهزية التقديري'}
                          </p>
                          <p className="text-2xl font-black text-[#4D3C82] tabular-nums mt-0.5" dir="ltr">
                            {cortexProfile.predictedMinisterialScore.low}–{cortexProfile.predictedMinisterialScore.high}
                            <span className="text-sm font-bold text-slate-400"> / 100</span>
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 min-w-0">
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">{isEn ? 'Avg. Exam Score' : 'متوسط درجات الامتحانات'}</p>
                        <p className="text-xl sm:text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {overview.summary.averageExamScore}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {isEn ? `From ${overview.summary.examsCompletedCount} exams` : `من ${overview.summary.examsCompletedCount} امتحان`}
                        </p>
                      </CardContent>
                    </Card>
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">{isEn ? 'Overall Pass Rate' : 'نسبة النجاح العامة'}</p>
                        <p className="text-xl sm:text-2xl font-black text-emerald-700 tabular-nums mt-1">
                          {overview.summary.successRate}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">{isEn ? 'All solutions & practice' : 'إجمالي الحلول والتدريب'}</p>
                      </CardContent>
                    </Card>
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">{isEn ? 'Unresolved Mistakes' : 'الأخطاء غير المعالجة'}</p>
                        <p className="text-xl sm:text-2xl font-black text-amber-700 tabular-nums mt-1">
                          {overview.summary.unresolvedMistakesCount}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">{isEn ? 'Topics to review' : 'موضوعات تحتاج مراجعة'}</p>
                      </CardContent>
                    </Card>
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">{isEn ? 'Textbook Progress' : 'تقدم الكتب الرقمية'}</p>
                        <p className="text-xl sm:text-2xl font-black text-primary-700 tabular-nums mt-1">
                          {overview.summary.averageTextbookProgress}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {isEn ? `${overview.summary.textbooksActiveCount} active books` : `${overview.summary.textbooksActiveCount} كتب نشطة`}
                        </p>
                      </CardContent>
                    </Card>
                    <Card className="col-span-2 sm:col-span-1 min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">{isEn ? 'Assignments Done / Late' : 'الواجبات المنجزة / المتأخرة'}</p>
                        <p className="text-xl sm:text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {overview.summary.assignmentsCompletedCount} /{' '}
                          <span className={overview.summary.assignmentsOverdueCount > 0 ? 'text-red-600' : 'text-slate-500'}>
                            {overview.summary.assignmentsOverdueCount}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">{isEn ? 'Completed vs overdue' : 'منجز مقابل متأخر'}</p>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Charts */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 min-w-0">
                    <Card className="min-w-0">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base font-cairo">
                          {isEn ? 'Academic Performance Over Time' : 'تطور الأداء الدراسي عبر الزمن'}
                        </CardTitle>
                        <CardDescription>
                          {isEn ? 'Score progression across completed exams' : 'تغير نسب الدرجات في الامتحانات المنجزة'}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="h-64 sm:h-72 min-w-0" dir="ltr">
                        {overview.progressTimeline.length === 0 ? (
                          <div className="h-full flex items-center justify-center text-sm text-slate-400">
                            {isEn ? 'No completed exams yet to plot the trend' : 'لا توجد امتحانات منجزة لرسم المنحنى بعد'}
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={overview.progressTimeline}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Area type="monotone" dataKey="percentage" name={isEn ? 'Score (%)' : 'النسبة (%)'} stroke="#2563eb" fill="#dbeafe" strokeWidth={2} />
                            </AreaChart>
                          </ResponsiveContainer>
                        )}
                      </CardContent>
                    </Card>

                    <Card className="min-w-0">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base font-cairo">
                          {isEn ? 'Mastery Level by Subject' : 'مستوى الطالب في كل مادة'}
                        </CardTitle>
                        <CardDescription>
                          {isEn ? 'Average mastery computed from scores and topics' : 'متوسط الإتقان المحسوب من النتائج والموضوعات'}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="h-64 sm:h-72 min-w-0" dir="ltr">
                        {overview.subjectLevels.length === 0 ? (
                          <div className="h-full flex items-center justify-center text-sm text-slate-400">
                            {isEn ? 'No subject mastery data recorded yet' : 'لا توجد بيانات إتقان مواد مسجلة بعد'}
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={overview.subjectLevels}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                              <XAxis dataKey="subjectName" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Bar dataKey="averageMastery" name={isEn ? 'Avg. Mastery (%)' : 'متوسط الإتقان (%)'} fill="#059669" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        )}
                      </CardContent>
                    </Card>
                  </div>

                  {/* Supervisor Recommendations for this Student */}
                  {overview.supervisorRecommendations?.length > 0 && (
                    <Card className="border-primary-200 bg-primary-50/30">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base font-cairo flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-primary-600" />
                          {isEn ? 'Supervisor Recommendations' : 'التوصيات التربوية من الإشراف'}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {overview.supervisorRecommendations.map((rec: any) => (
                          <div key={rec.id} className="p-3 bg-white rounded-xl border border-primary-100 text-sm">
                            <p className="font-bold text-slate-900">{rec.title}</p>
                            <p className="text-slate-600 mt-1">{rec.message}</p>
                            <p className="text-[11px] text-slate-400 mt-1">
                              {isEn ? 'By:' : 'بواسطة:'} {rec.supervisorName}
                            </p>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  )}
                </div>
              )}

              {/* TAB 2: Grades & Exams */}
              {activeTab === 'grades' && (
                <div className="space-y-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg font-cairo">
                        {isEn ? `Exam Results (${overview.examResults.length})` : `نتائج الامتحانات (${overview.examResults.length})`}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {overview.examResults.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-8">
                          {isEn ? 'The student has not taken any exams yet.' : 'لم يتقدم الطالب لأي امتحان حتى الآن.'}
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm text-start">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="p-3 font-bold">{isEn ? 'Exam' : 'الامتحان'}</th>
                                <th className="p-3 font-bold">{isEn ? 'Subject' : 'المادة'}</th>
                                <th className="p-3 font-bold">{isEn ? 'Score' : 'الدرجة'}</th>
                                <th className="p-3 font-bold">{isEn ? 'Percent' : 'النسبة'}</th>
                                <th className="p-3 font-bold">{isEn ? 'Status' : 'الحالة'}</th>
                                <th className="p-3 font-bold">{isEn ? 'Submitted' : 'تاريخ التسليم'}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {overview.examResults.map((ex: any) => (
                                <tr key={ex.id} className="hover:bg-slate-50">
                                  <td className="p-3 font-bold text-slate-900">{ex.examTitle}</td>
                                  <td className="p-3 text-slate-600">{ex.subjectName}</td>
                                  <td className="p-3 tabular-nums font-bold">
                                    {ex.earnedMarks} / {ex.totalMarks}
                                  </td>
                                  <td className="p-3 tabular-nums font-bold">
                                    <span className={ex.passed ? 'text-emerald-700' : 'text-red-600'}>{ex.percentage}%</span>
                                  </td>
                                  <td className="p-3 text-xs">
                                    {ex.gradingStatus === 'PENDING_TEACHER'
                                      ? isEn ? 'Awaiting teacher grading' : 'بانتظار تصحيح الأستاذ'
                                      : ex.passed
                                        ? isEn ? 'Passed' : 'ناجح'
                                        : isEn ? 'Needs improvement' : 'يحتاج تحسين'}
                                  </td>
                                  <td className="p-3 text-xs text-slate-500 tabular-nums">
                                    {ex.submittedAt ? new Date(ex.submittedAt).toLocaleDateString(dateLocale) : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg font-cairo">
                        {isEn ? `Paper Solution Grading (${overview.paperSubmissions.length})` : `تصحيح الحلول الورقية (${overview.paperSubmissions.length})`}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {overview.paperSubmissions.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">
                          {isEn ? 'No handwritten solution papers uploaded yet.' : 'لا توجد أوراق حل مرفوعة حالياً.'}
                        </p>
                      ) : (
                        overview.paperSubmissions.map((sub: any) => (
                          <div key={sub.id} className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <p className="font-bold text-slate-900 text-sm">
                                {isEn ? `Solution paper • Status: ${sub.status}` : `ورقة حل • حالة: ${sub.status}`}
                              </p>
                              {sub.teacherFeedback && (
                                <p className="text-xs text-slate-600 mt-1">
                                  {isEn
                                    ? `Teacher feedback (${sub.gradedByName || 'Teacher'}): ${sub.teacherFeedback}`
                                    : `ملاحظات الأستاذ (${sub.gradedByName || 'الأستاذ'}): ${sub.teacherFeedback}`}
                                </p>
                              )}
                            </div>
                            <div className="text-end shrink-0">
                              {sub.teacherGrade !== null ? (
                                <span className="text-base font-black text-primary-700 tabular-nums">
                                  {sub.teacherGrade} / {sub.maxGrade} ({sub.percentage}%)
                                </span>
                              ) : (
                                <span className="text-xs text-amber-700 font-bold">{isEn ? 'Grading in progress' : 'قيد التصحيح'}</span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* TAB 3: Strengths, Weaknesses & Recurring Mistakes */}
              {activeTab === 'analysis' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <Card className="border-emerald-200">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base font-cairo text-emerald-800 flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5" />
                          {isEn ? `Strengths & Mastered Topics (${overview.strengths.length})` : `نقاط القوة والموضوعات المتقنة (${overview.strengths.length})`}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2.5">
                        {overview.strengths.length === 0 ? (
                          <p className="text-sm text-slate-500">{isEn ? 'No mastered topics recorded yet.' : 'لا توجد موضوعات متقنة مسجلة بعد.'}</p>
                        ) : (
                          overview.strengths.map((m: any) => (
                            <div key={m.id} className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100 flex items-center justify-between">
                              <span className="font-bold text-sm text-slate-900">{m.topicName || m.topicId}</span>
                              <span className="font-black text-emerald-700 tabular-nums">{m.masteryScore}%</span>
                            </div>
                          ))
                        )}
                      </CardContent>
                    </Card>

                    <Card className="border-red-200">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base font-cairo text-red-800 flex items-center gap-2">
                          <XCircle className="w-5 h-5" />
                          {isEn ? `Weaknesses & Topics to Improve (${overview.weaknesses.length})` : `نقاط الضعف والموضوعات غير المتقنة (${overview.weaknesses.length})`}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2.5">
                        {overview.weaknesses.length === 0 ? (
                          <p className="text-sm text-emerald-700 font-medium">{isEn ? 'No weaknesses recorded right now.' : 'لا توجد نقاط ضعف مسجلة حالياً.'}</p>
                        ) : (
                          overview.weaknesses.map((m: any) => (
                            <div key={m.id} className="p-3 rounded-xl bg-red-50/70 border border-red-100 flex items-center justify-between">
                              <span className="font-bold text-sm text-slate-900">{m.topicName || m.topicId}</span>
                              <span className="font-black text-red-700 tabular-nums">{m.masteryScore}%</span>
                            </div>
                          ))
                        )}
                      </CardContent>
                    </Card>
                  </div>

                  {/* Recurring Mistakes */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg font-cairo">
                        {isEn ? 'Recurring Mistakes & Diagnosis' : 'الأخطاء المتكررة وتشخيصها'}
                      </CardTitle>
                      <CardDescription>
                        {isEn
                          ? 'Key errors identified during auto-grading or teacher review'
                          : 'أبرز الأخطاء التي رُصدت أثناء التصحيح التلقائي أو تصحيح الأستاذ'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {overview.recurringMistakeTopics.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {overview.recurringMistakeTopics.slice(0, 6).map((rt: any) => (
                            <div key={rt.topic} className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                              <p className="font-bold text-sm text-slate-900">{rt.topic}</p>
                              <p className="text-xs text-amber-800 mt-1 tabular-nums">
                                {isEn ? `Occurrences: ${rt.count}` : `تكرار الخطأ: ${rt.count}`}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {overview.unresolvedMistakes.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">
                          {isEn ? 'No unresolved mistakes right now.' : 'لا توجد أخطاء غير معالجة حالياً.'}
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {overview.unresolvedMistakes.map((m: any) => (
                            <div key={m.id} className="p-4 rounded-xl border border-slate-200 bg-white">
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="font-bold text-sm text-slate-900">{m.topic || m.topicId}</span>
                                <span className="text-xs text-slate-500">{m.mistakeCategory || (isEn ? 'Conceptual error' : 'خطأ مفاهيمي')}</span>
                              </div>
                              <p className="text-xs text-slate-600">{m.diagnosis || m.teacherFeedback}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* TAB 4: Study Plan, Textbooks & Assignments */}
              {activeTab === 'plan_books' && (
                <div className="space-y-6">
                  {/* Daily Study Plan */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg font-cairo flex items-center gap-2">
                        <Calendar className="w-5 h-5 text-primary-600" />
                        {isEn ? 'Daily Study Plan' : 'الخطة الدراسية اليومية'}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {!overview.activeStudyPlan || !Array.isArray(overview.activeStudyPlan.tasks) || overview.activeStudyPlan.tasks.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">
                          {isEn ? 'The student has not generated a smart study plan yet.' : 'لم يقم الطالب بتوليد خطة دراسية ذكية بعد.'}
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {overview.activeStudyPlan.tasks.map((task: any, idx: number) => (
                            <div key={task.id || idx} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${task.completed ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                                <div>
                                  <p className={`text-sm font-bold ${task.completed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                                    {task.title || task.topicName || (isEn ? 'Study task' : 'مهمة دراسية')}
                                  </p>
                                  {task.durationMinutes && (
                                    <p className="text-xs text-slate-500">
                                      {isEn ? `Estimated time: ${task.durationMinutes} min` : `المدة المقدرة: ${task.durationMinutes} دقيقة`}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <span className={`text-xs font-bold ${task.completed ? 'text-emerald-700' : 'text-amber-700'}`}>
                                {task.completed ? (isEn ? 'Completed' : 'مكتمل') : (isEn ? 'In Progress' : 'قيد التنفيذ')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Digital Textbook Progress */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg font-cairo flex items-center gap-2">
                        <BookOpen className="w-5 h-5 text-primary-600" />
                        {isEn ? `Digital Textbook Reading Progress (${overview.textbookProgress.length})` : `تقدم قراءة الكتب المدرسية الرقمية (${overview.textbookProgress.length})`}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {overview.textbookProgress.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">
                          {isEn ? 'The student has not started reading any digital textbook yet.' : 'لم يبدأ الطالب بقراءة أي كتاب رقمي حتى الآن.'}
                        </p>
                      ) : (
                        overview.textbookProgress.map((book: any) => (
                          <div key={book.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-slate-900">{book.bookTitle}</p>
                                <p className="text-xs text-slate-500">
                                  {isEn
                                    ? `Last page read: ${book.lastReadPage} of ${book.totalPages || '—'}`
                                    : `آخر صفحة مقروءة: ${book.lastReadPage} من ${book.totalPages || '—'}`}
                                </p>
                              </div>
                              <span className="font-black text-primary-700 tabular-nums">{book.progressPercent}%</span>
                            </div>
                            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-primary-600 rounded-full" style={{ width: `${book.progressPercent}%` }} />
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>

                  {/* Assignments */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg font-cairo flex items-center gap-2">
                        <ClipboardCheck className="w-5 h-5 text-primary-600" />
                        {isEn ? `Assignments & Quizzes (${overview.assignments.length})` : `الواجبات والاختبارات (${overview.assignments.length})`}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      {overview.assignments.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">
                          {isEn ? 'No assignments published for this group.' : 'لا توجد واجبات منشورة لهذه المجموعة.'}
                        </p>
                      ) : (
                        overview.assignments.map((a: any) => (
                          <div key={a.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                            <div>
                              <p className="font-bold text-sm text-slate-900">{a.title}</p>
                              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                {isEn ? 'Due date:' : 'الموعد النهائي:'}{' '}
                                {a.dueDate ? new Date(a.dueDate).toLocaleDateString(dateLocale) : (isEn ? 'Open' : 'مفتوح')}
                              </p>
                            </div>
                            <div className="text-end">
                              {a.computedStatus === 'completed' ? (
                                <span className="text-xs font-bold text-emerald-700">
                                  {isEn ? 'Completed' : 'مكتمل'} {a.percentage !== null ? `(${a.percentage}%)` : ''}
                                </span>
                              ) : a.computedStatus === 'overdue' ? (
                                <span className="text-xs font-bold text-red-600">{isEn ? 'Overdue' : 'متأخر عن الموعد'}</span>
                              ) : (
                                <span className="text-xs font-bold text-amber-700">{isEn ? 'Pending' : 'قيد الانتظار'}</span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* TAB 5: Smart Alerts & Notifications */}
              {activeTab === 'alerts' && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg font-cairo">
                      {isEn ? 'Smart Academic Alerts & Notifications' : 'الإشعارات والتنبيهات الأكاديمية الذكية'}
                    </CardTitle>
                    <CardDescription>
                      {isEn
                        ? 'Instant alerts on exam scores, progress changes, and overdue assignments without duplicates'
                        : 'تنبيهات فورية ومزمنة دون تكرار حول نتائج الامتحانات، انخفاض أو تحسن المستوى، والواجبات المتأخرة'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {notifications.length === 0 ? (
                      <p className="text-sm text-slate-500 text-center py-10">
                        {isEn ? 'No academic alerts right now.' : 'لا توجد تنبيهات أكاديمية حالياً.'}
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            !n.isRead ? 'bg-primary-50/40 border-primary-200' : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">{n.title}</span>
                              {n.priority === 'high' && (
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-700">
                                  {isEn ? 'Important' : 'مهم'}
                                </span>
                              )}
                            </div>
                            <p className="text-sm text-slate-600">{n.message}</p>
                            <p className="text-[11px] text-slate-400">
                              {n.createdAtIso ? new Date(n.createdAtIso).toLocaleString(dateLocale) : ''}
                            </p>
                          </div>
                          {!n.isRead && (
                            <Button size="sm" variant="outline" onClick={() => handleMarkRead(n.id)} className="shrink-0 min-h-[44px] w-full sm:w-auto">
                              {isEn ? 'Mark as read' : 'تحديد كمقروء'}
                            </Button>
                          )}
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              )}

              {/* TAB 6: Printable Weekly / Monthly Reports */}
              {activeTab === 'reports' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 print:hidden">
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      <Button
                        size="sm"
                        variant={reportPeriod === 'weekly' ? 'primary' : 'outline'}
                        onClick={() => setReportPeriod('weekly')}
                        className="min-h-[42px] flex-1 sm:flex-none"
                      >
                        {isEn ? 'Weekly Report (7 days)' : 'تقرير أسبوعي (7 أيام)'}
                      </Button>
                      <Button
                        size="sm"
                        variant={reportPeriod === 'monthly' ? 'primary' : 'outline'}
                        onClick={() => setReportPeriod('monthly')}
                        className="min-h-[42px] flex-1 sm:flex-none"
                      >
                        {isEn ? 'Monthly Report (30 days)' : 'تقرير شهري (30 يوماً)'}
                      </Button>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-2 min-h-[42px] w-full sm:w-auto">
                      <Printer className="w-4 h-4" />
                      {isEn ? 'Print Report' : 'طباعة التقرير'}
                    </Button>
                  </div>

                  {loadingReport ? (
                    <div className="py-12 flex justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
                    </div>
                  ) : reportData ? (
                    <Card className="border-slate-200">
                      <CardHeader>
                        <CardTitle className="text-xl font-cairo">{reportData.periodLabel}</CardTitle>
                        <CardDescription>
                          {isEn ? 'Student:' : 'الطالب:'} {reportData.student.fullName} • {isEn ? 'Generated:' : 'تاريخ الإصدار:'}{' '}
                          {new Date(reportData.generatedAt).toLocaleString(dateLocale)}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-6">
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">{isEn ? 'Exams Taken' : 'الامتحانات المنجزة'}</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.examsTaken}</p>
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">{isEn ? 'Avg. Score' : 'متوسط الدرجة'}</p>
                            <p className="text-2xl font-black tabular-nums mt-1">
                              {reportData.metrics.averageScore !== null ? `${reportData.metrics.averageScore}%` : '—'}
                            </p>
                            {reportData.metrics.scoreDelta !== null && (
                              <p
                                className={`text-xs font-bold mt-1 flex items-center gap-1 ${
                                  reportData.metrics.scoreDelta >= 0 ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {reportData.metrics.scoreDelta >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                                {reportData.metrics.scoreDelta >= 0 ? '+' : ''}
                                {reportData.metrics.scoreDelta}% {isEn ? 'vs previous period' : 'عن الفترة السابقة'}
                              </p>
                            )}
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">{isEn ? 'Assignments Done' : 'الواجبات المنجزة'}</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.assignmentsCompleted}</p>
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">{isEn ? 'Open Mistakes' : 'أخطاء قيد المعالجة'}</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.unresolvedMistakesCount}</p>
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">{isEn ? 'Textbook Reading' : 'قراءة الكتب الرقمية'}</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.averageTextbookProgress}%</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40">
                            <p className="font-bold text-emerald-900 mb-2">{isEn ? 'Top Strengths' : 'أبرز نقاط القوة'}</p>
                            <p className="text-slate-700">
                              {reportData.strongTopics.length > 0
                                ? reportData.strongTopics.join(' • ')
                                : isEn ? 'Not enough data yet' : 'لا توجد بيانات كافية'}
                            </p>
                          </div>
                          <div className="p-4 rounded-xl border border-red-200 bg-red-50/40">
                            <p className="font-bold text-red-900 mb-2">{isEn ? 'Topics to Follow Up' : 'موضوعات بحاجة لمتابعة'}</p>
                            <p className="text-slate-700">
                              {reportData.weakTopics.length > 0
                                ? reportData.weakTopics.join(' • ')
                                : isEn ? 'No notable weaknesses' : 'لا توجد نقاط ضعف بارزة'}
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
