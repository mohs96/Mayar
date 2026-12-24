import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  BookMarked,
  Award,
  CheckCircle2,
} from 'lucide-react';
import type { Question, ProgressiveWorkedExample, WorkedExampleStep } from '../../types';
import { MathMarkdown } from '../ui/MathMarkdown';
import { InteractiveWorkedExample } from './InteractiveWorkedExample';
import { useTranslation, getLocalizedField, type AppLanguage } from '../../i18n';

interface LinkedMinisterialsPanelProps {
  questions: Question[];
  onAskAi?: (question: Question) => void;
}

const ROUND_KEYS: Record<string, string> = {
  first: 'ministerial.roundFirst',
  second: 'ministerial.roundSecond',
  third: 'ministerial.roundThird',
  preliminary: 'ministerial.roundPreliminary',
  supplementary: 'ministerial.roundSupplementary',
  '1': 'ministerial.roundFirst',
  '2': 'ministerial.roundSecond',
  '3': 'ministerial.roundThird',
};

const DIFFICULTY_META: Record<string, { labelKey: string; className: string }> = {
  easy: {
    labelKey: 'questions.difficultyEasy',
    className:
      'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  },
  medium: {
    labelKey: 'questions.difficultyMedium',
    className:
      'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
  },
  hard: {
    labelKey: 'questions.difficultyHard',
    className:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  },
  very_hard: {
    labelKey: 'questions.difficultyVeryHard',
    className:
      'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
  },
};

function parseSolutionToSteps(
  solution: string,
  t: (key: string, params?: Record<string, string | number>) => string
): WorkedExampleStep[] {
  const cleaned = String(solution || '').trim();
  if (!cleaned) return [];

  // Split by numbered lines like "1. " or "2) "
  const chunks = cleaned
    .split(/\n(?=\s*\d+[.)]\s+)/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (chunks.length < 2) {
    return [];
  }

  return chunks.map((chunk, idx) => {
    const withoutNum = chunk.replace(/^\d+[.)]\s+/, '').trim();
    const displayMatch = withoutNum.match(/\$\$([\s\S]+?)\$\$/);
    const mathLatex = displayMatch ? displayMatch[1].trim() : '';
    const textOnly = withoutNum
      .replace(/\$\$[\s\S]+?\$\$/g, '')
      .replace(/^\*\*|\*\*$/g, '')
      .trim();

    return {
      stepNumber: idx + 1,
      stageLabel: textOnly
        ? textOnly.slice(0, 72)
        : t('lessonView.linkedMin.stepLabel', { index: idx + 1 }),
      mathLatex,
      whyIraqi: textOnly.length > 72 ? textOnly : '',
    };
  });
}

function buildInteractiveExample(
  q: Question,
  language: AppLanguage,
  t: (key: string, params?: Record<string, string | number>) => string
): ProgressiveWorkedExample | null {
  const localizedSolution = getLocalizedField(q.solution, q.solutionEn, language);
  const localizedQuestion = getLocalizedField(q.questionText, q.questionTextEn, language);
  const steps = parseSolutionToSteps(localizedSolution, t);
  if (steps.length < 2) return null;

  const isRealMinisterial = Boolean(q.isMinisterial);
  const roundKey = q.sourceRound ? ROUND_KEYS[String(q.sourceRound)] : undefined;
  const yearRound = [
    q.sourceYear ? String(q.sourceYear) : '',
    roundKey ? t(roundKey) : q.sourceRound ? String(q.sourceRound) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    id: `min-${q.id}`,
    level: isRealMinisterial ? 'textbook' : 'ministerial_level',
    title: isRealMinisterial
      ? yearRound
        ? t('lessonView.linkedMin.modelSolutionWithMeta', { meta: yearRound })
        : t('lessonView.linkedMin.modelSolutionTitle')
      : t('lessonView.linkedMin.practiceSolutionTitle'),
    label: isRealMinisterial
      ? t('lessonView.linkedMin.ministerialSolutionLabel')
      : t('lessonView.linkedMin.practiceLabel'),
    problem: localizedQuestion,
    steps,
    result:
      typeof q.correctAnswer === 'string'
        ? q.correctAnswer
        : Array.isArray(q.correctAnswer)
          ? q.correctAnswer.join(' , ')
          : '',
  };
}

export function LinkedMinisterialsPanel({
  questions,
  onAskAi,
}: LinkedMinisterialsPanelProps) {
  const { t, language } = useTranslation();
  const [expandedId, setExpandedId] = useState<string | null>(
    questions[0]?.id || null
  );

  if (!Array.isArray(questions) || questions.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
        <BookMarked className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600" />
        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
          {t('lessonView.linkedMin.emptyTitle')}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('lessonView.linkedMin.emptyDesc')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {questions.map((q, idx) => {
        const isOpen = expandedId === q.id;
        const isRealMinisterial = Boolean(q.isMinisterial);
        const hasRealYear = isRealMinisterial && Boolean(q.sourceYear);
        const roundKey = q.sourceRound ? ROUND_KEYS[String(q.sourceRound)] : undefined;
        const roundText = roundKey
          ? t(roundKey)
          : q.sourceRound
            ? String(q.sourceRound)
            : '';
        const diffMeta = DIFFICULTY_META[q.difficulty] || DIFFICULTY_META.medium;
        const localizedQuestion = getLocalizedField(q.questionText, q.questionTextEn, language);
        const localizedSolution = getLocalizedField(q.solution, q.solutionEn, language);
        const interactiveExample = isOpen ? buildInteractiveExample(q, language, t) : null;

        return (
          <article
            key={q.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden"
          >
            {/* Header Row */}
            <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1.5 text-xs font-extrabold tabular-nums text-slate-700 dark:text-slate-200">
                  {idx + 1}
                </span>

                {/* Strict provenance label: only show year/round when real */}
                {hasRealYear ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                    <Award className="h-3 w-3" />
                    <span>
                      {q.sourceYear}
                      {roundText ? ` · ${roundText}` : ''}
                    </span>
                  </span>
                ) : isRealMinisterial ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    <Award className="h-3 w-3" />
                    <span>{t('lessonView.linkedMin.verifiedBadge')}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 dark:border-sky-500/35 bg-sky-50 dark:bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                    <span>{t('lessonView.linkedMin.practiceLabel')}</span>
                  </span>
                )}

                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${diffMeta.className}`}
                >
                  {t(diffMeta.labelKey)}
                </span>

                {Number(q.defaultMarks) > 0 && (
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                    {t('lessonView.linkedMin.marksCount', { count: q.defaultMarks })}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {onAskAi && (
                  <button
                    type="button"
                    onClick={() => onAskAi(q)}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary-200 dark:border-primary-500/35 bg-primary-50 dark:bg-primary-500/15 px-2.5 py-1 text-[11px] font-bold text-primary-700 dark:text-primary-300 hover:bg-primary-100 transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{t('lessonView.linkedMin.askAi')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : q.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <span>
                    {isOpen
                      ? t('lessonView.linkedMin.hideSolution')
                      : t('lessonView.linkedMin.showSolution')}
                  </span>
                  {isOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Question Body */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="text-sm sm:text-base font-medium text-slate-900 dark:text-white leading-relaxed">
                <MathMarkdown content={localizedQuestion} />
              </div>

              {isOpen && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  {interactiveExample ? (
                    <InteractiveWorkedExample
                      examples={[interactiveExample]}
                      defaultMode="step"
                      compact
                    />
                  ) : (
                    <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10 p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{t('lessonView.linkedMin.modelSolutionTitle')}</span>
                      </div>
                      <div className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                        <MathMarkdown
                          content={localizedSolution || t('lessonView.linkedMin.noSolutionYet')}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
