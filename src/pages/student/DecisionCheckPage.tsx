import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  FileImage,
  Filter,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ClassifyQuestionResponse,
  EvaluateSolutionResponse,
  MathTopicCategory,
  RecommendedNextStep,
  SolutionErrorCategory,
} from '../../../shared/decisionTypes';
import {
  classifyQuestionWithDecisions,
  evaluateSolutionWithDecisions,
} from '../../services/decisionService';
import { useAuthStore } from '../../store/authStore';

type Mode = 'evaluate' | 'classify';

const ERROR_CATEGORY_LABELS: Record<SolutionErrorCategory, string> = {
  correct_solution: 'حل صحيح ومكتمل',
  sign_or_arithmetic: 'خطأ في الإشارة أو الحساب',
  formula_or_concept: 'خطأ في القانون أو المفهوم',
  incomplete_steps: 'خطوات ناقصة قبل النتيجة',
  misread_question: 'سوء قراءة معطيات السؤال',
  other: 'أخرى / غير واضح',
};

const NEXT_STEP_META: Record<
  RecommendedNextStep,
  { label: string; desc: string; cta: string; to: string; tone: string }
> = {
  advance_harder: {
    label: 'انتقل لسؤال أصعب',
    desc: 'أداء ممتاز! أنت جاهز لتحدي وزاري بمستوى أعلى.',
    cta: 'افتح المحاكي الوزاري',
    to: '/student/ministerial-exam',
    tone: 'border-[#B6DCC7] bg-[#EEF7F2] text-[#1C5D3B]',
  },
  try_twin_problem: {
    label: 'جرّب سؤالاً توأماً',
    desc: 'فهمك قوي جداً أو لديك زلة بسيطة — ثبّت إتقانك بسؤال مشابه.',
    cta: 'انتقل للتدريب التكيفي',
    to: '/student/adaptive-practice',
    tone: 'border-[#D8D4E8] bg-[#F5F3FB] text-[#4D3C82]',
  },
  show_micro_hint: {
    label: 'اطلب تلميحاً صغيراً',
    desc: 'بدايتك صحيحة وتحتاج دفعة خفيفة لإكمال الخطوة التالية.',
    cta: 'استعن بالمعلم الذكي',
    to: '/student/ai-tutor',
    tone: 'border-[#F0B775]/70 bg-[#FDF4E7] text-[#7A4A0B]',
  },
  open_rescue_bridge: {
    label: 'راجع الأساسيات أولاً',
    desc: 'يوجد أساس رياضي سابق يحتاج تثبيتاً سريعاً قبل متابعة هذا النوع من الأسئلة.',
    cta: 'افتح خطتك اليومية',
    to: '/student/study-plan',
    tone: 'border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]',
  },
  review_worked_solution: {
    label: 'راجع الحل النموذجي',
    desc: 'ادرس الحل الموثّق خطوة بخطوة ثم أعد المحاولة بنفسك.',
    cta: 'تصفح بنك الأسئلة',
    to: '/student/questions',
    tone: 'border-[#D8D4E8] bg-[#FAF9FE] text-[#352C59]',
  },
};

const TOPIC_LABELS: Record<MathTopicCategory, string> = {
  complex_numbers: 'الفصل الأول: الأعداد المركبة',
  conic_sections: 'الفصل الثاني: القطوع المخروطية',
  differentiation: 'الفصل الثالث: التفاضل وتطبيقاته',
  integration: 'الفصل الرابع: التكامل وتطبيقاته',
  differential_equations: 'الفصل الخامس: المعادلات التفاضلية',
  geometry_3d: 'الفصل السادس: الهندسة الفضائية',
  other: 'موضوع عام / خارج الفصول الستة',
};

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function pct(val: number): number {
  return Math.round(Math.max(0, Math.min(1, val)) * 100);
}

function sortedEntries(record: Record<string, number>): Array<[string, number]> {
  return Object.entries(record || {}).sort((a, b) => b[1] - a[1]);
}

export function DecisionCheckPage() {
  const { user } = useAuthStore();
  const isStaff =
    user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'teacher';

  const [mode, setMode] = useState<Mode>('evaluate');
  const [questionText, setQuestionText] = useState('');
  const [studentWorkText, setStudentWorkText] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [imageName, setImageName] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ text: string; detail?: string } | null>(null);
  const [evalResult, setEvalResult] = useState<EvaluateSolutionResponse | null>(null);
  const [classifyResult, setClassifyResult] = useState<ClassifyQuestionResponse | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const clearImage = () => {
    setImagePreview(null);
    setImageBase64(null);
    setImageName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!ALLOWED_MIMES.has(file.type)) {
      setError({ text: 'صيغة الصورة غير مدعومة. يرجى اختيار JPG أو PNG أو WEBP.' });
      clearImage();
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError({ text: 'حجم الصورة يتجاوز الحد المسموح (8 ميجابايت).' });
      clearImage();
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      setImagePreview(dataUrl);
      setImageBase64(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
      setImageMimeType(file.type as 'image/jpeg' | 'image/png' | 'image/webp');
      setImageName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'evaluate') {
      if (!questionText.trim()) {
        setError({ text: 'يرجى كتابة نص السؤال الرياضي أولاً.' });
        return;
      }
      if (!studentWorkText.trim() && !imageBase64) {
        setError({ text: 'يرجى كتابة خطوات الحل أو إرفاق صورة لدفتر الحل.' });
        return;
      }
      setLoading(true);
      setEvalResult(null);
      try {
        const res = await evaluateSolutionWithDecisions({
          questionText: questionText.trim(),
          studentWorkText: studentWorkText.trim() || undefined,
          imageBase64: imageBase64 || undefined,
          imageMimeType: imageBase64 ? imageMimeType : undefined,
        });
        setEvalResult(res);
      } catch (err: any) {
        setError({
          text: err?.message || 'تعذر تقييم الحل حالياً.',
          detail: err?.detail || undefined,
        });
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!questionText.trim() && !imageBase64) {
      setError({ text: 'يرجى إدخال نص السؤال أو إرفاق صورة.' });
      return;
    }
    setLoading(true);
    setClassifyResult(null);
    try {
      const res = await classifyQuestionWithDecisions({
        questionText: questionText.trim(),
        imageBase64: imageBase64 || undefined,
        imageMimeType: imageBase64 ? imageMimeType : undefined,
      });
      setClassifyResult(res);
    } catch (err: any) {
      setError({
        text: err?.message || 'تعذر تصنيف السؤال حالياً.',
        detail: err?.detail || undefined,
      });
    } finally {
      setLoading(false);
    }
  };

  const nextStepKey = evalResult?.decisions.recommended_next_step.choice;
  const nextStep = nextStepKey ? NEXT_STEP_META[nextStepKey] : null;

  return (
    <div dir="rtl" className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* Header */}
      <section className="rounded-3xl border border-[#E5E3F0] bg-white p-6 shadow-[0_6px_28px_-14px_rgba(77,60,130,0.16)] sm:p-7">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF4E7] px-3 py-1 text-[11px] font-bold text-[#7A4A0B]">
              <Sparkles className="h-3.5 w-3.5 text-[#D98A2B]" />
              <span>تقييم سريع ومنظّم وفق المعيار الوزاري</span>
            </div>
            <h1 className="font-cairo text-2xl font-black text-[#231B42]">
              فاحص الحل السريع
            </h1>
            <p className="text-sm text-[#5E5875]">
              أدخل السؤال وخطوات حلك (نصاً أو صورة من دفترك) لتحصل فوراً على درجة تقديرية من 10،
              ونوع الخطأ، والخطوة الدراسية الأنسب لك — بدون حفظ صورك على الخادم.
            </p>
          </div>

          {isStaff ? (
            <div className="inline-flex self-start rounded-2xl border border-[#E5E3F0] bg-[#F8F7FC] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('evaluate');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  mode === 'evaluate'
                    ? 'bg-[#4D3C82] text-white'
                    : 'text-[#5E5875] hover:bg-white'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>فحص حل</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('classify');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  mode === 'classify'
                    ? 'bg-[#4D3C82] text-white'
                    : 'text-[#5E5875] hover:bg-white'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                <span>تصنيف سؤال</span>
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {/* Input Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-3xl border border-[#E5E3F0] bg-white p-6 shadow-[0_6px_24px_-14px_rgba(77,60,130,0.12)]"
      >
        <div className="space-y-1.5">
          <label htmlFor="decision-question" className="block text-sm font-bold text-[#231B42]">
            نص السؤال الرياضي
          </label>
          <textarea
            id="decision-question"
            rows={3}
            value={questionText}
            onChange={(e) => {
              setQuestionText(e.target.value);
              setError(null);
            }}
            placeholder="مثال: جد قيمة التكامل المحدد أو حل المعادلة التربيعية في مجموعة الأعداد المركبة..."
            className="w-full rounded-2xl border border-[#D8D4E8] bg-[#FAF9FE] px-4 py-3 text-sm leading-relaxed text-[#231B42] placeholder:text-[#9891B0] focus:border-[#4D3C82] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8B85C9]/20"
          />
        </div>

        {mode === 'evaluate' ? (
          <div className="space-y-1.5">
            <label htmlFor="decision-solution" className="block text-sm font-bold text-[#231B42]">
              خطوات حلك <span className="text-xs font-normal text-[#6B6682]">(أو أرفق صورة الدفتر بالأسفل)</span>
            </label>
            <textarea
              id="decision-solution"
              rows={5}
              value={studentWorkText}
              onChange={(e) => {
                setStudentWorkText(e.target.value);
                setError(null);
              }}
              placeholder="اكتب خطوات حلك بالترتيب..."
              className="w-full rounded-2xl border border-[#D8D4E8] bg-[#FAF9FE] px-4 py-3 text-sm leading-relaxed text-[#231B42] placeholder:text-[#9891B0] focus:border-[#4D3C82] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8B85C9]/20"
            />
          </div>
        ) : null}

        {/* Optional Zero-Storage Image Upload */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#352C59]">
              {mode === 'evaluate'
                ? 'صورة دفتر الحل (اختياري — لا تُحفظ على السحابة)'
                : 'صورة السؤال (اختياري)'}
            </span>
            {imagePreview ? (
              <button
                type="button"
                onClick={clearImage}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E8C5BF] bg-[#FDF2F0] px-2.5 py-1 text-[11px] font-bold text-[#9A3C2E] hover:bg-[#FCE4DF] cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>إزالة الصورة</span>
              </button>
            ) : null}
          </div>

          {imagePreview ? (
            <div className="flex items-center gap-3 rounded-2xl border border-[#E5E3F0] bg-[#FAF9FE] p-3">
              <img
                src={imagePreview}
                alt="معاينة الصورة المرفقة"
                className="h-20 w-20 rounded-xl border border-[#E5E3F0] object-cover"
              />
              <div className="min-w-0 flex-1 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[#231B42]">
                  <FileImage className="h-4 w-4 text-[#4D3C82]" />
                  <span className="truncate">{imageName}</span>
                </div>
                <p className="mt-1 text-[#6B6682]">
                  تُرسل هذه الصورة مؤقتاً لغرض الفحص الفوري فقط ولا تُخزَّن بعد انتهاء الطلب.
                </p>
              </div>
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#CFC9E6] bg-[#FAF9FE] px-4 py-6 text-center transition-colors hover:border-[#4D3C82] hover:bg-[#F5F3FB]">
              <Upload className="h-5 w-5 text-[#4D3C82]" />
              <span className="text-xs font-bold text-[#4D3C82]">
                اضغط لاختيار صورة (JPG / PNG / WEBP — بحد أقصى 8MB)
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImagePick}
                className="sr-only"
              />
            </label>
          )}
        </div>

        {error ? (
          <div className="rounded-2xl border border-[#E8C5BF] bg-[#FDF2F0] px-4 py-3 text-xs font-bold text-[#9A3C2E]">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <div>{error.text}</div>
                {error.detail ? (
                  <div dir="ltr" className="font-mono text-[11px] font-normal opacity-80">
                    {error.detail}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#4D3C82] px-6 py-3.5 font-cairo text-sm font-black text-white transition-colors hover:bg-[#3E306B] disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{mode === 'evaluate' ? 'جاري فحص الحل...' : 'جاري تصنيف السؤال...'}</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4 text-[#F0B775]" />
              <span>{mode === 'evaluate' ? 'افحص حلي الآن' : 'صنّف السؤال الآن'}</span>
            </>
          )}
        </button>
      </form>

      {/* Evaluation Results */}
      {evalResult && mode === 'evaluate' ? (
        <div className="space-y-5">
          {/* Top Score + Recommended Next Step */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <section className="rounded-3xl border border-[#4D3C82]/20 bg-gradient-to-bl from-[#4D3C82] to-[#362863] p-6 text-white shadow-[0_14px_34px_-14px_rgba(77,60,130,0.45)]">
              <p className="text-xs font-bold text-[#E4E0F5]">الدرجة الوزارية المتوقعة</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-cairo text-5xl font-black text-[#F0B775] tabular-nums">
                  {evalResult.decisions.rubric_score.scoreOutOf10}
                </span>
                <span className="text-lg font-bold text-white/75">/ 10</span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#E4E0F5]">
                {evalResult.decisions.rubric_score.topLevelLabel}
              </p>
              <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3 text-[11px] text-[#E4E0F5]">
                <span>وضوح الخطوات</span>
                <span className="font-bold text-[#F0B775] tabular-nums">
                  {evalResult.decisions.step_clarity.scoreOutOf10} / 10
                </span>
              </div>
            </section>

            {nextStep ? (
              <section className={`flex flex-col justify-between rounded-3xl border p-6 ${nextStep.tone}`}>
                <div className="space-y-2">
                  <span className="inline-flex rounded-full bg-white/70 px-3 py-1 text-[11px] font-bold">
                    الخطوة التالية الموصى بها
                  </span>
                  <h2 className="font-cairo text-xl font-black">{nextStep.label}</h2>
                  <p className="text-sm leading-relaxed opacity-90">{nextStep.desc}</p>
                </div>
                <Link
                  to={nextStep.to}
                  className="mt-5 inline-flex items-center justify-center gap-2 self-start rounded-xl bg-[#4D3C82] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#3E306B]"
                >
                  <span>{nextStep.cta}</span>
                  <ArrowLeft className="h-3.5 w-3.5" />
                </Link>
              </section>
            ) : null}
          </div>

          {/* Yes/No Checks */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NoulCard
              title="بداية الحل وطريقة اختيار القانون"
              positiveLabel="بداية صحيحة"
              negativeLabel="تحتاج مراجعة"
              value={evalResult.decisions.has_valid_start.noul}
              invert={false}
            />
            <NoulCard
              title="الحاجة لمراجعة أساسيات سابقة"
              positiveLabel="لا يوجد نقص أساسي"
              negativeLabel="ينصح بجسر الأساسيات"
              value={evalResult.decisions.needs_prerequisite_rescue.noul}
              invert={true}
            />
          </div>

          {/* Error Category Distribution */}
          <section className="rounded-3xl border border-[#E5E3F0] bg-white p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-cairo text-base font-black text-[#231B42]">تصنيف نوع الخطأ</h3>
              <span className="rounded-full bg-[#F5F3FB] px-3 py-1 text-xs font-bold text-[#4D3C82]">
                {ERROR_CATEGORY_LABELS[evalResult.decisions.error_category.choice] ||
                  evalResult.decisions.error_category.choice}
              </span>
            </div>
            <div className="space-y-3">
              {sortedEntries(evalResult.decisions.error_category.probabilities).map(([key, prob]) => {
                const label = ERROR_CATEGORY_LABELS[key as SolutionErrorCategory] || key;
                const isTop = key === evalResult.decisions.error_category.choice;
                return (
                  <ProbabilityBar
                    key={key}
                    label={label}
                    percent={pct(prob)}
                    highlight={isTop}
                  />
                );
              })}
            </div>
          </section>

          {/* Rubric Score Distribution */}
          <section className="rounded-3xl border border-[#E5E3F0] bg-white p-6">
            <h3 className="mb-4 font-cairo text-base font-black text-[#231B42]">
              توزيع احتمالات الدرجة الوزارية
            </h3>
            <div className="space-y-3">
              {Object.entries(evalResult.decisions.rubric_score.probabilities)
                .sort((a, b) => Number(b[0]) - Number(a[0]))
                .map(([idx, prob]) => {
                  const isTop = Number(idx) === evalResult.decisions.rubric_score.topLevelIndex;
                  const label =
                    evalResult.decisions.rubric_score.legend[idx] || `مستوى ${idx}`;
                  return (
                    <ProbabilityBar
                      key={idx}
                      label={label}
                      percent={pct(prob)}
                      highlight={isTop}
                    />
                  );
                })}
            </div>
          </section>
        </div>
      ) : null}

      {/* Staff Question Classification Results */}
      {classifyResult && mode === 'classify' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NoulCard
              title="يطابق أسلوب الامتحان الوزاري"
              positiveLabel="مطابق للوزاري"
              negativeLabel="غير مطابق"
              value={classifyResult.decisions.is_ministerial_style.noul}
              invert={false}
            />
            <NoulCard
              title="اكتمال معطيات السؤال"
              positiveLabel="معطيات كافية"
              negativeLabel="معطيات ناقصة"
              value={classifyResult.decisions.has_sufficient_info.noul}
              invert={false}
            />
          </div>

          <section className="rounded-3xl border border-[#E5E3F0] bg-white p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-cairo text-base font-black text-[#231B42]">تصنيف الفصل</h3>
              <span className="rounded-full bg-[#F5F3FB] px-3 py-1 text-xs font-bold text-[#4D3C82]">
                {TOPIC_LABELS[classifyResult.decisions.topic_category.choice] ||
                  classifyResult.decisions.topic_category.choice}
              </span>
            </div>
            <div className="space-y-3">
              {sortedEntries(classifyResult.decisions.topic_category.probabilities).map(([key, prob]) => (
                <ProbabilityBar
                  key={key}
                  label={TOPIC_LABELS[key as MathTopicCategory] || key}
                  percent={pct(prob)}
                  highlight={key === classifyResult.decisions.topic_category.choice}
                />
              ))}
            </div>
          </section>

          <section className="rounded-3xl border border-[#E5E3F0] bg-white p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-cairo text-base font-black text-[#231B42]">مستوى الصعوبة</h3>
              <span className="rounded-full bg-[#FDF4E7] px-3 py-1 text-xs font-bold text-[#7A4A0B]">
                {classifyResult.decisions.difficulty_score.topLevelLabel}
              </span>
            </div>
            <div className="space-y-3">
              {Object.entries(classifyResult.decisions.difficulty_score.probabilities)
                .sort((a, b) => Number(a[0]) - Number(b[0]))
                .map(([idx, prob]) => (
                  <ProbabilityBar
                    key={idx}
                    label={classifyResult.decisions.difficulty_score.legend[idx] || `مستوى ${idx}`}
                    percent={pct(prob)}
                    highlight={Number(idx) === classifyResult.decisions.difficulty_score.topLevelIndex}
                  />
                ))}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function NoulCard({
  title,
  positiveLabel,
  negativeLabel,
  value,
  invert,
}: {
  title: string;
  positiveLabel: string;
  negativeLabel: string;
  value: number;
  invert: boolean;
}) {
  const truePct = pct(value);
  const isGood = invert ? value < 0.5 : value >= 0.5;
  return (
    <div className="rounded-2xl border border-[#E5E3F0] bg-white p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-bold text-[#352C59]">{title}</span>
        {isGood ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1C5D3B]" />
        ) : (
          <ShieldAlert className="h-4 w-4 shrink-0 text-[#9A3C2E]" />
        )}
      </div>
      <div className="mt-3 flex items-baseline justify-between">
        <span className={`font-cairo text-sm font-black ${isGood ? 'text-[#1C5D3B]' : 'text-[#9A3C2E]'}`}>
          {isGood ? positiveLabel : negativeLabel}
        </span>
        <span className="font-mono text-xs font-bold text-[#4D3C82] tabular-nums">{truePct}%</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#ECEAF4]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isGood ? 'bg-[#1C5D3B]' : 'bg-[#D98A2B]'
          }`}
          style={{ width: `${truePct}%` }}
        />
      </div>
    </div>
  );
}

function ProbabilityBar({
  label,
  percent,
  highlight,
}: {
  label: string;
  percent: number;
  highlight: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className={highlight ? 'font-bold text-[#231B42]' : 'text-[#5E5875]'}>{label}</span>
        <span className={`font-mono tabular-nums ${highlight ? 'font-bold text-[#4D3C82]' : 'text-[#6B6682]'}`}>
          {percent}%
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#F0EEF7]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            highlight ? 'bg-[#4D3C82]' : 'bg-[#B9B3D9]'
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
