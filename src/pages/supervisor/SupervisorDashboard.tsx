import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { supervisorService } from '../../services/supervisorService';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  BarChart3,
  Users,
  Database,
  BookOpen,
  GraduationCap,
  FileSpreadsheet,
  Printer,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  MessageSquarePlus,
  Loader2,
  Eye,
  X,
  Check,
  Clock,
} from 'lucide-react';

type SupTab = 'kpis' | 'students' | 'questions' | 'curriculum' | 'teachers' | 'reports';

export function SupervisorDashboard() {
  const [activeTab, setActiveTab] = useState<SupTab>('kpis');
  const [overview, setOverview] = useState<any>(null);
  const [studentsData, setStudentsData] = useState<any>({ groups: [], students: [] });
  const [questions, setQuestions] = useState<any[]>([]);
  const [curriculum, setCurriculum] = useState<any>({ items: [], reviews: [] });
  const [teachers, setTeachers] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Student inspection modal
  const [inspectedStudent, setInspectedStudent] = useState<any>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  // Filters
  const [studentSearch, setStudentSearch] = useState('');
  const [onlyFlaggedQuestions, setOnlyFlaggedQuestions] = useState(false);

  // Curriculum review form state
  const [reviewTarget, setReviewTarget] = useState<any>(null);
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'needs_revision' | 'error_reported'>('approved');
  const [reviewErrorType, setReviewErrorType] = useState('scientific');
  const [reviewNotes, setReviewNotes] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Recommendation form
  const [recTargetType, setRecTargetType] = useState<'teacher' | 'student'>('teacher');
  const [recTargetId, setRecTargetId] = useState('');
  const [recTitle, setRecTitle] = useState('');
  const [recMessage, setRecMessage] = useState('');
  const [recPriority, setRecPriority] = useState<'normal' | 'high'>('normal');
  const [recNotifyParent, setRecNotifyParent] = useState(false);
  const [sendingRec, setSendingRec] = useState(false);
  const [actionMsg, setActionMsg] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const ov = await supervisorService.getOverview();
      setOverview(ov);

      if (ov.scope?.hasAssignedScope) {
        const [stRes, qRes, cRes, tRes, rRes] = await Promise.all([
          supervisorService.getStudentsAndGroups(),
          supervisorService.getQuestionQuality(),
          supervisorService.getCurriculumReview(),
          supervisorService.getTeachers(),
          supervisorService.getRecommendations(),
        ]);
        setStudentsData(stRes);
        setQuestions(qRes.questions || []);
        setCurriculum(cRes);
        setTeachers(tRes.teachers || []);
        setRecommendations(rRes.recommendations || []);
      }
    } catch (err: any) {
      setError(err.message || 'تعذر تحميل بيانات الإشراف التربوي.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleInspectStudent = async (studentId: string) => {
    setInspectLoading(true);
    try {
      const detail = await supervisorService.getStudentDetail(studentId);
      setInspectedStudent(detail);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setSubmittingReview(true);
    try {
      await supervisorService.createReview({
        targetType: reviewTarget.targetType,
        targetId: reviewTarget.targetId,
        targetTitle: reviewTarget.title,
        decision: reviewDecision,
        errorType: reviewDecision === 'error_reported' ? reviewErrorType : 'none',
        notes: reviewNotes,
      });
      setActionMsg(`تم حفظ المراجعة التربوية لـ «${reviewTarget.title}».`);
      setReviewTarget(null);
      setReviewNotes('');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleResolveReview = async (reviewId: string) => {
    try {
      await supervisorService.resolveReview(reviewId);
      setActionMsg('تم تعليم الخطأ العلمي/التربوي كمعالج.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSendRecommendation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recTargetId) return;
    setSendingRec(true);
    try {
      const targetName =
        recTargetType === 'teacher'
          ? teachers.find((t) => t.uid === recTargetId)?.name || recTargetId
          : studentsData.students.find((s: any) => s.id === recTargetId)?.fullName || recTargetId;

      await supervisorService.createRecommendation({
        targetType: recTargetType,
        targetId: recTargetId,
        targetName,
        title: recTitle,
        message: recMessage,
        priority: recPriority,
        notifyParent: recTargetType === 'student' && recNotifyParent,
      });
      setActionMsg('تم إرسال التوصية التربوية وإشعار المستهدف بنجاح.');
      setRecTitle('');
      setRecMessage('');
      const rRes = await supervisorService.getRecommendations();
      setRecommendations(rRes.recommendations || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSendingRec(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        <p className="text-sm text-slate-500">جاري تحميل منظومة الإشراف التربوي...</p>
      </div>
    );
  }

  const scope = overview?.scope;
  if (scope && !scope.hasAssignedScope) {
    return (
      <Card className="max-w-2xl mx-auto mt-10 border-amber-200 bg-amber-50/40">
        <CardContent className="p-8 text-center space-y-3">
          <ShieldAlert className="w-12 h-12 text-amber-600 mx-auto" />
          <h2 className="text-xl font-bold font-cairo text-slate-900">حسابك بانتظار تعيين النطاق الإشرافي</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            لحماية خصوصية البيانات الأكاديمية، لا يظهر أي طلاب أو أساتذة قبل أن تقوم إدارة المنصة بتعيين المدارس أو المجموعات أو المواد المصرح لك بالإشراف عليها.
          </p>
        </CardContent>
      </Card>
    );
  }

  const filteredStudents = (studentsData.students || []).filter((s: any) => {
    if (!studentSearch.trim()) return true;
    const q = studentSearch.toLowerCase();
    return (
      String(s.fullName || '').toLowerCase().includes(q) ||
      String(s.schoolName || '').toLowerCase().includes(q) ||
      String(s.groupName || '').toLowerCase().includes(q)
    );
  });

  const filteredQuestions = onlyFlaggedQuestions ? questions.filter((q) => q.flagged) : questions;

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 max-w-full">
      {/* Scope Status Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold font-cairo text-slate-900">النطاق الإشرافي المعتمد</h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">
            {scope?.scopeMode === 'all'
              ? 'صلاحية شاملة لجميع المدارس والمجموعات والمواد'
              : [
                  scope?.allowedSchools?.length ? `المدارس: ${scope.allowedSchools.join('، ')}` : '',
                  scope?.allowedGroupIds?.length ? `المجموعات: ${scope.allowedGroupIds.length}` : '',
                  scope?.allowedGradeIds?.length ? `الصفوف: ${scope.allowedGradeIds.join('، ')}` : '',
                  scope?.allowedSubjectIds?.length ? `المواد: ${scope.allowedSubjectIds.length}` : '',
                ]
                  .filter(Boolean)
                  .join(' • ') || 'نطاق مقيد'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => supervisorService.downloadCsvReport()} className="gap-1.5 min-h-[42px] flex-1 sm:flex-none">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            تصدير CSV (Excel)
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 min-h-[42px] flex-1 sm:flex-none">
            <Printer className="w-4 h-4" />
            طباعة التقرير
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      )}
      {actionMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{actionMsg}</div>
      )}

      {/* Navigation Tabs */}
      <div className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-slate-200 pb-3 print:hidden">
        {[
          { id: 'kpis', label: 'المؤشرات ونسب النجاح', icon: BarChart3 },
          { id: 'students', label: `الطلاب والمجموعات (${studentsData.students?.length || 0})`, icon: Users },
          { id: 'questions', label: `جودة الأسئلة (${questions.filter((q) => q.flagged).length} ملاحظة)`, icon: Database },
          { id: 'curriculum', label: 'مراجعة المناهج والأخطاء', icon: BookOpen },
          { id: 'teachers', label: 'الأساتذة والتوصيات', icon: GraduationCap },
          { id: 'reports', label: 'سجل التدقيق والاعتماد', icon: CheckCircle2 },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as SupTab)}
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

      {/* TAB 1: KPIs & Charts */}
      {activeTab === 'kpis' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">الطلاب ضمن النطاق</p>
                <p className="text-2xl font-black text-slate-900 tabular-nums mt-1">{overview.kpis.totalStudents}</p>
                <p className="text-[11px] text-slate-500 mt-1">في {overview.kpis.activeGroups} مجموعة</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">متوسط الدرجات ونسبة النجاح</p>
                <p className="text-2xl font-black text-emerald-700 tabular-nums mt-1">
                  {overview.kpis.averageScore}% <span className="text-sm font-bold text-slate-500">/ {overview.kpis.passRate}% نجاح</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">من {overview.kpis.totalExamsTaken} امتحان منجز</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">متوسط الإتقان الأكاديمي</p>
                <p className="text-2xl font-black text-primary-700 tabular-nums mt-1">{overview.kpis.averageMastery}%</p>
                <p className="text-[11px] text-slate-500 mt-1">عبر موضوعات المنهج</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">أخطاء ومراجعات المنهج</p>
                <p className="text-2xl font-black text-amber-700 tabular-nums mt-1">
                  {overview.kpis.unresolvedErrors} <span className="text-sm font-bold text-slate-500">/ {overview.kpis.pendingReviews} تعديل</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">غير معالجة بعد</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 min-w-0">
            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-cairo">توزيع درجات الامتحانات ضمن النطاق</CardTitle>
              </CardHeader>
              <CardContent className="h-64 sm:h-72 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.scoreDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="range" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="عدد المحاولات" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-cairo">متوسط الدرجة ونسبة النجاح حسب المجموعة</CardTitle>
              </CardHeader>
              <CardContent className="h-64 sm:h-72 min-w-0">
                {overview.groupPerformance.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-slate-400">لا توجد محاولات امتحانية مسجلة بعد</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.groupPerformance}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="groupName" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="averageScore" name="متوسط الدرجة (%)" fill="#059669" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="passRate" name="نسبة النجاح (%)" fill="#6366f1" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: Students & Groups */}
      {activeTab === 'students' && (
        <div className="space-y-6">
          {studentsData.groups?.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {studentsData.groups.map((g: any) => (
                <Card key={g.id}>
                  <CardContent className="p-4">
                    <p className="font-bold text-slate-900">{g.name}</p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">{g.studentCount} طالب</p>
                    <div className="flex items-center justify-between text-xs mt-3 pt-2 border-t border-slate-100">
                      <span>متوسط الدرجات: <strong>{g.averageScore}%</strong></span>
                      <span>الإتقان: <strong>{g.averageMastery}%</strong></span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <Card>
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <CardTitle className="text-lg font-cairo">الطلاب ضمن النطاق ({filteredStudents.length})</CardTitle>
                <Input
                  placeholder="بحث باسم الطالب أو المدرسة أو المجموعة..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="sm:w-72"
                />
              </div>
            </CardHeader>
            <CardContent>
              {filteredStudents.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">لا يوجد طلاب مطابقون ضمن النطاق.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="p-3 font-bold">الطالب</th>
                        <th className="p-3 font-bold">المدرسة / المجموعة</th>
                        <th className="p-3 font-bold">الصف</th>
                        <th className="p-3 font-bold">الامتحانات</th>
                        <th className="p-3 font-bold">متوسط الدرجة</th>
                        <th className="p-3 font-bold">الإتقان</th>
                        <th className="p-3 font-bold">أخطاء مفتوحة</th>
                        <th className="p-3 font-bold">تفاصيل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudents.map((s: any) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="p-3 font-bold text-slate-900">{s.fullName}</td>
                          <td className="p-3 text-xs text-slate-600">{s.schoolName || s.groupName || '—'}</td>
                          <td className="p-3 text-xs">{s.gradeLevel || '—'}</td>
                          <td className="p-3 tabular-nums">{s.examsCount}</td>
                          <td className="p-3 tabular-nums font-bold">{s.averageScore}%</td>
                          <td className="p-3 tabular-nums font-bold text-primary-700">{s.averageMastery}%</td>
                          <td className="p-3 tabular-nums text-amber-700 font-bold">{s.unresolvedMistakesCount}</td>
                          <td className="p-3">
                            <Button size="sm" variant="outline" onClick={() => handleInspectStudent(s.id)} className="gap-1">
                              <Eye className="w-3.5 h-3.5" />
                              معاينة
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: Question Quality Psychometrics */}
      {activeTab === 'questions' && (
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-lg font-cairo">تحليل جودة الأسئلة والقياس النفسي</CardTitle>
                <CardDescription>محسوب فعلياً من إجابات الطلاب ومحاولاتهم مقارنة بتصنيف الصعوبة المعلن</CardDescription>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyFlaggedQuestions}
                  onChange={(e) => setOnlyFlaggedQuestions(e.target.checked)}
                  className="rounded border-slate-300"
                />
                عرض الأسئلة ذات الملاحظات فقط
              </label>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="p-3 font-bold">السؤال</th>
                    <th className="p-3 font-bold">الموضوع</th>
                    <th className="p-3 font-bold">المحاولات</th>
                    <th className="p-3 font-bold">دقة الإجابة</th>
                    <th className="p-3 font-bold">نسبة التخطي</th>
                    <th className="p-3 font-bold">الصعوبة (معلن / فعلي)</th>
                    <th className="p-3 font-bold">ملاحظات الجودة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredQuestions.slice(0, 60).map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="p-3 max-w-xs truncate font-medium text-slate-900">{q.questionText}</td>
                      <td className="p-3 text-xs text-slate-600">{q.topic}</td>
                      <td className="p-3 tabular-nums">{q.attemptsCount}</td>
                      <td className="p-3 tabular-nums font-bold">{q.accuracyRate !== null ? `${q.accuracyRate}%` : '—'}</td>
                      <td className="p-3 tabular-nums">{q.skipRate}%</td>
                      <td className="p-3 text-xs">
                        {q.declaredDifficulty} / <strong>{q.empiricalDifficulty}</strong>
                      </td>
                      <td className="p-3 text-xs">
                        {q.flagged ? (
                          <span className="text-amber-800 font-medium">{q.flagReasons.join(' • ')}</span>
                        ) : (
                          <span className="text-emerald-700 font-bold">سليم</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 4: Curriculum Review & Error Discovery */}
      {activeTab === 'curriculum' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-cairo">مراجعة المناهج والمحتوى التعليمي ({curriculum.items?.length || 0})</CardTitle>
                <CardDescription>اعتماد الدروس والكتب والامتحانات أو رصد الأخطاء العلمية والمنهجية والتربوية</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 max-h-[55vh] sm:max-h-[600px] overflow-y-auto">
                {(curriculum.items || []).map((item: any) => (
                  <div
                    key={`${item.targetType}_${item.targetId}`}
                    className="p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900">{item.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{item.subtitle}</p>
                      {item.latestReview && (
                        <p className="text-xs mt-1 text-primary-700 font-medium">
                          آخر قرار: {item.latestReview.decision === 'approved' ? 'معتمد' : item.latestReview.decision === 'error_reported' ? 'خطأ مرصود' : 'بحاجة لتعديل'}
                          {item.latestReview.notes ? ` — ${item.latestReview.notes}` : ''}
                        </p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReviewTarget(item);
                        setReviewDecision('approved');
                        setReviewNotes('');
                      }}
                      className="shrink-0 min-h-[42px] w-full sm:w-auto"
                    >
                      تقييم / رصد خطأ
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Right column: Active Review Form OR Flagged Errors Queue */}
          <div className="space-y-6">
            {reviewTarget && (
              <Card className="border-primary-300">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-cairo">مراجعة: {reviewTarget.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSubmitReview} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">القرار الإشرافي</label>
                      <select
                        value={reviewDecision}
                        onChange={(e) => setReviewDecision(e.target.value as any)}
                        className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                      >
                        <option value="approved">اعتماد المحتوى</option>
                        <option value="needs_revision">بحاجة لتعديل تربوي</option>
                        <option value="error_reported">رصد خطأ علمي / منهجي</option>
                      </select>
                    </div>
                    {reviewDecision === 'error_reported' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">تصنيف الخطأ</label>
                        <select
                          value={reviewErrorType}
                          onChange={(e) => setReviewErrorType(e.target.value)}
                          className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                        >
                          <option value="scientific">خطأ علمي / رياضي</option>
                          <option value="pedagogical">ملاحظة تربوية / أسلوب عرض</option>
                          <option value="typo">خطأ مطبعي / إملائي</option>
                          <option value="grading_key">خلل في نموذج الإجابة</option>
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">الملاحظات والتوجيهات</label>
                      <textarea
                        rows={3}
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="أدخل تفاصيل الخطأ أو توصية التعديل..."
                        className="w-full p-3 rounded-lg border border-slate-300 text-base sm:text-sm"
                        required={reviewDecision !== 'approved'}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button type="submit" disabled={submittingReview} className="flex-1 min-h-[44px]">
                        {submittingReview ? 'جاري الحفظ...' : 'حفظ القرار'}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setReviewTarget(null)} className="min-h-[44px]">
                        إلغاء
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-cairo flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  سجل الأخطاء والملاحظات ({curriculum.reviews?.length || 0})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 max-h-96 overflow-y-auto">
                {(curriculum.reviews || []).length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد مراجعات مسجلة بعد.</p>
                ) : (
                  curriculum.reviews.map((r: any) => (
                    <div key={r.id} className="p-3 rounded-xl border border-slate-200 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{r.targetTitle}</span>
                        <span className={r.resolved ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                          {r.resolved ? 'معالج/معتمد' : 'مفتوح'}
                        </span>
                      </div>
                      {r.notes && <p className="text-slate-600">{r.notes}</p>}
                      {!r.resolved && (
                        <Button size="sm" variant="outline" onClick={() => handleResolveReview(r.id)} className="w-full mt-1 gap-1">
                          <Check className="w-3.5 h-3.5" />
                          تعليم كمعالج
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 5: Teachers & Targeted Recommendations */}
      {activeTab === 'teachers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-cairo">مراقبة أداء الأساتذة ضمن النطاق ({teachers.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {teachers.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-6">لا يوجد أساتذة مسجلون ضمن نطاقك.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-right">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="p-3 font-bold">الأستاذ</th>
                          <th className="p-3 font-bold">الأوراق المصححة</th>
                          <th className="p-3 font-bold">متوسط زمن التصحيح</th>
                          <th className="p-3 font-bold">الامتحانات المنشأة</th>
                          <th className="p-3 font-bold">توصيات مرسلة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {teachers.map((t) => (
                          <tr key={t.uid} className="hover:bg-slate-50">
                            <td className="p-3">
                              <p className="font-bold text-slate-900">{t.name}</p>
                              <p className="text-xs text-slate-500" dir="ltr">{t.email}</p>
                            </td>
                            <td className="p-3 tabular-nums font-bold">{t.gradedPapersCount}</td>
                            <td className="p-3 tabular-nums">
                              {t.avgTurnaroundHours !== null ? `${t.avgTurnaroundHours} ساعة` : '—'}
                            </td>
                            <td className="p-3 tabular-nums">{t.examsCreatedCount}</td>
                            <td className="p-3 tabular-nums">{t.recommendationsCount}</td>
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
                <CardTitle className="text-base font-cairo">التوصيات التربوية الصادرة ({recommendations.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {recommendations.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-4">لم تصدر توصيات تربوية بعد.</p>
                ) : (
                  recommendations.map((rec) => (
                    <div key={rec.id} className="p-3.5 rounded-xl border border-slate-200 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{rec.title}</span>
                        <span className="text-xs text-slate-500">
                          إلى ({rec.targetType === 'teacher' ? 'أستاذ' : 'طالب'}): {rec.targetName}
                        </span>
                      </div>
                      <p className="text-slate-600 text-xs mt-1">{rec.message}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* Send Recommendation Form */}
          <Card className="h-fit border-slate-200">
            <CardHeader>
              <CardTitle className="text-base font-cairo flex items-center gap-2">
                <MessageSquarePlus className="w-5 h-5 text-primary-600" />
                إرسال توصية تربوية
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSendRecommendation} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الفئة المستهدفة</label>
                  <select
                    value={recTargetType}
                    onChange={(e) => {
                      setRecTargetType(e.target.value as any);
                      setRecTargetId('');
                    }}
                    className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                  >
                    <option value="teacher">أستاذ المادة</option>
                    <option value="student">طالب ضمن النطاق</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">المستلم</label>
                  <select
                    value={recTargetId}
                    onChange={(e) => setRecTargetId(e.target.value)}
                    className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                    required
                  >
                    <option value="">اختر المستلم...</option>
                    {recTargetType === 'teacher'
                      ? teachers.map((t) => (
                          <option key={t.uid} value={t.uid}>
                            {t.name}
                          </option>
                        ))
                      : (studentsData.students || []).map((s: any) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName}
                          </option>
                        ))}
                  </select>
                </div>
                <Input
                  label="عنوان التوصية"
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  placeholder="مثال: خطة تقوية في التكامل المحدد"
                  required
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">نص التوصية</label>
                  <textarea
                    rows={4}
                    value={recMessage}
                    onChange={(e) => setRecMessage(e.target.value)}
                    className="w-full p-3 rounded-lg border border-slate-300 text-base sm:text-sm"
                    placeholder="التفاصيل والخطوات المقترحة..."
                    required
                  />
                </div>
                {recTargetType === 'student' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={recNotifyParent}
                      onChange={(e) => setRecNotifyParent(e.target.checked)}
                      className="w-4 h-4"
                    />
                    إرسال نسخة إشعار لولي الأمر المرتبط
                  </label>
                )}
                <Button type="submit" disabled={sendingRec} className="w-full min-h-[44px]">
                  {sendingRec ? 'جاري الإرسال...' : 'إرسال التوصية وإشعار المستلم'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 6: Audit Trail */}
      {activeTab === 'reports' && overview && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-cairo">سجل المراجعات والاعتمادات والحوكمة (Audit Trail)</CardTitle>
            <CardDescription>توثيق كافة عمليات التصحيح والاعتماد وتعديل الصلاحيات والمراجعات الإشرافية</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(overview.auditLogs || []).length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">لا توجد سجلات تدقيق حالياً.</p>
            ) : (
              overview.auditLogs.map((log: any) => (
                <div key={log.id} className="p-3 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-slate-900">{log.action}</span>{' '}
                    <span className="text-slate-600">• بواسطة: {log.actorName} ({log.actorRole})</span>
                  </div>
                  <span className="text-slate-400 flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    {log.createdAt ? new Date(log.createdAt).toLocaleString('ar-IQ') : '—'}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Inspected Student Modal */}
      {(inspectedStudent || inspectLoading) && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3.5 sm:p-4 pb-safe">
          <Card className="w-full max-w-2xl bg-white max-h-[85vh] overflow-y-auto">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-3">
              <CardTitle className="text-base sm:text-lg font-cairo truncate pr-2">
                {inspectLoading ? 'جاري التحميل...' : `ملف الطالب: ${inspectedStudent?.student?.fullName}`}
              </CardTitle>
              <button
                onClick={() => setInspectedStudent(null)}
                aria-label="إغلاق"
                className="w-11 h-11 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </CardHeader>
            <CardContent className="p-4 sm:p-5 space-y-4 text-sm">
              {inspectLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
                </div>
              ) : inspectedStudent ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50">
                      <p className="text-slate-500">المدرسة</p>
                      <p className="font-bold mt-1">{inspectedStudent.student.schoolName || '—'}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50">
                      <p className="text-slate-500">عدد الامتحانات</p>
                      <p className="font-bold mt-1 tabular-nums">{inspectedStudent.attempts.length}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50">
                      <p className="text-slate-500">الأخطاء المسجلة</p>
                      <p className="font-bold mt-1 tabular-nums">{inspectedStudent.mistakes.length}</p>
                    </div>
                  </div>
                  <div>
                    <p className="font-bold text-slate-800 mb-2">موضوعات الإتقان:</p>
                    <div className="space-y-1.5">
                      {inspectedStudent.mastery.map((m: any) => (
                        <div key={m.id} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 text-xs">
                          <span>{m.topicName || m.topicId}</span>
                          <span className="font-bold tabular-nums">{m.masteryScore}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
