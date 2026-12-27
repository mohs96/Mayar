import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../../store/authStore';
import { submissionService } from '../../services/submissionService';
import { questionBankService } from '../../services/questionBankService';
import { examService } from '../../services/examService';
import { formatSafeDate } from '../../lib/dateUtils';
import { 
  StudentSubmission, 
  Question, 
  SubmissionStatus, 
  SubmissionPage 
} from '../../types';
import { 
  CheckCircle2, 
  Clock, 
  RotateCcw, 
  RotateCw, 
  Sliders, 
  Maximize2, 
  X, 
  Search, 
  Filter, 
  Bot, 
  AlertTriangle, 
  Send, 
  CheckSquare, 
  FileText, 
  User, 
  ChevronRight, 
  ChevronLeft,
  Loader2,
  Sparkles,
  BookOpen
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import 'katex/dist/katex.min.css';

export function TeacherGradingCenter() {
  const { user, isLoading: isAuthLoading } = useAuthStore();
  const [submissions, setSubmissions] = useState<StudentSubmission[]>([]);
  const [selectedSubmission, setSelectedSubmission] = useState<StudentSubmission | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<Question | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmittingGrade, setIsSubmittingGrade] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('WAITING_FOR_TEACHER');
  const [searchQuery, setSearchQuery] = useState('');

  // Paper viewer state
  const [selectedPageIndex, setSelectedPageIndex] = useState<number>(0);
  const [pageRotation, setPageRotation] = useState<number>(0);
  const [contrastBoost, setContrastBoost] = useState<boolean>(false);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);

  // Grading form state
  const [awardedGrade, setAwardedGrade] = useState<number>(20);
  const [maxGrade, setMaxGrade] = useState<number>(20);
  const [teacherFeedback, setTeacherFeedback] = useState<string>('');
  const [selectedMistakeTags, setSelectedMistakeTags] = useState<string[]>([]);
  const [stepDeductionNotes, setStepDeductionNotes] = useState<string>('');

  // Resubmission modal
  const [showResubmitModal, setShowResubmitModal] = useState(false);
  const [resubmitReason, setResubmitReason] = useState('');

  const commonMistakeOptions = [
    { id: 'Sign Error', label: 'خطأ إشارة (+ / -)' },
    { id: 'Formula Selection', label: 'تطبيق قانون خاطئ' },
    { id: 'Integration Constant', label: 'نسيان ثابت التكامل (+ C)' },
    { id: 'Algebraic Simplification', label: 'خطأ في التبسيط والتحليل الجبري' },
    { id: 'Derivative Rule', label: 'خطأ في قواعد الاشتقاق' },
    { id: 'Calculation', label: 'خطأ حسابي (ضرب/جمع/قسمة)' },
    { id: 'Conceptual Understanding', label: 'خلل مفاهيمي في فكرة المسألة' }
  ];

  const quickFeedbackTemplates = [
    'الخطوات الأولى صحيحة، لكن حدث خطأ في تطبيق القانون في الخطوة الثالثة.',
    'ممتاز، حل نموذجي متكامل ومرتب يستحق الدرجة الكاملة.',
    'انتبه جيداً لإشارة السالب عند فك الأقواس ونقل الحدود.',
    'تأكد من كتابة ثابت التكامل +C في الخطوة النهائية للحل.',
    'طريقة الحل صحيحة لكن يوجد خطأ بسيط في ناتج العملية الحسابية الأخيرة.'
  ];

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) {
      setIsLoading(false);
      return;
    }
    loadSubmissions();
  }, [statusFilter, user, isAuthLoading]);

  useEffect(() => {
    if (selectedSubmission) {
      loadQuestionDetails(selectedSubmission.questionId);
      setSelectedPageIndex(0);
      setPageRotation(selectedSubmission.pages?.[0]?.rotation || 0);
      setContrastBoost(selectedSubmission.pages?.[0]?.filter === 'contrast');
      setAwardedGrade(selectedSubmission.teacherGrade ?? selectedSubmission.aiAnalysis?.suggestedScore ?? 20);
      setMaxGrade(selectedSubmission.maxGrade || 20);
      setTeacherFeedback(selectedSubmission.teacherFeedback || selectedSubmission.aiAnalysis?.suggestedFeedback || '');
      setSelectedMistakeTags(selectedSubmission.mistakeTags || (selectedSubmission.aiAnalysis?.identifiedMistakeCategory && selectedSubmission.aiAnalysis?.identifiedMistakeCategory !== 'None' ? [selectedSubmission.aiAnalysis.identifiedMistakeCategory] : []));
    }
  }, [selectedSubmission]);

  async function loadSubmissions() {
    setIsLoading(true);
    try {
      const data = await submissionService.getSubmissionsForTeacher({
        status: statusFilter === 'ALL' ? undefined : (statusFilter as SubmissionStatus)
      });
      setSubmissions(data);
      if (data.length > 0 && !selectedSubmission) {
        setSelectedSubmission(data[0]);
      } else if (data.length === 0) {
        setSelectedSubmission(null);
      }
    } catch (err: any) {
      console.warn('Notice loading submissions for teacher:', err?.message || err);
    } finally {
      setIsLoading(false);
    }
  }

  async function loadQuestionDetails(questionId: string) {
    try {
      const q = await questionBankService.getQuestion(questionId);
      setCurrentQuestion(q);
    } catch (err) {
      console.error('Failed to load question details:', err);
    }
  }

  const handleApproveGrade = async () => {
    if (!selectedSubmission || !user) return;
    setIsSubmittingGrade(true);
    setActionFeedback(null);
    try {
      await submissionService.gradeSubmission({
        submissionId: selectedSubmission.id,
        teacherId: user.uid || user.id,
        teacherName: (user as any)?.displayName || (user as any)?.name || 'أستاذ المادة',
        grade: Number(awardedGrade),
        maxGrade: Number(maxGrade),
        feedback: teacherFeedback.trim() || 'تم تدقيق الحل واعتماد الدرجة.',
        mistakeTags: selectedMistakeTags,
        questionDetails: {
          topic: currentQuestion?.topic,
          chapterId: currentQuestion?.chapterId,
          lessonId: currentQuestion?.lessonId,
          questionText: currentQuestion?.questionText
        }
      });

      setActionFeedback({ type: 'success', text: 'تم اعتماد التصحيح بنجاح، وتحديث سجل الطالب.' });
      await loadSubmissions();
    } catch (err) {
      console.error('Failed to approve grade:', err);
      setActionFeedback({ type: 'error', text: 'حدث خطأ أثناء اعتماد التصحيح.' });
    } finally {
      setIsSubmittingGrade(false);
    }
  };

  const handleRequestResubmission = async () => {
    if (!selectedSubmission || !user || !resubmitReason.trim()) return;
    setIsSubmittingGrade(true);
    setActionFeedback(null);
    try {
      await submissionService.requestResubmission({
        submissionId: selectedSubmission.id,
        teacherId: user.uid || user.id,
        teacherName: (user as any)?.displayName || (user as any)?.name || 'أستاذ المادة',
        reason: resubmitReason.trim()
      });

      setShowResubmitModal(false);
      setResubmitReason('');
      setActionFeedback({ type: 'success', text: 'تم طلب إعادة الحل من الطالب مع إرسال التوجيهات.' });
      await loadSubmissions();
    } catch (err) {
      console.error('Failed to request resubmission:', err);
      setActionFeedback({ type: 'error', text: 'حدث خطأ أثناء طلب إعادة الحل.' });
    } finally {
      setIsSubmittingGrade(false);
    }
  };

  const toggleMistakeTag = (tag: string) => {
    setSelectedMistakeTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const currentPage = selectedSubmission?.pages?.[selectedPageIndex];

  const filteredSubmissions = submissions.filter(s => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return (
      (s.studentName && s.studentName.toLowerCase().includes(query)) ||
      (s.id && s.id.toLowerCase().includes(query)) ||
      (s.questionId && s.questionId.toLowerCase().includes(query))
    );
  });

  return (
    <div className="space-y-6 pb-10 min-w-0">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-extrabold font-cairo text-slate-900 flex items-center gap-2.5">
            <CheckSquare className="w-7 h-7 sm:w-8 sm:h-8 text-primary-600 shrink-0" />
            <span>مركز تصحيح الحلول الرياضية</span>
          </h1>
          <p className="text-slate-600 text-xs sm:text-sm mt-1">
            تصحيح أوراق حلول الطلاب اليدوية، تقييم الخطوات الرياضية، واعتماد الدرجات مع التغذية الراجعة.
          </p>
        </div>

        {/* Status Filter Tabs */}
        <div className="w-full md:w-auto max-w-full min-w-0 flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold overflow-x-auto no-scrollbar">
          <button
            onClick={() => setStatusFilter('WAITING_FOR_TEACHER')}
            className={cn(
              "min-h-[40px] px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0",
              statusFilter === 'WAITING_FOR_TEACHER' ? "bg-white text-primary-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Clock className="w-3.5 h-3.5 text-amber-500" />
            بانتظار التصحيح
          </button>
          <button
            onClick={() => setStatusFilter('GRADED')}
            className={cn(
              "min-h-[40px] px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0",
              statusFilter === 'GRADED' ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            تم التصحيح
          </button>
          <button
            onClick={() => setStatusFilter('RESUBMISSION_REQUIRED')}
            className={cn(
              "min-h-[40px] px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0",
              statusFilter === 'RESUBMISSION_REQUIRED' ? "bg-white text-orange-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <RotateCcw className="w-3.5 h-3.5 text-orange-500" />
            مطلوب إعادة الحل
          </button>
          <button
            onClick={() => setStatusFilter('ALL')}
            className={cn(
              "min-h-[40px] px-3 py-2 rounded-lg transition-all whitespace-nowrap shrink-0",
              statusFilter === 'ALL' ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            الكل
          </button>
        </div>
      </div>

      {actionFeedback && (
        <div
          className={cn(
            'p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2',
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          )}
        >
          <span>{actionFeedback.text}</span>
          <button type="button" onClick={() => setActionFeedback(null)} className="underline">
            إغلاق
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-24">
          <Loader2 className="w-10 h-10 animate-spin text-primary-600" />
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <Card className="text-center py-20 border-slate-200">
          <CardContent className="space-y-4">
            <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold font-cairo text-slate-800">
              لا توجد أوراق حلول في هذا التصنيف حالياً
            </h3>
            <p className="text-slate-500 text-sm max-w-md mx-auto">
              عند قيام الطلاب بحل المسائل الرياضية ورفع صور أوراق الإجابة، ستظهر هنا مباشرة للتصحيح اليدوي.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Submissions List Queue (Left / Col 3) */}
          <div className="lg:col-span-3 space-y-3">
            <div className="text-xs font-bold text-slate-500 flex items-center justify-between px-1">
              <span>أوراق الحلول المرفوعة ({filteredSubmissions.length})</span>
            </div>

            <div className="space-y-2 max-h-[42vh] lg:max-h-[75vh] overflow-y-auto pr-1">
              {filteredSubmissions.map((sub) => {
                const isSelected = selectedSubmission?.id === sub.id;
                return (
                  <div
                    key={sub.id}
                    onClick={() => setSelectedSubmission(sub)}
                    className={cn(
                      "p-3.5 rounded-xl border-2 cursor-pointer transition-all text-right",
                      isSelected 
                        ? "border-primary-600 bg-primary-50/40 shadow-sm" 
                        : "border-slate-200 bg-white hover:border-slate-300"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="font-bold text-sm text-slate-900 truncate">
                        {sub.studentName || 'طالب مِعيار'}
                      </span>
                      <span className={cn(
                        "text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0",
                        sub.status === 'WAITING_FOR_TEACHER' && "bg-amber-100 text-amber-800",
                        sub.status === 'GRADED' && "bg-emerald-100 text-emerald-800",
                        sub.status === 'RESUBMISSION_REQUIRED' && "bg-orange-100 text-orange-800",
                        sub.status === 'AI_ANALYZED' && "bg-blue-100 text-blue-800"
                      )}>
                        {sub.status === 'WAITING_FOR_TEACHER' ? 'بانتظار التدقيق' :
                         sub.status === 'GRADED' ? `${sub.teacherGrade}/${sub.maxGrade || 20}` :
                         sub.status === 'RESUBMISSION_REQUIRED' ? 'طلب إعادة' : 'تحليل آلي'}
                      </span>
                    </div>

                    <div className="text-xs text-slate-500 flex items-center justify-between">
                      <span>{sub.pages?.length || 0} صفحة حل</span>
                      <span className="text-[11px] text-slate-400">
                        {formatSafeDate(sub.submittedAt, 'ar-IQ', '-')}
                      </span>
                    </div>

                    {sub.aiAnalysis?.suggestedScore !== undefined && sub.status !== 'GRADED' && (
                      <div className="mt-2 text-[11px] bg-blue-50 text-blue-700 px-2 py-1 rounded flex items-center gap-1 font-medium">
                        <Bot className="w-3 h-3 text-blue-600" />
                        اقتراح ذكي: {sub.aiAnalysis.suggestedScore} / {sub.maxGrade || 20}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Main Inspection Split (Center & Right / Col 9) */}
          <div className="lg:col-span-9 grid grid-cols-1 xl:grid-cols-12 gap-6">
            
            {/* Left: Student Paper Solution Viewer (Col 6) */}
            <div className="xl:col-span-6 space-y-4">
              <Card className="border-slate-200 overflow-hidden shadow-sm">
                {/* Paper Controls Bar */}
                <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-1">
                    {selectedSubmission?.pages?.map((p, idx) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setSelectedPageIndex(idx);
                          setPageRotation(p.rotation || 0);
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded font-bold transition-colors",
                          selectedPageIndex === idx ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-200"
                        )}
                      >
                        صفحة {idx + 1}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setPageRotation(r => (r + 90) % 360)}
                      className="px-2 py-1 bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700 flex items-center gap-1"
                      title="تدوير 90 درجة"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      تدوير
                    </button>
                    <button
                      onClick={() => setContrastBoost(b => !b)}
                      className={cn(
                        "px-2 py-1 rounded border flex items-center gap-1 transition-colors",
                        contrastBoost ? "bg-amber-100 border-amber-300 text-amber-800 font-bold" : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                      )}
                      title="توضيح خط القلم الرصاص"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      وضوح الخط
                    </button>
                    <button
                      onClick={() => setIsFullScreen(true)}
                      className="p-1 bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
                      title="تكبير ملء الشاشة"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Paper Image Canvas */}
                <div className="relative bg-slate-900 min-h-[500px] flex items-center justify-center p-4 overflow-hidden">
                  {currentPage ? (
                    <img 
                      src={currentPage.originalUrl}
                      alt={`ورقة حل الطالب ${selectedSubmission?.studentName}`}
                      referrerPolicy="no-referrer"
                      className={cn(
                        "max-h-[600px] max-w-full object-contain rounded transition-all duration-200",
                        contrastBoost && "contrast-150 brightness-95 grayscale"
                      )}
                      style={{ transform: `rotate(${pageRotation}deg)` }}
                    />
                  ) : (
                    <div className="text-slate-400 text-sm">لم يتم رفع صفحات حل</div>
                  )}
                </div>
              </Card>

              {/* AI Vision Preliminary Diagnosis Card */}
              {selectedSubmission?.aiAnalysis && (
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-blue-900">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      تحليل الذكاء الاصطناعي البصري (استشاري للأستاذ)
                    </div>
                    <span className="text-[11px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">
                      المقترح: {selectedSubmission.aiAnalysis.suggestedScore} / {selectedSubmission.maxGrade || 20}
                    </span>
                  </div>

                  {!selectedSubmission.aiAnalysis.isLegible ? (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg flex items-center gap-2 font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                      {selectedSubmission.aiAnalysis.legibilityMessage || 'تحذير: خط اليد غير واضح بدرجة كافية للتحليل الدقيق.'}
                    </div>
                  ) : (
                    <>
                      {selectedSubmission.aiAnalysis.legibilityConfidence !== undefined && selectedSubmission.aiAnalysis.legibilityConfidence < 0.65 && (
                        <div className="p-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg flex items-center gap-2 font-bold text-[11px]">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                          تنبيه: نسبة ثقة التحليل الآلي منخفضة ({Math.round((selectedSubmission.aiAnalysis.legibilityConfidence || 0) * 100)}%) - التحليل استرشادي ويتطلب تدقيق الأستاذ اليدوي.
                        </div>
                      )}
                      {selectedSubmission.aiAnalysis.suggestedFeedback && (
                        <p className="text-slate-700 bg-white/70 p-2.5 rounded-lg border border-blue-100 leading-relaxed">
                          {selectedSubmission.aiAnalysis.suggestedFeedback}
                        </p>
                      )}

                      {selectedSubmission.aiAnalysis.detectedSteps && selectedSubmission.aiAnalysis.detectedSteps.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="font-bold text-slate-700 block">الخطوات المرصودة في الورقة:</span>
                          <div className="space-y-1">
                            {selectedSubmission.aiAnalysis.detectedSteps.map((step, idx) => (
                              <div key={idx} className="flex items-center gap-2 bg-white/80 px-2 py-1 rounded text-slate-800 border border-blue-50">
                                <span className={cn(
                                  "w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0",
                                  step.isCorrect ? "bg-emerald-500" : "bg-red-500"
                                )}>
                                  {idx + 1}
                                </span>
                                <span className="flex-1 truncate">{step.description}</span>
                                {step.mistakeType && (
                                  <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded font-bold shrink-0">
                                    {step.mistakeType}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Right: Question Rubric & Teacher Grading Form (Col 6) */}
            <div className="xl:col-span-6 space-y-4">
              
              {/* Question Context & Official Model Solution */}
              <Card className="border-slate-200">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-700">السؤال المعتمد</span>
                    <span>{currentQuestion?.topic || 'عام'} • {currentQuestion?.isMinisterial ? `وزاري ${currentQuestion.sourceYear}` : 'تدريبي'}</span>
                  </div>

                  <div className="prose prose-sm max-w-none rtl text-slate-800 max-h-40 overflow-y-auto">
                    <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                      {currentQuestion?.questionText || 'جاري تحميل نص السؤال...'}
                    </ReactMarkdown>
                  </div>

                  {currentQuestion?.solution && (
                    <details className="mt-2 pt-2 border-t border-slate-100 text-xs">
                      <summary className="font-bold text-primary-700 cursor-pointer hover:underline">
                        عرض الحل النموذجي وسلم التنقيط المعتمد
                      </summary>
                      <div className="mt-2 p-3 bg-slate-50 rounded-lg text-slate-800 border border-slate-200 max-h-48 overflow-y-auto prose prose-xs rtl">
                        <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                          {currentQuestion.solution}
                        </ReactMarkdown>
                      </div>
                    </details>
                  )}
                </CardContent>
              </Card>

              {/* Authoritative Teacher Grading Form */}
              <Card className="border-primary-200 shadow-sm bg-white">
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="font-bold text-slate-900 font-cairo flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-primary-600" />
                      استمارة تصحيح الأستاذ
                    </h3>
                    <span className="text-xs font-bold text-slate-500">
                      الطالب: {selectedSubmission?.studentName || 'طالب مِعيار'}
                    </span>
                  </div>

                  {/* Marks Input */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        الدرجة المستحقة:
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          max={maxGrade}
                          value={awardedGrade}
                          onChange={(e) => setAwardedGrade(Number(e.target.value))}
                          className="w-full text-center text-xl font-black font-cairo px-3 py-2 border-2 border-primary-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 bg-primary-50/30 text-primary-950"
                        />
                        <span className="text-slate-500 text-sm font-bold">من {maxGrade}</span>
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        الدرجة الكاملة للسؤال:
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={maxGrade}
                        onChange={(e) => setMaxGrade(Number(e.target.value))}
                        className="w-full text-center text-base font-bold px-3 py-2 border border-slate-300 rounded-xl focus:outline-none text-slate-700"
                      />
                    </div>
                  </div>

                  {/* Mistake Category Tags */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      تصنيف الأخطاء (إن وجدت):
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {commonMistakeOptions.map((opt) => {
                        const isSelected = selectedMistakeTags.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => toggleMistakeTag(opt.id)}
                            className={cn(
                              "text-xs px-2.5 py-1 rounded-lg font-bold border transition-all",
                              isSelected 
                                ? "bg-red-500 border-red-600 text-white shadow-sm" 
                                : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Feedback Textarea & Templates */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700 block">
                      ملاحظات وتوجيهات الأستاذ للطالب:
                    </label>
                    <textarea
                      rows={3}
                      value={teacherFeedback}
                      onChange={(e) => setTeacherFeedback(e.target.value)}
                      placeholder="اكتب ملاحظة توجيهية دقيقة للطالب حول خطوات الحل..."
                      className="w-full p-3 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />

                    {/* Quick template chips */}
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-500">قوالب سريعة:</span>
                      <div className="flex flex-wrap gap-1">
                        {quickFeedbackTemplates.map((tmpl, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setTeacherFeedback(tmpl)}
                            className="text-[10px] bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-0.5 rounded truncate max-w-[240px]"
                            title={tmpl}
                          >
                            {tmpl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-2 flex items-center gap-3">
                    <Button
                      onClick={handleApproveGrade}
                      disabled={isSubmittingGrade}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 flex items-center justify-center gap-2 shadow-sm"
                    >
                      {isSubmittingGrade ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      اعتماد التصحيح
                    </Button>

                    <Button
                      variant="outline"
                      onClick={() => setShowResubmitModal(true)}
                      disabled={isSubmittingGrade}
                      className="border-orange-300 text-orange-700 hover:bg-orange-50 font-bold text-xs"
                    >
                      <RotateCcw className="w-4 h-4 ml-1" />
                      طلب إعادة الحل
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* Resubmit Modal */}
      {showResubmitModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <Card className="w-full max-w-md bg-white rounded-2xl shadow-xl">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 font-cairo flex items-center gap-2 text-base">
                  <RotateCcw className="w-5 h-5 text-orange-600" />
                  طلب إعادة حل السؤال من الطالب
                </h3>
                <button onClick={() => setShowResubmitModal(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-slate-600">
                سيتم إرجاع ورقة الحل للطالب بحالة "مطلوب إعادة الحل" وإتاحة زر رفع ورقة جديدة له مع إظهار السبب المحدد.
              </p>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  سبب الإعادة والتوجيه للطالب:
                </label>
                <textarea
                  rows={3}
                  value={resubmitReason}
                  onChange={(e) => setResubmitReason(e.target.value)}
                  placeholder="مثال: الصورة ملتقطة بزاوية غير واضحة ويصعب قراءة الخطوة الثانية، يرجى إعادة التصوير بوضوح عمودياً..."
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="flex items-center gap-2 justify-end pt-2">
                <Button variant="outline" onClick={() => setShowResubmitModal(false)} className="text-xs">
                  إلغاء
                </Button>
                <Button 
                  onClick={handleRequestResubmission}
                  disabled={isSubmittingGrade || !resubmitReason.trim()}
                  className="bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs"
                >
                  {isSubmittingGrade ? <Loader2 className="w-4 h-4 animate-spin ml-1" /> : <Send className="w-4 h-4 ml-1" />}
                  إرسال طلب الإعادة للطالب
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Fullscreen Viewer Modal */}
      {isFullScreen && currentPage && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-5xl flex items-center justify-between text-white mb-3">
            <span className="font-bold text-sm">
              ورقة حل: {selectedSubmission?.studentName} — صفحة {selectedPageIndex + 1}
            </span>
            <button onClick={() => setIsFullScreen(false)} className="p-2 hover:bg-white/20 rounded-full">
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="max-w-5xl max-h-[85vh] flex items-center justify-center overflow-auto">
            <img 
              src={currentPage.originalUrl}
              alt="ورقة الحل ملء الشاشة"
              referrerPolicy="no-referrer"
              className={cn(
                "max-h-[80vh] max-w-full object-contain rounded-lg shadow-2xl",
                contrastBoost && "contrast-150 brightness-95 grayscale"
              )}
              style={{ transform: `rotate(${pageRotation}deg)` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
