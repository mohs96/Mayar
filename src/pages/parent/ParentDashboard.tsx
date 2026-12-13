import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { parentService } from '../../services/parentService';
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

type TabKey = 'overview' | 'grades' | 'analysis' | 'plan_books' | 'alerts' | 'reports';

export function ParentDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [children, setChildren] = useState<any[]>([]);
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [overview, setOverview] = useState<any>(null);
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
    parentService
      .getChildOverview(selectedStudentId)
      .then((data) => {
        if (mounted) {
          setOverview(data);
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
      setLinkMsg('تم إرسال طلب الربط بنجاح! يجب على الطالب الدخول إلى «حسابي» والموافقة على طلب الارتباط لتظهر بياناته.');
      await loadChildrenAndNotifs();
    } catch (err: any) {
      setLinkErr(err.message || 'تعذر التحقق من رمز الربط.');
    } finally {
      setLinking(false);
    }
  };

  const handleRevokeSelf = async (linkId: string, studentName: string) => {
    try {
      await parentService.updateLinkConsent(linkId, 'revoke');
      await loadChildrenAndNotifs();
      setLinkMsg(`تم إلغاء ارتباط حسابك بالطالب ${studentName}.`);
    } catch (err: any) {
      setLinkErr(err.message || 'تعذر إلغاء الربط.');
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
        <p className="text-sm text-slate-500">جاري تحميل بيانات الأبناء...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 max-w-full">
      {/* Top Bar: Child Switcher & Add Child */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 print:hidden">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-primary-600 shrink-0" />
            الأبناء المرتبطون:
          </span>
          {children.length === 0 ? (
            <span className="text-sm text-slate-500">لا يوجد أبناء مرتبطون ومفعّلون بعد</span>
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
              فك الارتباط
            </Button>
          )}
          <Button size="sm" onClick={() => setShowLinkModal((v) => !v)} className="gap-1.5 min-h-[44px] flex-1 sm:flex-none">
            <UserPlus className="w-4 h-4" />
            ربط طالب جديد برمز
          </Button>
        </div>
      </div>

      {/* Link Student Panel (Always shown when no children, or toggled) */}
      {(showLinkModal || children.length === 0) && (
        <Card className="border-primary-200 bg-white print:hidden">
          <CardHeader>
            <CardTitle className="text-lg font-cairo">ربط حساب طالب ببوابة ولي الأمر</CardTitle>
            <CardDescription>
              أدخل رمز الربط المكوّن من 8 رموز الذي أصدره الطالب من صفحة «حسابي». بعد الإرسال، يجب أن يوافق الطالب لتفعيل المشاهدة.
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
                label="رمز الربط (8 أحرف/أرقام)"
                placeholder="مثال: A9K4P7XZ"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                dir="ltr"
                className="font-mono uppercase tracking-wider text-center"
                required
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">صلة القرابة</label>
                <select
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value as any)}
                  className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 bg-white text-base sm:text-sm focus:ring-2 focus:ring-primary-500 outline-none"
                >
                  <option value="father">الأب</option>
                  <option value="mother">الأم</option>
                  <option value="guardian">ولي الأمر</option>
                </select>
              </div>
              <Button type="submit" disabled={linking} className="min-h-[44px] h-11 w-full sm:w-auto">
                {linking ? 'جاري التحقق...' : 'إرسال طلب الربط'}
              </Button>
            </form>

            {pendingRequests.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-bold text-amber-700">طلبات بانتظار موافقة الطالب:</p>
                {pendingRequests.map((req) => (
                  <div key={req.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800">{req.studentName}</span>
                    <span className="text-amber-800 font-medium">بانتظار موافقة الطالب من حسابه</span>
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
              { id: 'overview', label: 'نظرة عامة والرسوم البيانية', icon: TrendingUp },
              { id: 'grades', label: 'الدرجات والامتحانات', icon: Award },
              { id: 'analysis', label: 'نقاط القوة والضعف والأخطاء', icon: AlertTriangle },
              { id: 'plan_books', label: 'الخطة الدراسية والكتب والواجبات', icon: BookOpen },
              { id: 'alerts', label: `الإشعارات الذكية (${unreadAlertsCount})`, icon: Bell },
              { id: 'reports', label: 'التقارير الدورية والطباعة', icon: FileText },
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
                <h2 className="text-xl font-bold font-cairo">منصة مِعيار التعليمية — تقرير متابعة ولي الأمر</h2>
                <p className="text-sm text-slate-600">
                  الطالب: {overview.student.fullName} | الصف: {overview.student.gradeLevel || '—'} | المدرسة: {overview.student.schoolName || '—'}
                </p>
              </div>

              {/* TAB 1: Overview & Charts */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 min-w-0">
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">متوسط درجات الامتحانات</p>
                        <p className="text-xl sm:text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {overview.summary.averageExamScore}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">من {overview.summary.examsCompletedCount} امتحان</p>
                      </CardContent>
                    </Card>
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">نسبة النجاح العامة</p>
                        <p className="text-xl sm:text-2xl font-black text-emerald-700 tabular-nums mt-1">
                          {overview.summary.successRate}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">إجمالي الحلول والتدريب</p>
                      </CardContent>
                    </Card>
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">الأخطاء غير المعالجة</p>
                        <p className="text-xl sm:text-2xl font-black text-amber-700 tabular-nums mt-1">
                          {overview.summary.unresolvedMistakesCount}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">موضوعات تحتاج مراجعة</p>
                      </CardContent>
                    </Card>
                    <Card className="min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">تقدم الكتب الرقمية</p>
                        <p className="text-xl sm:text-2xl font-black text-primary-700 tabular-nums mt-1">
                          {overview.summary.averageTextbookProgress}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">{overview.summary.textbooksActiveCount} كتب نشطة</p>
                      </CardContent>
                    </Card>
                    <Card className="col-span-2 sm:col-span-1 min-w-0">
                      <CardContent className="p-3.5 sm:p-4">
                        <p className="text-xs text-slate-500">الواجبات المنجزة / المتأخرة</p>
                        <p className="text-xl sm:text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {overview.summary.assignmentsCompletedCount} /{' '}
                          <span className={overview.summary.assignmentsOverdueCount > 0 ? 'text-red-600' : 'text-slate-500'}>
                            {overview.summary.assignmentsOverdueCount}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">منجز مقابل متأخر</p>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Charts */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 min-w-0">
                    <Card className="min-w-0">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base font-cairo">تطور الأداء الدراسي عبر الزمن</CardTitle>
                        <CardDescription>تغير نسب الدرجات في الامتحانات المنجزة</CardDescription>
                      </CardHeader>
                      <CardContent className="h-64 sm:h-72 min-w-0">
                        {overview.progressTimeline.length === 0 ? (
                          <div className="h-full flex items-center justify-center text-sm text-slate-400">
                            لا توجد امتحانات منجزة لرسم المنحنى بعد
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={overview.progressTimeline}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Area type="monotone" dataKey="percentage" name="النسبة (%)" stroke="#2563eb" fill="#dbeafe" strokeWidth={2} />
                            </AreaChart>
                          </ResponsiveContainer>
                        )}
                      </CardContent>
                    </Card>

                    <Card className="min-w-0">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base font-cairo">مستوى الطالب في كل مادة</CardTitle>
                        <CardDescription>متوسط الإتقان المحسوب من النتائج والموضوعات</CardDescription>
                      </CardHeader>
                      <CardContent className="h-64 sm:h-72 min-w-0">
                        {overview.subjectLevels.length === 0 ? (
                          <div className="h-full flex items-center justify-center text-sm text-slate-400">
                            لا توجد بيانات إتقان مواد مسجلة بعد
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={overview.subjectLevels}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                              <XAxis dataKey="subjectName" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Bar dataKey="averageMastery" name="متوسط الإتقان (%)" fill="#059669" radius={[6, 6, 0, 0]} />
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
                          التوصيات التربوية من الإشراف
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {overview.supervisorRecommendations.map((rec: any) => (
                          <div key={rec.id} className="p-3 bg-white rounded-xl border border-primary-100 text-sm">
                            <p className="font-bold text-slate-900">{rec.title}</p>
                            <p className="text-slate-600 mt-1">{rec.message}</p>
                            <p className="text-[11px] text-slate-400 mt-1">بواسطة: {rec.supervisorName}</p>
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
                      <CardTitle className="text-lg font-cairo">نتائج الامتحانات ({overview.examResults.length})</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {overview.examResults.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-8">لم يتقدم الطالب لأي امتحان حتى الآن.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm text-right">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="p-3 font-bold">الامتحان</th>
                                <th className="p-3 font-bold">المادة</th>
                                <th className="p-3 font-bold">الدرجة</th>
                                <th className="p-3 font-bold">النسبة</th>
                                <th className="p-3 font-bold">الحالة</th>
                                <th className="p-3 font-bold">تاريخ التسليم</th>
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
                                      ? 'بانتظار تصحيح الأستاذ'
                                      : ex.passed
                                        ? 'ناجح'
                                        : 'يحتاج تحسين'}
                                  </td>
                                  <td className="p-3 text-xs text-slate-500 tabular-nums">
                                    {ex.submittedAt ? new Date(ex.submittedAt).toLocaleDateString('ar-IQ') : '—'}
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
                      <CardTitle className="text-lg font-cairo">تصحيح الحلول الورقية ({overview.paperSubmissions.length})</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {overview.paperSubmissions.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">لا توجد أوراق حل مرفوعة حالياً.</p>
                      ) : (
                        overview.paperSubmissions.map((sub: any) => (
                          <div key={sub.id} className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <p className="font-bold text-slate-900 text-sm">ورقة حل • حالة: {sub.status}</p>
                              {sub.teacherFeedback && (
                                <p className="text-xs text-slate-600 mt-1">ملاحظات الأستاذ ({sub.gradedByName || 'الأستاذ'}): {sub.teacherFeedback}</p>
                              )}
                            </div>
                            <div className="text-left sm:text-right shrink-0">
                              {sub.teacherGrade !== null ? (
                                <span className="text-base font-black text-primary-700 tabular-nums">
                                  {sub.teacherGrade} / {sub.maxGrade} ({sub.percentage}%)
                                </span>
                              ) : (
                                <span className="text-xs text-amber-700 font-bold">قيد التصحيح</span>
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
                          نقاط القوة والموضوعات المتقنة ({overview.strengths.length})
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2.5">
                        {overview.strengths.length === 0 ? (
                          <p className="text-sm text-slate-500">لا توجد موضوعات متقنة مسجلة بعد.</p>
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
                          نقاط الضعف والموضوعات غير المتقنة ({overview.weaknesses.length})
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2.5">
                        {overview.weaknesses.length === 0 ? (
                          <p className="text-sm text-emerald-700 font-medium">لا توجد نقاط ضعف مسجلة حالياً.</p>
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
                      <CardTitle className="text-lg font-cairo">الأخطاء المتكررة وتشخيصها</CardTitle>
                      <CardDescription>أبرز الأخطاء التي رُصدت أثناء التصحيح التلقائي أو تصحيح الأستاذ</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {overview.recurringMistakeTopics.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {overview.recurringMistakeTopics.slice(0, 6).map((rt: any) => (
                            <div key={rt.topic} className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                              <p className="font-bold text-sm text-slate-900">{rt.topic}</p>
                              <p className="text-xs text-amber-800 mt-1 tabular-nums">تكرار الخطأ: {rt.count}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {overview.unresolvedMistakes.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">لا توجد أخطاء غير معالجة حالياً.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {overview.unresolvedMistakes.map((m: any) => (
                            <div key={m.id} className="p-4 rounded-xl border border-slate-200 bg-white">
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="font-bold text-sm text-slate-900">{m.topic || m.topicId}</span>
                                <span className="text-xs text-slate-500">{m.mistakeCategory || 'خطأ مفاهيمي'}</span>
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
                        الخطة الدراسية اليومية
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {!overview.activeStudyPlan || !Array.isArray(overview.activeStudyPlan.tasks) || overview.activeStudyPlan.tasks.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">لم يقم الطالب بتوليد خطة دراسية ذكية بعد.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {overview.activeStudyPlan.tasks.map((task: any, idx: number) => (
                            <div key={task.id || idx} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${task.completed ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                                <div>
                                  <p className={`text-sm font-bold ${task.completed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                                    {task.title || task.topicName || 'مهمة دراسية'}
                                  </p>
                                  {task.durationMinutes && (
                                    <p className="text-xs text-slate-500">المدة المقدرة: {task.durationMinutes} دقيقة</p>
                                  )}
                                </div>
                              </div>
                              <span className={`text-xs font-bold ${task.completed ? 'text-emerald-700' : 'text-amber-700'}`}>
                                {task.completed ? 'مكتمل' : 'قيد التنفيذ'}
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
                        تقدم قراءة الكتب المدرسية الرقمية ({overview.textbookProgress.length})
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {overview.textbookProgress.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">لم يبدأ الطالب بقراءة أي كتاب رقمي حتى الآن.</p>
                      ) : (
                        overview.textbookProgress.map((book: any) => (
                          <div key={book.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-slate-900">{book.bookTitle}</p>
                                <p className="text-xs text-slate-500">
                                  آخر صفحة مقروءة: {book.lastReadPage} من {book.totalPages || '—'}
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
                        الواجبات والاختبارات ({overview.assignments.length})
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      {overview.assignments.length === 0 ? (
                        <p className="text-sm text-slate-500 text-center py-6">لا توجد واجبات منشورة لهذه المجموعة.</p>
                      ) : (
                        overview.assignments.map((a: any) => (
                          <div key={a.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                            <div>
                              <p className="font-bold text-sm text-slate-900">{a.title}</p>
                              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                الموعد النهائي: {a.dueDate ? new Date(a.dueDate).toLocaleDateString('ar-IQ') : 'مفتوح'}
                              </p>
                            </div>
                            <div className="text-left">
                              {a.computedStatus === 'completed' ? (
                                <span className="text-xs font-bold text-emerald-700">
                                  مكتمل {a.percentage !== null ? `(${a.percentage}%)` : ''}
                                </span>
                              ) : a.computedStatus === 'overdue' ? (
                                <span className="text-xs font-bold text-red-600">متأخر عن الموعد</span>
                              ) : (
                                <span className="text-xs font-bold text-amber-700">قيد الانتظار</span>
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
                    <CardTitle className="text-lg font-cairo">الإشعارات والتنبيهات الأكاديمية الذكية</CardTitle>
                    <CardDescription>
                      تنبيهات فورية ومزمنة دون تكرار حول نتائج الامتحانات، انخفاض أو تحسن المستوى، والواجبات المتأخرة
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {notifications.length === 0 ? (
                      <p className="text-sm text-slate-500 text-center py-10">لا توجد تنبيهات أكاديمية حالياً.</p>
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
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-700">مهم</span>
                              )}
                            </div>
                            <p className="text-sm text-slate-600">{n.message}</p>
                            <p className="text-[11px] text-slate-400">
                              {n.createdAtIso ? new Date(n.createdAtIso).toLocaleString('ar-IQ') : ''}
                            </p>
                          </div>
                          {!n.isRead && (
                            <Button size="sm" variant="outline" onClick={() => handleMarkRead(n.id)} className="shrink-0 min-h-[44px] w-full sm:w-auto">
                              تحديد كمقروء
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
                        تقرير أسبوعي (7 أيام)
                      </Button>
                      <Button
                        size="sm"
                        variant={reportPeriod === 'monthly' ? 'primary' : 'outline'}
                        onClick={() => setReportPeriod('monthly')}
                        className="min-h-[42px] flex-1 sm:flex-none"
                      >
                        تقرير شهري (30 يوماً)
                      </Button>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-2 min-h-[42px] w-full sm:w-auto">
                      <Printer className="w-4 h-4" />
                      طباعة التقرير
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
                          الطالب: {reportData.student.fullName} • تاريخ الإصدار:{' '}
                          {new Date(reportData.generatedAt).toLocaleString('ar-IQ')}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-6">
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">الامتحانات المنجزة</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.examsTaken}</p>
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">متوسط الدرجة</p>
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
                                {reportData.metrics.scoreDelta}% عن الفترة السابقة
                              </p>
                            )}
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">الواجبات المنجزة</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.assignmentsCompleted}</p>
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">أخطاء قيد المعالجة</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.unresolvedMistakesCount}</p>
                          </div>
                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
                            <p className="text-xs text-slate-500">قراءة الكتب الرقمية</p>
                            <p className="text-2xl font-black tabular-nums mt-1">{reportData.metrics.averageTextbookProgress}%</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40">
                            <p className="font-bold text-emerald-900 mb-2">أبرز نقاط القوة</p>
                            <p className="text-slate-700">
                              {reportData.strongTopics.length > 0 ? reportData.strongTopics.join(' • ') : 'لا توجد بيانات كافية'}
                            </p>
                          </div>
                          <div className="p-4 rounded-xl border border-red-200 bg-red-50/40">
                            <p className="font-bold text-red-900 mb-2">موضوعات بحاجة لمتابعة</p>
                            <p className="text-slate-700">
                              {reportData.weakTopics.length > 0 ? reportData.weakTopics.join(' • ') : 'لا توجد نقاط ضعف بارزة'}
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
