import React, { useEffect } from 'react';
import { Bot, Loader2, Send, Sparkles, X } from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { MathMarkdown } from '../ui/MathMarkdown';
import { useTranslation } from '../../i18n';

export interface LessonAiMessage {
  role: 'ai' | 'user';
  content: string;
}

interface LessonAiDrawerProps {
  isOpen: boolean;
  lessonTitle: string;
  messages: LessonAiMessage[];
  inputValue: string;
  isTyping: boolean;
  isSocraticMode: boolean;
  onClose: () => void;
  onInputChange: (val: string) => void;
  onToggleSocratic: () => void;
  onSendMessage: (preset?: string) => void;
}

const QUICK_CONTEXT_CHIP_KEYS = [
  'lessonView.aiDrawer.chipSimpler',
  'lessonView.aiDrawer.chipSimilarExample',
  'lessonView.aiDrawer.chipWhyFormula',
  'lessonView.aiDrawer.chipQuickQuiz',
  'lessonView.aiDrawer.chipReviewFormulas',
] as const;

export function LessonAiDrawer({
  isOpen,
  lessonTitle,
  messages,
  inputValue,
  isTyping,
  isSocraticMode,
  onClose,
  onInputChange,
  onToggleSocratic,
  onSendMessage,
}: LessonAiDrawerProps) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('lessonView.aiDrawer.title')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-surface-card h-full shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="p-4 pt-safe border-b border-border-hairline bg-surface-subtle flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center font-bold shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 font-cairo truncate">
                {t('lessonView.aiDrawer.title')}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {t('lessonView.aiDrawer.contextPrefix')} {lessonTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('lessonView.aiDrawer.closeAria')}
            className="w-11 h-11 rounded-xl hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0 transition-colors motion-reduce:transition-none"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Socratic Mode Switch & Quick Action Chips */}
        <div className="p-3 bg-primary-50/60 border-b border-primary-100 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-primary-900 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary-600 shrink-0" />
              {t('lessonView.aiDrawer.socraticLabel')}
            </span>
            <button
              type="button"
              onClick={onToggleSocratic}
              aria-pressed={isSocraticMode}
              className={cn(
                'text-[11px] font-bold px-2.5 py-1 rounded-full transition-colors motion-reduce:transition-none shrink-0',
                isSocraticMode
                  ? 'bg-primary-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              )}
            >
              {isSocraticMode ? t('lessonView.aiDrawer.enabled') : t('lessonView.aiDrawer.disabled')}
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1 text-xs">
            {QUICK_CONTEXT_CHIP_KEYS.map((chipKey) => {
              const chip = t(chipKey);
              return (
                <button
                  key={chipKey}
                  type="button"
                  disabled={isTyping}
                  onClick={() => onSendMessage(chip)}
                  className="whitespace-nowrap px-2.5 py-1.5 bg-white border border-primary-200 text-primary-800 rounded-full hover:bg-primary-50 text-[11px] font-medium transition-colors motion-reduce:transition-none disabled:opacity-50"
                >
                  {chip}
                </button>
              );
            })}
          </div>
        </div>

        {/* Chat Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="text-center py-16 text-slate-400 space-y-3">
              <Bot className="w-12 h-12 mx-auto text-primary-300" />
              <p className="text-sm font-medium text-slate-700">
                {t('lessonView.aiDrawer.emptyTitle')}
              </p>
              <p className="text-xs max-w-xs mx-auto">
                {t('lessonView.aiDrawer.emptyDesc')}
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={cn('flex flex-col', msg.role === 'user' ? 'items-start' : 'items-end')}
              >
                <div
                  className={cn(
                    'p-3.5 rounded-2xl text-xs sm:text-sm max-w-[90%] leading-relaxed',
                    msg.role === 'user'
                      ? 'bg-primary-600 text-white rounded-be-none'
                      : 'bg-slate-100 text-slate-800 rounded-bs-none border border-slate-200'
                  )}
                >
                  {msg.role === 'user' ? (
                    <span className="whitespace-pre-wrap">{msg.content}</span>
                  ) : (
                    <MathMarkdown content={msg.content} className="prose-sm" />
                  )}
                </div>
              </div>
            ))
          )}
          {isTyping && (
            <div className="flex items-center gap-2 text-primary-600 text-xs p-2">
              <Loader2 className="w-4 h-4 animate-spin" /> {t('lessonView.aiDrawer.typing')}
            </div>
          )}
        </div>

        {/* Input area */}
        <div className="p-3 pb-safe border-t border-border-hairline bg-surface-card">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSendMessage();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={inputValue}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder={t('lessonView.aiDrawer.inputPlaceholder')}
              disabled={isTyping}
              className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] border border-slate-200 rounded-xl text-base sm:text-sm focus:border-primary-500 focus:outline-none"
            />
            <Button
              type="submit"
              disabled={isTyping || !inputValue.trim()}
              className="px-4 min-h-[44px] shrink-0"
              aria-label={t('lessonView.aiDrawer.sendAria')}
            >
              <Send className="w-4 h-4 rtl:-scale-x-100" />
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
