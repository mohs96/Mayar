import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { examService } from '../../services/examService';
import { Attempt, Exam, StudentAnswer, ExamQuestion, Question } from '../../types';
import { Card, CardContent } from '../../components/ui/Card';
import {
  Loader2,
  ArrowRight,
  CheckCircle,
  XCircle,
  Clock,
  Trophy,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Lock,
  Image as ImageIcon,
} from 'lucide-react';
import { cn } from '../../components/ui/Button';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import { useTranslation, getLocalizedField } from '../../i18n';

export function ExamResult() {
  const { id } = useParams<{ id: string }>();
  const { t, language } = useTranslation();
  const dateLocale = language === 'en' ? 'en-US' : 'ar-IQ';

  const orderArrow = language === 'en' ? ' → ' : ' ← ';

  const mapDisplayAnswer = (val?: string | string[] | null): string => {
    if (!val) return '';
    if (Array.isArray(val)) return val.map((v) => mapDisplayAnswer(v)).join(orderArrow);
    if (val === 'صح') return t('exams.trueOption');
    if (val === 'خطأ') return t('exams.falseOption');
    return val;
  };

  const [isLoading, setIsLoading] = useState(true);
  const [hiddenState, setHiddenState] = useState<{ reason: string; summary: any } | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [exam, setExam] = useState<Exam | null>(null);
  const [details, setDetails] = useState<Array<{ examQuestion: ExamQuestion; question: Question; answer: StudentAnswer | null; submission: any | null }>>([]);
  const [expandedReview, setExpandedReview] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        if (!id) return;
        const att = await examService.getAttempt(id);
        if (!att) throw new Error('Attempt not found');

        const secureData = await examService.getSecureExamResult(att.examId, id);
        if (secureData.hiddenResult) {
          setExam(secureData.exam);
          setHiddenState({
            reason: secureData.reason || t('exams.resultHiddenFallback'),
            summary: secureData.attemptSummary,
          });
        } else {
          setExam(secureData.exam);
          setAttempt(secureData.attempt || att);
          setDetails(secureData.details || []);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [id]);

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  if (hiddenState) {
    return (
      <div className="max-w-2xl mx-auto py-12 space-y-6">
        <Link to="/student/exams" className="flex items-center gap-2 text-slate-500 hover:text-primary-600 text-sm font-medium">
          <ArrowRight className="w-4 h-4 ltr:rotate-180" /> {t('exams.backToExams')}
        </Link>
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="p-10 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <Lock className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold font-cairo text-slate-900">
              {exam ? getLocalizedField(exam.title, exam.titleEn, language) : ''}
            </h2>
            <p className="text-amber-900 font-medium leading-relaxed">{hiddenState.reason}</p>
            {hiddenState.summary?.submittedAt && (
              <p className="text-xs text-slate-500">
                {t('exams.submissionReceivedAt', {
                  date: new Date(hiddenState.summary.submittedAt).toLocaleString(dateLocale),
                })}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!attempt || !exam) {
    return <div className="text-center py-20 text-slate-500">{t('exams.resultNotAvailable')}</div>;
  }

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    if (m > 0 && s > 0) return t('exams.minutesAndSeconds', { m, s });
    if (m > 0) return t('exams.minutesOnly', { m });
    return t('exams.secondsOnly', { s });
  };

  const pendingTeacher = attempt.gradingStatus === 'PENDING_TEACHER' || attempt.gradingStatus === 'PARTIALLY_GRADED';

  return (
    <div className="space-y-8 max-w-4xl mx-auto pb-20">
      <div className="flex items-center justify-between">
        <Link to="/student/exams" className="flex items-center gap-2 text-slate-500 hover:text-primary-600 transition-colors text-sm font-medium">
          <ArrowRight className="w-4 h-4 ltr:rotate-180" /> {t('exams.backToExams')}
        </Link>
        <span className={cn('px-3 py-1 rounded-full text-xs font-bold', pendingTeacher ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}>
          {pendingTeacher ? t('exams.pendingTeacherBadge') : t('exams.approvedBadge')}
        </span>
      </div>

      <Card className="overflow-hidden border-0 shadow-lg ring-1 ring-slate-200/50">
        <div className={cn('h-3 w-full', pendingTeacher ? 'bg-amber-500' : attempt.passed ? 'bg-success-500' : 'bg-danger-500')} />
        <CardContent className="p-8 md:p-12 text-center relative">
          <div className={cn('w-24 h-24 mx-auto rounded-full flex items-center justify-center mb-6 shadow-xl', pendingTeacher ? 'bg-amber-100 text-amber-700' : attempt.passed ? 'bg-success-100 text-success-600' : 'bg-danger-100 text-danger-600')}>
            {pendingTeacher ? <Clock className="w-12 h-12" /> : attempt.passed ? <Trophy className="w-12 h-12" /> : <AlertTriangle className="w-12 h-12" />}
          </div>

          <h1 className="text-3xl md:text-4xl font-black font-cairo text-slate-900 mb-2">
            {pendingTeacher
              ? t('exams.initialScoreHeading')
              : attempt.passed
                ? t('exams.passedHeading')
                : t('exams.failedHeading')}
          </h1>
          <p className="text-lg text-slate-500 mb-2">
            {getLocalizedField(exam.title, exam.titleEn, language)}
          </p>
          {attempt.teacherNotes && (
            <p className="text-sm text-primary-800 bg-primary-50 border border-primary-100 rounded-xl p-3 max-w-xl mx-auto mb-6">
              <strong>{t('exams.teacherNote')}</strong> {attempt.teacherNotes}
            </p>
          )}

          <div className="inline-block bg-slate-50 rounded-3xl p-2 border border-slate-100 shadow-sm mb-8">
            <div className="flex items-center gap-4 px-6 py-4">
              <div className="text-center px-4">
                <p className="text-sm font-medium text-slate-500 mb-1">{t('exams.percentage')}</p>
                <p className={cn('text-4xl font-bold font-mono', attempt.passed ? 'text-success-600' : 'text-danger-600')}>
                  {attempt.percentage}%
                </p>
              </div>
              <div className="w-px h-12 bg-slate-200" />
              <div className="text-center px-4">
                <p className="text-sm font-medium text-slate-500 mb-1">{t('exams.score')}</p>
                <p className="text-2xl font-bold font-mono text-slate-800">
                  {attempt.earnedMarks} <span className="text-lg text-slate-400">/ {attempt.totalMarks}</span>
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-w-3xl mx-auto">
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <Clock className="w-5 h-5 text-slate-400 mx-auto mb-2" />
              <p className="text-xs text-slate-500 mb-1">{t('exams.timeSpent')}</p>
              <p className="font-bold text-slate-800">{formatTime(attempt.durationSeconds || 0)}</p>
            </div>
            <div className="bg-success-50 p-4 rounded-2xl border border-success-100">
              <CheckCircle className="w-5 h-5 text-success-500 mx-auto mb-2" />
              <p className="text-xs text-success-600/70 mb-1">{t('exams.correctCount')}</p>
              <p className="font-bold text-success-700">{attempt.correctAnswers}</p>
            </div>
            <div className="bg-danger-50 p-4 rounded-2xl border border-danger-100">
              <XCircle className="w-5 h-5 text-danger-500 mx-auto mb-2" />
              <p className="text-xs text-danger-600/70 mb-1">{t('exams.wrongCount')}</p>
              <p className="font-bold text-danger-700">{attempt.wrongAnswers}</p>
            </div>
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <AlertTriangle className="w-5 h-5 text-slate-400 mx-auto mb-2" />
              <p className="text-xs text-slate-500 mb-1">{t('exams.skippedCount')}</p>
              <p className="font-bold text-slate-800">{attempt.skippedQuestions}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h2 className="text-2xl font-bold font-cairo text-slate-800 border-b border-slate-200 pb-2">
          {t('exams.breakdownTitle')}
        </h2>

        {details.map(({ examQuestion, question, answer, submission }, idx) => {
          const maxM = Number(answer?.maxMarks || examQuestion.marks || question.defaultMarks || 10);
          const earnedM = Number(answer?.earnedMarks || 0);
          const isPendingQ = answer?.gradingStatus === 'PENDING_TEACHER';
          const isCorrect = Boolean(answer?.isCorrect);
          const isExpanded = expandedReview === question.id;
          const localizedQText = getLocalizedField(question.questionText, question.questionTextEn, language);
          const localizedSol = getLocalizedField(question.solution, question.solutionEn, language);
          const localizedExp = getLocalizedField(question.explanation, question.explanationEn, language);

          return (
            <Card
              key={examQuestion.id}
              className={cn(
                'overflow-hidden border',
                isPendingQ ? 'border-amber-200' : isCorrect ? 'border-success-200' : 'border-danger-200'
              )}
            >
              <div
                className="p-4 sm:p-5 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 min-h-[56px]"
                onClick={() => setExpandedReview(isExpanded ? null : question.id)}
              >
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <div className={cn('w-8 h-8 rounded-full flex items-center justify-center shrink-0 font-bold text-xs sm:text-sm', isPendingQ ? 'bg-amber-100 text-amber-800' : isCorrect ? 'bg-success-100 text-success-700' : 'bg-danger-100 text-danger-700')}>
                    {idx + 1}
                  </div>
                  <p className="font-medium text-sm sm:text-base text-slate-800 line-clamp-1">{localizedQText}</p>
                </div>
                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <span className={cn('text-xs sm:text-sm font-bold tabular-nums', isPendingQ ? 'text-amber-700' : isCorrect ? 'text-success-600' : 'text-danger-600')}>
                    {isPendingQ ? t('exams.pendingGrading') : `${earnedM} / ${maxM}`}
                  </span>
                  {isExpanded ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                </div>
              </div>

              {isExpanded && (
                <div className="px-5 pb-5 pt-3 border-t border-slate-100 bg-white space-y-4">
                  <div className="prose prose-slate max-w-none font-medium text-slate-800 bg-slate-50 p-4 rounded-xl">
                    <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                      {localizedQText}
                    </ReactMarkdown>
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50 space-y-1">
                      <p className="text-xs text-slate-500 font-bold">{t('exams.yourAnswer')}</p>
                      <p className="font-medium text-slate-800">
                        {mapDisplayAnswer(answer?.selectedAnswer) ||
                          answer?.textAnswer ||
                          (answer?.orderingAnswer ? answer.orderingAnswer.join(orderArrow) : '') ||
                          (answer?.matchingAnswer ? JSON.stringify(answer.matchingAnswer) : '') ||
                          (submission?.pages?.length ? t('exams.attachedAsPapers') : t('exams.notAnswered'))}
                      </p>
                      {submission?.pages?.length > 0 && (
                        <div className="flex gap-2 pt-2">
                          {submission.pages.map((p: any, pIdx: number) => (
                            <a key={pIdx} href={p.originalUrl} target="_blank" rel="noreferrer" className="text-xs text-primary-600 flex items-center gap-1 underline">
                              <ImageIcon className="w-3.5 h-3.5" /> {t('exams.paperLabel', { index: pIdx + 1 })}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>

                    {exam.showCorrectAnswers && (
                      <div className="p-4 rounded-xl border border-success-100 bg-success-50/50">
                        <p className="text-xs text-success-600 font-bold mb-1">{t('exams.correctAnswerLabel')}</p>
                        <p className="font-medium text-success-800">
                          {Array.isArray(question.correctAnswer)
                            ? question.correctAnswer.map((v) => mapDisplayAnswer(String(v))).join(orderArrow)
                            : mapDisplayAnswer(question.correctAnswer ? String(question.correctAnswer) : '') ||
                              t('exams.referToSolutionBelow')}
                        </p>
                      </div>
                    )}
                  </div>

                  {answer?.teacherFeedback && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
                      <strong>{t('exams.teacherNote')}</strong> {answer.teacherFeedback}
                      {answer.mistakeCategory && (
                        <span className="ms-2 text-xs px-2 py-0.5 bg-white rounded border border-amber-300">
                          {t('exams.mistakeType', { category: answer.mistakeCategory })}
                        </span>
                      )}
                    </div>
                  )}

                  {exam.showCorrectAnswers && (localizedSol || localizedExp) && (
                    <div className="bg-primary-50/30 p-5 rounded-xl border border-primary-100">
                      <h4 className="font-bold text-primary-900 mb-2 font-cairo">
                        {t('exams.modelSolutionHeading')}
                      </h4>
                      <div className="prose prose-sm max-w-none text-slate-700">
                        <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                          {localizedSol || localizedExp || ''}
                        </ReactMarkdown>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
