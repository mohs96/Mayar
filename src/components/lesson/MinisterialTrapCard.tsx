import React from 'react';
import { XCircle, CheckCircle2, Sparkles, ShieldAlert } from 'lucide-react';
import type { MinisterialTrapItem, LessonCommonMistake } from '../../types';
import { MathMarkdown } from '../ui/MathMarkdown';
import { useTranslation } from '../../i18n';

interface MinisterialTrapCardProps {
  traps?: MinisterialTrapItem[];
  legacyMistakes?: LessonCommonMistake[];
}

export function MinisterialTrapCard({ traps, legacyMistakes }: MinisterialTrapCardProps) {
  const { t } = useTranslation();
  const hasTraps = Array.isArray(traps) && traps.length > 0;
  const hasLegacy = Array.isArray(legacyMistakes) && legacyMistakes.length > 0;

  if (!hasTraps && !hasLegacy) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center">
        <ShieldAlert className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          {t('lessonView.traps.empty')}
        </p>
      </div>
    );
  }

  const normalizedTraps: MinisterialTrapItem[] = hasTraps
    ? traps!
    : legacyMistakes!.map((m, idx) => ({
        trapTitle: t('lessonView.traps.legacyTitle', { index: idx + 1 }),
        wrongApproachLatex: m.mistake,
        rightApproachLatex: m.correction,
        goldenRule: m.tip,
      }));

  return (
    <div className="space-y-4">
      {normalizedTraps.map((trap, idx) => (
        <article
          key={`${trap.trapTitle}-${idx}`}
          className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 flex items-center justify-between gap-3">
            <h4 className="font-cairo font-bold text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-500/30 text-xs font-extrabold tabular-nums">
                {idx + 1}
              </span>
              <span>{trap.trapTitle || t('lessonView.traps.defaultTitle')}</span>
            </h4>
            <span className="hidden sm:inline-flex text-[11px] font-bold text-rose-700 dark:text-rose-300">
              {t('lessonView.traps.watchOutBadge')}
            </span>
          </div>

          <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Red: Wrong approach */}
            <div className="rounded-xl border border-rose-200/90 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-800 dark:text-rose-300">
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{t('lessonView.traps.wrongLabel')}</span>
              </div>
              <div className="text-sm text-rose-950 dark:text-rose-100 overflow-x-auto leading-relaxed">
                <MathMarkdown content={trap.wrongApproachLatex} />
              </div>
            </div>

            {/* Green: Right ministerial approach */}
            <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t('lessonView.traps.rightLabel')}</span>
              </div>
              <div className="text-sm text-emerald-950 dark:text-emerald-100 overflow-x-auto leading-relaxed">
                <MathMarkdown content={trap.rightApproachLatex} />
              </div>
            </div>
          </div>

          {trap.goldenRule && (
            <div className="mx-4 sm:mx-5 mb-4 sm:mb-5 rounded-xl border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-4 py-3 flex items-start gap-2.5">
              <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
              <div className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
                <span className="font-extrabold me-1.5">{t('lessonView.traps.goldenRuleLabel')}</span>
                <MathMarkdown content={trap.goldenRule} inline />
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
