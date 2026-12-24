import React from 'react';
import { Award, Tag, Layers, CheckCircle2, Gauge } from 'lucide-react';
import type { Difficulty } from '../../types';
import { cn } from '../ui/Button';
import { useTranslation } from '../../i18n';

export interface MinisterialBadgeBarProps {
  isMinisterial?: boolean;
  sourceYear?: number;
  sourceRound?: string;
  topic?: string;
  tags?: string[];
  defaultMarks?: number;
  difficulty?: Difficulty;
  rawPrefix?: string;
  className?: string;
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
  'د1': 'ministerial.roundFirst',
  'د2': 'ministerial.roundSecond',
  'د3': 'ministerial.roundThird',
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

function parseRawPrefix(
  prefix: string | undefined,
  t: (key: string) => string
): {
  year?: number;
  round?: string;
  branches: string[];
} {
  if (!prefix) return { branches: [] };
  const cleaned = prefix.replace(/[()]/g, '').trim();
  const yearMatch = cleaned.match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? Number(yearMatch[0]) : undefined;
  let round: string | undefined;
  if (/د\s*1|first|اول|أول/i.test(cleaned) || /^1\//.test(cleaned)) round = t('ministerial.roundFirst');
  else if (/د\s*2|second|ثان/i.test(cleaned) || /^2\//.test(cleaned)) round = t('ministerial.roundSecond');
  else if (/د\s*3|third|ثالث/i.test(cleaned) || /^3\//.test(cleaned)) round = t('ministerial.roundThird');
  else if (/تمهيد/i.test(cleaned)) round = t('ministerial.roundPreliminary');

  const branches: string[] = [];
  if (/تط|تطبيقي/i.test(cleaned)) branches.push(t('mathUi.branchApplied'));
  if (/أح|اح|أحيائي|احيائي/i.test(cleaned)) branches.push(t('mathUi.branchBiological'));
  if (/خارج\s*القطر|خارج/i.test(cleaned)) branches.push(t('mathUi.branchOutside'));
  if (/موصل/i.test(cleaned)) branches.push(t('mathUi.branchMosul'));
  if (/نازحين/i.test(cleaned)) branches.push(t('mathUi.branchDisplaced'));

  return { year, round, branches };
}

export function MinisterialBadgeBar({
  isMinisterial,
  sourceYear,
  sourceRound,
  topic,
  tags = [],
  defaultMarks,
  difficulty,
  rawPrefix,
  className,
}: MinisterialBadgeBarProps) {
  const { t } = useTranslation();
  const parsedPrefix = parseRawPrefix(rawPrefix, t);
  const resolvedYear = sourceYear || parsedPrefix.year;
  const roundKey = sourceRound ? ROUND_KEYS[String(sourceRound).toLowerCase()] : undefined;
  const resolvedRound =
    (roundKey ? t(roundKey) : sourceRound) || parsedPrefix.round;

  // Pick meaningful branch/region tags only (avoid duplicating "وزاري", year, or topic)
  const extraTags = Array.from(
    new Set(
      [
        ...parsedPrefix.branches,
        ...(Array.isArray(tags) ? tags : []),
      ]
        .map((tag) => String(tag || '').trim())
        .filter((tag) => {
          if (!tag) return false;
          if (tag === 'وزاري' || tag === 'رياضيات') return false;
          if (resolvedYear && tag === String(resolvedYear)) return false;
          if (topic && tag === topic.trim()) return false;
          return true;
        })
    )
  ).slice(0, 3);

  const diffMeta = difficulty ? DIFFICULTY_META[difficulty] : undefined;

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 text-xs',
        className
      )}
    >
      {/* Ministerial Year Pill */}
      {isMinisterial && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/15 px-3 py-1 font-bold text-amber-800 dark:text-amber-300 tabular-nums">
          <Award className="h-3.5 w-3.5 shrink-0" />
          <span>
            {resolvedYear
              ? t('mathUi.ministerialYear', { year: resolvedYear })
              : t('mathUi.ministerialVerified')}
          </span>
        </span>
      )}

      {/* Round Pill */}
      {isMinisterial && resolvedRound && (
        <span className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-bold text-slate-700 dark:text-slate-200">
          {resolvedRound}
        </span>
      )}

      {/* Branch / Region / Extra Tags */}
      {extraTags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 font-semibold text-slate-600 dark:text-slate-300"
        >
          <Tag className="h-3 w-3 shrink-0 opacity-70" />
          <span>{tag}</span>
        </span>
      ))}

      {/* Topic Pill */}
      {topic && (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200">
          <Layers className="h-3 w-3 shrink-0 opacity-70" />
          <span>{topic}</span>
        </span>
      )}

      {/* Difficulty Pill */}
      {diffMeta && (
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-bold',
            diffMeta.className
          )}
        >
          <Gauge className="h-3 w-3 shrink-0" />
          <span>{t(diffMeta.labelKey)}</span>
        </span>
      )}

      {/* Marks Pill */}
      {Number(defaultMarks) > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full border border-primary-200 dark:border-primary-500/35 bg-primary-50 dark:bg-primary-500/15 px-2.5 py-1 font-bold text-primary-700 dark:text-primary-300 tabular-nums">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          <span>{t('mathUi.marksUnit', { count: defaultMarks })}</span>
        </span>
      )}
    </div>
  );
}
