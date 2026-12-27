import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  Loader2,
  RotateCcw,
  Target,
  XCircle,
} from 'lucide-react';
import {
  studentCurriculumService,
  type QuickCheckScoreRecord,
  type StudentQuickCheckItem,
} from '../../services/studentCurriculumService';
import { MathMarkdown } from '../ui/MathMarkdown';
import { cortexTelemetry } from '../../services/cortexTelemetry';

interface QuickCheckTabProps {
  topicId: string;
  topicTitle: string;
  chapterId: string;
  previousScore?: QuickCheckScoreRecord;
  onScoreRecorded: (score: number, total: number) => void;
}

const OPTION_LABELS = ['أ', 'ب', 'ج', 'د', 'هـ'];

export function QuickCheckTab({
  topicId,
  topicTitle,
  chapterId,
  previousScore,
  onScoreRecorded,
}: QuickCheckTabProps) {
  const [items, setItems] = useState<StudentQuickCheckItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const questionStartRef = useRef<number>(Date.now());

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg(null);
    setCurrentIdx(0);
    setSelectedIdx(null);
    setCorrectCount(0);
    setIsFinished(false);

    studentCurriculumService
      .getTopicQuickCheck(topicId, chapterId)
      .then((res) => {
        if (!cancelled) {
          setItems(res.items || []);
          questionStartRef.current = Date.now();
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err?.message || 'تعذر تحميل الاختبار السريع.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [topicId, chapterId]);

  const handleSelectOption = (idx: number) => {
    if (selectedIdx !== null || !items[currentIdx]) return;
    const q = items[currentIdx];
    const isCorrect = idx === q.correctIndex;
    const elapsedMs = Math.max(200, Date.now() - questionStartRef.current);

    setSelectedIdx(idx);
    if (isCorrect) {
      setCorrectCount((prev) => prev + 1);
    }

    cortexTelemetry.track('question_attempt_signal', {
      questionId: q.id,
      isCorrect,
      hesitationMs: Math.min(elapsedMs, 180_000),
      totalTimeMs: elapsedMs,
      hintUsed: false,
      source: 'question_view',
    });
  };

  const handleNext = () => {
    if (currentIdx + 1 >= items.length) {
      setIsFinished(true);
      onScoreRecorded(correctCount, items.length);
      return;
    }
    setCurrentIdx((prev) => prev + 1);
    setSelectedIdx(null);
    questionStartRef.current = Date.now();
  };

  const handleRestart = () => {
    setCurrentIdx(0);
    setSelectedIdx(null);
    setCorrectCount(0);
    setIsFinished(false);
    questionStartRef.current = Date.now();
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-12 flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#4D3C82] animate-spin" />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-8 text-center">
        <p className="text-sm text-red-700">{errorMsg}</p>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-10 text-center space-y-2.5">
        <div className="w-12 h-12 rounded-2xl bg-[#F8F7FC] text-[#8B85C9] flex items-center justify-center mx-auto">
          <Target className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold font-cairo text-[#2A2048]">
          لا توجد أسئلة تدريب سريع مفعّلة لهذا الدرس حالياً
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          جرّب مراجعة بطاقات القوانين والأمثلة المحلولة في «{topicTitle}» ريثما تُضاف أسئلة اختبار إضافية لهذا الفصل.
        </p>
      </div>
    );
  }

  if (isFinished) {
    const percent = Math.round((correctCount / items.length) * 100);
    return (
      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-8 sm:p-10 text-center space-y-5 max-w-xl mx-auto">
        <div className="w-16 h-16 rounded-full bg-[#4D3C82]/10 text-[#4D3C82] flex items-center justify-center mx-auto text-xl font-bold tabular-nums">
          {percent}%
        </div>
        <div className="space-y-1.5">
          <h3 className="text-xl font-bold font-cairo text-[#2A2048]">
            {percent >= 80
              ? 'أداء ممتاز ومتقن!'
              : percent >= 50
                ? 'تقدم جيد — خطوة إضافية نحو الإتقان'
                : 'مراجعة سريعة ستثبّت المفهوم'}
          </h3>
          <p className="text-sm text-slate-600 tabular-nums">
            أجبت بشكل صحيح على <strong>{correctCount}</strong> من أصل{' '}
            <strong>{items.length}</strong> أسئلة، وتم تسجيل نتيجتك في مؤشر إتقان الدرس.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRestart}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          إعادة الاختبار السريع
        </button>
      </div>
    );
  }

  const question = items[currentIdx];
  const answered = selectedIdx !== null;
  const isRight = selectedIdx === question.correctIndex;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="font-semibold text-[#4D3C82] tabular-nums">
          السؤال {currentIdx + 1} من {items.length}
        </span>
        <div className="flex items-center gap-3 tabular-nums">
          {previousScore && (
            <span>
              آخر نتيجة: <strong className="text-[#4D3C82]">{previousScore.score}/{previousScore.total}</strong>
            </span>
          )}
          <div className="flex items-center gap-1">
            {items.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i < currentIdx
                    ? 'w-5 bg-[#4D3C82]'
                    : i === currentIdx
                      ? 'w-7 bg-[#8B85C9]'
                      : 'w-2.5 bg-[#E6E3F4]'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-5 sm:p-7 space-y-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          {question.sourceLabel && (
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                question.isMinisterial
                  ? 'bg-[#F0B775]/20 text-[#5C3408] border-[#F0B775]/45'
                  : 'bg-[#F8F7FC] text-[#4D3C82] border-[#8B85C9]/25'
              }`}
            >
              {question.sourceLabel}
            </span>
          )}
          <span className="text-[11px] font-medium text-slate-400">
            {question.difficulty === 'easy'
              ? 'مستوى تأسيسي'
              : question.difficulty === 'hard'
                ? 'مستوى متقدم'
                : 'مستوى متوسط'}
          </span>
        </div>

        <div className="text-base sm:text-lg font-bold text-[#2A2048] leading-relaxed">
          <MathMarkdown content={question.prompt} />
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {question.options.map((opt, idx) => {
            const isSelected = selectedIdx === idx;
            const isCorrectOption = idx === question.correctIndex;
            let cardClass =
              'border-[#8B85C9]/22 bg-[#FDFCFF] hover:border-[#4D3C82]/50 hover:bg-[#F8F7FC] text-[#2A2048]';

            if (answered) {
              if (isCorrectOption) {
                cardClass = 'border-emerald-500/60 bg-emerald-50/70 text-emerald-950';
              } else if (isSelected && !isCorrectOption) {
                cardClass = 'border-red-400/70 bg-red-50/70 text-red-950';
              } else {
                cardClass = 'border-slate-200/70 bg-slate-50/60 text-slate-400';
              }
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={answered}
                onClick={() => handleSelectOption(idx)}
                className={`w-full text-start rounded-xl border px-4 py-3.5 flex items-center gap-3.5 transition-colors ${
                  answered ? 'cursor-default' : 'cursor-pointer'
                } ${cardClass}`}
              >
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-current/20 text-xs font-bold shrink-0">
                  {OPTION_LABELS[idx] || idx + 1}
                </span>
                <div className="flex-1 min-w-0 text-sm sm:text-[15px] overflow-x-auto">
                  <MathMarkdown
                    content={question.sourceType === 'formula' ? `$$${opt.replace(/^\$+|\$+$/g, '')}$$` : opt}
                    inline={question.sourceType !== 'formula'}
                  />
                </div>
                {answered && isCorrectOption && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                )}
                {answered && isSelected && !isCorrectOption && (
                  <XCircle className="w-5 h-5 text-red-500 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {answered && (
          <div
            className={`rounded-xl border p-4 space-y-1.5 ${
              isRight
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                : 'bg-[#F0B775]/15 border-[#F0B775]/45 text-[#4A2B0A]'
            }`}
          >
            <p className="text-xs font-bold">
              {isRight ? 'إجابة صحيحة — ممتاز!' : 'ليست الإجابة الصحيحة، إليك التوضيح:'}
            </p>
            <div className="text-xs sm:text-[13.5px] leading-relaxed">
              <MathMarkdown content={question.explanation} />
            </div>
          </div>
        )}

        {answered && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors cursor-pointer"
            >
              {currentIdx + 1 >= items.length ? 'عرض النتيجة' : 'السؤال التالي'}
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
