import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lightbulb,
  Loader2,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import {
  completePrerequisiteRescue,
  fetchPrerequisiteRescueCard,
  RescueExamApiError,
} from '../../services/rescueAndExamService';
import type {
  PrerequisiteRescueCard,
  PrerequisiteSkillId,
} from '../../../shared/rescueAndExamTypes';

interface PrerequisiteRescueModalProps {
  open: boolean;
  onClose: () => void;
  context: {
    skillId?: PrerequisiteSkillId;
    exerciseId?: string;
    mistakeCategory?: string;
    mistakeText?: string;
    statement?: string;
    lessonTitle?: string;
    unitId?: string;
    chapterId?: string;
    textbookId?: string;
  } | null;
  onRepaired?: (skillId: PrerequisiteSkillId) => void;
}

export function PrerequisiteRescueModal({
  open,
  onClose,
  context,
  onRepaired,
}: PrerequisiteRescueModalProps) {
  const [card, setCard] = useState<PrerequisiteRescueCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [drillChoices, setDrillChoices] = useState<Record<string, number>>({});
  const [completing, setCompleting] = useState(false);
  const [repairedDone, setRepairedDone] = useState(false);

  useEffect(() => {
    if (!open || !context) return;
    let alive = true;
    setLoading(true);
    setErrorMsg(null);
    setCard(null);
    setStep(1);
    setDrillChoices({});
    setRepairedDone(false);

    fetchPrerequisiteRescueCard({
      skillId: context.skillId,
      exerciseId: context.exerciseId,
      mistakeCategory: context.mistakeCategory,
      mistakeText: context.mistakeText,
      statement: context.statement,
      lessonTitle: context.lessonTitle,
    })
      .then((res) => {
        if (!alive) return;
        setCard(res);
      })
      .catch((err: any) => {
        if (!alive) return;
        setErrorMsg(
          err instanceof RescueExamApiError
            ? err.message
            : err?.message || 'تعذر تحميل جسر الأساسيات حالياً.'
        );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [open, context]);

  if (!open) return null;

  const allDrillsAnswered =
    card !== null && card.drills.length > 0 && card.drills.every((d) => drillChoices[d.id] !== undefined);
  const correctDrills =
    card?.drills.filter((d) => drillChoices[d.id] === d.correctOptionIndex).length || 0;

  const handleFinishRescue = async () => {
    if (!card) return;
    setCompleting(true);
    try {
      await completePrerequisiteRescue({
        skillId: card.skillId,
        skillTitleAr: card.titleAr,
        unitId: context?.unitId,
        chapterId: context?.chapterId,
        textbookId: context?.textbookId,
        correctDrills,
        totalDrills: card.drills.length,
      });
      setRepairedDone(true);
      onRepaired?.(card.skillId);
    } catch {
      setRepairedDone(true);
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-[#F0B775]/60">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-gradient-to-l from-[#FEF5E8] to-white border-b border-[#F0B775]/40 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F0B775]/30 text-[#945B1A] flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#2D2352]">
                جسر الأساسيات — إنقاذ 3 دقائق
              </h3>
              <p className="text-[11px] text-[#6D4211]">
                سدّ الفجوة الأساسية سريعاً ثم ارجع لسؤالك فوراً بدون تشتّت.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[#F3F0FA] text-[#4D3C82]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading && (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-[#4D3C82]">
              <Loader2 className="w-7 h-7 animate-spin" />
              <p className="text-xs sm:text-sm font-bold">جارٍ تجهيز الأساس الرياضي المناسب...</p>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs sm:text-sm font-bold text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          {card && repairedDone && (
            <div className="py-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h4 className="text-lg font-black text-[#2D2352]">
                تم سدّ الفجوة! ({correctDrills}/{card.drills.length}) ✓
              </h4>
              <p className="text-xs sm:text-sm text-[#6B628A] max-w-sm mx-auto">
                أصبح أساس «{card.titleAr}» جاهزاً في ذاكرتك الآن. ارجع وأكمل سؤالك بثقة!
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-6 py-3 rounded-2xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-sm font-bold inline-flex items-center gap-2"
              >
                ارجع كمّل سؤالك الآن ✓
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          )}

          {card && !repairedDone && (
            <>
              {/* Title & 3-step pills */}
              <div className="space-y-2">
                <div className="text-sm sm:text-base font-black text-[#2D2352]">
                  <MathMarkdown content={card.titleAr} />
                </div>
                <p className="text-xs text-[#6B628A]">{card.whyNeededAr}</p>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {[
                    { id: 1 as const, label: '1. القاعدة السريعة' },
                    { id: 2 as const, label: '2. مثال مصغّر' },
                    { id: 3 as const, label: '3. تمرينان للتثبيت' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStep(s.id)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold transition ${
                        step === s.id
                          ? 'bg-[#4D3C82] text-white shadow-sm'
                          : 'bg-[#F3F0FA] text-[#4D3C82]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 1: Rule + Memory Trick */}
              {step === 1 && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-[#FAF9FE] border border-[#E7E3F3] p-4 text-sm text-[#2D2352] leading-relaxed">
                    <MathMarkdown content={card.coreRuleMarkdown} />
                  </div>
                  {card.coreRuleLatex && (
                    <div className="rounded-2xl bg-white border-2 border-[#D8D0EF] p-4 text-center overflow-x-auto">
                      <MathMarkdown
                        content={`$$${card.coreRuleLatex.replace(/^\$\$|\$\$$/g, '')}$$`}
                      />
                    </div>
                  )}
                  <div className="rounded-2xl bg-[#FEF5E8] border border-[#F0B775]/60 p-3.5 text-xs sm:text-sm text-[#6D4211] flex items-start gap-2">
                    <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-[#945B1A]" />
                    <div>
                      <strong>حيلة التذكّر: </strong>
                      <MathMarkdown content={card.memoryTrickAr} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="w-full py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs sm:text-sm font-bold"
                  >
                    فهمت القاعدة — اعرض المثال المصغّر
                  </button>
                </div>
              )}

              {/* Step 2: Worked Example */}
              {step === 2 && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-[#FAF9FE] border border-[#E7E3F3] p-4 text-center overflow-x-auto">
                    <div className="text-[11px] font-bold text-[#6B628A] mb-2">مثال تطبيقي سريع:</div>
                    <MathMarkdown
                      content={`$$${card.workedExample.problemLatex.replace(/^\$\$|\$\$$/g, '')}$$`}
                    />
                  </div>
                  <div className="space-y-2">
                    {card.workedExample.steps.map((st, i) => (
                      <div
                        key={i}
                        className="rounded-xl bg-white border border-[#E7E3F3] p-3 space-y-1"
                      >
                        <div className="text-xs font-bold text-[#4D3C82]">
                          الخطوة {i + 1}: {st.labelAr}
                        </div>
                        <div className="overflow-x-auto text-center">
                          <MathMarkdown
                            content={`$$${st.mathLatex.replace(/^\$\$|\$\$$/g, '')}$$`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="w-full py-2.5 rounded-xl bg-[#4D3C82] text-white text-xs sm:text-sm font-bold"
                  >
                    الآن جرّب تمرينين للتثبيت (دقيقة واحدة)
                  </button>
                </div>
              )}

              {/* Step 3: 2 Instant Verification Drills */}
              {step === 3 && (
                <div className="space-y-4">
                  {card.drills.map((d, dIdx) => {
                    const chosen = drillChoices[d.id];
                    const answered = chosen !== undefined;
                    return (
                      <div
                        key={d.id}
                        className="rounded-2xl bg-[#FAF9FE] border border-[#E7E3F3] p-4 space-y-2.5"
                      >
                        <div className="text-xs sm:text-sm font-bold text-[#2D2352]">
                          {dIdx + 1}. <MathMarkdown content={d.statement} />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {d.options.map((opt, oi) => {
                            let cls = 'bg-white border-[#D8D2EB] text-[#2D2352] hover:bg-[#F3F0FA]';
                            if (answered) {
                              if (oi === d.correctOptionIndex)
                                cls = 'bg-emerald-50 border-emerald-500 text-emerald-900';
                              else if (chosen === oi)
                                cls = 'bg-rose-50 border-rose-400 text-rose-900';
                            }
                            return (
                              <button
                                key={oi}
                                type="button"
                                disabled={answered}
                                onClick={() => setDrillChoices((p) => ({ ...p, [d.id]: oi }))}
                                className={`p-2.5 rounded-xl border text-xs font-bold transition ${cls}`}
                              >
                                <MathMarkdown content={opt} />
                              </button>
                            );
                          })}
                        </div>
                        {answered && (
                          <div className="text-[11px] bg-white rounded-lg p-2.5 border border-[#E7E3F3] text-[#4D3C82]">
                            <MathMarkdown content={d.explanationAr} />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    disabled={!allDrillsAnswered || completing}
                    onClick={() => void handleFinishRescue()}
                    className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    {completing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    حفظ الإتقان والعودة لسؤالي
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
