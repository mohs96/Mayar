import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  GraduationCap,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  RotateCcw,
  Shuffle,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  WifiOff,
  Wrench,
  Zap,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import { NotebookGraderModal } from '../student/NotebookGraderModal';
import { PrerequisiteRescueModal } from '../student/PrerequisiteRescueModal';
import { MicroAudioExplainerCard } from '../student/MicroAudioExplainerCard';
import {
  deleteOfflineChapterPack,
  formatBytesArabic,
  getOfflineChapterPack,
  saveChapterPackOffline,
} from '../../lib/offlineCurriculumStore';
import { fetchChapterStudySuite } from '../../services/hybridIngestionService';
import { sendStudyOsPracticeSignal } from '../../services/studyOsService';
import {
  ActiveThinkingApiError,
  logMistakeSignal,
  requestStartCue,
  requestTwinQuestion,
} from '../../services/activeThinkingService';
import type {
  StartCueResponse,
  TwinExercisePayload,
} from '../../../shared/activeThinkingTypes';
import type {
  QuizletExerciseItem,
  QuizletStudyPayload,
} from '../../../shared/smartCurriculumTypes';
import { normalizeQuizletStudyPayload } from '../../../shared/quizletCurriculumNormalizer';

type StudyTab = 'solutions' | 'flashcards' | 'learn' | 'test' | 'match' | 'radar';

interface QuizletStudySuiteProps {
  chapterId: string;
  chapterTitle?: string;
  textbookId?: string;
  initialPayload?: QuizletStudyPayload | null;
}

function difficultyBadge(diff: string) {
  if (diff === 'easy') return { label: 'سهل', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (diff === 'medium') return { label: 'متوسط', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
  if (diff === 'hard') return { label: 'صعب', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  return { label: 'متقدم / وزاري', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function QuizletStudySuite({
  chapterId,
  chapterTitle,
  textbookId,
  initialPayload,
}: QuizletStudySuiteProps) {
  const [activeTab, setActiveTab] = useState<StudyTab>('solutions');
  const [data, setData] = useState<QuizletStudyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Solutions tab state (progressive step reveal)
  const [revealedSteps, setRevealedSteps] = useState<Record<string, number>>({});
  const [expandedWhy, setExpandedWhy] = useState<Record<string, boolean>>({});
  const [solutionsFilter, setSolutionsFilter] = useState<'all' | 'explanation' | 'ministerial'>('all');

  // Flashcards tab state
  const [fcOrder, setFcOrder] = useState<string[]>([]);
  const [fcIndex, setFcIndex] = useState(0);
  const [fcFlipped, setFcFlipped] = useState(false);
  const [masteredIds, setMasteredIds] = useState<string[]>([]);

  // Learn mode state
  const [learnQueue, setLearnQueue] = useState<QuizletExerciseItem[]>([]);
  const [learnMastered, setLearnMastered] = useState<string[]>([]);
  const [learnRevealed, setLearnRevealed] = useState(false);
  const [learnFeedback, setLearnFeedback] = useState<'correct' | 'wrong' | null>(null);

  // Test mode state
  const [testSource, setTestSource] = useState<'all' | 'explanation' | 'homework' | 'ministerial'>('all');
  const [testCount, setTestCount] = useState(5);
  const [testActive, setTestActive] = useState(false);
  const [testQuestions, setTestQuestions] = useState<QuizletExerciseItem[]>([]);
  const [testAnswers, setTestAnswers] = useState<Record<string, 'got_it' | 'missed'>>({});
  const [testSubmitted, setTestSubmitted] = useState(false);

  // Match mode state
  const [matchStarted, setMatchStarted] = useState(false);
  const [matchTiles, setMatchTiles] = useState<
    Array<{ key: string; pairId: string; side: 'front' | 'back'; text: string; matched: boolean }>
  >([]);
  const [selectedTileKey, setSelectedTileKey] = useState<string | null>(null);
  const [wrongPairKeys, setWrongPairKeys] = useState<string[]>([]);
  const [matchStartMs, setMatchStartMs] = useState<number>(0);
  const [matchElapsedSec, setMatchElapsedSec] = useState<number>(0);
  const [matchBestSec, setMatchBestSec] = useState<number | null>(null);

  // Active Thinking state (Start Cue, Twin Problems, Notebook Grader)
  const [startCues, setStartCues] = useState<Record<string, StartCueResponse>>({});
  const [startCueLoading, setStartCueLoading] = useState<Record<string, boolean>>({});
  const [startCueErrors, setStartCueErrors] = useState<Record<string, string>>({});
  const [visibleHintsCount, setVisibleHintsCount] = useState<Record<string, number>>({});
  const [openCueId, setOpenCueId] = useState<Record<string, boolean>>({});

  const [twins, setTwins] = useState<Record<string, TwinExercisePayload>>({});
  const [twinLoading, setTwinLoading] = useState<Record<string, boolean>>({});
  const [twinErrors, setTwinErrors] = useState<Record<string, string>>({});
  const [twinRevealedSteps, setTwinRevealedSteps] = useState<Record<string, number>>({});
  const [twinCueOpen, setTwinCueOpen] = useState<Record<string, boolean>>({});

  const [graderTarget, setGraderTarget] = useState<{
    exerciseId?: string | null;
    problemStatement: string;
    customProblem?: {
      statement: string;
      finalAnswer: string;
      steps?: any[];
      unitId: string;
      chapterId: string;
      marks?: number;
    };
  } | null>(null);

  const [rescueTarget, setRescueTarget] = useState<{
    exerciseId?: string;
    mistakeCategory?: string;
    mistakeText?: string;
    statement?: string;
    lessonTitle?: string;
    unitId?: string;
    chapterId?: string;
    textbookId?: string;
  } | null>(null);
  const [lastWrongLearnItem, setLastWrongLearnItem] = useState<QuizletExerciseItem | null>(null);
  const [learnMissCounts, setLearnMissCounts] = useState<Record<string, number>>({});

  // Offline PWA state
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [usingOfflineData, setUsingOfflineData] = useState(false);
  const [offlinePackMeta, setOfflinePackMeta] = useState<{ savedAtIso: string; approxBytes: number } | null>(null);
  const [savingOffline, setSavingOffline] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);

  const masteredStorageKey = `miyar_fc_mastered_${chapterId}`;
  const matchBestStorageKey = `miyar_match_best_${chapterId}`;

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const applyStudyPayload = (res: QuizletStudyPayload, offlineMode: boolean) => {
    setData(res);
    setUsingOfflineData(offlineMode);
    setFcOrder(res.flashcards.map((f) => f.id));
    setFcIndex(0);
    setFcFlipped(false);

    const ladder = [
      ...res.explanationLadder,
      ...res.homeworkBank,
      ...res.ministerialBank,
    ];
    const uniqueMap = new Map<string, QuizletExerciseItem>();
    for (const item of ladder) uniqueMap.set(item.id, item);
    const sorted = Array.from(uniqueMap.values()).sort(
      (a, b) => a.level - b.level || a.order_index - b.order_index
    );
    setLearnQueue(sorted);
    setLearnMastered([]);
    setLearnRevealed(false);
    setLearnFeedback(null);
    setLoading(false);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setOfflineNotice(null);

    if (initialPayload) {
      applyStudyPayload(
        normalizeQuizletStudyPayload(initialPayload, {
          id: chapterId,
          title: chapterTitle || initialPayload.chapter?.title || 'الفصل الدراسي',
          textbook_id: textbookId || initialPayload.chapter?.textbook_id || '',
        }),
        false
      );
      try {
        const savedMastered = JSON.parse(localStorage.getItem(masteredStorageKey) || '[]');
        if (Array.isArray(savedMastered)) setMasteredIds(savedMastered);
        const savedBest = Number(localStorage.getItem(matchBestStorageKey) || '');
        if (Number.isFinite(savedBest) && savedBest > 0) setMatchBestSec(savedBest);
      } catch {
        // ignore localStorage read failures
      }
      return () => {
        alive = false;
      };
    }

    void getOfflineChapterPack(chapterId).then((pack) => {
      if (!alive || !pack) return;
      setOfflinePackMeta({ savedAtIso: pack.savedAtIso, approxBytes: pack.approxBytes });
    });

    const loadSuite = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const pack = await getOfflineChapterPack(chapterId);
        if (!alive) return;
        if (pack?.payload) {
          applyStudyPayload(normalizeQuizletStudyPayload(pack.payload as QuizletStudyPayload), true);
          return;
        }
        setError('أنت بدون إنترنت وهذا الفصل غير محفوظ للأوفلاين بعد.');
        setLoading(false);
        return;
      }

      try {
        const res = await fetchChapterStudySuite(chapterId);
        if (!alive) return;
        applyStudyPayload(normalizeQuizletStudyPayload(res), false);
      } catch (err: any) {
        const pack = await getOfflineChapterPack(chapterId);
        if (!alive) return;
        if (pack?.payload) {
          applyStudyPayload(normalizeQuizletStudyPayload(pack.payload as QuizletStudyPayload), true);
          return;
        }
        setError(err?.message || 'تعذر تحميل جناح الدراسة لهذا الفصل.');
        setLoading(false);
      }
    };

    void loadSuite();

    try {
      const savedMastered = JSON.parse(localStorage.getItem(masteredStorageKey) || '[]');
      if (Array.isArray(savedMastered)) setMasteredIds(savedMastered);
      const savedBest = Number(localStorage.getItem(matchBestStorageKey) || '');
      if (Number.isFinite(savedBest) && savedBest > 0) setMatchBestSec(savedBest);
    } catch {
      // ignore localStorage read failures
    }

    return () => {
      alive = false;
    };
  }, [chapterId, initialPayload, retryNonce]);

  const handleSaveChapterOffline = async () => {
    if (!data) return;
    setSavingOffline(true);
    setOfflineNotice(null);
    try {
      const fresh =
        isOnline && !initialPayload ? await fetchChapterStudySuite(chapterId).catch(() => data) : data;
      const saved = await saveChapterPackOffline({
        chapterId,
        textbookId: textbookId || '',
        chapterTitle: fresh.chapter?.title || chapterTitle || 'فصل منهجي',
        payload: fresh,
        cachedAudioScripts: {},
      });
      setOfflinePackMeta({ savedAtIso: saved.savedAtIso, approxBytes: saved.approxBytes });
      setOfflineNotice(`تم حفظ الفصل للأوفلاين (${formatBytesArabic(saved.approxBytes)}) ✓`);
    } catch {
      setOfflineNotice('تعذر حفظ الفصل على هذا المتصفح.');
    } finally {
      setSavingOffline(false);
    }
  };

  const handleDeleteChapterOffline = async () => {
    await deleteOfflineChapterPack(chapterId);
    setOfflinePackMeta(null);
    setUsingOfflineData(false);
    setOfflineNotice('تم حذف نسخة الأوفلاين من جهازك.');
  };

  const orderedFlashcards = useMemo(() => {
    if (!data) return [];
    const byId = new Map(data.flashcards.map((f) => [f.id, f]));
    return fcOrder.map((id) => byId.get(id)).filter(Boolean) as typeof data.flashcards;
  }, [data, fcOrder]);

  const activeCard = orderedFlashcards[fcIndex] || null;

  // Keyboard shortcuts for flashcards
  useEffect(() => {
    if (activeTab !== 'flashcards' || !activeCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFcFlipped((f) => !f);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setFcFlipped(false);
        setFcIndex((i) => Math.min(orderedFlashcards.length - 1, i + 1));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setFcFlipped(false);
        setFcIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, activeCard, orderedFlashcards.length]);

  // Match timer
  useEffect(() => {
    if (!matchStarted || matchTiles.length === 0) return;
    const allMatched = matchTiles.every((t) => t.matched);
    if (allMatched) return;
    const timer = window.setInterval(() => {
      setMatchElapsedSec(Math.floor((Date.now() - matchStartMs) / 100) / 10);
    }, 100);
    return () => window.clearInterval(timer);
  }, [matchStarted, matchStartMs, matchTiles]);

  const toggleCardMastered = (id: string) => {
    setMasteredIds((prev) => {
      const becomingMastered = !prev.includes(id);
      const next = becomingMastered ? [...prev, id] : prev.filter((x) => x !== id);
      try {
        localStorage.setItem(masteredStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      sendStudyOsPracticeSignal({
        unitId: chapterId,
        chapterId,
        textbookId,
        isCorrect: becomingMastered,
        kind: 'flashcard',
      });
      return next;
    });
  };

  const allExercises = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, QuizletExerciseItem>();
    for (const item of [
      ...data.explanationLadder,
      ...data.homeworkBank,
      ...data.examBank,
      ...data.ministerialBank,
    ]) {
      map.set(item.id, item);
    }
    return Array.from(map.values()).sort(
      (a, b) => a.level - b.level || a.order_index - b.order_index
    );
  }, [data]);

  const displayedSolutions = useMemo(() => {
    if (!data) return [];
    if (solutionsFilter === 'explanation') return data.explanationLadder;
    if (solutionsFilter === 'ministerial') return data.ministerialBank;
    return allExercises;
  }, [data, solutionsFilter, allExercises]);

  const handleToggleStartCue = async (ex: QuizletExerciseItem) => {
    const id = ex.id;
    if (openCueId[id] && startCues[id]) {
      setOpenCueId((p) => ({ ...p, [id]: false }));
      return;
    }
    setOpenCueId((p) => ({ ...p, [id]: true }));
    if (startCues[id]) return;

    setStartCueLoading((p) => ({ ...p, [id]: true }));
    setStartCueErrors((p) => ({ ...p, [id]: '' }));
    try {
      const cue = await requestStartCue({
        exerciseId: id,
        statement: ex.statement,
        steps: ex.solution?.steps || [],
        commonMistake: ex.solution?.common_mistake || '',
      });
      setStartCues((p) => ({ ...p, [id]: cue }));
      setVisibleHintsCount((p) => ({ ...p, [id]: 0 }));
    } catch (err: any) {
      const msg =
        err instanceof ActiveThinkingApiError
          ? err.message
          : err?.message || 'تعذر توليد تلميح البداية.';
      setStartCueErrors((p) => ({ ...p, [id]: msg }));
    } finally {
      setStartCueLoading((p) => ({ ...p, [id]: false }));
    }
  };

  const handleGenerateTwin = async (ex: QuizletExerciseItem) => {
    const id = ex.id;
    setTwinLoading((p) => ({ ...p, [id]: true }));
    setTwinErrors((p) => ({ ...p, [id]: '' }));
    try {
      const twin = await requestTwinQuestion(id);
      setTwins((p) => ({ ...p, [id]: twin }));
      setTwinRevealedSteps((p) => ({ ...p, [id]: 0 }));
      setTwinCueOpen((p) => ({ ...p, [id]: false }));
    } catch (err: any) {
      const msg =
        err instanceof ActiveThinkingApiError
          ? err.message
          : err?.message || 'تعذر توليد سؤال توأم.';
      setTwinErrors((p) => ({ ...p, [id]: msg }));
    } finally {
      setTwinLoading((p) => ({ ...p, [id]: false }));
    }
  };

  const handleLearnAnswer = (correct: boolean) => {
    const current = learnQueue[0];
    if (!current) return;
    sendStudyOsPracticeSignal({
      unitId: current.unit_id || chapterId,
      chapterId,
      textbookId,
      isCorrect: correct,
      kind: 'learn',
    });
    if (!correct) {
      logMistakeSignal({
        unitId: current.unit_id || chapterId,
        chapterId,
        lessonTitle: current.lesson_title || chapterTitle,
        exerciseId: current.id,
        category: 'concept_gap',
        titleAr: current.lesson_title ? `خطأ في: ${current.lesson_title}` : 'مراجعة مطلوبة',
        whatWentWrongAr:
          current.solution?.common_mistake || 'احتاج الطالب إعادة المحاولة في وضع التعلّم التكيفي.',
        howToAvoidAr: 'راجع تلميح «شلون أبدأ؟» وحاول حل سؤال توأم للتأكّد من الفهم.',
        textbookId,
      });
    }
    setLearnFeedback(correct ? 'correct' : 'wrong');
    window.setTimeout(() => {
      setLearnFeedback(null);
      setLearnRevealed(false);
      if (correct) {
        setLastWrongLearnItem(null);
        setLearnMastered((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]));
        setLearnQueue((prev) => prev.slice(1));
      } else {
        setLearnMissCounts((prev) => ({
          ...prev,
          [current.id]: (prev[current.id] || 0) + 1,
        }));
        setLastWrongLearnItem(current);
        // Re-queue slightly later so student revisits after seeing the common mistake
        setLearnQueue((prev) => {
          const rest = prev.slice(1);
          const insertAt = Math.min(2, rest.length);
          return [...rest.slice(0, insertAt), current, ...rest.slice(insertAt)];
        });
      }
    }, 350);
  };

  const startTest = () => {
    if (!data) return;
    const pool =
      testSource === 'explanation'
        ? data.explanationLadder
        : testSource === 'homework'
        ? data.homeworkBank
        : testSource === 'ministerial'
        ? data.ministerialBank
        : allExercises;
    const chosen = shuffleArray(pool).slice(0, Math.max(1, Math.min(testCount, pool.length)));
    setTestQuestions(chosen);
    setTestAnswers({});
    setTestSubmitted(false);
    setTestActive(true);
  };

  const retryMissedTest = () => {
    const missed = testQuestions.filter((q) => testAnswers[q.id] !== 'got_it');
    setTestQuestions(missed);
    setTestAnswers({});
    setTestSubmitted(false);
  };

  const startMatchGame = () => {
    if (!data || data.flashcards.length < 2) return;
    const pool = shuffleArray(data.flashcards).slice(0, 6);
    const tiles = shuffleArray(
      pool.flatMap((fc) => [
        { key: `f_${fc.id}`, pairId: fc.id, side: 'front' as const, text: fc.front_prompt, matched: false },
        {
          key: `b_${fc.id}`,
          pairId: fc.id,
          side: 'back' as const,
          text: fc.back_latex ? `$${fc.back_latex.replace(/^\$+|\$+$/g, '')}$` : fc.back_content,
          matched: false,
        },
      ])
    );
    setMatchTiles(tiles);
    setSelectedTileKey(null);
    setWrongPairKeys([]);
    setMatchStartMs(Date.now());
    setMatchElapsedSec(0);
    setMatchStarted(true);
  };

  const handleTileClick = (tile: (typeof matchTiles)[number]) => {
    if (tile.matched || wrongPairKeys.length > 0) return;
    if (!selectedTileKey) {
      setSelectedTileKey(tile.key);
      return;
    }
    if (selectedTileKey === tile.key) {
      setSelectedTileKey(null);
      return;
    }
    const first = matchTiles.find((t) => t.key === selectedTileKey);
    if (!first) {
      setSelectedTileKey(tile.key);
      return;
    }
    if (first.pairId === tile.pairId && first.side !== tile.side) {
      const next = matchTiles.map((t) =>
        t.pairId === tile.pairId ? { ...t, matched: true } : t
      );
      setMatchTiles(next);
      setSelectedTileKey(null);
      if (next.every((t) => t.matched)) {
        const finalTime = Math.floor((Date.now() - matchStartMs) / 100) / 10;
        setMatchElapsedSec(finalTime);
        if (matchBestSec === null || finalTime < matchBestSec) {
          setMatchBestSec(finalTime);
          try {
            localStorage.setItem(matchBestStorageKey, String(finalTime));
          } catch {
            // ignore
          }
        }
      }
    } else {
      setWrongPairKeys([first.key, tile.key]);
      setSelectedTileKey(null);
      window.setTimeout(() => setWrongPairKeys([]), 500);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#E5E3F0] bg-white p-10 text-center text-[#6B628A]">
        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#4D3C82]" />
        <p className="text-sm font-medium">جارٍ تجهيز جناح الدراسة الذكي للفصل...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-[#E8D2CE] bg-white p-6 text-center text-sm text-[#6B628A] space-y-3">
        <p>{error || 'لا يوجد محتوى منشور لهذا الفصل حالياً.'}</p>
        {!initialPayload && (
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold hover:bg-[#3F316D] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            إعادة المحاولة
          </button>
        )}
      </div>
    );
  }

  const totalContent =
    allExercises.length + data.flashcards.length + data.chunks.length + data.commonMistakes.length;
  if (totalContent === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#D8D2EB] bg-[#FAF9FE] p-8 text-center text-sm text-[#6B628A]">
        <Sparkles className="w-6 h-6 mx-auto mb-2 text-[#8B85C9]" />
        <p className="font-semibold text-[#2D2352]">جناح الدراسة التفاعلي جاهز للنشر</p>
        <p className="text-xs mt-1">
          سيظهر هذا القسم تلقائياً فور نشر البطاقات والحلول الموثّقة لفصل «{chapterTitle || data.chapter.title}».
        </p>
      </div>
    );
  }

  const tabs: Array<{ id: StudyTab; label: string; icon: any; count?: number }> = [
    { id: 'solutions', label: 'الشرح المتدرّج والحلول', icon: BookOpen, count: allExercises.length },
    { id: 'flashcards', label: 'البطاقات التعليمية', icon: Layers, count: data.flashcards.length },
    { id: 'learn', label: 'التعلّم المتدرّج', icon: GraduationCap, count: allExercises.length },
    { id: 'test', label: 'الاختبار الفوري', icon: Target },
    { id: 'match', label: 'المطابقة السريعة', icon: Zap },
    { id: 'radar', label: 'رادار الأخطاء والواجبات', icon: AlertTriangle, count: data.commonMistakes.length },
  ];

  const matchAllDone = matchStarted && matchTiles.length > 0 && matchTiles.every((t) => t.matched);
  const learnTotal = allExercises.length;
  const learnPct = learnTotal > 0 ? Math.round((learnMastered.length / learnTotal) * 100) : 0;

  return (
    <section
      dir="rtl"
      className="rounded-2xl border border-[#DCD6F0] bg-[#FFFFFF] shadow-[0_6px_28px_-12px_rgba(77,60,130,0.16)] overflow-x-clip"
    >
      {/* Suite Header */}
      <div className="rounded-t-2xl bg-gradient-to-l from-[#4D3C82] via-[#5E4D99] to-[#8B85C9] text-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold">
                <Sparkles className="w-3.5 h-3.5 text-[#F0B775]" />
                <span>جناح الدراسة التفاعلي</span>
              </div>
              {usingOfflineData && (
                <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F0B775] text-[#2D2352] text-[11px] font-black">
                  <WifiOff className="w-3 h-3" />
                  <span>وضع الأوفلاين (نسخة محفوظة)</span>
                </div>
              )}
            </div>
            <h2 className="font-cairo text-lg sm:text-xl font-bold break-words">
              <MathMarkdown inline content={data.chapter.title || ''} />
            </h2>
            <p className="text-xs text-white/85 mt-0.5">
              {allExercises.length} سؤال وحل موثّق • {data.flashcards.length} بطاقة ذكية • {data.commonMistakes.length} تنبيه خطأ شائع
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {offlinePackMeta ? (
              <div className="flex items-center gap-1.5 bg-white/15 rounded-xl px-2.5 py-1.5">
                <button
                  type="button"
                  disabled={savingOffline || !isOnline}
                  onClick={() => void handleSaveChapterOffline()}
                  className="text-xs font-bold text-white hover:text-[#F0B775] disabled:opacity-60 flex items-center gap-1"
                >
                  {savingOffline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-[#F0B775]" />}
                  <span>محفوظ أوفلاين ({formatBytesArabic(offlinePackMeta.approxBytes)})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteChapterOffline()}
                  title="حذف نسخة الأوفلاين"
                  className="p-1 rounded-lg hover:bg-white/20 text-white/80 hover:text-white"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={savingOffline}
                onClick={() => void handleSaveChapterOffline()}
                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-bold text-xs flex items-center gap-1.5 transition"
              >
                {savingOffline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-[#F0B775]" />}
                <span>حفظ الفصل للأوفلاين</span>
              </button>
            )}
            {data.telegramUrl && (
              <a
                href={data.telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-[#F0B775] hover:bg-[#e5a862] text-[#2D2352] font-bold text-xs flex items-center gap-1.5 shadow-sm transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                تحميل الملف الأصلي (Telegram)
              </a>
            )}
          </div>
        </div>
        {offlineNotice && (
          <div className="mt-2.5 text-[11px] font-bold text-[#F0B775]">{offlineNotice}</div>
        )}

        {/* 6 Mode Tabs */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
                  active
                    ? 'bg-white text-[#4D3C82] shadow-sm'
                    : 'bg-white/12 text-white hover:bg-white/20'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      active ? 'bg-[#EFEBF9] text-[#4D3C82]' : 'bg-white/20 text-white'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode Body */}
      <div className="rounded-b-2xl p-3.5 sm:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6 bg-[#F8F7FC]">
        {/* === TAB 1: SOLUTIONS & EXPLANATION LADDER === */}
        {activeTab === 'solutions' && (
          <div className="space-y-4">
            {data.chapter.summary && (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm">
                <h3 className="text-sm font-bold text-[#4D3C82] mb-2">ملخص الفصل وخريطة الوزاريات</h3>
                <div className="text-sm leading-relaxed">
                  <MathMarkdown content={data.chapter.summary} />
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all' as const, label: `الكل (${allExercises.length})` },
                { id: 'explanation' as const, label: `الشرح المتدرّج (${data.explanationLadder.length})` },
                { id: 'ministerial' as const, label: `الوزاريات (${data.ministerialBank.length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSolutionsFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    solutionsFilter === f.id
                      ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                      : 'bg-white text-[#4D3C82] border-[#DCD6F0] hover:bg-[#F3F0FA]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {displayedSolutions.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-8 text-center text-sm text-[#6B628A]">
                لا توجد أسئلة منشورة في هذا التصنيف حالياً.
              </div>
            ) : (
              <div className="space-y-4">
                {displayedSolutions.map((ex, idx) => {
                  const steps = ex.solution?.steps || [];
                  const shownCount = revealedSteps[ex.id] ?? (steps.length > 0 ? 1 : 0);
                  const badge = difficultyBadge(ex.difficulty);
                  return (
                    <article
                      key={ex.id}
                      className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold min-w-0">
                          <span className="px-2 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82] break-words max-w-full">
                            #{idx + 1} • <MathMarkdown inline content={ex.lesson_title || ''} />
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border shrink-0 ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {ex.is_ministerial && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FEF5E8] text-[#945B1A] border border-[#F0B775] shrink-0">
                              وزاري {ex.source_year || ''} {ex.source_round || ''}
                            </span>
                          )}
                        </div>
                        {ex.source_page_number && (
                          <span className="text-[11px] text-[#6B628A] shrink-0">ص {ex.source_page_number}</span>
                        )}
                      </div>

                      <div className="text-sm sm:text-base font-semibold text-[#1E1A2E] leading-relaxed min-w-0">
                        <MathMarkdown content={ex.statement} />
                      </div>

                      {/* Active Thinking Toolbar: full-width primary CTA + balanced 2x2 secondary grid on mobile */}
                      {(() => {
                        const showAudio =
                          ex.difficulty === 'hard' ||
                          ex.difficulty === 'very_hard' ||
                          Boolean(ex.is_ministerial);
                        return (
                          <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:flex-wrap sm:items-center">
                            <button
                              type="button"
                              disabled={!isOnline}
                              title={!isOnline ? 'يتطلب اتصالاً بالإنترنت لتصحيح صورة الدفتر' : undefined}
                              onClick={() =>
                                setGraderTarget({
                                  exerciseId: ex.id,
                                  problemStatement: ex.statement,
                                })
                              }
                              className="col-span-2 w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold flex items-center justify-center text-center gap-1.5 transition shadow-sm disabled:opacity-45 disabled:cursor-not-allowed sm:w-auto sm:min-h-0 sm:py-1.5 sm:order-2"
                            >
                              <Camera className="w-3.5 h-3.5 text-[#F0B775] shrink-0" />
                              <span className="leading-tight">
                                {isOnline ? 'صوّر حلك للتصحيح الوزاري (من 10)' : 'تصحيح الورقة (يتطلب إنترنت)'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStartCue(ex)}
                              className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#FEF5E8] hover:bg-[#FDE9CB] border border-[#F0B775]/70 text-[#945B1A] text-xs font-bold flex items-center justify-center text-center gap-1.5 transition sm:w-auto sm:min-h-0 sm:px-3 sm:order-1"
                            >
                              <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                              <span className="leading-tight">شلون أبدأ؟</span>
                            </button>
                            <button
                              type="button"
                              disabled={twinLoading[ex.id] || !isOnline}
                              title={!isOnline ? 'يتطلب اتصالاً بالإنترنت لتوليد سؤال توأم' : undefined}
                              onClick={() => void handleGenerateTwin(ex)}
                              className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#F3F0FA] hover:bg-[#E7E1F6] border border-[#D8D2EB] text-[#4D3C82] text-xs font-bold flex items-center justify-center text-center gap-1.5 transition disabled:opacity-50 sm:w-auto sm:min-h-0 sm:px-3 sm:order-3"
                            >
                              {twinLoading[ex.id] ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="leading-tight">
                                {isOnline ? 'سؤال توأم (تأكّد إنك فهمت)' : 'سؤال توأم (أونلاين فقط)'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRescueTarget({
                                  exerciseId: ex.id,
                                  statement: ex.statement,
                                  mistakeText: ex.solution?.common_mistake || undefined,
                                  lessonTitle: ex.lesson_title || chapterTitle,
                                  unitId: ex.unit_id || chapterId,
                                  chapterId,
                                  textbookId,
                                })
                              }
                              className={`${
                                showAudio ? '' : 'col-span-2 '
                              }w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-center text-center gap-1.5 transition sm:w-auto sm:min-h-0 sm:px-3 sm:order-4`}
                            >
                              <Wrench className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span className="leading-tight">أساسيات (3 دقائق)</span>
                            </button>
                            {showAudio && (
                              <MicroAudioExplainerCard
                                chapterId={chapterId}
                                triggerClassName="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#EFEBF9] hover:bg-[#E2DAF5] border border-[#C9C0E8] text-[#4D3C82] text-xs font-bold flex items-center justify-center text-center gap-1.5 transition sm:w-auto sm:min-h-0 sm:px-3 sm:order-5"
                                wrapperClassName="col-span-2 w-full sm:order-5"
                                request={{
                                  targetType: 'exercise',
                                  targetId: ex.id,
                                  title: ex.lesson_title || 'شرح الفكرة بـ 60 ثانية',
                                  statementOrContent: ex.statement,
                                  solutionSummary: ex.solution?.final_answer || null,
                                  commonMistake: ex.solution?.common_mistake || null,
                                  lessonTitle: ex.lesson_title || chapterTitle || null,
                                }}
                              />
                            )}
                          </div>
                        );
                      })()}

                      {/* Inline Non-Spoiling Start Cue Panel */}
                      {openCueId[ex.id] && (
                        <div className="rounded-2xl bg-[#FEF9F1] border border-[#F0B775]/70 p-4 space-y-2.5 text-xs sm:text-sm">
                          {startCueLoading[ex.id] ? (
                            <div className="flex items-center gap-2 text-[#945B1A] font-bold">
                              <Loader2 className="w-4 h-4 animate-spin" />
                              جارٍ تجهيز فكرة البداية بدون حرق الحل...
                            </div>
                          ) : startCueErrors[ex.id] ? (
                            <div className="text-rose-700 font-bold">{startCueErrors[ex.id]}</div>
                          ) : startCues[ex.id] ? (
                            <>
                              <div className="font-black text-[#945B1A] flex items-center gap-1.5">
                                <Lightbulb className="w-4 h-4" />
                                فكرة البداية (بدون حرق الجواب):
                              </div>
                              <div className="text-[#4A3315]">
                                <MathMarkdown content={startCues[ex.id].startCueAr} />
                              </div>
                              <div className="text-xs text-[#6D4211]">
                                <strong>لماذا هذه الطريقة؟ </strong>
                                <MathMarkdown content={startCues[ex.id].methodChoiceReasonAr} />
                              </div>
                              {startCues[ex.id].keyLawLatex && (
                                <div dir="ltr" className="bg-white rounded-xl border border-[#F0B775]/40 p-2 text-center overflow-x-auto">
                                  <MathMarkdown
                                    forceDir="ltr"
                                    content={`$$${startCues[ex.id].keyLawLatex!.replace(/^\$\$|\$\$$/g, '')}$$`}
                                  />
                                </div>
                              )}
                              {startCues[ex.id].stepHints.length > 0 && (
                                <div className="space-y-1.5 pt-1">
                                  {startCues[ex.id].stepHints
                                    .slice(0, visibleHintsCount[ex.id] || 0)
                                    .map((h) => (
                                      <div
                                        key={h.stepNumber}
                                        className="rounded-lg bg-white/90 border border-[#F0B775]/35 p-2.5 text-xs text-[#4A3315]"
                                      >
                                        <strong>تلميح خطوة {h.stepNumber}: </strong>
                                        <MathMarkdown content={h.hintAr} />
                                        {h.nudgeLatex && (
                                          <div className="mt-1 overflow-x-auto">
                                            <MathMarkdown content={h.nudgeLatex} />
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  {(visibleHintsCount[ex.id] || 0) <
                                    startCues[ex.id].stepHints.length && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setVisibleHintsCount((p) => ({
                                          ...p,
                                          [ex.id]: (p[ex.id] || 0) + 1,
                                        }))
                                      }
                                      className="px-3 py-1 rounded-lg bg-[#F0B775] text-[#2D2352] text-[11px] font-bold"
                                    >
                                      تلميح الخطوة التالية ({visibleHintsCount[ex.id] || 0}/
                                      {startCues[ex.id].stepHints.length})
                                    </button>
                                  )}
                                </div>
                              )}
                            </>
                          ) : null}
                        </div>
                      )}

                      {twinErrors[ex.id] && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-800">
                          {twinErrors[ex.id]}
                        </div>
                      )}

                      {/* Inline Anti-Memorization Twin Problem Card */}
                      {twins[ex.id] && (() => {
                        const tw = twins[ex.id];
                        const twShown = twinRevealedSteps[ex.id] || 0;
                        return (
                          <div className="rounded-2xl bg-[#F4F1FC] border-2 border-[#8B85C9] p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-black text-[#4D3C82] flex items-center gap-1.5 min-w-0 leading-snug">
                                <Copy className="w-4 h-4 shrink-0" />
                                <MathMarkdown inline content={tw.title || ''} />
                              </span>
                              <button
                                type="button"
                                disabled={twinLoading[ex.id]}
                                onClick={() => void handleGenerateTwin(ex)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-[#D8D2EB] text-[#4D3C82] text-[11px] font-bold flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                توليد توأم آخر
                              </button>
                            </div>
                            <div className="bg-white rounded-xl border border-[#DDD7F0] p-3.5 text-sm font-semibold text-[#1E1A2E]">
                              <MathMarkdown content={tw.statement} />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setTwinCueOpen((p) => ({ ...p, [ex.id]: !p[ex.id] }))
                                }
                                className="px-3 py-1 rounded-lg bg-[#FEF5E8] text-[#945B1A] border border-[#F0B775]/60 text-[11px] font-bold"
                              >
                                شلون أبدأ التوأم؟
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGraderTarget({
                                    exerciseId: null,
                                    problemStatement: tw.statement,
                                    customProblem: {
                                      statement: tw.statement,
                                      finalAnswer: tw.final_answer,
                                      steps: tw.steps,
                                      unitId: tw.unitId,
                                      chapterId: tw.chapterId,
                                      marks: 10,
                                    },
                                  })
                                }
                                className="px-3 py-1 rounded-lg bg-[#4D3C82] text-white text-[11px] font-bold flex items-center gap-1"
                              >
                                <Camera className="w-3 h-3 text-[#F0B775]" />
                                صوّر حل التوأم للتصحيح
                              </button>
                            </div>
                            {twinCueOpen[ex.id] && tw.startCueAr && (
                              <div className="rounded-xl bg-[#FEF9F1] border border-[#F0B775]/50 p-2.5 text-xs text-[#4A3315]">
                                <MathMarkdown content={tw.startCueAr} />
                              </div>
                            )}
                            {twShown > 0 && (
                              <div className="space-y-2">
                                {tw.steps.slice(0, twShown).map((st, si) => (
                                  <div
                                    key={si}
                                    className="rounded-xl bg-white border border-[#E7E3F3] p-3 text-xs space-y-1"
                                  >
                                    <div className="font-bold text-[#4D3C82] leading-snug">
                                      خطوة {st.step_number}: <MathMarkdown inline content={st.title || ''} />
                                    </div>
                                    <MathMarkdown content={st.body} />
                                    {st.math_latex && (
                                      <div dir="ltr" className="bg-[#FAF9FE] p-2 rounded-lg text-center overflow-x-auto">
                                        <MathMarkdown
                                          forceDir="ltr"
                                          content={`$$${st.math_latex.replace(/^\$\$|\$\$$/g, '')}$$`}
                                        />
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                            {twShown >= tw.steps.length && tw.final_answer && (
                              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-xs font-bold text-emerald-900">
                                الجواب النهائي للتوأم: <MathMarkdown content={tw.final_answer} />
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              {twShown < tw.steps.length && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTwinRevealedSteps((p) => ({
                                      ...p,
                                      [ex.id]: twShown + 1,
                                    }))
                                  }
                                  className="px-3 py-1 rounded-lg bg-[#4D3C82] text-white text-[11px] font-bold"
                                >
                                  إظهار خطوة من حل التوأم ({twShown}/{tw.steps.length})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  sendStudyOsPracticeSignal({
                                    unitId: tw.unitId,
                                    chapterId: tw.chapterId,
                                    textbookId,
                                    isCorrect: true,
                                    kind: 'learn',
                                  })
                                }
                                className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                              >
                                حللته وحدي ✓
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      {steps.length > 0 && (
                        <div className="space-y-2.5 pt-2 border-t border-[#F0ECF8]">
                          {steps.slice(0, shownCount).map((st, sIdx) => {
                            const whyKey = `${ex.id}_${sIdx}`;
                            return (
                              <div
                                key={whyKey}
                                className="rounded-xl bg-[#FAF9FE] border border-[#E7E3F3] p-3.5 space-y-1.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="min-w-0 flex-1 text-xs font-bold text-[#4D3C82] leading-snug break-words">
                                    الخطوة {st.step_number || sIdx + 1}: <MathMarkdown inline content={st.title || ''} />
                                  </span>
                                  {st.why_explanation && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedWhy((p) => ({ ...p, [whyKey]: !p[whyKey] }))
                                      }
                                      className="shrink-0 whitespace-nowrap pt-0.5 text-[11px] font-bold text-[#8B85C9] hover:text-[#4D3C82] flex items-center gap-1"
                                    >
                                      <HelpCircle className="w-3.5 h-3.5" />
                                      لماذا؟
                                    </button>
                                  )}
                                </div>
                                <div className="text-sm text-[#2D2352] min-w-0">
                                  <MathMarkdown content={st.body} />
                                </div>
                                {st.math_latex && (
                                  <div dir="ltr" className="bg-white rounded-lg border border-[#ECE8F6] p-2.5 text-center overflow-x-auto">
                                    <MathMarkdown
                                      forceDir="ltr"
                                      content={`$$${st.math_latex.replace(/^\$\$|\$\$$/g, '')}$$`}
                                    />
                                  </div>
                                )}
                                {st.why_explanation && expandedWhy[whyKey] && (
                                  <div className="text-xs bg-[#EFEBF9] text-[#3B2E6B] rounded-lg p-2.5">
                                    <strong>السبب العلمي: </strong>
                                    <MathMarkdown content={st.why_explanation} />
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 pt-1">
                            {shownCount < steps.length && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSteps((p) => ({ ...p, [ex.id]: shownCount + 1 }))
                                }
                                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-[#4D3C82] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                              >
                                <Eye className="w-3.5 h-3.5 shrink-0" />
                                إظهار الخطوة التالية ({shownCount}/{steps.length})
                              </button>
                            )}
                            {shownCount < steps.length && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSteps((p) => ({ ...p, [ex.id]: steps.length }))
                                }
                                className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl sm:rounded-lg border border-[#D8D2EB] text-[#4D3C82] text-xs font-bold bg-white flex items-center justify-center"
                              >
                                إظهار الحل كاملاً
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {ex.solution?.final_answer && shownCount >= steps.length && (
                        <div className="rounded-xl bg-emerald-50 border-2 border-emerald-200 p-3 text-emerald-900">
                          <div className="text-[11px] font-bold mb-1">الجواب النهائي المعتمد</div>
                          <div className="text-sm font-bold">
                            <MathMarkdown content={ex.solution.final_answer} />
                          </div>
                        </div>
                      )}

                      {ex.solution?.common_mistake && shownCount >= steps.length && (
                        <div className="rounded-xl bg-orange-50 border border-orange-200 p-3 text-orange-900 text-xs flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-orange-600" />
                          <div>
                            <strong>احذر هذا الخطأ الشائع: </strong>
                            <MathMarkdown content={ex.solution.common_mistake} />
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Regular textbook chunks */}
            {data.chunks.length > 0 && (
              <div className="space-y-3 pt-2">
                <h3 className="text-sm font-bold text-[#2D2352]">مفاهيم وقوانين الدرس</h3>
                {data.chunks.map((c) => (
                  <div
                    key={c.id}
                    className="bg-white rounded-2xl border border-[#E7E3F3] p-4 shadow-sm"
                  >
                    {c.title && (
                      <h4 className="text-sm font-bold text-[#4D3C82] mb-1.5 break-words">
                        <MathMarkdown inline content={c.title} />
                      </h4>
                    )}
                    <div className="text-sm">
                      <MathMarkdown content={c.content_markdown} />
                    </div>
                    <div className="pt-2">
                      <MicroAudioExplainerCard
                        chapterId={chapterId}
                        request={{
                          targetType: 'chunk',
                          targetId: c.id,
                          title: c.title || chapterTitle || 'فكرة الدرس',
                          statementOrContent: c.content_markdown,
                          lessonTitle: chapterTitle || null,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* === TAB 2: 3D FLASHCARDS === */}
        {activeTab === 'flashcards' && (
          <div className="space-y-4 max-w-2xl mx-auto">
            {orderedFlashcards.length === 0 || !activeCard ? (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-8 text-center text-sm text-[#6B628A]">
                لا توجد بطاقات تعليمية منشورة لهذا الفصل بعد.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs font-bold text-[#4D3C82]">
                  <span>
                    بطاقة {fcIndex + 1} من {orderedFlashcards.length} • أتقنت {masteredIds.filter((id) => fcOrder.includes(id)).length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFcOrder(shuffleArray(fcOrder));
                      setFcIndex(0);
                      setFcFlipped(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-[#DCD6F0] flex items-center gap-1 hover:bg-[#F3F0FA]"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    خلط البطاقات
                  </button>
                </div>

                {/* 3D Flip Card */}
                <button
                  type="button"
                  onClick={() => setFcFlipped((f) => !f)}
                  className="w-full min-h-[260px] rounded-2xl border-2 border-[#DCD6F0] bg-white shadow-md p-6 sm:p-8 flex flex-col items-center justify-center text-center transition-all hover:border-[#8B85C9] relative"
                >
                  <span className="absolute top-4 right-4 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82]">
                    {fcFlipped ? 'الإجابة' : 'السؤال'}
                  </span>
                  {masteredIds.includes(activeCard.id) && (
                    <span className="absolute top-4 left-4 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      متقن
                    </span>
                  )}
                  {!fcFlipped ? (
                    <div className="text-lg sm:text-xl font-bold text-[#2D2352] leading-relaxed">
                      <MathMarkdown content={activeCard.front_prompt} />
                    </div>
                  ) : (
                    <div className="space-y-3 w-full">
                      <div className="text-base font-semibold text-[#1E1A2E]">
                        <MathMarkdown content={activeCard.back_content} />
                      </div>
                      {activeCard.back_latex && (
                        <div dir="ltr" className="bg-[#FAF9FE] border border-[#E7E3F3] rounded-xl p-3 overflow-x-auto">
                          <MathMarkdown
                            forceDir="ltr"
                            content={`$$${activeCard.back_latex.replace(/^\$\$|\$\$$/g, '')}$$`}
                          />
                        </div>
                      )}
                      {activeCard.example && (
                        <div className="text-xs text-[#6B628A]">
                          <strong>مثال: </strong>
                          <MathMarkdown content={activeCard.example} />
                        </div>
                      )}
                    </div>
                  )}
                  <span className="absolute bottom-3 text-[11px] text-[#8B85C9]">
                    اضغط أو اضغط Space لقلب البطاقة • الأسهم للتنقل
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFcFlipped(false);
                      setFcIndex((i) => Math.max(0, i - 1));
                    }}
                    disabled={fcIndex === 0}
                    className="px-4 py-2 rounded-xl bg-white border border-[#DCD6F0] text-xs font-bold text-[#4D3C82] flex items-center gap-1 disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                    السابقة
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleCardMastered(activeCard.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                      masteredIds.includes(activeCard.id)
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#F0B775] text-[#2D2352]'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {masteredIds.includes(activeCard.id) ? 'تم إتقانها' : 'أتقنت هذه البطاقة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFcFlipped(false);
                      setFcIndex((i) => Math.min(orderedFlashcards.length - 1, i + 1));
                    }}
                    disabled={fcIndex >= orderedFlashcards.length - 1}
                    className="px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
                  >
                    التالية
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* === TAB 3: ADAPTIVE LEARN MODE === */}
        {activeTab === 'learn' && (
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="bg-white rounded-2xl border border-[#E7E3F3] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#4D3C82]">
                <span>التقدّم نحو الإتقان الكامل (سهل ← متوسط ← صعب ← وزاري)</span>
                <span>{learnPct}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-[#EFEBF9] overflow-hidden">
                <div
                  className="h-full bg-[#4D3C82] transition-all duration-300"
                  style={{ width: `${learnPct}%` }}
                />
              </div>
            </div>

            {lastWrongLearnItem && (
              <div className="space-y-2.5">
                <div className="rounded-2xl bg-[#FEF5E8] border border-[#F0B775] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A5012]">
                  <span className="font-bold flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 shrink-0" />
                    تعثّرت في السؤال السابق؟ راجع القاعدة الأساسية في 3 دقائق دون مغادرة الصفحة.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setRescueTarget({
                          exerciseId: lastWrongLearnItem.id,
                          statement: lastWrongLearnItem.statement,
                          mistakeCategory: 'concept_gap',
                          mistakeText: lastWrongLearnItem.solution?.common_mistake || undefined,
                          lessonTitle: lastWrongLearnItem.lesson_title || chapterTitle,
                          unitId: lastWrongLearnItem.unit_id || chapterId,
                          chapterId,
                          textbookId,
                        })
                      }
                      className="px-3 py-1.5 rounded-xl bg-[#8A5012] text-white font-bold hover:bg-[#70400E] transition"
                    >
                      افتح جسر الأساسيات (3 د)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLastWrongLearnItem(null)}
                      className="px-2 py-1 text-[#8A5012]/70 hover:text-[#8A5012] font-bold"
                    >
                      إخفاء
                    </button>
                  </div>
                </div>
                {(learnMissCounts[lastWrongLearnItem.id] || 0) >= 2 && (
                  <MicroAudioExplainerCard
                    chapterId={chapterId}
                    label="واجهت صعوبة؟ اسمع شرح الفكرة بـ 60 ثانية"
                    request={{
                      targetType: 'exercise',
                      targetId: lastWrongLearnItem.id,
                      title: lastWrongLearnItem.lesson_title || 'شرح الفكرة بـ 60 ثانية',
                      statementOrContent: lastWrongLearnItem.statement,
                      solutionSummary: lastWrongLearnItem.solution?.final_answer || null,
                      commonMistake: lastWrongLearnItem.solution?.common_mistake || null,
                      lessonTitle: lastWrongLearnItem.lesson_title || chapterTitle || null,
                    }}
                  />
                )}
              </div>
            )}

            {learnQueue.length === 0 ? (
              <div className="bg-white rounded-2xl border border-emerald-200 p-10 text-center space-y-3">
                <Trophy className="w-10 h-10 text-[#F0B775] mx-auto" />
                <h3 className="text-lg font-bold text-[#2D2352]">ممتاز! أتقنت جميع أسئلة الفصل 100%</h3>
                <button
                  type="button"
                  onClick={() => {
                    setLearnQueue(allExercises);
                    setLearnMastered([]);
                    setLearnRevealed(false);
                  }}
                  className="px-5 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1.5 mx-auto"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  إعادة جولة التعلّم
                </button>
              </div>
            ) : (
              <div
                className={`bg-white rounded-2xl border-2 p-6 space-y-4 transition ${
                  learnFeedback === 'correct'
                    ? 'border-emerald-400 bg-emerald-50/30'
                    : learnFeedback === 'wrong'
                    ? 'border-orange-400 bg-orange-50/30'
                    : 'border-[#E7E3F3]'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82]">
                    متبقٍ في الجولة: {learnQueue.length}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full border ${difficultyBadge(learnQueue[0].difficulty).cls}`}>
                    {difficultyBadge(learnQueue[0].difficulty).label}
                  </span>
                </div>
                <div className="text-base font-bold text-[#1E1A2E] leading-relaxed">
                  <MathMarkdown content={learnQueue[0].statement} />
                </div>

                {!learnRevealed ? (
                  <button
                    type="button"
                    onClick={() => setLearnRevealed(true)}
                    className="w-full py-2.5 rounded-xl bg-[#4D3C82] text-white font-bold text-sm"
                  >
                    إظهار الحل والتحقق من إجابتي
                  </button>
                ) : (
                  <div className="space-y-3 pt-2 border-t border-[#F0ECF8]">
                    {learnQueue[0].solution?.final_answer && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm font-bold text-emerald-900">
                        <MathMarkdown content={learnQueue[0].solution.final_answer} />
                      </div>
                    )}
                    {learnQueue[0].solution?.common_mistake && (
                      <div className="rounded-xl bg-orange-50 border border-orange-200 p-3 text-xs text-orange-900">
                        <strong>تنبيه: </strong>
                        <MathMarkdown content={learnQueue[0].solution.common_mistake} />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => handleLearnAnswer(false)}
                        className="py-2.5 rounded-xl bg-orange-100 hover:bg-orange-200 text-orange-900 font-bold text-xs"
                      >
                        أخطأت — أعد سؤالي لاحقاً
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLearnAnswer(true)}
                        className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                      >
                        حللتها صحيحاً — متابعة
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* === TAB 4: INSTANT TEST MODE === */}
        {activeTab === 'test' && (
          <div className="max-w-3xl mx-auto space-y-4">
            {!testActive ? (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-6 space-y-4">
                <h3 className="text-base font-bold text-[#2D2352]">إعداد الاختبار الفوري</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#4D3C82] mb-1">مصدر الأسئلة</label>
                    <select
                      value={testSource}
                      onChange={(e) => setTestSource(e.target.value as any)}
                      className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
                    >
                      <option value="all">جميع الأسئلة ({allExercises.length})</option>
                      <option value="explanation">الشرح المتدرّج ({data.explanationLadder.length})</option>
                      <option value="homework">الواجبات ({data.homeworkBank.length})</option>
                      <option value="ministerial">الوزاريات فقط ({data.ministerialBank.length})</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4D3C82] mb-1">عدد الأسئلة</label>
                    <select
                      value={testCount}
                      onChange={(e) => setTestCount(Number(e.target.value))}
                      className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
                    >
                      <option value={3}>3 أسئلة سريعة</option>
                      <option value={5}>5 أسئلة</option>
                      <option value={10}>10 أسئلة شاملة</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={startTest}
                  disabled={allExercises.length === 0}
                  className="px-6 py-2.5 rounded-xl bg-[#4D3C82] text-white font-bold text-sm"
                >
                  بدء الاختبار الآن
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {testSubmitted && (
                  <div className="bg-white rounded-2xl border-2 border-[#4D3C82] p-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-lg font-extrabold text-[#4D3C82]">
                        النتيجة: {testQuestions.filter((q) => testAnswers[q.id] === 'got_it').length} / {testQuestions.length}
                      </div>
                      <p className="text-xs text-[#6B628A]">يمكنك مراجعة الأسئلة التي أخطأت فيها وإعادتها مباشرة.</p>
                    </div>
                    <div className="flex gap-2">
                      {testQuestions.some((q) => testAnswers[q.id] !== 'got_it') && (
                        <button
                          type="button"
                          onClick={retryMissedTest}
                          className="px-4 py-2 rounded-xl bg-[#F0B775] text-[#2D2352] text-xs font-bold"
                        >
                          إعادة الأسئلة الخاطئة
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTestActive(false)}
                        className="px-4 py-2 rounded-xl bg-[#F3F0FA] text-[#4D3C82] text-xs font-bold"
                      >
                        اختبار جديد
                      </button>
                    </div>
                  </div>
                )}

                {testQuestions.map((q, idx) => (
                  <div key={q.id} className="bg-white rounded-2xl border border-[#E7E3F3] p-5 space-y-3">
                    <div className="text-xs font-bold text-[#4D3C82]">السؤال {idx + 1}</div>
                    <div className="text-sm font-semibold">
                      <MathMarkdown content={q.statement} />
                    </div>
                    {testSubmitted && q.solution?.final_answer && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-xs font-bold text-emerald-900">
                        الجواب النموذجي: <MathMarkdown content={q.solution.final_answer} />
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={testSubmitted}
                        onClick={() => setTestAnswers((p) => ({ ...p, [q.id]: 'got_it' }))}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                          testAnswers[q.id] === 'got_it'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-emerald-700 border-emerald-200'
                        }`}
                      >
                        حللته صحيحاً
                      </button>
                      <button
                        type="button"
                        disabled={testSubmitted}
                        onClick={() => setTestAnswers((p) => ({ ...p, [q.id]: 'missed' }))}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                          testAnswers[q.id] === 'missed'
                            ? 'bg-orange-600 text-white border-orange-600'
                            : 'bg-white text-orange-700 border-orange-200'
                        }`}
                      >
                        أحتاج مراجعته
                      </button>
                    </div>
                  </div>
                ))}

                {!testSubmitted && (
                  <button
                    type="button"
                    onClick={() => {
                      setTestSubmitted(true);
                      for (const q of testQuestions) {
                        const ans = testAnswers[q.id];
                        if (ans === 'got_it' || ans === 'missed') {
                          sendStudyOsPracticeSignal({
                            unitId: q.unit_id || chapterId,
                            chapterId,
                            textbookId,
                            isCorrect: ans === 'got_it',
                            kind: 'test',
                          });
                          if (ans === 'missed') {
                            logMistakeSignal({
                              unitId: q.unit_id || chapterId,
                              chapterId,
                              lessonTitle: q.lesson_title || chapterTitle,
                              exerciseId: q.id,
                              category: 'concept_gap',
                              titleAr: q.lesson_title ? `خطأ اختبار: ${q.lesson_title}` : 'خطأ في الاختبار',
                              whatWentWrongAr:
                                q.solution?.common_mistake || 'أخطأ الطالب في هذا السؤال أثناء الاختبار السريع.',
                              howToAvoidAr: 'راجع حل السؤال ثم جرّب «سؤال توأم» لتثبيت الطريقة.',
                              textbookId,
                            });
                          }
                        }
                      }
                    }}
                    className="w-full py-3 rounded-xl bg-[#4D3C82] text-white font-bold text-sm"
                  >
                    تصحيح الاختبار وإظهار النتيجة
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* === TAB 5: TIMED MATCH MODE === */}
        {activeTab === 'match' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl border border-[#E7E3F3] p-4">
              <div className="flex items-center gap-4 text-xs font-bold text-[#4D3C82]">
                <span className="flex items-center gap-1">
                  <Clock className="w-4 h-4" />
                  الوقت: {matchElapsedSec.toFixed(1)} ث
                </span>
                {matchBestSec !== null && (
                  <span className="flex items-center gap-1 text-emerald-700">
                    <Award className="w-4 h-4" />
                    أفضل زمن: {matchBestSec.toFixed(1)} ث
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={startMatchGame}
                disabled={data.flashcards.length < 2}
                className="px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
              >
                <Zap className="w-3.5 h-3.5" />
                {matchStarted ? 'جولة جديدة' : 'ابدأ التحدي'}
              </button>
            </div>

            {data.flashcards.length < 2 ? (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-8 text-center text-sm text-[#6B628A]">
                يتطلب وضع المطابقة بطاقتين على الأقل منشورتين في هذا الفصل.
              </div>
            ) : !matchStarted ? (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-10 text-center space-y-2">
                <Zap className="w-8 h-8 text-[#F0B775] mx-auto" />
                <p className="text-sm font-bold text-[#2D2352]">طابق كل سؤال/مصطلح مع جوابه بأسرع وقت ممكن!</p>
              </div>
            ) : matchAllDone ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-8 text-center space-y-2">
                <Trophy className="w-10 h-10 text-[#F0B775] mx-auto" />
                <h3 className="text-lg font-bold text-emerald-900">
                  أحسنت! أنهيت المطابقة خلال {matchElapsedSec.toFixed(1)} ثانية
                </h3>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {matchTiles.map((tile) => {
                  const isSelected = selectedTileKey === tile.key;
                  const isWrong = wrongPairKeys.includes(tile.key);
                  return (
                    <button
                      key={tile.key}
                      type="button"
                      disabled={tile.matched}
                      onClick={() => handleTileClick(tile)}
                      className={`min-h-[104px] rounded-xl border-2 p-3 text-xs font-semibold transition-all ${
                        tile.matched
                          ? 'opacity-25 bg-emerald-50 border-emerald-200 cursor-default'
                          : isWrong
                          ? 'border-rose-500 bg-rose-50 animate-pulse'
                          : isSelected
                          ? 'border-[#4D3C82] bg-[#EFEBF9] shadow-md scale-[1.02]'
                          : 'border-[#DCD6F0] bg-white hover:border-[#8B85C9]'
                      }`}
                    >
                      <MathMarkdown content={tile.text} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* === TAB 6: COMMON MISTAKES RADAR & HOMEWORK === */}
        {activeTab === 'radar' && (
          <div className="space-y-5">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-orange-800 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                رادار الأخطاء الشائعة ({data.commonMistakes.length})
              </h3>
              {data.commonMistakes.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E7E3F3] p-6 text-center text-xs text-[#6B628A]">
                  لا توجد تنبيهات أخطاء شائعة مسجّلة لهذا الفصل حالياً.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {data.commonMistakes.map((cm) => (
                    <div
                      key={cm.id}
                      className="rounded-2xl bg-orange-50/70 border border-orange-200 p-4 space-y-2 text-xs"
                    >
                      <div className="font-bold text-orange-900 flex flex-wrap items-start justify-between gap-1.5">
                        <span className="min-w-0 break-words">
                          <MathMarkdown inline content={cm.title || ''} />
                        </span>
                        <span className="text-[10px] opacity-75 shrink-0">
                          <MathMarkdown inline content={cm.lessonTitle || ''} />
                        </span>
                      </div>
                      <div className="text-orange-950 min-w-0">
                        <MathMarkdown content={cm.mistake} />
                      </div>
                      {cm.howToAvoid && (
                        <div className="bg-white/80 rounded-lg p-2 text-emerald-900 border border-emerald-200 min-w-0">
                          <strong>كيف تتجنبه: </strong>
                          <MathMarkdown content={cm.howToAvoid} />
                        </div>
                      )}
                      {cm.exampleLatex && (
                        <div dir="ltr" className="bg-white rounded-lg p-2 text-center overflow-x-auto">
                          <MathMarkdown
                            forceDir="ltr"
                            content={`$$${cm.exampleLatex.replace(/^\$\$|\$\$$/g, '')}$$`}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-[#2D2352]">
                بنك الواجبات والتدريبات ({data.homeworkBank.length})
              </h3>
              {data.homeworkBank.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E7E3F3] p-6 text-center text-xs text-[#6B628A]">
                  لا توجد واجبات منفصلة منشورة لهذا الفصل حالياً.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.homeworkBank.map((hw, i) => (
                    <div
                      key={hw.id}
                      className="bg-white rounded-xl border border-[#E7E3F3] p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#4D3C82]">
                        <span className="min-w-0 break-words">
                          واجب #{i + 1} • <MathMarkdown inline content={hw.lesson_title || ''} />
                        </span>
                        <span className="shrink-0">{difficultyBadge(hw.difficulty).label}</span>
                      </div>
                      <div className="text-sm">
                        <MathMarkdown content={hw.statement} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Zero-Storage Ministerial Paper Grader Modal */}
      <NotebookGraderModal
        open={Boolean(graderTarget)}
        onClose={() => setGraderTarget(null)}
        exerciseId={graderTarget?.exerciseId}
        problemStatement={graderTarget?.problemStatement || ''}
        customProblem={graderTarget?.customProblem}
      />

      {/* 3-Minute Prerequisite Rescue Bridge Modal */}
      <PrerequisiteRescueModal
        open={Boolean(rescueTarget)}
        onClose={() => setRescueTarget(null)}
        context={rescueTarget}
      />
    </section>
  );
}
export default QuizletStudySuite;
