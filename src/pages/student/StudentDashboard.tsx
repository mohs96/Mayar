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
import { StudentStats, Attempt, Question, Lesson, Textbook, StudentTextbookProgress } from '../../types';
import { Link } from 'react-router-dom';
import { Button, cn } from '../../components/ui/Button';
import { toSafeMillis } from '../../lib/dateUtils';
import { getStudentPersona } from '../../lib/genderPersona';

export function StudentDashboard() {
  const { user } = useAuthStore();
  const [stats, setStats] = useState<StudentStats | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [masteries, setMasteries] = useState<TopicMastery[]>([]);
  const [dailyPlan, setDailyPlan] = useState<any>(null);
  const [streak, setStreak] = useState<{ currentStreak: number; longestStreak: number }>({
    currentStreak: 0,
    longestStreak: 0,
  });
  const [trend, setTrend] = useState<'improving' | 'stable' | 'declining' | 'insufficient_data'>(
    'insufficient_data'
  );
  const [lastLesson, setLastLesson] = useState<Lesson | null>(null);
  const [lastLessonChapterTitle, setLastLessonChapterTitle] = useState<string>('');
  const [dailyMinisterialQ, setDailyMinisterialQ] = useState<Question | null>(null);
  const [unresolvedMistakesCount, setUnresolvedMistakesCount] = useState<number>(0);
  const [activeTextbook, setActiveTextbook] = useState<Textbook | null>(null);
  const [textbookProgress, setTextbookProgress] = useState<StudentTextbookProgress | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName),
    [user?.gender, user?.fullName]
  );

  useEffect(() => {
    async function loadData() {
      const uid = user?.uid || user?.id;
      if (!uid) return;
      try {
        const [
          stData,
          attData,
          topicMasteries,
          streakData,
          recPlan,
          mistakeStats,
          ministerialQuestions,
          chaptersList,
          studentProgressList,
          tbList,
          tbProgList,
        ] = await Promise.all([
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
        ]);

        setStats(stData);
        setAttempts(attData.filter((a) => a.status === 'submitted'));
        setMasteries(topicMasteries);
        setTrend(masteryService.getPerformanceTrend(uid, topicMasteries));
        setStreak(streakData);
        setDailyPlan(recPlan);
        setUnresolvedMistakesCount(mistakeStats.unresolvedMistakes);

        if (ministerialQuestions.length > 0) {
          setDailyMinisterialQ(ministerialQuestions[0]);
        }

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

        setLastLesson(resolvedLesson);
        setLastLessonChapterTitle(resolvedChapterTitle);

        if (tbList.length > 0) {
          setActiveTextbook(tbList[0]);
          const prog = tbProgList.find((p) => p.textbookId === tbList[0].id) || null;
          setTextbookProgress(prog);
        }
      } catch (err) {
        console.error('Failed to load dashboard data', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, [user]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        <p className="text-sm text-slate-500 font-cairo">جاري تجهيز مساحتك الدراسية...</p>
      </div>
    );
  }

  const overallMasteryPercentage =
    masteries.length > 0
      ? Math.round(masteries.reduce((acc, m) => acc + m.accuracy, 0) / masteries.length)
      : stats?.successRate ?? 0;

  return (
    <div className="space-y-6 sm:space-y-8 max-w-6xl mx-auto">
      {/* Student Welcome & Top Overview */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-black font-cairo text-slate-900 leading-snug">
            {persona.welcomeHeadline}
          </h1>
          <p className="text-slate-600 text-xs sm:text-sm mt-1 leading-relaxed">
            {persona.welcomeSubline}
          </p>
        </div>

        {/* Streak indicator */}
        <div className="flex items-center gap-2.5 bg-amber-50/90 border border-amber-200 px-3.5 py-2.5 rounded-2xl shrink-0 self-start sm:self-auto">
          <Flame className="w-5 h-5 text-amber-500 fill-amber-500 shrink-0" />
          <div className="text-xs">
            <span className="font-bold text-amber-950 tabular-nums">
              {streak.currentStreak} أيام متتالية
            </span>
            <span className="text-amber-800 block text-[11px]">{persona.streakMotivation}</span>
          </div>
        </div>
      </div>

      {/* Mobile-First Quick Action Grid (visible on phones for single-tap study launch) */}
      <div className="grid grid-cols-4 gap-2 md:hidden">
        <Link
          to="/student/ai-tutor"
          className="min-h-[68px] p-2 rounded-2xl bg-primary-600 text-white flex flex-col items-center justify-center gap-1.5 text-center shadow-xs active:scale-95 transition-transform"
        >
          <Bot className="w-5 h-5" />
          <span className="text-[11px] font-bold leading-tight">المعلم الذكي</span>
        </Link>
        <Link
          to="/student/flashcards"
          className="min-h-[68px] p-2 rounded-2xl bg-white border border-slate-200 text-slate-800 flex flex-col items-center justify-center gap-1.5 text-center active:scale-95 transition-transform"
        >
          <Zap className="w-5 h-5 text-amber-500" />
          <span className="text-[11px] font-bold leading-tight">ملخص 5 د</span>
        </Link>
        <Link
          to="/student/mistakes"
          className="min-h-[68px] p-2 rounded-2xl bg-white border border-slate-200 text-slate-800 flex flex-col items-center justify-center gap-1.5 text-center active:scale-95 transition-transform"
        >
          <AlertTriangle className="w-5 h-5 text-rose-500" />
          <span className="text-[11px] font-bold leading-tight">دفتر أخطائي</span>
        </Link>
        <Link
          to="/student/textbooks"
          className="min-h-[68px] p-2 rounded-2xl bg-white border border-slate-200 text-slate-800 flex flex-col items-center justify-center gap-1.5 text-center active:scale-95 transition-transform"
        >
          <BookOpen className="w-5 h-5 text-primary-600" />
          <span className="text-[11px] font-bold leading-tight">الكتب</span>
        </Link>
      </div>

      {/* Priority Cards: Mastery, Mistakes, Resume */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        {/* 1. Mastery Status */}
        <Card
          className={cn(
            'border-primary-300 bg-gradient-to-br text-white shadow-md relative overflow-hidden',
            persona.heroCardGradient
          )}
        >
          <CardContent className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-white/12 text-primary-100 border border-white/15">
                {persona.masteryTitle}
              </span>
              <Award className="w-5 h-5 text-primary-200" />
            </div>

            <div>
              <div className="text-3xl sm:text-4xl font-black font-cairo text-white tabular-nums">
                {overallMasteryPercentage}%
              </div>
              <p className="text-xs text-primary-100/90 mt-1.5 leading-relaxed">
                {masteries.length > 0
                  ? persona.masterySummary(masteries.length, overallMasteryPercentage)
                  : persona.masteryEmptyNote}
              </p>
            </div>

            <div className="w-full bg-white/15 h-2.5 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-primary-300 to-emerald-400 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(overallMasteryPercentage, 100)}%` }}
              />
            </div>

            <Link
              to="/student/curriculum"
              className="inline-flex items-center gap-1.5 text-xs text-primary-100 hover:text-white font-semibold pt-1 min-h-[36px]"
            >
              <span>{persona.masteryProgressLink}</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </Link>
          </CardContent>
        </Card>

        {/* 2. Weak Points & Error Notebook Alert */}
        <Card className="border-rose-200 bg-gradient-to-br from-rose-50/70 to-white shadow-sm">
          <CardContent className="p-5 sm:p-6 space-y-4 flex flex-col justify-between h-full">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-rose-100 text-rose-800">
                  نقاط الضعف المكتشفة
                </span>
                <AlertTriangle className="w-5 h-5 text-rose-500" />
              </div>

              <div>
                <div className="text-2xl sm:text-3xl font-black font-cairo text-slate-900 tabular-nums">
                  {unresolvedMistakesCount > 0 ? `${unresolvedMistakesCount} أخطاء` : 'سجل نظيف'}
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  {unresolvedMistakesCount > 0
                    ? persona.weaknessHasItems(unresolvedMistakesCount)
                    : persona.weaknessEmpty}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Link to="/student/mistakes" className="block">
                <Button
                  variant="outline"
                  className="w-full min-h-[44px] h-11 text-xs font-bold text-rose-700 border-rose-200 hover:bg-rose-50 px-2"
                >
                  دفتر أخطائي
                </Button>
              </Link>
              <Link to="/student/adaptive-practice" className="block">
                <Button className="w-full min-h-[44px] h-11 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white px-2">
                  تدريب تكيفي
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* 3. Resume Learning */}
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="p-5 sm:p-6 space-y-4 flex flex-col justify-between h-full">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-primary-50 text-primary-700 border border-primary-100">
                  المتابعة السريعة
                </span>
                <PlayCircle className="w-5 h-5 text-primary-600" />
              </div>

              <div>
                <span className="text-xs text-slate-500 block mb-1">{persona.resumePrompt}</span>
                <h3 className="font-bold text-base text-slate-900 font-cairo line-clamp-2">
                  {lastLesson ? lastLesson.title : persona.resumeFallbackTitle}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {lastLesson
                    ? lastLessonChapterTitle || 'درس منهجي معتمد'
                    : persona.resumeFallbackSub}
                </p>
              </div>
            </div>

            <Link
              to={lastLesson ? `/student/lesson/${lastLesson.id}` : '/student/curriculum'}
              className="block pt-1"
            >
              <Button className="w-full min-h-[44px] h-11 text-xs font-bold gap-2">
                <BookOpen className="w-4 h-4" />
                {lastLesson ? 'فتح الدرس والمتابعة' : 'استكشاف المنهج'}
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* AI Recommendation Card */}
      <Card
        className={cn(
          'border-primary-300/40 bg-gradient-to-r text-white shadow-lg overflow-hidden',
          persona.aiCardGradient
        )}
      >
        <CardContent className="p-5 sm:p-8 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-5">
          <div className="space-y-2.5 text-right">
            <div className="inline-flex items-center gap-2 text-xs font-bold px-3 py-1 rounded-md bg-white/10 text-primary-200 border border-white/15">
              <Bot className="w-4 h-4" />
              <span>{persona.aiCoachQuestion}</span>
            </div>
            <h3 className="text-lg sm:text-xl font-bold font-cairo text-white leading-snug">
              {dailyPlan?.message || persona.aiCoachFallback}
            </h3>
            <p className="text-xs sm:text-sm text-white/80 max-w-2xl leading-relaxed">
              {persona.aiCoachDesc}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 shrink-0 w-full md:w-auto">
            <Link to="/student/adaptive-practice" className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto min-h-[46px] h-11.5 px-5 text-xs sm:text-sm bg-primary-500 hover:bg-primary-600 text-white gap-2 shadow-md font-bold">
                <Sparkles className="w-4 h-4" />
                {persona.isFemale ? 'ابدئي التدريب التكيفي' : 'ابدأ التدريب التكيفي'}
              </Button>
            </Link>
            <Link to="/student/ai-tutor" className="w-full sm:w-auto">
              <Button
                variant="outline"
                className="w-full sm:w-auto min-h-[46px] h-11.5 px-5 text-xs sm:text-sm bg-white/10 hover:bg-white/20 text-white border-white/25 gap-2 font-bold"
              >
                <Bot className="w-4 h-4" />
                استشارة المعلم الذكي
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Ministerial Question of the Day */}
      {dailyMinisterialQ && (
        <Card className="border-amber-300 bg-amber-50/40 shadow-sm">
          <CardContent className="p-5 sm:p-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/70 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-amber-200 text-amber-950 inline-flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 fill-amber-700 text-amber-800" />
                  سؤال اليوم الوزاري
                </span>
                <span className="text-xs font-semibold text-amber-900">
                  وزاري {dailyMinisterialQ.sourceYear} — {dailyMinisterialQ.topic}
                </span>
              </div>
              <Link to={`/student/question/${dailyMinisterialQ.id}`} className="w-full sm:w-auto">
                <Button className="w-full sm:w-auto min-h-[44px] h-11 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white gap-1.5">
                  حل السؤال الآن
                  <ArrowLeft className="w-4 h-4" />
                </Button>
              </Link>
            </div>

            <div className="text-slate-900 font-medium text-sm sm:text-base rtl leading-relaxed">
              {dailyMinisterialQ.questionText}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Official Textbook & Reading Progress */}
      {activeTextbook && (
        <Card className="border-primary-200 bg-gradient-to-r from-primary-50/60 via-white to-white shadow-sm overflow-hidden">
          <CardContent className="p-5 sm:p-6 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-5">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="p-3.5 bg-primary-600 text-white rounded-2xl shadow-sm shrink-0">
                <BookOpen className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-primary-100 text-primary-800">
                    الكتاب المنهجي الرسمي
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {activeTextbook.edition || 'طبعة معتمدة'}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 font-cairo">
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
              <div className="hidden sm:block text-left pl-2">
                <div className="text-xs font-bold text-slate-500">نسبة قراءة الكتاب</div>
                <div className="text-lg font-black text-primary-600 tabular-nums">
                  {textbookProgress?.progressPercent || 0}%
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
                <Link
                  to={`/student/textbooks/${activeTextbook.id}?page=${textbookProgress?.lastReadPage || 1}`}
                  className="block"
                >
                  <Button className="w-full min-h-[44px] h-11 text-xs font-bold px-4 gap-2">
                    <BookOpen className="w-4 h-4" />
                    <span>
                      {textbookProgress && textbookProgress.lastReadPage > 1
                        ? 'متابعة القراءة'
                        : 'فتح الكتاب'}
                    </span>
                  </Button>
                </Link>
                <Link to="/student/textbooks" className="block">
                  <Button
                    variant="outline"
                    className="w-full min-h-[44px] h-11 text-xs font-bold border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    المكتبة
                  </Button>
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-medium">الأسئلة المحلولة</div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats?.questionsAnswered || 0}
          </div>
        </div>
        <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-medium">نسبة النجاح العامة</div>
          <div className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">
            {stats?.successRate || 0}%
          </div>
        </div>
        <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-medium">الاختبارات المنجزة</div>
          <div className="text-2xl font-black text-primary-600 mt-1 tabular-nums">
            {attempts.length}
          </div>
        </div>
        <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-medium">اتجاه التطور</div>
          <div className="text-sm font-bold text-slate-800 mt-2">
            {trend === 'improving'
              ? 'يتحسن باستمرار'
              : trend === 'declining'
              ? 'بحاجة لمراجعة'
              : 'أداء مستقر'}
          </div>
        </div>
      </div>
    </div>
  );
}
