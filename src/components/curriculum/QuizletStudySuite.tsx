import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  GraduationCap,
  HelpCircle,
  Layers,
  Loader2,
  RotateCcw,
  Shuffle,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import { fetchChapterStudySuite } from '../../services/hybridIngestionService';
import type {
  QuizletExerciseItem,
  QuizletStudyPayload,
} from '../../../shared/smartCurriculumTypes';

type StudyTab = 'solutions' | 'flashcards' | 'learn' | 'test' | 'match' | 'radar';

interface QuizletStudySuiteProps {
  chapterId: string;
  chapterTitle?: string;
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

export function QuizletStudySuite({ chapterId, chapterTitle }: QuizletStudySuiteProps) {
  const [activeTab, setActiveTab] = useState<StudyTab>('solutions');
  const [data, setData] = useState<QuizletStudyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const masteredStorageKey = `miyar_fc_mastered_${chapterId}`;
  const matchBestStorageKey = `miyar_match_best_${chapterId}`;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchChapterStudySuite(chapterId)
      .then((res) => {
        if (!alive) return;
        setData(res);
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
      })
      .catch((err) => {
        if (!alive) return;
        setError(err?.message || 'تعذر تحميل جناح الدراسة لهذا الفصل.');
        setLoading(false);
      });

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
  }, [chapterId]);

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
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(masteredStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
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

  const handleLearnAnswer = (correct: boolean) => {
    const current = learnQueue[0];
    if (!current) return;
    setLearnFeedback(correct ? 'correct' : 'wrong');
    window.setTimeout(() => {
      setLearnFeedback(null);
      setLearnRevealed(false);
      if (correct) {
        setLearnMastered((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]));
        setLearnQueue((prev) => prev.slice(1));
      } else {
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
      <div className="rounded-2xl border border-[#E8D2CE] bg-white p-6 text-center text-sm text-[#6B628A]">
        {error || 'لا يوجد محتوى منشور لهذا الفصل حالياً.'}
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
      className="rounded-2xl border border-[#DCD6F0] bg-[#FFFFFF] shadow-[0_6px_28px_-12px_rgba(77,60,130,0.16)] overflow-hidden"
    >
      {/* Suite Header */}
      <div className="bg-gradient-to-l from-[#4D3C82] via-[#5E4D99] to-[#8B85C9] text-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold mb-2">
              <Sparkles className="w-3.5 h-3.5 text-[#F0B775]" />
              <span>جناح الدراسة التفاعلي</span>
            </div>
            <h2 className="font-cairo text-lg sm:text-xl font-bold">{data.chapter.title}</h2>
            <p className="text-xs text-white/85 mt-0.5">
              {allExercises.length} سؤال وحل موثّق • {data.flashcards.length} بطاقة ذكية • {data.commonMistakes.length} تنبيه خطأ شائع
            </p>
          </div>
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
      <div className="p-4 sm:p-6 bg-[#F8F7FC]">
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
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                          <span className="px-2 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82]">
                            #{idx + 1} • {ex.lesson_title}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {ex.is_ministerial && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FEF5E8] text-[#945B1A] border border-[#F0B775]">
                              وزاري {ex.source_year || ''} {ex.source_round || ''}
                            </span>
                          )}
                        </div>
                        {ex.source_page_number && (
                          <span className="text-[11px] text-[#6B628A]">ص {ex.source_page_number}</span>
                        )}
                      </div>

                      <div className="text-sm sm:text-base font-semibold text-[#1E1A2E] leading-relaxed">
                        <MathMarkdown content={ex.statement} />
                      </div>

                      {steps.length > 0 && (
                        <div className="space-y-2.5 pt-2 border-t border-[#F0ECF8]">
                          {steps.slice(0, shownCount).map((st, sIdx) => {
                            const whyKey = `${ex.id}_${sIdx}`;
                            return (
                              <div
                                key={whyKey}
                                className="rounded-xl bg-[#FAF9FE] border border-[#E7E3F3] p-3.5 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-[#4D3C82]">
                                    الخطوة {st.step_number || sIdx + 1}: {st.title}
                                  </span>
                                  {st.why_explanation && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedWhy((p) => ({ ...p, [whyKey]: !p[whyKey] }))
                                      }
                                      className="text-[11px] font-bold text-[#8B85C9] hover:text-[#4D3C82] flex items-center gap-1"
                                    >
                                      <HelpCircle className="w-3.5 h-3.5" />
                                      لماذا؟
                                    </button>
                                  )}
                                </div>
                                <div className="text-sm text-[#2D2352]">
                                  <MathMarkdown content={st.body} />
                                </div>
                                {st.math_latex && (
                                  <div className="bg-white rounded-lg border border-[#ECE8F6] p-2.5 text-center overflow-x-auto">
                                    <MathMarkdown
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

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {shownCount < steps.length && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSteps((p) => ({ ...p, [ex.id]: shownCount + 1 }))
                                }
                                className="px-3.5 py-1.5 rounded-lg bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1.5"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                إظهار الخطوة التالية ({shownCount}/{steps.length})
                              </button>
                            )}
                            {shownCount < steps.length && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSteps((p) => ({ ...p, [ex.id]: steps.length }))
                                }
                                className="px-3 py-1.5 rounded-lg border border-[#D8D2EB] text-[#4D3C82] text-xs font-bold bg-white"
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
                      <h4 className="text-sm font-bold text-[#4D3C82] mb-1.5">{c.title}</h4>
                    )}
                    <div className="text-sm">
                      <MathMarkdown content={c.content_markdown} />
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
                        <div className="bg-[#FAF9FE] border border-[#E7E3F3] rounded-xl p-3">
                          <MathMarkdown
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
                    onClick={() => setTestSubmitted(true)}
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
                      <div className="font-bold text-orange-900 flex items-center justify-between">
                        <span>{cm.title}</span>
                        <span className="text-[10px] opacity-75">{cm.lessonTitle}</span>
                      </div>
                      <div className="text-orange-950">
                        <MathMarkdown content={cm.mistake} />
                      </div>
                      {cm.howToAvoid && (
                        <div className="bg-white/80 rounded-lg p-2 text-emerald-900 border border-emerald-200">
                          <strong>كيف تتجنبه: </strong>
                          <MathMarkdown content={cm.howToAvoid} />
                        </div>
                      )}
                      {cm.exampleLatex && (
                        <div className="bg-white rounded-lg p-2 text-center">
                          <MathMarkdown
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
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#4D3C82]">
                        <span>واجب #{i + 1} • {hw.lesson_title}</span>
                        <span>{difficultyBadge(hw.difficulty).label}</span>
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
    </section>
  );
}
export default QuizletStudySuite;
