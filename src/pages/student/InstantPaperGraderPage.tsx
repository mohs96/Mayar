import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import {
  compressNotebookImage,
  type CompressedNotebookImage,
} from '../../lib/notebookImageCompressor';
import {
  ActiveThinkingApiError,
  submitFreeformPaperForGrading,
} from '../../services/activeThinkingService';
import type { PaperGradeResponse } from '../../../shared/activeThinkingTypes';

const TOPIC_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'تحديد تلقائي (غير محدد)' },
  { value: 'الفصل الأول: الأعداد المركبة', label: 'الفصل الأول: الأعداد المركبة' },
  { value: 'الفصل الثاني: القطوع المخروطية', label: 'الفصل الثاني: القطوع المخروطية' },
  { value: 'الفصل الثالث: التفاضل وتطبيقاته', label: 'الفصل الثالث: التفاضل وتطبيقاته' },
  { value: 'الفصل الرابع: التكامل وتطبيقاته', label: 'الفصل الرابع: التكامل وتطبيقاته' },
  { value: 'الفصل الخامس: المعادلات التفاضلية', label: 'الفصل الخامس: المعادلات التفاضلية' },
  { value: 'الفصل السادس: الهندسة الفضائية', label: 'الفصل السادس: الهندسة الفضائية' },
];

const VERDICT_META: Record<
  PaperGradeResponse['verdict'],
  { label: string; badgeCls: string; ringCls: string }
> = {
  full_mark: {
    label: 'درجة كاملة',
    badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    ringCls: 'border-emerald-300 text-emerald-700 bg-emerald-50',
  },
  good_with_deductions: {
    label: 'جيد مع ملاحظات وزارية',
    badgeCls: 'bg-sky-50 text-sky-800 border-sky-200',
    ringCls: 'border-sky-300 text-sky-700 bg-sky-50',
  },
  partial: {
    label: 'يحتاج تصحيح جزئي',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
    ringCls: 'border-amber-300 text-amber-800 bg-amber-50',
  },
  needs_retry: {
    label: 'يحتاج تصحيح',
    badgeCls: 'bg-rose-50 text-rose-800 border-rose-200',
    ringCls: 'border-rose-300 text-rose-700 bg-rose-50',
  },
};

function formatBytesKb(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function InstantPaperGraderPage() {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [subjectTopicAr, setSubjectTopicAr] = useState('');
  const [questionHintText, setQuestionHintText] = useState('');
  const [compressed, setCompressed] = useState<CompressedNotebookImage | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string; detail?: string } | null>(
    null
  );
  const [result, setResult] = useState<PaperGradeResponse | null>(null);
  const [showProblemCard, setShowProblemCard] = useState(true);
  const [showWorkCard, setShowWorkCard] = useState(false);

  const clearSelectedImage = () => {
    setCompressed(null);
    setError(null);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const resetAll = () => {
    clearSelectedImage();
    setResult(null);
    setShowProblemCard(true);
    setShowWorkCard(false);
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    setCompressing(true);

    try {
      const next = await compressNotebookImage(file);
      setCompressed(next);
    } catch (err: any) {
      setCompressed(null);
      setError({
        message: err?.message || 'تعذر تجهيز الصورة داخل المتصفح. يرجى اختيار صورة أوضح.',
      });
    } finally {
      setCompressing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleGradeSubmit = async () => {
    if (!compressed || grading) return;
    setError(null);
    setResult(null);
    setGrading(true);

    try {
      const graded = await submitFreeformPaperForGrading({
        imageBase64: compressed.imageBase64,
        mimeType: compressed.mimeType,
        subjectTopicAr,
        questionHintText,
      });
      setResult(graded);
      setShowProblemCard(true);
      setShowWorkCard(
        Boolean(graded.transcribedStudentWorkLatex && graded.imageReadability !== 'unreadable')
      );
    } catch (err: any) {
      if (err instanceof ActiveThinkingApiError) {
        setError({
          message: err.message,
          code: err.code,
          detail: err.detail,
        });
      } else {
        setError({
          message: err?.message || 'تعذر تصحيح صورة الدفتر حالياً. يرجى المحاولة مرة أخرى.',
        });
      }
    } finally {
      setGrading(false);
    }
  };

  const verdict = result ? VERDICT_META[result.verdict] : null;
  const maxMarks = result?.maxMarks || 10;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8" dir="rtl">
      {/* Header */}
      <header className="rounded-3xl bg-gradient-to-l from-[#2D2352] via-[#4D3C82] to-[#3B2E6A] p-6 sm:p-7 text-white shadow-[0_14px_34px_-18px_rgba(45,35,82,0.55)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#FDE4C4]">
              <ScanLine className="w-4 h-4 text-[#F0B775]" />
              <span>أدوات الطالب الذكية · السادس العلمي العراقي</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black font-cairo leading-snug">
              مصحّح الدفتر الفوري — بسُلّم الوزاري (من 10)
            </h1>
            <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
              صوّر أي سؤال رياضيات مع حلك بخط اليد من دفترك أو ورقتك، لتحصل على قراءة دقيقة وتصحيح
              وزاري خطوة بخطوة مع تنبيهات التنقيص والتكملة الصحيحة.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/12 border border-white/20 text-[11px] sm:text-xs font-semibold text-white/95 backdrop-blur-sm">
            <ShieldCheck className="w-4 h-4 text-[#F0B775] shrink-0" />
            <span>خصوصية تامة: صور دفترك تُصحّح لحظياً ولا تُخزّن على الخادم</span>
          </div>
        </div>
      </header>

      {/* Hidden inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleFilePicked(e.target.files?.[0])}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(e) => void handleFilePicked(e.target.files?.[0])}
      />

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-rose-900 space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0 flex-1">
              <p className="text-sm font-bold leading-relaxed">{error.message}</p>
              {(error.code || error.detail) && (
                <p className="text-[11px] text-rose-700/90 font-mono break-words" dir="ltr">
                  {[error.code, error.detail].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Capture & Upload Panel */}
      {!result && (
        <section className="rounded-3xl bg-white dark:bg-surface-card border border-[#E7E3F3] dark:border-border-hairline p-5 sm:p-6 space-y-5 shadow-sm">
          {!compressed && !compressing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[112px] p-5 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] active:scale-[0.99] text-white font-bold text-sm flex flex-col items-center justify-center gap-2.5 transition shadow-sm cursor-pointer"
              >
                <Camera className="w-7 h-7 text-[#F0B775]" />
                <span>التقاط صورة بالكاميرا</span>
                <span className="text-[11px] font-medium text-white/75">
                  صوّر الصفحة بشكل عمودي وبإضاءة جيدة
                </span>
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[112px] p-5 rounded-2xl bg-[#F5F3FB] hover:bg-[#EAE6F7] active:scale-[0.99] border border-[#D8D2EB] text-[#4D3C82] font-bold text-sm flex flex-col items-center justify-center gap-2.5 transition cursor-pointer"
              >
                <ImageIcon className="w-7 h-7" />
                <span>اختيار صورة من الجهاز</span>
                <span className="text-[11px] font-medium text-[#6B628A]">
                  JPEG · PNG · WEBP (تُضغط داخل جهازك تلقائياً)
                </span>
              </button>
            </div>
          )}

          {compressing && (
            <div className="rounded-2xl border border-[#E7E3F3] bg-[#FAF9FE] p-8 flex flex-col items-center justify-center gap-3 text-[#4D3C82]">
              <Loader2 className="w-7 h-7 animate-spin" />
              <span className="text-sm font-bold">جاري ضغط الصورة داخل جهازك بأمان...</span>
            </div>
          )}

          {compressed && (
            <div className="rounded-2xl border border-[#E7E3F3] bg-[#FAF9FE] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#352C59] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>الصورة جاهزة للتصحيح</span>
                  <span className="text-[11px] font-medium text-[#6B628A] tabular-nums" dir="ltr">
                    {compressed.width}×{compressed.height} · {formatBytesKb(compressed.approxBytes)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={grading}
                  onClick={clearSelectedImage}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>إزالة / إعادة التصوير</span>
                </button>
              </div>
              <div className="bg-white rounded-xl border border-[#E7E3F3] p-2 flex items-center justify-center">
                <img
                  src={compressed.previewDataUrl}
                  alt="معاينة صورة الدفتر قبل التصحيح"
                  className="max-h-72 w-auto rounded-lg object-contain"
                />
              </div>
            </div>
          )}

          {/* Optional compact context inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
            <div className="space-y-1.5">
              <label
                htmlFor="paper-grader-topic"
                className="block text-xs font-bold text-[#352C59] dark:text-slate-200"
              >
                الفصل أو الموضوع (اختياري)
              </label>
              <select
                id="paper-grader-topic"
                value={subjectTopicAr}
                onChange={(e) => setSubjectTopicAr(e.target.value)}
                disabled={grading}
                className="w-full h-11 px-3 rounded-xl border border-[#D8D2EB] bg-white dark:bg-surface-subtle text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#4D3C82] focus:ring-2 focus:ring-[#4D3C82]/15"
              >
                {TOPIC_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="paper-grader-hint"
                className="block text-xs font-bold text-[#352C59] dark:text-slate-200"
              >
                توضيح نص السؤال (اختياري)
              </label>
              <input
                id="paper-grader-hint"
                type="text"
                maxLength={1000}
                value={questionHintText}
                onChange={(e) => setQuestionHintText(e.target.value)}
                disabled={grading}
                placeholder="اكتب نص السؤال إذا لم يكن واضحاً في الصورة"
                className="w-full h-11 px-3.5 rounded-xl border border-[#D8D2EB] bg-white dark:bg-surface-subtle text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#4D3C82] focus:ring-2 focus:ring-[#4D3C82]/15"
              />
            </div>
          </div>

          {/* Primary CTA */}
          <button
            type="button"
            disabled={!compressed || compressing || grading}
            onClick={() => void handleGradeSubmit()}
            className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] disabled:bg-slate-200 disabled:text-slate-400 text-white font-black text-sm sm:text-base flex items-center justify-center gap-2.5 transition shadow-sm cursor-pointer disabled:cursor-not-allowed"
          >
            {grading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>جاري قراءة السؤال وتصحيح حلك بسُلّم الوزاري...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5 text-[#F0B775]" />
                <span>صحّح حلي بسُلّم الوزاري الآن</span>
              </>
            )}
          </button>

          {/* Compact Tips */}
          <div className="rounded-2xl bg-[#FAF9FE] border border-[#EDE9F7] px-4 py-3 text-[11px] sm:text-xs text-[#5E567A] flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <span className="font-bold text-[#352C59]">لأدق نتيجة:</span>
            <span>• إضاءة واضحة دون ظل</span>
            <span>• تصوير أفقي مباشر للورقة</span>
            <span>• أظهر نص السؤال مع خطوات حلك</span>
          </div>
        </section>
      )}

      {/* Results Panel */}
      {result && (
        <section className="space-y-4">
          {/* Unreadable Warning */}
          {result.imageReadability === 'unreadable' ? (
            <div className="rounded-3xl bg-amber-50 border-2 border-amber-200 p-6 sm:p-8 text-center space-y-4">
              <AlertTriangle className="w-11 h-11 text-amber-600 mx-auto" />
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h2 className="text-base sm:text-lg font-black text-amber-950">
                  الصورة غير واضحة بما يكفي للتصحيح
                </h2>
                <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
                  {result.readabilityWarningAr ||
                    'لم نتمكن من قراءة السؤال أو خطوات الحل بدقة. حفاظاً على أمانة التصحيح، يرجى إعادة التصوير بإضاءة واضحة وبشكل عمودي مباشر.'}
                </p>
              </div>
              <button
                type="button"
                onClick={resetAll}
                className="px-6 py-3 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>إعادة التصوير بإضاءة أوضح</span>
              </button>
            </div>
          ) : (
            <>
              {/* Partial readability alert */}
              {result.imageReadability !== 'clear' && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-900 max-w-2xl">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-black">بعض أجزاء الصورة غير واضحة تماماً</p>
                      <p className="mt-0.5">
                        {result.readabilityWarningAr ||
                          'جرى التصحيح على الجزء المقروء فقط. يُفضّل إعادة التصوير بإضاءة أوضح لتأكيد الدرجة.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={resetAll}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة التصوير بإضاءة أوضح</span>
                  </button>
                </div>
              )}

              {/* Score Gauge Card */}
              <div className="rounded-3xl bg-white dark:bg-surface-card border border-[#E7E3F3] dark:border-border-hairline p-5 sm:p-6 shadow-sm flex flex-wrap items-center justify-between gap-5">
                <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                  <div
                    className={`w-24 h-24 rounded-3xl border-2 flex flex-col items-center justify-center shrink-0 ${verdict?.ringCls || ''}`}
                  >
                    <span className="text-3xl font-black leading-none tabular-nums" dir="ltr">
                      {result.totalScore}
                    </span>
                    <span className="text-xs font-bold opacity-80 mt-1 tabular-nums" dir="ltr">
                      / {maxMarks}
                    </span>
                  </div>
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {verdict && (
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-black ${verdict.badgeCls}`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {verdict.label}
                        </span>
                      )}
                      {result.subjectTopicAr && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F5F3FB] border border-[#E2DCF3] text-[11px] font-bold text-[#4D3C82]">
                          <BookOpen className="w-3.5 h-3.5" />
                          {result.subjectTopicAr}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed max-w-xl">
                      {result.encouragementAr}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  className="px-4 py-2.5 rounded-xl bg-[#F5F3FB] hover:bg-[#EAE6F7] border border-[#D8D2EB] text-[#4D3C82] text-xs font-black inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>تصحيح ورقة جديدة</span>
                </button>
              </div>

              {/* Collapsible: Detected Problem */}
              {result.detectedProblemLatex && (
                <div className="rounded-2xl bg-white dark:bg-surface-card border border-[#E7E3F3] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowProblemCard((v) => !v)}
                    className="w-full px-5 py-3.5 bg-[#FAF9FE] flex items-center justify-between text-xs sm:text-sm font-black text-[#352C59] cursor-pointer"
                  >
                    <span>السؤال الذي قرأته المنصة</span>
                    {showProblemCard ? (
                      <ChevronUp className="w-4 h-4 text-[#6B628A]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#6B628A]" />
                    )}
                  </button>
                  {showProblemCard && (
                    <div className="p-4 sm:p-5 border-t border-[#F0ECF8] text-sm overflow-x-auto">
                      <MathMarkdown content={result.detectedProblemLatex} />
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible: Transcribed Student Work */}
              {result.transcribedStudentWorkLatex && (
                <div className="rounded-2xl bg-white dark:bg-surface-card border border-[#E7E3F3] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowWorkCard((v) => !v)}
                    className="w-full px-5 py-3.5 bg-[#FAF9FE] flex items-center justify-between text-xs sm:text-sm font-black text-[#352C59] cursor-pointer"
                  >
                    <span>حلك المكتوب بخط اليد (تفريغ المنصة)</span>
                    {showWorkCard ? (
                      <ChevronUp className="w-4 h-4 text-[#6B628A]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#6B628A]" />
                    )}
                  </button>
                  {showWorkCard && (
                    <div className="p-4 sm:p-5 border-t border-[#F0ECF8] text-sm overflow-x-auto">
                      <MathMarkdown content={result.transcribedStudentWorkLatex} />
                    </div>
                  )}
                </div>
              )}

              {/* Rubric Breakdown */}
              {result.rubricBreakdown.length > 0 && (
                <div className="rounded-3xl bg-white dark:bg-surface-card border border-[#E7E3F3] p-5 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-black text-[#2D2352]">
                      توزيع الدرجة حسب اللجنة الوزارية
                    </h2>
                    <span className="text-xs font-bold text-[#6B628A] tabular-nums" dir="ltr">
                      {result.totalScore} / {maxMarks}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {result.rubricBreakdown.map((item, idx) => {
                      const toneCls =
                        item.status === 'correct'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : item.status === 'partial'
                          ? 'bg-amber-50 text-amber-900 border-amber-200'
                          : 'bg-rose-50 text-rose-800 border-rose-200';
                      const rowBorder =
                        item.status === 'correct'
                          ? 'border-emerald-100'
                          : item.status === 'partial'
                          ? 'border-amber-100'
                          : 'border-rose-100';
                      return (
                        <div
                          key={idx}
                          className={`rounded-2xl border ${rowBorder} bg-[#FCFBFF] p-3.5 sm:p-4 flex items-start justify-between gap-3`}
                        >
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#2D2352]">
                              {item.criterionAr}
                            </p>
                            {item.noteAr && (
                              <div className="text-xs text-[#6B628A] leading-relaxed">
                                <MathMarkdown content={item.noteAr} />
                              </div>
                            )}
                          </div>
                          <span
                            className={`px-3 py-1 rounded-xl border text-xs font-black shrink-0 tabular-nums ${toneCls}`}
                            dir="ltr"
                          >
                            {item.awardedMarks} / {item.maxMarks}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* First Error Step + Corrected Continuation */}
              {(result.firstErrorStepAr || result.correctedContinuationLatex) && (
                <div className="rounded-3xl bg-rose-50/75 border border-rose-200 p-5 space-y-4">
                  {result.firstErrorStepAr && (
                    <div className="space-y-1.5">
                      <h2 className="text-sm font-black text-rose-900 flex items-center gap-2">
                        <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                        <span>أين وقع أول خطأ؟</span>
                      </h2>
                      <div className="text-xs sm:text-sm text-rose-950 leading-relaxed overflow-x-auto">
                        <MathMarkdown content={result.firstErrorStepAr} />
                      </div>
                    </div>
                  )}

                  {result.correctedContinuationLatex && (
                    <div className="rounded-2xl bg-white border border-emerald-200 p-4 space-y-1.5">
                      <h3 className="text-xs sm:text-sm font-black text-emerald-800 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>التكملة الصحيحة من نقطة الخطأ</span>
                      </h3>
                      <div className="text-sm text-slate-900 overflow-x-auto leading-relaxed">
                        <MathMarkdown content={result.correctedContinuationLatex} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Ministerial Deduction Warnings */}
              {result.ministerialDeductionWarnings.length > 0 && (
                <div className="rounded-3xl bg-[#FEF5E8] border border-[#F0B775]/80 p-5 space-y-2.5">
                  <h2 className="text-sm font-black text-[#8A5012] flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <span>تنبيهات تنقيص الدرجة بالوزاري</span>
                  </h2>
                  <ul className="space-y-1.5 pr-5 list-disc text-xs sm:text-sm text-[#6D4211] leading-relaxed">
                    {result.ministerialDeductionWarnings.map((warning, idx) => (
                      <li key={idx}>
                        <MathMarkdown content={warning} inline />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Footer confirmation + navigation */}
              <div className="rounded-2xl bg-[#EFEBF9] border border-[#D8D0EF] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#4D3C82]">
                  <Sparkles className="w-4 h-4 text-[#C6863B] shrink-0" />
                  <span>
                    {result.loggedMistakeIds.length > 0
                      ? 'تم حفظ الأخطاء المكتشفة في سجل أخطائك الحيّ'
                      : 'لا توجد أخطاء مسجّلة — استمر بهذا المستوى الرائع'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to="/student/mistakes"
                    className="px-4 py-2 rounded-xl bg-white hover:bg-[#FAF9FE] border border-[#CFC6EA] text-[#4D3C82] text-xs font-black inline-flex items-center gap-1.5 transition"
                  >
                    <span>افتح سجل أخطائي الحيّ</span>
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                  <button
                    type="button"
                    onClick={resetAll}
                    className="px-4 py-2 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تصحيح ورقة جديدة</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
