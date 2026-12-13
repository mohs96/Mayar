import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { mistakeService } from '../../services/mistakeService';
import { aiLearningService } from '../../services/aiLearningService';
import { Question, StudentMistakeRecord, StudentSubmission, SubmissionPage } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { submissionService } from '../../services/submissionService';
import { SolutionPaperUploader } from '../../components/ui/SolutionPaperUploader';
import { 
  Loader2, 
  ArrowRight, 
  Lightbulb, 
  CheckCircle, 
  XCircle, 
  FileText, 
  Sparkles, 
  Bot, 
  AlertTriangle, 
  Send,
  BookOpen,
  ChevronRight,
  Camera,
  CheckCircle2,
  Clock,
  RotateCcw
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Card, CardContent } from '../../components/ui/Card';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { normalizeMathMarkdown } from '../../lib/mathFormatting';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';

export function QuestionView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  
  const [question, setQuestion] = useState<Question | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  
  // Interaction states
  const [selectedAnswer, setSelectedAnswer] = useState<string>('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [showSolution, setShowSolution] = useState(false);
  const [startTime, setStartTime] = useState<number>(Date.now());
  
  // In-Question AI & Socratic States
  const [hintTier, setHintTier] = useState<number>(0); // 0: None, 1: Basic hint, 2: Stronger hint
  const [tierHintContent, setTierHintContent] = useState<{ hintText: string; exploratoryQuestion: string } | null>(null);
  const [isHintLoading, setIsHintLoading] = useState(false);
  
  // Mistake Diagnosis
  const [mistakeRecord, setMistakeRecord] = useState<StudentMistakeRecord | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState(false);

  // Paper Solution Submission State
  const [solutionPages, setSolutionPages] = useState<SubmissionPage[]>([]);
  const [submission, setSubmission] = useState<StudentSubmission | null>(null);
  const [isSubmittingPaper, setIsSubmittingPaper] = useState(false);
  const [paperFeedback, setPaperFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Socratic Dialog
  const [isSocraticActive, setIsSocraticActive] = useState(false);
  const [socraticMessages, setSocraticMessages] = useState<Array<{ role: 'ai' | 'user'; text: string }>>([]);
  const [socraticInput, setSocraticInput] = useState('');
  const [isSocraticLoading, setIsSocraticLoading] = useState(false);

  useEffect(() => {
    async function load() {
      if (!id) return;
      try {
        const data = await questionBankService.getQuestion(id);
        setQuestion(data);
        setStartTime(Date.now());

        if (user) {
          const uid = user.uid || user.id;
          const existingSub = await submissionService.getStudentQuestionSubmission(uid, id);
          if (existingSub) {
            setSubmission(existingSub);
            setSolutionPages(existingSub.pages || []);
          }
        }
      } catch (error) {
        console.error(error);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [id, user]);

  const handlePaperSubmit = async () => {
    if (!question || !user || !id) return;
    const uid = user.uid || user.id;
    setPaperFeedback(null);
    if (solutionPages.length === 0) {
      setPaperFeedback({
        type: 'error',
        text: 'يرجى رفع صورة واحدة على الأقل لخطوات حل السؤال قبل الإرسال.',
      });
      return;
    }

    setIsSubmittingPaper(true);
    try {
      const sub = await submissionService.submitSolution({
        studentId: uid,
        studentName: (user as any)?.displayName || (user as any)?.name || 'طالب مِعيار',
        questionId: id,
        pages: solutionPages,
        maxGrade: 20,
        questionText: question.questionText,
        topic: question.topic,
        submissionId: submission?.id
      });
      setSubmission(sub);
      setPaperFeedback({
        type: 'success',
        text: 'تم إرسال ورقة الحل بنجاح إلى مركز تصحيح الأستاذ.',
      });
    } catch (err) {
      console.error('Failed to submit paper solution:', err);
      setPaperFeedback({
        type: 'error',
        text: 'حدث خطأ أثناء إرسال ورقة الحل. يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setIsSubmittingPaper(false);
    }
  };

  const handleToggleSolution = async () => {
    if (!question || !id) return;
    if (showSolution) {
      setShowSolution(false);
      return;
    }
    if (question.solution === undefined && question.correctAnswer === undefined) {
      try {
        const revealed = await questionBankService.revealSolution(id);
        setQuestion((prev) =>
          prev
            ? {
                ...prev,
                correctAnswer: revealed.correctAnswer,
                acceptedAnswers: revealed.acceptedAnswers,
                solution: revealed.solution,
                explanation: revealed.explanation,
              }
            : prev
        );
      } catch (err) {
        console.error('Failed to reveal solution:', err);
        return;
      }
    }
    setShowSolution(true);
  };

  const handleSubmit = async () => {
    if (!question || !user || !id) return;

    try {
      const elapsedSeconds = Math.round((Date.now() - startTime) / 1000);
      const checkRes = await questionBankService.checkAnswer(id, {
        userAnswer: selectedAnswer,
        timeSpent: elapsedSeconds,
      });

      const updatedQuestion: Question = {
        ...question,
        correctAnswer: checkRes.correctAnswer,
        acceptedAnswers: checkRes.acceptedAnswers,
        solution: checkRes.solution,
        explanation: checkRes.explanation,
      };
      setQuestion(updatedQuestion);
      setIsCorrect(checkRes.isCorrect);
      setIsSubmitted(true);

      const uid = user.uid || user.id;
      if (checkRes.isCorrect) {
        await mistakeService.resolveMistake(uid, id);
      } else {
        setIsDiagnosing(true);
        try {
          const rec = await mistakeService.recordMistake(uid, updatedQuestion, selectedAnswer);
          setMistakeRecord(rec);
        } catch (e) {
          console.error('Mistake record error:', e);
        } finally {
          setIsDiagnosing(false);
        }
      }
    } catch (error) {
      console.error('Failed to check answer on server:', error);
    }
  };

  const handleRequestHint = async (targetTier: 1 | 2) => {
    if (!question) return;
    setIsHintLoading(true);
    setHintTier(targetTier);
    try {
      const res = await aiLearningService.getProgressiveHint({
        questionText: question.questionText,
        topic: question.topic,
        hintLevel: targetTier,
        isSocratic: isSocraticActive
      });
      setTierHintContent(res);
    } catch (e) {
      console.error(e);
    } finally {
      setIsHintLoading(false);
    }
  };

  const handleStartSocratic = async () => {
    if (!question) return;
    setIsSocraticActive(true);
    if (socraticMessages.length === 0) {
      setIsSocraticLoading(true);
      try {
        const res = await aiLearningService.getProgressiveHint({
          questionText: question.questionText,
          topic: question.topic,
          hintLevel: 1,
          isSocratic: true
        });
        setSocraticMessages([
          { role: 'ai', text: `مرحباً بك! أنا هنا لأرشدك لحل هذا السؤال خطوة بخطوة دون أن أعطيك الحل مباشرة.\n\n**سؤالي لك لتفكر فيه أولاً:** ${res.exploratoryQuestion}` }
        ]);
      } catch (e) {
        setSocraticMessages([
          { role: 'ai', text: 'مرحباً! دعنا نبدأ خطوة بخطوة: ما هي المعطيات الواضحة في السؤال؟' }
        ]);
      } finally {
        setIsSocraticLoading(false);
      }
    }
  };

  const handleSendSocraticMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!socraticInput.trim() || !question) return;
    
    const userText = socraticInput.trim();
    const updatedMessages = [...socraticMessages, { role: 'user' as const, text: userText }];
    setSocraticMessages(updatedMessages);
    setSocraticInput('');
    setIsSocraticLoading(true);

    try {
      const res = await aiLearningService.getProgressiveHint({
        questionText: question.questionText,
        topic: question.topic,
        hintLevel: 2,
        isSocratic: true,
        previousDiscussion: updatedMessages
      });
      setSocraticMessages([
        ...updatedMessages,
        { role: 'ai', text: `${res.hintText}\n\n**والآن:** ${res.exploratoryQuestion}` }
      ]);
    } catch (err) {
      setSocraticMessages([
        ...updatedMessages,
        { role: 'ai', text: 'أحسنت في هذه المحاولة، تذكر أن تركز على تطبيق القانون الأساسي. ما هي الخطوة الرياضية التالية؟' }
      ]);
    } finally {
      setIsSocraticLoading(false);
    }
  };

  const getCategoryBadgeColor = (cat?: string) => {
    switch (cat) {
      case 'Sign': return 'bg-amber-100 text-amber-800 border-amber-300';
      case 'Formula': return 'bg-purple-100 text-purple-800 border-purple-300';
      case 'Calculation': return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'Algebra': return 'bg-emerald-100 text-emerald-800 border-emerald-300';
      case 'Misreading': return 'bg-rose-100 text-rose-800 border-rose-300';
      default: return 'bg-red-100 text-red-800 border-red-300';
    }
  };

  const getCategoryArabicName = (cat?: string) => {
    switch (cat) {
      case 'Sign': return 'خطأ إشارة سالب/موجب';
      case 'Formula': return 'خطأ في صيغة القانون';
      case 'Calculation': return 'خطأ حسابي';
      case 'Algebra': return 'خطأ في التحليل الجبري';
      case 'Method selection': return 'اختيار طريقة غير مناسبة';
      case 'Misreading': return 'قراءة غير دقيقة للسؤال';
      default: return 'خطأ مفاهيمي';
    }
  };

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  if (!question) return <div className="text-center py-20">السؤال غير موجود</div>;

  return (
    <div className="space-y-6 sm:space-y-8 max-w-4xl mx-auto pb-20 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={() => navigate(-1)} className="min-h-[40px] inline-flex items-center gap-2 text-sm text-slate-500 hover:text-primary-600 transition-colors">
          <ArrowRight className="w-4 h-4" />
          العودة
        </button>
        <div className="flex items-center gap-2">
          <Button 
            variant={isSocraticActive ? "primary" : "outline"} 
            size="sm"
            onClick={() => isSocraticActive ? setIsSocraticActive(false) : handleStartSocratic()}
            className="min-h-[40px] gap-2 text-xs"
          >
            <Bot className="w-4 h-4 shrink-0" />
            {isSocraticActive ? 'إغلاق النمط السقراطي' : 'علمني بدون أن تعطيني الحل (سقراطي)'}
          </Button>
        </div>
      </div>

      <Card className="border-slate-200">
        <CardContent className="p-4 sm:p-6 md:p-8">
          <div className="flex items-center gap-3 mb-6 flex-wrap">
             {question.isMinisterial && (
                <span className="text-xs font-bold px-3 py-1 rounded-full bg-warning-100 text-warning-700">
                  وزاري {question.sourceYear} {question.sourceRound ? `(${question.sourceRound})` : ''}
                </span>
             )}
             <span className="text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-600">
               {question.topic || 'عام'}
             </span>
             {question.difficulty && (
               <span className={cn(
                 "text-xs font-medium px-3 py-1 rounded-full",
                 question.difficulty === 'easy' ? 'bg-green-100 text-green-700' :
                 question.difficulty === 'hard' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'
               )}>
                 {question.difficulty === 'easy' ? 'مستوى سهل' : question.difficulty === 'hard' ? 'مستوى متقدم' : 'مستوى متوسط'}
               </span>
             )}
          </div>

          <div className="prose prose-slate prose-lg max-w-none rtl prose-headings:font-cairo">
            <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>
              {normalizeMathMarkdown(question.questionText)}
            </ReactMarkdown>
          </div>

          {/* Options for MCQ */}
          {question.questionType === 'multiple_choice' && question.options && (
            <div className="mt-8 space-y-3">
              {question.options.map((opt, idx) => {
                const isSelected = selectedAnswer === opt;
                let optionClass = "border-slate-200 hover:border-primary-300 hover:bg-slate-50";
                
                if (isSubmitted) {
                  const isThisCorrect = opt === question.correctAnswer;
                  if (isThisCorrect) optionClass = "border-success-500 bg-success-50 text-success-900";
                  else if (isSelected && !isThisCorrect) optionClass = "border-danger-500 bg-danger-50 text-danger-900";
                  else optionClass = "border-slate-200 opacity-50";
                } else if (isSelected) {
                  optionClass = "border-primary-500 bg-primary-50 text-primary-900 ring-1 ring-primary-500";
                }

                return (
                  <div 
                    key={idx}
                    onClick={() => !isSubmitted && setSelectedAnswer(opt)}
                    className={cn(
                      "p-4 rounded-xl border-2 transition-all cursor-pointer flex items-center gap-3",
                      optionClass
                    )}
                  >
                    <div className={cn(
                      "w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0",
                      isSelected ? "border-primary-500" : "border-slate-300",
                      isSubmitted && opt === question.correctAnswer && "border-success-500 bg-success-500 text-white",
                      isSubmitted && isSelected && opt !== question.correctAnswer && "border-danger-500 bg-danger-500 text-white"
                    )}>
                      {isSubmitted && opt === question.correctAnswer && <CheckCircle className="w-4 h-4" />}
                      {isSubmitted && isSelected && opt !== question.correctAnswer && <XCircle className="w-4 h-4" />}
                      {!isSubmitted && isSelected && <div className="w-2.5 h-2.5 bg-primary-500 rounded-full" />}
                    </div>
                    <div className="prose prose-sm max-w-none rtl">
                       <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{normalizeMathMarkdown(opt)}</ReactMarkdown>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Non-MCQ Input */}
          {(question.questionType === 'numerical' || question.questionType === 'fill_blank') && (
            <div className="mt-8">
              <Input 
                label="إجابتك:"
                value={selectedAnswer}
                onChange={(e) => setSelectedAnswer(e.target.value)}
                disabled={isSubmitted}
                placeholder="اكتب إجابتك هنا..."
                className={cn(
                  isSubmitted && isCorrect === true && "border-success-500 text-success-700 bg-success-50",
                  isSubmitted && isCorrect === false && "border-danger-500 text-danger-700 bg-danger-50"
                )}
              />
            </div>
          )}

          {/* Real Math Paper Submission (Default for Ministerial Questions & Worked Solutions) */}
          {(
            question.isMinisterial ||
            question.questionType === 'WORKED_SOLUTION' || 
            question.questionType === 'IMAGE_SUBMISSION' || 
            question.questionType === 'PROOF' || 
            question.questionType === 'DERIVATION' || 
            question.questionType === 'essay' || 
            (!question.options && question.questionType !== 'multiple_choice' && question.questionType !== 'true_false' && question.questionType !== 'numerical' && question.questionType !== 'fill_blank')
          ) && (
            <div className="mt-8 space-y-6 border-t border-slate-100 pt-6">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm">
                <div>
                  <h4 className="font-bold text-slate-800 font-cairo">تعليمات الحل الورقي الرسمي:</h4>
                  <p className="text-slate-600 text-xs mt-0.5">
                    اكتب خطوات الحل بالتفصيل وبالترتيب على ورقتك، مع كتابة القوانين والتعويض والناتج النهائي بدقة، ثم صوّر الحل وارفعه هنا.
                  </p>
                </div>
                <div className="px-3 py-1.5 bg-primary-50 text-primary-700 rounded-lg font-bold text-xs shrink-0">
                  الدرجة المعتمدة: 20 درجة
                </div>
              </div>

              {/* Uploader Component */}
              <SolutionPaperUploader 
                studentId={user?.uid || user?.id || ''}
                questionId={question.id}
                pages={solutionPages}
                onPagesChange={setSolutionPages}
                disabled={submission?.status === 'WAITING_FOR_TEACHER' || submission?.status === 'GRADED'}
              />

              {paperFeedback && (
                <div
                  className={cn(
                    'p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2',
                    paperFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  )}
                >
                  <span>{paperFeedback.text}</span>
                  <button type="button" onClick={() => setPaperFeedback(null)} className="underline">
                    إغلاق
                  </button>
                </div>
              )}

              {/* Status and Action Buttons */}
              {submission?.status === 'WAITING_FOR_TEACHER' && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800 text-sm">
                  <Clock className="w-5 h-5 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-bold">تم إرسال ورقة الحل بنجاح.</span> الورقة الآن بانتظار تصحيح الأستاذ في مركز التصحيح.
                  </div>
                </div>
              )}

              {submission?.status === 'RESUBMISSION_REQUIRED' && (
                <div className="p-4 bg-orange-50 border border-orange-200 rounded-xl space-y-2 text-sm">
                  <div className="flex items-center gap-2 font-bold text-orange-800">
                    <AlertTriangle className="w-5 h-5 text-orange-600" />
                    طلب الأستاذ إعادة رفع الحل
                  </div>
                  <p className="text-slate-700 text-xs bg-white/70 p-2.5 rounded-lg border border-orange-100">
                    سبب الإعادة: {submission.resubmissionReason || 'يرجى إعادة تصوير الحل بوضوح'}
                  </p>
                  <Button 
                    onClick={handlePaperSubmit}
                    disabled={isSubmittingPaper || solutionPages.length === 0}
                    className="bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs mt-2"
                  >
                    {isSubmittingPaper ? <Loader2 className="w-4 h-4 animate-spin ml-1" /> : <Send className="w-4 h-4 ml-1" />}
                    إعادة إرسال الحل المعدل
                  </Button>
                </div>
              )}

              {submission?.status === 'GRADED' && (
                <div className="p-4 sm:p-6 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <h4 className="font-bold text-emerald-950 font-cairo">تم تصحيح الورقة من قبل الأستاذ</h4>
                        <span className="text-xs text-emerald-700 font-medium">المصحح: {submission.gradedByName || 'الأستاذ المعتمد'}</span>
                      </div>
                    </div>
                    <div className="text-center px-4 py-2 bg-emerald-600 text-white rounded-xl shadow-sm shrink-0">
                      <div className="text-xl font-black font-cairo leading-none tabular-nums">{submission.teacherGrade} / {submission.maxGrade || 20}</div>
                      <span className="text-[10px] text-emerald-100 font-bold">الدرجة النهائية</span>
                    </div>
                  </div>

                  {submission.teacherFeedback && (
                    <div className="bg-white/80 p-3 rounded-xl border border-emerald-100 text-sm text-slate-800">
                      <span className="font-bold text-emerald-900 block mb-1">ملاحظات الأستاذ:</span>
                      {submission.teacherFeedback}
                    </div>
                  )}

                  {submission.mistakeTags && submission.mistakeTags.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <span className="font-bold text-slate-600">تصنيف الملاحظات:</span>
                      {submission.mistakeTags.map((tag, idx) => (
                        <span key={idx} className="px-2.5 py-1 bg-white border border-emerald-200 text-emerald-800 rounded-md font-bold">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    <Button
                      variant="outline"
                      onClick={handleToggleSolution}
                      className="min-h-[40px] border-emerald-300 text-emerald-800 hover:bg-emerald-100 font-bold text-xs w-full sm:w-auto"
                    >
                      {showSolution ? 'إخفاء الحل النموذجي المعتمد' : 'عرض الحل النموذجي المعتمد'}
                    </Button>

                    {submission.teacherGrade !== undefined && submission.teacherGrade < (submission.maxGrade || 20) && (
                      <Link to="/student/mistakes" className="w-full sm:w-auto">
                        <Button
                          variant="outline"
                          className="min-h-[40px] w-full sm:w-auto border-rose-300 text-rose-800 hover:bg-rose-50 font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                          عرض الخطأ في دفتر أخطائي
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* Submit Button if not submitted or draft */}
              {(!submission || submission.status === 'DRAFT') && (
                <div className="pt-2">
                  <Button
                    onClick={handlePaperSubmit}
                    disabled={isSubmittingPaper || solutionPages.length === 0}
                    className="w-full sm:w-auto min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white font-bold px-8 flex items-center justify-center gap-2"
                  >
                    {isSubmittingPaper ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    إرسال ورقة الحل للتصحيح
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Actions for Non-Paper Questions */}
          {question.questionType !== 'WORKED_SOLUTION' && question.questionType !== 'IMAGE_SUBMISSION' && question.questionType !== 'PROOF' && question.questionType !== 'DERIVATION' && question.questionType !== 'essay' && question.options && (
            <div className="mt-8 flex flex-wrap items-center gap-2.5 sm:gap-3 border-t border-slate-100 pt-6">
              {!isSubmitted ? (
                <Button 
                  onClick={handleSubmit} 
                  disabled={!selectedAnswer} 
                  className="w-full sm:w-auto min-h-[44px] px-8"
                >
                  تحقق من الإجابة
                </Button>
              ) : (
                <div className={cn(
                  "flex items-center gap-2 font-bold text-base sm:text-lg",
                  isCorrect ? "text-success-600" : "text-danger-600"
                )}>
                  {isCorrect ? <CheckCircle className="w-6 h-6 shrink-0" /> : <XCircle className="w-6 h-6 shrink-0" />}
                  {isCorrect ? "إجابة صحيحة، أحسنت!" : "إجابة غير صحيحة."}
                </div>
              )}
              
              <div className="hidden sm:block flex-1" />

              {/* In-Question Progressive Hint Buttons */}
              {!isSubmitted && (
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleRequestHint(1)}
                    disabled={isHintLoading}
                    className={cn("min-h-[40px] flex-1 sm:flex-none gap-1 text-warning-700 border-warning-200 hover:bg-warning-50", hintTier === 1 && "bg-warning-50 border-warning-400")}
                  >
                    <Lightbulb className="w-4 h-4" />
                    تلميح أول
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleRequestHint(2)}
                    disabled={isHintLoading}
                    className={cn("min-h-[40px] flex-1 sm:flex-none gap-1 text-warning-700 border-warning-200 hover:bg-warning-50", hintTier === 2 && "bg-warning-50 border-warning-400")}
                  >
                    <Lightbulb className="w-4 h-4" />
                    تلميح ثاني
                  </Button>
                </div>
              )}

              <Button 
                variant="outline" 
                size="sm" 
                onClick={handleToggleSolution} 
                className="min-h-[40px] w-full sm:w-auto gap-1 text-slate-700 sm:mr-auto"
              >
                <FileText className="w-4 h-4" /> {showSolution ? 'إخفاء الحل' : 'اشرح الحل'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Socratic Dialogue Panel */}
      {isSocraticActive && (
        <Card className="border-primary-300 bg-primary-50/20 shadow-sm">
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-primary-100 mb-4">
              <div className="flex items-center gap-2 font-bold text-primary-900">
                <Bot className="w-5 h-5 text-primary-600 shrink-0" />
                المعلم السقراطي: التفكير الذاتي الموجه
              </div>
              <span className="text-xs text-primary-600 bg-primary-100 px-2.5 py-0.5 rounded-full font-medium">
                لن يعطيك الحل مباشرة بل يدرب عقلك
              </span>
            </div>

            <div className="space-y-3 max-h-80 overflow-y-auto mb-4 p-1 sm:p-2">
              {socraticMessages.map((m, idx) => (
                <div key={idx} className={cn("p-3 rounded-xl text-sm", m.role === 'ai' ? "bg-white border border-primary-100 text-slate-800" : "bg-primary-600 text-white mr-6 sm:mr-8")}>
                  <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{m.text}</ReactMarkdown>
                </div>
              ))}
              {isSocraticLoading && (
                <div className="flex items-center gap-2 text-primary-600 text-xs p-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> المعلم الذكي يفكر في السؤال الموجه...
                </div>
              )}
            </div>

            <form onSubmit={handleSendSocraticMessage} className="flex gap-2">
              <Input 
                value={socraticInput}
                onChange={(e) => setSocraticInput(e.target.value)}
                placeholder="اكتب إجابتك أو تفكيرك هنا للمعلم..."
                disabled={isSocraticLoading}
                className="flex-1 bg-white min-h-[44px] text-base sm:text-sm"
              />
              <Button type="submit" disabled={isSocraticLoading || !socraticInput.trim()} className="min-h-[44px] shrink-0">
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Progressive Hint Display */}
      {hintTier > 0 && tierHintContent && !isSubmitted && (
        <Card className="border-warning-300 bg-warning-50/40 shadow-none">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 font-bold text-warning-900 mb-2">
              <Lightbulb className="w-5 h-5 text-warning-600" />
              {hintTier === 1 ? 'تلميح مبدئي لمساعدتك على البدء' : 'تلميح متقدم يوضح الخطوة التالية'}
            </div>
            <div className="text-warning-900 text-sm leading-relaxed mb-3">
              <MathMarkdown content={tierHintContent.hintText} className="prose-sm" />
            </div>
            {tierHintContent.exploratoryQuestion && (
              <div className="bg-white/80 p-3 rounded-lg border border-warning-200 text-xs font-semibold text-warning-800">
                سؤال للتفكير: <MathMarkdown inline content={tierHintContent.exploratoryQuestion} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Real Mistake Diagnosis Banner */}
      {isSubmitted && !isCorrect && (
        <Card className="border-danger-200 bg-danger-50/50 shadow-none">
          <CardContent className="p-6 md:p-7 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-danger-900 font-bold">
                <AlertTriangle className="w-5 h-5 text-danger-600" />
                تشخيص الخطأ التلقائي
              </div>
              {mistakeRecord && (
                <span className={cn("text-xs font-bold px-3 py-1 rounded-full border", getCategoryBadgeColor(mistakeRecord.mistakeCategory))}>
                  نوع الخطأ: {getCategoryArabicName(mistakeRecord.mistakeCategory)}
                </span>
              )}
            </div>

            {isDiagnosing ? (
              <div className="flex items-center gap-2 text-danger-700 text-sm py-3">
                <Loader2 className="w-4 h-4 animate-spin" /> جاري تحليل الخطأ بواسطة المعلم الذكي...
              </div>
            ) : mistakeRecord ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-white rounded-xl border border-danger-100 text-slate-800 text-sm leading-relaxed">
                  <span className="font-bold text-danger-800">التشخيص: </span>
                  <MathMarkdown inline content={mistakeRecord.diagnosis} />
                </div>
                <div className="p-3.5 bg-primary-50 rounded-xl border border-primary-100 text-slate-800 text-sm leading-relaxed">
                  <span className="font-bold text-primary-800">نصيحة لتفادي الخطأ: </span>
                  <MathMarkdown inline content={mistakeRecord.remediation} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                  <span className="text-xs text-slate-500">تم تسجيل هذا السؤال في دفتر أخطائك للمراجعة الدورية.</span>
                  <Link to="/student/mistakes" className="w-full sm:w-auto">
                    <Button variant="outline" size="sm" className="min-h-[40px] w-full sm:w-auto text-xs gap-1 text-danger-700 border-danger-200">
                      فتح دفتر أخطائي <ChevronRight className="w-3 h-3" />
                    </Button>
                  </Link>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Solution Section */}
      {showSolution && (
        <Card className="border-primary-200 bg-primary-50/30 shadow-none">
          <CardContent className="p-6 md:p-8">
            <h3 className="text-xl font-bold font-cairo text-primary-900 mb-4 border-b border-primary-100 pb-2">الحل التفصيلي</h3>
            
            {!isCorrect && isSubmitted && question.questionType !== 'essay' && (
              <div className="mb-6 p-4 bg-white rounded-lg border border-primary-100 font-medium">
                الإجابة الصحيحة هي:{' '}
                <strong className="text-primary-700">
                  <MathMarkdown
                    inline
                    content={
                      Array.isArray(question.correctAnswer)
                        ? question.correctAnswer.join(' أو ')
                        : String(question.correctAnswer || '')
                    }
                  />
                </strong>
              </div>
            )}

            <div className="prose prose-slate max-w-none rtl prose-headings:font-cairo">
              <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>
                {normalizeMathMarkdown(question.solution || 'لا يوجد حل تفصيلي مضاف لهذا السؤال.')}
              </ReactMarkdown>
            </div>
            
            {question.explanation && (
              <div className="mt-6 pt-6 border-t border-primary-100">
                <h4 className="font-bold text-slate-800 mb-2">ملاحظات إضافية:</h4>
                <div className="text-slate-600 text-sm">
                  <MathMarkdown content={question.explanation} className="prose-sm" />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
