import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  HelpCircle,
  Layers,
  ListChecks,
  Loader2,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import type {
  ExerciseDetailResponse,
  ExerciseSolution,
} from '../../../shared/curriculumTypes';
import { TextbookPortalLayout } from '../../components/curriculum/TextbookPortalLayout';
import { VerifiedFaqsPanel } from '../../components/curriculum/VerifiedFaqsPanel';
import { MiyarStudioDrawer } from '../../components/studio/MiyarStudioDrawer';
import { StepPaywallCard } from '../../components/subscription/StepPaywallCard';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import {
  CurriculumApiError,
  fetchExerciseDetail,
  formatExercisePillLabel,
  getDifficultyLabel,
  getRecordedSolutionVote,
  getSolutionCasChecked,
  getSolutionCommonMistake,
  getSolutionFinalAnswer,
  getStepCasChecked,
  getStepWhyText,
  recordSolutionVote,
  voteOnSolution,
} from '../../services/universalCurriculumService';

export interface AskTutorContext {
  exerciseId: string;
  exerciseCode?: string | null;
  solutionId?: string;
  stepNumber?: number;
  stepTitle?: string;
  topic?: string;
  question: string;
  textbookId?: string | null;
}

interface ExerciseSolutionPageProps {
  /** Optional Phase 4 hook: intercept "اسأل المعلم الذكي" to open an inline Drawer instead of navigating. */
  onAskTutor?: (context: AskTutorContext) => void;
}

type ViewMode = 'all' | 'progressive';

export function ExerciseSolutionPage({ onAskTutor }: ExerciseSolutionPageProps) {
  const { exerciseId } = useParams<{ exerciseId: string }>();
  const navigate = useNavigate();

  const [data, setData] = useState<ExerciseDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedSolutionId, setSelectedSolutionId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('all');
  const [revealedCount, setRevealedCount] = useState<number>(1);
  const [openWhyKeys, setOpenWhyKeys] = useState<Set<string>>(new Set());

  const [voteMap, setVoteMap] = useState<Record<string, { up: number; down: number }>>({});
  const [userVote, setUserVote] = useState<'up' | 'down' | null>(null);
  const [voting, setVoting] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerQuestion, setDrawerQuestion] = useState('');
  const [drawerStep, setDrawerStep] = useState<string | undefined>(undefined);

  const loadExercise = () => {
    if (!exerciseId) return;
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    fetchExerciseDetail(exerciseId, controller.signal)
      .then((res) => {
        setData(res);
        const primary =
          res.solutions.find((s) => s.is_primary) || res.solutions[0] || null;
        setSelectedSolutionId(primary ? primary.id : null);
        setRevealedCount(1);
        setOpenWhyKeys(new Set());
        setVoteFeedback(null);
        const initialVotes: Record<string, { up: number; down: number }> = {};
        for (const s of res.solutions) {
          initialVotes[s.id] = { up: Number(s.upvotes || 0), down: Number(s.downvotes || 0) };
        }
        setVoteMap(initialVotes);
        setLoading(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setError(
          err instanceof CurriculumApiError
            ? err.message
            : 'تعذر تحميل تفاصيل التمرين وحله الموثّق.'
        );
        setLoading(false);
      });
    return () => controller.abort();
  };

  useEffect(() => {
    const cancel = loadExercise();
    return cancel;
  }, [exerciseId]);

  const activeSolution: ExerciseSolution | null = useMemo(() => {
    if (!data?.solutions?.length) return null;
    if (selectedSolutionId) {
      const found = data.solutions.find((s) => s.id === selectedSolutionId);
      if (found) return found;
    }
    return data.solutions[0];
  }, [data?.solutions, selectedSolutionId]);

  useEffect(() => {
    if (!activeSolution) {
      setUserVote(null);
      return;
    }
    setUserVote(getRecordedSolutionVote(activeSolution.id));
    setVoteFeedback(null);
    setRevealedCount(1);
    setOpenWhyKeys(new Set());
  }, [activeSolution?.id]);

  const siblingNav = useMemo(() => {
    if (!data?.siblings?.length || !data.exercise) {
      return { prev: null, next: null, index: -1 };
    }
    const idx = data.siblings.findIndex((s) => s.id === data.exercise.id);
    return {
      prev: idx > 0 ? data.siblings[idx - 1] : null,
      next: idx >= 0 && idx < data.siblings.length - 1 ? data.siblings[idx + 1] : null,
      index: idx,
    };
  }, [data?.siblings, data?.exercise]);

  const isAccessLocked = Boolean(data?.accessGate?.locked);
  const steps = activeSolution?.steps || [];
  const visibleSteps = isAccessLocked
    ? steps.slice(0, data?.accessGate?.previewStepsAllowed || 1)
    : viewMode === 'progressive'
      ? steps.slice(0, revealedCount)
      : steps;
  const totalSteps = isAccessLocked
    ? Math.max(steps.length, data?.accessGate?.totalStepsCount || steps.length)
    : steps.length;
  const finalAnswer = activeSolution && !isAccessLocked ? getSolutionFinalAnswer(activeSolution) : '';
  const commonMistake = activeSolution && !isAccessLocked ? getSolutionCommonMistake(activeSolution) : '';
  const solutionCasChecked = activeSolution ? getSolutionCasChecked(activeSolution) : false;
  const currentVotes = activeSolution
    ? voteMap[activeSolution.id] || {
        up: Number(activeSolution.upvotes || 0),
        down: Number(activeSolution.downvotes || 0),
      }
    : { up: 0, down: 0 };

  const toggleWhy = (key: string) => {
    setOpenWhyKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleVote = async (direction: 'up' | 'down') => {
    if (!activeSolution || voting || userVote) return;
    setVoting(true);
    setVoteFeedback(null);
    try {
      const res = await voteOnSolution(activeSolution.id, direction);
      setVoteMap((prev) => ({
        ...prev,
        [activeSolution.id]: { up: res.upvotes, down: res.downvotes },
      }));
      recordSolutionVote(activeSolution.id, direction);
      setUserVote(direction);
      setVoteFeedback('شكراً لتقييمك! يساعدنا هذا في تحسين وضوح الحلول.');
    } catch (err) {
      setVoteFeedback(
        err instanceof CurriculumApiError
          ? err.message
          : 'تعذر تسجيل التصويت حالياً، يرجى المحاولة لاحقاً.'
      );
    } finally {
      setVoting(false);
    }
  };

  const handleAskTutor = (stepInfo?: { stepNumber: number; stepTitle: string }) => {
    if (!data) return;
    const exerciseLabel = formatExercisePillLabel(
      data.exercise.exercise_code,
      data.exercise.order_index
    );
    const topicTitle = [data.textbook?.title, data.unit?.title].filter(Boolean).join(' — ');
    const prompt = stepInfo
      ? `أحتاج شرحاً أبسط للخطوة ${stepInfo.stepNumber} (${stepInfo.stepTitle}) في التمرين ${exerciseLabel}: ${data.exercise.title || ''}`
      : `أريد شرحاً وتوضيحاً إضافياً للتمرين ${exerciseLabel}${data.exercise.title ? ` (${data.exercise.title})` : ''} من درس ${data.unit?.title || ''}`;

    const ctx: AskTutorContext = {
      exerciseId: data.exercise.id,
      exerciseCode: data.exercise.exercise_code,
      solutionId: activeSolution?.id,
      stepNumber: stepInfo?.stepNumber,
      stepTitle: stepInfo?.stepTitle,
      topic: topicTitle || undefined,
      question: prompt.trim(),
      textbookId: data.textbook?.id ?? null,
    };

    if (onAskTutor) {
      onAskTutor(ctx);
      return;
    }

    if (ctx.textbookId) {
      setDrawerQuestion(ctx.question);
      setDrawerStep(
        stepInfo ? `الخطوة ${stepInfo.stepNumber}: ${stepInfo.stepTitle}` : undefined
      );
      setDrawerOpen(true);
      return;
    }

    const params = new URLSearchParams();
    if (ctx.topic) params.set('topic', ctx.topic);
    params.set('question', ctx.question);
    params.set('exerciseId', ctx.exerciseId);
    navigate(`/student/ai-tutor?${params.toString()}`);
  };

  const exerciseLabel = data
    ? formatExercisePillLabel(data.exercise.exercise_code, data.exercise.order_index)
    : 'تمرين';
  const difficultyMeta = getDifficultyLabel(data?.exercise.difficulty);
  const ministerialLabel = data?.exercise.is_ministerial
    ? [
        'وزاري',
        data.exercise.source_year ? String(data.exercise.source_year) : null,
        data.exercise.source_round || null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  return (
    <TextbookPortalLayout
      activeTextbookId={data?.textbook?.id}
      pageTitle={data ? `${exerciseLabel} · ${data.unit?.title || data.textbook?.title || 'حل موثّق'}` : 'حل التمرين'}
    >
      {loading ? (
        <div className="flex min-h-[45vh] flex-col items-center justify-center gap-3 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF]">
          <Loader2 className="h-7 w-7 animate-spin text-[#4D3C82]" />
          <p className="text-sm font-medium text-[#5E5875]">جاري تحميل نص التمرين والحل الموثّق...</p>
        </div>
      ) : error || !data ? (
        <div className="rounded-2xl border border-[#E8D2CE] bg-[#FFFFFF] p-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDF2F0] text-[#9A3C2E]">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h1 className="font-cairo text-lg font-bold text-[#231B42]">تعذر فتح هذا التمرين</h1>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5E5875]">
            {error || 'التمرين المطلوب غير موجود أو تم أرشفته.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => loadExercise()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3E306B]"
            >
              <RefreshCw className="h-4 w-4" />
              <span>إعادة المحاولة</span>
            </button>
            <Link
              to="/library"
              className="inline-flex items-center gap-2 rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#4D3C82] hover:bg-[#F8F7FC]"
            >
              العودة للمكتبة
            </Link>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[920px] space-y-6">
          {/* Top Breadcrumb: الكتاب > الفصل > البند > مجموعة التمارين > رقم السؤال */}
          <nav
            aria-label="مسار التمرين"
            className="flex flex-wrap items-center gap-1.5 text-xs text-[#6B6682]"
          >
            {data.textbook ? (
              <Link
                to={`/curriculum/textbooks/${encodeURIComponent(data.textbook.id)}`}
                className="font-semibold text-[#4D3C82] hover:underline"
              >
                {data.textbook.title}
              </Link>
            ) : (
              <Link to="/library" className="font-semibold text-[#4D3C82] hover:underline">
                المكتبة
              </Link>
            )}

            {data.breadcrumbs
              .filter((b) => b.type === 'unit' || b.type === 'problem_set')
              .map((crumb) => (
                <React.Fragment key={`${crumb.type}-${crumb.id}`}>
                  <ChevronLeft className="h-3.5 w-3.5 shrink-0 text-[#A29BB8]" />
                  {data.textbook ? (
                    <Link
                      to={`/curriculum/textbooks/${encodeURIComponent(data.textbook.id)}`}
                      className="max-w-[200px] truncate hover:text-[#4D3C82] hover:underline"
                      title={crumb.title}
                    >
                      {crumb.unit_code ? `[${crumb.unit_code}] ` : ''}
                      {crumb.title}
                    </Link>
                  ) : (
                    <span className="max-w-[200px] truncate">{crumb.title}</span>
                  )}
                </React.Fragment>
              ))}

            <ChevronLeft className="h-3.5 w-3.5 shrink-0 text-[#A29BB8]" />
            <span className="font-bold text-[#231B42] tabular-nums">{exerciseLabel}</span>
          </nav>

          {/* Compact Sibling Exercise Switcher Strip */}
          {data.siblings.length > 1 ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] p-2">
              {siblingNav.prev ? (
                <Link
                  to={`/curriculum/exercises/${encodeURIComponent(siblingNav.prev.id)}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E3F0] bg-[#F8F7FC] px-2.5 py-1.5 text-xs font-semibold text-[#2B224C] transition-colors hover:border-[#C9C2E3] hover:text-[#4D3C82]"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">التمرين السابق</span>
                </Link>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-medium text-[#A9A3BD]">
                  <ChevronRight className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">السابق</span>
                </span>
              )}

              <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1">
                {data.siblings.map((sib) => {
                  const active = sib.id === data.exercise.id;
                  return (
                    <Link
                      key={sib.id}
                      to={`/curriculum/exercises/${encodeURIComponent(sib.id)}`}
                      className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
                        active
                          ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                          : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                      }`}
                    >
                      {formatExercisePillLabel(sib.exercise_code, sib.order_index)}
                    </Link>
                  );
                })}
              </div>

              {siblingNav.next ? (
                <Link
                  to={`/curriculum/exercises/${encodeURIComponent(siblingNav.next.id)}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E3F0] bg-[#F8F7FC] px-2.5 py-1.5 text-xs font-semibold text-[#2B224C] transition-colors hover:border-[#C9C2E3] hover:text-[#4D3C82]"
                >
                  <span className="hidden sm:inline">التمرين التالي</span>
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-medium text-[#A9A3BD]">
                  <span className="hidden sm:inline">التالي</span>
                  <ChevronLeft className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
          ) : null}

          {/* Problem Statement Card */}
          <article className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 shadow-[0_2px_14px_-4px_rgba(77,60,130,0.06)] sm:p-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-lg bg-[#4D3C82] px-3 py-1 font-cairo text-sm font-bold text-white tabular-nums">
                  {exerciseLabel}
                </span>

                <span
                  className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-semibold ${difficultyMeta.className}`}
                >
                  {difficultyMeta.label}
                </span>

                {ministerialLabel ? (
                  <span className="inline-flex items-center rounded-lg border border-[#ECC99A] bg-[#FDF4E7] px-2.5 py-1 text-xs font-semibold text-[#5C3408] tabular-nums">
                    {ministerialLabel}
                  </span>
                ) : null}

                {data.exercise.marks ? (
                  <span className="rounded-lg border border-[#E5E3F0] bg-[#F8F7FC] px-2.5 py-1 text-xs font-medium text-[#5E5875] tabular-nums">
                    {data.exercise.marks} درجات
                  </span>
                ) : null}
              </div>

              {data.textbook ? (
                <Link
                  to={`/curriculum/textbooks/${encodeURIComponent(data.textbook.id)}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#5E5875] hover:text-[#4D3C82]"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>فهرس الكتاب</span>
                </Link>
              ) : null}
            </div>

            {data.exercise.title ? (
              <h1 className="mb-3 font-cairo text-xl font-bold text-[#231B42] sm:text-2xl break-words">
                <MathMarkdown inline forceDir="rtl" content={data.exercise.title} />
              </h1>
            ) : null}

            <div className="rounded-xl border border-[#ECEAF4] bg-[#FAF9FE] p-4 text-[16px] leading-relaxed text-[#1F1B30] sm:p-5">
              <MathMarkdown forceDir="rtl" content={data.exercise.statement} />
            </div>

            {data.exercise.source_label ? (
              <p className="mt-3 text-xs text-[#6B6682]">
                المصدر: {data.exercise.source_label}
              </p>
            ) : null}

            {/* Solution Method Tabs (when multiple methods exist) */}
            {data.solutions.length > 1 ? (
              <div className="mt-6 border-t border-[#F0EEF7] pt-5">
                <p className="mb-2.5 text-xs font-semibold text-[#6B6682]">
                  اختر طريقة الحل ({data.solutions.length} طرق معتمدة):
                </p>
                <div className="flex flex-wrap gap-2" role="tablist" aria-label="طرق الحل">
                  {data.solutions.map((sol) => {
                    const isSelected = activeSolution?.id === sol.id;
                    return (
                      <button
                        key={sol.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setSelectedSolutionId(sol.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                          isSelected
                            ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                            : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                        }`}
                      >
                        <span>
                          <MathMarkdown inline forceDir="rtl" content={sol.method_title || ''} />
                        </span>
                        {sol.is_verified ? (
                          <CheckCircle2
                            className={`h-3.5 w-3.5 ${
                              isSelected ? 'text-[#C5F3DA]' : 'text-[#1F7A4D]'
                            }`}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </article>

          {/* No Solution Empty State */}
          {!activeSolution ? (
            <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] px-6 py-12 text-center">
              <h2 className="font-cairo text-lg font-bold text-[#231B42]">
                الحل الموثّق قيد الإضافة لهذا التمرين
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5E5875]">
                يمكنك حالياً طلب شرح تفصيلي خطوة بخطوة مباشرة من المعلم الذكي.
              </p>
              <button
                type="button"
                onClick={() => handleAskTutor()}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3E306B]"
              >
                <MessageSquareText className="h-4 w-4 text-[#F0B775]" />
                <span>اسأل المعلم الذكي عن هذا التمرين</span>
              </button>
            </section>
          ) : (
            <>
              {/* Step-by-Step Controls Header */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-cairo text-lg font-bold text-[#231B42] break-words">
                    <MathMarkdown
                      inline
                      forceDir="rtl"
                      content={activeSolution.method_title || 'الحل التفصيلي خطوة بخطوة'}
                    />
                  </h2>
                  {activeSolution.author_label ? (
                    <p className="mt-0.5 text-xs text-[#6B6682]">
                      إعداد ومراجعة: {activeSolution.author_label}
                    </p>
                  ) : null}
                </div>

                {totalSteps > 1 ? (
                  <div className="inline-flex shrink-0 self-start rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setViewMode('progressive');
                        setRevealedCount(1);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        viewMode === 'progressive'
                          ? 'bg-[#4D3C82] text-white'
                          : 'text-[#5E5875] hover:bg-[#F8F7FC] hover:text-[#231B42]'
                      }`}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      <span>وضع التفكير التدريجي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('all')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        viewMode === 'all'
                          ? 'bg-[#4D3C82] text-white'
                          : 'text-[#5E5875] hover:bg-[#F8F7FC] hover:text-[#231B42]'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>إظهار الحل كاملاً</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Progressive Progress Bar */}
              {viewMode === 'progressive' && totalSteps > 1 ? (
                <div className="flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#ECEAF4]">
                    <div
                      className="h-full rounded-full bg-[#4D3C82] transition-all duration-300"
                      style={{ width: `${Math.round((revealedCount / totalSteps) * 100)}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-[#4D3C82] tabular-nums">
                    {revealedCount} من {totalSteps}
                  </span>
                </div>
              ) : null}

              {/* Vertical Step-by-Step Cards */}
              <ol className="space-y-4">
                {visibleSteps.map((step, idx) => {
                  const stepKey = `${activeSolution.id}-${step.step_number || idx + 1}-${idx}`;
                  const whyText = getStepWhyText(step);
                  const isWhyOpen = openWhyKeys.has(stepKey);
                  const casChecked = getStepCasChecked(step);
                  const displayStepNum = idx + 1;

                  return (
                    <li
                      key={stepKey}
                      className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 shadow-[0_2px_10px_-4px_rgba(77,60,130,0.04)] sm:p-6"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="inline-flex items-center rounded-md bg-[#F0EDF8] px-2.5 py-1 text-xs font-bold text-[#4D3C82] tabular-nums">
                            الخطوة {displayStepNum} من {totalSteps}
                          </span>
                          <h3 className="font-cairo text-base font-bold text-[#231B42] min-w-0 leading-snug break-words">
                            <MathMarkdown inline forceDir="rtl" content={step.title || ''} />
                          </h3>
                        </div>

                        {casChecked ? (
                          <span
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1C5D3B]"
                            title="تم التحقق من هذه الخطوة رمزياً"
                          >
                            <span className="h-2 w-2 rounded-full bg-[#1F7A4D]" />
                            <span>تحقق رمزي</span>
                          </span>
                        ) : null}
                      </div>

                      {step.body ? (
                        <div className="text-[15px] leading-relaxed text-[#2C2640]">
                          <MathMarkdown forceDir="rtl" content={step.body} />
                        </div>
                      ) : null}

                      {step.math_latex ? (
                        <div
                          dir="ltr"
                          className="miyar-math-card-box mt-3 overflow-x-auto rounded-xl border border-[#ECEAF4] bg-[#F8F7FC] px-4 py-3 text-center"
                        >
                          <MathMarkdown
                            forceDir="ltr"
                            content={step.math_latex}
                            mathOnlyDisplay
                          />
                        </div>
                      ) : null}

                      {/* Collapsible "لماذا هذه الخطوة؟" Lavender Chip + Quick Step Ask */}
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        {whyText ? (
                          <button
                            type="button"
                            onClick={() => toggleWhy(stepKey)}
                            aria-expanded={isWhyOpen}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              isWhyOpen
                                ? 'border-[#8B85C9] bg-[#EAE6F7] text-[#3D2E6B]'
                                : 'border-[#DDD8EE] bg-[#F5F3FB] text-[#4D3C82] hover:border-[#8B85C9] hover:bg-[#ECE8F8]'
                            }`}
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>لماذا هذه الخطوة؟</span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${
                                isWhyOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() =>
                            handleAskTutor({
                              stepNumber: displayStepNum,
                              stepTitle: step.title,
                            })
                          }
                          className="text-xs font-medium text-[#6B6682] transition-colors hover:text-[#4D3C82] hover:underline"
                        >
                          استفسر عن هذه الخطوة
                        </button>
                      </div>

                      {whyText && isWhyOpen ? (
                        <div className="mt-3 rounded-xl border border-[#DDD8EE] bg-[#F7F5FC] px-4 py-3 text-sm leading-relaxed text-[#352C59]">
                          <MathMarkdown forceDir="rtl" content={whyText} />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>

              {/* High-Conversion Frosted Paywall Overlay directly below Step 1 */}
              {isAccessLocked && data.accessGate ? (
                <StepPaywallCard
                  accessGate={data.accessGate}
                  onUnlocked={() => loadExercise()}
                />
              ) : null}

              {/* Reveal Next Step CTA in Progressive Mode */}
              {!isAccessLocked && viewMode === 'progressive' && revealedCount < totalSteps ? (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setRevealedCount((c) => Math.min(totalSteps, c + 1))}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3E306B]"
                  >
                    <span>
                      إظهار الخطوة التالية ({revealedCount + 1} من {totalSteps})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevealedCount(totalSteps)}
                    className="rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#5E5875] hover:bg-[#FAF9FE] hover:text-[#231B42]"
                  >
                    عرض كل الخطوات
                  </button>
                </div>
              ) : null}

              {/* Final Answer + Common Mistake (shown in 'all' mode or once last step revealed) */}
              {(viewMode === 'all' || revealedCount >= totalSteps) &&
              (finalAnswer || commonMistake) ? (
                <section className="grid grid-cols-1 gap-4">
                  {finalAnswer ? (
                    <div className="rounded-2xl border border-[#C9BFE3] bg-[#F4F1FA] p-5 sm:p-6">
                      <div className="mb-2 flex items-center gap-2">
                        <CheckCircle2 className="h-5 w-5 text-[#4D3C82]" />
                        <h3 className="font-cairo text-base font-bold text-[#2D2254]">
                          الناتج النهائي
                        </h3>
                      </div>
                      <div className="text-base font-semibold leading-relaxed text-[#231B42] sm:text-lg">
                        <MathMarkdown forceDir="rtl" content={finalAnswer} />
                      </div>
                    </div>
                  ) : null}

                  {commonMistake ? (
                    <div className="rounded-2xl border border-[#ECC99A] bg-[#FDF6EB] p-5">
                      <div className="mb-1.5 flex items-center gap-2">
                        <AlertTriangle className="h-[18px] w-[18px] text-[#9A5B13]" />
                        <h3 className="font-cairo text-sm font-bold text-[#5C3408]">
                          انتبه للخطأ الشائع
                        </h3>
                      </div>
                      <div className="text-sm leading-relaxed text-[#4A2B0A]">
                        <MathMarkdown forceDir="rtl" content={commonMistake} />
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* Footer Verification, Voting & Ask AI Tutor Bar */}
              <footer className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)]">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-3">
                    {/* Verification Badges */}
                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                      {activeSolution.is_verified ? (
                        <span className="inline-flex items-center gap-1.5 text-[#1C5D3B]">
                          <CheckCircle2 className="h-4 w-4" />
                          <span>حل موثّق ومعتمد</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#5E5875]">
                          <ShieldCheck className="h-4 w-4 text-[#8B85C9]" />
                          <span>قيد المراجعة النهائية</span>
                        </span>
                      )}

                      {solutionCasChecked ? (
                        <span className="inline-flex items-center gap-1.5 text-[#4D3C82]">
                          <ShieldCheck className="h-4 w-4" />
                          <span>تحقق رمزي حتمي</span>
                        </span>
                      ) : null}
                    </div>

                    {/* Helpfulness Voting */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-xs font-medium text-[#5E5875]">
                        هل كان هذا الحل مفيداً؟
                      </span>
                      <button
                        type="button"
                        disabled={voting || Boolean(userVote)}
                        onClick={() => handleVote('up')}
                        aria-label="نعم، مفيد"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                          userVote === 'up'
                            ? 'border-[#B6DCC7] bg-[#EEF7F2] text-[#1C5D3B]'
                            : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE] disabled:opacity-60'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        <span>{currentVotes.up}</span>
                      </button>

                      <button
                        type="button"
                        disabled={voting || Boolean(userVote)}
                        onClick={() => handleVote('down')}
                        aria-label="يحتاج توضيحاً"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                          userVote === 'down'
                            ? 'border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]'
                            : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE] disabled:opacity-60'
                        }`}
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                        <span>{currentVotes.down}</span>
                      </button>
                    </div>

                    {voteFeedback ? (
                      <p className="text-xs font-medium text-[#4D3C82]">{voteFeedback}</p>
                    ) : null}
                  </div>

                  {/* Primary Ask AI Tutor Action */}
                  <button
                    type="button"
                    onClick={() => handleAskTutor()}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#3E306B]"
                  >
                    <MessageSquareText className="h-4 w-4 text-[#F0B775]" />
                    <span>اسأل المعلم الذكي عن هذه الخطوة</span>
                  </button>
                </div>
              </footer>
            </>
          )}

          {/* Verified Student FAQs Panel (Tier 1/2 high-hit Q&As) */}
          <VerifiedFaqsPanel
            textbookId={data.textbook?.id}
            lessonId={data.unit?.id}
            exerciseId={data.exercise.id}
          />

          {/* Optional Linked Flashcards Preview */}
          {data.flashcards.length > 0 ? (
            <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#8B85C9]" />
                  <h2 className="font-cairo text-sm font-bold text-[#231B42]">
                    بطاقات مراجعة مرتبطة ({data.flashcards.length})
                  </h2>
                </div>
                <Link
                  to="/student/flashcards"
                  className="text-xs font-semibold text-[#4D3C82] hover:underline"
                >
                  فتح البطاقات ←
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.flashcards.slice(0, 4).map((card) => (
                  <div
                    key={card.id}
                    className="rounded-xl border border-[#ECEAF4] bg-[#FAF9FE] p-3.5"
                  >
                    <p className="text-xs font-bold text-[#4D3C82]">
                      <MathMarkdown forceDir="rtl" content={card.front_prompt} inline />
                    </p>
                    <div className="mt-1.5 text-xs text-[#4A4561]">
                      <MathMarkdown forceDir="rtl" content={card.back_content} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}

      {/* Slide-Over Miyar Studio Drawer */}
      {data?.textbook?.id ? (
        <MiyarStudioDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          textbookId={data.textbook.id}
          unitId={data.unit?.id ?? null}
          exerciseId={data.exercise.id}
          initialQuestion={drawerQuestion}
          currentStep={drawerStep}
          headerSubtitle={`${exerciseLabel}${data.unit?.title ? ` · ${data.unit.title}` : ''}`}
        />
      ) : null}
    </TextbookPortalLayout>
  );
}
