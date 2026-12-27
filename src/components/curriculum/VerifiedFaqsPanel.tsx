import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, MessageCircleQuestion, ShieldCheck } from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import {
  fetchVerifiedFaqs,
  type VerifiedFaqItem,
} from '../../services/miyarStudioService';

interface VerifiedFaqsPanelProps {
  textbookId?: string | null;
  lessonId?: string | null;
  exerciseId?: string | null;
}

export function VerifiedFaqsPanel({
  textbookId,
  lessonId,
  exerciseId,
}: VerifiedFaqsPanelProps) {
  const [faqs, setFaqs] = useState<VerifiedFaqItem[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (!textbookId && !lessonId && !exerciseId) return;
    fetchVerifiedFaqs({ textbookId, lessonId, exerciseId })
      .then((res) => setFaqs(res.faqs || []))
      .catch(() => setFaqs([]));
  }, [textbookId, lessonId, exerciseId]);

  if (faqs.length === 0) return null;

  return (
    <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircleQuestion className="h-4 w-4 text-[#4D3C82]" />
          <h2 className="font-cairo text-sm font-bold text-[#231B42]">
            أسئلة الطلبة الموثّقة ({faqs.length})
          </h2>
        </div>
        <span className="text-[11px] font-medium text-[#6B6682]">
          إجابات مفحوصة من ذاكرة مِعيار
        </span>
      </div>

      <div className="space-y-2">
        {faqs.map((item) => {
          const isOpen = openId === item.id;
          return (
            <div
              key={item.id}
              className="overflow-hidden rounded-xl border border-[#ECEAF4] bg-[#FAF9FE]"
            >
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? null : item.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right hover:bg-[#F3F0FA]"
              >
                <span className="text-xs font-semibold text-[#231B42] sm:text-sm">
                  {item.original_query}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {item.cas_checked ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-[#1C5D3B]" aria-label="تحقق رمزي" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#4D3C82]" />
                  )}
                  <ChevronDown
                    className={`h-4 w-4 text-[#6B6682] transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </div>
              </button>
              {isOpen ? (
                <div className="border-t border-[#E5E3F0] bg-[#FFFFFF] px-4 py-3 text-sm leading-relaxed text-[#2C2640]">
                  <MathMarkdown forceDir="rtl" content={item.answer_markdown} />
                  <p className="mt-2 text-[11px] text-[#6B6682] tabular-nums">
                    استفاد منها {item.hit_count} {item.hit_count === 1 ? 'طالب' : 'طلاب'}
                  </p>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
