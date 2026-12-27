import React, { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { examService } from '../../services/examService';
import { submissionService } from '../../services/submissionService';
import { cortexTelemetry } from '../../services/cortexTelemetry';
import { inferPrimarySkillId } from '../../lib/cortex/knowledgeGraph';
import { Exam, Attempt, ExamQuestion, Question, StudentAnswer, SubmissionPage } from '../../types';
import {
  Loader2,
  Clock,
  ArrowRight,
  ArrowLeft,
  Flag,
  CheckCircle,
  Wifi,
  WifiOff,
  ArrowUp,
  ArrowDown,
  LayoutGrid,
  X,
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import { Input } from '../../components/ui/Input';
import { SolutionPaperUploader } from '../../components/ui/SolutionPaperUploader';
import { useTranslation, getLocalizedField } from '../../i18n';

export function ExamPlayer() {
  const { id: examId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { t, language } = useTranslation();

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showMobileMap, setShowMobileMap] = useState(false);

  const [exam, setExam] = useState<Exam | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [questions, setQuestions] = useState<{ examQuestion: ExamQuestion; question: Question & any }[]>([]);
  const [answers, setAnswers] = useState<Record<string, Partial<StudentAnswer>>>({});
  const [paperPagesByQ, setPaperPagesByQ] = useState<Record<string, SubmissionPage[]>>({});

  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [markedForReview, setMarkedForReview] = useState<Record<string, boolean>>({});
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [syncMessage, setSyncMessage] = useState<string>('');

  const timerRef = useRef<any>(null);
  const submitLockRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const questionEnteredAtRef = useRef<number>(Date.now());
  const firstInteractionByQRef = useRef<Record<string, number>>({});
  const questionDwellMsByQRef = useRef<Record<string, number>>({});
  const activeQIdRef = useRef<string | null>(null);
  const examStateRef = useRef({
    examId: '',
    currentIndex: 0,
    totalQuestions: 0,
    timeLeft: 0,
    markedCount: 0,
    inProgress: false,
  });

  useEffect(() => {
    examStateRef.current = {
      examId: exam?.id || '',
      currentIndex,
      totalQuestions: questions.length,
      timeLeft,
      markedCount: Object.values(markedForReview).filter(Boolean).length,
      inProgress: Boolean(attempt && attempt.status === 'in_progress' && !submitLockRef.current),
    };
  }, [exam?.id, currentIndex, questions.length, timeLeft, markedForReview, attempt?.status]);

  useEffect(() => {
    const now = Date.now();
    if (activeQIdRef.current) {
      const prevId = activeQIdRef.current;
      questionDwellMsByQRef.current[prevId] =
        (questionDwellMsByQRef.current[prevId] || 0) + Math.max(0, now - questionEnteredAtRef.current);
    }
    questionEnteredAtRef.current = now;
    activeQIdRef.current = questions[currentIndex]?.question?.id || null;
  }, [currentIndex, questions]);

  useEffect(() => {
    return () => {
      const s = examStateRef.current;
      if (s.inProgress && s.examId && s.totalQuestions > 0) {
        const answeredCount = Object.values(answersRef.current).filter(isAnswerFilled).length;
        cortexTelemetry.track('exam_friction_signal', {
          examId: s.examId,
          droppedAtQuestionIndex: s.currentIndex,
          totalQuestions: s.totalQuestions,
          timeRemainingSec: s.timeLeft,
          answeredCount,
          markedCount: s.markedCount,
        });
      }
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setSyncMessage(t('exams.syncRestored'));
      flushAllAnswersToServer().finally(() => {
        setTimeout(() => setSyncMessage(''), 3000);
      });
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncMessage(t('exams.syncOffline'));
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!user || !examId) return;
    initExam();
    return () => clearInterval(timerRef.current);
  }, [user, examId]);

  // Heartbeat sync every 20s
  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return;
    const interval = setInterval(() => {
      const answeredCount = Object.values(answersRef.current).filter(isAnswerFilled).length;
      const markedIds = Object.keys(markedForReview).filter(k => markedForReview[k]);
      examService.syncAttemptProgress(attempt.id, {
        currentQuestionIndex: currentIndex,
        markedForReview: markedIds,
        answeredQuestions: answeredCount,
      });
    }, 20000);
    return () => clearInterval(interval);
  }, [attempt?.id, currentIndex, markedForReview]);

  async function flushAllAnswersToServer() {
    if (!attempt || !exam || !user) return;
    const entries = Object.entries(answersRef.current);
    for (const [qId, ans] of entries) {
      try {
        await examService.saveAnswer({
          attemptId: attempt.id,
          studentId: user.uid,
          examId: exam.id,
          questionId: qId,
          selectedAnswer: ans.selectedAnswer,
          textAnswer: ans.textAnswer,
          matchingAnswer: ans.matchingAnswer,
          orderingAnswer: ans.orderingAnswer,
          imageUrls: ans.imageUrls,
          submissionId: ans.submissionId,
          answeredAt: ans.answeredAt || new Date().toISOString(),
        });
      } catch {
        // Keep in localStorage if still failing
      }
    }
  }

  async function initExam() {
    try {
      const eData = await examService.getExam(examId!);
      if (!eData) throw new Error(t('exams.examNotFound'));
      setExam(eData);

      const aData = await examService.startAttempt(user!.uid, eData, (user as any).displayName || (user as any).email);
      if (aData.status !== 'in_progress') {
        navigate(`/student/result/${aData.id}`, { replace: true });
        return;
      }
      setAttempt(aData);

      const qData = await examService.getExamQuestions(examId!, aData.variantCode);
      setQuestions(qData);

      const prevAnswers = await examService.getAttemptAnswers(aData.id, aData.studentId || user!.uid);
      const ansMap: Record<string, Partial<StudentAnswer>> = {};
      prevAnswers.forEach(a => {
        ansMap[a.questionId] = a;
      });

      // Merge any newer offline recovery snapshot if enabled
      if (eData.allowConnectionRecovery !== false) {
        const offline = examService.loadOfflineAnswersSnapshot(aData.id);
        if (offline?.answers) {
          Object.entries(offline.answers).forEach(([qId, val]: [string, any]) => {
            ansMap[qId] = { ...ansMap[qId], ...val };
          });
        }
        if (typeof offline?.currentIdx === 'number') {
          setCurrentIndex(Math.min(qData.length - 1, Math.max(0, offline.currentIdx)));
        } else if (typeof aData.currentQuestionIndex === 'number') {
          setCurrentIndex(Math.min(qData.length - 1, Math.max(0, aData.currentQuestionIndex)));
        }
        if (Array.isArray(offline?.markedForReview)) {
          const mMap: Record<string, boolean> = {};
          offline.markedForReview.forEach(qid => (mMap[qid] = true));
          setMarkedForReview(mMap);
        }
      }

      // Initialize default ordering arrays if student hasn't touched them yet
      qData.forEach(item => {
        if (item.question.questionType === 'ordering' && !ansMap[item.question.id]?.orderingAnswer) {
          const initialOrder = item.question.orderingShuffled || item.question.options || [];
          if (initialOrder.length > 0) {
            ansMap[item.question.id] = {
              ...ansMap[item.question.id],
              orderingAnswer: [...initialOrder],
            };
          }
        }
      });

      setAnswers(ansMap);

      const started = new Date(aData.startedAt).getTime();
      const now = Date.now();
      const elapsedSecs = Math.floor((now - started) / 1000);
      const totalSecs = eData.durationMinutes * 60;
      const remaining = Math.max(0, totalSecs - elapsedSecs);

      setTimeLeft(remaining);

      if (remaining === 0) {
        executeSubmit(aData.id, eData, qData, ansMap);
      } else {
        timerRef.current = setInterval(() => {
          setTimeLeft(prev => {
            if (prev <= 1) {
              clearInterval(timerRef.current);
              executeSubmit(aData.id, eData, qData, answersRef.current);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      }
    } catch (error: any) {
      console.error(error);
      setLoadError(error.message || t('exams.failedToStart'));
    } finally {
      setIsLoading(false);
    }
  }

  function isAnswerFilled(ans?: Partial<StudentAnswer>): boolean {
    if (!ans) return false;
    return Boolean(
      ans.selectedAnswer ||
        (ans.textAnswer && ans.textAnswer.trim()) ||
        (ans.matchingAnswer && Object.keys(ans.matchingAnswer).length > 0) ||
        (ans.orderingAnswer && ans.orderingAnswer.length > 0) ||
        ans.submissionId ||
        (ans.imageUrls && ans.imageUrls.length > 0)
    );
  }

  const executeSubmit = async (
    attId: string,
    ex: Exam,
    qList: typeof questions,
    ansMap: Record<string, Partial<StudentAnswer>>
  ) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    clearInterval(timerRef.current);

    try {
      // Finalize any handwritten paper submissions linked to this attempt
      for (const [qId, pages] of Object.entries(paperPagesByQ)) {
        if (pages.length > 0) {
          const qObj = qList.find(q => q.question.id === qId)?.question;
          const eqObj = qList.find(q => q.question.id === qId)?.examQuestion;
          const sub = await submissionService.submitSolution({
            studentId: user!.uid,
            studentName: (user as any).displayName || (user as any).email || t('exams.studentFallbackName'),
            questionId: qId,
            pages,
            maxGrade: eqObj?.marks || qObj?.defaultMarks || 10,
            examAttemptId: attId,
            questionText: qObj?.questionText,
            topic: qObj?.topic,
          });
          ansMap[qId] = {
            ...ansMap[qId],
            submissionId: sub.id,
            imageUrls: pages.map(p => p.originalUrl),
          };
        }
      }

      const payloadAnswers = Object.entries(ansMap).map(([questionId, val]) => ({
        attemptId: attId,
        examId: ex.id,
        studentId: user!.uid,
        questionId,
        ...val,
      })) as StudentAnswer[];

      const elapsedSeconds = Math.max(
        0,
        Math.round((Date.now() - new Date(attempt?.startedAt || Date.now()).getTime()) / 1000)
      );

      // Flush active question dwell window before emitting per-question telemetry
      if (activeQIdRef.current) {
        const activeId = activeQIdRef.current;
        questionDwellMsByQRef.current[activeId] =
          (questionDwellMsByQRef.current[activeId] || 0) +
          Math.max(0, Date.now() - questionEnteredAtRef.current);
      }

      // Emit anonymized per-question focus hotspot signals (correctness stays server-side)
      qList.forEach((item) => {
        const qId = item.question.id;
        const measuredMs = questionDwellMsByQRef.current[qId] || 0;
        const activeSeconds = Math.round(measuredMs / 1000);
        if (activeSeconds < 3) return;
        const skillId = inferPrimarySkillId({
          chapterId: item.question.chapterId,
          topic: item.question.topic,
          tags: item.question.tags,
          text: item.question.questionText,
        });
        cortexTelemetry.track('focus_hotspot', {
          entityType: item.question.isMinisterial ? 'ministerial' : 'question',
          entityId: qId,
          skillId,
          activeSeconds,
        });
      });

      const finalAttempt = await examService.submitAttempt(attId, payloadAnswers, elapsedSeconds);
      navigate(`/student/result/${finalAttempt.id}`, { replace: true });
    } catch (error: any) {
      console.error(error);
      submitLockRef.current = false;
      setIsSubmitting(false);
      setSyncMessage(error.message || t('exams.submitError'));
    }
  };

  const saveAnswerState = async (questionId: string, updates: Partial<StudentAnswer>) => {
    if (!attempt || !exam || !user) return;

    const merged: Partial<StudentAnswer> = {
      ...answersRef.current[questionId],
      ...updates,
      answeredAt: new Date().toISOString(),
    };

    if (!firstInteractionByQRef.current[questionId]) {
      firstInteractionByQRef.current[questionId] = Date.now();
    }

    const nextAnswers = { ...answersRef.current, [questionId]: merged };
    setAnswers(nextAnswers);

    examService.saveOfflineAnswersSnapshot(attempt.id, {
      answers: nextAnswers,
      markedForReview: Object.keys(markedForReview).filter(k => markedForReview[k]),
      currentIdx: currentIndex,
    });

    if (navigator.onLine) {
      try {
        await examService.saveAnswer({
          attemptId: attempt.id,
          studentId: user.uid,
          examId: exam.id,
          questionId,
          selectedAnswer: merged.selectedAnswer,
          textAnswer: merged.textAnswer,
          matchingAnswer: merged.matchingAnswer,
          orderingAnswer: merged.orderingAnswer,
          imageUrls: merged.imageUrls,
          submissionId: merged.submissionId,
          answeredAt: merged.answeredAt!,
        });
      } catch (e) {
        console.warn('Auto-save deferred locally:', e);
      }
    }
  };

  const handlePaperPagesChange = async (questionId: string, pages: SubmissionPage[]) => {
    setPaperPagesByQ(p => ({ ...p, [questionId]: pages }));
    if (!attempt || !exam || !user) return;
    try {
      const sub = await submissionService.saveDraft({
        studentId: user.uid,
        studentName: (user as any).displayName || (user as any).email,
        questionId,
        pages,
        examAttemptId: attempt.id,
      });
      await saveAnswerState(questionId, {
        submissionId: sub.id,
        imageUrls: pages.map(p => p.originalUrl),
      });
    } catch (e) {
      console.warn('Paper draft save warning:', e);
    }
  };

  const toggleReview = (qId: string) => {
    setMarkedForReview(prev => {
      const next = { ...prev, [qId]: !prev[qId] };
      if (attempt) {
        examService.saveOfflineAnswersSnapshot(attempt.id, {
          answers: answersRef.current,
          markedForReview: Object.keys(next).filter(k => next[k]),
          currentIdx: currentIndex,
        });
      }
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-screen">
        <Loader2 className="w-10 h-10 animate-spin text-primary-600" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-lg mx-auto my-20 p-8 bg-white rounded-2xl border border-danger-200 text-center space-y-4">
        <h2 className="text-xl font-bold text-danger-700">{loadError}</h2>
        <Button onClick={() => navigate('/student/exams')}>{t('exams.backToExams')}</Button>
      </div>
    );
  }

  if (!exam || !attempt || questions.length === 0) {
    return <div className="text-center py-20 text-slate-500">{t('exams.noQuestionsInExam')}</div>;
  }

  const currentQ = questions[currentIndex];
  const q = currentQ.question;
  const currentAns = answers[q.id] || {};
  const qType = q.questionType;

  const formatTime = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const moveOrderItem = (index: number, dir: -1 | 1) => {
    const list = [...(currentAns.orderingAnswer || q.orderingShuffled || [])];
    const target = index + dir;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    saveAnswerState(q.id, { orderingAnswer: list });
  };

  const renderQuestionInput = () => {
    if (qType === 'multiple_choice' || qType === 'MULTIPLE_CHOICE') {
      const hasLocalizedOptions =
        language === 'en' &&
        Array.isArray(q.optionsEn) &&
        Array.isArray(q.options) &&
        q.optionsEn.length === q.options.length;
      return (
        <div className="space-y-3">
          {(q.options || []).map((opt: string, idx: number) => {
            const displayOpt = hasLocalizedOptions ? q.optionsEn[idx] : opt;
            const isSelected = currentAns.selectedAnswer === opt;
            return (
              <div
                key={idx}
                onClick={() => saveAnswerState(q.id, { selectedAnswer: opt })}
                className={cn(
                  'p-4 rounded-xl border-2 transition-all cursor-pointer flex items-center gap-4',
                  isSelected
                    ? 'border-primary-500 bg-primary-50 text-primary-900 ring-1 ring-primary-500'
                    : 'border-slate-200 hover:border-primary-300 hover:bg-slate-50'
                )}
              >
                <div className={cn('w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0', isSelected ? 'border-primary-500' : 'border-slate-300')}>
                  {isSelected && <div className="w-2.5 h-2.5 bg-primary-500 rounded-full" />}
                </div>
                <div className="prose prose-sm max-w-none font-medium">
                  <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                    {displayOpt}
                  </ReactMarkdown>
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    if (qType === 'true_false') {
      return (
        <div className="grid grid-cols-2 gap-4 max-w-md">
          {(['صح', 'خطأ'] as const).map(opt => {
            const isSelected = currentAns.selectedAnswer === opt;
            const displayLabel = opt === 'صح' ? t('exams.trueOption') : t('exams.falseOption');
            return (
              <button
                key={opt}
                type="button"
                onClick={() => saveAnswerState(q.id, { selectedAnswer: opt })}
                className={cn(
                  'py-4 rounded-xl border-2 text-lg font-bold transition-all',
                  isSelected ? 'border-primary-600 bg-primary-50 text-primary-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                )}
              >
                {displayLabel}
              </button>
            );
          })}
        </div>
      );
    }

    if (qType === 'matching') {
      const lefts: string[] = q.matchingLefts || [];
      const rights: string[] = q.matchingRights || [];
      const curMap = currentAns.matchingAnswer || {};
      return (
        <div className="space-y-3">
          <p className="text-sm text-slate-500 mb-2">{t('exams.matchingInstruction')}</p>
          {lefts.map((leftItem, idx) => (
            <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-bold text-slate-800">{idx + 1}. {leftItem}</div>
              <select
                value={curMap[leftItem] || ''}
                onChange={e =>
                  saveAnswerState(q.id, {
                    matchingAnswer: { ...curMap, [leftItem]: e.target.value },
                  })
                }
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="">{t('exams.chooseMatch')}</option>
                {rights.map((r, rIdx) => (
                  <option key={rIdx} value={r}>{r}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      );
    }

    if (qType === 'ordering') {
      const list: string[] = currentAns.orderingAnswer || q.orderingShuffled || [];
      return (
        <div className="space-y-2.5">
          <p className="text-sm text-slate-500 mb-2">{t('exams.orderingInstruction')}</p>
          {list.map((item, idx) => (
            <div key={idx} className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-primary-100 text-primary-700 font-bold text-sm flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span className="font-medium text-slate-800">{item}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button variant="outline" size="sm" onClick={() => moveOrderItem(idx, -1)} disabled={idx === 0}>
                  <ArrowUp className="w-4 h-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={() => moveOrderItem(idx, 1)} disabled={idx === list.length - 1}>
                  <ArrowDown className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (qType === 'numerical' || qType === 'NUMERIC' || qType === 'fill_blank' || qType === 'SHORT_TEXT') {
      return (
        <div className="mt-4 max-w-xl">
          <Input
            label={t('exams.finalAnswerLabel')}
            value={currentAns.textAnswer || ''}
            onChange={e => saveAnswerState(q.id, { textAnswer: e.target.value })}
            className="h-14 text-lg"
            placeholder={t('exams.finalAnswerPlaceholder')}
          />
        </div>
      );
    }

    // Subjective / Essay / Definition / Math Problem / Proof / Handwritten / Image Response
    const requiresUpload = Boolean(
      q.requiresPaperUpload || ['image_response', 'handwritten', 'IMAGE_SUBMISSION', 'WORKED_SOLUTION', 'PROOF'].includes(qType)
    );

    return (
      <div className="space-y-6">
        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">
            {qType === 'definition'
              ? t('exams.definitionLabel')
              : qType === 'proof' || qType === 'PROOF'
                ? t('exams.proofLabel')
                : t('exams.stepsLabel')}
          </label>
          <textarea
            value={currentAns.textAnswer || ''}
            onChange={e => saveAnswerState(q.id, { textAnswer: e.target.value })}
            className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none min-h-[160px] text-base"
            dir="auto"
            placeholder={t('exams.stepsPlaceholder')}
          />
        </div>

        {(requiresUpload || qType === 'math_problem' || qType === 'essay') && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <h4 className="font-bold text-sm text-slate-800">
              {requiresUpload ? t('exams.uploadRequiredLabel') : t('exams.uploadOptionalLabel')}
            </h4>
            <SolutionPaperUploader
              studentId={user!.uid}
              questionId={q.id}
              pages={paperPagesByQ[q.id] || []}
              onPagesChange={pages => handlePaperPagesChange(q.id, pages)}
              disabled={isSubmitting}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-hidden">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <h1 className="font-bold font-cairo text-sm sm:text-base text-slate-800 truncate">
              {getLocalizedField(exam.title, exam.titleEn, language)}
            </h1>
            <span className="hidden xs:inline-block text-[11px] sm:text-xs bg-primary-50 text-primary-700 font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md shrink-0">
              {t('exams.variantModel', { code: attempt.variantCode || 'A' })}
            </span>
            <span className="text-xs bg-slate-100 text-slate-600 px-2.5 py-1 rounded-md hidden md:inline-block shrink-0 tabular-nums">
              {t('exams.questionProgress', { current: currentIndex + 1, total: questions.length })}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-5 shrink-0">
            <span
              className={cn(
                'hidden sm:inline-flex items-center gap-1 text-xs font-medium',
                isOnline ? 'text-emerald-600' : 'text-amber-600'
              )}
            >
              {isOnline ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
              {isOnline ? t('exams.autosaveOnline') : t('exams.autosaveLocal')}
            </span>

            <div
              className={cn(
                'flex items-center gap-1.5 font-mono font-bold text-sm sm:text-lg tabular-nums',
                timeLeft < 300 ? 'text-danger-600 font-black' : 'text-slate-700'
              )}
            >
              <Clock className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              {formatTime(timeLeft)}
            </div>

            <Button
              onClick={() => setShowConfirmModal(true)}
              disabled={isSubmitting}
              className="min-h-[40px] h-10 px-3 sm:px-4 text-xs sm:text-sm bg-slate-900 hover:bg-slate-800 shrink-0"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : t('exams.finishAndSubmit')}
            </Button>
          </div>
        </div>
        {syncMessage && (
          <div className="bg-amber-50 border-t border-amber-200 px-4 py-1.5 text-center text-xs font-bold text-amber-800">
            {syncMessage}
          </div>
        )}
      </header>

      {/* Main Content */}
      <div className="flex-1 max-w-7xl mx-auto w-full flex flex-col md:flex-row pb-10 md:pb-0">
        <div className="flex-1 p-3 sm:p-4 md:p-8">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-6 md:p-10 min-h-[420px] sm:min-h-[500px] flex flex-col">
            <div className="flex justify-between items-start gap-2 mb-5 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-800 tabular-nums">
                  {t('exams.questionHeading', { current: currentIndex + 1, total: questions.length })}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {t('exams.marksAllocated', { marks: currentQ.examQuestion.marks })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleReview(q.id)}
                className={cn(
                  'min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0',
                  markedForReview[q.id]
                    ? 'bg-warning-100 text-warning-700'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                <Flag className="w-4 h-4" />
                <span className="hidden xs:inline">
                  {markedForReview[q.id] ? t('exams.markedForReview') : t('exams.markForReview')}
                </span>
              </button>
            </div>

            <div className="prose prose-slate prose-base sm:prose-lg max-w-none font-medium text-slate-800 mb-6 sm:mb-8">
              <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                {getLocalizedField(q.questionText, q.questionTextEn, language)}
              </ReactMarkdown>
            </div>

            <div className="flex-1">{renderQuestionInput()}</div>

            <div className="grid grid-cols-3 md:flex items-center justify-between gap-2 mt-8 sm:mt-10 pt-5 border-t border-slate-100">
              <Button
                variant="outline"
                onClick={() => setCurrentIndex((p) => Math.max(0, p - 1))}
                disabled={currentIndex === 0}
                className="min-h-[44px] h-11 gap-1.5 px-3 sm:px-6 text-xs sm:text-sm"
              >
                <ArrowRight className="w-4 h-4 shrink-0 ltr:rotate-180" /> {t('exams.previous')}
              </Button>

              <Button
                variant="outline"
                onClick={() => setShowMobileMap(true)}
                className="md:hidden min-h-[44px] h-11 gap-1 px-2 text-xs tabular-nums"
              >
                <LayoutGrid className="w-4 h-4 shrink-0" /> ({currentIndex + 1}/{questions.length})
              </Button>

              {currentIndex < questions.length - 1 ? (
                <Button
                  onClick={() => setCurrentIndex((p) => Math.min(questions.length - 1, p + 1))}
                  className="min-h-[44px] h-11 gap-1.5 px-3 sm:px-6 text-xs sm:text-sm bg-primary-600 hover:bg-primary-700"
                >
                  {t('exams.next')} <ArrowLeft className="w-4 h-4 shrink-0 ltr:rotate-180" />
                </Button>
              ) : (
                <Button
                  onClick={() => setShowConfirmModal(true)}
                  className="min-h-[44px] h-11 gap-1.5 px-3 sm:px-6 text-xs sm:text-sm bg-success-600 hover:bg-success-700"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4 shrink-0" />
                  )}
                  {t('exams.finish')}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Desktop Sidebar Map */}
        <div className="w-full md:w-80 border-s border-slate-200 bg-white p-6 overflow-y-auto hidden md:block">
          <h3 className="font-bold text-slate-800 mb-4 font-cairo">{t('exams.questionMap')}</h3>
          <div className="grid grid-cols-5 gap-2">
            {questions.map((item, idx) => {
              const isAnswered = isAnswerFilled(answers[item.question.id]);
              const isMarked = markedForReview[item.question.id];
              const isCurrent = currentIndex === idx;

              let btnClass = 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100';
              if (isCurrent) btnClass = 'ring-2 ring-primary-500 ring-offset-2 border-primary-500 bg-primary-50 text-primary-700 font-bold';
              else if (isMarked) btnClass = 'bg-warning-100 border-warning-300 text-warning-800 font-bold';
              else if (isAnswered) btnClass = 'bg-success-50 border-success-200 text-success-700 font-bold';

              return (
                <button
                  key={item.examQuestion.id}
                  onClick={() => setCurrentIndex(idx)}
                  className={cn('w-10 h-10 rounded-lg border flex items-center justify-center text-sm transition-all', btnClass)}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="mt-8 space-y-2.5 text-sm text-slate-600">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-success-50 border border-success-200" />{' '}
              {t('exams.answeredCount', { count: Object.values(answers).filter(isAnswerFilled).length })}
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-slate-50 border border-slate-200" /> {t('exams.unanswered')}
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-warning-100 border border-warning-300" /> {t('exams.markedForReview')}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Map Drawer */}
      {showMobileMap && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-end md:hidden">
          <div className="bg-white w-full rounded-t-3xl p-5 pb-safe space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">{t('exams.questionMap')}</h3>
              <button
                type="button"
                aria-label={t('exams.closeQuestionMap')}
                onClick={() => setShowMobileMap(false)}
                className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {questions.map((item, idx) => {
                const isAnswered = isAnswerFilled(answers[item.question.id]);
                const isMarked = markedForReview[item.question.id];
                const isCurrent = currentIndex === idx;
                return (
                  <button
                    key={item.examQuestion.id}
                    onClick={() => {
                      setCurrentIndex(idx);
                      setShowMobileMap(false);
                    }}
                    className={cn(
                      'min-h-[44px] h-11 rounded-lg border text-sm font-bold',
                      isCurrent ? 'border-primary-600 bg-primary-50 text-primary-700' : isMarked ? 'bg-warning-100 border-warning-300' : isAnswered ? 'bg-success-50 border-success-200 text-success-700' : 'bg-slate-50 border-slate-200'
                    )}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Submit Modal (replaces window.confirm) */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900">
              {t('exams.confirmSubmitTitle')}
            </h3>
            <p className="text-sm text-slate-600">
              {t('exams.confirmSubmitDesc', {
                answered: Object.values(answers).filter(isAnswerFilled).length,
                total: questions.length,
              })}
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
              <Button variant="outline" onClick={() => setShowConfirmModal(false)} disabled={isSubmitting} className="min-h-[44px] w-full sm:w-auto">
                {t('exams.backToReview')}
              </Button>
              <Button
                onClick={() => {
                  setShowConfirmModal(false);
                  executeSubmit(attempt.id, exam, questions, answersRef.current);
                }}
                disabled={isSubmitting}
                className="min-h-[44px] w-full sm:w-auto bg-success-600 hover:bg-success-700"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : t('exams.confirmSubmitNow')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
