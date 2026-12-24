import React, { useMemo, useState, useEffect } from 'react';
import {
  Eye,
  ListChecks,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Lightbulb,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Award,
  ArrowLeft,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import type {
  Question,
  StructuredMathSolution,
  StructuredSolutionStep,
  StructuredSolutionStage,
} from '../../types';
import { buildDisplaySolution, sanitizeInlineSvg } from '../../lib/solutionParser';
import { motion, AnimatePresence } from 'motion/react';
import { MathMarkdown } from '../ui/MathMarkdown';
import { Card } from '../ui/Card';
import { Button, cn } from '../ui/Button';
import { useTranslation, getLocalizedField } from '../../i18n';

interface StructuredSolutionViewProps {
  question: Question;
  defaultMode?: 'full' | 'step';
  className?: string;
}

function StepRow({
  step,
  index,
  showIndex = true,
}: {
  step: StructuredSolutionStep;
  index: number;
  showIndex?: boolean;
}) {
  const { t } = useTranslation();
  const [noteOpen, setNoteOpen] = useState(false);

  const badgeClass =
    step.accent === 'rule'
      ? 'miyar-math-rule border'
      : step.accent === 'result'
        ? 'miyar-math-answer border'
        : 'miyar-math-transform border';

  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="rounded-xl border border-border-hairline bg-surface-card p-3.5 sm:p-4 space-y-2.5 transition-colors"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {showIndex && (
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800 border border-border-hairline text-xs font-extrabold tabular-nums text-slate-700 dark:text-slate-200">
              {index + 1}
            </span>
          )}
          {step.annotation && (
            <span
              className={cn(
                'inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-bold leading-snug',
                badgeClass
              )}
            >
              <MathMarkdown content={step.annotation} inline />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {step.equationLabel && (
            <span
              dir="ltr"
              className="inline-flex items-center rounded-md border border-border-hairline bg-surface-subtle px-2 py-0.5 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300"
            >
              {step.equationLabel}
            </span>
          )}
          {step.highlightNote && step.mathLatex && (
            <button
              type="button"
              onClick={() => setNoteOpen((v) => !v)}
              aria-expanded={noteOpen}
              className="inline-flex items-center gap-1 rounded-md border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 cursor-pointer"
            >
              <Lightbulb className="h-3 w-3 shrink-0" />
              <span>{t('mathUi.noteLabel')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pure LTR KaTeX math line */}
      {step.mathLatex && step.mathLatex.trim().length > 0 && (
        <div
          dir="ltr"
          className="miyar-math-step-line overflow-x-auto rounded-lg border border-border-hairline bg-surface-subtle px-3.5 py-2.5 text-left text-slate-900 dark:text-slate-100"
        >
          <MathMarkdown content={step.mathLatex} mathOnlyDisplay />
        </div>
      )}

      {/* Prose-only step (when mathLatex is empty) */}
      {!step.mathLatex && step.highlightNote && (
        <div className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
          <MathMarkdown content={step.highlightNote} />
        </div>
      )}

      {/* Expandable note attached to a math step */}
      <AnimatePresence initial={false}>
        {step.mathLatex && step.highlightNote && noteOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="miyar-math-rule rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed">
              <MathMarkdown content={step.highlightNote} inline />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

export function StructuredSolutionView({
  question,
  defaultMode = 'full',
  className,
}: StructuredSolutionViewProps) {
  const { t, language } = useTranslation();
  const localizedSolution = getLocalizedField(question.solution, question.solutionEn, language);
  const localizedExplanation = getLocalizedField(question.explanation, question.explanationEn, language);
  const structured = useMemo<StructuredMathSolution | null>(
    () => buildDisplaySolution(question),
    [question]
  );

  const sanitizedSvg = useMemo(
    () => sanitizeInlineSvg(structured?.diagramSvg),
    [structured?.diagramSvg]
  );

  const [viewMode, setViewMode] = useState<'full' | 'step'>(defaultMode);
  const [activeMethodIdx, setActiveMethodIdx] = useState(0);
  const [revealedCount, setRevealedCount] = useState(1);
  const [strategyOpen, setStrategyOpen] = useState(true);
  const [mistakesOpen, setMistakesOpen] = useState(false);
  const [rubricOpen, setRubricOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Reset step state when question or active method changes
  useEffect(() => {
    setRevealedCount(1);
  }, [question.id, activeMethodIdx]);

  // Compute total steps for the active view (used in step-by-step mode)
  const totalSteps = useMemo(() => {
    if (!structured) return 0;
    if (
      structured.template === 'sequential_steps' &&
      Array.isArray(structured.methods) &&
      structured.methods.length > 0
    ) {
      const m = structured.methods[Math.min(activeMethodIdx, structured.methods.length - 1)];
      return m?.steps?.length || 0;
    }
    if (Array.isArray(structured.stages) && structured.stages.length > 0) {
      return structured.stages.reduce((acc, st) => acc + (st.steps?.length || 0), 0);
    }
    if (Array.isArray(structured.methods) && structured.methods.length > 0) {
      const m = structured.methods[Math.min(activeMethodIdx, structured.methods.length - 1)];
      return m?.steps?.length || 0;
    }
    return 0;
  }, [structured, activeMethodIdx]);

  const allRevealed = viewMode === 'full' || totalSteps === 0 || revealedCount >= totalSteps;

  const handleCopySolution = async () => {
    const text = String(localizedSolution || '').trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in iframe
    }
  };

  // Compute remaining reveal budget per stage when in step-by-step mode
  const renderStages = (stages: StructuredSolutionStage[], isRatesLayout: boolean) => {
    let cumulative = 0;
    const gridClass =
      !isRatesLayout && stages.length >= 2 && stages.length <= 3
        ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
        : 'space-y-4';

    return (
      <div className={gridClass}>
        {stages.map((stage, sIdx) => {
          const stageStart = cumulative;
          const stageLen = stage.steps?.length || 0;
          cumulative += stageLen;

          const visibleInStage =
            viewMode === 'full'
              ? stage.steps
              : stage.steps.slice(0, Math.max(0, revealedCount - stageStart));

          if (viewMode === 'step' && visibleInStage.length === 0) {
            return null;
          }

          return (
            <React.Fragment key={`${stage.title}-${sIdx}`}>
              <div className="rounded-2xl border border-border-hairline bg-surface-card p-4 sm:p-5 space-y-3.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border-hairline">
                  <div className="flex items-center gap-2 min-w-0">
                    {stage.badge && (
                      <span className="inline-flex items-center rounded-md bg-primary-50 dark:bg-primary-500/15 border border-primary-200/70 dark:border-primary-500/30 px-2 py-0.5 text-[11px] font-bold text-primary-700 dark:text-primary-300 shrink-0">
                        {stage.badge}
                      </span>
                    )}
                    <h4 className="font-cairo font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                      {stage.title}
                    </h4>
                  </div>
                </div>

                <ol className="space-y-2.5">
                  {visibleInStage.map((step, idx) => (
                    <StepRow key={step.id || `${sIdx}-${idx}`} step={step} index={idx} />
                  ))}
                </ol>
              </div>

              {/* Connector pill between stages */}
              {stage.connectorToNext &&
                (viewMode === 'full' || revealedCount >= cumulative) && (
                  <div
                    className={cn(
                      'flex items-center justify-center py-1',
                      !isRatesLayout && stages.length >= 2 && stages.length <= 3
                        ? 'md:col-span-2'
                        : ''
                    )}
                  >
                    <div className="miyar-math-rule inline-flex flex-wrap items-center justify-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                      <ArrowLeft className="h-3.5 w-3.5 shrink-0 ltr:rotate-180" />
                      <MathMarkdown content={stage.connectorToNext} inline />
                    </div>
                  </div>
                )}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  const hasCommonMistakes =
    Array.isArray(question.commonMistakeGuidance) && question.commonMistakeGuidance.length > 0;
  const hasRubric = Array.isArray(question.rubricSteps) && question.rubricSteps.length > 0;

  return (
    <Card
      className={cn(
        'overflow-hidden',
        className
      )}
    >
      {/* Top Toolbar */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-border-hairline bg-surface-subtle/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="h-4.5 w-4.5 text-primary-600 dark:text-primary-400 shrink-0" />
          <h3 className="font-cairo font-extrabold text-base sm:text-lg text-slate-900 dark:text-white truncate">
            {t('mathUi.detailedSolutionTitle')}
          </h3>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {structured && totalSteps > 1 && (
            <div
              className="inline-flex rounded-xl border border-border-hairline bg-surface-card p-0.5"
              role="group"
              aria-label={t('mathUi.viewModeAria')}
            >
              <button
                type="button"
                onClick={() => setViewMode('full')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer',
                  viewMode === 'full'
                    ? 'bg-primary-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-surface-subtle'
                )}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{t('questions.fullSolutionView')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('step')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer',
                  viewMode === 'step'
                    ? 'bg-primary-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-surface-subtle'
                )}
              >
                <ListChecks className="h-3.5 w-3.5" />
                <span>{t('questions.stepByStepView')}</span>
              </button>
            </div>
          )}

          {localizedSolution && (
            <button
              type="button"
              onClick={handleCopySolution}
              aria-label={t('mathUi.copySolutionAria')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-hairline bg-surface-card text-slate-600 dark:text-slate-300 hover:text-primary-700 hover:border-primary-300 transition-colors cursor-pointer"
              title={t('mathUi.copySolutionAria')}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Main Content Body */}
      <div className="p-4 sm:p-6 space-y-5">
        {/* Amber Collapsible Strategy Bar */}
        {structured && (structured.strategySummary || (structured.strategyFlow && structured.strategyFlow.length > 0)) && (
          <div className="miyar-math-rule rounded-xl border overflow-hidden">
            <button
              type="button"
              onClick={() => setStrategyOpen((v) => !v)}
              aria-expanded={strategyOpen}
              className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm font-bold cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Lightbulb className="h-4 w-4 shrink-0" />
                <span>{t('questions.strategyTitle')}</span>
              </span>
              {strategyOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 opacity-75" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 opacity-75" />
              )}
            </button>
            {strategyOpen && (
              <div className="px-4 pb-3.5 pt-1 space-y-2.5 border-t border-amber-200/50 dark:border-amber-500/20">
                {structured.strategySummary && (
                  <div className="text-xs sm:text-sm leading-relaxed">
                    <MathMarkdown content={structured.strategySummary} inline />
                  </div>
                )}
                {Array.isArray(structured.strategyFlow) && structured.strategyFlow.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {structured.strategyFlow.map((chip, cIdx) => (
                      <React.Fragment key={`${chip}-${cIdx}`}>
                        <span className="inline-flex items-center rounded-lg bg-white/80 dark:bg-slate-900/60 border border-amber-200/80 dark:border-amber-500/30 px-2.5 py-1 text-xs font-bold">
                          <MathMarkdown content={chip} inline />
                        </span>
                        {cIdx < structured.strategyFlow!.length - 1 && (
                          <ArrowLeft className="h-3.5 w-3.5 opacity-60 shrink-0 ltr:rotate-180" />
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Step-by-step progress strip */}
        {structured && viewMode === 'step' && totalSteps > 1 && (
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {t('mathUi.visibleSteps', { shown: Math.min(revealedCount, totalSteps), total: totalSteps })}
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden max-w-[240px]">
              <div
                className="h-full rounded-full bg-primary-500 transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((revealedCount / totalSteps) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Adaptive Templates OR Clean Legacy Fallback */}
        {!structured ? (
          <div className="rounded-xl border border-border-hairline bg-surface-subtle/50 p-4 sm:p-5 text-slate-900 dark:text-slate-100 leading-relaxed">
            <MathMarkdown
              content={localizedSolution || t('mathUi.noDetailedSolution')}
            />
          </div>
        ) : structured.template === 'word_problem_rates' ? (
          /* Template C: Word Problem & Related Rates (12-col desktop split) */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {Array.isArray(structured.givens) && structured.givens.length > 0 && (
              <aside className="lg:col-span-4 lg:sticky lg:top-4 miyar-math-given rounded-2xl border p-4 space-y-3">
                <h4 className="font-cairo font-extrabold text-sm flex items-center gap-2">
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span>{t('questions.givensTitle')}</span>
                </h4>
                <dl className="space-y-2">
                  {structured.givens.map((g, gIdx) => (
                    <div
                      key={`${g.symbol}-${gIdx}`}
                      className={cn(
                        'rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs',
                        g.isTarget
                          ? 'bg-amber-50 dark:bg-amber-500/20 border-amber-300 dark:border-amber-500/40 text-amber-950 dark:text-amber-100 font-bold'
                          : 'bg-white/80 dark:bg-slate-900/60 border-sky-200/70 dark:border-sky-500/25'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{g.label}</div>
                        <div dir="ltr" className="text-left font-mono text-[11px] opacity-85">
                          <MathMarkdown content={g.symbol} inline />
                        </div>
                      </div>
                      <div
                        dir="ltr"
                        className="shrink-0 font-mono font-bold text-left rounded-md bg-white/90 dark:bg-slate-900 px-2 py-0.5 border border-border-hairline"
                      >
                        <MathMarkdown content={g.value} inline />
                      </div>
                    </div>
                  ))}
                </dl>
              </aside>
            )}

            <div
              className={
                Array.isArray(structured.givens) && structured.givens.length > 0
                  ? 'lg:col-span-8 space-y-4'
                  : 'lg:col-span-12 space-y-4'
              }
            >
              {Array.isArray(structured.stages) && structured.stages.length > 0
                ? renderStages(structured.stages, true)
                : Array.isArray(structured.methods) && structured.methods[0] && (
                    <ol className="space-y-2.5">
                      {(viewMode === 'full'
                        ? structured.methods[0].steps
                        : structured.methods[0].steps.slice(0, revealedCount)
                      ).map((step, idx) => (
                        <StepRow key={step.id || idx} step={step} index={idx} />
                      ))}
                    </ol>
                  )}
            </div>
          </div>
        ) : structured.template === 'multi_stage_linked' &&
          Array.isArray(structured.stages) &&
          structured.stages.length > 0 ? (
          /* Template B: Multi-Stage Linked (Conic Sections etc.) */
          <div className="space-y-4">
            {sanitizedSvg && (
              <div
                className="rounded-2xl border border-border-hairline bg-white dark:bg-slate-900 p-4 overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
              />
            )}
            {renderStages(structured.stages, false)}
          </div>
        ) : structured.template === 'concept_summary' &&
          Array.isArray(structured.stages) &&
          structured.stages.length > 0 ? (
          /* Template D: Concept Summary */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {structured.stages.map((st, sIdx) => (
              <div
                key={`${st.title}-${sIdx}`}
                className="rounded-2xl border border-border-hairline bg-surface-subtle/50 p-4 space-y-3"
              >
                <h4 className="font-cairo font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                  {st.title}
                </h4>
                <ol className="space-y-2">
                  {st.steps.map((step, idx) => (
                    <StepRow
                      key={step.id || idx}
                      step={step}
                      index={idx}
                      showIndex={false}
                    />
                  ))}
                </ol>
              </div>
            ))}
          </div>
        ) : (
          /* Template A: Sequential Steps (with optional multi-method tabs) */
          <div className="space-y-4">
            {Array.isArray(structured.methods) && structured.methods.length > 1 && (
              <div className="flex flex-wrap gap-2 border-b border-border-hairline pb-3">
                {structured.methods.map((method, mIdx) => {
                  const active = mIdx === activeMethodIdx;
                  return (
                    <button
                      key={`${method.label}-${mIdx}`}
                      type="button"
                      onClick={() => setActiveMethodIdx(mIdx)}
                      className={cn(
                        'rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer',
                        active
                          ? 'bg-primary-600 text-white border-primary-600'
                          : 'bg-surface-subtle border-border-hairline text-slate-700 dark:text-slate-200 hover:border-primary-300'
                      )}
                    >
                      {method.label}
                    </button>
                  );
                })}
              </div>
            )}

            {Array.isArray(structured.methods) && structured.methods.length > 0 && (
              <ol className="space-y-2.5">
                {(() => {
                  const activeMethod =
                    structured.methods[
                      Math.min(activeMethodIdx, structured.methods.length - 1)
                    ];
                  const steps =
                    viewMode === 'full'
                      ? activeMethod.steps
                      : activeMethod.steps.slice(0, revealedCount);
                  return steps.map((step, idx) => (
                    <StepRow key={step.id || idx} step={step} index={idx} />
                  ));
                })()}
              </ol>
            )}
          </div>
        )}

        {/* Step-by-step Navigation Controls */}
        {structured && viewMode === 'step' && totalSteps > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRevealedCount((c) => Math.max(1, c - 1))}
                disabled={revealedCount <= 1}
                className="gap-1 text-xs font-bold"
              >
                <ChevronRight className="h-3.5 w-3.5 ltr:rotate-180" />
                <span>{t('questions.previousStep')}</span>
              </Button>
              {!allRevealed ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setRevealedCount((c) => Math.min(totalSteps, c + 1))}
                  className="gap-1 text-xs font-bold"
                >
                  <span>{t('questions.nextStep')}</span>
                  <ChevronLeft className="h-3.5 w-3.5 ltr:rotate-180" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRevealedCount(1)}
                  className="gap-1 text-xs font-bold"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('mathUi.restart')}</span>
                </Button>
              )}
            </div>

            {!allRevealed && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRevealedCount(totalSteps)}
                className="text-xs font-bold text-primary-700 dark:text-primary-300"
              >
                {t('mathUi.revealAllWithCount', { count: totalSteps })}
              </Button>
            )}
          </div>
        )}

        {/* Prominent Emerald Final Answer Banner */}
        <AnimatePresence>
          {allRevealed &&
            (structured?.finalAnswerLatex || structured?.finalAnswerText) && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="miyar-math-answer rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="flex items-center gap-2 shrink-0">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span className="font-cairo font-extrabold text-sm">{t('questions.finalAnswer')}</span>
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  {structured.finalAnswerLatex && (
                    <div
                      dir="ltr"
                      className="miyar-math-step-line overflow-x-auto text-left font-bold"
                    >
                      <MathMarkdown content={structured.finalAnswerLatex} mathOnlyDisplay />
                    </div>
                  )}
                  {structured.finalAnswerText && (
                    <div className="text-sm font-bold leading-relaxed">
                      <MathMarkdown content={structured.finalAnswerText} inline />
                    </div>
                  )}
                </div>
              </motion.div>
            )}
        </AnimatePresence>

        {/* Additional explanation note if present */}
        {localizedExplanation && localizedExplanation.trim().length > 0 && (
          <div className="rounded-xl border border-border-hairline bg-surface-subtle/60 p-4 text-xs sm:text-sm text-slate-700 dark:text-slate-200 space-y-1">
            <div className="font-bold text-slate-900 dark:text-white">{t('mathUi.educationalNoteLabel')}</div>
            <MathMarkdown content={localizedExplanation} />
          </div>
        )}

        {/* Collapsible Common Mistakes Drawer */}
        {hasCommonMistakes && (
          <div className="rounded-xl border border-rose-200/80 dark:border-rose-500/30 bg-rose-50/40 dark:bg-rose-500/10 overflow-hidden">
            <button
              type="button"
              onClick={() => setMistakesOpen((v) => !v)}
              aria-expanded={mistakesOpen}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-bold text-rose-800 dark:text-rose-200 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{t('mathUi.commonMistakesCount', { count: question.commonMistakeGuidance!.length })}</span>
              </span>
              {mistakesOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {mistakesOpen && (
              <div className="px-4 pb-4 space-y-2.5 border-t border-rose-200/50 dark:border-rose-500/20 pt-3">
                {question.commonMistakeGuidance!.map((m, i) => (
                  <div
                    key={i}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-rose-100 dark:border-rose-500/20 p-3 text-xs space-y-1"
                  >
                    <div className="font-bold text-rose-800 dark:text-rose-300">{m.title}</div>
                    <div className="text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{t('mathUi.wrongLabel')} </span>
                      <MathMarkdown content={m.wrongPattern} inline />
                    </div>
                    <div className="text-emerald-700 dark:text-emerald-300">
                      <span className="font-semibold">{t('mathUi.rightLabel')} </span>
                      <MathMarkdown content={m.correctionGuide} inline />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Rubric Marks Distribution Drawer */}
        {hasRubric && (
          <div className="rounded-xl border border-border-hairline bg-surface-subtle/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setRubricOpen((v) => !v)}
              aria-expanded={rubricOpen}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Award className="h-4 w-4 text-primary-600 shrink-0" />
                <span>{t('questions.rubricTitle')}</span>
              </span>
              {rubricOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {rubricOpen && (
              <div className="px-4 pb-3 pt-2 border-t border-border-hairline space-y-1.5">
                {question.rubricSteps!.map((rs, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 text-xs py-1 border-b border-border-hairline/60 last:border-b-0"
                  >
                    <span className="text-slate-700 dark:text-slate-200">{rs.stepTitle}</span>
                    <span className="font-bold tabular-nums text-primary-700 dark:text-primary-300 shrink-0">
                      {t('mathUi.marksUnit', { count: rs.marks })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Subtle Minimal Footer */}
      <div className="px-5 py-2.5 border-t border-border-hairline bg-surface-subtle/40 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>{structured?.footerCredit || t('mathUi.footerBrand')}</span>
        <span>{t('mathUi.footerCurriculum')}</span>
      </div>
    </Card>
  );
}
