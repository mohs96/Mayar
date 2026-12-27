import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Layers,
  RotateCw,
  RefreshCcw,
} from 'lucide-react';
import type { StructuredCurriculumTopic } from '../../lib/curriculum/iraqiMathChapters';
import { MathMarkdown } from '../ui/MathMarkdown';

interface FlashcardsDeckTabProps {
  topic: StructuredCurriculumTopic;
  ratings: Record<string, 'know' | 'review'>;
  onRateCard: (cardId: string, rating: 'know' | 'review') => void;
}

export function FlashcardsDeckTab({
  topic,
  ratings,
  onRateCard,
}: FlashcardsDeckTabProps) {
  const cards = topic.flashcards || [];
  const [filterMode, setFilterMode] = useState<'all' | 'review'>('all');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const visibleCards =
    filterMode === 'review'
      ? cards.filter((c) => ratings[c.id] === 'review' || !ratings[c.id])
      : cards;

  const safeIndex =
    visibleCards.length > 0 ? Math.min(currentIndex, visibleCards.length - 1) : 0;
  const currentCard = visibleCards[safeIndex];

  const knownCount = cards.filter((c) => ratings[c.id] === 'know').length;
  const reviewCount = cards.filter((c) => ratings[c.id] === 'review').length;

  useEffect(() => {
    setCurrentIndex(0);
    setIsFlipped(false);
  }, [topic.id, filterMode]);

  useEffect(() => {
    if (visibleCards.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsFlipped(false);
        setCurrentIndex((prev) => (prev + 1) % visibleCards.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsFlipped(false);
        setCurrentIndex((prev) => (prev - 1 + visibleCards.length) % visibleCards.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleCards.length]);

  const handleNext = () => {
    if (visibleCards.length === 0) return;
    setIsFlipped(false);
    setCurrentIndex((prev) => (prev + 1) % visibleCards.length);
  };

  const handlePrev = () => {
    if (visibleCards.length === 0) return;
    setIsFlipped(false);
    setCurrentIndex((prev) => (prev - 1 + visibleCards.length) % visibleCards.length);
  };

  const handleRate = (rating: 'know' | 'review') => {
    if (!currentCard) return;
    onRateCard(currentCard.id, rating);
    if (visibleCards.length > 1) {
      setTimeout(() => {
        setIsFlipped(false);
        setCurrentIndex((prev) => (prev + 1) % visibleCards.length);
      }, 180);
    }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) > 55) {
      if (delta > 0) handleNext();
      else handlePrev();
    }
  };

  if (cards.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-10 text-center space-y-2.5">
        <div className="w-12 h-12 rounded-2xl bg-[#F8F7FC] text-[#8B85C9] flex items-center justify-center mx-auto">
          <Layers className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold font-cairo text-[#2A2048]">
          لا توجد بطاقات قوانين مضافة لهذا الدرس بعد
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          ستظهر هنا بطاقات المراجعة السريعة للقوانين والمبرهنات فور إضافتها من قِبل الفريق التعليمي.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-xs sm:text-sm text-slate-600 tabular-nums">
          <span>
            أعرفها: <strong className="text-[#4D3C82]">{knownCount}</strong>
          </span>
          <span className="text-slate-300">·</span>
          <span>
            للمراجعة: <strong className="text-[#9A5B13]">{reviewCount}</strong>
          </span>
          <span className="text-slate-300">·</span>
          <span>
            الإجمالي: <strong>{cards.length}</strong>
          </span>
        </div>

        <div className="inline-flex items-center rounded-xl border border-[#8B85C9]/25 bg-white p-1">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterMode === 'all'
                ? 'bg-[#4D3C82] text-white'
                : 'text-slate-600 hover:text-[#4D3C82]'
            }`}
          >
            كل البطاقات
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('review')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterMode === 'review'
                ? 'bg-[#F0B775]/40 text-[#5C3408]'
                : 'text-slate-600 hover:text-[#5C3408]'
            }`}
          >
            تحتاج مراجعة
          </button>
        </div>
      </div>

      <div className="h-1.5 w-full bg-[#ECE9F6] rounded-full overflow-hidden">
        <div
          className="h-full bg-[#4D3C82] rounded-full transition-all duration-500"
          style={{ width: `${Math.round((knownCount / Math.max(1, cards.length)) * 100)}%` }}
        />
      </div>

      {visibleCards.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-10 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-[#4D3C82] mx-auto" />
          <h3 className="text-base font-bold font-cairo text-[#2A2048]">
            أحسنت! أتقنت جميع البطاقات في هذا الدرس
          </h3>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="text-sm font-semibold text-[#4D3C82] hover:underline cursor-pointer"
          >
            عرض جميع البطاقات للمراجعة السريعة
          </button>
        </div>
      ) : (
        <>
          <div
            className="select-none cursor-pointer"
            style={{ perspective: '1200px' }}
            onClick={() => setIsFlipped((prev) => !prev)}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            role="button"
            tabIndex={0}
            aria-label={isFlipped ? 'إظهار وجه البطاقة' : 'قلب البطاقة لإظهار القانون'}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsFlipped((prev) => !prev);
              }
            }}
          >
            <div
              className="relative w-full min-h-[290px] sm:min-h-[320px] transition-transform duration-500 ease-out motion-reduce:transition-none"
              style={{
                transformStyle: 'preserve-3d',
                transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
              }}
            >
              <div
                className="absolute inset-0 bg-white rounded-3xl border border-[#8B85C9]/25 shadow-sm p-7 sm:p-10 flex flex-col items-center justify-between text-center"
                style={{ backfaceVisibility: 'hidden' }}
              >
                <div className="w-full flex items-center justify-between text-xs text-slate-400">
                  <span className="font-semibold text-[#8B85C9]">السؤال / اسم القانون</span>
                  <span className="tabular-nums font-medium">
                    {safeIndex + 1} / {visibleCards.length}
                  </span>
                </div>

                <div className="my-auto py-4 text-lg sm:text-2xl font-bold font-cairo text-[#2A2048] leading-relaxed">
                  <MathMarkdown content={currentCard.front} />
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <RotateCw className="w-3.5 h-3.5" />
                  اضغط لقلب البطاقة أو استخدم المسافة
                </div>
              </div>

              <div
                className="absolute inset-0 bg-[#2A2048] text-white rounded-3xl border border-[#4D3C82] shadow-sm p-7 sm:p-10 flex flex-col items-center justify-between text-center"
                style={{
                  backfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                }}
              >
                <div className="w-full flex items-center justify-between text-xs text-[#C7C2EC]">
                  <span className="font-semibold">الصيغة المعتمدة</span>
                  <span className="tabular-nums font-medium">
                    {safeIndex + 1} / {visibleCards.length}
                  </span>
                </div>

                <div className="my-auto py-4 w-full space-y-4">
                  <div
                    dir="ltr"
                    className="rounded-2xl bg-white/10 border border-white/15 px-4 py-5 overflow-x-auto text-white text-lg sm:text-xl"
                  >
                    <MathMarkdown
                      content={currentCard.backLatex}
                      mathOnlyDisplay
                      className="prose-invert text-white [&_.katex]:text-white"
                    />
                  </div>
                  {currentCard.example && (
                    <div className="text-xs sm:text-sm text-[#E5E2F8] leading-relaxed">
                      <span className="font-semibold text-[#F0B775] ms-1">مثال: </span>
                      <MathMarkdown
                        content={currentCard.example}
                        inline
                        className="text-[#E5E2F8] [&_.katex]:text-[#E5E2F8]"
                      />
                    </div>
                  )}
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C7C2EC]">
                  <RotateCw className="w-3.5 h-3.5" />
                  اضغط للرجوع إلى الوجه الأمامي
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="البطاقة السابقة"
                className="w-10 h-10 rounded-xl border border-[#8B85C9]/30 bg-white text-[#4D3C82] hover:bg-[#F8F7FC] inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="البطاقة التالية"
                className="w-10 h-10 rounded-xl border border-[#8B85C9]/30 bg-white text-[#4D3C82] hover:bg-[#F8F7FC] inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleRate('review')}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${
                  ratings[currentCard.id] === 'review'
                    ? 'bg-[#F0B775]/35 text-[#5C3408] border-[#F0B775]'
                    : 'bg-white text-[#7C460A] border-[#F0B775]/60 hover:bg-[#F0B775]/15'
                }`}
              >
                <RefreshCcw className="w-4 h-4" />
                أحتاج مراجعة
              </button>
              <button
                type="button"
                onClick={() => handleRate('know')}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors cursor-pointer bg-[#4D3C82] text-white border-[#4D3C82] hover:bg-[#3F316D]"
              >
                <CheckCircle2 className="w-4 h-4" />
                أعرفها
              </button>
            </div>
          </div>

          <p className="text-center text-[11px] text-slate-400">
            يدعم الأسهم للتنقل، والمسافة لقلب البطاقة، والسحب باللمس على الجوال.
          </p>
        </>
      )}
    </div>
  );
}
