import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import { PrerequisiteRescueModal } from './PrerequisiteRescueModal';
import { MicroAudioExplainerCard } from './MicroAudioExplainerCard';
import { compressNotebookImage } from '../../lib/notebookImageCompressor';
import {
  ActiveThinkingApiError,
  submitNotebookPaperForGrading,
} from '../../services/activeThinkingService';
import type { PaperGradeResponse } from '../../../shared/activeThinkingTypes';

interface NotebookGraderModalProps {
  open: boolean;
  onClose: () => void;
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
  onGraded?: (result: PaperGradeResponse) => void;
}

const VERDICT_STYLES: Record<PaperGradeResponse['verdict'], { label: string; cls: string }> = {
  full_mark: { label: 'درجة كاملة مستحقة!', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  good_with_deductions: { label: 'حل ممتاز مع ملاحظات وزارية بسيطة', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  partial: { label: 'إجابة جزئية — يمكنك تحسينها', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  needs_retry: { label: 'تحتاج مراجعة وإعادة محاولة', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export function NotebookGraderModal({
  open,
  onClose,
  exerciseId,
  problemStatement,
  customProblem,
  onGraded,
}: NotebookGraderModalProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [compressing, setCompressing] = useState(false);
  const [grading, setGrading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<PaperGradeResponse | null>(null);
  const [showTranscription, setShowTranscription] = useState(false);
  const [rescueOpen, setRescueOpen] = useState(false);

  if (!open) return null;

  const resetState = () => {
    setPreviewUrl(null);
    setErrorMsg(null);
    setResult(null);
    setShowTranscription(false);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setResult(null);
    setCompressing(true);

    try {
      const compressed = await compressNotebookImage(file);
      setPreviewUrl(compressed.previewDataUrl);
      setCompressing(false);
      setGrading(true);

      const graded = await submitNotebookPaperForGrading({
        exerciseId: exerciseId || null,
        customProblem,
        imageBase64: compressed.imageBase64,
        mimeType: compressed.mimeType,
      });

      setResult(graded);
      onGraded?.(graded);
    } catch (err: any) {
      const msg =
        err instanceof ActiveThinkingApiError
          ? `${err.message}${err.code ? ` (${err.code})` : ''}`
          : err?.message || 'تعذر معالجة صورة الدفتر.';
      setErrorMsg(msg);
    } finally {
      setCompressing(false);
      setGrading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto" dir="rtl">
      <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-[#E7E3F3]">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-[#F0ECF8] px-5 py-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-black text-[#2D2352] flex items-center gap-2">
              <Camera className="w-5 h-5 text-[#4D3C82]" />
              تصحيح صورة الدفتر بالسُلّم الوزاري
            </h3>
            <p className="text-[11px] text-[#6B628A] mt-0.5">
              خصوصية تامة: لا تُخزَّن صورتك على أي سحابة — تُعالَج لحظياً فقط.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetState();
              onClose();
            }}
            className="p-2 rounded-xl hover:bg-[#F3F0FA] text-[#4D3C82]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Reference problem */}
          <div className="rounded-2xl bg-[#FAF9FE] border border-[#E7E3F3] p-3.5 text-xs sm:text-sm text-[#2D2352]">
            <div className="text-[11px] font-bold text-[#6B628A] mb-1">السؤال الذي تحله:</div>
            <MathMarkdown content={problemStatement} />
          </div>

          {/* Hidden inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            className="hidden"
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
          />

          {/* Upload Buttons */}
          {!compressing && !grading && !result && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="py-4 px-4 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] text-white font-bold text-sm flex flex-col items-center justify-center gap-2 transition shadow-sm"
              >
                <Camera className="w-6 h-6 text-[#F0B775]" />
                <span>التقط صورة بالكاميرا</span>
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="py-4 px-4 rounded-2xl bg-[#F3F0FA] hover:bg-[#E7E1F6] border border-[#D8D2EB] text-[#4D3C82] font-bold text-sm flex flex-col items-center justify-center gap-2 transition"
              >
                <ImageIcon className="w-6 h-6" />
                <span>اختر صورة من المعرض</span>
              </button>
            </div>
          )}

          {/* Local preview + loading */}
          {(compressing || grading) && (
            <div className="rounded-2xl border border-[#E7E3F3] bg-[#FAF9FE] p-6 text-center space-y-3">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt="معاينة ورقة الحل"
                  className="max-h-48 mx-auto rounded-xl border border-[#D8D2EB] object-contain"
                />
              )}
              <div className="flex items-center justify-center gap-2 text-[#4D3C82] font-bold text-sm">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>
                  {compressing
                    ? 'جاري ضغط الصورة داخل جهازك بأمان...'
                    : 'جاري قراءة خطك وتصحيحه بسُلّم الوزاري...'}
                </span>
              </div>
            </div>
          )}

          {/* Error state */}
          {errorMsg && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-2 text-rose-900">
              <div className="flex items-start gap-2 text-xs sm:text-sm font-bold">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={resetState}
                className="px-3.5 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-bold text-rose-700"
              >
                إعادة التصوير والمحاولة
              </button>
            </div>
          )}

          {/* Grading Result */}
          {result && (
            <div className="space-y-4">
              {result.imageReadability === 'unreadable' ? (
                <div className="rounded-2xl bg-amber-50 border-2 border-amber-200 p-5 text-center space-y-3">
                  <AlertTriangle className="w-9 h-9 text-amber-600 mx-auto" />
                  <h4 className="text-sm font-black text-amber-900">لم نتمكن من قراءة الورقة بوضوح</h4>
                  <p className="text-xs sm:text-sm text-amber-800">
                    {result.readabilityWarningAr ||
                      'الصورة ضبابية أو بإضاءة ضعيفة — يرجى إعادة التصوير بإضاءة جيدة وتصوير أفقي مباشر دون تخمين الحل.'}
                  </p>
                  <button
                    type="button"
                    onClick={resetState}
                    className="px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    إعادة التصوير والمحاولة
                  </button>
                </div>
              ) : (
                <>
                  {/* Score Hero */}
                  <div className="rounded-2xl bg-gradient-to-l from-[#4D3C82] to-[#362863] p-5 text-white flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-20 h-20 rounded-2xl bg-white/15 border border-white/20 flex flex-col items-center justify-center shrink-0">
                        <span className="text-2xl font-black leading-none">{result.totalScore}</span>
                        <span className="text-[11px] font-semibold text-white/75 mt-1">
                          من {result.maxMarks}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <span
                          className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${
                            VERDICT_STYLES[result.verdict].cls
                          }`}
                        >
                          {VERDICT_STYLES[result.verdict].label}
                        </span>
                        <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
                          {result.encouragementAr}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Mistake log confirmation */}
                  {(result.loggedMistakeIds.length > 0 || result.updatedExpectedScore !== undefined) && (
                    <div className="rounded-xl bg-[#EFEBF9] border border-[#D8D0EF] px-4 py-2.5 text-xs font-bold text-[#4D3C82] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#F0B775] shrink-0" />
                      <span>
                        {result.loggedMistakeIds.length > 0
                          ? `تم تسجيل ${result.loggedMistakeIds.length} خطأ في سجل أخطائك الحيّ`
                          : 'تم احتساب درجتك'}
                        {result.updatedExpectedScore !== undefined
                          ? ` وتحديث درجتك الوزارية المتوقعة إلى ${result.updatedExpectedScore}/100.`
                          : '.'}
                      </span>
                    </div>
                  )}

                  {result.imageReadability === 'partially_unclear' && result.readabilityWarningAr && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 font-semibold">
                      {result.readabilityWarningAr}
                    </div>
                  )}

                  {/* Collapsible OCR Transcription */}
                  {result.transcribedStudentWorkLatex && (
                    <div className="rounded-2xl border border-[#E7E3F3] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowTranscription((v) => !v)}
                        className="w-full px-4 py-3 bg-[#FAF9FE] flex items-center justify-between text-xs font-bold text-[#4D3C82]"
                      >
                        <span>ما قرأته المنصة من ورقتك (للتأكّد من دقة القراءة)</span>
                        {showTranscription ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {showTranscription && (
                        <div className="p-4 bg-white text-sm overflow-x-auto border-t border-[#F0ECF8]">
                          <MathMarkdown content={result.transcribedStudentWorkLatex} />
                        </div>
                      )}
                    </div>
                  )}

                  {/* First Error Step */}
                  {result.firstErrorStepAr && (
                    <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs sm:text-sm text-rose-900 space-y-1">
                      <div className="font-black flex items-center gap-1.5">
                        <XCircle className="w-4 h-4 text-rose-600" />
                        أول خطوة ظهر فيها الخطأ:
                      </div>
                      <MathMarkdown content={result.firstErrorStepAr} />
                    </div>
                  )}

                  {/* Itemized Rubric Breakdown */}
                  {result.rubricBreakdown.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-black text-[#2D2352]">تفصيل الدرجة الوزارية:</h4>
                      <div className="rounded-2xl border border-[#E7E3F3] divide-y divide-[#F0ECF8] overflow-hidden">
                        {result.rubricBreakdown.map((r, idx) => {
                          const badgeCls =
                            r.status === 'correct'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.status === 'partial'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-rose-50 text-rose-700';
                          return (
                            <div key={idx} className="p-3 bg-white flex items-start justify-between gap-3">
                              <div className="space-y-0.5 text-xs">
                                <div className="font-bold text-[#2D2352]">{r.criterionAr}</div>
                                {r.noteAr && <div className="text-[#6B628A]">{r.noteAr}</div>}
                              </div>
                              <span className={`px-2.5 py-1 rounded-lg text-xs font-black shrink-0 ${badgeCls}`}>
                                {r.awardedMarks} / {r.maxMarks}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Ministerial Deduction Warnings */}
                  {result.ministerialDeductionWarnings.length > 0 && (
                    <div className="rounded-2xl bg-[#FEF5E8] border border-[#F0B775]/70 p-4 space-y-2">
                      <div className="text-xs font-black text-[#945B1A] flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4" />
                        تنبيهات اللجنة الوزارية (لا تخسر هذه الدرجات!):
                      </div>
                      <ul className="list-disc pr-5 text-xs text-[#6D4211] space-y-1">
                        {result.ministerialDeductionWarnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Prerequisite Rescue Bridge trigger on errors or < 80% */}
                  {(result.percentage < 80 || result.extractedMistakes.length > 0) && (
                    <button
                      type="button"
                      onClick={() => setRescueOpen(true)}
                      className="w-full rounded-2xl bg-[#FEF5E8] hover:bg-[#FDE9CB] border border-[#F0B775] px-4 py-3 text-xs sm:text-sm font-black text-[#8A5012] flex items-center justify-center gap-2 transition"
                    >
                      <Wrench className="w-4 h-4 shrink-0" />
                      <span>اكتشفنا فجوة في أساس قديم — افتح جسر الإنقاذ (3 دقائق)</span>
                    </button>
                  )}

                  {/* Supportive 60s Spoken Arabic Micro-Explanation when score < 60% */}
                  {result.percentage < 60 && (
                    <div className="space-y-2">
                      <MicroAudioExplainerCard
                        label="واجهت صعوبة؟ اسمع شرح الفكرة بـ 60 ثانية"
                        chapterId={customProblem?.chapterId}
                        request={{
                          targetType: 'exercise',
                          targetId: exerciseId || `paper_${problemStatement.slice(0, 24)}`,
                          title: 'شرح سريع للحل النموذجي',
                          statementOrContent: problemStatement,
                          solutionSummary: result.firstErrorStepAr || null,
                          commonMistake: result.extractedMistakes[0]?.whatWentWrongAr || null,
                        }}
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F0ECF8]">
                    <span className="text-[10px] text-[#807A99]">المحرّك: {result.modelUsed}</span>
                    <button
                      type="button"
                      onClick={resetState}
                      className="px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      إعادة التصوير والمحاولة
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <PrerequisiteRescueModal
        open={rescueOpen}
        onClose={() => setRescueOpen(false)}
        context={
          result
            ? {
                exerciseId: exerciseId || undefined,
                mistakeCategory: result.extractedMistakes[0]?.category,
                mistakeText:
                  result.extractedMistakes
                    .map((m) => `${m.titleAr} ${m.whatWentWrongAr}`)
                    .join(' ') ||
                  result.firstErrorStepAr ||
                  undefined,
                statement: problemStatement,
                unitId: customProblem?.unitId,
                chapterId: customProblem?.chapterId,
              }
            : null
        }
      />
    </div>
  );
}
