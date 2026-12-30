import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Layers,
  ListChecks,
  Loader2,
  PlayCircle,
  Search,
} from 'lucide-react';
import {
  studentCurriculumService,
  type StudentCurriculumOverviewResponse,
} from '../../services/studentCurriculumService';
import { ChapterProgressRing } from '../../components/curriculum/ChapterProgressRing';
import { IRAQI_MATH_CHAPTERS } from '../../lib/curriculum/iraqiMathChapters';
import { cortexTelemetry } from '../../services/cortexTelemetry';

export function Curriculum() {
  const [overview, setOverview] = useState<StudentCurriculumOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg(null);
    studentCurriculumService
      .getOverview()
      .then((res) => {
        if (!cancelled) setOverview(res);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'تعذر تحميل المنهج الدراسي حالياً.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadNonce]);

  const chapters = useMemo(() => {
    if (overview?.chapters?.length) return overview.chapters;
    return IRAQI_MATH_CHAPTERS.map((ch) => ({
      ...ch,
      topicCount: 0,
      completedTopicCount: 0,
      solvedProblemsCount: 0,
      ministerialProblemsCount: 0,
      flashcardsCount: 0,
      hasVideoCount: 0,
      progressPercent: 0,
      estimatedMastery: 0,
      linkedStudyChapterId: null,
      linkedTextbookId: null,
      hasQuizletSuite: false,
      studyExerciseCount: 0,
      studyFlashcardsCount: 0,
      studyChunksCount: 0,
      topicsPreview: [],
    }));
  }, [overview]);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter(
      (ch) =>
        ch.title.toLowerCase().includes(q) ||
        ch.shortTitle.toLowerCase().includes(q) ||
        ch.subtitle.toLowerCase().includes(q) ||
        ch.topicsPreview.some((t) => t.title.toLowerCase().includes(q))
    );
  }, [chapters, searchQuery]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    const t = setTimeout(() => {
      cortexTelemetry.track('search_query', {
        query: q,
        resultCount: filteredChapters.length,
        language: 'ar',
      });
    }, 600);
    return () => clearTimeout(t);
  }, [searchQuery, filteredChapters.length]);

  const summary = overview?.summary;
  const lastChapterId = overview?.progress?.lastVisitedChapterId;
  const lastTopicId = overview?.progress?.lastVisitedTopicId;
  const lastChapter = chapters.find((c) => c.id === lastChapterId);

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-[#F8F7FC] -m-4 sm:-m-6 p-8 rounded-3xl">
        <Loader2 className="w-7 h-7 text-[#4D3C82] animate-spin" />
      </div>
    );
  }

  return (
    <div className="bg-[#F8F7FC] -mx-4 sm:-mx-6 -my-4 sm:-my-6 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 min-h-[calc(100vh-5rem)] rounded-3xl">
      <div className="max-w-7xl mx-auto space-y-8">
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[#8B85C9]/18">
          <div className="space-y-2.5 max-w-2xl">
            <p className="text-xs font-bold text-[#8B85C9] tracking-wide">
              رياضيات السادس العلمي · المنهج العراقي المعتمد
            </p>
            <h1 className="text-2xl sm:text-4xl font-bold font-cairo text-[#2A2048] tracking-tight leading-tight">
              مساحة المنهج والدروس التفاعلية
            </h1>
            <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
              تعلّم عبر الفصول الستة بأسلوب منظم يجمع الشرح، الملازم، الحلول الوزارية خطوة بخطوة، بطاقات القوانين، والأسئلة الموثّقة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 sm:gap-8 shrink-0">
            <div>
              <p className="text-xs text-slate-500">الإتقان العام</p>
              <p className="text-2xl font-bold text-[#4D3C82] tabular-nums mt-0.5">
                {summary?.overallMastery ?? 0}%
              </p>
            </div>
            <div className="h-9 w-px bg-[#8B85C9]/20" />
            <div>
              <p className="text-xs text-slate-500">الدروس المكتملة</p>
              <p className="text-2xl font-bold text-[#2A2048] tabular-nums mt-0.5">
                {summary?.completedTopics ?? 0}
                <span className="text-sm font-medium text-slate-400">
                  /{summary?.totalTopics ?? 0}
                </span>
              </p>
            </div>
            <div className="h-9 w-px bg-[#8B85C9]/20 hidden sm:block" />
            <div className="hidden sm:block">
              <p className="text-xs text-slate-500">المسائل المحلولة</p>
              <p className="text-2xl font-bold text-[#2A2048] tabular-nums mt-0.5">
                {summary?.totalSolvedProblems ?? 0}
              </p>
            </div>
          </div>
        </section>

        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-[#8B85C9] absolute start-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن فصل، موضوع، أو مفهوم (مثل: ديموافر، القطع الناقص، التكامل)..."
              className="w-full h-12 ps-11 pe-4 rounded-2xl bg-white border border-[#8B85C9]/25 text-sm text-[#2A2048] placeholder:text-slate-400 focus:outline-none focus:border-[#4D3C82] transition-colors"
            />
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {summary && summary.bookmarkedCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-3.5 h-12 rounded-2xl bg-white border border-[#8B85C9]/22 text-xs font-semibold text-[#5C3408] tabular-nums">
                <Bookmark className="w-4 h-4 text-[#B86A14] fill-[#F0B775]/50" />
                {summary.bookmarkedCount} محفوظ للمراجعة
              </span>
            )}
            {lastChapter && lastTopicId && (
              <Link
                to={`/student/chapter/${lastChapter.id}?topic=${encodeURIComponent(lastTopicId)}`}
                className="inline-flex items-center justify-center gap-2 h-12 px-5 rounded-2xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors"
              >
                <PlayCircle className="w-4 h-4" />
                متابعة {lastChapter.shortTitle}
              </Link>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-2xl bg-[#F0B775]/18 border border-[#F0B775]/45 px-5 py-3 text-sm text-[#5C3408] flex flex-wrap items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="px-3.5 py-1.5 rounded-xl bg-[#4D3C82] text-white text-xs font-bold hover:bg-[#3F316D] transition-colors cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {!errorMsg && overview?.studyDataWarning && (
          <div className="rounded-2xl bg-[#F0B775]/18 border border-[#F0B775]/45 px-5 py-3 text-sm text-[#5C3408] flex flex-wrap items-center justify-between gap-3">
            <span>{overview.studyDataWarning}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="px-3.5 py-1.5 rounded-xl bg-[#4D3C82] text-white text-xs font-bold hover:bg-[#3F316D] transition-colors cursor-pointer"
            >
              تحديث
            </button>
          </div>
        )}

        {filteredChapters.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#8B85C9]/20 p-12 text-center space-y-2">
            <BookOpen className="w-10 h-10 text-[#8B85C9] mx-auto" />
            <h2 className="text-lg font-bold font-cairo text-[#2A2048]">
              لا توجد فصول مطابقة لبحثك
            </h2>
            <p className="text-sm text-slate-500">جرّب كتابة كلمة أبسط أو امسح مربع البحث لعرض جميع الفصول الستة.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6">
            {filteredChapters.map((chapter) => {
              const hasQuizlet = Boolean(chapter.hasQuizletSuite);
              const hasContent = chapter.topicCount > 0 || hasQuizlet;
              return (
                <Link
                  key={chapter.id}
                  to={`/student/chapter/${chapter.id}`}
                  className="group bg-white rounded-2xl border border-[#8B85C9]/20 hover:border-[#4D3C82]/45 hover:shadow-[0_10px_30px_-14px_rgba(77,60,130,0.22)] transition-all duration-200 p-6 flex flex-col justify-between gap-5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-bold text-[#4D3C82] tabular-nums">
                          الفصل {chapter.order}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-[#8A5010] font-medium tabular-nums">
                          {chapter.accentLabel}
                        </span>
                      </div>
                      <h2 className="text-lg sm:text-xl font-bold font-cairo text-[#2A2048] group-hover:text-[#4D3C82] transition-colors leading-snug">
                        {chapter.shortTitle}
                      </h2>
                    </div>

                    <ChapterProgressRing
                      percent={chapter.estimatedMastery}
                      size={58}
                      strokeWidth={4.5}
                      label={`إتقان ${chapter.shortTitle} ${chapter.estimatedMastery}%`}
                    />
                  </div>

                  <p className="text-xs sm:text-[13.5px] text-slate-600 leading-relaxed line-clamp-2">
                    {chapter.subtitle}
                  </p>

                  <div className="grid grid-cols-3 gap-2 pt-4 border-t border-[#8B85C9]/15 text-xs">
                    <div className="space-y-0.5">
                      <span className="text-slate-400 flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5" />
                        الدروس
                      </span>
                      <p className="font-bold text-[#2A2048] tabular-nums">
                        {chapter.topicCount > 0
                          ? `${chapter.completedTopicCount}/${chapter.topicCount}`
                          : hasQuizlet
                          ? 'تفاعلي'
                          : 'قيد الإعداد'}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-slate-400 flex items-center gap-1">
                        <ListChecks className="w-3.5 h-3.5" />
                        وزاريات محلولة
                      </span>
                      <p className="font-bold text-[#2A2048] tabular-nums">
                        {chapter.ministerialProblemsCount || chapter.solvedProblemsCount}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-slate-400 flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5" />
                        القوانين
                      </span>
                      <p className="font-bold text-[#2A2048] tabular-nums">
                        {chapter.flashcardsCount}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs font-bold text-[#4D3C82] pt-1">
                    <span>
                      {hasQuizlet
                        ? 'فتح الشرح التفاعلي (Quizlet)'
                        : chapter.topicCount > 0
                        ? 'فتح مساحة الفصل'
                        : 'استكشاف الفصل'}
                    </span>
                    <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
