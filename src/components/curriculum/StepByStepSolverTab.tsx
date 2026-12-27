import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Eye,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  SolvedExampleCard,
  StructuredCurriculumTopic,
} from '../../lib/curriculum/iraqiMathChapters';
import { MathMarkdown } from '../ui/MathMarkdown';
import { cortexTelemetry } from '../../services/cortexTelemetry';

interface StepByStepSolverTabProps {
  topic: StructuredCurriculumTopic;
  chapterId: string;
  onAskTutorWithQuestion: (prompt: string) => void;
}

function SolverCard({
  example,
  index,
  topicId,
  chapterId,
  onAskTutorWithQuestion,
}: {
  example: SolvedExampleCard;
  index: number;
  topicId: string;
  chapterId: string;
  onAskTutorWithQuestion: (prompt: string) => void;
}) {
  const totalSteps = example.steps?.length || 0;
  const [revealedCount, setRevealedCount] = useState<number>(totalSteps > 0 ? 1 : 0);
  const [openWhyIds, setOpenWhyIds] = useState<Record<string, boolean>>({});
  const [showTrap, setShowTrap] = useState<boolean>(true);

  useEffect(() => {
    setRevealedCount(totalSteps > 0 ? 1 : 0);
    setOpenWhyIds({});
  }, [example.id, totalSteps]);

  const toggleWhy = (stepId: string) => {
    setOpenWhyIds((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const handleNextStep = () => {
    setRevealedCount((prev) => {
      const next = Math.min(totalSteps, prev + 1);
      cortexTelemetry.track('lesson_section_reread', {
        lessonId: topicId,
        chapterId,
        sectionIndex: index * 10 + next,
        dwellMs: 2500,
        scrollBackCount: 0,
      });
      return next;
    });
  };

  const handleRevealAll = () => {
    setRevealedCount(totalSteps);
  };

  const handleReset = () => {
    setRevealedCount(totalSteps > 0 ? 1 : 0);
    setOpenWhyIds({});
  };

  const allRevealed = revealedCount >= totalSteps;

  return (
    <article className="bg-white rounded-2xl border border-[#8B85C9]/20 overflow-hidden">
      <div className="p-5 sm:p-6 bg-[#F8F7FC]/65 border-b border-[#8B85C9]/15 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#4D3C82] text-white text-xs font-bold tabular-nums shrink-0">
              {index + 1}
            </span>
            <span className="text-xs font-bold text-[#4D3C82]">
              مثال محلول خطوة بخطوة
            </span>
          </div>

          {example.ministerialYear && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#F0B775]/25 text-[#5C3408] border border-[#F0B775]/45 tabular-nums">
              {example.ministerialYear.includes('وزاري')
                ? example.ministerialYear
                : `وزاري ${example.ministerialYear}`}
            </span>
          )}
        </div>

        <div className="text-[15.5px] font-medium leading-[1.85] text-[#1F1736]">
          <MathMarkdown content={example.question} />
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        {totalSteps === 0 ? (
          <p className="text-sm text-slate-500 text-center py-4">
            لم تُضف خطوات تفصيلية لهذا المثال بعد.
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span className="font-medium tabular-nums">
                معروض {revealedCount} من {totalSteps} خطوات
              </span>
              <div className="flex items-center gap-1.5">
                {Array.from({ length: totalSteps }).map((_, sIdx) => (
                  <span
                    key={sIdx}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      sIdx < revealedCount ? 'w-5 bg-[#4D3C82]' : 'w-2 bg-[#E3E0F2]'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {example.steps.slice(0, revealedCount).map((step, sIdx) => {
                const isWhyOpen = Boolean(openWhyIds[step.id]);
                return (
                  <div
                    key={step.id}
                    className="rounded-xl border border-[#8B85C9]/18 bg-[#FDFCFF] p-4 sm:p-5 space-y-3 transition-all duration-200"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#8B85C9]/15 text-[#4D3C82] text-xs font-bold tabular-nums shrink-0">
                          {sIdx + 1}
                        </span>
                        <h4 className="text-sm font-bold text-[#2A2048] truncate">
                          {step.title || `الخطوة ${sIdx + 1}`}
                        </h4>
                      </div>

                      {step.whyExplanation && (
                        <button
                          type="button"
                          onClick={() => toggleWhy(step.id)}
                          aria-expanded={isWhyOpen}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors shrink-0 cursor-pointer ${
                            isWhyOpen
                              ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                              : 'bg-white text-[#4D3C82] border-[#8B85C9]/30 hover:bg-[#F8F7FC]'
                          }`}
                        >
                          <Lightbulb className="w-3 h-3" />
                          لماذا هذه الخطوة؟
                          {isWhyOpen ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>

                    {step.mathLatex && (
                      <div
                        dir="ltr"
                        className="rounded-xl bg-white border border-slate-200/75 px-4 py-3 overflow-x-auto text-center text-[#1F1736]"
                      >
                        <MathMarkdown content={step.mathLatex} mathOnlyDisplay />
                      </div>
                    )}

                    {isWhyOpen && step.whyExplanation && (
                      <div className="rounded-xl bg-[#8B85C9]/8 border border-[#8B85C9]/20 px-4 py-3 text-xs sm:text-[13px] leading-relaxed text-[#352A5C]">
                        <MathMarkdown content={step.whyExplanation} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                {!allRevealed ? (
                  <>
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors cursor-pointer"
                    >
                      الخطوة التالية
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRevealAll}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#8B85C9]/30 bg-white text-[#4D3C82] text-xs font-semibold hover:bg-[#F8F7FC] transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      إظهار الحل الكامل
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#8B85C9]/30 bg-white text-[#4D3C82] text-xs font-semibold hover:bg-[#F8F7FC] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    إعادة الحل خطوة بخطوة
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  onAskTutorWithQuestion(
                    `اشرح لي بأسلوب مبسط فكرة هذا السؤال وخطوات حله:\n${example.question}`
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4D3C82] hover:underline cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                لم أفهم خطوة، اسأل المعلم الذكي
              </button>
            </div>
          </>
        )}

        {example.commonMistake && (
          <div className="rounded-xl bg-[#F0B775]/15 border border-[#F0B775]/45 p-4 mt-2">
            <button
              type="button"
              onClick={() => setShowTrap((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-start cursor-pointer"
              aria-expanded={showTrap}
            >
              <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#5C3408]">
                <AlertTriangle className="w-4 h-4 text-[#B86A14] shrink-0" />
                فخ وزاري شائع — انتبه!
              </span>
              {showTrap ? (
                <ChevronUp className="w-4 h-4 text-[#8A5010] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#8A5010] shrink-0" />
              )}
            </button>
            {showTrap && (
              <div className="mt-2.5 text-xs sm:text-[13.5px] leading-relaxed text-[#4A2B0A]">
                <MathMarkdown content={example.commonMistake} />
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export function StepByStepSolverTab({
  topic,
  chapterId,
  onAskTutorWithQuestion,
}: StepByStepSolverTabProps) {
  const [filterMinisterial, setFilterMinisterial] = useState<'all' | 'ministerial'>('all');

  const examples = topic.solvedExamples || [];
  const ministerialCount = examples.filter((e) => Boolean(e.ministerialYear?.trim())).length;
  const visible =
    filterMinisterial === 'ministerial'
      ? examples.filter((e) => Boolean(e.ministerialYear?.trim()))
      : examples;

  if (examples.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-10 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-[#F8F7FC] text-[#8B85C9] flex items-center justify-center mx-auto">
          <HelpCircle className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold font-cairo text-[#2A2048]">
          لا توجد أمثلة محلولة لهذا الموضوع بعد
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          يمكنك طلب مسألة وزارية محلولة خطوة بخطوة مباشرة من المعلم الذكي وسيرشدك عبر كل خطوة.
        </p>
        <button
          type="button"
          onClick={() =>
            onAskTutorWithQuestion(
              `أعطني سؤالاً وزارياً محلولاً خطوة بخطوة حول موضوع: ${topic.title}`
            )
          }
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          توليد مثال محلول عبر المعلم الذكي
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs sm:text-sm text-slate-600 tabular-nums">
          اكشف خطوات الحل تدريجياً لتعزيز الفهم قبل النظر إلى النتيجة النهائية.
        </p>

        {ministerialCount > 0 && (
          <div className="inline-flex items-center rounded-xl border border-[#8B85C9]/25 bg-white p-1">
            <button
              type="button"
              onClick={() => setFilterMinisterial('all')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                filterMinisterial === 'all'
                  ? 'bg-[#4D3C82] text-white'
                  : 'text-slate-600 hover:text-[#4D3C82]'
              }`}
            >
              الكل ({examples.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMinisterial('ministerial')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                filterMinisterial === 'ministerial'
                  ? 'bg-[#F0B775]/40 text-[#5C3408]'
                  : 'text-slate-600 hover:text-[#5C3408]'
              }`}
            >
              وزاريات ({ministerialCount})
            </button>
          </div>
        )}
      </div>

      <div className="space-y-5">
        {visible.map((example, idx) => (
          <SolverCard
            key={example.id}
            example={example}
            index={idx}
            topicId={topic.id}
            chapterId={chapterId}
            onAskTutorWithQuestion={onAskTutorWithQuestion}
          />
        ))}
      </div>
    </div>
  );
}
