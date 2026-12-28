import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trophy,
  Wrench,
} from 'lucide-react';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { PrerequisiteRescueModal } from '../../components/student/PrerequisiteRescueModal';
import { compressNotebookImage } from '../../lib/notebookImageCompressor';
import {
  fetchCurriculumCatalog,
  fetchTextbookTree,
} from '../../services/universalCurriculumService';
import {
  fetchMinisterialExamHistory,
  generateMinisterialExam,
  gradeMinisterialBranchPaper,
  RescueExamApiError,
  submitMinisterialExam,
} from '../../services/rescueAndExamService';
import type {
  BranchSubmissionResult,
  ExamHistoryResponse,
  MinisterialBranch,
  MinisterialExamMode,
  MinisterialExamPaper,
  MinisterialExamSummary,
  PrerequisiteSkillId,
} from '../../../shared/rescueAndExamTypes';

const ACTIVE_EXAM_STORAGE_KEY = 'miyar_active_ministerial_exam_v1';

interface PersistedActiveExam {
  paper: MinisterialExamPaper;
  startedAtMs: number;
  skippedQuestionNumber: number | null;
  skippedBranchIds: string[];
  branchResults: Record<string, BranchSubmissionResult>;
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function MinisterialExamPage() {
  const [books, setBooks] = useState<Array<{ id: string; title: string }>>([]);
  const [textbookId, setTextbookId] = useState('');
  const [chapters, setChapters] = useState<Array<{ id: string; title: string }>>([]);
  const [chapterUnitId, setChapterUnitId] = useState('');
  const [mode, setMode] = useState<MinisterialExamMode>('full_100');
  const [allowAiFill, setAllowAiFill] = useState(true);
  const [strictMaskMarks, setStrictMaskMarks] = useState(false);

  const [historyData, setHistoryData] = useState<ExamHistoryResponse | null>(null);
  const [loadingSetup, setLoadingSetup] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active exam state (auto-saved to localStorage to survive refresh & serverless cold starts)
  const [activePaper, setActivePaper] = useState<MinisterialExamPaper | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [skippedQuestionNumber, setSkippedQuestionNumber] = useState<number | null>(null);
  const [skippedBranchIds, setSkippedBranchIds] = useState<string[]>([]);
  const [branchResults, setBranchResults] = useState<Record<string, BranchSubmissionResult>>({});
  const [activeQuestionNum, setActiveQuestionNum] = useState<number>(1);
  const [gradingBranchId, setGradingBranchId] = useState<string | null>(null);
  const [selfCheckBranchId, setSelfCheckBranchId] = useState<string | null>(null);
  const [selfCheckTicks, setSelfCheckTicks] = useState<Record<string, boolean[]>>({});
  const [showSkipGuard, setShowSkipGuard] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);

  // Result state
  const [summary, setSummary] = useState<MinisterialExamSummary | null>(null);
  const [rescueContext, setRescueContext] = useState<{
    skillId?: PrerequisiteSkillId;
    statement?: string;
    lessonTitle?: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetBranchRef = useRef<MinisterialBranch | null>(null);

  // Load setup catalog + history + any resumed active exam
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [cat, hist] = await Promise.all([
          fetchCurriculumCatalog().catch(() => null),
          fetchMinisterialExamHistory().catch(() => null),
        ]);
        if (!alive) return;
        const flatBooks: Array<{ id: string; title: string }> = [];
        for (const st of cat?.stages || []) {
          for (const gr of st.grades || []) {
            for (const sb of gr.subjects || []) {
              for (const tb of sb.textbooks || []) {
                flatBooks.push({ id: tb.id, title: tb.title });
              }
            }
          }
        }
        setBooks(flatBooks);
        if (flatBooks[0]) setTextbookId(flatBooks[0].id);
        if (hist) setHistoryData(hist);

        // Resume active exam from localStorage if still valid
        try {
          const raw = localStorage.getItem(ACTIVE_EXAM_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as PersistedActiveExam;
            if (parsed?.paper?.examId && Array.isArray(parsed.paper.questions)) {
              const elapsed = Math.floor((Date.now() - parsed.startedAtMs) / 1000);
              const total = parsed.paper.durationMinutes * 60;
              if (elapsed < total + 3600) {
                setActivePaper(parsed.paper);
                setStartedAtMs(parsed.startedAtMs);
                setRemainingSec(Math.max(0, total - elapsed));
                setSkippedQuestionNumber(parsed.skippedQuestionNumber ?? null);
                setSkippedBranchIds(parsed.skippedBranchIds || []);
                setBranchResults(parsed.branchResults || {});
                setActiveQuestionNum(parsed.paper.questions[0]?.questionNumber || 1);
              } else {
                localStorage.removeItem(ACTIVE_EXAM_STORAGE_KEY);
              }
            }
          }
        } catch {
          // ignore corrupted storage
        }
      } finally {
        if (alive) setLoadingSetup(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Fetch chapters when textbook changes
  useEffect(() => {
    if (!textbookId) return;
    let alive = true;
    fetchTextbookTree(textbookId)
      .then((tree) => {
        if (!alive) return;
        const top = (tree.units || []).map((u) => ({ id: u.id, title: u.title }));
        setChapters(top);
        if (top[0]) setChapterUnitId(top[0].id);
      })
      .catch(() => {
        if (alive) setChapters([]);
      });
    return () => {
      alive = false;
    };
  }, [textbookId]);

  // Persist active exam to localStorage
  useEffect(() => {
    if (!activePaper || summary) return;
    try {
      const payload: PersistedActiveExam = {
        paper: activePaper,
        startedAtMs,
        skippedQuestionNumber,
        skippedBranchIds,
        branchResults,
      };
      localStorage.setItem(ACTIVE_EXAM_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota error
    }
  }, [activePaper, startedAtMs, skippedQuestionNumber, skippedBranchIds, branchResults, summary]);

  // Countdown timer
  useEffect(() => {
    if (!activePaper || summary) return;
    const id = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtMs) / 1000);
      setRemainingSec(Math.max(0, activePaper.durationMinutes * 60 - elapsed));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activePaper, startedAtMs, summary]);

  const handleGenerate = async () => {
    if (!textbookId) {
      setErrorMsg('يرجى اختيار الكتاب المنهجي أولاً.');
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    setSummary(null);
    try {
      const paper = await generateMinisterialExam({
        textbookId,
        mode,
        chapterUnitId: mode === 'chapter_50' ? chapterUnitId || null : null,
        allowAiFillRemaining: allowAiFill,
      });
      const now = Date.now();
      setActivePaper(paper);
      setStartedAtMs(now);
      setRemainingSec(paper.durationMinutes * 60);
      setSkippedQuestionNumber(null);
      setSkippedBranchIds([]);
      setBranchResults({});
      setSelfCheckTicks({});
      setSelfCheckBranchId(null);
      setActiveQuestionNum(paper.questions[0]?.questionNumber || 1);
    } catch (err: any) {
      setErrorMsg(
        err instanceof RescueExamApiError
          ? err.message
          : err?.message || 'تعذر توليد الورقة الامتحانية.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleBranchPhotoSelected = async (file: File | undefined) => {
    const br = uploadTargetBranchRef.current;
    if (!file || !br) return;
    setGradingBranchId(br.branchId);
    setErrorMsg(null);
    try {
      const compressed = await compressNotebookImage(file);
      const graded = await gradeMinisterialBranchPaper({
        branchId: br.branchId,
        statement: br.statement,
        referenceFinalAnswer: br.referenceFinalAnswer,
        referenceSteps: br.referenceSteps,
        imageBase64: compressed.imageBase64,
        mimeType: compressed.mimeType,
      });
      setBranchResults((p) => ({ ...p, [br.branchId]: graded }));
    } catch (err: any) {
      setErrorMsg(
        err instanceof RescueExamApiError
          ? err.message
          : err?.message || 'تعذر تصحيح صورة هذا الفرع.'
      );
    } finally {
      setGradingBranchId(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const saveSelfCheck = (br: MinisterialBranch) => {
    const stepsCount = Math.max(1, br.referenceSteps.length || 3);
    const ticks = selfCheckTicks[br.branchId] || [];
    const checkedCount = ticks.filter(Boolean).length;
    const score = Number(((checkedCount / stepsCount) * 10).toFixed(1));
    setBranchResults((p) => ({
      ...p,
      [br.branchId]: {
        branchId: br.branchId,
        gradingMethod: 'guided_self_check',
        awardedMarks: score,
        maxMarks: 10,
        rubricNotesAr: [`تقييم ذاتي: أتقنت ${checkedCount} من ${stepsCount} خطوات نموذجية.`],
      },
    }));
    setSelfCheckBranchId(null);
  };

  const handleToggleSkipBranch = (qNum: number, br: MinisterialBranch, qMaxCount: number) => {
    const q = activePaper?.questions.find((x) => x.questionNumber === qNum);
    if (!q) return;
    if (skippedBranchIds.includes(br.branchId)) {
      setSkippedBranchIds((p) => p.filter((id) => id !== br.branchId));
      return;
    }
    const maxSkippable = Math.max(0, q.branches.length - qMaxCount);
    const currentSkippedInQ = q.branches.filter((b) => skippedBranchIds.includes(b.branchId));
    if (currentSkippedInQ.length >= maxSkippable) {
      // Replace oldest skipped branch in this question
      const removeId = currentSkippedInQ[0]?.branchId;
      setSkippedBranchIds((p) => [...p.filter((id) => id !== removeId), br.branchId]);
    } else {
      setSkippedBranchIds((p) => [...p, br.branchId]);
    }
  };

  const performFinalSubmit = async (chosenSkipQ: number | null) => {
    if (!activePaper) return;
    setShowSkipGuard(false);
    setSubmittingExam(true);
    setErrorMsg(null);
    try {
      const elapsedMinutes = Math.max(1, Math.round((Date.now() - startedAtMs) / 60000));
      const allBranchPayloads: any[] = [];
      for (const q of activePaper.questions) {
        for (const br of q.branches) {
          const r = branchResults[br.branchId];
          if (r) {
            allBranchPayloads.push({
              ...r,
              questionNumber: q.questionNumber,
              unitId: br.unitId,
              chapterId: br.chapterId,
              chapterTitle: br.chapterTitle,
              lessonTitle: br.lessonTitle,
              exerciseId: br.exerciseId,
            });
          }
        }
      }
      const res = await submitMinisterialExam({
        examId: activePaper.examId,
        textbookId: activePaper.textbookId,
        mode: activePaper.mode,
        elapsedMinutes,
        totalQuestionsInPaper: activePaper.questions.length,
        skippedQuestionNumber: chosenSkipQ,
        skippedBranchIds,
        branchResults: allBranchPayloads,
      });
      setSummary(res);
      localStorage.removeItem(ACTIVE_EXAM_STORAGE_KEY);
      fetchMinisterialExamHistory()
        .then((h) => setHistoryData(h))
        .catch(() => null);
    } catch (err: any) {
      setErrorMsg(
        err instanceof RescueExamApiError
          ? err.message
          : err?.message || 'تعذر تسليم الدفتر الامتحاني.'
      );
    } finally {
      setSubmittingExam(false);
    }
  };

  const handleClickSubmitExam = () => {
    if (!activePaper) return;
    if (activePaper.allowFullQuestionSkip && skippedQuestionNumber === null) {
      setShowSkipGuard(true);
      return;
    }
    void performFinalSubmit(skippedQuestionNumber);
  };

  const currentQuestion = useMemo(
    () => activePaper?.questions.find((q) => q.questionNumber === activeQuestionNum) || null,
    [activePaper, activeQuestionNum]
  );

  const answeredBranchCount = Object.keys(branchResults).length;
  const timerColor =
    remainingSec < 300
      ? 'bg-rose-600 text-white'
      : remainingSec < 900
      ? 'bg-amber-500 text-white'
      : 'bg-[#4D3C82] text-white';

  if (loadingSetup) {
    return (
      <div className="min-h-[60vh] bg-[#F8F7FC] flex flex-col items-center justify-center p-8 text-[#4D3C82] gap-3" dir="rtl">
        <Loader2 className="w-8 h-8 animate-spin" />
        <p className="text-sm font-bold">جارٍ تجهيز محاكي الامتحان الوزاري...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F7FC] pb-20" dir="rtl">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => void handleBranchPhotoSelected(e.target.files?.[0])}
        />

        {/* Error Banner */}
        {errorMsg && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 flex items-center gap-2.5 text-xs sm:text-sm font-bold text-rose-900">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            {errorMsg}
          </div>
        )}

        {/* ==================== REPORT CARD (AFTER SUBMIT) ==================== */}
        {summary && (
          <div className="space-y-6">
            <div className="bg-gradient-to-bl from-[#4D3C82] to-[#30225A] rounded-3xl p-6 sm:p-8 text-white shadow-md space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#F0B775] text-[#2D2352] text-xs font-black">
                    <Trophy className="w-4 h-4" />
                    {summary.verdictAr}
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-black">
                    نتيجتك الوزارية: {summary.totalScore} / {summary.maxMarks} ({summary.percentage}%)
                  </h1>
                  <p className="text-xs sm:text-sm text-white/80">
                    الزمن المستغرق: {summary.elapsedMinutes} دقيقة
                    {summary.skippedQuestionNumber !== null
                      ? ` • سؤال الترك: س${summary.skippedQuestionNumber}`
                      : ''}
                    {` • الدرجة الوزارية المتوقعة المحدّثة: ${summary.updatedExpectedScore}/100`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSummary(null);
                    setActivePaper(null);
                  }}
                  className="px-5 py-2.5 rounded-2xl bg-white text-[#4D3C82] text-xs sm:text-sm font-black inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  إعادة امتحان جديد
                </button>
              </div>
              {summary.autoDroppedNoticeAr && (
                <div className="rounded-xl bg-white/15 border border-white/20 px-4 py-2.5 text-xs font-semibold">
                  {summary.autoDroppedNoticeAr}
                </div>
              )}
            </div>

            {/* Per-chapter breakdown */}
            {summary.perChapterBreakdown.length > 0 && (
              <div className="bg-white rounded-3xl border border-[#E7E3F3] p-5 sm:p-6 shadow-sm space-y-3">
                <h2 className="text-base font-black text-[#2D2352]">أداؤك حسب الفصول</h2>
                <div className="space-y-3">
                  {summary.perChapterBreakdown.map((ch) => (
                    <div key={ch.chapterId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold text-[#2D2352]">
                        <span>{ch.chapterTitle}</span>
                        <span>
                          {ch.earned}/{ch.max} ({ch.pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-[#EFEBF9] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            ch.pct >= 75
                              ? 'bg-emerald-500'
                              : ch.pct >= 50
                              ? 'bg-[#F0B775]'
                              : 'bg-rose-500'
                          }`}
                          style={{ width: `${ch.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recommended Rescue Skills + Mistake Journal */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {summary.recommendedRescueSkills.length > 0 && (
                <div className="bg-[#FEF5E8] border border-[#F0B775]/70 rounded-3xl p-5 space-y-3">
                  <h3 className="text-sm font-black text-[#945B1A] flex items-center gap-2">
                    <Wrench className="w-4 h-4" />
                    جسور الأساسيات المقترحة (3 دقائق لكل مهارة)
                  </h3>
                  <div className="space-y-2">
                    {summary.recommendedRescueSkills.map((sk) => (
                      <button
                        key={sk.skillId}
                        type="button"
                        onClick={() => setRescueContext({ skillId: sk.skillId })}
                        className="w-full p-3 rounded-xl bg-white border border-[#F0B775]/60 text-[#2D2352] hover:bg-[#FEF9F1] text-xs font-bold flex items-center justify-between"
                      >
                        <span>{sk.titleAr}</span>
                        <span className="text-[#945B1A]">افتح الإنقاذ ←</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E7E3F3] rounded-3xl p-5 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-[#2D2352] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#4D3C82]" />
                    تحديث سجل أخطائك الحيّ
                  </h3>
                  <p className="text-xs text-[#6B628A]">
                    تم تسجيل {summary.loggedMistakesCount} خطأ جديد للمراجعة المتباعدة وتحديث مؤشر الدرجة الوزارية.
                  </p>
                </div>
                <Link
                  to="/student/mistakes"
                  className="px-4 py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs font-bold text-center"
                >
                  انتقل لسجل أخطائي الحيّ
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SETUP SCREEN ==================== */}
        {!activePaper && !summary && (
          <div className="space-y-6">
            <div className="bg-white rounded-3xl border border-[#E7E3F3] p-6 sm:p-8 shadow-sm space-y-6">
              <div className="space-y-1.5">
                <h1 className="text-xl sm:text-2xl font-black text-[#2D2352] flex items-center gap-2.5">
                  <ClipboardCheck className="w-6 h-6 text-[#4D3C82]" />
                  محاكي الامتحان الوزاري العراقي (الرياضيات — السادس العلمي)
                </h1>
                <p className="text-xs sm:text-sm text-[#6B628A]">
                  هيكل وزاري حقيقي مع زر «ترك سؤال» و«ترك ضمني»، مؤقّت تنازلي، وتصحيح فوري لصورة الدفتر أو تقييم ذاتي بالخطوات.
                </p>
              </div>

              {/* Textbook */}
              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#2D2352] mb-2">الكتاب المنهجي</label>
                <select
                  value={textbookId}
                  onChange={(e) => setTextbookId(e.target.value)}
                  className="w-full h-11 rounded-xl border border-[#D8D2EB] bg-[#FAF9FE] px-3.5 text-sm font-semibold text-[#2D2352]"
                >
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mode Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    id: 'full_100' as const,
                    title: 'ورقة وزارية كاملة',
                    meta: '6 أسئلة • 100 درجة • 3 ساعات',
                    desc: 'تتضمّن ترك سؤال كامل + ترك ضمني في السؤال السادس.',
                  },
                  {
                    id: 'half_50' as const,
                    title: 'امتحان نصف وزاري',
                    meta: '3 أسئلة • 50 درجة • 75 دقيقة',
                    desc: 'تتضمّن س1 وس2 كاملين + ترك فرع ضمني في س3.',
                  },
                  {
                    id: 'chapter_50' as const,
                    title: 'امتحان وزاري لفصل محدد',
                    meta: '3 أسئلة • 50 درجة • 60 دقيقة',
                    desc: 'ركّز على فصل واحد قبل الانتقال للفصل التالي.',
                  },
                ].map((m) => {
                  const active = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMode(m.id)}
                      className={`p-4 rounded-2xl border text-right transition space-y-1.5 ${
                        active
                          ? 'bg-[#4D3C82] text-white border-[#4D3C82] shadow-sm'
                          : 'bg-[#FAF9FE] text-[#2D2352] border-[#E7E3F3] hover:border-[#8B85C9]'
                      }`}
                    >
                      <div className="text-sm font-black">{m.title}</div>
                      <div className={`text-[11px] font-bold ${active ? 'text-[#F0B775]' : 'text-[#4D3C82]'}`}>
                        {m.meta}
                      </div>
                      <div className={`text-[11px] ${active ? 'text-white/80' : 'text-[#6B628A]'}`}>
                        {m.desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              {mode === 'chapter_50' && chapters.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-[#2D2352] mb-1.5">اختر الفصل</label>
                  <select
                    value={chapterUnitId}
                    onChange={(e) => setChapterUnitId(e.target.value)}
                    className="w-full sm:w-80 h-10 rounded-xl border border-[#D8D2EB] bg-[#FAF9FE] px-3 text-sm font-semibold"
                  >
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 text-xs font-semibold text-[#4D3C82]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowAiFill}
                    onChange={(e) => setAllowAiFill(e.target.checked)}
                    className="accent-[#4D3C82] w-4 h-4"
                  />
                  إكمال الأفرع الناقصة بأسئلة محاكية مشتقة من المنهج عند الحاجة
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={strictMaskMarks}
                    onChange={(e) => setStrictMaskMarks(e.target.checked)}
                    className="accent-[#4D3C82] w-4 h-4"
                  />
                  وضع الامتحان الصارم (إخفاء درجة الفرع حتى التسليم النهائي)
                </label>
              </div>

              <button
                type="button"
                disabled={generating || !textbookId}
                onClick={() => void handleGenerate()}
                className="w-full py-3.5 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] text-white font-black text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                {generating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Award className="w-5 h-5 text-[#F0B775]" />}
                بدء الامتحان الوزاري الآن
              </button>
            </div>

            {/* Past Exams History Strip */}
            {historyData && historyData.history.length > 0 && (
              <div className="bg-white rounded-3xl border border-[#E7E3F3] p-5 sm:p-6 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-black text-[#2D2352]">سجل امتحاناتك الوزارية السابقة</h2>
                  <div className="flex gap-2 text-[11px] font-bold">
                    <span className="px-2.5 py-1 rounded-lg bg-[#EFEBF9] text-[#4D3C82]">
                      أفضل نتيجة: {historyData.bestScorePct}%
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#FEF5E8] text-[#945B1A]">
                      جسور منجزة: {historyData.repairedPrerequisitesCount}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {historyData.history.slice(0, 6).map((h) => (
                    <div
                      key={h.examId}
                      className="rounded-xl bg-[#FAF9FE] border border-[#E7E3F3] p-3 flex items-center justify-between"
                    >
                      <div className="text-xs">
                        <div className="font-bold text-[#2D2352]">
                          {h.totalScore}/{h.maxMarks} ({h.percentage}%)
                        </div>
                        <div className="text-[10px] text-[#6B628A]">{h.dateIso} • {h.verdictAr}</div>
                      </div>
                      <span className="text-[10px] font-bold text-[#4D3C82]">
                        {h.mode === 'full_100' ? 'كامل' : h.mode === 'chapter_50' ? 'فصل' : 'نصف'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== ACTIVE EXAM ROOM ==================== */}
        {activePaper && !summary && (
          <div className="space-y-5">
            {/* Sticky Exam Bar */}
            <div className="sticky top-2 z-30 bg-white/95 backdrop-blur border border-[#D8D2EB] rounded-2xl p-3 sm:p-4 shadow-md flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className={`px-3 py-1.5 rounded-xl font-mono text-sm font-black flex items-center gap-1.5 ${timerColor}`}>
                  <Clock className="w-4 h-4" />
                  {formatTimer(remainingSec)}
                </span>
                <span className="text-xs font-bold text-[#4D3C82]">
                  أفرع مُقيّمة: {answeredBranchCount}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activePaper.questions.map((q) => {
                  const isSkipped = skippedQuestionNumber === q.questionNumber;
                  const isActive = activeQuestionNum === q.questionNumber;
                  return (
                    <button
                      key={q.questionNumber}
                      type="button"
                      onClick={() => setActiveQuestionNum(q.questionNumber)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition ${
                        isActive
                          ? 'bg-[#4D3C82] text-white'
                          : isSkipped
                          ? 'bg-gray-200 text-gray-500 line-through'
                          : 'bg-[#F3F0FA] text-[#4D3C82]'
                      }`}
                    >
                      س{q.questionNumber}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={submittingExam}
                onClick={handleClickSubmitExam}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50"
              >
                {submittingExam ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                تسليم الدفتر الامتحاني
              </button>
            </div>

            {/* Authentic Iraqi Ministerial Paper Header */}
            <div className="bg-white rounded-3xl border-2 border-[#4D3C82]/25 p-5 text-center space-y-1.5 shadow-sm">
              <div className="text-xs font-bold text-[#6B628A]">جمهورية العراق — وزارة التربية</div>
              <h2 className="text-base sm:text-lg font-black text-[#2D2352]">
                محاكي الامتحان الوزاري لمادة الرياضيات (السادس العلمي)
              </h2>
              <div className="text-xs font-bold text-[#4D3C82]">
                {activePaper.instructionsAr.join(' • ')}
              </div>
              {activePaper.publishedCoverageNoticeAr && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FEF5E8] text-[#945B1A] text-[11px] font-semibold">
                  <BookOpen className="w-3.5 h-3.5" />
                  {activePaper.publishedCoverageNoticeAr}
                </div>
              )}
            </div>

            {/* Current Question Card */}
            {currentQuestion && (() => {
              const isQuestionSkipped = skippedQuestionNumber === currentQuestion.questionNumber;
              return (
                <div
                  className={`bg-white rounded-3xl border p-5 sm:p-6 shadow-sm space-y-5 transition ${
                    isQuestionSkipped ? 'border-gray-300 opacity-65' : 'border-[#E7E3F3]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0ECF8]">
                    <div>
                      <h3 className="text-base sm:text-lg font-black text-[#2D2352]">
                        {currentQuestion.questionLabelAr}
                      </h3>
                      <span className="text-xs font-bold text-[#6B628A]">
                        الدرجة الكاملة للسؤال: {currentQuestion.maxMarks} درجة
                      </span>
                    </div>

                    {activePaper.allowFullQuestionSkip && (
                      <button
                        type="button"
                        onClick={() =>
                          setSkippedQuestionNumber(
                            isQuestionSkipped ? null : currentQuestion.questionNumber
                          )
                        }
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                          isQuestionSkipped
                            ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                            : 'bg-[#FEF5E8] text-[#945B1A] border-[#F0B775]/70'
                        }`}
                      >
                        {isQuestionSkipped ? 'إلغاء الترك' : 'تحديد هذا السؤال كـ (سؤال ترك)'}
                      </button>
                    )}
                  </div>

                  {/* Branches */}
                  <div className="space-y-4">
                    {currentQuestion.branches.map((br) => {
                      const isBranchSkipped = skippedBranchIds.includes(br.branchId);
                      const result = branchResults[br.branchId];
                      const isGrading = gradingBranchId === br.branchId;
                      const steps = br.referenceSteps || [];
                      const ticks = selfCheckTicks[br.branchId] || [];

                      return (
                        <div
                          key={br.branchId}
                          className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                            isBranchSkipped || isQuestionSkipped
                              ? 'bg-gray-50 border-gray-200 opacity-65'
                              : 'bg-[#FAF9FE] border-[#E7E3F3]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                              <span className="px-2.5 py-1 rounded-lg bg-[#4D3C82] text-white">
                                فرع ({br.branchLetter}) • 10 درجات
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[10px] ${
                                  br.sourceOrigin === 'published_bank'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-sky-50 text-sky-700'
                                }`}
                              >
                                {br.sourceLabel}
                              </span>
                            </div>

                            {currentQuestion.hasInternalSkip && !isQuestionSkipped && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleSkipBranch(
                                    currentQuestion.questionNumber,
                                    br,
                                    currentQuestion.requiredBranchesCount
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg border border-[#F0B775] bg-[#FEF5E8] text-[#945B1A] text-[11px] font-bold"
                              >
                                {isBranchSkipped ? 'إلغاء الترك الضمني' : 'ترك هذا الفرع (ترك ضمني)'}
                              </button>
                            )}
                          </div>

                          <div className="text-sm sm:text-base font-semibold text-[#1E1A2E] bg-white rounded-xl border border-[#ECE8F6] p-4">
                            <MathMarkdown content={br.statement} />
                          </div>

                          {!isQuestionSkipped && !isBranchSkipped && (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isGrading}
                                onClick={() => {
                                  uploadTargetBranchRef.current = br;
                                  fileInputRef.current?.click();
                                }}
                                className="px-3.5 py-2 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {isGrading ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Camera className="w-3.5 h-3.5 text-[#F0B775]" />
                                )}
                                صوّر حلك من الدفتر (تصحيح وزاري فوري)
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelfCheckBranchId(
                                    selfCheckBranchId === br.branchId ? null : br.branchId
                                  )
                                }
                                className="px-3.5 py-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] text-xs font-bold"
                              >
                                تقييم ذاتي بالخطوات (بدون كاميرا)
                              </button>
                            </div>
                          )}

                          {/* Self-Check Checklist */}
                          {selfCheckBranchId === br.branchId && !isQuestionSkipped && !isBranchSkipped && (
                            <div className="rounded-xl bg-white border border-[#D8D2EB] p-4 space-y-2.5 text-xs">
                              <div className="font-bold text-[#4D3C82]">
                                ضع علامة صح أمام كل خطوة حللتها بشكل صحيح في دفترك:
                              </div>
                              {(steps.length > 0
                                ? steps
                                : [{ step_number: 1, title: 'الجواب النهائي', body: br.referenceFinalAnswer || 'تحقق من تطابق الحل', math_latex: '' }]
                              ).map((st, idx) => (
                                <label key={idx} className="flex items-start gap-2.5 cursor-pointer p-2 rounded-lg hover:bg-[#FAF9FE]">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(ticks[idx])}
                                    onChange={(e) => {
                                      const next = [...ticks];
                                      next[idx] = e.target.checked;
                                      setSelfCheckTicks((p) => ({ ...p, [br.branchId]: next }));
                                    }}
                                    className="mt-1 accent-[#4D3C82] w-4 h-4 shrink-0"
                                  />
                                  <div className="space-y-1 flex-1">
                                    <div className="font-bold text-[#2D2352]">{st.title}</div>
                                    <MathMarkdown content={st.body} />
                                    {st.math_latex && (
                                      <MathMarkdown
                                        content={`$$${st.math_latex.replace(/^\$\$|\$\$$/g, '')}$$`}
                                      />
                                    )}
                                  </div>
                                </label>
                              ))}
                              <button
                                type="button"
                                onClick={() => saveSelfCheck(br)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                              >
                                اعتماد درجة التقييم الذاتي
                              </button>
                            </div>
                          )}

                          {/* Graded result badge */}
                          {result && (
                            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 space-y-1">
                              <div className="font-black flex items-center justify-between">
                                <span>
                                  {strictMaskMarks
                                    ? 'تم استلام وحفظ حلك لهذا الفرع ✓ (الدرجة محفوظة حتى التسليم)'
                                    : `درجة الفرع: ${result.awardedMarks} / 10`}
                                </span>
                                <span className="text-[10px]">
                                  {result.gradingMethod === 'paper_photo' ? 'تصحيح صورة الدفتر' : 'تقييم ذاتي'}
                                </span>
                              </div>
                              {!strictMaskMarks && result.rubricNotesAr.length > 0 && (
                                <div className="text-[11px]">{result.rubricNotesAr.join(' • ')}</div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* Pre-Submit Skip Guard Modal */}
        {showSkipGuard && activePaper && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-2 text-[#945B1A] font-black text-base">
                <ShieldAlert className="w-5 h-5" />
                لم تحدّد سؤال الترك بعد!
              </div>
              <p className="text-xs sm:text-sm text-[#6B628A] leading-relaxed">
                في الورقة الوزارية الكاملة يجب الإجابة عن 5 أسئلة فقط. اختر السؤال الذي تود تركه الآن، أو سيُترك السؤال السادس تلقائياً حسب تعليمات اللجنة الوزارية:
              </p>
              <div className="grid grid-cols-3 gap-2">
                {activePaper.questions.map((q) => (
                  <button
                    key={q.questionNumber}
                    type="button"
                    onClick={() => void performFinalSubmit(q.questionNumber)}
                    className="py-2.5 rounded-xl bg-[#F3F0FA] hover:bg-[#4D3C82] hover:text-white text-[#4D3C82] text-xs font-bold transition"
                  >
                    ترك س{q.questionNumber}
                  </button>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSkipGuard(false)}
                  className="px-4 py-2 rounded-xl border border-[#D8D2EB] text-xs font-bold"
                >
                  العودة للامتحان
                </button>
                <button
                  type="button"
                  onClick={() => void performFinalSubmit(null)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  تسليم (ترك س6 تلقائياً)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Prerequisite Rescue Modal */}
        <PrerequisiteRescueModal
          open={Boolean(rescueContext)}
          onClose={() => setRescueContext(null)}
          context={rescueContext}
        />
      </div>
    </div>
  );
}
export default MinisterialExamPage;
