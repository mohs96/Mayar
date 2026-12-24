import React, { useState, useEffect, useMemo } from 'react';
import { Copy, Check, Pin, Sigma } from 'lucide-react';
import type { LessonFormula } from '../../types';
import { MathMarkdown } from '../ui/MathMarkdown';
import { useTranslation } from '../../i18n';

interface FormulaDeckProps {
  lessonId: string;
  formulas?: LessonFormula[];
  legacyFormulas?: string[];
}

function getPinStorageKey(lessonId: string) {
  return `miyar_pinned_formulas_${lessonId}`;
}

export function FormulaDeck({ lessonId, formulas, legacyFormulas }: FormulaDeckProps) {
  const { t } = useTranslation();
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(getPinStorageKey(lessonId));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setPinnedKeys(parsed);
      } else {
        setPinnedKeys([]);
      }
    } catch {
      setPinnedKeys([]);
    }
  }, [lessonId]);

  const normalizedFormulas = useMemo(() => {
    if (Array.isArray(formulas) && formulas.length > 0) {
      return formulas.map((f, idx) => ({
        key: `f-${idx}-${f.title}`,
        title: f.title,
        latex: f.latex,
        meaning: f.meaning,
        whenToUse: f.whenToUse,
        howToIdentify: f.howToIdentify,
      }));
    }
    if (Array.isArray(legacyFormulas) && legacyFormulas.length > 0) {
      return legacyFormulas.map((raw, idx) => ({
        key: `lf-${idx}`,
        title: t('lessonView.formulaDeck.legacyTitle', { index: idx + 1 }),
        latex: raw,
        meaning: '',
        whenToUse: '',
        howToIdentify: '',
      }));
    }
    return [];
  }, [formulas, legacyFormulas, t]);

  const orderedFormulas = useMemo(() => {
    return [...normalizedFormulas].sort((a, b) => {
      const aPinned = pinnedKeys.includes(a.key) ? 0 : 1;
      const bPinned = pinnedKeys.includes(b.key) ? 0 : 1;
      return aPinned - bPinned;
    });
  }, [normalizedFormulas, pinnedKeys]);

  const togglePin = (key: string) => {
    setPinnedKeys((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try {
        localStorage.setItem(getPinStorageKey(lessonId), JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const handleCopy = async (key: string, latex: string) => {
    const clean = String(latex || '').replace(/^\$+|\$+$/g, '').trim();
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      // Clipboard API unavailable in restricted iframe
    }
  };

  if (orderedFormulas.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center">
        <Sigma className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          {t('lessonView.formulaDeck.empty')}
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {orderedFormulas.map((item) => {
        const isPinned = pinnedKeys.includes(item.key);
        const isCopied = copiedKey === item.key;

        return (
          <article
            key={item.key}
            className={`rounded-2xl border bg-white dark:bg-slate-900 p-5 flex flex-col gap-3.5 transition-colors ${
              isPinned
                ? 'border-amber-300 dark:border-amber-500/60 bg-amber-50/20 dark:bg-amber-500/5'
                : 'border-slate-200 dark:border-slate-700/80'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-cairo font-bold text-base text-slate-900 dark:text-white leading-snug">
                  {item.title}
                </h4>
                {item.meaning && (
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <MathMarkdown content={item.meaning} inline />
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(item.key, item.latex)}
                  title={t('lessonView.formulaDeck.copyAria')}
                  aria-label={t('lessonView.formulaDeck.copyAria')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-primary-700 dark:hover:text-primary-300 hover:border-primary-300 transition-colors cursor-pointer"
                >
                  {isCopied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => togglePin(item.key)}
                  title={isPinned ? t('lessonView.formulaDeck.unpinAria') : t('lessonView.formulaDeck.pinAria')}
                  aria-label={isPinned ? t('lessonView.formulaDeck.unpinAria') : t('lessonView.formulaDeck.pinAria')}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    isPinned
                      ? 'border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-amber-600'
                  }`}
                >
                  <Pin className={`h-3.5 w-3.5 ${isPinned ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>

            {/* Centered LTR KaTeX display box */}
            <div
              dir="ltr"
              className="miyar-math-card-box overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-3.5 text-center text-slate-900 dark:text-slate-100"
            >
              <MathMarkdown content={item.latex} mathOnlyDisplay />
            </div>

            {/* Two concise Iraqi cues */}
            {(item.whenToUse || item.howToIdentify) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {item.whenToUse && (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2.5">
                    <div className="text-[11px] font-bold text-primary-700 dark:text-primary-300 mb-1">
                      {t('lessonView.formulaDeck.whenToUse')}
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      <MathMarkdown content={item.whenToUse} inline />
                    </div>
                  </div>
                )}
                {item.howToIdentify && (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2.5">
                    <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mb-1">
                      {t('lessonView.formulaDeck.howToIdentify')}
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      <MathMarkdown content={item.howToIdentify} inline />
                    </div>
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
