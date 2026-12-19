import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Bot,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Layers,
  Lightbulb,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sparkles,
  Sun,
  Target,
  X,
  Zap,
  Loader2,
} from 'lucide-react';
import 'katex/dist/katex.min.css';
import { curriculumService } from '../../services/curriculumService';
import { progressService } from '../../services/progressService';
import { aiTutorService } from '../../services/aiTutorService';
import { textbookService } from '../../services/textbookService';
import { ministerialService } from '../../services/ministerialService';
import { flashcardService } from '../../services/flashcardService';
import { questionBankService } from '../../services/questionBankService';
import { Flashcard, Lesson, Question, TextbookPage } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { getStudentPersona } from '../../lib/genderPersona';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { ensureLatexDelimited } from '../../lib/mathFormatting';
import {
  EXPLANATION_LEVEL_OPTIONS,
  ExplanationLevel,
  getAdjacentLessons,
  getPreferredAvailableLevel,
  getReadingModeClasses,
  isSectionVisible,
  LESSON_TABS,
  LessonTabId,
  ReadingFontSize,
  ReadingTone,
  resolveExplanationContent,
  resolveLessonSummary,
  resolveLessonTextbookHeaderHref,
  resolveTextbookPageTarget,
} from '../../components/lesson/lessonConfig';
import { LessonAiDrawer, LessonAiMessage } from '../../components/lesson/LessonAiDrawer';

interface SectionErrors {
  textbook: string | null;
  ministerial: string | null;
  flashcards: string | null;
}

const INITIAL_SECTION_ERRORS: SectionErrors = {
  textbook: null,
  ministerial: null,
  flashcards: null,
};

function readStoredReadingMode(): boolean {
  try {
    return localStorage.getItem('meyar_reading_mode') === 'true';
  } catch {
    return false;
  }
}

function readStoredFontSize(): ReadingFontSize {
  try {
    const stored = localStorage.getItem('meyar_reading_font_size');
    return stored === 'normal' || stored === 'large' || stored === 'xlarge' ? stored : 'large';
  } catch {
    return 'large';
  }
}

function readStoredTone(): ReadingTone {
  try {
    return localStorage.getItem('meyar_reading_tone') === 'warm' ? 'warm' : 'default';
  } catch {
    return 'default';
  }
}

function formatRoundLabel(round?: string): string {
  if (round === 'first') return 'الدور الأول';
  if (round === 'second') return 'الدور الثاني';
  if (round === 'third') return 'الدور الثالث';
  if (round === 'preliminary') return 'التمهيدي';
  return 'الدور التكميلي';
}

export function LessonView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName),
    [user?.gender, user?.fullName]
  );

  // Core lesson state
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [unitLessons, setUnitLessons] = useState<Lesson[]>([]);
  const [isCompleted, setIsCompleted] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [progressId, setProgressId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [isCompleting, setIsCompleting] = useState(false);
  const [isBookmarking, setIsBookmarking] = useState(false);
  const [progressError, setProgressError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Secondary resources
  const [textbookPages, setTextbookPages] = useState<TextbookPage[]>([]);
  const [ministerialQuestions, setMinisterialQuestions] = useState<Question[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [sectionErrors, setSectionErrors] = useState<SectionErrors>(INITIAL_SECTION_ERRORS);

  // Navigation & explanation controls
  const [activeTab, setActiveTab] = useState<LessonTabId>('all');
  const [activeLevel, setActiveLevel] = useState<ExplanationLevel>('detailed');

  // Ministerial solution expansion
  const [expandedSolutions, setExpandedSolutions] = useState<Record<string, boolean>>({});
  const [loadingSolutions, setLoadingSolutions] = useState<Record<string, boolean>>({});
  const [solutionErrors, setSolutionErrors] = useState<Record<string, string>>({});

  // Interactive Try Yourself (Stage H)
  const [tryAnswer, setTryAnswer] = useState<string>('');
  const [trySubmitted, setTrySubmitted] = useState(false);
  const [tryShowHint, setTryShowHint] = useState(false);

  // Mini Quiz (Stage I)
  const [quizAnswers, setQuizAnswers] = useState<Record<number, string>>({});
  const [quizSubmitted, setQuizSubmitted] = useState<Record<number, boolean>>({});

  // Contextual AI Tutor Drawer (Stage J)
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [aiChatMessages, setAiChatMessages] = useState<LessonAiMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [isSocraticMode, setIsSocraticMode] = useState(false);

  // Reading Mode preferences
  const [isReadingMode, setIsReadingMode] = useState<boolean>(readStoredReadingMode);
  const [readingFontSize, setReadingFontSize] = useState<ReadingFontSize>(readStoredFontSize);
  const [readingTone, setReadingTone] = useState<ReadingTone>(readStoredTone);

  // Guards stale async updates when navigating between lessons rapidly
  const activeLessonIdRef = useRef<string | undefined>(id);
  activeLessonIdRef.current = id;

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const toggleReadingMode = useCallback(() => {
    setIsReadingMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('meyar_reading_mode', String(next));
      } catch {
        // Non-fatal storage limitation
      }
      return next;
    });
  }, []);

  const handleFontSizeChange = useCallback((size: ReadingFontSize) => {
    setReadingFontSize(size);
    try {
      localStorage.setItem('meyar_reading_font_size', size);
    } catch {
      // Non-fatal storage limitation
    }
  }, []);

  const handleToneChange = useCallback((tone: ReadingTone) => {
    setReadingTone(tone);
    try {
      localStorage.setItem('meyar_reading_tone', tone);
    } catch {
      // Non-fatal storage limitation
    }
  }, []);

  // Load lesson + resources cleanly with cancellation & per-section error isolation
  useEffect(() => {
    if (!id || !user?.uid) return;
    let cancelled = false;
    const currentLessonId = id;
    const currentUserId = user.uid;

    // Reset lesson-scoped interactive states without losing reading preferences
    setIsLoading(true);
    setLoadError(null);
    setActionFeedback(null);
    setLesson(null);
    setUnitLessons([]);
    setIsCompleted(false);
    setIsBookmarked(false);
    setProgressId(null);
    setProgressError(null);
    setTextbookPages([]);
    setMinisterialQuestions([]);
    setFlashcards([]);
    setSectionErrors(INITIAL_SECTION_ERRORS);
    setExpandedSolutions({});
    setLoadingSolutions({});
    setSolutionErrors({});
    setTryAnswer('');
    setTrySubmitted(false);
    setTryShowHint(false);
    setQuizAnswers({});
    setQuizSubmitted({});
    setAiChatMessages([]);
    setAiInput('');

    async function load() {
      let loadedLesson: Lesson | null = null;
      try {
        loadedLesson = await curriculumService.getLesson(currentLessonId);
      } catch {
        if (!cancelled) {
          setLoadError('تعذر تحميل الدرس حالياً. تحقق من الاتصال وأعد المحاولة.');
          setIsLoading(false);
        }
        return;
      }

      if (cancelled) return;
      if (!loadedLesson) {
        setLesson(null);
        setIsLoading(false);
        return;
      }

      setLesson(loadedLesson);

      const [pagesRes, ministerialsRes, cardsRes, siblingsRes, lessonProgressRes, bookmarkRes] =
        await Promise.allSettled([
          textbookService.getPagesForLesson(currentLessonId),
          ministerialService.getMinisterialsForLesson(currentLessonId),
          flashcardService.getFlashcardsForLesson(currentLessonId),
          loadedLesson.unitId
            ? curriculumService.getLessons(loadedLesson.unitId, false)
            : Promise.resolve([] as Lesson[]),
          progressService.getLessonProgress(currentUserId, currentLessonId),
          progressService.checkBookmark(currentUserId, currentLessonId),
        ]);

      if (cancelled) return;

      const nextErrors: SectionErrors = {
        textbook: null,
        ministerial: null,
        flashcards: null,
      };

      if (pagesRes.status === 'fulfilled') {
        setTextbookPages(pagesRes.value);
      } else {
        nextErrors.textbook = 'تعذر تحميل صفحات الكتاب المرتبطة بهذا الدرس حالياً.';
      }

      if (ministerialsRes.status === 'fulfilled') {
        setMinisterialQuestions(ministerialsRes.value);
      } else {
        nextErrors.ministerial = 'تعذر تحميل الأسئلة الوزارية المرتبطة بهذا الدرس حالياً.';
      }

      if (cardsRes.status === 'fulfilled') {
        setFlashcards(cardsRes.value);
      } else {
        nextErrors.flashcards = 'تعذر تحميل بطاقات المراجعة المرتبطة بهذا الدرس حالياً.';
      }

      if (siblingsRes.status === 'fulfilled') {
        setUnitLessons(siblingsRes.value);
      }

      if (lessonProgressRes.status === 'fulfilled' && lessonProgressRes.value?.status === 'completed') {
        setIsCompleted(true);
      }

      if (bookmarkRes.status === 'fulfilled') {
        setIsBookmarked(bookmarkRes.value);
      }

      // Initialize/touch lesson progress sequentially after reading status to avoid concurrent write/read races
      try {
        const startedId = await progressService.startLesson(
          currentUserId,
          currentLessonId,
          loadedLesson.chapterId,
          loadedLesson.unitId
        );
        if (!cancelled) {
          setProgressId(startedId);
        }
      } catch {
        if (!cancelled) {
          setProgressError('تعذر تهيئة سجل التقدم لهذا الدرس حالياً. يمكنك متابعة القراءة وإعادة المحاولة لاحقاً.');
        }
      }

      if (cancelled) return;
      setSectionErrors(nextErrors);
      setIsLoading(false);
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [id, user?.uid, reloadKey]);

  const toggleMinisterialSolution = useCallback(
    async (q: Question) => {
      const targetLessonId = activeLessonIdRef.current;
      const currentlyExpanded = Boolean(expandedSolutions[q.id]);
      if (currentlyExpanded) {
        setExpandedSolutions((prev) => ({ ...prev, [q.id]: false }));
        return;
      }

      if (q.solution === undefined && q.correctAnswer === undefined) {
        setSolutionErrors((prev) => {
          const next = { ...prev };
          delete next[q.id];
          return next;
        });
        setLoadingSolutions((prev) => ({ ...prev, [q.id]: true }));
        try {
          const revealed = await questionBankService.revealSolution(q.id);
          if (!isMountedRef.current || activeLessonIdRef.current !== targetLessonId) return;
          setMinisterialQuestions((prev) =>
            prev.map((item) =>
              item.id === q.id
                ? {
                    ...item,
                    correctAnswer: revealed.correctAnswer,
                    acceptedAnswers: revealed.acceptedAnswers,
                    solution: revealed.solution,
                    explanation: revealed.explanation,
                  }
                : item
            )
          );
        } catch {
          if (!isMountedRef.current || activeLessonIdRef.current !== targetLessonId) return;
          setSolutionErrors((prev) => ({
            ...prev,
            [q.id]: 'تعذر تحميل الحل النموذجي الآن. حاول مرة أخرى.',
          }));
          setLoadingSolutions((prev) => ({ ...prev, [q.id]: false }));
          return;
        } finally {
          if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
            setLoadingSolutions((prev) => ({ ...prev, [q.id]: false }));
          }
        }
      }

      setExpandedSolutions((prev) => ({ ...prev, [q.id]: true }));
    },
    [expandedSolutions]
  );

  const handleComplete = useCallback(async () => {
    if (!progressId || isCompleted || isCompleting) return;
    const targetLessonId = activeLessonIdRef.current;
    setIsCompleting(true);
    setActionFeedback(null);
    try {
      await progressService.completeLesson(progressId);
      if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
        setIsCompleted(true);
      }
    } catch {
      if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
        setActionFeedback('تعذر حفظ إتمام الدرس الآن. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
        setIsCompleting(false);
      }
    }
  }, [progressId, isCompleted, isCompleting]);

  const handleToggleBookmark = useCallback(async () => {
    if (!user?.uid || !id || isBookmarking) return;
    const targetLessonId = id;
    setIsBookmarking(true);
    setActionFeedback(null);
    try {
      const result = await progressService.toggleBookmark(user.uid, targetLessonId);
      if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
        setIsBookmarked(result);
      }
    } catch {
      if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
        setActionFeedback('تعذر تحديث حفظ الدرس في المفضلة. يرجى المحاولة لاحقاً.');
      }
    } finally {
      if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
        setIsBookmarking(false);
      }
    }
  }, [user?.uid, id, isBookmarking]);

  const handleSendAiMessage = useCallback(
    async (textToSend?: string) => {
      const text = (textToSend ?? aiInput).trim();
      if (!text || !lesson || !user?.uid || isAiTyping) return;
      const targetLessonId = lesson.id;

      const userMsg: LessonAiMessage = { role: 'user', content: text };
      const updatedHistory = [...aiChatMessages, userMsg];
      setAiChatMessages(updatedHistory);
      if (!textToSend) setAiInput('');
      setIsAiTyping(true);

      try {
        const context = {
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          chapterId: lesson.chapterId,
          unitId: lesson.unitId,
          pageText:
            lesson.textbookExcerpt ||
            textbookPages
              .map((p) => p.extractedText || '')
              .filter(Boolean)
              .slice(0, 3)
              .join('\n'),
        };

        const response = await aiTutorService.askTutor({
          messages: updatedHistory.map((m) => ({ role: m.role, content: m.content })),
          context,
          teachingMode: isSocraticMode
            ? 'socratic'
            : activeLevel === 'quick' || activeLevel === 'simplified'
              ? 'simple'
              : activeLevel,
        });

        if (!isMountedRef.current || activeLessonIdRef.current !== targetLessonId) return;
        setAiChatMessages([...updatedHistory, { role: 'ai', content: response.answer }]);
      } catch {
        if (!isMountedRef.current || activeLessonIdRef.current !== targetLessonId) return;
        setAiChatMessages([
          ...updatedHistory,
          {
            role: 'ai',
            content: 'عذراً، حدثت مشكلة أثناء محادثة المعلم الذكي. يمكنك المحاولة مرة أخرى.',
          },
        ]);
      } finally {
        if (isMountedRef.current && activeLessonIdRef.current === targetLessonId) {
          setIsAiTyping(false);
        }
      }
    },
    [aiInput, lesson, user?.uid, isAiTyping, aiChatMessages, textbookPages, isSocraticMode, activeLevel]
  );

  const openAiTutorWithPrompt = useCallback(
    (promptText: string) => {
      setIsAiDrawerOpen(true);
      void handleSendAiMessage(promptText);
    },
    [handleSendAiMessage]
  );

  // Derived view models (pure & memoized)
  const reading = useMemo(
    () => getReadingModeClasses(isReadingMode, readingFontSize, readingTone),
    [isReadingMode, readingFontSize, readingTone]
  );

  const explanationView = useMemo(
    () => (lesson ? resolveExplanationContent(lesson, activeLevel) : null),
    [lesson, activeLevel]
  );

  // Deterministically move off an unavailable level when a lesson has partial level availability
  useEffect(() => {
    if (!explanationView || !explanationView.hasLevelVariants) return;
    if (!explanationView.availableLevels[activeLevel]) {
      const preferred = getPreferredAvailableLevel(explanationView.availableLevels);
      if (preferred && preferred !== activeLevel) {
        setActiveLevel(preferred);
      }
    }
  }, [explanationView, activeLevel]);

  const summaryView = useMemo(() => (lesson ? resolveLessonSummary(lesson) : null), [lesson]);

  const adjacent = useMemo(
    () => (lesson ? getAdjacentLessons(unitLessons, lesson.id) : null),
    [unitLessons, lesson]
  );

  const textbookHeaderHref = useMemo(
    () => (lesson ? resolveLessonTextbookHeaderHref(lesson, textbookPages) : null),
    [lesson, textbookPages]
  );

  const renderTabIcon = (tabId: LessonTabId) => {
    switch (tabId) {
      case 'all':
        return <Layers className="w-3.5 h-3.5 shrink-0" />;
      case 'explanation':
        return <Zap className="w-3.5 h-3.5 shrink-0" />;
      case 'summary':
        return <FileText className="w-3.5 h-3.5 shrink-0" />;
      case 'examples':
        return <BookOpen className="w-3.5 h-3.5 shrink-0" />;
      case 'flashcards':
        return <Sparkles className="w-3.5 h-3.5 shrink-0" />;
      case 'ministerial':
        return <ShieldAlert className="w-3.5 h-3.5 shrink-0" />;
      case 'quiz':
        return <CheckCircle className="w-3.5 h-3.5 shrink-0" />;
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] gap-3 text-slate-500">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
        <p className="text-sm font-medium">جاري تحميل محتوى الدرس...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-danger-50 text-danger-600 flex items-center justify-center">
          <AlertTriangle className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold font-cairo text-slate-900">تعذر فتح الدرس</h2>
        <p className="text-sm text-slate-600">{loadError}</p>
        <div className="flex items-center justify-center gap-3">
          <Button onClick={() => setReloadKey((k) => k + 1)} className="gap-1.5">
            <RefreshCw className="w-4 h-4" />
            إعادة المحاولة
          </Button>
          <Button variant="outline" onClick={() => navigate('/student/curriculum')}>
            العودة للمنهج
          </Button>
        </div>
      </div>
    );
  }

  if (!lesson) {
    return (
      <div className="text-center py-20 space-y-4">
        <BookOpen className="w-12 h-12 mx-auto text-slate-300" />
        <h2 className="text-2xl font-bold font-cairo text-slate-700">الدرس غير موجود</h2>
        <Button onClick={() => navigate('/student/curriculum')}>العودة للمنهج</Button>
      </div>
    );
  }

  const structured = lesson.structuredContent;
  const fallbackObjectives =
    !structured?.beforeYouStart && Array.isArray(lesson.learningObjectives)
      ? lesson.learningObjectives.filter(Boolean)
      : [];
  const legacyFormulas =
    (!structured?.formulas || structured.formulas.length === 0) && Array.isArray(lesson.formulas)
      ? lesson.formulas.filter(Boolean)
      : [];
  const legacyExamples =
    Array.isArray(lesson.examples) && lesson.examples.length > 0
      ? lesson.examples.filter(Boolean)
      : [];
  const hasTextbookContent = Boolean(
    lesson.textbookExcerpt?.trim() || textbookPages.length > 0 || sectionErrors.textbook
  );
  const hasWorkedExample = Boolean(structured?.workedExample);

  const tabCountFor = (tabId: LessonTabId): number | null => {
    if (tabId === 'ministerial') return ministerialQuestions.length;
    if (tabId === 'flashcards') return flashcards.length;
    if (tabId === 'quiz') {
      return (structured?.tryYourself ? 1 : 0) + (structured?.miniQuiz?.length || 0);
    }
    return null;
  };

  return (
    <div
      dir="rtl"
      className={cn(
        'space-y-6 sm:space-y-7 max-w-5xl mx-auto pb-28 min-w-0',
        reading.shellTint
      )}
    >
      {/* Top Breadcrumb & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={() => navigate(`/student/unit/${lesson.unitId}`)}
            className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-primary-600 transition-colors motion-reduce:transition-none min-h-[38px]"
          >
            <ArrowRight className="w-4 h-4 shrink-0" />
            <span>العودة لمحتوى الوحدة</span>
          </button>
          {adjacent && adjacent.currentIndex >= 0 && adjacent.totalLessons > 1 && (
            <span className="text-xs font-semibold text-slate-500 bg-surface-subtle border border-border-hairline px-2.5 py-1 rounded-lg tabular-nums">
              الدرس {adjacent.currentIndex + 1} من {adjacent.totalLessons}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={toggleReadingMode}
            title={isReadingMode ? 'إلغاء تفعيل وضع القراءة' : 'تفعيل وضع القراءة المريح للعين'}
            className={cn(
              'gap-1.5 text-xs min-h-[40px] transition-colors motion-reduce:transition-none',
              isReadingMode
                ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200 font-bold'
                : 'text-slate-700 hover:bg-slate-100'
            )}
          >
            {isReadingMode ? (
              <EyeOff className="w-4 h-4 text-amber-700" />
            ) : (
              <Eye className="w-4 h-4 text-slate-600" />
            )}
            <span>{isReadingMode ? 'وضع القراءة: مفعّل' : 'وضع القراءة'}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleToggleBookmark()}
            disabled={isBookmarking}
            className={cn(
              'gap-1.5 text-xs min-h-[40px]',
              isBookmarked && 'text-primary-700 bg-primary-50 border-primary-200'
            )}
          >
            {isBookmarked ? (
              <BookmarkCheck className="w-4 h-4 text-primary-600" />
            ) : (
              <Bookmark className="w-4 h-4" />
            )}
            <span>{isBookmarked ? 'محفوظ في المفضلة' : 'حفظ الدرس'}</span>
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsAiDrawerOpen(true)}
            className="gap-1.5 text-xs min-h-[40px] shadow-xs"
          >
            <Bot className="w-4 h-4" />
            <span>معلّم مِعيار الذكي</span>
          </Button>

          <Link to={`/student/ai-tutor?lessonId=${lesson.id}&chapterId=${lesson.chapterId}`}>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs min-h-[40px] border-primary-200 text-primary-700 hover:bg-primary-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>الاستوديو الكامل</span>
            </Button>
          </Link>
        </div>
      </div>

      {actionFeedback && (
        <div
          role="alert"
          className="p-3 rounded-xl border border-danger-200 bg-danger-50 text-danger-800 text-xs font-bold flex items-center justify-between gap-2"
        >
          <span>{actionFeedback}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="إغلاق التنبيه"
            className="p-1 hover:bg-danger-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Comfort Reading Toolbar */}
      {isReadingMode && (
        <div className="p-3.5 sm:p-4 rounded-xl border border-amber-200/90 bg-amber-50/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900 font-bold font-cairo">
            <BookOpen className="w-4 h-4 text-amber-700 shrink-0" />
            <span>وضع القراءة المريح مفعّل على جميع أجزاء الدرس، الأمثلة، البطاقات، والأسئلة</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center bg-white rounded-lg border border-amber-200 p-0.5">
              <span className="px-2 text-[11px] text-amber-800 font-medium">الخط:</span>
              {(
                [
                  { id: 'normal', label: 'عادي' },
                  { id: 'large', label: 'كبير' },
                  { id: 'xlarge', label: 'كبير جداً' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleFontSizeChange(opt.id)}
                  aria-pressed={readingFontSize === opt.id}
                  className={cn(
                    'px-2.5 py-1 rounded text-xs transition-colors motion-reduce:transition-none',
                    readingFontSize === opt.id
                      ? 'bg-amber-200/80 text-amber-950 font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center bg-white rounded-lg border border-amber-200 p-0.5">
              <button
                type="button"
                onClick={() => handleToneChange('default')}
                aria-pressed={readingTone === 'default'}
                className={cn(
                  'px-2.5 py-1 rounded text-xs transition-colors motion-reduce:transition-none flex items-center gap-1',
                  readingTone === 'default'
                    ? 'bg-slate-100 text-slate-900 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <Sun className="w-3 h-3 text-slate-500" />
                نهاري
              </button>
              <button
                type="button"
                onClick={() => handleToneChange('warm')}
                aria-pressed={readingTone === 'warm'}
                className={cn(
                  'px-2.5 py-1 rounded text-xs transition-colors motion-reduce:transition-none flex items-center gap-1',
                  readingTone === 'warm'
                    ? 'bg-amber-200/90 text-amber-950 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                دافئ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lesson Header Banner (uses B1 gender-aware hero gradient) */}
      <div
        className={cn(
          'rounded-2xl p-5 sm:p-7 text-white relative overflow-hidden bg-gradient-to-l shadow-sm',
          persona.heroCardGradient
        )}
      >
        <div className="relative z-10 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white/15 text-white border border-white/20">
              درس منهجي تفاعلي
            </span>
            <span className="text-xs text-white/85 flex items-center gap-1 tabular-nums">
              <Clock className="w-3.5 h-3.5" /> {lesson.duration || 20} دقيقة
            </span>
            {isCompleted && (
              <span className="text-xs text-emerald-100 bg-emerald-900/50 border border-emerald-400/40 px-2.5 py-0.5 rounded-lg flex items-center gap-1 font-semibold">
                <CheckCircle className="w-3.5 h-3.5" /> تم الإتمام
              </span>
            )}
          </div>

          <h1 className="text-xl sm:text-3xl font-extrabold font-cairo leading-snug break-words">
            {lesson.title}
          </h1>
          {lesson.description && (
            <p className="text-white/85 text-sm sm:text-base max-w-3xl leading-relaxed">
              {lesson.description}
            </p>
          )}

          {/* Explanation Level Switcher */}
          <div className="pt-2">
            <p className="text-xs text-white/85 mb-2 font-medium flex items-center gap-1.5 flex-wrap">
              <Sliders className="w-3.5 h-3.5 shrink-0" />
              <span>اختر مستوى الشرح الذي يناسبك:</span>
              {explanationView && !explanationView.hasLevelVariants && (
                <span className="text-[11px] bg-white/15 border border-white/25 text-white px-2 py-0.5 rounded-md font-semibold">
                  لا تتوفر مستويات منفصلة لهذا الدرس حالياً
                </span>
              )}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="مستويات الشرح">
              {EXPLANATION_LEVEL_OPTIONS.map((lvl) => {
                const isAvailable = Boolean(explanationView?.availableLevels[lvl.key]);
                const isSelected = isAvailable && activeLevel === lvl.key;
                return (
                  <button
                    key={lvl.key}
                    type="button"
                    disabled={!isAvailable}
                    aria-disabled={!isAvailable}
                    aria-pressed={isAvailable ? isSelected : undefined}
                    aria-label={
                      isAvailable
                        ? `${lvl.title} — ${lvl.sub}`
                        : `${lvl.title} — غير متوفر لهذا الدرس`
                    }
                    onClick={() => {
                      if (!isAvailable) return;
                      setActiveLevel(lvl.key);
                      if (activeTab !== 'all' && activeTab !== 'explanation') {
                        setActiveTab('explanation');
                      }
                    }}
                    className={cn(
                      'p-2.5 rounded-xl text-right transition-all motion-reduce:transition-none border text-xs',
                      !isAvailable
                        ? 'bg-white/5 text-white/55 border-white/15 border-dashed cursor-not-allowed'
                        : isSelected
                          ? 'bg-white text-slate-900 border-white font-bold shadow-sm'
                          : 'bg-white/10 text-white/95 border-white/20 hover:bg-white/20 cursor-pointer'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold">{lvl.title}</span>
                      {!isAvailable && (
                        <span className="text-[10px] font-semibold bg-white/15 text-white/90 px-1.5 py-0.5 rounded shrink-0">
                          غير متوفر
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] opacity-80 mt-0.5">{lvl.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Centralized Sticky Tab Navigation */}
      <div
        role="tablist"
        aria-label="أقسام الدرس"
        className={cn(
          'sticky top-2 z-20 border rounded-xl p-1.5 w-full max-w-full min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar shadow-xs',
          reading.cardSurface
        )}
      >
        {LESSON_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const count = tabCountFor(tab.id);
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              id={`lesson-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`lesson-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'min-h-[40px] px-3 py-2 rounded-lg text-xs font-bold transition-colors motion-reduce:transition-none whitespace-nowrap shrink-0 flex items-center gap-1.5',
                isActive ? tab.activeClassName : 'text-slate-600 hover:bg-slate-100'
              )}
            >
              {renderTabIcon(tab.id)}
              <span>{tab.label}</span>
              {count !== null && (
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums',
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Panel */}
      <div
        role="tabpanel"
        id={`lesson-panel-${activeTab}`}
        aria-labelledby={`lesson-tab-${activeTab}`}
        className="space-y-6 min-w-0"
      >
        {/* ═══ TAB: EXPLANATION (Stage A, B, Unified Explanation Levels + Stage C without duplication) ═══ */}
        {isSectionVisible(activeTab, 'beforeYouStart') &&
          ((structured?.beforeYouStart &&
            ((Array.isArray(structured.beforeYouStart.whatYouWillLearn) &&
              structured.beforeYouStart.whatYouWillLearn.length > 0) ||
              (Array.isArray(structured.beforeYouStart.prerequisites) &&
                structured.beforeYouStart.prerequisites.length > 0) ||
              Boolean(structured.beforeYouStart.whyItMatters?.trim()))) ||
            fallbackObjectives.length > 0) && (
            <Card className={cn('shadow-xs', reading.cardSurface)}>
              <CardContent className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg">
                  <Compass className="w-5 h-5 text-primary-600 shrink-0" />
                  <span>قبل أن تبدأ</span>
                </div>

                {structured?.beforeYouStart ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {Array.isArray(structured.beforeYouStart.whatYouWillLearn) &&
                      structured.beforeYouStart.whatYouWillLearn.length > 0 && (
                        <div className={cn('p-4 rounded-xl border', reading.subtleSurface)}>
                          <h4 className="font-bold text-xs text-primary-800 mb-2 flex items-center gap-1.5">
                            <Target className="w-4 h-4 text-primary-600 shrink-0" /> ماذا ستتعلم؟
                          </h4>
                          <ul
                            className={cn(
                              'space-y-1.5 text-slate-700 list-disc list-inside',
                              reading.text
                            )}
                          >
                            {structured.beforeYouStart.whatYouWillLearn.map((item, idx) => (
                              <li key={idx}>
                                <MathMarkdown inline content={item} />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    {Array.isArray(structured.beforeYouStart.prerequisites) &&
                      structured.beforeYouStart.prerequisites.length > 0 && (
                        <div className={cn('p-4 rounded-xl border', reading.subtleSurface)}>
                          <h4 className="font-bold text-xs text-warning-700 mb-2 flex items-center gap-1.5">
                            <BookOpen className="w-4 h-4 text-warning-600 shrink-0" /> المتطلبات السابقة
                          </h4>
                          <ul
                            className={cn(
                              'space-y-1.5 text-slate-700 list-disc list-inside',
                              reading.text
                            )}
                          >
                            {structured.beforeYouStart.prerequisites.map((item, idx) => (
                              <li key={idx}>
                                <MathMarkdown inline content={item} />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    {structured.beforeYouStart.whyItMatters?.trim() && (
                      <div className={cn('p-4 rounded-xl border', reading.subtleSurface)}>
                        <h4 className="font-bold text-xs text-success-700 mb-2 flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-success-600 shrink-0" /> لماذا هذا الدرس مهم؟
                        </h4>
                        <div className={cn('text-slate-700', reading.text)}>
                          <MathMarkdown inline content={structured.beforeYouStart.whyItMatters} />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <ul className={cn('space-y-2 text-slate-700 list-disc list-inside', reading.text)}>
                    {fallbackObjectives.map((obj, idx) => (
                      <li key={idx}>
                        <MathMarkdown inline content={obj} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

        {isSectionVisible(activeTab, 'coreConcept') && structured?.coreConcept && (
          <Card className={cn('border-amber-200 bg-amber-50/50 shadow-xs', isReadingMode && readingTone === 'warm' && 'bg-[#FFF8E1]')}>
            <CardContent className="p-5 sm:p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-amber-900 font-bold font-cairo text-base sm:text-lg">
                <Lightbulb className="w-5 h-5 text-amber-600 shrink-0" />
                <span>الفكرة الأساسية ببساطة</span>
              </div>
              <div className={cn('text-slate-800', reading.text)}>
                <MathMarkdown content={structured.coreConcept} className={reading.prose} />
              </div>
            </CardContent>
          </Card>
        )}

        {isSectionVisible(activeTab, 'explanation') && explanationView && (
          <Card className={cn('border-primary-200 shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-7 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border-hairline pb-3">
                <div className="flex items-center gap-2 font-bold text-primary-900 text-base sm:text-lg font-cairo min-w-0">
                  <Zap className="w-5 h-5 text-primary-600 shrink-0" />
                  <span className="break-words">{explanationView.primaryHeading}</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    openAiTutorWithPrompt(
                      `اشرح لي درس (${lesson.title}) بطريقة أبسط مع أمثلة إضافية.`
                    )
                  }
                  className="min-h-[40px] text-xs gap-1.5 text-primary-700 border-primary-200 hover:bg-primary-50 shrink-0 self-start sm:self-auto"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>لم أفهم؟ اشرح لي أبسط</span>
                </Button>
              </div>

              {explanationView.isLevelFallback && (
                <p
                  role="note"
                  className="text-xs text-slate-700 bg-surface-subtle border border-border-hairline rounded-lg px-3 py-2"
                >
                  {explanationView.hasLevelVariants
                    ? 'هذا المستوى غير متوفر بشكل منفصل لهذا الدرس حالياً، لذلك نعرض لك الشرح المنهجي الأساسي.'
                    : 'لا تتوفر مستويات شرح منفصلة لهذا الدرس حالياً؛ يُعرض الشرح المنهجي الأساسي كاملاً أدناه.'}
                </p>
              )}

              {explanationView.primaryText ? (
                <div className={cn('text-slate-800 min-w-0', reading.text)}>
                  <MathMarkdown
                    content={explanationView.primaryText}
                    className={reading.prose}
                  />
                </div>
              ) : (
                <p className="text-sm text-slate-500 py-4">
                  لم يُضَف نص شرح تفصيلي لهذا الدرس بعد. يمكنك مراجعة الكتاب المنهجي أو سؤال المعلم الذكي.
                </p>
              )}

              {explanationView.extraCurriculumText && (
                <details
                  key={`extra-curriculum-${lesson.id}-${activeLevel}`}
                  className={cn(
                    'group rounded-xl border border-border-hairline overflow-hidden',
                    reading.subtleSurface
                  )}
                >
                  <summary className="cursor-pointer list-none px-4 py-3 text-xs sm:text-sm font-bold font-cairo text-slate-800 hover:text-primary-700 flex items-center justify-between gap-2 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-inset">
                    <span className="flex items-center gap-2 min-w-0">
                      <BookOpen className="w-4 h-4 text-primary-600 shrink-0" />
                      <span>عرض الشرح المنهجي الكامل الإضافي</span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-180" />
                  </summary>
                  <div
                    className={cn(
                      'px-4 pb-4 pt-3 border-t border-border-hairline text-slate-800 min-w-0',
                      reading.text
                    )}
                  >
                    <MathMarkdown
                      content={explanationView.extraCurriculumText}
                      className={reading.prose}
                    />
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        )}

        {/* ═══ TAB: SUMMARY & FORMULAS (Quick recap + Teacher notes + Stage D + Stage G) ═══ */}
        {isSectionVisible(activeTab, 'summary') &&
          summaryView &&
          (activeTab === 'summary' ||
            summaryView.teacherNotes ||
            (summaryView.quickRecap && activeLevel !== 'quick')) && (
            <Card className={cn('border-amber-200 shadow-xs', reading.cardSurface)}>
              <CardContent className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg border-b border-border-hairline pb-3">
                  <FileText className="w-5 h-5 text-amber-600 shrink-0" />
                  <span>ملخص الدرس المركّز</span>
                </div>

                {summaryView.quickRecap && (activeTab === 'summary' || activeLevel !== 'quick') ? (
                  <div className={cn('p-4 rounded-xl border border-amber-200/80 bg-amber-50/40', reading.text)}>
                    <span className="text-xs font-bold text-amber-900 block mb-1.5">
                      الخلاصة السريعة:
                    </span>
                    <MathMarkdown content={summaryView.quickRecap} className={reading.prose} />
                  </div>
                ) : activeTab === 'summary' && summaryView.coreConcept ? (
                  <div className={cn('p-4 rounded-xl border border-amber-200/80 bg-amber-50/40', reading.text)}>
                    <span className="text-xs font-bold text-amber-900 block mb-1.5">
                      الفكرة المحورية:
                    </span>
                    <MathMarkdown content={summaryView.coreConcept} className={reading.prose} />
                  </div>
                ) : null}

                {summaryView.teacherNotes && (
                  <div className={cn('p-4 rounded-xl border', reading.subtleSurface, reading.text)}>
                    <span className="text-xs font-bold text-slate-700 block mb-1.5">
                      ملاحظات وتنبيهات الدرس:
                    </span>
                    <MathMarkdown content={summaryView.teacherNotes} className={reading.prose} />
                  </div>
                )}

                {activeTab === 'summary' && !summaryView.hasSummaryContent && (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    لا يتوفر ملخص منفصل أو قوانين مضافة لهذا الدرس حالياً. يمكنك مراجعة تبويب «الشرح».
                  </p>
                )}
              </CardContent>
            </Card>
          )}

        {isSectionVisible(activeTab, 'formulas') &&
          ((structured?.formulas && structured.formulas.length > 0) ||
            legacyFormulas.length > 0) && (
            <Card className={cn('shadow-xs', reading.cardSurface)}>
              <CardContent className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg border-b border-border-hairline pb-3">
                  <Sparkles className="w-5 h-5 text-primary-600 shrink-0" />
                  <span>القوانين الأساسية (المعنى وطريقة الاستخدام)</span>
                </div>

                {structured?.formulas && structured.formulas.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {structured.formulas.map((form, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          'p-4 sm:p-5 rounded-xl border shadow-2xs space-y-3 min-w-0',
                          reading.cardSurface
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 text-sm">{form.title}</span>
                          <span className="text-[11px] bg-surface-subtle text-slate-600 px-2 py-0.5 rounded font-mono shrink-0">
                            قانون #{idx + 1}
                          </span>
                        </div>
                        <div
                          className={cn(
                            'rounded-lg border px-3 text-center overflow-x-auto text-primary-900 font-semibold',
                            reading.subtleSurface,
                            reading.mathBlock
                          )}
                        >
                          <MathMarkdown mathOnlyDisplay content={form.latex} />
                        </div>
                        <div className={cn('space-y-1.5 text-slate-700', reading.text)}>
                          <div>
                            <strong className="text-slate-900">المعنى:</strong>{' '}
                            <MathMarkdown inline content={form.meaning} />
                          </div>
                          <div>
                            <strong className="text-slate-900">متى يُستخدم:</strong>{' '}
                            <MathMarkdown inline content={form.whenToUse} />
                          </div>
                          <div>
                            <strong className="text-primary-700">كيف تتعرف عليه بالمسألة:</strong>{' '}
                            <MathMarkdown inline content={form.howToIdentify} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {legacyFormulas.map((formula, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          'rounded-xl border px-4 overflow-x-auto text-center',
                          reading.subtleSurface,
                          reading.mathBlock
                        )}
                      >
                        <MathMarkdown mathOnlyDisplay content={formula} />
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

        {isSectionVisible(activeTab, 'commonMistakes') &&
          structured?.commonMistakes &&
          structured.commonMistakes.length > 0 && (
            <Card className={cn('border-danger-200 bg-danger-50/30 shadow-xs', isReadingMode && readingTone === 'warm' && 'bg-[#FFF5F2]')}>
              <CardContent className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2 text-danger-800 font-bold font-cairo text-base sm:text-lg">
                  <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0" />
                  <span>أخطاء شائعة يجب تجنبها</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {structured.commonMistakes.map((mistake, idx) => (
                    <div
                      key={idx}
                      className={cn('p-4 rounded-xl border border-danger-100 space-y-2', reading.cardSurface)}
                    >
                      <div className={cn('flex items-start gap-2 text-danger-700 font-bold', reading.text)}>
                        <X className="w-4 h-4 shrink-0 mt-1 text-danger-600" />
                        <span>
                          الخطأ الشائع: <MathMarkdown inline content={mistake.mistake} />
                        </span>
                      </div>
                      <div className={cn('flex items-start gap-2 text-success-700 font-bold', reading.text)}>
                        <Check className="w-4 h-4 shrink-0 mt-1 text-success-600" />
                        <span>
                          التصحيح: <MathMarkdown inline content={mistake.correction} />
                        </span>
                      </div>
                      <div className={cn('text-slate-600 pt-2 border-t border-border-hairline', reading.text)}>
                        <strong className="text-slate-800">نصيحة الامتحان:</strong>{' '}
                        <MathMarkdown inline content={mistake.tip} />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

        {/* ═══ TAB: EXAMPLES & TEXTBOOK (Textbook Excerpt + Safe Page Links + Stage E & F) ═══ */}
        {isSectionVisible(activeTab, 'textbook') && (hasTextbookContent || activeTab === 'examples') && (
          <Card className={cn('border-blue-200 shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-blue-100 pb-3">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg">
                  <BookOpen className="w-5 h-5 text-blue-600 shrink-0" />
                  <span>الكتاب المنهجي الرسمي (المصدر المعتمد)</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {((lesson.textbookPageStart && lesson.textbookPageStart > 0) ||
                    (lesson.textbookPageEnd && lesson.textbookPageEnd > 0)) && (
                    <span className="text-xs bg-surface-subtle text-slate-700 px-2.5 py-1 rounded-lg font-mono font-bold tabular-nums">
                      الصفحات: {lesson.textbookPageStart && lesson.textbookPageStart > 0 ? lesson.textbookPageStart : '—'} -{' '}
                      {lesson.textbookPageEnd && lesson.textbookPageEnd > 0 ? lesson.textbookPageEnd : '—'}
                    </span>
                  )}
                  {textbookHeaderHref && (
                    <Link
                      to={textbookHeaderHref}
                      className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg transition-colors motion-reduce:transition-none"
                    >
                      <span>فتح في عارض الكتاب</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </div>

              {sectionErrors.textbook && (
                <div className="p-3 rounded-xl bg-warning-50 border border-amber-200 text-warning-700 text-xs font-medium">
                  {sectionErrors.textbook}
                </div>
              )}

              <div className={cn('p-4 rounded-xl border', reading.subtleSurface, reading.text)}>
                <div className="text-xs font-bold text-blue-800 flex items-center gap-1.5 mb-2">
                  <FileText className="w-3.5 h-3.5 shrink-0" /> نص الكتاب وتعريفات المنهج الرسمية:
                </div>
                <MathMarkdown
                  content={
                    lesson.textbookExcerpt ||
                    (textbookPages.length > 0
                      ? textbookPages
                          .map(
                            (p) =>
                              `### صفحة ${p.printedPageNumber ?? p.pageNumber}\n${p.extractedText || p.summary || ''}`
                          )
                          .join('\n\n')
                      : 'هذا الدرس مبني وفق تسلسل وأمثلة الكتاب المنهجي المقرر.')
                  }
                  className={reading.prose}
                />
              </div>

              {textbookPages.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-600">صفحات الكتاب المرتبطة بهذا الدرس:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {textbookPages.map((page) => {
                      const target = resolveTextbookPageTarget(
                        page,
                        lesson.textbookDocumentId,
                        lesson.id
                      );

                      if (!target.href) {
                        return (
                          <div
                            key={page.id}
                            className={cn(
                              'p-3 rounded-xl border border-dashed text-xs space-y-1',
                              reading.subtleSurface
                            )}
                          >
                            <div className="font-bold text-slate-700 font-mono">
                              {target.displayLabel}
                            </div>
                            <div className="text-slate-500">{target.unavailableReason}</div>
                          </div>
                        );
                      }

                      return (
                        <Link
                          key={page.id}
                          to={target.href}
                          className="p-3 bg-blue-50/60 hover:bg-blue-100/70 rounded-xl border border-blue-200/80 flex items-center justify-between gap-2 text-xs transition-colors motion-reduce:transition-none group"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-blue-900 font-mono">
                              {target.displayLabel}
                            </div>
                            <div className="text-slate-600 truncate">
                              {page.title || page.heading || page.summary || 'تمارين وأمثلة منهجية'}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-blue-700 font-bold shrink-0 group-hover:-translate-x-0.5 transition-transform motion-reduce:transition-none">
                            <span>عرض</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isSectionVisible(activeTab, 'workedExample') && structured?.workedExample && (
          <Card className={cn('border-indigo-200 shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg min-w-0">
                  <Target className="w-5 h-5 text-indigo-600 shrink-0" />
                  <span className="break-words">
                    {structured.workedExample.title || 'مثال محلول خطوة بخطوة'}
                  </span>
                </div>
                <span className="text-xs bg-indigo-100 text-indigo-800 px-2.5 py-1 rounded-lg font-bold shrink-0">
                  نموذجي منهجي
                </span>
              </div>

              <div className={cn('p-4 rounded-xl border border-indigo-100 bg-indigo-50/40', reading.text)}>
                <span className="font-bold text-xs text-indigo-900 block mb-1.5">نص المسألة:</span>
                <MathMarkdown content={structured.workedExample.problem} className={reading.prose} />
              </div>

              {Array.isArray(structured.workedExample.steps) &&
                structured.workedExample.steps.length > 0 && (
                  <div className="space-y-4">
                    {structured.workedExample.steps.map((st, idx) => (
                      <div
                        key={st.stepNumber ?? idx}
                        className="relative pr-7 border-r-2 border-primary-400 space-y-2 min-w-0"
                      >
                        <div className="absolute -right-3 top-0 w-6 h-6 rounded-full bg-primary-600 text-white flex items-center justify-center text-xs font-bold tabular-nums">
                          {st.stepNumber ?? idx + 1}
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className={cn('font-bold text-slate-900', reading.text)}>
                            <MathMarkdown inline content={st.action || ''} />
                          </span>
                          {st.why && (
                            <span className="text-xs text-primary-800 bg-primary-50 border border-primary-100 px-2.5 py-1 rounded-lg font-medium self-start sm:self-auto">
                              لماذا؟ <MathMarkdown inline content={st.why} />
                            </span>
                          )}
                        </div>
                        {st.math && (
                          <div
                            className={cn(
                              'px-3 rounded-lg border overflow-x-auto text-slate-900',
                              reading.subtleSurface,
                              reading.mathBlock
                            )}
                          >
                            <MathMarkdown mathOnlyDisplay content={st.math} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

              {structured.workedExample.result?.trim() && (
                <div className="p-4 bg-success-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-bold text-success-700">الناتج النهائي:</span>
                  <div className={cn('font-bold text-emerald-900', reading.text)}>
                    <MathMarkdown
                      inline
                      content={ensureLatexDelimited(structured.workedExample.result, false)}
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isSectionVisible(activeTab, 'extraExamples') && legacyExamples.length > 0 && (
          <Card className={cn('shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg border-b border-border-hairline pb-3">
                <Target className="w-5 h-5 text-indigo-600 shrink-0" />
                <span>أمثلة إضافية للدرس</span>
              </div>
              <div className="space-y-3">
                {legacyExamples.map((ex, idx) => (
                  <div
                    key={idx}
                    className={cn('p-4 rounded-xl border', reading.subtleSurface, reading.text)}
                  >
                    <MathMarkdown content={ex} className={reading.prose} />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {activeTab === 'examples' &&
          !hasWorkedExample &&
          legacyExamples.length === 0 &&
          !hasTextbookContent && (
            <Card className={reading.cardSurface}>
              <CardContent className="p-8 text-center text-sm text-slate-500">
                لا توجد أمثلة محلولة أو صفحات كتاب مضافة لهذا الدرس حالياً.
              </CardContent>
            </Card>
          )}

        {/* ═══ TAB: FLASHCARDS ═══ */}
        {isSectionVisible(activeTab, 'flashcards') && (
          <Card className={cn('border-amber-200 shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-amber-100 pb-3">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg">
                  <Zap className="w-5 h-5 text-amber-600 fill-amber-600 shrink-0" />
                  <span>البطاقات التعليمية السريعة (قبل الامتحان بـ 5 دقائق)</span>
                </div>
                <Link to="/student/flashcards">
                  <Button
                    size="sm"
                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold gap-1.5 min-h-[38px]"
                  >
                    <span>فتح استوديو البطاقات</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </Link>
              </div>

              {sectionErrors.flashcards ? (
                <div className="p-4 rounded-xl bg-warning-50 border border-amber-200 text-warning-700 text-xs font-medium">
                  {sectionErrors.flashcards}
                </div>
              ) : flashcards.length === 0 ? (
                <div className={cn('p-6 text-center text-slate-500 rounded-xl border text-xs space-y-3', reading.subtleSurface)}>
                  <p>لا توجد بطاقات خاصة بهذا الدرس حالياً. يمكنك تصفح بطاقات بقية الفصول.</p>
                  <Link to="/student/flashcards">
                    <Button variant="outline" size="sm" className="text-xs">
                      تصفح بطاقات المراجعة السريعة
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {flashcards.map((card) => (
                    <div
                      key={card.id}
                      className={cn(
                        'p-4 rounded-xl border border-amber-200 space-y-3',
                        reading.cardSurface
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md">
                          {card.topic}
                        </span>
                        {card.priority === 'high' && (
                          <span className="text-[11px] bg-danger-100 text-danger-700 font-bold px-2 py-0.5 rounded-md">
                            أولوية قصوى
                          </span>
                        )}
                      </div>

                      <h4 className="font-bold text-sm sm:text-base text-slate-900 font-cairo">
                        {card.aiExplanation?.simplifiedTitle || card.title}
                      </h4>

                      {card.originalImageUrl && (
                        <div className="rounded-lg overflow-hidden border border-border-hairline bg-surface-subtle flex items-center justify-center max-h-52">
                          <img
                            src={card.originalImageUrl}
                            alt={card.title}
                            loading="lazy"
                            className="max-h-52 object-contain"
                          />
                        </div>
                      )}

                      {card.aiExplanation &&
                        (card.aiExplanation.whyIsItWrong?.trim() ||
                          card.aiExplanation.whatToRemember?.trim()) && (
                          <div className={cn('space-y-2', reading.text)}>
                            {card.aiExplanation.whyIsItWrong?.trim() && (
                              <div className="p-2.5 bg-danger-50 text-danger-800 rounded-lg border border-danger-100">
                                <span className="font-bold">لماذا خطأ: </span>
                                <MathMarkdown inline content={card.aiExplanation.whyIsItWrong} />
                              </div>
                            )}
                            {card.aiExplanation.whatToRemember?.trim() && (
                              <div className="p-2.5 bg-amber-50 text-amber-900 rounded-lg border border-amber-200 font-semibold">
                                <span>القاعدة الذهبية: </span>
                                <MathMarkdown inline content={card.aiExplanation.whatToRemember} />
                              </div>
                            )}
                          </div>
                        )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ═══ TAB: MINISTERIAL QUESTIONS ═══ */}
        {isSectionVisible(activeTab, 'ministerial') && (
          <Card className={cn('border-emerald-200 shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-emerald-100 pb-3">
                <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg">
                  <ShieldAlert className="w-5 h-5 text-success-700 shrink-0" />
                  <span>الوزاريات المرتبطة بهذا الدرس</span>
                </div>
                <span className="text-xs bg-success-50 text-success-700 border border-emerald-200 px-3 py-1 rounded-lg font-bold tabular-nums">
                  {ministerialQuestions.length} أسئلة وزارية
                </span>
              </div>

              {sectionErrors.ministerial ? (
                <div className="p-4 rounded-xl bg-warning-50 border border-amber-200 text-warning-700 text-xs font-medium">
                  {sectionErrors.ministerial}
                </div>
              ) : ministerialQuestions.length === 0 ? (
                <div className={cn('p-6 text-center text-slate-500 rounded-xl border text-xs space-y-3', reading.subtleSurface)}>
                  <p>لا توجد أسئلة وزارية مخصصة لهذا الدرس حالياً في قاعدة البيانات.</p>
                  <Link to="/student/ministerial">
                    <Button variant="outline" size="sm" className="text-xs">
                      استعراض أرشيف الوزاريات
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="space-y-4">
                  {ministerialQuestions.map((q) => {
                    const isExpanded = Boolean(expandedSolutions[q.id]);
                    return (
                      <div
                        key={q.id}
                        className={cn(
                          'p-4 sm:p-5 rounded-xl border space-y-3',
                          reading.cardSurface
                        )}
                      >
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="bg-success-700 text-white text-xs font-bold px-2.5 py-0.5 rounded-lg">
                              وزاري {q.sourceYear || 'العراق'} - {formatRoundLabel(q.sourceRound)}
                            </span>
                            {q.topic && (
                              <span className="text-xs bg-surface-subtle text-slate-700 px-2 py-0.5 rounded-md font-medium">
                                {q.topic}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-success-700 bg-success-50 px-2 py-0.5 rounded-md font-bold">
                            سؤال رسمي موثق
                          </span>
                        </div>

                        <div className={cn('text-slate-900 font-medium pt-1', reading.text)}>
                          <MathMarkdown content={q.questionText} className={reading.prose} />
                        </div>

                        <div className="pt-2 border-t border-border-hairline flex items-center justify-between flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void toggleMinisterialSolution(q)}
                            disabled={Boolean(loadingSolutions[q.id])}
                            aria-expanded={isExpanded}
                            className="text-xs font-bold text-success-700 hover:text-emerald-800 flex items-center gap-1 min-h-[36px] transition-colors motion-reduce:transition-none"
                          >
                            {loadingSolutions[q.id] ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                            <span>
                              {isExpanded ? 'إخفاء الحل النموذجي' : 'عرض الحل الوزاري النموذجي'}
                            </span>
                          </button>

                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              openAiTutorWithPrompt(
                                `اشرح لي بالتفصيل خطوات حل هذا السؤال الوزاري (${q.sourceYear || ''}): ${q.questionText}`
                              )
                            }
                            className="text-xs text-primary-700 hover:bg-primary-50 gap-1 min-h-[36px]"
                          >
                            <Bot className="w-3.5 h-3.5" />
                            <span>اسأل المعلم الذكي</span>
                          </Button>
                        </div>

                        {solutionErrors[q.id] && (
                          <p className="text-xs text-danger-700 font-medium">
                            {solutionErrors[q.id]}
                          </p>
                        )}

                        {isExpanded && (
                          <div className={cn('p-4 rounded-xl border space-y-2', reading.subtleSurface, reading.text)}>
                            <span className="font-bold text-slate-900 text-xs block">
                              خطوات الحل النموذجي:
                            </span>
                            <MathMarkdown
                              content={String(q.solution || q.correctAnswer || '')}
                              className={reading.prose}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ═══ TAB: QUIZ (Stage H: Try Yourself + Stage I: Mini Quiz) ═══ */}
        {isSectionVisible(activeTab, 'tryYourself') && structured?.tryYourself && (
          <Card className={cn('border-emerald-200 shadow-xs', reading.cardSurface)}>
            <CardContent className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-3">
                <div className="flex items-center gap-2 text-emerald-900 font-bold font-cairo text-base sm:text-lg min-w-0">
                  <HelpCircle className="w-5 h-5 text-success-600 shrink-0" />
                  <span>جرب بنفسك (تطبيق فوري)</span>
                </div>
                <span className="text-xs bg-success-50 text-success-700 px-2.5 py-0.5 rounded-lg font-bold shrink-0">
                  تفاعل مباشر
                </span>
              </div>

              <div className={cn('text-slate-900 font-medium', reading.text)}>
                <MathMarkdown content={structured.tryYourself.questionText} className={reading.prose} />
              </div>

              {structured.tryYourself.options && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {structured.tryYourself.options.map((opt, idx) => {
                    const isSelected = tryAnswer === opt;
                    const isCorrect = opt === structured.tryYourself!.correctAnswer;
                    let cls = 'border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40';
                    if (trySubmitted) {
                      if (isCorrect) cls = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-bold';
                      else if (isSelected) cls = 'border-danger-500 bg-danger-50 text-danger-800';
                      else cls = 'border-slate-200 opacity-60';
                    } else if (isSelected) {
                      cls = 'border-emerald-500 bg-emerald-50/80 font-bold ring-1 ring-emerald-500';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={trySubmitted}
                        aria-pressed={isSelected}
                        onClick={() => setTryAnswer(opt)}
                        className={cn(
                          'p-3.5 rounded-xl border-2 text-right transition-colors motion-reduce:transition-none flex items-center justify-between gap-2 min-h-[48px]',
                          reading.text,
                          cls
                        )}
                      >
                        <span>
                          <MathMarkdown inline content={opt} />
                        </span>
                        {trySubmitted && isCorrect && (
                          <CheckCircle className="w-4 h-4 text-success-600 shrink-0" />
                        )}
                        {trySubmitted && isSelected && !isCorrect && (
                          <X className="w-4 h-4 text-danger-600 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-3 pt-2 flex-wrap">
                {!trySubmitted ? (
                  <Button
                    onClick={() => setTrySubmitted(true)}
                    disabled={!tryAnswer}
                    className="bg-success-600 hover:bg-success-700 text-white text-xs px-6 min-h-[40px]"
                  >
                    تحقق من إجابتي
                  </Button>
                ) : (
                  <div className="text-xs sm:text-sm font-bold text-slate-800">
                    {tryAnswer === structured.tryYourself.correctAnswer ? (
                      <span className="text-success-700 flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4" /> إجابة صحيحة! أحسنت الفهم.
                      </span>
                    ) : (
                      <span className="text-danger-700 flex items-center gap-1.5">
                        <X className="w-4 h-4" /> إجابة خاطئة. راجع التلميح والشرح أدناه.
                      </span>
                    )}
                  </div>
                )}

                {structured.tryYourself.hint && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setTryShowHint((prev) => !prev)}
                    className="text-xs text-warning-700 border-amber-200 hover:bg-amber-50 gap-1.5 min-h-[40px]"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>{tryShowHint ? 'إخفاء التلميح' : 'أريد تلميحاً'}</span>
                  </Button>
                )}
              </div>

              {tryShowHint && structured.tryYourself.hint && (
                <div className={cn('p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-amber-900', reading.text)}>
                  <strong className="font-bold">تلميح: </strong>
                  <MathMarkdown inline content={structured.tryYourself.hint} />
                </div>
              )}

              {trySubmitted && structured.tryYourself.explanation && (
                <div className={cn('p-3.5 rounded-xl border text-slate-700', reading.subtleSurface, reading.text)}>
                  <strong className="text-slate-900">الشرح: </strong>
                  <MathMarkdown inline content={structured.tryYourself.explanation} />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isSectionVisible(activeTab, 'miniQuiz') &&
          structured?.miniQuiz &&
          structured.miniQuiz.length > 0 && (
            <Card className={cn('border-indigo-200 shadow-xs', reading.cardSurface)}>
              <CardContent className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
                  <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg min-w-0">
                    <CheckCircle className="w-5 h-5 text-indigo-600 shrink-0" />
                    <span>تحقق من فهمك (اختبار سريع)</span>
                  </div>
                  <span className="text-xs text-indigo-700 font-bold bg-indigo-50 px-2.5 py-1 rounded-lg shrink-0 tabular-nums">
                    {structured.miniQuiz.length} أسئلة سريعة
                  </span>
                </div>

                <div className="space-y-5">
                  {structured.miniQuiz.map((q, qIdx) => {
                    const isSub = Boolean(quizSubmitted[qIdx]);
                    const selected = quizAnswers[qIdx];
                    const isCorrect = selected === q.correctAnswer;

                    return (
                      <div
                        key={qIdx}
                        className={cn('p-4 sm:p-5 rounded-xl border space-y-3', reading.cardSurface)}
                      >
                        <div className={cn('font-bold text-slate-900 flex items-start gap-2.5', reading.text)}>
                          <span className="w-6 h-6 rounded-full bg-surface-subtle text-slate-700 text-xs flex items-center justify-center font-bold shrink-0 mt-0.5 tabular-nums">
                            {qIdx + 1}
                          </span>
                          <MathMarkdown inline content={q.questionText} />
                        </div>

                        {q.options && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {q.options.map((opt, oIdx) => {
                              const isThisSelected = selected === opt;
                              let cls = 'border-slate-200 hover:border-indigo-300';
                              if (isSub) {
                                if (opt === q.correctAnswer)
                                  cls = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-bold';
                                else if (isThisSelected)
                                  cls = 'border-danger-500 bg-danger-50 text-danger-800';
                                else cls = 'border-slate-100 opacity-60';
                              } else if (isThisSelected) {
                                cls = 'border-indigo-500 bg-indigo-50 font-bold text-indigo-900';
                              }

                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  disabled={isSub}
                                  aria-pressed={isThisSelected}
                                  onClick={() =>
                                    setQuizAnswers((prev) => ({ ...prev, [qIdx]: opt }))
                                  }
                                  className={cn(
                                    'p-3 rounded-xl border text-right transition-colors motion-reduce:transition-none flex items-center justify-between gap-2 min-h-[44px]',
                                    reading.text,
                                    cls
                                  )}
                                >
                                  <span>
                                    <MathMarkdown inline content={opt} />
                                  </span>
                                  {isSub && opt === q.correctAnswer && (
                                    <Check className="w-4 h-4 text-success-600 shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-1">
                          {!isSub ? (
                            <Button
                              size="sm"
                              disabled={!selected}
                              onClick={() =>
                                setQuizSubmitted((prev) => ({ ...prev, [qIdx]: true }))
                              }
                              className="text-xs min-h-[38px]"
                            >
                              تأكيد الإجابة
                            </Button>
                          ) : (
                            <span
                              className={cn(
                                'text-xs sm:text-sm font-bold',
                                isCorrect ? 'text-success-700' : 'text-danger-700'
                              )}
                            >
                              {isCorrect ? (
                                '✓ إجابة صحيحة'
                              ) : (
                                <>
                                  ✗ الإجابة الصحيحة هي:{' '}
                                  <MathMarkdown inline content={q.correctAnswer} />
                                </>
                              )}
                            </span>
                          )}
                        </div>

                        {isSub && q.explanation && (
                          <div className={cn('text-slate-700 pt-2 border-t border-border-hairline', reading.text)}>
                            <MathMarkdown content={q.explanation} className={reading.prose} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

        {activeTab === 'quiz' &&
          !structured?.tryYourself &&
          (!structured?.miniQuiz || structured.miniQuiz.length === 0) && (
            <Card className={reading.cardSurface}>
              <CardContent className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  لا توجد أسئلة تحقق سريعة مضافة لهذا الدرس حالياً.
                </p>
                <Link to="/student/questions">
                  <Button variant="outline" size="sm" className="text-xs">
                    الانتقال إلى بنك الأسئلة
                  </Button>
                </Link>
              </CardContent>
            </Card>
          )}
      </div>

      {/* Stage J: AI Tutor Support CTA */}
      <Card
        className={cn(
          'border-0 text-white bg-gradient-to-l shadow-sm',
          persona.aiCardGradient
        )}
      >
        <CardContent className="p-5 sm:p-7 flex flex-col sm:flex-row items-center justify-between gap-5">
          <div className="space-y-2 text-center sm:text-right">
            <div className="inline-flex items-center gap-2 text-xs font-bold px-3 py-1 rounded-lg bg-white/15 text-white border border-white/20">
              <Bot className="w-3.5 h-3.5" /> هل لا تزال هناك نقطة غير واضحة؟
            </div>
            <h3 className="text-lg sm:text-xl font-bold font-cairo">
              المعلم الذكي جاهز لإعادة شرح أي فكرة بأسلوب مختلف
            </h3>
            <p className="text-white/80 text-xs sm:text-sm max-w-xl">
              اطلب شرحاً أبسط، أمثلة بديلة، أو توجيهاً سقراطياً يقودك للحل خطوة بخطوة.
            </p>
          </div>
          <Button
            size="lg"
            onClick={() =>
              openAiTutorWithPrompt(
                `أنا لم أفهم درس (${lesson.title}) بشكل كامل. يرجى شرحه لي بطريقة مبسطة جداً مع مثال ملموس خطوة بخطوة.`
              )
            }
            className="bg-white text-slate-900 hover:bg-slate-100 gap-2 shrink-0 text-sm font-bold min-h-[46px]"
          >
            <Sparkles className="w-4 h-4 text-primary-600" />
            <span>اشرح لي بطريقة أبسط الآن</span>
          </Button>
        </CardContent>
      </Card>

      {/* Previous / Complete / Next Lesson Navigation */}
      <div className="space-y-4 pt-2">
        <div className="flex flex-col items-center gap-2.5">
          <Button
            size="lg"
            onClick={() => void handleComplete()}
            disabled={isCompleted || isCompleting || !progressId}
            className={cn(
              'w-full sm:w-auto px-10 h-13 text-sm sm:text-base font-bold gap-2.5 shadow-sm',
              isCompleted && 'bg-success-600 hover:bg-success-700 opacity-100'
            )}
          >
            {isCompleting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <CheckCircle className="w-5 h-5" />
            )}
            <span>
              {isCompleted
                ? persona.isFemale
                  ? 'أتممتِ هذا الدرس بنجاح'
                  : 'أتممت هذا الدرس بنجاح'
                : 'إكمال الدرس والمتابعة'}
            </span>
          </Button>
          {progressError && !isCompleted && (
            <p role="alert" className="text-xs text-warning-700 font-medium text-center">
              {progressError}
            </p>
          )}
          <Link
            to="/student/questions"
            className="text-xs text-slate-600 hover:text-primary-700 underline"
          >
            الانتقال لحل أسئلة بنك الأسئلة والوزاريات
          </Link>
        </div>

        {adjacent && (adjacent.previousLesson || adjacent.nextLesson) && (
          <nav
            aria-label="التنقل بين دروس الوحدة"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2"
          >
            {adjacent.previousLesson ? (
              <Link
                to={`/student/lesson/${adjacent.previousLesson.id}`}
                className={cn(
                  'p-4 rounded-xl border hover:border-primary-300 transition-colors motion-reduce:transition-none flex items-center gap-3 min-w-0 group',
                  reading.cardSurface
                )}
              >
                <div className="w-9 h-9 rounded-lg bg-surface-subtle text-slate-600 group-hover:bg-primary-50 group-hover:text-primary-600 flex items-center justify-center shrink-0">
                  <ArrowRight className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500">الدرس السابق</div>
                  <div className="text-sm font-bold text-slate-900 truncate font-cairo">
                    {adjacent.previousLesson.title}
                  </div>
                </div>
              </Link>
            ) : (
              <div className="hidden sm:block" />
            )}

            {adjacent.nextLesson ? (
              <Link
                to={`/student/lesson/${adjacent.nextLesson.id}`}
                className={cn(
                  'p-4 rounded-xl border hover:border-primary-300 transition-colors motion-reduce:transition-none flex items-center justify-end gap-3 text-left min-w-0 group sm:col-start-2',
                  reading.cardSurface
                )}
              >
                <div className="min-w-0 text-right">
                  <div className="text-[11px] font-semibold text-slate-500">الدرس التالي</div>
                  <div className="text-sm font-bold text-slate-900 truncate font-cairo">
                    {adjacent.nextLesson.title}
                  </div>
                </div>
                <div className="w-9 h-9 rounded-lg bg-surface-subtle text-slate-600 group-hover:bg-primary-50 group-hover:text-primary-600 flex items-center justify-center shrink-0">
                  <ArrowLeft className="w-4 h-4" />
                </div>
              </Link>
            ) : null}
          </nav>
        )}
      </div>

      {/* Floating / Contextual AI Teacher Drawer */}
      <LessonAiDrawer
        isOpen={isAiDrawerOpen}
        lessonTitle={lesson.title}
        messages={aiChatMessages}
        inputValue={aiInput}
        isTyping={isAiTyping}
        isSocraticMode={isSocraticMode}
        onClose={() => setIsAiDrawerOpen(false)}
        onInputChange={setAiInput}
        onToggleSocratic={() => setIsSocraticMode((prev) => !prev)}
        onSendMessage={(preset) => void handleSendAiMessage(preset)}
      />
    </div>
  );
}
