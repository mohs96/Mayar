import React from 'react';
import {
  Zap,
  Table2,
  Compass,
  Award,
  SearchCheck,
  GitBranch,
} from 'lucide-react';
import type {
  ExecutiveSummaryCard,
  ComparisonTableData,
  ExamBlueprint,
} from '../../types';
import { MathMarkdown } from '../ui/MathMarkdown';
import { useTranslation } from '../../i18n';

interface ExecutiveSummaryStripProps {
  cards?: ExecutiveSummaryCard[];
  comparisonTable?: ComparisonTableData;
  examBlueprint?: ExamBlueprint;
  fallbackCoreConcept?: string;
}

export function ExecutiveSummaryStrip({
  cards,
  comparisonTable,
  examBlueprint,
  fallbackCoreConcept,
}: ExecutiveSummaryStripProps) {
  const { t } = useTranslation();
  const hasCards = Array.isArray(cards) && cards.length > 0;
  const hasTable =
    comparisonTable &&
    Array.isArray(comparisonTable.headers) &&
    comparisonTable.headers.length > 0 &&
    Array.isArray(comparisonTable.rows) &&
    comparisonTable.rows.length > 0;
  const hasBlueprint =
    examBlueprint &&
    (examBlueprint.typicalMarks ||
      (Array.isArray(examBlueprint.keyIndicatorsInQuestion) &&
        examBlueprint.keyIndicatorsInQuestion.length > 0) ||
      (Array.isArray(examBlueprint.decisionTreeSteps) &&
        examBlueprint.decisionTreeSteps.length > 0));

  if (!hasCards && !hasTable && !hasBlueprint && !fallbackCoreConcept) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* الزبدة في 60 ثانية */}
      {(hasCards || fallbackCoreConcept) && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-200/70 dark:border-amber-500/30">
                <Zap className="h-4.5 w-4.5" />
              </span>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold font-cairo text-slate-900 dark:text-white leading-tight">
                  {t('lessonView.summaryStrip.title')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('lessonView.summaryStrip.subtitle')}
                </p>
              </div>
            </div>
          </div>

          {hasCards ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {cards!.map((card, idx) => (
                <article
                  key={`${card.title}-${idx}`}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 transition-colors hover:border-primary-300 dark:hover:border-primary-500/60"
                >
                  <div className="space-y-2">
                    <span className="inline-flex items-center text-[11px] font-bold text-primary-700 dark:text-primary-300 bg-primary-50 dark:bg-primary-500/15 border border-primary-200/70 dark:border-primary-500/30 px-2 py-0.5 rounded-md">
                      {card.badge || t('lessonView.summaryStrip.pointBadge', { index: idx + 1 })}
                    </span>
                    <h4 className="font-cairo font-bold text-sm sm:text-[15px] text-slate-900 dark:text-white leading-snug">
                      {card.title}
                    </h4>
                    <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                      <MathMarkdown content={card.keyPoint} inline />
                    </div>
                  </div>
                  {card.formulaLatex && card.formulaLatex.trim().length > 0 && (
                    <div
                      dir="ltr"
                      className="mt-3 miyar-math-card-box overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-center text-slate-900 dark:text-slate-100"
                    >
                      <MathMarkdown content={card.formulaLatex} mathOnlyDisplay />
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 text-sm sm:text-base text-slate-800 dark:text-slate-100 leading-relaxed">
              <MathMarkdown content={fallbackCoreConcept || ''} />
            </div>
          )}
        </section>
      )}

      {/* جدول المقارنة */}
      {hasTable && comparisonTable && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex items-center gap-2.5 mb-3.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
              <Table2 className="h-4 w-4" />
            </span>
            <h3 className="text-base font-extrabold font-cairo text-slate-900 dark:text-white">
              {comparisonTable.title || t('lessonView.summaryStrip.comparisonTitle')}
            </h3>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full min-w-[460px] text-start text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800">
                  {comparisonTable.headers.map((head, hIdx) => (
                    <th
                      key={hIdx}
                      className="px-3.5 py-2.5 font-cairo font-bold text-slate-800 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700 whitespace-nowrap"
                    >
                      <MathMarkdown content={head} inline />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {comparisonTable.rows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    {comparisonTable.headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-3.5 py-2.5 text-slate-700 dark:text-slate-200 align-top ${
                          cIdx === 0 ? 'font-semibold text-slate-900 dark:text-white' : ''
                        }`}
                      >
                        <MathMarkdown content={row[cIdx] || '—'} inline />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* خارطة الامتحان الوزاري */}
      {hasBlueprint && examBlueprint && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-50 dark:bg-primary-500/15 text-primary-700 dark:text-primary-300 border border-primary-200/70 dark:border-primary-500/30">
                <Compass className="h-4 w-4" />
              </span>
              <h3 className="text-base font-extrabold font-cairo text-slate-900 dark:text-white">
                {t('lessonView.summaryStrip.blueprintTitle')}
              </h3>
            </div>
            {examBlueprint.typicalMarks && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/70 dark:border-emerald-500/30 px-2.5 py-1 rounded-lg">
                <Award className="h-3.5 w-3.5" />
                {examBlueprint.typicalMarks}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {Array.isArray(examBlueprint.keyIndicatorsInQuestion) &&
              examBlueprint.keyIndicatorsInQuestion.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 mb-2.5">
                    <SearchCheck className="h-4 w-4 text-primary-600 dark:text-primary-400" />
                    {t('lessonView.summaryStrip.indicatorsTitle')}
                  </div>
                  <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                    {examBlueprint.keyIndicatorsInQuestion.map((ind, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary-500" />
                        <span className="leading-relaxed">
                          <MathMarkdown content={ind} inline />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

            {Array.isArray(examBlueprint.decisionTreeSteps) &&
              examBlueprint.decisionTreeSteps.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 mb-2.5">
                    <GitBranch className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    {t('lessonView.summaryStrip.decisionTreeTitle')}
                  </div>
                  <ol className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                    {examBlueprint.decisionTreeSteps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-extrabold tabular-nums text-slate-700 dark:text-slate-200">
                          {idx + 1}
                        </span>
                        <span className="leading-relaxed">
                          <MathMarkdown content={step} inline />
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
          </div>
        </section>
      )}
    </div>
  );
}
