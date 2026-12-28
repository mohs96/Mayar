import React, { useState, useEffect, useMemo } from 'react';
import { useAuthStore } from '../../store/authStore';
import { readStudyOsCache } from '../../services/studyOsService';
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
import { motion } from 'motion/react';
import { useTranslation, getLocalizedField } from '../../i18n';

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


export function StudentDashboard() {
  const { user } = useAuthStore();
  const { t, language } = useTranslation();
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
  const [lastLessonChapterTitleEn, setLastLessonChapterTitleEn] = useState<string>('');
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
    () => getStudentPersona(user?.gender, user?.fullName, language),
    [user?.gender, user?.fullName, language]
  );

  const formatStreakDays = (days: number): string => {
    if (days <= 0) return t('studentDashboard.streakEmpty');
    if (days === 1) return t('studentDashboard.streakOne');
    if (days === 2) return t('studentDashboard.streakTwo');
    if (days <= 10) return t('studentDashboard.streakDays', { count: days });
    return t('studentDashboard.streakDaysLong', { count: days });
  };

  const sectionLabelMap: Record<SectionKey, string> = {
    stats: t('studentDashboard.solvedQuestions'),
    attempts: t('studentDashboard.completedExams'),
    masteries: t('studentDashboard.overallMastery'),
    streak: t('studentDashboard.streakEmpty'),
    dailyPlan: t('studentDashboard.todayPlan'),
    mistakes: t('nav.mistakes'),
    ministerial: t('studentDashboard.dailyMinisterial'),
    lesson: t('curriculum.lessons'),
    textbook: t('studentDashboard.officialTextbook'),
    flashcards: t('nav.flashcards'),
  };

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
          let resolvedChapterTitleEn = '';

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
              resolvedChapterTitleEn = matchedCh?.titleEn || '';
            }
          }

          if (!resolvedLesson && chaptersList.length > 0) {
            for (const ch of chaptersList) {
              const chLessons = await curriculumService.getLessonsByChapter(ch.id, false);
              if (chLessons.length > 0) {
                resolvedLesson = chLessons[0];
                resolvedChapterTitle = ch.title;
                resolvedChapterTitleEn = ch.titleEn || '';
                break;
              }
            }
          }

          if (!cancelled) {
            setLastLesson(resolvedLesson);
            setLastLessonChapterTitle(resolvedChapterTitle);
            setLastLessonChapterTitleEn(resolvedChapterTitleEn);
          }
        } catch (err) {
          console.error('Failed to resolve last lesson:', err);
          if (!cancelled) {
            setLastLesson(null);
            setLastLessonChapterTitle('');
            setLastLessonChapterTitleEn('');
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
        setLastLessonChapterTitleEn('');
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
        <p className="text-sm text-slate-600 font-cairo">{t('studentDashboard.preparing')}</p>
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
                {t('studentDashboard.loadErrorTitle')}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {t('studentDashboard.loadErrorDesc')}
              </p>
            </div>
            <Button onClick={handleRetry} className="min-h-[44px] gap-2">
              <RotateCcw className="w-4 h-4" />
              {t('common.retry')}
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
    ? t('studentDashboard.trendUnavailable')
    : trend === 'improving'
    ? t('studentDashboard.trendImproving')
    : trend === 'declining'
    ? t('studentDashboard.trendDeclining')
    : trend === 'stable'
    ? t('studentDashboard.trendStable')
    : t('studentDashboard.trendEvaluating');
  const trendNote =
    !failedSections.masteries && trend === 'insufficient_data'
      ? t('studentDashboard.trendEvaluating')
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

  const textbookReadPercent = Math.min(Math.max(textbookProgress?.progressPercent || 0, 0), 100);
  const heroProgressValue =
    !masteryUnavailable && overallMasteryPercentage !== null
      ? Math.min(Math.max(overallMasteryPercentage, 0), 100)
      : textbookReadPercent;
  const heroProgressLabel =
    !masteryUnavailable && overallMasteryPercentage !== null
      ? t('studentDashboard.currentMasteryRate')
      : t('studentDashboard.textbookProgressRate');

  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - heroProgressValue / 100);

  const visibleMasteries = (masteries || []).slice(0, 5);

  const getMasteryTone = (accuracy: number) => {
    if (accuracy >= 75) {
      return {
        bar: 'bg-emerald-500',
        text: 'text-emerald-700 dark:text-emerald-300',
        bg: 'bg-emerald-50 dark:bg-emerald-500/15',
        label: t('studentDashboard.mastered'),
      };
    }
    if (accuracy >= 45) {
      return {
        bar: 'bg-amber-500',
        text: 'text-amber-700 dark:text-amber-300',
        bg: 'bg-amber-50 dark:bg-amber-500/15',
        label: t('studentDashboard.consolidating'),
      };
    }
    return {
      bar: 'bg-rose-500',
      text: 'text-rose-700 dark:text-rose-300',
      bg: 'bg-rose-50 dark:bg-rose-500/15',
      label: t('studentDashboard.needsReview'),
    };
  };

  const quickAccessItems = [
    {
      to: '/student/ministerial',
      label: t('nav.ministerial'),
      subtitle: t('studentDashboard.allMinisterial'),
      icon: Star,
      iconClass: 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400',
      hoverBorder: 'hover:border-amber-300 dark:hover:border-amber-500/40',
    },
    {
      to: '/student/questions',
      label: t('questions.bankTitle'),
      subtitle: t('nav.adaptivePractice'),
      icon: Database,
      iconClass: 'bg-primary-50 dark:bg-primary-500/15 text-primary-600 dark:text-primary-400',
      hoverBorder: 'hover:border-primary-300 dark:hover:border-primary-500/40',
    },
    {
      to: '/student/mistakes',
      label: t('nav.mistakes'),
      subtitle:
        failedSections.mistakes || unresolvedMistakesCount === null
          ? t('studentDashboard.mistakesLoadError')
          : unresolvedMistakesCount > 0
          ? t('studentDashboard.mistakesPending', { count: unresolvedMistakesCount })
          : t('studentDashboard.mistakesClean'),
      icon: AlertTriangle,
      iconClass: 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400',
      hoverBorder: 'hover:border-rose-300 dark:hover:border-rose-500/40',
    },
    {
      to: '/student/flashcards',
      label: t('nav.flashcards'),
      subtitle:
        failedSections.flashcards || dueFlashcardsCount === null
          ? t('studentDashboard.flashcardsLoadError')
          : dueFlashcardsCount > 0
          ? t('studentDashboard.flashcardsPending', {
              due: dueFlashcardsCount,
              total: totalFlashcardsCount ?? dueFlashcardsCount,
            })
          : t('studentDashboard.flashcardsDone', { total: totalFlashcardsCount ?? 0 }),
      icon: Zap,
      iconClass: 'bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400',
      hoverBorder: 'hover:border-violet-300 dark:hover:border-violet-500/40',
    },
    {
      to: activeTextbook
        ? `/student/textbooks/${activeTextbook.id}?page=${textbookProgress?.lastReadPage || 1}`
        : '/student/textbooks',
      label: t('studentDashboard.officialTextbook'),
      subtitle: activeTextbook ? `${textbookReadPercent}%` : t('studentDashboard.library'),
      icon: BookOpen,
      iconClass: 'bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400',
      hoverBorder: 'hover:border-sky-300 dark:hover:border-sky-500/40',
    },
  ];

  const cardMotion = (delay: number) => ({
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, ease: 'easeOut' as const, delay },
  });

  const studyOsCached = readStudyOsCache();

  return (
    <div className="space-y-4 sm:space-y-6 max-w-6xl mx-auto">
      {/* Study OS Quick Access Banner */}
      <Link
        to="/student/study-plan"
        className="block rounded-2xl bg-gradient-to-l from-[#4D3C82] to-[#362863] p-4 sm:p-5 text-white shadow-sm hover:shadow-md transition"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#F0B775]" />
            </div>
            <div>
              <div className="text-sm sm:text-base font-black flex items-center gap-2">
                <span>مهمتك اليوم — خطتك الذكية</span>
                {studyOsCached?.profile && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#F0B775] text-[#2D2352]">
                    المتوقع: {studyOsCached.scoreBreakdown.expectedScore}/100
                  </span>
                )}
              </div>
              <p className="text-xs text-white/80 mt-0.5">
                {studyOsCached?.profile
                  ? `أنجزت ${studyOsCached.dailyMission.completedCount} من ${studyOsCached.dailyMission.totalCount} مهام اليوم — افتح خطتك وأغلق نقاط ضعفك الآن.`
                  : 'حدّد مستواك باختبار تشخيصي سريع (10 دقائق) واحصل على خطة يومية تلقائية بدون تراكم.'}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-[#4D3C82] text-xs font-black shrink-0">
            {studyOsCached?.profile ? 'افتح مهمتك اليوم' : 'ابدأ التشخيص الآن'}
            <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
          </span>
        </div>
      </Link>

      {/* Partial Load Failure Alert (never silently fakes zeros) */}
      {hasPartialErrors && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-warning-50 dark:bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-warning-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
              <strong className="font-bold">{t('studentDashboard.partialErrorPrefix')}</strong>{' '}
              {failedKeys.map((k) => sectionLabelMap[k]).join(language === 'en' ? ', ' : '، ')}.{' '}
              {t('studentDashboard.partialErrorNote')}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetry}
            className="min-h-[40px] border-amber-300 bg-white dark:bg-slate-900 text-amber-950 dark:text-amber-100 hover:bg-amber-100/60 shrink-0 gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('common.retry')}
          </Button>
        </div>
      )}

      {/* 1. Top Command Greeting Bar */}
      <motion.header
        {...cardMotion(0)}
        className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-1"
      >
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-black font-cairo text-slate-900 dark:text-slate-100 leading-snug tracking-tight">
            {persona.welcomeHeadline}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1 leading-relaxed">
            {persona.welcomeSubline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Streak Badge Pill */}
          <div className="inline-flex items-center gap-2 bg-warning-50 dark:bg-amber-500/15 border border-amber-200/90 dark:border-amber-500/30 px-3.5 py-2 rounded-full">
            <Flame className="w-4 h-4 text-warning-600 dark:text-amber-400 shrink-0" />
            <span className="text-xs font-bold text-amber-950 dark:text-amber-100 tabular-nums whitespace-nowrap">
              {failedSections.streak || !streak
                ? t('studentDashboard.streakLoadError')
                : formatStreakDays(streak.currentStreak)}
            </span>
          </div>

          {/* Instant AI Tutor Shortcut */}
          <Link to="/student/ai-tutor">
            <Button
              size="sm"
              className="min-h-[40px] px-4 rounded-full bg-slate-900 hover:bg-slate-800 dark:bg-primary-600 dark:hover:bg-primary-700 text-white font-bold gap-2 shadow-[0_4px_14px_-4px_rgba(15,23,42,0.35)]"
            >
              <Bot className="w-4 h-4" strokeWidth={2} />
              <span>{t('aiTutor.title')}</span>
            </Button>
          </Link>
        </div>
      </motion.header>

      {/* 2. Hero Bento Row (12-col grid) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Primary Focus Card (8 cols): Resume study */}
        <motion.div {...cardMotion(0.05)} className="lg:col-span-7 xl:col-span-8 flex">
          <Card className="w-full relative overflow-hidden border-border-hairline bg-surface-card">
            <div
              aria-hidden="true"
              className="absolute inset-y-0 start-0 w-1.5 bg-primary-600"
            />
            <CardContent className="p-6 sm:p-8 flex flex-col justify-between h-full gap-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
                <div className="space-y-2.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-primary-700 dark:text-primary-300">
                    <span className="inline-flex items-center gap-1.5">
                      <PlayCircle className="w-4 h-4" strokeWidth={2} />
                      {t('studentDashboard.resumeStudy')}
                    </span>
                    {lastLessonChapterTitle && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-slate-500 dark:text-slate-400 font-semibold truncate">
                          {getLocalizedField(lastLessonChapterTitle, lastLessonChapterTitleEn, language)}
                        </span>
                      </>
                    )}
                  </div>

                  <h2 className="text-xl sm:text-2xl font-black font-cairo text-slate-900 dark:text-slate-100 leading-snug">
                    {lastLesson
                      ? getLocalizedField(lastLesson.title, lastLesson.titleEn, language)
                      : persona.resumeFallbackTitle}
                  </h2>

                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    {lastLesson
                      ? t('studentDashboard.resumeLessonDesc')
                      : persona.resumeFallbackSub}
                  </p>
                </div>

                {/* Crisp Progress Ring */}
                <div className="flex sm:flex-col items-center gap-3 sm:gap-1.5 shrink-0 bg-surface-subtle/70 border border-border-hairline rounded-2xl px-4 py-3">
                  <div className="relative w-20 h-20 flex items-center justify-center">
                    <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                      <circle
                        cx="40"
                        cy="40"
                        r={ringRadius}
                        strokeWidth="6"
                        fill="none"
                        className="stroke-slate-200 dark:stroke-slate-700"
                      />
                      <circle
                        cx="40"
                        cy="40"
                        r={ringRadius}
                        strokeWidth="6"
                        fill="none"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        className="stroke-primary-600 dark:stroke-primary-400 transition-all duration-500 ease-out"
                      />
                    </svg>
                    <span className="absolute text-base font-black font-cairo text-slate-900 dark:text-slate-100 tabular-nums">
                      {masteryUnavailable && !activeTextbook ? '—' : `${heroProgressValue}%`}
                    </span>
                  </div>
                  <div className="text-start sm:text-center">
                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      {heroProgressLabel}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 sm:hidden">
                      {persona.streakMotivation}
                    </div>
                  </div>
                </div>
              </div>

              {/* Clean Progress Bar + Single High-Contrast Primary CTA */}
              <div className="space-y-4 pt-1">
                <div
                  className="w-full h-2 rounded-full bg-surface-subtle overflow-hidden"
                  role="progressbar"
                  aria-valuenow={heroProgressValue}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={heroProgressLabel}
                >
                  <div
                    className="h-full rounded-full bg-primary-600 transition-all duration-500 ease-out"
                    style={{ width: `${heroProgressValue}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Link
                    to={lastLesson ? `/student/lesson/${lastLesson.id}` : '/student/curriculum'}
                    className="w-full sm:w-auto"
                  >
                    <Button className="w-full sm:w-auto min-h-[44px] px-6 font-bold gap-2">
                      <BookOpen className="w-4 h-4" />
                      <span>
                        {lastLesson
                          ? t('studentDashboard.continueLesson')
                          : t('studentDashboard.exploreCurriculum')}
                      </span>
                    </Button>
                  </Link>

                  <Link
                    to="/student/curriculum"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-primary-700 dark:hover:text-primary-400 transition-colors"
                  >
                    <span>{t('studentDashboard.browseChapters')}</span>
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Readiness / Streak & Quick Stats Card (4 cols) */}
        <motion.div {...cardMotion(0.09)} className="lg:col-span-5 xl:col-span-4 flex">
          <Card className="w-full bg-surface-card">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-4 h-4 text-primary-600 dark:text-primary-400" strokeWidth={2} />
                  <h2 className="text-sm font-bold font-cairo text-slate-900 dark:text-slate-100">
                    {persona.masteryTitle}
                  </h2>
                </div>
                <span className={cn('inline-flex items-center gap-1 text-[11px] font-bold', trendClass)}>
                  <TrendIcon className="w-3.5 h-3.5" />
                  {trendLabel}
                </span>
              </div>

              {/* Minimalist 2x2 Metric Tiles */}
              <div className="grid grid-cols-2 gap-3 flex-1">
                <div className="rounded-xl bg-primary-50/60 dark:bg-primary-500/10 p-3.5 flex flex-col justify-between gap-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    {t('studentDashboard.overallMastery')}
                  </span>
                  <span className="text-2xl font-black font-cairo text-primary-700 dark:text-primary-300 tabular-nums">
                    {masteryUnavailable || overallMasteryPercentage === null
                      ? '—'
                      : `${overallMasteryPercentage}%`}
                  </span>
                </div>

                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 p-3.5 flex flex-col justify-between gap-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    {t('studentDashboard.successRate')}
                  </span>
                  <span className="text-2xl font-black font-cairo text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {failedSections.stats ? '—' : `${stats?.successRate ?? 0}%`}
                  </span>
                </div>

                <div className="rounded-xl bg-surface-subtle p-3.5 flex flex-col justify-between gap-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    {t('studentDashboard.solvedQuestions')}
                  </span>
                  <span className="text-2xl font-black font-cairo text-slate-900 dark:text-slate-100 tabular-nums">
                    {failedSections.stats ? '—' : stats?.questionsAnswered ?? 0}
                  </span>
                </div>

                <div className="rounded-xl bg-surface-subtle p-3.5 flex flex-col justify-between gap-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    {t('studentDashboard.completedExams')}
                  </span>
                  <span className="text-2xl font-black font-cairo text-slate-900 dark:text-slate-100 tabular-nums">
                    {failedSections.attempts || attempts === null ? '—' : attempts.length}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border-hairline/80 text-xs">
                <Link
                  to="/student/progress"
                  className="font-bold text-primary-700 dark:text-primary-400 hover:underline inline-flex items-center gap-1"
                >
                  <span>{t('studentDashboard.fullAnalytics')}</span>
                  <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                </Link>
                <Link
                  to="/student/achievements"
                  className="font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  {t('nav.achievements')}
                </Link>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* 3. Middle Bento Row: Chapter Mastery + Today's Study Plan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Chapter / Topic Mastery Card */}
        <motion.div {...cardMotion(0.13)} className="lg:col-span-6 flex">
          <Card className="w-full">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-border-hairline/80">
                  <div className="flex items-center gap-2 text-sm font-bold font-cairo text-slate-900 dark:text-slate-100">
                    <TrendingUp className="w-4 h-4 text-primary-600 dark:text-primary-400 shrink-0" />
                    <span>{t('studentDashboard.chapterMastery')}</span>
                  </div>
                  <Link
                    to="/student/progress"
                    className="text-xs font-bold text-primary-700 dark:text-primary-400 hover:underline inline-flex items-center gap-1"
                  >
                    {t('common.details')}
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                </div>

                {failedSections.masteries ? (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-warning-50/70 dark:bg-amber-500/10 p-4 text-xs text-amber-950 dark:text-amber-100">
                    {t('studentDashboard.partialErrorNote')}
                  </div>
                ) : visibleMasteries.length === 0 ? (
                  <div className="rounded-xl bg-surface-subtle/80 p-5 text-center space-y-2">
                    <p className="text-sm font-bold font-cairo text-slate-800 dark:text-slate-200">
                      {t('studentDashboard.noMasteryYet')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm mx-auto">
                      {trendNote || persona.masteryEmptyNote}
                    </p>
                    <Link to="/student/questions" className="inline-block pt-1">
                      <Button variant="outline" size="sm" className="text-xs font-bold">
                        {t('studentDashboard.startFirstQuestion')}
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {visibleMasteries.map((m) => {
                      const pct = Math.min(Math.max(Math.round(m.accuracy), 0), 100);
                      const tone = getMasteryTone(pct);
                      return (
                        <div key={m.topic} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                              {m.topic}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-bold', tone.bg, tone.text)}>
                                {tone.label}
                              </span>
                              <span className="font-black text-slate-900 dark:text-slate-100 tabular-nums w-9 text-end">
                                {pct}%
                              </span>
                            </div>
                          </div>
                          <div
                            className="w-full h-2 rounded-full bg-surface-subtle overflow-hidden"
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={m.topic}
                          >
                            <div
                              className={cn('h-full rounded-full transition-all duration-500', tone.bar)}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-border-hairline/70">
                {!failedSections.masteries && masteries && masteries.length > 0 && overallMasteryPercentage !== null
                  ? persona.masterySummary(masteries.length, overallMasteryPercentage)
                  : trendNote || persona.masteryEmptyNote}
              </p>
            </CardContent>
          </Card>
        </motion.div>

        {/* Today's Study Plan & Action Checklist Card */}
        <motion.div {...cardMotion(0.16)} className="lg:col-span-6 flex">
          <Card className="w-full">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-border-hairline/80">
                  <div className="flex items-center gap-2 text-sm font-bold font-cairo text-slate-900 dark:text-slate-100">
                    <Compass className="w-4 h-4 text-primary-600 dark:text-primary-400 shrink-0" />
                    <span>{t('studentDashboard.todayPlan')}</span>
                  </div>
                  <Link
                    to="/student/study-plan"
                    className="text-xs font-bold text-primary-700 dark:text-primary-400 hover:underline inline-flex items-center gap-1"
                  >
                    {t('studentDashboard.fullPlan')}
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                </div>

                {failedSections.dailyPlan ? (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-warning-50/70 dark:bg-amber-500/10 p-4 text-xs text-amber-950 dark:text-amber-100 space-y-1.5">
                    <p className="font-bold">{t('studentDashboard.planLoadError')}</p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold text-primary-700 dark:text-primary-400">
                      {persona.aiCoachQuestion}
                    </p>
                    <h3 className="text-sm sm:text-base font-bold font-cairo text-slate-900 dark:text-slate-100 leading-snug">
                      {dailyPlan?.message || persona.aiCoachFallback}
                    </h3>
                  </div>
                )}

                {/* Compact Actionable Checklist Cards */}
                <div className="space-y-2">
                  {dailyPlan?.lesson && (
                    <Link
                      to={`/student/lesson/${dailyPlan.lesson.id}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-border-hairline bg-surface-subtle/50 hover:bg-surface-card hover:shadow-sm transition-all duration-150"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BookOpen className="w-4 h-4 text-primary-600 dark:text-primary-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {t('studentDashboard.reviewLesson', {
                            title: getLocalizedField(
                              dailyPlan.lesson.title,
                              dailyPlan.lesson.titleEn,
                              language
                            ),
                          })}
                        </span>
                      </div>
                      <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0 ltr:rotate-180" />
                    </Link>
                  )}

                  {dailyPlan?.questionCount && (
                    <Link
                      to="/student/adaptive-practice"
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-border-hairline bg-surface-subtle/50 hover:bg-surface-card hover:shadow-sm transition-all duration-150"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {t('studentDashboard.practiceGoal', { count: dailyPlan.questionCount })}
                        </span>
                      </div>
                      <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0 ltr:rotate-180" />
                    </Link>
                  )}

                  <Link
                    to="/student/mistakes"
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-border-hairline bg-surface-subtle/50 hover:bg-surface-card hover:shadow-sm transition-all duration-150"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {failedSections.mistakes || unresolvedMistakesCount === null ? (
                        <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0" />
                      ) : unresolvedMistakesCount > 0 ? (
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate tabular-nums">
                        {failedSections.mistakes || unresolvedMistakesCount === null
                          ? t('studentDashboard.mistakesLoadError')
                          : unresolvedMistakesCount > 0
                          ? t('studentDashboard.mistakesPending', { count: unresolvedMistakesCount })
                          : t('studentDashboard.mistakesClean')}
                      </span>
                    </div>
                    <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0 ltr:rotate-180" />
                  </Link>

                  <Link
                    to="/student/flashcards"
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-border-hairline bg-surface-subtle/50 hover:bg-surface-card hover:shadow-sm transition-all duration-150"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Zap className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate tabular-nums">
                        {failedSections.flashcards ||
                        totalFlashcardsCount === null ||
                        dueFlashcardsCount === null
                          ? t('studentDashboard.flashcardsLoadError')
                          : totalFlashcardsCount === 0
                          ? t('studentDashboard.flashcardsEmpty')
                          : dueFlashcardsCount > 0
                          ? t('studentDashboard.flashcardsPending', {
                              due: dueFlashcardsCount,
                              total: totalFlashcardsCount,
                            })
                          : t('studentDashboard.flashcardsDone', { total: totalFlashcardsCount })}
                      </span>
                    </div>
                    <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0 ltr:rotate-180" />
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <Link to="/student/adaptive-practice" className="block">
                  <Button className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    {persona.isFemale
                      ? t('studentDashboard.startAdaptiveFemale')
                      : t('studentDashboard.startAdaptiveMale')}
                  </Button>
                </Link>
                <Link to="/student/ai-tutor" className="block">
                  <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                    <Bot className="w-4 h-4" />
                    {t('studentDashboard.askAiTutor')}
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* 4. Quick Access Grid */}
      <motion.section {...cardMotion(0.19)} aria-label={t('studentDashboard.quickAccessLabel')}>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          {quickAccessItems.map((item) => (
            <Link
              key={item.to + item.label}
              to={item.to}
              className={cn(
                'group rounded-2xl border border-border-hairline bg-surface-card p-4 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.08)] dark:hover:shadow-[0_10px_24px_-8px_rgba(0,0,0,0.45)] flex flex-col gap-3',
                item.hoverBorder
              )}
            >
              <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105', item.iconClass)}>
                <item.icon className="w-5 h-5" strokeWidth={1.85} />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold font-cairo text-slate-900 dark:text-slate-100 truncate">
                  {item.label}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                  {item.subtitle}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </motion.section>

      {/* 5. Daily Ministerial Question + Official Textbook Highlight */}
      <motion.div
        {...cardMotion(0.22)}
        className={cn(
          'grid grid-cols-1 gap-4 sm:gap-6',
          activeTextbook ? 'lg:grid-cols-2' : ''
        )}
      >
        {/* Daily Ministerial Question */}
        {failedSections.ministerial ? (
          <Card className="border-amber-200 dark:border-amber-500/30 bg-warning-50/40 dark:bg-amber-500/10">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold font-cairo text-amber-950 dark:text-amber-100">
                  <AlertTriangle className="w-4 h-4 text-warning-700 dark:text-amber-400 shrink-0" />
                  <span>{t('studentDashboard.dailyMinisterial')}</span>
                </div>
                <p className="text-sm text-amber-900 dark:text-amber-200/90 leading-relaxed">
                  {t('studentDashboard.partialErrorNote')}
                </p>
              </div>
              <Link to="/student/ministerial">
                <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                  {t('studentDashboard.allMinisterial')}
                  <ArrowLeft className="w-4 h-4 ltr:rotate-180" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : dailyMinisterialQ ? (
          <Card className="bg-warning-50/40 dark:bg-amber-500/10 border-amber-200/90 dark:border-amber-500/30">
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-amber-200/70 dark:border-amber-500/20 pb-3">
                  <div className="flex items-center gap-2 text-sm font-bold font-cairo text-amber-950 dark:text-amber-100">
                    <Star className="w-4 h-4 text-warning-600 dark:text-amber-400 shrink-0" />
                    <span>{t('studentDashboard.dailyMinisterial')}</span>
                  </div>
                  <span className="text-xs font-medium text-amber-900 dark:text-amber-200 truncate tabular-nums">
                    {[
                      dailyMinisterialQ.sourceYear
                        ? t('mathUi.ministerialYear', { year: dailyMinisterialQ.sourceYear })
                        : '',
                      getLocalizedField(dailyMinisterialQ.topic, dailyMinisterialQ.topicEn, language),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                <div className="text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-relaxed line-clamp-4">
                  <MathMarkdown
                    content={getLocalizedField(
                      dailyMinisterialQ.questionText,
                      dailyMinisterialQ.questionTextEn,
                      language
                    )}
                    className="prose-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/60 dark:border-amber-500/20">
                <Link
                  to="/student/ministerial"
                  className="text-xs font-semibold text-amber-900 dark:text-amber-200 hover:underline"
                >
                  {t('studentDashboard.allMinisterial')}
                </Link>
                <Link to={`/student/question/${dailyMinisterialQ.id}`}>
                  <Button
                    size="sm"
                    className="min-h-[40px] bg-warning-600 hover:bg-warning-700 text-white text-xs font-bold gap-1.5"
                  >
                    {t('studentDashboard.solveNow')}
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold font-cairo text-slate-900 dark:text-slate-100">
                  <Star className="w-4 h-4 text-warning-600 shrink-0" />
                  <span>{t('studentDashboard.dailyMinisterial')}</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t('ministerial.subtitle')}
                </p>
              </div>
              <Link to="/student/ministerial">
                <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                  {t('studentDashboard.allMinisterial')}
                  <ArrowLeft className="w-4 h-4 ltr:rotate-180" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        )}

        {/* Official Textbook & Reading Progress */}
        {activeTextbook && (
          <Card>
            <CardContent className="p-5 sm:p-6 flex flex-col justify-between h-full gap-5">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-primary-50 dark:bg-primary-500/15 text-primary-700 dark:text-primary-300 flex items-center justify-center shrink-0">
                  <BookOpen className="w-6 h-6" strokeWidth={1.85} />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {t('studentDashboard.officialTextbook')} ·{' '}
                    {activeTextbook.edition || t('studentDashboard.certifiedEdition')}
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 font-cairo truncate">
                    {getLocalizedField(activeTextbook.title, activeTextbook.titleEn, language)}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {textbookProgress && textbookProgress.lastReadPage > 0
                      ? persona.textbookPageStatus(
                          textbookProgress.lastReadPage,
                          activeTextbook.totalPages
                        )
                      : persona.textbookIntro}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {t('studentDashboard.readingProgress')}
                  </span>
                  <span className="font-black text-primary-700 dark:text-primary-300 tabular-nums">
                    {textbookReadPercent}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-subtle overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary-600 transition-all duration-500"
                    style={{ width: `${textbookReadPercent}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <Link
                    to={`/student/textbooks/${activeTextbook.id}?page=${textbookProgress?.lastReadPage || 1}`}
                    className="block"
                  >
                    <Button className="w-full min-h-[42px] text-xs font-bold gap-1.5">
                      <BookOpen className="w-4 h-4" />
                      <span>
                        {textbookProgress && textbookProgress.lastReadPage > 1
                          ? t('studentDashboard.continueReading')
                          : t('studentDashboard.openBook')}
                      </span>
                    </Button>
                  </Link>
                  <Link to="/student/textbooks" className="block">
                    <Button variant="outline" className="w-full min-h-[42px] text-xs font-bold">
                      {t('studentDashboard.library')}
                    </Button>
                  </Link>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </motion.div>
    </div>
  );
}
