import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  FileCheck2,
  Flame,
  GraduationCap,
  HardDrive,
  HeartHandshake,
  HelpCircle,
  Loader2,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Wrench,
  Zap,
} from 'lucide-react';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { MistakeJournalPanel } from '../../components/student/MistakeJournalPanel';
import { OfflineLibraryModal } from '../../components/student/OfflineLibraryModal';
import { useFocusMode } from '../../context/FocusModeContext';
import { fetchMinisterialExamHistory } from '../../services/rescueAndExamService';
import {
  fetchStudyOsDiagnostic,
  fetchStudyOsState,
  readStudyOsCache,
  replanStudyOsMission,
  StudyOsApiError,
  submitStudyOsDiagnostic,
  submitStudyOsOnboarding,
  toggleStudyOsTaskComplete,
} from '../../services/studyOsService';
import type {
  DailyMinutesOption,
  DailyMissionTaskKind,
  DiagnosticQuestionItem,
  DiagnosticSubmitAnswer,
  StudentTrack,
  StudyOsStateResponse,
} from '../../../shared/studyOsTypes';

const TRACK_OPTIONS: Array<{ id: StudentTrack; title: string; desc: string }> = [
  { id: 'regular', title: 'طالب منتظم', desc: 'متابعة متدرّجة مع المنهج المدرسي' },
  { id: 'external', title: 'طالب خارجي / دراسة مستقلة', desc: 'خطة واضحة من الصفر بدون تعقيد' },
  { id: 'revision', title: 'مراجعة نهائية', desc: 'تركيز مكثّف على الوزاريات عالية الوزن' },
];

const MINUTE_OPTIONS: DailyMinutesOption[] = [30, 45, 60, 90, 120];

function defaultExamDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 120);
  return d.toISOString().slice(0, 10);
}

function taskKindStyle(kind: DailyMissionTaskKind): { bg: string; text: string } {
  if (kind === 'flashcard_review') return { bg: 'bg-sky-50 border-sky-200', text: 'text-sky-800' };
  if (kind === 'weakness_rescue') return { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800' };
  if (kind === 'guided_practice') return { bg: 'bg-[#EFEBF9] border-[#D8D0EF]', text: 'text-[#4D3C82]' };
  return { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800' };
}

function ExpectedScoreGauge({ score, confidence }: { score: number; confidence: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;
  const strokeColor =
    clamped >= 80 ? '#10B981' : clamped >= 55 ? '#F0B775' : '#8B85C9';

  return (
    <div className="relative flex items-center justify-center w-36 h-36 shrink-0">
      <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="12"
        />
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-3xl font-black text-white leading-none">{clamped}</span>
        <span className="text-[11px] font-semibold text-white/75 mt-1">من 100</span>
        <span className="text-[10px] font-bold text-[#F0B775] mt-1">{confidence}</span>
      </div>
    </div>
  );
}

export function StudyOsDashboard() {
  const [state, setState] = useState<StudyOsStateResponse | null>(() => readStudyOsCache());
  const [loading, setLoading] = useState(!readStudyOsCache());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Onboarding wizard state
  const [wizardStep, setWizardStep] = useState<'setup' | 'diagnostic' | 'none'>('none');
  const [selectedBookId, setSelectedBookId] = useState('');
  const [track, setTrack] = useState<StudentTrack>('regular');
  const [dailyMinutes, setDailyMinutes] = useState<DailyMinutesOption>(45);
  const [examDateIso, setExamDateIso] = useState(defaultExamDate);
  const [savingOnboarding, setSavingOnboarding] = useState(false);

  // Diagnostic state
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagEmptyReason, setDiagEmptyReason] = useState<string | null>(null);
  const [diagQuestions, setDiagQuestions] = useState<DiagnosticQuestionItem[]>([]);
  const [diagIndex, setDiagIndex] = useState(0);
  const [diagAnswers, setDiagAnswers] = useState<Record<string, DiagnosticSubmitAnswer>>({});
  const [diagSubmitting, setDiagSubmitting] = useState(false);
  const [diagSourceMode, setDiagSourceMode] = useState<string | null>(null);
  const [diagResultSummary, setDiagResultSummary] = useState<{
    scorePct: number;
    correctCount: number;
    totalCount: number;
  } | null>(null);

  // Action states
  const [activeView, setActiveView] = useState<'mission' | 'mistakes'>('mission');
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [replanning, setReplanning] = useState(false);
  const { focusStats } = useFocusMode();
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showOfflineLibrary, setShowOfflineLibrary] = useState(false);
  const [simCounters, setSimCounters] = useState<{
    completedExamsCount: number;
    bestScorePct: number;
    repairedPrerequisitesCount: number;
  } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4200);
  };

  const loadState = async () => {
    setLoading((prev) => prev || !state);
    setErrorMsg(null);
    try {
      const next = await fetchStudyOsState();
      setState(next);
      if (next.profile) {
        setSelectedBookId(next.profile.textbookId);
        setTrack(next.profile.studentTrack);
        setDailyMinutes(next.profile.dailyMinutes);
        setExamDateIso(next.profile.examDateIso);
        setWizardStep('none');
      } else {
        setSelectedBookId(next.availableTextbooks[0]?.id || '');
        setWizardStep('setup');
      }
    } catch (err: any) {
      const msg =
        err instanceof StudyOsApiError
          ? `${err.message}${err.code ? ` (${err.code})` : ''}`
          : err?.message || 'تعذر تحميل خطتك الدراسية حالياً.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
    fetchMinisterialExamHistory()
      .then((res) => {
        setSimCounters({
          completedExamsCount: res.completedExamsCount,
          bestScorePct: res.bestScorePct,
          repairedPrerequisitesCount: res.repairedPrerequisitesCount,
        });
      })
      .catch(() => {
        // non-blocking summary counters
      });
  }, []);

  const startDiagnosticFlow = async (bookId: string) => {
    setWizardStep('diagnostic');
    setDiagLoading(true);
    setDiagEmptyReason(null);
    setDiagQuestions([]);
    setDiagIndex(0);
    setDiagAnswers({});
    setDiagResultSummary(null);
    setErrorMsg(null);
    try {
      const res = await fetchStudyOsDiagnostic(bookId);
      setDiagQuestions(res.questions || []);
      setDiagSourceMode(res.sourceMode || null);
      setDiagEmptyReason(res.emptyReasonAr || null);
    } catch (err: any) {
      const msg =
        err instanceof StudyOsApiError
          ? `${err.message}${err.code ? ` (${err.code})` : ''}`
          : err?.message || 'تعذر تحميل الاختبار التشخيصي.';
      setErrorMsg(msg);
    } finally {
      setDiagLoading(false);
    }
  };

  const handleOnboardingSubmit = async (e: React.FormEvent, startDiag: boolean) => {
    e.preventDefault();
    if (!selectedBookId) {
      showToast('err', 'يرجى اختيار الكتاب المنهجي أولاً.');
      return;
    }
    setSavingOnboarding(true);
    setErrorMsg(null);
    try {
      const updated = await submitStudyOsOnboarding({
        textbookId: selectedBookId,
        studentTrack: track,
        dailyMinutes,
        examDateIso,
      });
      setState(updated);
      if (startDiag) {
        await startDiagnosticFlow(selectedBookId);
      } else {
        setWizardStep('none');
        showToast('ok', 'تم إعداد خطتك اليومية بنجاح — يمكنك بدء الاختبار التشخيصي في أي وقت.');
      }
    } catch (err: any) {
      const msg =
        err instanceof StudyOsApiError
          ? `${err.message}${err.code ? ` (${err.code})` : ''}`
          : err?.message || 'تعذر حفظ الإعدادات.';
      setErrorMsg(msg);
      showToast('err', msg);
    } finally {
      setSavingOnboarding(false);
    }
  };

  const currentQuestion = diagQuestions[diagIndex] || null;
  const currentAnswer = currentQuestion ? diagAnswers[currentQuestion.exerciseId] : undefined;

  const selectDiagnosticOption = (q: DiagnosticQuestionItem, optIdx: number | null, unknown = false) => {
    setDiagAnswers((prev) => ({
      ...prev,
      [q.exerciseId]: {
        exerciseId: q.exerciseId,
        unitId: q.unitId,
        chapterId: q.chapterId,
        selectedOptionIndex: unknown ? null : optIdx,
        selfAssessed: unknown ? 'unknown' : 'known',
      },
    }));
  };

  const handleDiagnosticSubmit = async () => {
    if (!selectedBookId && !state?.profile?.textbookId) return;
    const bookId = selectedBookId || state!.profile!.textbookId;
    const payloadAnswers: DiagnosticSubmitAnswer[] = diagQuestions.map(
      (q) =>
        diagAnswers[q.exerciseId] || {
          exerciseId: q.exerciseId,
          unitId: q.unitId,
          chapterId: q.chapterId,
          selectedOptionIndex: null,
          selfAssessed: 'unknown',
        }
    );

    setDiagSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await submitStudyOsDiagnostic({
        textbookId: bookId,
        answers: payloadAnswers,
      });
      setState(res.state);
      setDiagResultSummary({
        scorePct: res.scorePct,
        correctCount: res.correctCount,
        totalCount: res.totalCount,
      });
      setWizardStep('none');
      showToast('ok', `تم تحليل مستواك (${res.correctCount}/${res.totalCount}) وتحديث خطة اليوم!`);
    } catch (err: any) {
      const msg =
        err instanceof StudyOsApiError
          ? `${err.message}${err.code ? ` (${err.code})` : ''}`
          : err?.message || 'تعذر تصحيح الاختبار التشخيصي.';
      setErrorMsg(msg);
      showToast('err', msg);
    } finally {
      setDiagSubmitting(false);
    }
  };

  const handleToggleTask = async (taskId: string) => {
    setBusyTaskId(taskId);
    try {
      const updated = await toggleStudyOsTaskComplete(taskId);
      setState(updated);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر تحديث حالة المهمة.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleQuickReplan = async (minutes: DailyMinutesOption) => {
    setReplanning(true);
    try {
      const updated = await replanStudyOsMission({ dailyMinutes: minutes });
      setState(updated);
      setDailyMinutes(minutes);
      setShowSettingsModal(false);
      showToast('ok', `تم إعادة توزيع خطتك اليومية لتناسب ${minutes} دقيقة بهدوء.`);
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر إعادة توزيع الخطة.');
    } finally {
      setReplanning(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setReplanning(true);
    try {
      const updated = await replanStudyOsMission({
        dailyMinutes,
        examDateIso,
        studentTrack: track,
      });
      setState(updated);
      setShowSettingsModal(false);
      showToast('ok', 'تم تحديث إعداداتك وإعادة توليد مهمة اليوم.');
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر حفظ الإعدادات.');
    } finally {
      setReplanning(false);
    }
  };

  const activeBookTitle = useMemo(() => {
    if (!state?.profile?.textbookId) return '';
    return (
      state.availableTextbooks.find((b) => b.id === state.profile!.textbookId)?.title ||
      'الكتاب المنهجي'
    );
  }, [state]);

  if (loading) {
    return (
      <div className="min-h-[60vh] bg-[#F8F7FC] flex flex-col items-center justify-center p-8 text-[#4D3C82] gap-3" dir="rtl">
        <Loader2 className="w-8 h-8 animate-spin" />
        <p className="text-sm font-bold">جارٍ تجهيز نظام التشغيل الدراسي وخطتك اليومية...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F7FC] pb-16" dir="rtl">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Top Toast */}
        {toast && (
          <div
            className={`fixed top-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl shadow-lg text-sm font-bold flex items-center gap-2 ${
              toast.type === 'ok' ? 'bg-[#4D3C82] text-white' : 'bg-rose-600 text-white'
            }`}
          >
            {toast.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            {toast.text}
          </div>
        )}

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[#4D3C82]">
              <Sparkles className="w-5 h-5 text-[#F0B775]" />
              <h1 className="text-xl sm:text-2xl font-black text-[#2D2352]">
                {wizardStep === 'setup'
                  ? 'ابدأ خطتك الذكية في دقيقة'
                  : wizardStep === 'diagnostic'
                  ? 'الاختبار التشخيصي السريع'
                  : 'مهمتك اليوم'}
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[#6B628A] mt-1">
              {activeBookTitle
                ? `${activeBookTitle} — خطة مرنة تتكيّف تلقائياً مع مستواك ووقتك بدون تراكم.`
                : 'نظام التشغيل الدراسي لتحديد مستواك الحقيقي ورفع درجتك الوزارية خطوة بخطوة.'}
            </p>
          </div>

          {wizardStep === 'none' && state?.profile && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowOfflineLibrary(true)}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA] text-xs font-bold flex items-center gap-1.5 transition"
              >
                <HardDrive className="w-4 h-4" />
                مكتبتي الأوفلاين
              </button>
              <button
                type="button"
                onClick={() => void startDiagnosticFlow(state.profile!.textbookId)}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA] text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Target className="w-4 h-4" />
                إعادة التشخيص
              </button>
              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA] text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Settings2 className="w-4 h-4" />
                تعديل الخطة
              </button>
            </div>
          )}
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start justify-between gap-3 text-rose-900">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
              <div className="text-xs sm:text-sm font-semibold">{errorMsg}</div>
            </div>
            <button
              type="button"
              onClick={() => void loadState()}
              className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-100 shrink-0"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* ==================== STEP 1: ONBOARDING WIZARD ==================== */}
        {wizardStep === 'setup' && (
          <div className="bg-white rounded-3xl border border-[#E7E3F3] shadow-sm p-6 sm:p-8 max-w-3xl mx-auto">
            {!state?.availableTextbooks?.length ? (
              <div className="text-center py-10 space-y-3">
                <BookOpen className="w-10 h-10 text-[#8B85C9] mx-auto" />
                <h2 className="text-lg font-bold text-[#2D2352]">لا توجد كتب منهجية منشورة بعد</h2>
                <p className="text-sm text-[#6B628A] max-w-md mx-auto">
                  بمجرد نشر أول كتاب وفصل من لوحة الإدارة، ستظهر لك هنا خطتك اليومية والاختبار التشخيصي تلقائياً.
                </p>
                <Link
                  to="/curriculum"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-bold hover:bg-[#3F306E]"
                >
                  تصفّح مكتبة المناهج
                </Link>
              </div>
            ) : (
              <form onSubmit={(e) => void handleOnboardingSubmit(e, true)} className="space-y-6">
                <div className="flex items-center gap-2 text-xs font-bold text-[#4D3C82] bg-[#F3F0FA] px-3.5 py-2 rounded-xl w-fit">
                  <GraduationCap className="w-4 h-4" />
                  الخطوة 1 من 2 — ضبط خطتك الدراسية
                </div>

                {/* Textbook selector */}
                <div>
                  <label className="block text-sm font-bold text-[#2D2352] mb-2">الكتاب المنهجي</label>
                  <select
                    value={selectedBookId}
                    onChange={(e) => setSelectedBookId(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#D8D2EB] bg-[#FAF9FE] px-3.5 text-sm font-semibold text-[#2D2352] focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                  >
                    {state.availableTextbooks.map((book) => (
                      <option key={book.id} value={book.id}>
                        {book.title}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Track */}
                <div>
                  <label className="block text-sm font-bold text-[#2D2352] mb-2">نوع مسارك الدراسي</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {TRACK_OPTIONS.map((opt) => {
                      const active = track === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTrack(opt.id)}
                          className={`p-3.5 rounded-2xl border text-right transition ${
                            active
                              ? 'bg-[#4D3C82] text-white border-[#4D3C82] shadow-sm'
                              : 'bg-[#FAF9FE] text-[#2D2352] border-[#E7E3F3] hover:border-[#8B85C9]'
                          }`}
                        >
                          <div className="text-sm font-bold">{opt.title}</div>
                          <div className={`text-[11px] mt-1 ${active ? 'text-white/80' : 'text-[#6B628A]'}`}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Daily minutes */}
                <div>
                  <label className="block text-sm font-bold text-[#2D2352] mb-2">
                    وقتك اليومي المريح للمذاكرة
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {MINUTE_OPTIONS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDailyMinutes(m)}
                        className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition ${
                          dailyMinutes === m
                            ? 'bg-[#F0B775] text-[#2D2352] border-[#E5A457] shadow-sm'
                            : 'bg-white text-[#4D3C82] border-[#D8D2EB] hover:bg-[#F3F0FA]'
                        }`}
                      >
                        {m} دقيقة
                      </button>
                    ))}
                  </div>
                </div>

                {/* Exam date */}
                <div>
                  <label className="block text-sm font-bold text-[#2D2352] mb-2">
                    تاريخ الامتحان الوزاري المستهدف
                  </label>
                  <input
                    type="date"
                    required
                    value={examDateIso}
                    onChange={(e) => setExamDateIso(e.target.value)}
                    className="w-full sm:w-64 h-11 rounded-xl border border-[#D8D2EB] bg-[#FAF9FE] px-3.5 text-sm font-semibold text-[#2D2352]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#F0ECF8]">
                  <button
                    type="submit"
                    disabled={savingOnboarding}
                    className="flex-1 min-w-[220px] py-3 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    {savingOnboarding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
                    ابدأ الاختبار التشخيصي السريع (10 دقائق)
                  </button>
                  <button
                    type="button"
                    disabled={savingOnboarding}
                    onClick={(e) => void handleOnboardingSubmit(e, false)}
                    className="px-4 py-3 rounded-2xl bg-[#F3F0FA] hover:bg-[#E7E1F6] text-[#4D3C82] font-bold text-xs sm:text-sm transition"
                  >
                    تخطّي والبدء من الدرس الأول
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ==================== STEP 2: DIAGNOSTIC ASSESSMENT ==================== */}
        {wizardStep === 'diagnostic' && (
          <div className="bg-white rounded-3xl border border-[#E7E3F3] shadow-sm p-6 sm:p-8 max-w-3xl mx-auto space-y-5">
            {diagLoading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#4D3C82]">
                <Loader2 className="w-8 h-8 animate-spin" />
                <p className="text-sm font-bold">جارٍ اختيار أسئلة حقيقية من المنهج المنشور لقياس مستواك بدقة...</p>
              </div>
            ) : diagQuestions.length === 0 ? (
              <div className="py-12 text-center space-y-4">
                <BookOpen className="w-10 h-10 text-[#8B85C9] mx-auto" />
                <h2 className="text-lg font-bold text-[#2D2352]">لا توجد تمارين جاهزة للاختبار التشخيصي حالياً</h2>
                <p className="text-sm text-[#6B628A] max-w-md mx-auto">
                  {diagEmptyReason || 'يمكنك البدء مباشرة من خطتك اليومية ومراجعة الفصول المنشورة.'}
                </p>
                <button
                  type="button"
                  onClick={() => setWizardStep('none')}
                  className="px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-bold"
                >
                  الانتقال إلى مهمتك اليوم
                </button>
              </div>
            ) : currentQuestion ? (
              <>
                {/* Progress */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#4D3C82] bg-[#F3F0FA] px-3 py-1.5 rounded-xl">
                    سؤال {diagIndex + 1} من {diagQuestions.length}
                  </span>
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-[#6B628A]">
                    {currentQuestion.isMinisterial && (
                      <span className="px-2.5 py-1 rounded-lg bg-[#FEF5E8] text-[#945B1A] border border-[#F0B775]/50 font-bold">
                        وزاري
                      </span>
                    )}
                    <span>{currentQuestion.chapterTitle}</span>
                  </div>
                </div>
                <div className="w-full h-2 bg-[#EFEBF9] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#4D3C82] rounded-full transition-all duration-300"
                    style={{ width: `${((diagIndex + 1) / diagQuestions.length) * 100}%` }}
                  />
                </div>

                {/* Statement */}
                <div className="bg-[#FAF9FE] border border-[#E7E3F3] rounded-2xl p-5 text-sm sm:text-base text-[#2D2352] leading-relaxed">
                  <MathMarkdown content={currentQuestion.statement} />
                </div>

                {/* Options */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentQuestion.options.map((opt, idx) => {
                    const selected =
                      currentAnswer?.selfAssessed !== 'unknown' &&
                      currentAnswer?.selectedOptionIndex === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => selectDiagnosticOption(currentQuestion, idx, false)}
                        className={`p-4 rounded-2xl border text-right transition flex items-start gap-3 ${
                          selected
                            ? 'bg-[#4D3C82] text-white border-[#4D3C82] shadow-sm'
                            : 'bg-white text-[#2D2352] border-[#D8D2EB] hover:border-[#8B85C9] hover:bg-[#FAF9FE]'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
                            selected ? 'bg-white/20 text-white' : 'bg-[#F3F0FA] text-[#4D3C82]'
                          }`}
                        >
                          {['أ', 'ب', 'ج', 'د'][idx] || idx + 1}
                        </span>
                        <div className={`text-sm flex-1 ${selected ? 'text-white [&_span]:text-white' : ''}`}>
                          <MathMarkdown content={opt} />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Honest skip button */}
                <button
                  type="button"
                  onClick={() => selectDiagnosticOption(currentQuestion, null, true)}
                  className={`w-full py-2.5 px-4 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition ${
                    currentAnswer?.selfAssessed === 'unknown'
                      ? 'bg-[#FEF5E8] border-[#F0B775] text-[#945B1A]'
                      : 'bg-white border-dashed border-[#D8D2EB] text-[#6B628A] hover:bg-[#FAF9FE]'
                  }`}
                >
                  <HelpCircle className="w-4 h-4" />
                  لا أعرف الإجابة (تخطّي بصراحة — لن يؤثر على راحتك بل يجعل خطتك أدق!)
                </button>

                {/* Navigation */}
                <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#F0ECF8]">
                  <button
                    type="button"
                    onClick={() => setDiagIndex((i) => Math.max(0, i - 1))}
                    disabled={diagIndex === 0}
                    className="px-4 py-2.5 rounded-xl border border-[#D8D2EB] text-xs font-bold text-[#4D3C82] disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setWizardStep('none')}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-[#6B628A] hover:text-[#4D3C82]"
                    >
                      تخطّي الاختبار
                    </button>
                    {diagIndex < diagQuestions.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setDiagIndex((i) => i + 1)}
                        className="px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs sm:text-sm font-bold hover:bg-[#3F306E]"
                      >
                        التالي
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={diagSubmitting}
                        onClick={() => void handleDiagnosticSubmit()}
                        className="px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs sm:text-sm font-bold hover:bg-[#3F306E] flex items-center gap-2 disabled:opacity-50"
                      >
                        {diagSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        إنهاء التحليل وإعداد خطتي
                      </button>
                    )}
                  </div>
                </div>
                {diagSourceMode === 'deterministic' && (
                  <p className="text-[11px] text-center text-[#807A99]">
                    تم توليد الخيارات المشتتة رياضياً بشكل فوري لضمان عدم توقف الاختبار.
                  </p>
                )}
              </>
            ) : null}
          </div>
        )}

        {/* ==================== ACTIVE STUDENT FOCUS VIEW ==================== */}
        {wizardStep === 'none' && state?.profile && (
          <div className="space-y-6">
            {/* Compact Tab Bar: Today's Mission | Live Mistake Journal */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveView('mission')}
                className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 transition ${
                  activeView === 'mission'
                    ? 'bg-[#4D3C82] text-white shadow-sm'
                    : 'bg-white text-[#4D3C82] border border-[#D8D2EB] hover:bg-[#F3F0FA]'
                }`}
              >
                <Zap className="w-4 h-4 text-[#F0B775]" />
                مهمتك اليوم
              </button>
              <button
                type="button"
                onClick={() => setActiveView('mistakes')}
                className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 transition ${
                  activeView === 'mistakes'
                    ? 'bg-[#4D3C82] text-white shadow-sm'
                    : 'bg-white text-[#4D3C82] border border-[#D8D2EB] hover:bg-[#F3F0FA]'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                سجل أخطائي الحيّ
              </button>
            </div>

            {activeView === 'mistakes' ? (
              <MistakeJournalPanel />
            ) : (
              <>
            {/* Silent Catch-up Banner (Zero guilt) */}
            {state.rescheduleNotice?.triggered && (
              <div className="bg-gradient-to-l from-[#FEF5E8] to-white border border-[#F0B775]/70 rounded-2xl p-4 sm:p-5 flex items-start gap-3 shadow-sm">
                <div className="w-10 h-10 rounded-xl bg-[#F0B775]/25 text-[#945B1A] flex items-center justify-center shrink-0">
                  <HeartHandshake className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-[#2D2352]">أهلاً بعودتك — خطتك جاهزة بهدوء</h2>
                  <p className="text-xs sm:text-sm text-[#5B4D70] leading-relaxed">
                    {state.rescheduleNotice.messageAr}
                  </p>
                </div>
              </div>
            )}

            {/* Diagnostic completion celebration */}
            {diagResultSummary && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span className="text-xs sm:text-sm font-bold">
                    اكتمل التشخيص: أجبت بشكل صحيح على {diagResultSummary.correctCount} من {diagResultSummary.totalCount} ({diagResultSummary.scorePct}%) — بنينا لك مهمة اليوم على نقاط ضعفك الحقيقية.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDiagResultSummary(null)}
                  className="text-xs font-bold text-emerald-700 hover:underline"
                >
                  إغلاق
                </button>
              </div>
            )}

            {/* Hero Card — Expected Ministerial Score + Weak Points */}
            <div className="bg-gradient-to-bl from-[#4D3C82] via-[#453578] to-[#32245E] rounded-3xl p-6 sm:p-8 text-white shadow-md space-y-6">
              <div className="flex flex-col md:flex-row items-center justify-between gap-6">
                <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-right">
                  <ExpectedScoreGauge
                    score={state.scoreBreakdown.expectedScore}
                    confidence={state.scoreBreakdown.confidenceLabelAr}
                  />
                  <div className="space-y-2">
                    <h2 className="text-lg sm:text-xl font-black">مؤشّر الدرجة الوزارية المتوقعة</h2>
                    <p className="text-xs sm:text-sm text-white/80 max-w-md leading-relaxed">
                      {state.scoreBreakdown.answeredCount === 0
                        ? 'أكمل الاختبار التشخيصي أو حل أول تمرين ليبدأ حساب درجتك المتوقعة من واقع إجاباتك الحقيقية.'
                        : `محسوبة بدقة من ${state.scoreBreakdown.answeredCount} إجابة مقيّمة، بتغطية ${state.scoreBreakdown.syllabusCoveragePct}% من المنهج وجاهزية وزارية ${state.scoreBreakdown.ministerialReadinessPct}%.`}
                    </p>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                      {state.daysUntilExam !== null && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/15 text-xs font-bold">
                          <Calendar className="w-3.5 h-3.5 text-[#F0B775]" />
                          باقي {state.daysUntilExam} يوماً للوزاري
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/15 text-xs font-bold">
                        <Flame className="w-3.5 h-3.5 text-[#F0B775]" />
                        سلسلة {state.profile.streakDays || 1} أيام
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/15 text-xs font-bold">
                        <Clock className="w-3.5 h-3.5 text-[#F0B775]" />
                        خطتك: {state.profile.dailyMinutes} د/يوم
                      </span>
                      {focusStats && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/15 text-xs font-bold">
                          <Timer className="w-3.5 h-3.5 text-[#F0B775]" />
                          تركيز اليوم: {focusStats.todayFocusMinutes} د ({focusStats.completedSessions} جلسة)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {!state.profile.diagnosticCompletedAt && state.hasPublishedContent && (
                  <button
                    type="button"
                    onClick={() => void startDiagnosticFlow(state.profile!.textbookId)}
                    className="px-5 py-3 rounded-2xl bg-[#F0B775] hover:bg-[#E5A457] text-[#2D2352] font-black text-xs sm:text-sm flex items-center gap-2 shrink-0 shadow-sm transition"
                  >
                    <Target className="w-4 h-4" />
                    حدّد مستواك الآن (10 دقائق)
                  </button>
                )}
              </div>

              {/* Top 3 Weak-Point Closure Cards */}
              {state.scoreBreakdown.topWeakPoints.length > 0 && (
                <div className="pt-5 border-t border-white/15 space-y-3">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#F0B775]">
                    <TrendingUp className="w-4 h-4" />
                    أغلق هذه الـ {state.scoreBreakdown.topWeakPoints.length} نقاط ضعف لترفع درجتك فوراً
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {state.scoreBreakdown.topWeakPoints.map((wp) => (
                      <div
                        key={wp.unitId}
                        className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[#F0B775] text-[#2D2352]">
                              +{wp.potentialScoreGain} درجة متوقعة
                            </span>
                            <span className="text-[11px] font-semibold text-white/75">
                              إتقانك: {wp.currentMasteryPct}%
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-white line-clamp-1">{wp.lessonTitle}</h3>
                          <p className="text-[11px] text-white/75 line-clamp-2">{wp.reasonAr}</p>
                        </div>
                        <Link
                          to={wp.targetRoute}
                          className="w-full py-2 rounded-xl bg-white text-[#4D3C82] hover:bg-[#F3F0FA] text-xs font-black flex items-center justify-center gap-1.5 transition"
                        >
                          ابدأ العلاج الآن
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Compact Ministerial Exam Simulator & Rescue Counters Card */}
            <div className="bg-white rounded-3xl border border-[#E7E3F3] p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-[#EFEBF9] text-[#4D3C82] flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-black text-[#2D2352]">
                    جرّب محاكي الورقة الوزارية الكاملة (6 أسئلة / 100 درجة)
                  </h3>
                  <p className="text-xs text-[#6B628A]">
                    يتضمن ترك سؤال كامل، ترك فرع ضمني، مؤقّت حقيقي، وتصحيح صورة الدفتر أو التقييم الذاتي المُرشد.
                  </p>
                  {simCounters && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-bold">
                      <span className="px-2.5 py-1 rounded-lg bg-[#F3F0FA] text-[#4D3C82] inline-flex items-center gap-1">
                        <FileCheck2 className="w-3.5 h-3.5" />
                        امتحانات مكتملة: {simCounters.completedExamsCount}
                        {simCounters.completedExamsCount > 0 ? ` (الأعلى: ${simCounters.bestScorePct}%)` : ''}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#FEF5E8] text-[#8A5012] inline-flex items-center gap-1">
                        <Wrench className="w-3.5 h-3.5" />
                        أساسيات مُرمّمة: {simCounters.repairedPrerequisitesCount}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <Link
                to="/student/ministerial-exam"
                className="px-5 py-3 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs sm:text-sm font-black flex items-center justify-center gap-2 shrink-0 transition shadow-sm"
              >
                <span>افتح المحاكي الوزاري</span>
                <ArrowLeft className="w-4 h-4" />
              </Link>
            </div>

            {/* Main Grid: Today's Mission + Chapter Readiness Map */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Today's Mission */}
              <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E7E3F3] p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0ECF8]">
                  <div>
                    <h2 className="text-base sm:text-lg font-black text-[#2D2352] flex items-center gap-2">
                      <Zap className="w-5 h-5 text-[#F0B775]" />
                      مهمتك اليوم
                    </h2>
                    <p className="text-xs text-[#6B628A] mt-0.5">
                      أنجزت {state.dailyMission.completedCount} من {state.dailyMission.totalCount} مهام • الإجمالي {state.dailyMission.totalMinutes} دقيقة
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={replanning}
                    onClick={() => void handleQuickReplan(30)}
                    className="px-3 py-1.5 rounded-xl bg-[#FEF5E8] hover:bg-[#FDE9CB] border border-[#F0B775]/60 text-[#945B1A] text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    {replanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Clock className="w-3.5 h-3.5" />}
                    وقتي مضغوط اليوم؟ (30 دقيقة)
                  </button>
                </div>

                {state.dailyMission.tasks.length === 0 ? (
                  <div className="py-10 text-center space-y-2 text-sm text-[#6B628A]">
                    <BookOpen className="w-8 h-8 mx-auto text-[#8B85C9]" />
                    <p className="font-bold text-[#2D2352]">لا توجد دروس منشورة في هذا الكتاب بعد</p>
                    <p className="text-xs">ستُبنى مهامك اليومية تلقائياً فور نشر الدروس.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {state.dailyMission.tasks.map((task) => {
                      const style = taskKindStyle(task.kind);
                      const isBusy = busyTaskId === task.id;
                      return (
                        <div
                          key={task.id}
                          className={`rounded-2xl border p-4 transition ${
                            task.completed
                              ? 'bg-[#FAF9FE] border-[#E7E3F3] opacity-75'
                              : 'bg-white border-[#E7E3F3] hover:border-[#8B85C9]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 flex-1 min-w-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleTask(task.id)}
                                className="mt-0.5 text-[#4D3C82] hover:text-[#3F306E] shrink-0"
                                title={task.completed ? 'إلغاء الإنجاز' : 'تم الإنجاز'}
                              >
                                {isBusy ? (
                                  <Loader2 className="w-5 h-5 animate-spin" />
                                ) : task.completed ? (
                                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                                ) : (
                                  <Circle className="w-5 h-5 text-[#B4AED0]" />
                                )}
                              </button>
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${style.bg} ${style.text}`}
                                  >
                                    {task.priorityReason}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#6B628A] flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {task.estimatedMinutes} دقيقة
                                  </span>
                                </div>
                                <h3
                                  className={`text-sm font-bold text-[#2D2352] ${
                                    task.completed ? 'line-through text-[#807A99]' : ''
                                  }`}
                                >
                                  {task.title}
                                </h3>
                                <p className="text-xs text-[#6B628A]">{task.subtitle}</p>
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 shrink-0">
                              <Link
                                to={task.targetRoute}
                                className="px-3.5 py-2 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold whitespace-nowrap transition"
                              >
                                ابدأ الآن
                              </Link>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleTask(task.id)}
                                className={`px-3 py-2 rounded-xl text-[11px] font-bold border whitespace-nowrap transition ${
                                  task.completed
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-white border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA]'
                                }`}
                              >
                                {task.completed ? 'مُنجز ✓' : 'تم الإنجاز'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Chapter Readiness Map */}
              <div className="lg:col-span-5 bg-white rounded-3xl border border-[#E7E3F3] p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#F0ECF8]">
                  <h2 className="text-base font-black text-[#2D2352] flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-[#4D3C82]" />
                    خريطة جاهزية الفصول
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadState()}
                    className="p-1.5 rounded-lg hover:bg-[#F3F0FA] text-[#6B628A]"
                    title="تحديث المؤشر"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>

                {state.chapterProgress.length === 0 ? (
                  <p className="text-xs text-[#6B628A] py-8 text-center">
                    لا توجد فصول منشورة لعرض جاهزيتها حالياً.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {state.chapterProgress.map((ch) => {
                      const barColor =
                        ch.masteryPct >= 75
                          ? 'bg-emerald-500'
                          : ch.masteryPct >= 45
                          ? 'bg-[#F0B775]'
                          : 'bg-[#8B85C9]';
                      return (
                        <Link
                          key={ch.chapterId}
                          to={`/curriculum/textbooks/${encodeURIComponent(state.profile!.textbookId)}?chapter=${encodeURIComponent(ch.chapterId)}`}
                          className="block rounded-2xl border border-[#EFEBF9] bg-[#FAF9FE] hover:border-[#8B85C9] p-3.5 transition"
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-xs sm:text-sm font-bold text-[#2D2352] line-clamp-1">
                              {ch.title}
                            </span>
                            <span className="text-xs font-black text-[#4D3C82] shrink-0">
                              {ch.masteryPct}%
                            </span>
                          </div>
                          <div className="w-full h-2 bg-[#E7E3F3] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                              style={{ width: `${ch.masteryPct}%` }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#6B628A]">
                            <span>
                              أُتقن {ch.completedLessons} من {ch.totalLessons} دروس
                            </span>
                            <span className="font-bold text-[#4D3C82]">افتح الدراسة ←</span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
              </>
            )}
          </div>
        )}

        {/* Settings Modal */}
        {showSettingsModal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
            >
              <h3 className="text-base font-black text-[#2D2352]">تعديل إعدادات الخطة اليومية</h3>
              <div>
                <label className="block text-xs font-bold text-[#4D3C82] mb-1.5">المسار</label>
                <select
                  value={track}
                  onChange={(e) => setTrack(e.target.value as StudentTrack)}
                  className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
                >
                  {TRACK_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4D3C82] mb-1.5">الوقت اليومي</label>
                <div className="flex flex-wrap gap-2">
                  {MINUTE_OPTIONS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDailyMinutes(m)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                        dailyMinutes === m
                          ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                          : 'bg-white text-[#4D3C82] border-[#D8D2EB]'
                      }`}
                    >
                      {m} د
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4D3C82] mb-1.5">تاريخ الامتحان الوزاري</label>
                <input
                  type="date"
                  required
                  value={examDateIso}
                  onChange={(e) => setExamDateIso(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-4 py-2 rounded-xl border border-[#D8D2EB] text-xs font-bold text-[#6B628A]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={replanning}
                  className="px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1.5"
                >
                  {replanning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  حفظ وإعادة التوزيع
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      <OfflineLibraryModal
        open={showOfflineLibrary}
        onClose={() => setShowOfflineLibrary(false)}
      />
    </div>
  );
}
