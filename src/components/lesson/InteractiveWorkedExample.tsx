import React, { useState, useMemo, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ListChecks,
  AlertTriangle,
  CheckCircle2,
  Lightbulb,
  RotateCcw,
} from 'lucide-react';
import type {
  ProgressiveWorkedExample,
  LessonWorkedExample,
  WorkedExampleStep,
} from '../../types';
import { MathMarkdown } from '../ui/MathMarkdown';
import { useTranslation } from '../../i18n';

interface InteractiveWorkedExampleProps {
  examples?: ProgressiveWorkedExample[];
  legacyExample?: LessonWorkedExample;
  defaultMode?: 'full' | 'step';
  compact?: boolean;
}

const LEVEL_META: Record<
  ProgressiveWorkedExample['level'],
  { labelKey: string; badgeClass: string; subtitleKey: string }
> = {
  starter: {
    labelKey: 'lessonView.workedExample.starter',
    badgeClass:
      'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
    subtitleKey: 'lessonView.workedExample.starterSub',
  },
  textbook: {
    labelKey: 'lessonView.workedExample.textbook',
    badgeClass:
      'bg-primary-50 dark:bg-primary-500/15 text-primary-700 dark:text-primary-300 border-primary-200 dark:border-primary-500/30',
    subtitleKey: 'lessonView.workedExample.textbookSub',
  },
  ministerial_level: {
    labelKey: 'lessonView.workedExample.ministerialLevel',
    badgeClass:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    subtitleKey: 'lessonView.workedExample.ministerialSub',
  },
};

function convertLegacyExample(
  legacy: LessonWorkedExample,
  t: (key: string, params?: Record<string, string | number>) => string
): ProgressiveWorkedExample {
  const steps: WorkedExampleStep[] = (legacy.steps || []).map((st, idx) => ({
    stepNumber: Number(st.stepNumber) || idx + 1,
    stageLabel: st.action || t('lessonView.workedExample.stepLabel', { index: idx + 1 }),
    mathLatex: st.math || '',
    whyIraqi: st.why || '',
  }));

  return {
    id: 'legacy-worked-example',
    level: 'textbook',
    title: legacy.title || t('lessonView.workedExample.legacyTitle'),
    problem: legacy.problem,
    steps,
    result: legacy.result || '',
  };
}

export function InteractiveWorkedExample({
  examples,
  legacyExample,
  defaultMode = 'step',
  compact = false,
}: InteractiveWorkedExampleProps) {
  const { t } = useTranslation();
  const list = useMemo<ProgressiveWorkedExample[]>(() => {
    if (Array.isArray(examples) && examples.length > 0) {
      return examples;
    }
    if (legacyExample && legacyExample.problem) {
      return [convertLegacyExample(legacyExample, t)];
    }
    return [];
  }, [examples, legacyExample, t]);

  const [activeIdx, setActiveIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'full' | 'step'>(defaultMode);
  const [revealedCount, setRevealedCount] = useState(1);

  const safeIdx = Math.min(activeIdx, Math.max(0, list.length - 1));
  const current = list[safeIdx];
  const totalSteps = current?.steps?.length || 0;

  useEffect(() => {
    setRevealedCount(1);
  }, [safeIdx, list.length]);

  if (!current) {
    return null;
  }

  const meta = LEVEL_META[current.level] || LEVEL_META.textbook;
  const displayLabel =
    current.level === 'ministerial_level'
      ? current.label || t('lessonView.workedExample.ministerialLevel')
      : current.label || t(meta.labelKey);
  const visibleSteps =
    viewMode === 'full' ? current.steps : current.steps.slice(0, revealedCount);
  const allRevealed = viewMode === 'full' || revealedCount >= totalSteps;

  return (
    <section
      className={`rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden ${
        compact ? '' : 'shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
      }`}
    >
      {/* Header & Level Switcher */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${meta.badgeClass}`}
            >
              {displayLabel}
            </span>
            <h4 className="font-cairo font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
              {current.title || t('lessonView.workedExample.defaultTitle')}
            </h4>
          </div>

          {/* Mode Toggle */}
          {totalSteps > 1 && (
            <div
              className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
              role="group"
              aria-label={t('lessonView.workedExample.viewGroupAria')}
            >
              <button
                type="button"
                onClick={() => setViewMode('step')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === 'step'
                    ? 'bg-primary-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ListChecks className="h-3.5 w-3.5" />
                <span>{t('lessonView.workedExample.stepMode')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('full')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === 'full'
                    ? 'bg-primary-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{t('lessonView.workedExample.fullMode')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Progressive Example Tabs */}
        {list.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {list.map((ex, idx) => {
              const exMeta = LEVEL_META[ex.level] || LEVEL_META.textbook;
              const active = idx === safeIdx;
              const tabText =
                ex.level === 'ministerial_level'
                  ? ex.label || t('lessonView.workedExample.ministerialLevel')
                  : ex.label || t(exMeta.labelKey);
              return (
                <button
                  key={ex.id || `${ex.level}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-500/20 text-primary-800 dark:text-primary-200'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <span className="tabular-nums opacity-70">{idx + 1}.</span>
                  <span>{tabText}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Problem Statement */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">
            {t('lessonView.workedExample.problemTitle')}
          </div>
          <div className="text-sm sm:text-base font-medium text-slate-900 dark:text-white leading-relaxed">
            <MathMarkdown content={current.problem} />
          </div>
        </div>

        {/* Step Progress Indicator in Interactive Mode */}
        {viewMode === 'step' && totalSteps > 1 && (
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {t('lessonView.workedExample.revealedProgress', {
                shown: Math.min(revealedCount, totalSteps),
                total: totalSteps,
              })}
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden max-w-[220px]">
              <div
                className="h-full rounded-full bg-primary-500 transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((revealedCount / totalSteps) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Steps List */}
        {visibleSteps.length > 0 && (
          <ol className="space-y-3">
            {visibleSteps.map((step, idx) => (
              <li
                key={`${step.stepNumber}-${idx}`}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary-600 text-white text-xs font-extrabold tabular-nums">
                    {step.stepNumber || idx + 1}
                  </span>
                  <h5 className="font-cairo font-bold text-sm text-slate-900 dark:text-white">
                    {step.stageLabel}
                  </h5>
                </div>

                {step.mathLatex && step.mathLatex.trim().length > 0 && (
                  <div
                    dir="ltr"
                    className="miyar-math-card-box overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 text-center text-slate-900 dark:text-slate-100"
                  >
                    <MathMarkdown content={step.mathLatex} mathOnlyDisplay />
                  </div>
                )}

                {step.whyIraqi && (
                  <div className="flex items-start gap-2 rounded-lg border border-sky-200/70 dark:border-sky-500/25 bg-sky-50/60 dark:bg-sky-500/10 px-3.5 py-2.5 text-xs sm:text-sm text-sky-950 dark:text-sky-100 leading-relaxed">
                    <Lightbulb className="h-4 w-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-300" />
                    <div>
                      <span className="font-extrabold me-1.5">{t('lessonView.workedExample.whyLabel')}</span>
                      <MathMarkdown content={step.whyIraqi} inline />
                    </div>
                  </div>
                )}

                {step.watchOut && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                    <div>
                      <span className="font-extrabold me-1.5">{t('lessonView.workedExample.watchOutLabel')}</span>
                      <MathMarkdown content={step.watchOut} inline />
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}

        {/* Interactive Controls */}
        {viewMode === 'step' && totalSteps > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRevealedCount((c) => Math.max(1, c - 1))}
                disabled={revealedCount <= 1}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5 ltr:rotate-180" />
                <span>{t('lessonView.workedExample.prevStep')}</span>
              </button>
              {!allRevealed ? (
                <button
                  type="button"
                  onClick={() => setRevealedCount((c) => Math.min(totalSteps, c + 1))}
                  className="inline-flex items-center gap-1 rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  <span>{t('lessonView.workedExample.nextStep')}</span>
                  <ChevronLeft className="h-3.5 w-3.5 ltr:rotate-180" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setRevealedCount(1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('lessonView.workedExample.restart')}</span>
                </button>
              )}
            </div>

            {!allRevealed && (
              <button
                type="button"
                onClick={() => setRevealedCount(totalSteps)}
                className="text-xs font-bold text-primary-700 dark:text-primary-300 hover:underline cursor-pointer"
              >
                {t('lessonView.workedExample.showAll', { total: totalSteps })}
              </button>
            )}
          </div>
        )}

        {/* Final Answer Box */}
        {allRevealed && current.result && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-300" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                {t('lessonView.workedExample.finalResult')}
              </div>
              <div className="text-sm sm:text-base font-bold text-emerald-950 dark:text-emerald-100 overflow-x-auto">
                <MathMarkdown content={current.result} />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
