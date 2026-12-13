import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { examService } from '../../services/examService';
import { Exam, ExamQuestion, Question, Attempt, StudentAnswer } from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { formatSafeDateTime, parseSafeDate } from '../../lib/dateUtils';
import {
  ArrowRight,
  Loader2,
  Users,
  Activity,
  CheckCircle2,
  Sparkles,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Check,
  Image as ImageIcon,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

type MonitoredAttempt = Attempt & {
  studentCode?: string;
  studentGroupId?: string;
  studentBranch?: string;
  answers: StudentAnswer[];
  submissions: any[];
};

const MISTAKE_CATEGORIES = [
  { value: '', label: 'بدون تصنيف خطأ' },
  { value: 'Conceptual', label: 'خطأ مفاهيمي' },
  { value: 'Formula', label: 'نسيان أو خطأ قانون' },
  { value: 'Calculation', label: 'خطأ حسابي' },
  { value: 'Sign', label: 'خطأ إشارة' },
  { value: 'Algebra', label: 'خطأ جبري' },
  { value: 'Method selection', label: 'اختيار طريقة حل خاطئة' },
  { value: 'Misreading', label: 'قراءة منقوصة للسؤال' },
];

export function TeacherExamMonitor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [exam, setExam] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Array<{ examQuestion: ExamQuestion; question: Question }>>([]);
  const [attempts, setAttempts] = useState<MonitoredAttempt[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'live' | 'grading' | 'comparison'>('live');

  // Grading Drawer State
  const [selectedAttempt, setSelectedAttempt] = useState<MonitoredAttempt | null>(null);
  const [gradeInputs, setGradeInputs] = useState<Record<string, { earnedMarks: number; feedback: string; mistakeCategory: string }>>({});
  const [teacherNotes, setTeacherNotes] = useState('');
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [gradingError, setGradingError] = useState<string | null>(null);

  const loadData = async () => {
    if (!id) return;
    setIsLoading(true);
    try {
      const data = await examService.getExamLiveMonitor(id);
      setExam(data.exam);
      setQuestions(data.questions);
      setAttempts(data.attempts);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  const openGradingModal = (att: MonitoredAttempt) => {
    setSelectedAttempt(att);
    setGradingError(null);
    setTeacherNotes(att.teacherNotes || '');
    const init: Record<string, { earnedMarks: number; feedback: string; mistakeCategory: string }> = {};
    questions.forEach(({ examQuestion, question }) => {
      const ans = att.answers.find(a => a.questionId === question.id);
      init[question.id] = {
        earnedMarks: Number(ans?.earnedMarks ?? 0),
        feedback: ans?.teacherFeedback || '',
        mistakeCategory: ans?.mistakeCategory || '',
      };
    });
    setGradeInputs(init);
  };

  const handleRunAiSuggest = async () => {
    if (!selectedAttempt) return;
    setIsAiRunning(true);
    setGradingError(null);
    try {
      const res = await examService.requestAiGradingSuggestions(selectedAttempt.id);
      if (res.suggestions?.length) {
        setGradeInputs(prev => {
          const next = { ...prev };
          res.suggestions.forEach(s => {
            next[s.questionId] = {
              ...next[s.questionId],
              earnedMarks: s.suggestedMarks,
              feedback: s.feedback || next[s.questionId]?.feedback || '',
            };
          });
          return next;
        });
        await loadData();
      }
    } catch (err: any) {
      setGradingError(err?.message || 'تعذر تشغيل الاقتراح الآلي');
    } finally {
      setIsAiRunning(false);
    }
  };

  const handleApproveGrades = async () => {
    if (!selectedAttempt) return;
    setIsApproving(true);
    setGradingError(null);
    try {
      const payload = questions.map(({ examQuestion, question }) => {
        const g = gradeInputs[question.id] || { earnedMarks: 0, feedback: '', mistakeCategory: '' };
        return {
          questionId: question.id,
          earnedMarks: Number(g.earnedMarks || 0),
          maxMarks: Number(examQuestion.marks || question.defaultMarks || 10),
          teacherFeedback: g.feedback,
          mistakeCategory: g.mistakeCategory,
        };
      });
      await examService.approveExamGrades(selectedAttempt.id, payload, teacherNotes);
      setSelectedAttempt(null);
      await loadData();
    } catch (err: any) {
      setGradingError(err?.message || 'حدث خطأ أثناء اعتماد الدرجات');
    } finally {
      setIsApproving(false);
    }
  };

  const exportComparisonExcel = () => {
    const rows = submittedAttempts.map((a, idx) => ({
      'الترتيب': idx + 1,
      'اسم الطالب': a.studentName || a.studentId,
      'كود الطالب': a.studentCode || '-',
      'النموذج': a.variantCode || 'A',
      'الدرجة المستحقة': a.earnedMarks,
      'الدرجة الكلية': a.totalMarks,
      'النسبة المئوية': `${a.percentage}%`,
      'الحالة': a.passed ? 'ناجح' : 'راسب',
      'حالة التصحيح': a.gradingStatus || 'AUTO_GRADED',
      'تاريخ التسليم': formatSafeDateTime(a.submittedAt, 'ar-IQ', '-'),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'نتائج_الامتحان');
    XLSX.writeFile(wb, `exam_results_${exam?.id || 'report'}.xlsx`);
  };

  const exportComparisonCsv = () => {
    const headers = ['الترتيب', 'اسم الطالب', 'الكود', 'النموذج', 'الدرجة', 'الدرجة الكلية', 'النسبة %', 'النتيجة'];
    const lines = submittedAttempts.map((a, idx) => [
      idx + 1,
      `"${(a.studentName || a.studentId).replace(/"/g, '""')}"`,
      a.studentCode || '-',
      a.variantCode || 'A',
      a.earnedMarks,
      a.totalMarks,
      a.percentage,
      a.passed ? 'ناجح' : 'راسب',
    ].join(','));
    const csv = '\uFEFF' + [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exam_results_${exam?.id || 'report'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  if (!exam) {
    return <div className="text-center py-20 text-slate-500">الامتحان غير موجود</div>;
  }

  const activeAttempts = attempts.filter(a => a.status === 'in_progress');
  const submittedAttempts = attempts
    .filter(a => a.status === 'submitted')
    .sort((a, b) => (b.percentage || 0) - (a.percentage || 0));
  const pendingGrading = submittedAttempts.filter(
    a => a.gradingStatus === 'PENDING_TEACHER' || a.gradingStatus === 'PARTIALLY_GRADED'
  );

  const avgPercent = submittedAttempts.length > 0
    ? Math.round(submittedAttempts.reduce((s, a) => s + (a.percentage || 0), 0) / submittedAttempts.length)
    : 0;
  const passCount = submittedAttempts.filter(a => a.passed).length;

  const scoreBuckets = [
    { range: '0-49%', count: submittedAttempts.filter(a => a.percentage < 50).length },
    { range: '50-69%', count: submittedAttempts.filter(a => a.percentage >= 50 && a.percentage < 70).length },
    { range: '70-84%', count: submittedAttempts.filter(a => a.percentage >= 70 && a.percentage < 85).length },
    { range: '85-100%', count: submittedAttempts.filter(a => a.percentage >= 85).length },
  ];

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/admin/exams')} className="p-2 bg-white rounded-full border border-slate-200 hover:bg-slate-50">
            <ArrowRight className="w-5 h-5 text-slate-600" />
          </button>
          <div>
            <h1 className="text-2xl font-bold font-cairo text-slate-900">مراقبة وتصحيح: {exam.title}</h1>
            <p className="text-sm text-slate-500">{exam.questionCount} أسئلة • {exam.totalMarks} درجة • {exam.durationMinutes} دقيقة</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={loadData} className="gap-1.5">
            <RefreshCw className="w-4 h-4" /> تحديث مباشر
          </Button>
          <Button variant="outline" size="sm" onClick={exportComparisonCsv} className="gap-1.5">
            <Download className="w-4 h-4" /> CSV
          </Button>
          <Button variant="outline" size="sm" onClick={exportComparisonExcel} className="gap-1.5">
            <FileSpreadsheet className="w-4 h-4" /> Excel
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5">
            <Printer className="w-4 h-4" /> طباعة التقرير
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card><CardContent className="p-5 flex items-center gap-3">
          <Activity className="w-8 h-8 text-amber-500" />
          <div><p className="text-xs text-slate-500">قيد التقديم الآن</p><p className="text-2xl font-bold">{activeAttempts.length}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-3">
          <Users className="w-8 h-8 text-primary-600" />
          <div><p className="text-xs text-slate-500">إجمالي التسليمات</p><p className="text-2xl font-bold">{submittedAttempts.length}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-3">
          <Sparkles className="w-8 h-8 text-purple-600" />
          <div><p className="text-xs text-slate-500">بانتظار اعتماد الأستاذ</p><p className="text-2xl font-bold">{pendingGrading.length}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-3">
          <CheckCircle2 className="w-8 h-8 text-emerald-600" />
          <div><p className="text-xs text-slate-500">معدل الدرجات / النجاح</p><p className="text-2xl font-bold">{avgPercent}% ({passCount}/{submittedAttempts.length})</p></div>
        </CardContent></Card>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 print:hidden">
        {[
          { key: 'live', label: `المتابعة الحية (${activeAttempts.length})` },
          { key: 'grading', label: `تصحيح واعتماد الإجابات (${submittedAttempts.length})` },
          { key: 'comparison', label: 'المقارنة والتقارير' },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key as any)}
            className={`px-4 py-2.5 text-sm font-bold border-b-2 transition-colors ${
              activeTab === t.key ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'live' && (
        <Card>
          <CardHeader><CardTitle>الطلبة المتواجدون داخل الامتحان حالياً</CardTitle></CardHeader>
          <CardContent>
            {activeAttempts.length === 0 ? (
              <p className="text-center py-10 text-slate-500">لا يوجد طلبة يقدمون الامتحان في هذه اللحظة.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="p-3">الطالب</th>
                      <th className="p-3">النموذج</th>
                      <th className="p-3">وقت البدء</th>
                      <th className="p-3">آخر نشاط (Heartbeat)</th>
                      <th className="p-3">السؤال الحالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {activeAttempts.map(a => (
                      <tr key={a.id}>
                        <td className="p-3 font-bold">{a.studentName}</td>
                        <td className="p-3"><span className="px-2 py-0.5 bg-slate-100 rounded">{a.variantCode || 'A'}</span></td>
                        <td className="p-3 text-slate-600">{parseSafeDate(a.startedAt)?.toLocaleTimeString('ar-IQ') || '-'}</td>
                        <td className="p-3 text-emerald-700">{parseSafeDate(a.lastHeartbeatAt)?.toLocaleTimeString('ar-IQ') || '-'}</td>
                        <td className="p-3">سؤال {(a.currentQuestionIndex || 0) + 1} من {exam.questionCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'grading' && (
        <Card>
          <CardHeader><CardTitle>قائمة التسليمات وتصحيح الأسئلة المقالية والورقية</CardTitle></CardHeader>
          <CardContent>
            {submittedAttempts.length === 0 ? (
              <p className="text-center py-10 text-slate-500">لا توجد تسليمات بعد.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="p-3">الطالب</th>
                      <th className="p-3">النموذج</th>
                      <th className="p-3">الدرجة الحالية</th>
                      <th className="p-3">حالة التصحيح</th>
                      <th className="p-3">الإجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {submittedAttempts.map(a => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="p-3">
                          <div className="font-bold text-slate-800">{a.studentName}</div>
                          <div className="text-xs text-slate-500">{a.studentCode || a.studentId}</div>
                        </td>
                        <td className="p-3"><span className="px-2 py-0.5 bg-slate-100 rounded font-bold">{a.variantCode || 'A'}</span></td>
                        <td className="p-3 font-bold">{a.earnedMarks} / {a.totalMarks} ({a.percentage}%)</td>
                        <td className="p-3">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                            a.gradingStatus === 'PENDING_TEACHER'
                              ? 'bg-amber-100 text-amber-800'
                              : a.gradingStatus === 'PARTIALLY_GRADED'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {a.gradingStatus === 'PENDING_TEACHER'
                              ? 'بانتظار تصحيح الأستاذ'
                              : a.gradingStatus === 'PARTIALLY_GRADED'
                                ? 'مصحح جزئياً'
                                : 'معتمد نهائياً'}
                          </span>
                        </td>
                        <td className="p-3">
                          <Button size="sm" onClick={() => openGradingModal(a)}>
                            مراجعة واعتماد الدرجة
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
      )}

      {activeTab === 'comparison' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>توزيع درجات الطلبة</CardTitle></CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={scoreBuckets}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="range" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" name="عدد الطلبة" fill="#0284c7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>جدول المقارنة والترتيب التنافسي</CardTitle></CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="p-3">الترتيب</th>
                      <th className="p-3">الطالب</th>
                      <th className="p-3">الفرع</th>
                      <th className="p-3">الدرجة</th>
                      <th className="p-3">النسبة</th>
                      <th className="p-3">النتيجة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {submittedAttempts.map((a, idx) => (
                      <tr key={a.id}>
                        <td className="p-3 font-bold">#{idx + 1}</td>
                        <td className="p-3 font-bold text-slate-800">{a.studentName}</td>
                        <td className="p-3 text-slate-600">{a.studentBranch || '-'}</td>
                        <td className="p-3 font-bold">{a.earnedMarks} / {a.totalMarks}</td>
                        <td className="p-3 font-bold text-primary-700">{a.percentage}%</td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${a.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                            {a.passed ? 'ناجح' : 'يحتاج تقوية'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Teacher Grading Modal */}
      {selectedAttempt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 md:p-8 print:hidden" dir="rtl">
          <div className="max-w-4xl mx-auto bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div>
                <h2 className="font-bold text-lg text-slate-900">تصحيح واعتماد إجابات: {selectedAttempt.studentName}</h2>
                <p className="text-xs text-slate-500">المساعد الذكي يقترح الدرجات والملاحظات فقط، ولا تُعتمد أي درجة إلا بعد موافقتك.</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleRunAiSuggest} disabled={isAiRunning} className="gap-1.5 border-purple-200 text-purple-700 hover:bg-purple-50">
                  {isAiRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  تقييم استرشادي بالذكاء الاصطناعي
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setSelectedAttempt(null)}>إغلاق</Button>
              </div>
            </div>

            <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
              {gradingError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
                  <span>{gradingError}</span>
                  <button type="button" onClick={() => setGradingError(null)} className="underline">إغلاق</button>
                </div>
              )}
              {questions.map(({ examQuestion, question }, idx) => {
                const ans = selectedAttempt.answers.find(a => a.questionId === question.id);
                const sub = selectedAttempt.submissions.find(s => s.questionId === question.id);
                const maxM = Number(examQuestion.marks || question.defaultMarks || 10);
                const g = gradeInputs[question.id] || { earnedMarks: 0, feedback: '', mistakeCategory: '' };

                return (
                  <div key={question.id} className="p-4 rounded-xl border border-slate-200 space-y-3 bg-white">
                    <div className="flex items-start justify-between gap-3">
                      <div className="font-bold text-slate-900">
                        <span className="ml-2 text-primary-600">س{idx + 1}:</span>
                        <MathMarkdown content={question.questionText} />
                      </div>
                      <span className="shrink-0 text-xs px-2.5 py-1 bg-slate-100 rounded-lg font-bold">
                        العظمى: {maxM}
                      </span>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-sm space-y-2">
                      <p className="font-bold text-slate-700">إجابة الطالب:</p>
                      {ans?.selectedAnswer && <p>الاختيار: {Array.isArray(ans.selectedAnswer) ? ans.selectedAnswer.join('، ') : ans.selectedAnswer}</p>}
                      {ans?.textAnswer && <p className="whitespace-pre-wrap">{ans.textAnswer}</p>}
                      {ans?.matchingAnswer && <pre className="text-xs">{JSON.stringify(ans.matchingAnswer, null, 2)}</pre>}
                      {ans?.orderingAnswer && <p>الترتيب: {ans.orderingAnswer.join(' ← ')}</p>}

                      {/* Paper Solution Pages */}
                      {sub?.pages?.length > 0 && (
                        <div className="space-y-2 pt-2">
                          <p className="text-xs font-bold text-primary-700 flex items-center gap-1">
                            <ImageIcon className="w-4 h-4" /> أوراق الحل المرفوعة ({sub.pages.length}):
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {sub.pages.map((p: any, pIdx: number) => (
                              <a key={pIdx} href={p.originalUrl} target="_blank" rel="noreferrer" className="block border rounded-lg overflow-hidden">
                                <img src={p.originalUrl} alt={`صفحة ${pIdx + 1}`} className="w-full h-32 object-cover" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                      {!ans && !sub && <p className="text-slate-400 italic">لم يقدّم الطالب إجابة لهذا السؤال.</p>}
                    </div>

                    {ans?.aiFeedback && (
                      <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900">
                        <strong>اقتراح الذكاء الاصطناعي ({ans.aiSuggestedMarks}/{maxM}):</strong> {ans.aiFeedback}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                      <div>
                        <label className="text-xs font-bold text-slate-600 block mb-1">الدرجة المعتمدة (من {maxM})</label>
                        <Input
                          type="number"
                          value={String(g.earnedMarks)}
                          onChange={e =>
                            setGradeInputs(p => ({
                              ...p,
                              [question.id]: { ...p[question.id], earnedMarks: Math.min(maxM, Math.max(0, Number(e.target.value))) },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-600 block mb-1">تصنيف الخطأ (إن وُجد)</label>
                        <select
                          value={g.mistakeCategory}
                          onChange={e =>
                            setGradeInputs(p => ({
                              ...p,
                              [question.id]: { ...p[question.id], mistakeCategory: e.target.value },
                            }))
                          }
                          className="w-full h-10 px-2 rounded-lg border border-slate-200 bg-white text-sm"
                        >
                          {MISTAKE_CATEGORIES.map(c => (
                            <option key={c.value} value={c.value}>{c.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-600 block mb-1">ملاحظة الأستاذ العلمية</label>
                        <Input
                          value={g.feedback}
                          onChange={e =>
                            setGradeInputs(p => ({
                              ...p,
                              [question.id]: { ...p[question.id], feedback: e.target.value },
                            }))
                          }
                          placeholder="تعليق توجيهي للطالب..."
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">ملاحظات الأستاذ العامة على الامتحان</label>
                <textarea
                  value={teacherNotes}
                  onChange={e => setTeacherNotes(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 h-20"
                  placeholder="توصية عامة لمستوى الطالب..."
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
              <Button variant="outline" onClick={() => setSelectedAttempt(null)}>إلغاء</Button>
              <Button onClick={handleApproveGrades} disabled={isApproving} className="gap-2 bg-success-600 hover:bg-success-700">
                {isApproving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                اعتماد الدرجة النهائية وإبلاغ الطالب
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
