import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { mistakeService } from '../../services/mistakeService';
import { aiLearningService } from '../../services/aiLearningService';
import { Question, StudentMistakeRecord, StudentSubmission, SubmissionPage } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { submissionService } from '../../services/submissionService';
import { cortexTelemetry } from '../../services/cortexTelemetry';
import { inferPrimarySkillId, mapMistakeCategoryToErrorDna } from '../../lib/cortex/knowledgeGraph';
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
import { MinisterialBadgeBar } from '../../components/math/MinisterialBadgeBar';
import { StructuredSolutionView } from '../../components/math/StructuredSolutionView';
import { normalizeMathMarkdown } from '../../lib/mathFormatting';
import { useTranslation, getLocalizedField } from '../../i18n';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';

export function QuestionView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { t, language } = useTranslation();
  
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

  const firstInteractionAtRef = React.useRef<number | null>(null);
  const questionEnteredAtRef = React.useRef<number>(Date.now());
  const activeQuestionRef = React.useRef<Question | null>(null);
  activeQuestionRef.current = question;

  useEffect(() => {
    async function load() {
      if (!id) return;
      try {
        const data = await questionBankService.getQuestion(id);
        setQuestion(data);
        const now = Date.now();
        setStartTime(now);
        questionEnteredAtRef.current = now;
        firstInteractionAtRef.current = null;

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
    return () => {
      const q = activeQuestionRef.current;
      if (q && id) {
        const activeSeconds = Math.round((Date.now() - questionEnteredAtRef.current) / 1000);
        if (activeSeconds >= 3) {
          const skillId = inferPrimarySkillId({
            chapterId: q.chapterId,
            topic: q.topic,
            tags: q.tags,
            text: q.questionText,
          });
          cortexTelemetry.track('focus_hotspot', {
            entityType: q.isMinisterial ? 'ministerial' : 'question',
            entityId: id,
            skillId,
            activeSeconds,
          });
        }
      }
    };
  }, [id, user]);

  const handlePaperSubmit = async () => {
    if (!question || !user || !id) return;
    const uid = user.uid || user.id;
    setPaperFeedback(null);
    if (solutionPages.length === 0) {
      setPaperFeedback({
        type: 'error',
        text: t('questions.paperMinOnePage'),
      });
      return;
    }

    setIsSubmittingPaper(true);
    try {
      const sub = await submissionService.submitSolution({
        studentId: uid,
        studentName: (user as any)?.displayName || (user as any)?.name || t('questions.studentFallbackName'),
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
        text: t('questions.paperSubmitSuccess'),
      });
    } catch (err) {
      console.error('Failed to submit paper solution:', err);
      setPaperFeedback({
        type: 'error',
        text: t('questions.paperSubmitError'),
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
    if (
      question.solution === undefined &&
      question.structuredSolution === undefined &&
      question.correctAnswer === undefined
    ) {
      try {
        const revealed = await questionBankService.revealSolution(id);
        setQuestion((prev) =>
          prev
            ? {
                ...prev,
                correctAnswer: revealed.correctAnswer,
                acceptedAnswers: revealed.acceptedAnswers,
                solution: revealed.solution,
                structuredSolution: revealed.structuredSolution ?? prev.structuredSolution,
                explanation: revealed.explanation,
                commonMistakeGuidance:
                  revealed.commonMistakeGuidance ?? prev.commonMistakeGuidance,
                rubricSteps: revealed.rubricSteps ?? prev.rubricSteps,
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
        structuredSolution: checkRes.structuredSolution ?? question.structuredSolution,
        explanation: checkRes.explanation,
        commonMistakeGuidance:
          checkRes.commonMistakeGuidance ?? question.commonMistakeGuidance,
        rubricSteps: checkRes.rubricSteps ?? question.rubricSteps,
      };
      setQuestion(updatedQuestion);
      setIsCorrect(checkRes.isCorrect);
      setIsSubmitted(true);

      const uid = user.uid || user.id;
      const totalTimeMs = Math.max(0, Date.now() - startTime);
      const hesitationMs = firstInteractionAtRef.current
        ? Math.max(0, firstInteractionAtRef.current - startTime)
        : totalTimeMs;
      const skillId = inferPrimarySkillId({
        chapterId: updatedQuestion.chapterId,
        topic: updatedQuestion.topic,
        tags: updatedQuestion.tags,
        text: updatedQuestion.questionText,
      });

      if (checkRes.isCorrect) {
        cortexTelemetry.track('question_attempt_signal', {
          questionId: id,
          skillId,
          isCorrect: true,
          hesitationMs,
          totalTimeMs,
          hintUsed: hintTier > 0,
          source: 'question_view',
        });
        await mistakeService.resolveMistake(uid, id);
      } else {
        setIsDiagnosing(true);
        let inferredCategory: string | undefined;
        try {
          const rec = await mistakeService.recordMistake(uid, updatedQuestion, selectedAnswer);
          setMistakeRecord(rec);
          inferredCategory = rec?.mistakeCategory;
        } catch (e) {
          console.error('Mistake record error:', e);
        } finally {
          setIsDiagnosing(false);
        }
        cortexTelemetry.track('question_attempt_signal', {
          questionId: id,
          skillId,
          isCorrect: false,
          hesitationMs,
          totalTimeMs,
          hintUsed: hintTier > 0,
          errorDna: mapMistakeCategoryToErrorDna(inferredCategory, {
            hesitationMs,
            totalTimeMs,
            skillId,
          }),
          source: 'question_view',
        });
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
          {
            role: 'ai',
            text: t('questions.socraticWelcome', { question: res.exploratoryQuestion }),
          },
        ]);
      } catch (e) {
        setSocraticMessages([
          { role: 'ai', text: t('questions.socraticFallbackStart') },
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
        {
          role: 'ai',
          text: t('questions.socraticNextTurn', {
            hint: res.hintText,
            question: res.exploratoryQuestion,
          }),
        },
      ]);
    } catch (err) {
      setSocraticMessages([
        ...updatedMessages,
        { role: 'ai', text: t('questions.socraticFallbackReply') },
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

  const getCategoryLabel = (cat?: string) => {
    switch (cat) {
      case 'Sign': return t('questions.catSign');
      case 'Formula': return t('questions.catFormula');
      case 'Calculation': return t('questions.catCalculation');
      case 'Algebra': return t('questions.catAlgebra');
      case 'Method selection': return t('questions.catMethodSelection');
      case 'Misreading': return t('questions.catMisreading');
      default: return t('questions.catConceptual');
    }
  };

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  if (!question) return <div className="text-center py-20">{t('questions.questionNotFound')}</div>;

  const localizedTopic = getLocalizedField(question.topic, question.topicEn, language);
  const localizedQuestionText = getLocalizedField(question.questionText, question.questionTextEn, language);
  const hasLocalizedOptions =
    language === 'en' &&
    Array.isArray(question.optionsEn) &&
    Array.isArray(question.options) &&
    question.optionsEn.length === question.options.length;
  const formatCorrectAnswer = (val: unknown): string => {
    const str = String(val ?? '');
    if (hasLocalizedOptions && question.options && question.optionsEn) {
      const idx = question.options.indexOf(str);
      if (idx >= 0) return question.optionsEn[idx];
    }
    return str;
  };

  return (
    <div className="space-y-6 sm:space-y-7 max-w-4xl mx-auto pb-20 min-w-0 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={() => navigate(-1)}
          className="min-h-[40px] inline-flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-primary-600 dark:hover:text-primary-400 transition-colors cursor-pointer"
        >
          <ArrowRight className="w-4 h-4 shrink-0 ltr:rotate-180" />
          {t('common.back')}
        </button>
        <div className="flex items-center gap-2">
          <Button
            variant={isSocraticActive ? "primary" : "outline"}
            size="sm"
            onClick={() => isSocraticActive ? setIsSocraticActive(false) : handleStartSocratic()}
            className="min-h-[40px] gap-2 text-xs font-bold"
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span>{isSocraticActive ? t('questions.socraticClose') : t('questions.socraticOpen')}</span>
          </Button>
        </div>
      </div>

      <Card className="relative overflow-hidden border-border-hairline">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1 bg-primary-600/90"
        />
        <CardContent className="p-5 sm:p-7 md:p-8 min-w-0">
          <div className="pb-5 mb-6 border-b border-border-hairline/80">
            <MinisterialBadgeBar
              isMinisterial={question.isMinisterial}
              sourceYear={question.sourceYear}
              sourceRound={question.sourceRound}
              topic={localizedTopic}
              tags={question.tags}
              defaultMarks={question.defaultMarks}
              difficulty={question.difficulty}
            />
          </div>

          <div className="prose prose-slate dark:prose-invert prose-lg max-w-none prose-headings:font-cairo text-slate-900 dark:text-slate-100 leading-relaxed min-w-0 overflow-x-auto">
            <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
              {normalizeMathMarkdown(localizedQuestionText)}
            </ReactMarkdown>
          </div>

          {/* Options for MCQ */}
          {question.questionType === 'multiple_choice' && question.options && (
            <div className="mt-8 space-y-3">
              {question.options.map((opt, idx) => {
                const displayOpt = hasLocalizedOptions ? question.optionsEn![idx] : opt;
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
                    onClick={() => {
                      if (!isSubmitted) {
                        if (firstInteractionAtRef.current === null) {
                          firstInteractionAtRef.current = Date.now();
                        }
                        setSelectedAnswer(opt);
                      }
                    }}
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
                    <div className="prose prose-sm max-w-none">
                       <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>{normalizeMathMarkdown(displayOpt)}</ReactMarkdown>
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
                label={t('questions.yourAnswerLabel')}
                value={selectedAnswer}
                onChange={(e) => {
                  if (firstInteractionAtRef.current === null) {
                    firstInteractionAtRef.current = Date.now();
                  }
                  setSelectedAnswer(e.target.value);
                }}
                disabled={isSubmitted}
                placeholder={t('questions.writeYourAnswerPlaceholder')}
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
                  <h4 className="font-bold text-slate-800 font-cairo">
                    {t('questions.paperInstructionsTitle')}
                  </h4>
                  <p className="text-slate-600 text-xs mt-0.5">
                    {t('questions.paperInstructionsDesc')}
                  </p>
                </div>
                <div className="px-3 py-1.5 bg-primary-50 text-primary-700 rounded-lg font-bold text-xs shrink-0">
                  {t('questions.officialGradeLabel', { count: 20 })}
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
                    {t('common.close')}
                  </button>
                </div>
              )}

              {/* Status and Action Buttons */}
              {submission?.status === 'WAITING_FOR_TEACHER' && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800 text-sm">
                  <Clock className="w-5 h-5 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-bold">{t('questions.paperWaitingTitle')}</span>{' '}
                    {t('questions.paperWaitingDesc')}
                  </div>
                </div>
              )}

              {submission?.status === 'RESUBMISSION_REQUIRED' && (
                <div className="p-4 bg-orange-50 border border-orange-200 rounded-xl space-y-2 text-sm">
                  <div className="flex items-center gap-2 font-bold text-orange-800">
                    <AlertTriangle className="w-5 h-5 text-orange-600" />
                    {t('questions.paperResubmitTitle')}
                  </div>
                  <p className="text-slate-700 text-xs bg-white/70 p-2.5 rounded-lg border border-orange-100">
                    {t('questions.paperResubmitReason', {
                      reason: submission.resubmissionReason || t('questions.paperResubmitDefaultReason'),
                    })}
                  </p>
                  <Button 
                    onClick={handlePaperSubmit}
                    disabled={isSubmittingPaper || solutionPages.length === 0}
                    className="bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs mt-2"
                  >
                    {isSubmittingPaper ? <Loader2 className="w-4 h-4 animate-spin me-1" /> : <Send className="w-4 h-4 me-1" />}
                    {t('questions.paperResubmitBtn')}
                  </Button>
                </div>
              )}

              {submission?.status === 'GRADED' && (
                <div className="p-4 sm:p-6 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <h4 className="font-bold text-emerald-950 font-cairo">
                          {t('questions.paperGradedTitle')}
                        </h4>
                        <span className="text-xs text-emerald-700 font-medium">
                          {t('questions.graderLabel', {
                            name: submission.gradedByName || t('questions.certifiedTeacher'),
                          })}
                        </span>
                      </div>
                    </div>
                    <div className="text-center px-4 py-2 bg-emerald-600 text-white rounded-xl shadow-sm shrink-0">
                      <div className="text-xl font-black font-cairo leading-none tabular-nums">{submission.teacherGrade} / {submission.maxGrade || 20}</div>
                      <span className="text-[10px] text-emerald-100 font-bold">
                        {t('questions.finalGradeLabel')}
                      </span>
                    </div>
                  </div>

                  {submission.teacherFeedback && (
                    <div className="bg-white/80 p-3 rounded-xl border border-emerald-100 text-sm text-slate-800">
                      <span className="font-bold text-emerald-900 block mb-1">
                        {t('questions.teacherFeedbackLabel')}
                      </span>
                      {submission.teacherFeedback}
                    </div>
                  )}

                  {submission.mistakeTags && submission.mistakeTags.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <span className="font-bold text-slate-600">
                        {t('questions.notesCategoryLabel')}
                      </span>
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
                      {showSolution
                        ? t('questions.hideCertifiedSolution')
                        : t('questions.showCertifiedSolution')}
                    </Button>

                    {submission.teacherGrade !== undefined && submission.teacherGrade < (submission.maxGrade || 20) && (
                      <Link to="/student/mistakes" className="w-full sm:w-auto">
                        <Button
                          variant="outline"
                          className="min-h-[40px] w-full sm:w-auto border-rose-300 text-rose-800 hover:bg-rose-50 font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                          {t('questions.viewMistakeNotebook')}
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
                    {t('questions.submitPaper')}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Actions for Non-Paper Questions */}
          {question.questionType !== 'WORKED_SOLUTION' && question.questionType !== 'IMAGE_SUBMISSION' && question.questionType !== 'PROOF' && question.questionType !== 'DERIVATION' && question.questionType !== 'essay' && question.options && (
            <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-border-hairline pt-6">
              {!isSubmitted ? (
                <Button 
                  onClick={handleSubmit} 
                  disabled={!selectedAnswer} 
                  className="w-full sm:w-auto min-h-[44px] px-8"
                >
                  {t('questions.checkAnswer')}
                </Button>
              ) : (
                <div className={cn(
                  "flex items-center gap-2 font-bold text-base sm:text-lg",
                  isCorrect ? "text-success-600" : "text-danger-600"
                )}>
                  {isCorrect ? <CheckCircle className="w-6 h-6 shrink-0" /> : <XCircle className="w-6 h-6 shrink-0" />}
                  {isCorrect ? t('questions.correct') : t('questions.incorrect')}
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
                    {t('questions.hint1')}
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleRequestHint(2)}
                    disabled={isHintLoading}
                    className={cn("min-h-[40px] flex-1 sm:flex-none gap-1 text-warning-700 border-warning-200 hover:bg-warning-50", hintTier === 2 && "bg-warning-50 border-warning-400")}
                  >
                    <Lightbulb className="w-4 h-4" />
                    {t('questions.hint2')}
                  </Button>
                </div>
              )}

              <Button 
                variant="outline" 
                size="sm" 
                onClick={handleToggleSolution} 
                className="min-h-[40px] w-full sm:w-auto gap-1 text-slate-700 sm:ms-auto"
              >
                <FileText className="w-4 h-4" /> {showSolution ? t('questions.hideSolution') : t('questions.explainSolutionBtn')}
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
                {t('questions.socraticTitle')}
              </div>
              <span className="text-xs text-primary-600 bg-primary-100 px-2.5 py-0.5 rounded-full font-medium">
                {t('questions.socraticBadge')}
              </span>
            </div>

            <div className="space-y-3 max-h-80 overflow-y-auto mb-4 p-1 sm:p-2">
              {socraticMessages.map((m, idx) => (
                <div key={idx} className={cn("p-3 rounded-xl text-sm", m.role === 'ai' ? "bg-white border border-primary-100 text-slate-800" : "bg-primary-600 text-white ms-6 sm:ms-8")}>
                  <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>{m.text}</ReactMarkdown>
                </div>
              ))}
              {isSocraticLoading && (
                <div className="flex items-center gap-2 text-primary-600 text-xs p-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> {t('questions.socraticThinking')}
                </div>
              )}
            </div>

            <form onSubmit={handleSendSocraticMessage} className="flex gap-2">
              <Input 
                value={socraticInput}
                onChange={(e) => setSocraticInput(e.target.value)}
                placeholder={t('questions.socraticInputPlaceholder')}
                disabled={isSocraticLoading}
                className="flex-1 bg-white min-h-[44px] text-base sm:text-sm"
              />
              <Button type="submit" disabled={isSocraticLoading || !socraticInput.trim()} className="min-h-[44px] shrink-0">
                <Send className="w-4 h-4 rtl:-scale-x-100" />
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
              {hintTier === 1 ? t('questions.hintTier1Title') : t('questions.hintTier2Title')}
            </div>
            <div className="text-warning-900 text-sm leading-relaxed mb-3">
              <MathMarkdown content={tierHintContent.hintText} className="prose-sm" />
            </div>
            {tierHintContent.exploratoryQuestion && (
              <div className="bg-white/80 p-3 rounded-lg border border-warning-200 text-xs font-semibold text-warning-800">
                {t('questions.thinkingQuestionLabel')}{' '}
                <MathMarkdown inline content={tierHintContent.exploratoryQuestion} />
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
                {t('questions.mistakeDiagnosisTitle')}
              </div>
              {mistakeRecord && (
                <span className={cn("text-xs font-bold px-3 py-1 rounded-full border", getCategoryBadgeColor(mistakeRecord.mistakeCategory))}>
                  {t('questions.mistakeTypeLabel', { category: getCategoryLabel(mistakeRecord.mistakeCategory) })}
                </span>
              )}
            </div>

            {isDiagnosing ? (
              <div className="flex items-center gap-2 text-danger-700 text-sm py-3">
                <Loader2 className="w-4 h-4 animate-spin" /> {t('questions.analyzingMistake')}
              </div>
            ) : mistakeRecord ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-white rounded-xl border border-danger-100 text-slate-800 text-sm leading-relaxed">
                  <span className="font-bold text-danger-800">{t('questions.diagnosisLabel')}</span>
                  <MathMarkdown inline content={mistakeRecord.diagnosis} />
                </div>
                <div className="p-3.5 bg-primary-50 rounded-xl border border-primary-100 text-slate-800 text-sm leading-relaxed">
                  <span className="font-bold text-primary-800">{t('questions.remediationLabel')}</span>
                  <MathMarkdown inline content={mistakeRecord.remediation} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                  <span className="text-xs text-slate-500">{t('questions.addedToMistakes')}</span>
                  <Link to="/student/mistakes" className="w-full sm:w-auto">
                    <Button variant="outline" size="sm" className="min-h-[40px] w-full sm:w-auto text-xs gap-1 text-danger-700 border-danger-200">
                      {t('questions.openMistakeNotebook')} <ChevronRight className="w-3 h-3 rtl:rotate-180" />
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
        <div className="space-y-4">
          {!isCorrect && isSubmitted && question.questionType !== 'essay' && (
            <div className="p-4 bg-white dark:bg-surface-card rounded-xl border border-primary-200 dark:border-primary-800/50 font-medium text-slate-800 dark:text-slate-100 flex flex-wrap items-center gap-2">
              <span>{t('questions.correctAnswerIs')}</span>
              <strong className="text-primary-700 dark:text-primary-300">
                <MathMarkdown
                  inline
                  content={
                    Array.isArray(question.correctAnswer)
                      ? question.correctAnswer.map(formatCorrectAnswer).join(t('questions.orSeparator'))
                      : formatCorrectAnswer(question.correctAnswer || '')
                  }
                />
              </strong>
            </div>
          )}

          <StructuredSolutionView question={question} />
        </div>
      )}
    </div>
  );
}
