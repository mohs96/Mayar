import React, { useState, useEffect, useMemo } from 'react';
import { useAuthStore } from '../../store/authStore';
import { Card, CardContent } from '../../components/ui/Card';
import {
  Loader2,
  Award,
  ArrowLeft,
  PlayCircle,
  Bot,
  BookOpen,
  Sparkles,
  AlertTriangle,
  Flame,
  Zap,
  Star,
  Database,
  CheckSquare,
  TrendingUp,
  TrendingDown,
  Minus,
  Compass,
  CheckCircle2,
  RotateCcw,
  Clock,
} from 'lucide-react';
import { questionBankService } from '../../services/questionBankService';
import { examService } from '../../services/examService';
import { masteryService, TopicMastery } from '../../services/masteryService';
import { streakService } from '../../services/streakService';
import { recommendationService } from '../../services/recommendationService';
import { progressService } from '../../services/progressService';
import { curriculumService } from '../../services/curriculumService';
import { mistakeService } from '../../services/mistakeService';
import { textbookService } from '../../services/textbookService';
import { flashcardService } from '../../services/flashcardService';
import {
  StudentStats,
  Attempt,
  Question,
  Lesson,
  Textbook,
  StudentTextbookProgress,
} from '../../types';
import { Link } from 'react-router-dom';
import { Button, cn } from '../../components/ui/Button';
import { toSafeMillis } from '../../lib/dateUtils';
import { getStudentPersona } from '../../lib/genderPersona';
import { MathMarkdown } from '../../components/ui/MathMarkdown';

type SectionKey =
  | 'stats'
  | 'attempts'
  | 'masteries'
  | 'streak'
  | 'dailyPlan'
  | 'mistakes'
  | 'ministerial'
  | 'lesson'
  | 'textbook'
  | 'flashcards';

const SECTION_LABELS: Record<SectionKey, string> = {
  stats: 'إحصاءات الأسئلة',
  attempts: 'سجل الاختبارات',
  masteries: 'مستوى الإتقان',
  streak: 'أيام الالتزام',
  dailyPlan: 'خطة اليوم',
  mistakes: 'الأخطاء للمراجعة',
  ministerial: 'سؤال اليوم الوزاري',
  lesson: 'آخر درس',
  textbook: 'الكتاب المنهجي',
  flashcards: 'البطاقات الذكية',
};

function formatStreakDays(days: number): string {
  if (days <= 0) return 'لا توجد أيام متتالية بعد';
  if (days === 1) return 'يوم واحد متتالٍ';
  if (days === 2) return 'يومان متتاليان';
  if (days <= 10) return `${days} أيام متتالية`;
  return `${days} يوماً متتالياً`;
}

export function StudentDashboard() {
  const { user } = useAuthStore();
  const [stats, setStats] = useState<StudentStats | null>(null);
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [masteries, setMasteries] = useState<TopicMastery[] | null>(null);
  const [dailyPlan, setDailyPlan] = useState<any>(null);
  const [streak, setStreak] = useState<{ currentStreak: number; longestStreak: number } | null>(
    null
  );
  const [trend, setTrend] = useState<'improving' | 'stable' | 'declining' | 'insufficient_data'>(
    'insufficient_data'
  );
  const [lastLesson, setLastLesson] = useState<Lesson | null>(null);
  const [lastLessonChapterTitle, setLastLessonChapterTitle] = useState<string>('');
  const [dailyMinisterialQ, setDailyMinisterialQ] = useState<Question | null>(null);
  const [unresolvedMistakesCount, setUnresolvedMistakesCount] = useState<number | null>(null);
  const [dueFlashcardsCount, setDueFlashcardsCount] = useState<number | null>(null);
  const [totalFlashcardsCount, setTotalFlashcardsCount] = useState<number | null>(null);
  const [activeTextbook, setActiveTextbook] = useState<Textbook | null>(null);
  const [textbookProgress, setTextbookProgress] = useState<StudentTextbookProgress | null>(null);
  const [failedSections, setFailedSections] = useState<Partial<Record<SectionKey, boolean>>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName),
    [user?.gender, user?.fullName]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      const uid = user?.uid || user?.id;
      if (!uid) {
        if (!cancelled) setIsLoading(false);
        return;
      }

      if (!cancelled) {
        setIsLoading(true);
        setFailedSections({});
      }

      const nextErrors: Partial<Record<SectionKey, boolean>> = {};

      const [
        stRes,
        attRes,
        masteriesRes,
        streakRes,
        recPlanRes,
        mistakeStatsRes,
        ministerialRes,
        chaptersRes,
        studentProgressRes,
        tbListRes,
        tbProgRes,
        flashcardsRes,
        reviewsRes,
      ] = await Promise.allSettled([
        questionBankService.getStudentStats(uid),
        examService.getUserAttempts(uid),
        masteryService.calculateTopicMastery(uid),
        streakService.calculateStreak(uid),
        recommendationService.getDailyStudyPlan(uid, []),
        mistakeService.getMistakeStats(uid),
        questionBankService.getQuestions({ isMinisterial: true, status: 'published' }),
        curriculumService.getChapters(false),
        progressService.getStudentProgress(uid),
        textbookService.getTextbooks(),
        textbookService.getAllStudentProgress(uid),
        flashcardService.getFlashcards({ status: 'published' }),
        flashcardService.getStudentReviews(uid),
      ]);

      if (cancelled) return;

      if (stRes.status === 'fulfilled') {
        setStats(stRes.value);
      } else {
        console.error('Failed to load student stats:', stRes.reason);
        setStats(null);
        nextErrors.stats = true;
      }

      if (attRes.status === 'fulfilled') {
        setAttempts(attRes.value.filter((a) => a.status === 'submitted'));
      } else {
        console.error('Failed to load user attempts:', attRes.reason);
        setAttempts(null);
        nextErrors.attempts = true;
      }

      if (masteriesRes.status === 'fulfilled') {
        setMasteries(masteriesRes.value);
        setTrend(masteryService.getPerformanceTrend(uid, masteriesRes.value));
      } else {
        console.error('Failed to load topic mastery:', masteriesRes.reason);
        setMasteries(null);
        setTrend('insufficient_data');
        nextErrors.masteries = true;
      }

      if (streakRes.status === 'fulfilled') {
        setStreak(streakRes.value);
      } else {
        console.error('Failed to load streak:', streakRes.reason);
        setStreak(null);
        nextErrors.streak = true;
      }

      if (recPlanRes.status === 'fulfilled') {
        setDailyPlan(recPlanRes.value);
      } else {
        console.error('Failed to load daily study plan:', recPlanRes.reason);
        setDailyPlan(null);
        nextErrors.dailyPlan = true;
      }

      if (mistakeStatsRes.status === 'fulfilled') {
        setUnresolvedMistakesCount(mistakeStatsRes.value.unresolvedMistakes);
      } else {
        console.error('Failed to load mistake stats:', mistakeStatsRes.reason);
        setUnresolvedMistakesCount(null);
        nextErrors.mistakes = true;
      }

      if (ministerialRes.status === 'fulfilled') {
        setDailyMinisterialQ(ministerialRes.value.length > 0 ? ministerialRes.value[0] : null);
      } else {
        console.error('Failed to load ministerial question:', ministerialRes.reason);
        setDailyMinisterialQ(null);
        nextErrors.ministerial = true;
      }

      if (flashcardsRes.status === 'fulfilled' && reviewsRes.status === 'fulfilled') {
        const publishedFlashcards = flashcardsRes.value;
        const flashcardReviews = reviewsRes.value;
        setTotalFlashcardsCount(publishedFlashcards.length);
        const dueCount = publishedFlashcards.filter((card) => {
          const rev = flashcardReviews[card.id];
          return !rev || rev.needsReview === true || rev.mastered !== true;
        }).length;
        setDueFlashcardsCount(dueCount);
      } else {
        if (flashcardsRes.status === 'rejected') {
          console.error('Failed to load flashcards:', flashcardsRes.reason);
        }
        if (reviewsRes.status === 'rejected') {
          console.error('Failed to load flashcard reviews:', reviewsRes.reason);
        }
        setTotalFlashcardsCount(null);
        setDueFlashcardsCount(null);
        nextErrors.flashcards = true;
      }

      if (tbListRes.status === 'fulfilled' && tbProgRes.status === 'fulfilled') {
        if (tbListRes.value.length > 0) {
          setActiveTextbook(tbListRes.value[0]);
          const prog = tbProgRes.value.find((p) => p.textbookId === tbListRes.value[0].id) || null;
          setTextbookProgress(prog);
        } else {
          setActiveTextbook(null);
          setTextbookProgress(null);
        }
      } else {
        if (tbListRes.status === 'rejected') {
          console.error('Failed to load textbooks:', tbListRes.reason);
        }
        if (tbProgRes.status === 'rejected') {
          console.error('Failed to load textbook progress:', tbProgRes.reason);
        }
        setActiveTextbook(null);
        setTextbookProgress(null);
        nextErrors.textbook = true;
      }

      if (chaptersRes.status === 'fulfilled' && studentProgressRes.status === 'fulfilled') {
        try {
          const chaptersList = chaptersRes.value;
          const studentProgressList = studentProgressRes.value;
          let resolvedLesson: Lesson | null = null;
          let resolvedChapterTitle = '';

          if (studentProgressList.length > 0) {
            const sortedProg = [...studentProgressList].sort(
              (a, b) => toSafeMillis(b.lastAccessedAt) - toSafeMillis(a.lastAccessedAt)
            );
            const latest = sortedProg[0];
            if (latest?.lessonId) {
              resolvedLesson = await curriculumService.getLesson(latest.lessonId);
              const matchedCh = chaptersList.find(
                (c) => c.id === (resolvedLesson?.chapterId || latest.chapterId)
              );
              resolvedChapterTitle = matchedCh?.title || '';
            }
          }

          if (!resolvedLesson && chaptersList.length > 0) {
            for (const ch of chaptersList) {
              const chLessons = await curriculumService.getLessonsByChapter(ch.id, false);
              if (chLessons.length > 0) {
                resolvedLesson = chLessons[0];
                resolvedChapterTitle = ch.title;
                break;
              }
            }
          }

          if (!cancelled) {
            setLastLesson(resolvedLesson);
            setLastLessonChapterTitle(resolvedChapterTitle);
          }
        } catch (err) {
          console.error('Failed to resolve last lesson:', err);
          if (!cancelled) {
            setLastLesson(null);
            setLastLessonChapterTitle('');
            nextErrors.lesson = true;
          }
        }
      } else {
        if (chaptersRes.status === 'rejected') {
          console.error('Failed to load chapters:', chaptersRes.reason);
        }
        if (studentProgressRes.status === 'rejected') {
          console.error('Failed to load student progress:', studentProgressRes.reason);
        }
        setLastLesson(null);
        setLastLessonChapterTitle('');
        nextErrors.lesson = true;
      }

      if (!cancelled) {
        setFailedSections(nextErrors);
        setIsLoading(false);
      }
    }

    loadData();
    return () => {
      cancelled = true;
    };
  }, [user, reloadToken]);

  const handleRetry = () => {
    setReloadToken((t) => t + 1);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        <p className="text-sm text-slate-600 font-cairo">جاري تجهيز مساحتك الدراسية...</p>
      </div>
    );
  }

  const failedKeys = (Object.keys(failedSections) as SectionKey[]).filter(
    (k) => failedSections[k]
  );
  const hasPartialErrors = failedKeys.length > 0;
  const allCoreFailed =
    Boolean(failedSections.stats) &&
    Boolean(failedSections.attempts) &&
    Boolean(failedSections.masteries) &&
    Boolean(failedSections.dailyPlan) &&
    Boolean(failedSections.mistakes) &&
    Boolean(failedSections.flashcards);

  if (allCoreFailed) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4">
        <Card className="border-danger-200 bg-danger-50/40">
          <CardContent className="p-6 sm:p-8 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-danger-600 mx-auto" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-black font-cairo text-slate-900">
                تعذّر تحميل بيانات لوحة الطالب
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                حدث خطأ أثناء جلب بياناتك الدراسية. لم تُعتَبر بياناتك صفراً ولم تُفقد أي معلومات محفوظة.
              </p>
            </div>
            <Button onClick={handleRetry} className="min-h-[44px] gap-2">
              <RotateCcw className="w-4 h-4" />
              إعادة المحاولة
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const masteryUnavailable = Boolean(failedSections.masteries) && Boolean(failedSections.stats);
  const overallMasteryPercentage =
    masteries && masteries.length > 0
      ? Math.round(masteries.reduce((acc, m) => acc + m.accuracy, 0) / masteries.length)
      : !failedSections.stats && stats
      ? stats.successRate
      : !failedSections.masteries
      ? 0
      : null;

  const TrendIcon =
    trend === 'improving'
      ? TrendingUp
      : trend === 'declining'
      ? TrendingDown
      : trend === 'insufficient_data'
      ? Clock
      : Minus;
  const trendLabel = failedSections.masteries
    ? 'غير متاح مؤقتاً'
    : trend === 'improving'
    ? 'في تحسّن'
    : trend === 'declining'
    ? 'يحتاج مراجعة'
    : trend === 'stable'
    ? 'أداء مستقر'
    : 'قيد التقييم';
  const trendNote =
    !failedSections.masteries && trend === 'insufficient_data'
      ? 'قيد التقييم — نحتاج إلى مزيد من إجاباتك لقياس تقدمك.'
      : null;
  const trendClass = failedSections.masteries
    ? 'text-slate-500'
    : trend === 'improving'
    ? 'text-success-700'
    : trend === 'declining'
    ? 'text-warning-700'
    : trend === 'stable'
    ? 'text-slate-700'
    : 'text-slate-500';

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Partial Load Failure Alert (never silently fakes zeros) */}
      {hasPartialErrors && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-warning-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-warning-700 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-950 leading-relaxed">
              <strong className="font-bold">تعذّر تحميل بعض الأقسام:</strong>{' '}
              {failedKeys.map((k) => SECTION_LABELS[k]).join('، ')}. تم إخفاء الأرقام غير المتاحة بدلاً من عرض أصفار غير دقيقة.
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetry}
            className="min-h-[40px] border-amber-300 bg-white text-amber-950 hover:bg-amber-100/60 shrink-0 gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            إعادة المحاولة
          </Button>
        </div>
      )}

      {/* Header: Welcome & Commitment Streak */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-black font-cairo text-slate-900 leading-snug">
            {persona.welcomeHeadline}
          </h1>
          <p className="text-slate-600 text-sm mt-1 leading-relaxed">
            {persona.welcomeSubline}
          </p>
        </div>

        <div className="flex items-center gap-2.5 bg-warning-50 border border-amber-200 px-3.5 py-2.5 rounded-2xl shrink-0 self-start sm:self-auto">
          <Flame className="w-5 h-5 text-warning-600 shrink-0" />
          <div className="text-xs leading-tight">
            {failedSections.streak || !streak ? (
              <span className="font-bold text-amber-950">تعذّر تحميل عداد الالتزام</span>
            ) : (
              <>
                <span className="font-bold text-amber-950 tabular-nums">
                  {formatStreakDays(streak.currentStreak)}
                </span>
                <span className="text-amber-800 block mt-0.5">{persona.streakMotivation}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Primary Row: Resume Last Lesson (2/3) + Student Progress Summary (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Resume Last Lesson Hero */}
        <Card
          className={cn(
            'lg:col-span-2 border-transparent bg-gradient-to-br text-white shadow-sm overflow-hidden',
            persona.heroCardGradient
          )}
        >
          <CardContent className="p-5 sm:p-7 flex flex-col justify-between h-full gap-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-white/80 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <PlayCircle className="w-4 h-4" />
                  {persona.resumePrompt}
                </span>
                {lastLessonChapterTitle && (
                  <span className="truncate">{lastLessonChapterTitle}</span>
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-black font-cairo text-white leading-snug">
                {lastLesson ? lastLesson.title : persona.resumeFallbackTitle}
              </h2>
              <p className="text-xs sm:text-sm text-white/80 leading-relaxed max-w-xl">
                {lastLesson
                  ? 'أكمل الشرح والأمثلة والبطاقات المرتبطة بهذا الدرس مباشرةً من حيث توقفت.'
                  : persona.resumeFallbackSub}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link
                to={lastLesson ? `/student/lesson/${lastLesson.id}` : '/student/curriculum'}
                className="w-full sm:w-auto"
              >
                <Button className="w-full sm:w-auto min-h-[44px] bg-white text-slate-900 hover:bg-slate-100 font-bold gap-2">
                  <BookOpen className="w-4 h-4" />
                  {lastLesson ? 'استكمال الدرس الآن' : 'استكشاف المنهج'}
                </Button>
              </Link>
              <Link to="/student/curriculum" className="w-full sm:w-auto">
                <Button
                  variant="outline"
                  className="w-full sm:w-auto min-h-[44px] bg-white/10 text-white border-white/25 hover:bg-white/20 hover:border-white/40 font-semibold gap-1.5"
                >
                  تصفح المنهج
                  <ArrowLeft className="w-4 h-4" />
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Student Progress Summary Card */}
        <Card className="bg-surface-card">
          <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">{persona.masteryTitle}</span>
                <Award className="w-5 h-5 text-primary-600 shrink-0" />
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <div className="text-3xl sm:text-4xl font-black font-cairo text-slate-900 tabular-nums">
                  {masteryUnavailable || overallMasteryPercentage === null
                    ? '—'
                    : `${overallMasteryPercentage}%`}
                </div>
                <span className={cn('inline-flex items-center gap-1 text-xs font-bold', trendClass)}>
                  <TrendIcon className="w-3.5 h-3.5" />
                  {trendLabel}
                </span>
              </div>

              {!masteryUnavailable && overallMasteryPercentage !== null ? (
                <div
                  className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden"
                  role="progressbar"
                  aria-valuenow={Math.min(overallMasteryPercentage, 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="نسبة الإتقان العامة"
                >
                  <div
                    className="bg-primary-600 h-full rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(overallMasteryPercentage, 100)}%` }}
                  />
                </div>
              ) : (
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden" aria-hidden="true" />
              )}

              <p className="text-xs text-slate-600 leading-relaxed">
                {failedSections.masteries
                  ? 'تعذّر تحميل بيانات الإتقان حالياً. أعد المحاولة للاطلاع على نسبتك الفعلية.'
                  : trendNote
                  ? trendNote
                  : masteries && masteries.length > 0 && overallMasteryPercentage !== null
                  ? persona.masterySummary(masteries.length, overallMasteryPercentage)
                  : persona.masteryEmptyNote}
              </p>
            </div>

            <Link
              to="/student/progress"
              className="inline-flex items-center justify-between text-xs font-bold text-primary-700 hover:text-primary-800 pt-2 border-t border-slate-100 min-h-[36px]"
            >
              <span>تقدّمي وتحليلاتي الكاملة</span>
              <ArrowLeft className="w-4 h-4" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Quick Access Row: Questions · Exams · AI Tutor · Curriculum */}
      <section aria-label="الوصول السريع">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Link
            to="/student/questions"
            className="min-h-[68px] p-3.5 sm:p-4 rounded-2xl border border-border-hairline bg-surface-card hover:border-primary-300 hover:bg-primary-50/30 transition-colors duration-150 flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 font-cairo truncate">
                بنك الأسئلة
              </div>
              <div className="text-[11px] text-slate-500 truncate">منهجية ووزارية</div>
            </div>
          </Link>

          <Link
            to="/student/exams"
            className="min-h-[68px] p-3.5 sm:p-4 rounded-2xl border border-border-hairline bg-surface-card hover:border-primary-300 hover:bg-primary-50/30 transition-colors duration-150 flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-success-700 flex items-center justify-center shrink-0">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 font-cairo truncate">
                الامتحانات
              </div>
              <div className="text-[11px] text-slate-500 truncate tabular-nums">
                {failedSections.attempts || attempts === null
                  ? 'غير متاح حالياً'
                  : `${attempts.length} منجز`}
              </div>
            </div>
          </Link>

          <Link
            to="/student/ai-tutor"
            className="min-h-[68px] p-3.5 sm:p-4 rounded-2xl border border-border-hairline bg-surface-card hover:border-primary-300 hover:bg-primary-50/30 transition-colors duration-150 flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 font-cairo truncate">
                المعلم الذكي
              </div>
              <div className="text-[11px] text-slate-500 truncate">شرح وإرشاد فوري</div>
            </div>
          </Link>

          <Link
            to="/student/ministerial"
            className="min-h-[68px] p-3.5 sm:p-4 rounded-2xl border border-border-hairline bg-surface-card hover:border-amber-300 hover:bg-warning-50/40 transition-colors duration-150 flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-warning-50 text-warning-700 flex items-center justify-center shrink-0">
              <Star className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 font-cairo truncate">
                الوزاريات
              </div>
              <div className="text-[11px] text-slate-500 truncate">أسئلة السنوات السابقة</div>
            </div>
          </Link>
        </div>
      </section>

      {/* Action Focus Row: Mistakes · Due Flashcards · Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        {/* Mistakes Needing Review */}
        <Card>
          <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">أخطاء تحتاج مراجعة</span>
                {failedSections.mistakes || unresolvedMistakesCount === null ? (
                  <AlertTriangle className="w-5 h-5 text-warning-600 shrink-0" />
                ) : unresolvedMistakesCount > 0 ? (
                  <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-success-600 shrink-0" />
                )}
              </div>

              <div className="text-2xl sm:text-3xl font-black font-cairo text-slate-900 tabular-nums">
                {failedSections.mistakes || unresolvedMistakesCount === null
                  ? 'تعذّر التحميل'
                  : unresolvedMistakesCount > 0
                  ? `${unresolvedMistakesCount} أخطاء`
                  : 'لا توجد أخطاء'}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {failedSections.mistakes || unresolvedMistakesCount === null
                  ? 'لم نتمكن من قراءة دفتر الأخطاء حالياً. لا يعني ذلك خلو سجلك من الأخطاء.'
                  : unresolvedMistakesCount > 0
                  ? persona.weaknessHasItems(unresolvedMistakesCount)
                  : persona.weaknessEmpty}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <Link to="/student/mistakes" className="block">
                <Button variant="outline" size="sm" className="w-full min-h-[40px] text-xs font-bold">
                  دفتر أخطائي
                </Button>
              </Link>
              <Link to="/student/adaptive-practice" className="block">
                <Button size="sm" className="w-full min-h-[40px] text-xs font-bold">
                  تدريب تكيفي
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Due Flashcards */}
        <Card>
          <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">البطاقات المستحقة</span>
                <Zap className="w-5 h-5 text-warning-600 shrink-0" />
              </div>

              <div className="text-2xl sm:text-3xl font-black font-cairo text-slate-900 tabular-nums">
                {failedSections.flashcards ||
                totalFlashcardsCount === null ||
                dueFlashcardsCount === null
                  ? 'تعذّر التحميل'
                  : totalFlashcardsCount === 0
                  ? 'لا توجد بعد'
                  : dueFlashcardsCount > 0
                  ? `${dueFlashcardsCount} بطاقة`
                  : 'مُراجعة بالكامل'}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {failedSections.flashcards ||
                totalFlashcardsCount === null ||
                dueFlashcardsCount === null
                  ? 'تعذّر جلب حالة البطاقات الذكية حالياً. جرّب إعادة المحاولة لاحقاً.'
                  : totalFlashcardsCount === 0
                  ? 'ستظهر هنا بطاقات القوانين والمراجعة السريعة فور نشرها.'
                  : dueFlashcardsCount > 0
                  ? `من أصل ${totalFlashcardsCount} بطاقة منشورة للمراجعة السريعة قبل الامتحان.`
                  : `أتممت مراجعة جميع البطاقات (${totalFlashcardsCount}) بنجاح.`}
              </p>
            </div>

            <Link to="/student/flashcards" className="block pt-1">
              <Button variant="outline" size="sm" className="w-full min-h-[40px] text-xs font-bold gap-1.5">
                <Zap className="w-3.5 h-3.5 text-warning-600" />
                {dueFlashcardsCount !== null && dueFlashcardsCount > 0
                  ? 'مراجعة البطاقات الآن'
                  : 'فتح البطاقات الذكية'}
              </Button>
            </Link>
          </CardContent>
        </Card>

        {/* Real Activity Snapshot */}
        <Card>
          <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">ملخص نشاطك</span>
                <TrendingUp className="w-5 h-5 text-primary-600 shrink-0" />
              </div>

              <div className="divide-y divide-slate-100">
                <div className="flex items-center justify-between py-2 first:pt-0">
                  <span className="text-xs text-slate-600">الأسئلة المحلولة</span>
                  <span className="text-base font-black text-slate-900 tabular-nums">
                    {failedSections.stats ? '—' : stats?.questionsAnswered ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span className="text-xs text-slate-600">نسبة النجاح العامة</span>
                  <span className="text-base font-black text-success-700 tabular-nums">
                    {failedSections.stats ? '—' : `${stats?.successRate ?? 0}%`}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 last:pb-0">
                  <span className="text-xs text-slate-600">الاختبارات المنجزة</span>
                  <span className="text-base font-black text-primary-700 tabular-nums">
                    {failedSections.attempts || attempts === null ? '—' : attempts.length}
                  </span>
                </div>
              </div>
            </div>

            <Link
              to="/student/achievements"
              className="inline-flex items-center justify-between text-xs font-bold text-slate-700 hover:text-primary-700 pt-2 border-t border-slate-100 min-h-[36px]"
            >
              <span>الإنجازات والنقاط</span>
              <ArrowLeft className="w-4 h-4" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Today's Plan + Ministerial Question of the Day */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Today's Plan */}
        <Card className="overflow-hidden">
          <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 text-sm font-bold font-cairo text-slate-900">
                  <Compass className="w-4 h-4 text-primary-600 shrink-0" />
                  <span>خطة اليوم</span>
                </div>
                <Link
                  to="/student/study-plan"
                  className="text-xs font-bold text-primary-700 hover:text-primary-800 inline-flex items-center gap-1"
                >
                  الخطة الكاملة
                  <ArrowLeft className="w-3.5 h-3.5" />
                </Link>
              </div>

              {failedSections.dailyPlan ? (
                <div className="rounded-xl border border-amber-200 bg-warning-50/70 p-4 text-xs text-amber-950 space-y-2">
                  <p className="font-bold">تعذّر تحميل خطة اليوم حالياً.</p>
                  <p className="leading-relaxed">
                    لم نتمكن من جلب توصيتك المخصصة؛ يمكنك إعادة المحاولة أو فتح صفحة الخطة الدراسية مباشرة.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-primary-700">
                      {persona.aiCoachQuestion}
                    </p>
                    <h3 className="text-base font-bold font-cairo text-slate-900 leading-snug">
                      {dailyPlan?.message || persona.aiCoachFallback}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {persona.aiCoachDesc}
                    </p>
                  </div>

                  {(dailyPlan?.lesson || dailyPlan?.questionCount) && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 divide-y divide-slate-200/70 text-xs">
                      {dailyPlan?.lesson && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <span className="text-slate-600 truncate">
                            مراجعة درس:{' '}
                            <strong className="text-slate-900">{dailyPlan.lesson.title}</strong>
                          </span>
                          <Link
                            to={`/student/lesson/${dailyPlan.lesson.id}`}
                            className="font-bold text-primary-700 shrink-0 hover:underline"
                          >
                            فتح
                          </Link>
                        </div>
                      )}
                      {dailyPlan?.questionCount && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <span className="text-slate-600">
                            هدف التدريب:{' '}
                            <strong className="text-slate-900 tabular-nums">
                              {dailyPlan.questionCount} أسئلة
                            </strong>
                          </span>
                          <Link
                            to="/student/adaptive-practice"
                            className="font-bold text-primary-700 shrink-0 hover:underline"
                          >
                            بدء
                          </Link>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <Link to="/student/adaptive-practice" className="block">
                <Button className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  {persona.isFemale ? 'ابدئي التدريب التكيفي' : 'ابدأ التدريب التكيفي'}
                </Button>
              </Link>
              <Link to="/student/ai-tutor" className="block">
                <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                  <Bot className="w-4 h-4" />
                  استشارة المعلم الذكي
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Daily Ministerial Question */}
        {failedSections.ministerial ? (
          <Card className="border-amber-200 bg-warning-50/40">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold font-cairo text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-warning-700 shrink-0" />
                  <span>سؤال اليوم الوزاري</span>
                </div>
                <p className="text-sm text-amber-900 leading-relaxed">
                  تعذّر تحميل سؤال اليوم الوزاري حالياً. يمكنك إعادة المحاولة أو تصفح الأسئلة الوزارية مباشرة.
                </p>
              </div>
              <Link to="/student/ministerial">
                <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                  فتح الأسئلة الوزارية
                  <ArrowLeft className="w-4 h-4" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : dailyMinisterialQ ? (
          <Card className="bg-warning-50/40 border-amber-200/90">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-amber-200/70 pb-3">
                  <div className="flex items-center gap-2 text-sm font-bold font-cairo text-amber-950">
                    <Star className="w-4 h-4 text-warning-600 shrink-0" />
                    <span>سؤال اليوم الوزاري</span>
                  </div>
                  <span className="text-xs font-medium text-amber-900 truncate tabular-nums">
                    {[
                      dailyMinisterialQ.sourceYear ? `وزاري ${dailyMinisterialQ.sourceYear}` : '',
                      dailyMinisterialQ.topic || '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                <div className="text-slate-900 text-sm sm:text-base leading-relaxed line-clamp-4">
                  <MathMarkdown content={dailyMinisterialQ.questionText} className="prose-sm" />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/60">
                <Link
                  to="/student/ministerial"
                  className="text-xs font-semibold text-amber-900 hover:underline"
                >
                  جميع الوزاريات
                </Link>
                <Link to={`/student/question/${dailyMinisterialQ.id}`}>
                  <Button
                    size="sm"
                    className="min-h-[40px] bg-warning-600 hover:bg-warning-700 text-white text-xs font-bold gap-1.5"
                  >
                    حل السؤال الآن
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold font-cairo text-slate-900">
                  <Star className="w-4 h-4 text-warning-600 shrink-0" />
                  <span>الأسئلة الوزارية</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  تصفح الأسئلة الوزارية المصنّفة حسب الفصول والسنوات للتدريب على نمط الامتحان الرسمي.
                </p>
              </div>
              <Link to="/student/ministerial">
                <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                  فتح الأسئلة الوزارية
                  <ArrowLeft className="w-4 h-4" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Official Textbook & Reading Progress */}
      {activeTextbook && (
        <Card>
          <CardContent className="p-5 sm:p-6 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-5">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-primary-50 text-primary-700 flex items-center justify-center shrink-0">
                <BookOpen className="w-6 h-6" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-medium text-slate-500">
                  الكتاب المنهجي الرسمي · {activeTextbook.edition || 'طبعة معتمدة'}
                </div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 font-cairo truncate">
                  {activeTextbook.title}
                </h3>
                <p className="text-xs text-slate-600">
                  {textbookProgress && textbookProgress.lastReadPage > 0
                    ? persona.textbookPageStatus(
                        textbookProgress.lastReadPage,
                        activeTextbook.totalPages
                      )
                    : persona.textbookIntro}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <div className="hidden sm:block text-left pl-2 min-w-[96px]">
                <div className="text-[11px] font-medium text-slate-500">نسبة القراءة</div>
                <div className="text-lg font-black text-primary-700 tabular-nums">
                  {textbookProgress?.progressPercent || 0}%
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
                <Link
                  to={`/student/textbooks/${activeTextbook.id}?page=${textbookProgress?.lastReadPage || 1}`}
                  className="block"
                >
                  <Button className="w-full min-h-[42px] text-xs font-bold px-4 gap-1.5">
                    <BookOpen className="w-4 h-4" />
                    <span>
                      {textbookProgress && textbookProgress.lastReadPage > 1
                        ? 'متابعة القراءة'
                        : 'فتح الكتاب'}
                    </span>
                  </Button>
                </Link>
                <Link to="/student/textbooks" className="block">
                  <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold">
                    المكتبة
                  </Button>
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
