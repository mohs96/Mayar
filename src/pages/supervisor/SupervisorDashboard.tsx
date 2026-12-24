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
import { useTranslation } from '../../i18n';

type SupTab = 'kpis' | 'students' | 'questions' | 'curriculum' | 'teachers' | 'reports';

export function SupervisorDashboard() {
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';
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
      setError(err.message || (isEn ? 'Failed to load supervisor dashboard data.' : 'تعذر تحميل بيانات الإشراف التربوي.'));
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
      setActionMsg(
        isEn
          ? `Review saved for "${reviewTarget.title}".`
          : `تم حفظ المراجعة التربوية لـ «${reviewTarget.title}».`
      );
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
      setActionMsg(isEn ? 'Issue marked as resolved.' : 'تم تعليم الخطأ العلمي/التربوي كمعالج.');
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
      setActionMsg(
        isEn
          ? 'Recommendation sent and recipient notified successfully.'
          : 'تم إرسال التوصية التربوية وإشعار المستهدف بنجاح.'
      );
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
        <p className="text-sm text-slate-500">
          {isEn ? 'Loading educational supervision workspace...' : 'جاري تحميل منظومة الإشراف التربوي...'}
        </p>
      </div>
    );
  }

  const scope = overview?.scope;
  if (scope && !scope.hasAssignedScope) {
    return (
      <Card className="max-w-2xl mx-auto mt-10 border-amber-200 bg-amber-50/40">
        <CardContent className="p-8 text-center space-y-3">
          <ShieldAlert className="w-12 h-12 text-amber-600 mx-auto" />
          <h2 className="text-xl font-bold font-cairo text-slate-900">
            {isEn ? 'Awaiting Supervision Scope Assignment' : 'حسابك بانتظار تعيين النطاق الإشرافي'}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            {isEn
              ? 'To protect academic privacy, no students or teachers are visible until platform admins assign your authorized schools, groups, or subjects.'
              : 'لحماية خصوصية البيانات الأكاديمية، لا يظهر أي طلاب أو أساتذة قبل أن تقوم إدارة المنصة بتعيين المدارس أو المجموعات أو المواد المصرح لك بالإشراف عليها.'}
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
          <h2 className="text-base sm:text-lg font-bold font-cairo text-slate-900">
            {isEn ? 'Approved Supervision Scope' : 'النطاق الإشرافي المعتمد'}
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">
            {scope?.scopeMode === 'all'
              ? isEn ? 'Full access to all schools, groups, and subjects' : 'صلاحية شاملة لجميع المدارس والمجموعات والمواد'
              : [
                  scope?.allowedSchools?.length
                    ? `${isEn ? 'Schools' : 'المدارس'}: ${scope.allowedSchools.join(isEn ? ', ' : '، ')}`
                    : '',
                  scope?.allowedGroupIds?.length
                    ? `${isEn ? 'Groups' : 'المجموعات'}: ${scope.allowedGroupIds.length}`
                    : '',
                  scope?.allowedGradeIds?.length
                    ? `${isEn ? 'Grades' : 'الصفوف'}: ${scope.allowedGradeIds.join(isEn ? ', ' : '، ')}`
                    : '',
                  scope?.allowedSubjectIds?.length
                    ? `${isEn ? 'Subjects' : 'المواد'}: ${scope.allowedSubjectIds.length}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' • ') || (isEn ? 'Restricted scope' : 'نطاق مقيد')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => supervisorService.downloadCsvReport()} className="gap-1.5 min-h-[42px] flex-1 sm:flex-none">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            {isEn ? 'Export CSV (Excel)' : 'تصدير CSV (Excel)'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 min-h-[42px] flex-1 sm:flex-none">
            <Printer className="w-4 h-4" />
            {isEn ? 'Print Report' : 'طباعة التقرير'}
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
          { id: 'kpis', label: isEn ? 'KPIs & Pass Rates' : 'المؤشرات ونسب النجاح', icon: BarChart3 },
          { id: 'students', label: isEn ? `Students & Groups (${studentsData.students?.length || 0})` : `الطلاب والمجموعات (${studentsData.students?.length || 0})`, icon: Users },
          { id: 'questions', label: isEn ? `Question Quality (${questions.filter((q) => q.flagged).length} flagged)` : `جودة الأسئلة (${questions.filter((q) => q.flagged).length} ملاحظة)`, icon: Database },
          { id: 'curriculum', label: isEn ? 'Curriculum Review' : 'مراجعة المناهج والأخطاء', icon: BookOpen },
          { id: 'teachers', label: isEn ? 'Teachers & Advice' : 'الأساتذة والتوصيات', icon: GraduationCap },
          { id: 'reports', label: isEn ? 'Audit Trail' : 'سجل التدقيق والاعتماد', icon: CheckCircle2 },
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
                <p className="text-xs text-slate-500">{isEn ? 'Students in Scope' : 'الطلاب ضمن النطاق'}</p>
                <p className="text-2xl font-black text-slate-900 tabular-nums mt-1">{overview.kpis.totalStudents}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {isEn ? `Across ${overview.kpis.activeGroups} groups` : `في ${overview.kpis.activeGroups} مجموعة`}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">{isEn ? 'Avg. Score & Pass Rate' : 'متوسط الدرجات ونسبة النجاح'}</p>
                <p className="text-2xl font-black text-emerald-700 tabular-nums mt-1">
                  {overview.kpis.averageScore}%{' '}
                  <span className="text-sm font-bold text-slate-500">
                    / {overview.kpis.passRate}% {isEn ? 'pass' : 'نجاح'}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {isEn ? `From ${overview.kpis.totalExamsTaken} exams` : `من ${overview.kpis.totalExamsTaken} امتحان منجز`}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">{isEn ? 'Avg. Academic Mastery' : 'متوسط الإتقان الأكاديمي'}</p>
                <p className="text-2xl font-black text-primary-700 tabular-nums mt-1">{overview.kpis.averageMastery}%</p>
                <p className="text-[11px] text-slate-500 mt-1">{isEn ? 'Across curriculum topics' : 'عبر موضوعات المنهج'}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">{isEn ? 'Curriculum Issues & Reviews' : 'أخطاء ومراجعات المنهج'}</p>
                <p className="text-2xl font-black text-amber-700 tabular-nums mt-1">
                  {overview.kpis.unresolvedErrors}{' '}
                  <span className="text-sm font-bold text-slate-500">
                    / {overview.kpis.pendingReviews} {isEn ? 'pending' : 'تعديل'}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">{isEn ? 'Not yet resolved' : 'غير معالجة بعد'}</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 min-w-0">
            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-cairo">
                  {isEn ? 'Exam Score Distribution' : 'توزيع درجات الامتحانات ضمن النطاق'}
                </CardTitle>
              </CardHeader>
              <CardContent className="h-64 sm:h-72 min-w-0" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.scoreDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="range" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name={isEn ? 'Attempts' : 'عدد المحاولات'} fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-cairo">
                  {isEn ? 'Average Score & Pass Rate by Group' : 'متوسط الدرجة ونسبة النجاح حسب المجموعة'}
                </CardTitle>
              </CardHeader>
              <CardContent className="h-64 sm:h-72 min-w-0" dir="ltr">
                {overview.groupPerformance.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-slate-400">
                    {isEn ? 'No exam attempts recorded yet' : 'لا توجد محاولات امتحانية مسجلة بعد'}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.groupPerformance}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="groupName" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="averageScore" name={isEn ? 'Avg. Score (%)' : 'متوسط الدرجة (%)'} fill="#059669" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="passRate" name={isEn ? 'Pass Rate (%)' : 'نسبة النجاح (%)'} fill="#6366f1" radius={[6, 6, 0, 0]} />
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
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {isEn ? `${g.studentCount} students` : `${g.studentCount} طالب`}
                    </p>
                    <div className="flex items-center justify-between text-xs mt-3 pt-2 border-t border-slate-100">
                      <span>{isEn ? 'Avg:' : 'متوسط الدرجات:'} <strong>{g.averageScore}%</strong></span>
                      <span>{isEn ? 'Mastery:' : 'الإتقان:'} <strong>{g.averageMastery}%</strong></span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <Card>
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <CardTitle className="text-lg font-cairo">
                  {isEn ? `Students in Scope (${filteredStudents.length})` : `الطلاب ضمن النطاق (${filteredStudents.length})`}
                </CardTitle>
                <Input
                  placeholder={isEn ? 'Search student, school, or group...' : 'بحث باسم الطالب أو المدرسة أو المجموعة...'}
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="sm:w-72"
                />
              </div>
            </CardHeader>
            <CardContent>
              {filteredStudents.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  {isEn ? 'No matching students in scope.' : 'لا يوجد طلاب مطابقون ضمن النطاق.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-start">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="p-3 font-bold">{isEn ? 'Student' : 'الطالب'}</th>
                        <th className="p-3 font-bold">{isEn ? 'School / Group' : 'المدرسة / المجموعة'}</th>
                        <th className="p-3 font-bold">{isEn ? 'Grade' : 'الصف'}</th>
                        <th className="p-3 font-bold">{isEn ? 'Exams' : 'الامتحانات'}</th>
                        <th className="p-3 font-bold">{isEn ? 'Avg. Score' : 'متوسط الدرجة'}</th>
                        <th className="p-3 font-bold">{isEn ? 'Mastery' : 'الإتقان'}</th>
                        <th className="p-3 font-bold">{isEn ? 'Open Mistakes' : 'أخطاء مفتوحة'}</th>
                        <th className="p-3 font-bold">{isEn ? 'Details' : 'تفاصيل'}</th>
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
                              {isEn ? 'Inspect' : 'معاينة'}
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
                <CardTitle className="text-lg font-cairo">
                  {isEn ? 'Question Quality & Psychometrics' : 'تحليل جودة الأسئلة والقياس النفسي'}
                </CardTitle>
                <CardDescription>
                  {isEn
                    ? 'Computed from actual student responses vs declared difficulty'
                    : 'محسوب فعلياً من إجابات الطلاب ومحاولاتهم مقارنة بتصنيف الصعوبة المعلن'}
                </CardDescription>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyFlaggedQuestions}
                  onChange={(e) => setOnlyFlaggedQuestions(e.target.checked)}
                  className="rounded border-slate-300"
                />
                {isEn ? 'Show flagged questions only' : 'عرض الأسئلة ذات الملاحظات فقط'}
              </label>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-start">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="p-3 font-bold">{isEn ? 'Question' : 'السؤال'}</th>
                    <th className="p-3 font-bold">{isEn ? 'Topic' : 'الموضوع'}</th>
                    <th className="p-3 font-bold">{isEn ? 'Attempts' : 'المحاولات'}</th>
                    <th className="p-3 font-bold">{isEn ? 'Accuracy' : 'دقة الإجابة'}</th>
                    <th className="p-3 font-bold">{isEn ? 'Skip Rate' : 'نسبة التخطي'}</th>
                    <th className="p-3 font-bold">{isEn ? 'Difficulty (Declared / Actual)' : 'الصعوبة (معلن / فعلي)'}</th>
                    <th className="p-3 font-bold">{isEn ? 'Quality Notes' : 'ملاحظات الجودة'}</th>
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
                          <span className="text-emerald-700 font-bold">{isEn ? 'Healthy' : 'سليم'}</span>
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
                <CardTitle className="text-lg font-cairo">
                  {isEn ? `Curriculum & Content Review (${curriculum.items?.length || 0})` : `مراجعة المناهج والمحتوى التعليمي (${curriculum.items?.length || 0})`}
                </CardTitle>
                <CardDescription>
                  {isEn
                    ? 'Approve lessons, textbooks, and exams or report scientific and pedagogical issues'
                    : 'اعتماد الدروس والكتب والامتحانات أو رصد الأخطاء العلمية والمنهجية والتربوية'}
                </CardDescription>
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
                          {isEn ? 'Latest decision:' : 'آخر قرار:'}{' '}
                          {item.latestReview.decision === 'approved'
                            ? isEn ? 'Approved' : 'معتمد'
                            : item.latestReview.decision === 'error_reported'
                              ? isEn ? 'Issue Reported' : 'خطأ مرصود'
                              : isEn ? 'Needs Revision' : 'بحاجة لتعديل'}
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
                      {isEn ? 'Review / Report Issue' : 'تقييم / رصد خطأ'}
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
                  <CardTitle className="text-base font-cairo">
                    {isEn ? `Review: ${reviewTarget.title}` : `مراجعة: ${reviewTarget.title}`}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSubmitReview} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {isEn ? 'Supervisor Decision' : 'القرار الإشرافي'}
                      </label>
                      <select
                        value={reviewDecision}
                        onChange={(e) => setReviewDecision(e.target.value as any)}
                        className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                      >
                        <option value="approved">{isEn ? 'Approve content' : 'اعتماد المحتوى'}</option>
                        <option value="needs_revision">{isEn ? 'Needs pedagogical revision' : 'بحاجة لتعديل تربوي'}</option>
                        <option value="error_reported">{isEn ? 'Report scientific / curriculum error' : 'رصد خطأ علمي / منهجي'}</option>
                      </select>
                    </div>
                    {reviewDecision === 'error_reported' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {isEn ? 'Error Category' : 'تصنيف الخطأ'}
                        </label>
                        <select
                          value={reviewErrorType}
                          onChange={(e) => setReviewErrorType(e.target.value)}
                          className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                        >
                          <option value="scientific">{isEn ? 'Scientific / Math error' : 'خطأ علمي / رياضي'}</option>
                          <option value="pedagogical">{isEn ? 'Pedagogical note' : 'ملاحظة تربوية / أسلوب عرض'}</option>
                          <option value="typo">{isEn ? 'Typo / Spelling' : 'خطأ مطبعي / إملائي'}</option>
                          <option value="grading_key">{isEn ? 'Answer key defect' : 'خلل في نموذج الإجابة'}</option>
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {isEn ? 'Notes & Guidance' : 'الملاحظات والتوجيهات'}
                      </label>
                      <textarea
                        rows={3}
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder={isEn ? 'Enter issue details or revision suggestions...' : 'أدخل تفاصيل الخطأ أو توصية التعديل...'}
                        className="w-full p-3 rounded-lg border border-slate-300 text-base sm:text-sm"
                        required={reviewDecision !== 'approved'}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button type="submit" disabled={submittingReview} className="flex-1 min-h-[44px]">
                        {submittingReview ? (isEn ? 'Saving...' : 'جاري الحفظ...') : (isEn ? 'Save Decision' : 'حفظ القرار')}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setReviewTarget(null)} className="min-h-[44px]">
                        {isEn ? 'Cancel' : 'إلغاء'}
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
                  {isEn ? `Issues & Notes Log (${curriculum.reviews?.length || 0})` : `سجل الأخطاء والملاحظات (${curriculum.reviews?.length || 0})`}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 max-h-96 overflow-y-auto">
                {(curriculum.reviews || []).length === 0 ? (
                  <p className="text-xs text-slate-500">{isEn ? 'No reviews recorded yet.' : 'لا توجد مراجعات مسجلة بعد.'}</p>
                ) : (
                  curriculum.reviews.map((r: any) => (
                    <div key={r.id} className="p-3 rounded-xl border border-slate-200 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{r.targetTitle}</span>
                        <span className={r.resolved ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                          {r.resolved ? (isEn ? 'Resolved' : 'معالج/معتمد') : (isEn ? 'Open' : 'مفتوح')}
                        </span>
                      </div>
                      {r.notes && <p className="text-slate-600">{r.notes}</p>}
                      {!r.resolved && (
                        <Button size="sm" variant="outline" onClick={() => handleResolveReview(r.id)} className="w-full mt-1 gap-1">
                          <Check className="w-3.5 h-3.5" />
                          {isEn ? 'Mark as Resolved' : 'تعليم كمعالج'}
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
                <CardTitle className="text-lg font-cairo">
                  {isEn ? `Teacher Performance in Scope (${teachers.length})` : `مراقبة أداء الأساتذة ضمن النطاق (${teachers.length})`}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {teachers.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-6">
                    {isEn ? 'No teachers assigned within your scope.' : 'لا يوجد أساتذة مسجلون ضمن نطاقك.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-start">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="p-3 font-bold">{isEn ? 'Teacher' : 'الأستاذ'}</th>
                          <th className="p-3 font-bold">{isEn ? 'Graded Papers' : 'الأوراق المصححة'}</th>
                          <th className="p-3 font-bold">{isEn ? 'Avg. Turnaround' : 'متوسط زمن التصحيح'}</th>
                          <th className="p-3 font-bold">{isEn ? 'Exams Created' : 'الامتحانات المنشأة'}</th>
                          <th className="p-3 font-bold">{isEn ? 'Advice Sent' : 'توصيات مرسلة'}</th>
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
                              {t.avgTurnaroundHours !== null
                                ? `${t.avgTurnaroundHours} ${isEn ? 'hrs' : 'ساعة'}`
                                : '—'}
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
                <CardTitle className="text-base font-cairo">
                  {isEn ? `Issued Recommendations (${recommendations.length})` : `التوصيات التربوية الصادرة (${recommendations.length})`}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {recommendations.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-4">
                    {isEn ? 'No recommendations issued yet.' : 'لم تصدر توصيات تربوية بعد.'}
                  </p>
                ) : (
                  recommendations.map((rec) => (
                    <div key={rec.id} className="p-3.5 rounded-xl border border-slate-200 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{rec.title}</span>
                        <span className="text-xs text-slate-500">
                          {isEn ? 'To' : 'إلى'} ({rec.targetType === 'teacher' ? (isEn ? 'Teacher' : 'أستاذ') : (isEn ? 'Student' : 'طالب')}): {rec.targetName}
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
                {isEn ? 'Send Recommendation' : 'إرسال توصية تربوية'}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSendRecommendation} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isEn ? 'Target Group' : 'الفئة المستهدفة'}
                  </label>
                  <select
                    value={recTargetType}
                    onChange={(e) => {
                      setRecTargetType(e.target.value as any);
                      setRecTargetId('');
                    }}
                    className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                  >
                    <option value="teacher">{isEn ? 'Subject Teacher' : 'أستاذ المادة'}</option>
                    <option value="student">{isEn ? 'Student in Scope' : 'طالب ضمن النطاق'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isEn ? 'Recipient' : 'المستلم'}
                  </label>
                  <select
                    value={recTargetId}
                    onChange={(e) => setRecTargetId(e.target.value)}
                    className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                    required
                  >
                    <option value="">{isEn ? 'Select recipient...' : 'اختر المستلم...'}</option>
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
                  label={isEn ? 'Title' : 'عنوان التوصية'}
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  placeholder={isEn ? 'e.g. Reinforcement plan for definite integrals' : 'مثال: خطة تقوية في التكامل المحدد'}
                  required
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isEn ? 'Message' : 'نص التوصية'}
                  </label>
                  <textarea
                    rows={4}
                    value={recMessage}
                    onChange={(e) => setRecMessage(e.target.value)}
                    className="w-full p-3 rounded-lg border border-slate-300 text-base sm:text-sm"
                    placeholder={isEn ? 'Details and recommended steps...' : 'التفاصيل والخطوات المقترحة...'}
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
                    {isEn ? 'Send copy notification to linked parent' : 'إرسال نسخة إشعار لولي الأمر المرتبط'}
                  </label>
                )}
                <Button type="submit" disabled={sendingRec} className="w-full min-h-[44px]">
                  {sendingRec
                    ? isEn ? 'Sending...' : 'جاري الإرسال...'
                    : isEn ? 'Send & Notify Recipient' : 'إرسال التوصية وإشعار المستلم'}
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
            <CardTitle className="text-lg font-cairo">
              {isEn ? 'Governance & Audit Trail' : 'سجل المراجعات والاعتمادات والحوكمة (Audit Trail)'}
            </CardTitle>
            <CardDescription>
              {isEn
                ? 'Records of grading, approvals, permission updates, and supervisory reviews'
                : 'توثيق كافة عمليات التصحيح والاعتماد وتعديل الصلاحيات والمراجعات الإشرافية'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(overview.auditLogs || []).length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                {isEn ? 'No audit logs yet.' : 'لا توجد سجلات تدقيق حالياً.'}
              </p>
            ) : (
              overview.auditLogs.map((log: any) => (
                <div key={log.id} className="p-3 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-slate-900">{log.action}</span>{' '}
                    <span className="text-slate-600">
                      • {isEn ? 'By:' : 'بواسطة:'} {log.actorName} ({log.actorRole})
                    </span>
                  </div>
                  <span className="text-slate-400 flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    {log.createdAt ? new Date(log.createdAt).toLocaleString(dateLocale) : '—'}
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
              <CardTitle className="text-base sm:text-lg font-cairo truncate pe-2">
                {inspectLoading
                  ? isEn ? 'Loading...' : 'جاري التحميل...'
                  : isEn
                    ? `Student Profile: ${inspectedStudent?.student?.fullName}`
                    : `ملف الطالب: ${inspectedStudent?.student?.fullName}`}
              </CardTitle>
              <button
                onClick={() => setInspectedStudent(null)}
                aria-label={isEn ? 'Close' : 'إغلاق'}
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
                      <p className="text-slate-500">{isEn ? 'School' : 'المدرسة'}</p>
                      <p className="font-bold mt-1">{inspectedStudent.student.schoolName || '—'}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50">
                      <p className="text-slate-500">{isEn ? 'Exams Taken' : 'عدد الامتحانات'}</p>
                      <p className="font-bold mt-1 tabular-nums">{inspectedStudent.attempts.length}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50">
                      <p className="text-slate-500">{isEn ? 'Recorded Mistakes' : 'الأخطاء المسجلة'}</p>
                      <p className="font-bold mt-1 tabular-nums">{inspectedStudent.mistakes.length}</p>
                    </div>
                  </div>
                  <div>
                    <p className="font-bold text-slate-800 mb-2">{isEn ? 'Mastery Topics:' : 'موضوعات الإتقان:'}</p>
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
