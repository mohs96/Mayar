import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Circle,
  Loader2,
  Menu,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  computeTopicMastery,
  createEmptyStudentProgress,
  studentCurriculumService,
  type StudentCurriculumProgressState,
} from '../../services/studentCurriculumService';
import { educationalFilesService } from '../../services/educationalFilesService';
import type {
  IraqiMathChapterSeed,
  StructuredCurriculumTopic,
} from '../../lib/curriculum/iraqiMathChapters';
import type { EducationalFileRecord } from '../../types/educationalFiles';
import {
  TopicLessonWorkspace,
  type LessonWorkspaceTabKey,
} from '../../components/curriculum/TopicLessonWorkspace';
import { QuizletStudySuite } from '../../components/curriculum/QuizletStudySuite';
import { normalizeStructuredTopicsToQuizletPayload } from '../../../shared/quizletCurriculumNormalizer';
import { ChapterProgressRing } from '../../components/curriculum/ChapterProgressRing';
import { cortexTelemetry } from '../../services/cortexTelemetry';

const VALID_TABS: LessonWorkspaceTabKey[] = ['overview', 'solver', 'flashcards', 'quiz', 'qa'];

function getTopicDifficulty(topic: StructuredCurriculumTopic): { label: string; className: string } {
  const examples = topic.solvedExamples || [];
  const ministerialCount = examples.filter((e) => Boolean(e.ministerialYear?.trim())).length;
  const maxSteps = examples.reduce((m, e) => Math.max(m, e.steps?.length || 0), 0);

  if (ministerialCount >= 2 || maxSteps >= 5) {
    return { label: 'وزاري متقدم', className: 'text-[#7C460A]' };
  }
  if (examples.length >= 2 || maxSteps >= 3) {
    return { label: 'متوسط', className: 'text-[#4D3C82]' };
  }
  return { label: 'أساسي', className: 'text-slate-500' };
}

export function ChapterView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [chapter, setChapter] = useState<IraqiMathChapterSeed | null>(null);
  const [topics, setTopics] = useState<StructuredCurriculumTopic[]>([]);
  const [progress, setProgress] = useState<StudentCurriculumProgressState>(
    createEmptyStudentProgress()
  );
  const [chapterFiles, setChapterFiles] = useState<EducationalFileRecord[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [filesNotice, setFilesNotice] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [linkedStudyChapterId, setLinkedStudyChapterId] = useState<string | null>(null);
  const [linkedTextbookId, setLinkedTextbookId] = useState<string | null>(null);
  const [linkedTextbookTitle, setLinkedTextbookTitle] = useState<string | null>(null);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'quizlet' | 'legacy'>('quizlet');

  const [sidebarQuery, setSidebarQuery] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  const paramTopicId = searchParams.get('topic') || '';
  const paramTabRaw = searchParams.get('tab') as LessonWorkspaceTabKey | null;
  const activeTab: LessonWorkspaceTabKey =
    paramTabRaw && VALID_TABS.includes(paramTabRaw) ? paramTabRaw : 'overview';

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg(null);

    studentCurriculumService
      .getChapterDetail(id)
      .then((res) => {
        if (cancelled) return;
        setChapter(res.chapter);
        setTopics(res.topics || []);
        setProgress(res.progress || createEmptyStudentProgress());
        setLinkedStudyChapterId(res.linkedStudyChapterId || null);
        setLinkedTextbookId(res.linkedTextbookId || null);
        setLinkedTextbookTitle(res.linkedTextbookTitle || null);
        setSupabaseError(res.supabaseError || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err?.message || 'تعذر تحميل محتوى هذا الفصل.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    setIsLoadingFiles(true);
    setFilesNotice(null);
    educationalFilesService
      .listFiles({ chapterId: id, limit: 100 })
      .then((res) => {
        if (!cancelled) {
          setChapterFiles(res.files || []);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setChapterFiles([]);
          if (err?.message && String(err.message).includes('معطلة')) {
            setFilesNotice(err.message);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFiles(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id, reloadNonce]);

  const filteredTopics = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return topics;
    return topics.filter((t) => {
      if (t.title.toLowerCase().includes(q) || t.summary.toLowerCase().includes(q)) {
        return true;
      }
      if (
        (t.flashcards || []).some(
          (f) => f.front.toLowerCase().includes(q) || f.backLatex.toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      if (
        (t.solvedExamples || []).some(
          (ex) =>
            ex.question.toLowerCase().includes(q) ||
            (ex.ministerialYear || '').toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [topics, sidebarQuery]);

  const activeTopic = useMemo(() => {
    if (topics.length === 0) return null;
    if (paramTopicId) {
      const found = topics.find((t) => t.id === paramTopicId);
      if (found) return found;
    }
    return filteredTopics[0] || topics[0];
  }, [topics, filteredTopics, paramTopicId]);

  useEffect(() => {
    if (!activeTopic || !chapter) return;
    void studentCurriculumService
      .updateProgress({
        action: 'visit_topic',
        topicId: activeTopic.id,
        chapterId: chapter.id,
      })
      .catch(() => {});
  }, [activeTopic?.id, chapter?.id]);

  useEffect(() => {
    const q = sidebarQuery.trim();
    if (q.length < 2) return;
    const t = setTimeout(() => {
      cortexTelemetry.track('search_query', {
        query: q,
        resultCount: filteredTopics.length,
        language: 'ar',
      });
    }, 600);
    return () => clearTimeout(t);
  }, [sidebarQuery, filteredTopics.length]);

  const chapterMastery = useMemo(() => {
    if (topics.length === 0) return 0;
    const total = topics.reduce((sum, t) => sum + computeTopicMastery(t, progress), 0);
    return Math.round(total / topics.length);
  }, [topics, progress]);

  const completedInChapter = useMemo(
    () => topics.filter((t) => progress.completedTopicIds.includes(t.id)).length,
    [topics, progress.completedTopicIds]
  );

  const normalizedLegacyQuizletPayload = useMemo(() => {
    if (!chapter || topics.length === 0) return null;
    return normalizeStructuredTopicsToQuizletPayload(
      {
        id: chapter.id,
        title: chapter.title,
        subtitle: chapter.subtitle,
        textbook_id: linkedTextbookId || '',
      },
      topics
    );
  }, [chapter, topics, linkedTextbookId]);

  const hasQuizletView = Boolean(linkedStudyChapterId || normalizedLegacyQuizletPayload);
  const canShowLegacyWorkspace = Boolean(activeTopic);

  const selectTopic = (topicId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('topic', topicId);
    setSearchParams(next, { replace: true });
    setIsMobileDrawerOpen(false);
  };

  const handleTabChange = (tab: LessonWorkspaceTabKey) => {
    const next = new URLSearchParams(searchParams);
    if (activeTopic) next.set('topic', activeTopic.id);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const handleToggleComplete = async (topicId: string) => {
    setProgress((prev) => {
      const exists = prev.completedTopicIds.includes(topicId);
      return {
        ...prev,
        completedTopicIds: exists
          ? prev.completedTopicIds.filter((i) => i !== topicId)
          : [...prev.completedTopicIds, topicId],
      };
    });
    try {
      const res = await studentCurriculumService.updateProgress({
        action: 'toggle_complete',
        topicId,
      });
      setProgress(res.progress);
    } catch {
      // ignore transient error
    }
  };

  const handleToggleBookmark = async (topicId: string) => {
    setProgress((prev) => {
      const exists = prev.bookmarkedTopicIds.includes(topicId);
      return {
        ...prev,
        bookmarkedTopicIds: exists
          ? prev.bookmarkedTopicIds.filter((i) => i !== topicId)
          : [...prev.bookmarkedTopicIds, topicId],
      };
    });
    try {
      const res = await studentCurriculumService.updateProgress({
        action: 'toggle_bookmark',
        topicId,
      });
      setProgress(res.progress);
    } catch {
      // ignore
    }
  };

  const handleRateFlashcard = async (cardId: string, rating: 'know' | 'review') => {
    setProgress((prev) => ({
      ...prev,
      flashcardRatings: {
        ...prev.flashcardRatings,
        [cardId]: rating,
      },
    }));
    try {
      const res = await studentCurriculumService.updateProgress({
        action: 'rate_flashcard',
        cardId,
        rating,
      });
      setProgress(res.progress);
    } catch {
      // ignore
    }
  };

  const handleRecordQuickCheck = async (topicId: string, score: number, total: number) => {
    setProgress((prev) => ({
      ...prev,
      quickCheckScores: {
        ...prev.quickCheckScores,
        [topicId]: { score, total, updatedAt: new Date().toISOString() },
      },
    }));
    try {
      const res = await studentCurriculumService.updateProgress({
        action: 'record_quick_check',
        topicId,
        score,
        total,
      });
      setProgress(res.progress);
    } catch {
      // ignore
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="p-4 sm:p-5 border-b border-[#8B85C9]/15 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/student/curriculum"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8B85C9] hover:text-[#4D3C82] transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            جميع الفصول
          </Link>
          <button
            type="button"
            onClick={() => {
              setIsMobileDrawerOpen(false);
              setIsSidebarCollapsed(true);
            }}
            className="hidden lg:inline-flex p-1 rounded-lg text-slate-400 hover:text-[#4D3C82] hover:bg-[#F8F7FC] cursor-pointer"
            title="طي القائمة الجانبية"
          >
            <ChevronLeft className="w-4 h-4 rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(false)}
            className="lg:hidden p-1 rounded-lg text-slate-400 hover:text-[#4D3C82] cursor-pointer"
            aria-label="إغلاق قائمة الدروس"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {chapter && (
          <div className="flex items-center gap-3.5">
            <ChapterProgressRing percent={chapterMastery} size={50} strokeWidth={4} />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#8B85C9] tabular-nums">
                الفصل {chapter.order}
              </p>
              <h2 className="text-base font-bold font-cairo text-[#2A2048] leading-snug truncate">
                {chapter.shortTitle}
              </h2>
              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {completedInChapter} من {topics.length} مكتمل
              </p>
            </div>
          </div>
        )}

        <div className="relative pt-1">
          <Search className="w-3.5 h-3.5 text-[#8B85C9] absolute start-3 top-[58%] -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={sidebarQuery}
            onChange={(e) => setSidebarQuery(e.target.value)}
            placeholder="بحث بالموضوع، القانون، أو سنة وزارية..."
            className="w-full h-9 ps-9 pe-3 rounded-xl bg-[#F8F7FC] border border-[#8B85C9]/22 text-xs text-[#2A2048] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#4D3C82] transition-colors"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {filteredTopics.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-8 px-3">
            {topics.length === 0
              ? 'لم تُضف مواضيع لهذا الفصل بعد.'
              : 'لا توجد دروس مطابقة لبحثك.'}
          </p>
        ) : (
          filteredTopics.map((topic) => {
            const isSelected = activeTopic?.id === topic.id;
            const isDone = progress.completedTopicIds.includes(topic.id);
            const isSaved = progress.bookmarkedTopicIds.includes(topic.id);
            const difficulty = getTopicDifficulty(topic);
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => selectTopic(topic.id)}
                className={`w-full text-start rounded-xl px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#4D3C82]/10 text-[#2A2048]'
                    : 'hover:bg-[#F8F7FC] text-slate-700'
                }`}
              >
                <span className="mt-0.5 shrink-0">
                  {isDone ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4D3C82]" />
                  ) : (
                    <Circle
                      className={`w-4 h-4 ${
                        isSelected ? 'text-[#4D3C82]' : 'text-[#C5C0E2]'
                      }`}
                    />
                  )}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`text-[13px] leading-snug line-clamp-2 ${
                        isSelected ? 'font-bold text-[#2A2048]' : 'font-medium text-slate-700'
                      }`}
                    >
                      {topic.title}
                    </span>
                    {isSaved && (
                      <Bookmark className="w-3.5 h-3.5 text-[#B86A14] fill-[#F0B775] shrink-0 mt-0.5" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums">
                    <span className={difficulty.className}>{difficulty.label}</span>
                    {topic.solvedExamples?.length > 0 && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-400">
                          {topic.solvedExamples.length} مثال
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-[#F8F7FC] -m-4 sm:-m-6 rounded-3xl">
        <Loader2 className="w-7 h-7 text-[#4D3C82] animate-spin" />
      </div>
    );
  }

  if (errorMsg || !chapter) {
    return (
      <div className="bg-[#F8F7FC] -mx-4 sm:-mx-6 -my-4 sm:-my-6 p-10 rounded-3xl text-center space-y-4">
        <BookOpen className="w-12 h-12 text-[#8B85C9] mx-auto" />
        <h2 className="text-xl font-bold font-cairo text-[#2A2048]">
          {errorMsg || 'لم يتم العثور على الفصل المطلوب'}
        </h2>
        <Link
          to="/student/curriculum"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors"
        >
          العودة إلى المنهج الدراسي
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-[#F8F7FC] -mx-4 sm:-mx-6 -my-4 sm:-my-6 px-3 sm:px-5 lg:px-6 py-4 sm:py-6 min-h-[calc(100vh-5rem)] rounded-3xl">
      <div className="max-w-[1440px] mx-auto flex items-start gap-5 relative">
        {!isSidebarCollapsed && (
          <aside className="hidden lg:flex flex-col w-[300px] xl:w-[320px] shrink-0 bg-white rounded-2xl border border-[#8B85C9]/20 sticky top-6 max-h-[calc(100vh-7rem)] overflow-hidden">
            {renderSidebarContent()}
          </aside>
        )}

        {isMobileDrawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-[#1F1736]/40 backdrop-blur-[1px]"
              onClick={() => setIsMobileDrawerOpen(false)}
            />
            <aside className="relative z-10 w-[86%] max-w-[340px] h-full bg-white shadow-xl flex flex-col">
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        <main className="flex-1 min-w-0 space-y-4">
          <div className={`flex items-center justify-between gap-3 ${isSidebarCollapsed ? '' : 'lg:hidden'}`}>
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setIsSidebarCollapsed(false);
                } else {
                  setIsMobileDrawerOpen(true);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-[#8B85C9]/25 text-xs font-semibold text-[#4D3C82] hover:bg-[#F8F7FC] transition-colors cursor-pointer"
            >
              <Menu className="w-4 h-4" />
              دروس {chapter.shortTitle}
            </button>

            <Link
              to="/student/curriculum"
              className="text-xs font-semibold text-[#8B85C9] hover:text-[#4D3C82]"
            >
              العودة للفصول
            </Link>
          </div>

          {supabaseError && (
            <div className="rounded-2xl bg-[#F0B775]/18 border border-[#F0B775]/45 px-4 py-3 text-xs sm:text-sm text-[#5C3408] flex flex-wrap items-center justify-between gap-2">
              <span>{supabaseError}</span>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="px-3.5 py-1.5 rounded-xl bg-[#4D3C82] text-white text-xs font-bold hover:bg-[#3F316D] transition-colors cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {hasQuizletView && canShowLegacyWorkspace && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl border border-[#8B85C9]/20 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('quizlet')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    viewMode === 'quizlet'
                      ? 'bg-[#4D3C82] text-white'
                      : 'bg-[#F8F7FC] text-[#4D3C82] hover:bg-[#EDEBF8]'
                  }`}
                >
                  جناح الدراسة التفاعلي (Quizlet)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('legacy')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    viewMode === 'legacy'
                      ? 'bg-[#4D3C82] text-white'
                      : 'bg-[#F8F7FC] text-[#4D3C82] hover:bg-[#EDEBF8]'
                  }`}
                >
                  الدروس والملفات المرفقة ({topics.length})
                </button>
              </div>
              {linkedStudyChapterId && linkedTextbookId && (
                <Link
                  to={`/curriculum/textbooks/${encodeURIComponent(linkedTextbookId)}?chapter=${encodeURIComponent(linkedStudyChapterId)}`}
                  className="text-xs font-semibold text-[#4D3C82] hover:underline"
                >
                  فتح في مكتبة الكتاب{linkedTextbookTitle ? `: ${linkedTextbookTitle}` : ''}
                </Link>
              )}
            </div>
          )}

          {hasQuizletView && (viewMode === 'quizlet' || !canShowLegacyWorkspace) ? (
            <div className="space-y-4">
              {!canShowLegacyWorkspace && linkedStudyChapterId && linkedTextbookId && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <p className="text-xs font-semibold text-[#6B628A]">
                    مرتبط مباشرةً بالكتاب المنهجي المنشور
                    {linkedTextbookTitle ? `: ${linkedTextbookTitle}` : ''}
                  </p>
                  <Link
                    to={`/curriculum/textbooks/${encodeURIComponent(linkedTextbookId)}?chapter=${encodeURIComponent(linkedStudyChapterId)}`}
                    className="text-xs font-bold text-[#4D3C82] hover:underline"
                  >
                    عرض في مكتبة الكتاب
                  </Link>
                </div>
              )}
              {linkedStudyChapterId ? (
                <QuizletStudySuite
                  chapterId={linkedStudyChapterId}
                  chapterTitle={chapter.title}
                  textbookId={linkedTextbookId || undefined}
                />
              ) : (
                <QuizletStudySuite
                  chapterId={chapter.id}
                  chapterTitle={chapter.title}
                  initialPayload={normalizedLegacyQuizletPayload}
                />
              )}
            </div>
          ) : activeTopic ? (
            <TopicLessonWorkspace
              chapter={chapter}
              topic={activeTopic}
              chapterFiles={chapterFiles}
              isLoadingFiles={isLoadingFiles}
              filesNotice={filesNotice}
              progress={progress}
              activeTab={activeTab}
              onTabChange={handleTabChange}
              onToggleComplete={handleToggleComplete}
              onToggleBookmark={handleToggleBookmark}
              onRateFlashcard={handleRateFlashcard}
              onRecordQuickCheck={handleRecordQuickCheck}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-10 sm:p-14 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#F8F7FC] text-[#8B85C9] flex items-center justify-center mx-auto">
                <BookOpen className="w-7 h-7" />
              </div>
              <div className="space-y-2 max-w-lg mx-auto">
                <h1 className="text-2xl font-bold font-cairo text-[#2A2048]">
                  {chapter.title}
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {chapter.subtitle}
                </p>
                <p className="text-xs text-slate-500 pt-2">
                  يجري تجهيز دروس ومواضيع هذا الفصل من قِبل الإدارة التعليمية. يمكنك في الأثناء بدء جلسة دراسية مباشرة مع المعلم الذكي.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/student/ai-tutor?chapterId=${encodeURIComponent(chapter.id)}&topic=${encodeURIComponent(chapter.shortTitle)}`
                    )
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  اسأل المعلم الذكي عن هذا الفصل
                </button>
                <Link
                  to="/student/curriculum"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#8B85C9]/30 bg-white text-[#4D3C82] text-sm font-semibold hover:bg-[#F8F7FC] transition-colors"
                >
                  العودة إلى الفصول الستة
                </Link>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
