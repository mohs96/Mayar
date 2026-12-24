import React from 'react';
import { Globe } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { cn } from './Button';

export interface LanguageSwitcherProps {
  variant?: 'compact' | 'full';
  className?: string;
}

export function LanguageSwitcher({
  variant = 'compact',
  className,
}: LanguageSwitcherProps) {
  const { language, toggleLanguage, t } = useTranslation();
  const isArabic = language === 'ar';
  const nextLabel = isArabic ? 'EN' : 'عربي';
  const ariaLabel = isArabic
    ? t('common.switchToEnglish')
    : t('common.switchToArabic');

  if (variant === 'full') {
    return (
      <div
        role="group"
        aria-label={t('common.languageLabel')}
        className={cn(
          'inline-flex items-center rounded-full border border-border-hairline bg-surface-subtle/90 p-0.5 text-xs font-bold',
          className
        )}
      >
        <button
          type="button"
          onClick={() => !isArabic && toggleLanguage()}
          aria-pressed={isArabic}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-all duration-150 cursor-pointer',
            isArabic
              ? 'bg-surface-card text-primary-700 dark:text-primary-300 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          )}
        >
          <span>عربي</span>
        </button>
        <button
          type="button"
          onClick={() => isArabic && toggleLanguage()}
          aria-pressed={!isArabic}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-all duration-150 cursor-pointer',
            !isArabic
              ? 'bg-surface-card text-primary-700 dark:text-primary-300 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          )}
        >
          <span>EN</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-full border border-border-hairline bg-surface-card/90 hover:bg-surface-subtle text-slate-700 dark:text-slate-200 text-xs font-bold transition-all duration-150 active:scale-[0.97] shadow-[0_1px_2px_rgba(15,23,42,0.04)] cursor-pointer shrink-0 whitespace-nowrap',
        className
      )}
    >
      <Globe className="w-3.5 h-3.5 text-primary-600 dark:text-primary-400 shrink-0" strokeWidth={1.85} />
      <span>{nextLabel}</span>
    </button>
  );
}
