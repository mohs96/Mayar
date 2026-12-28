import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import {
  ActiveThinkingApiError,
  fetchPersonalMistakes,
  requestMistakeRetestPack,
  submitMistakeRetestResults,
} from '../../services/activeThinkingService';
import {
  MISTAKE_CATEGORY_LABELS_AR,
  type MistakeRetestQuestion,
  type MistakesListResponse,
} from '../../../shared/activeThinkingTypes';

type StatusFilter = 'all' | 'active' | 'improving' | 'eliminated';

export function MistakeJournalPanel() {
  const [data, setData] = useState<MistakesListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');

  // Retest session state
  const [retestLoading, setRetestLoading] = useState(false);
  const [retestQuestions, setRetestQuestions] = useState<MistakeRetestQuestion[]>([]);
  const [retestIdx, setRetestIdx] = useState(0);
  const [retestChoices, setRetestChoices] = useState<Record<string, number>>({});
  const [retestRevealed, setRetestRevealed] = useState<Record<string, boolean>>({});
  const [retestSubmitting, setRetestSubmitting] = useState(false);
  const [eliminatedBanner, setEliminatedBanner] = useState<number>(0);

  const loadMistakes = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchPersonalMistakes();
      setData(res);
    } catch (err: any) {
      setErrorMsg(
        err instanceof ActiveThinkingApiError
          ? err.message
          : err?.message || 'تعذر تحميل سجل الأخطاء الحيّ.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMistakes();
  }, []);

  const startRetest = async () => {
    setRetestLoading(true);
    setErrorMsg(null);
    setEliminatedBanner(0);
    try {
      const pack = await requestMistakeRetestPack({ maxCount: 4 });
      if (!pack.questions.length) {
        setErrorMsg('لا توجد أخطاء نشطة تحتاج اختباراً حالياً.');
        return;
      }
      setRetestQuestions(pack.questions);
      setRetestIdx(0);
      setRetestChoices({});
      setRetestRevealed({});
    } catch (err: any) {
      setErrorMsg(
        err instanceof ActiveThinkingApiError
          ? err.message
          : err?.message || 'تعذر توليد اختبار إغلاق الأخطاء.'
      );
    } finally {
      setRetestLoading(false);
    }
  };

  const finishRetest = async () => {
    const results = retestQuestions.map((q) => ({
      mistakeId: q.mistakeId,
      isCorrect: retestChoices[q.mistakeId] === q.correctOptionIndex,
    }));
    setRetestSubmitting(true);
    try {
      const res = await submitMistakeRetestResults(results);
      setData({ summary: res.summary, mistakes: res.updatedMistakes });
      setEliminatedBanner(res.eliminatedNowIds.length);
      setRetestQuestions([]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر حفظ نتيجة اختبار الأخطاء.');
    } finally {
      setRetestSubmitting(false);
    }
  };

  const filtered = (data?.mistakes || []).filter((m) =>
    filter === 'all' ? true : m.status === filter
  );

  const activeRetestQ = retestQuestions[retestIdx] || null;
  const activeChoice = activeRetestQ ? retestChoices[activeRetestQ.mistakeId] : undefined;
  const activeRevealed = activeRetestQ ? Boolean(retestRevealed[activeRetestQ.mistakeId]) : false;

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header & Summary Strip */}
      <div className="bg-white rounded-3xl border border-[#E7E3F3] p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-[#2D2352] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#4D3C82]" />
              سجل أخطائي الحيّ (التكرار المتباعد)
            </h2>
            <p className="text-xs text-[#6B628A] mt-0.5">
              يجمع أخطاءك تلقائياً من تصحيح الدفتر وتدريبات Quizlet ليُنهيها نهائياً باختبارات مستهدفة.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadMistakes()}
              className="p-2 rounded-xl border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA]"
              title="تحديث السجل"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={retestLoading || (data?.summary.activeCount || 0) + (data?.summary.improvingCount || 0) === 0}
              onClick={() => void startRetest()}
              className="px-4 py-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold flex items-center gap-2 transition disabled:opacity-50"
            >
              {retestLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4 text-[#F0B775]" />}
              اختبرني في أخطائي المستحقة الآن
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-center">
            <div className="text-2xl font-black text-rose-700">{data?.summary.activeCount ?? 0}</div>
            <div className="text-[11px] font-bold text-rose-900 mt-0.5">أخطاء نشطة</div>
          </div>
          <div className="rounded-2xl bg-[#FEF5E8] border border-[#F0B775]/60 p-3.5 text-center">
            <div className="text-2xl font-black text-[#945B1A]">{data?.summary.dueTodayCount ?? 0}</div>
            <div className="text-[11px] font-bold text-[#6D4211] mt-0.5">مستحقة اليوم</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 text-center">
            <div className="text-2xl font-black text-emerald-700">{data?.summary.eliminatedCount ?? 0}</div>
            <div className="text-[11px] font-bold text-emerald-900 mt-0.5">تم القضاء عليها ✓</div>
          </div>
        </div>

        {/* Top categories */}
        {data?.summary.topCategories && data.summary.topCategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-bold text-[#6B628A]">أكثر الأخطاء تكراراً:</span>
            {data.summary.topCategories.map((c) => (
              <span
                key={c.category}
                className="px-2.5 py-1 rounded-lg bg-[#F3F0FA] text-[#4D3C82] text-[11px] font-bold"
              >
                {c.labelAr} ({c.count})
              </span>
            ))}
          </div>
        )}
      </div>

      {eliminatedBanner > 0 && (
        <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-4 flex items-center gap-3 text-emerald-900 text-sm font-bold">
          <Sparkles className="w-5 h-5 text-emerald-600 shrink-0" />
          مبارك! تم القضاء على {eliminatedBanner} خطأ نهائياً ✓ وتحديث درجتك الوزارية المتوقعة.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs sm:text-sm font-bold text-rose-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          {errorMsg}
        </div>
      )}

      {/* Active Retest Session */}
      {activeRetestQ && (
        <div className="bg-white rounded-3xl border-2 border-[#4D3C82] p-5 sm:p-6 shadow-md space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-xl bg-[#4D3C82] text-white text-xs font-bold">
              تحدّي إغلاق الخطأ {retestIdx + 1} من {retestQuestions.length}
            </span>
            <span className="text-xs font-bold text-[#945B1A] bg-[#FEF5E8] px-2.5 py-1 rounded-lg">
              فخ مستهدف: {activeRetestQ.mistakeTitleAr}
            </span>
          </div>

          <div className="rounded-2xl bg-[#FAF9FE] border border-[#E7E3F3] p-4 text-sm sm:text-base font-semibold text-[#2D2352]">
            <MathMarkdown content={activeRetestQ.statement} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {activeRetestQ.options.map((opt, idx) => {
              const isSelected = activeChoice === idx;
              const isCorrectOpt = idx === activeRetestQ.correctOptionIndex;
              let cls = 'bg-white border-[#D8D2EB] text-[#2D2352] hover:bg-[#FAF9FE]';
              if (activeRevealed) {
                if (isCorrectOpt) cls = 'bg-emerald-50 border-emerald-500 text-emerald-900';
                else if (isSelected) cls = 'bg-rose-50 border-rose-400 text-rose-900';
              } else if (isSelected) {
                cls = 'bg-[#4D3C82] border-[#4D3C82] text-white';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={activeRevealed}
                  onClick={() => {
                    setRetestChoices((p) => ({ ...p, [activeRetestQ.mistakeId]: idx }));
                    setRetestRevealed((p) => ({ ...p, [activeRetestQ.mistakeId]: true }));
                  }}
                  className={`p-3.5 rounded-2xl border text-right text-sm transition ${cls}`}
                >
                  <MathMarkdown content={opt} />
                </button>
              );
            })}
          </div>

          {activeRevealed && (
            <div className="rounded-2xl bg-[#EFEBF9] p-4 text-xs sm:text-sm text-[#2D2352] space-y-1">
              <div className="font-black text-[#4D3C82]">
                {activeChoice === activeRetestQ.correctOptionIndex
                  ? 'أحسنت! تجاوزت الفخ بنجاح.'
                  : 'انتبه لهذا الفخ في المرة القادمة:'}
              </div>
              <MathMarkdown content={activeRetestQ.explanationAr} />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F0ECF8]">
            {retestIdx < retestQuestions.length - 1 ? (
              <button
                type="button"
                disabled={!activeRevealed}
                onClick={() => setRetestIdx((i) => i + 1)}
                className="px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs font-bold disabled:opacity-40"
              >
                السؤال التالي
              </button>
            ) : (
              <button
                type="button"
                disabled={!activeRevealed || retestSubmitting}
                onClick={() => void finishRetest()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
              >
                {retestSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                حفظ النتائج وتحديث السجل
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter pills & Mistake list */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all' as const, label: 'الكل' },
            { id: 'active' as const, label: 'نشطة' },
            { id: 'improving' as const, label: 'قيد التحسن' },
            { id: 'eliminated' as const, label: 'تم القضاء عليها ✓' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                filter === f.id
                  ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                  : 'bg-white text-[#4D3C82] border-[#D8D2EB] hover:bg-[#F3F0FA]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="py-12 text-center text-[#4D3C82] flex items-center justify-center gap-2 text-sm font-bold">
            <Loader2 className="w-5 h-5 animate-spin" />
            جاري تحميل سجل أخطائك...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-[#D8D2EB] p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <p className="text-sm font-bold text-[#2D2352]">لا توجد أخطاء مسجّلة في هذا التصنيف</p>
            <p className="text-xs text-[#6B628A]">
              عندما تصوّر حلك في الدفتر أو تخطئ في تدريب Quizlet، سيُسجَّل الخطأ هنا تلقائياً لنتابعه معاً.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((m) => {
              const statusBadge =
                m.status === 'eliminated'
                  ? { label: 'تم القضاء على الخطأ ✓', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                  : m.status === 'improving'
                  ? { label: 'قيد التحسن', cls: 'bg-sky-50 text-sky-700 border-sky-200' }
                  : { label: 'نشط — يحتاج تثبيت', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
              return (
                <div
                  key={m.id}
                  className="bg-white rounded-2xl border border-[#E7E3F3] p-4 shadow-sm space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${statusBadge.cls}`}>
                      {statusBadge.label}
                    </span>
                    <span className="text-[10px] font-bold text-[#6B628A] flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" />
                      تكرر {m.occurrences} مرة
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#4D3C82]">{m.lessonTitle}</div>
                  <h3 className="text-sm font-black text-[#2D2352]">{m.titleAr}</h3>
                  <div className="text-xs text-[#6B628A] space-y-1">
                    <div>
                      <strong className="text-rose-700">ما حدث: </strong>
                      {m.whatWentWrongAr}
                    </div>
                    <div>
                      <strong className="text-emerald-700">كيف تتجنبه: </strong>
                      {m.howToAvoidAr}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#F0ECF8] text-[10px] font-semibold text-[#807A99]">
                    <span>{MISTAKE_CATEGORY_LABELS_AR[m.category]}</span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      المراجعة القادمة: {m.nextRetestIso}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
