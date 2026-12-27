import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquareText,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  studentCurriculumService,
  type StudentPublicQaItem,
} from '../../services/studentCurriculumService';
import { MathMarkdown } from '../ui/MathMarkdown';

interface TopicQaMemoryTabProps {
  topicId: string;
  topicTitle: string;
  chapterId: string;
  onAskTutor: () => void;
}

export function TopicQaMemoryTab({
  topicId,
  topicTitle,
  chapterId,
  onAskTutor,
}: TopicQaMemoryTabProps) {
  const [items, setItems] = useState<StudentPublicQaItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg(null);
    setSearchQuery('');

    studentCurriculumService
      .getTopicQaMemory(topicId, { chapterId, topicTitle })
      .then((res) => {
        if (!cancelled) {
          const list = res.items || [];
          setItems(list);
          setExpandedId(list[0]?.id ?? null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err?.message || 'تعذر تحميل أسئلة الطلبة الموثّقة.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [topicId, chapterId, topicTitle]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.answerMarkdown.toLowerCase().includes(q) ||
        (item.lessonTitle || '').toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-[#8B85C9]/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold font-cairo text-[#2A2048]">
            هل لديك سؤال مختلف في «{topicTitle}»؟
          </h3>
          <p className="text-xs sm:text-sm text-slate-500">
            المعلم الذكي سيبدأ المحادثة مباشرة ضمن نطاق هذا الدرس ليساعدك بدقة.
          </p>
        </div>
        <button
          type="button"
          onClick={onAskTutor}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors shrink-0 cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          اسأل المعلم الذكي عن هذا الدرس
        </button>
      </div>

      {items.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث داخل أسئلة الطلبة وإجاباتها..."
            className="w-full h-11 ps-10 pe-4 rounded-xl bg-white border border-[#8B85C9]/25 text-sm text-[#2A2048] placeholder:text-slate-400 focus:outline-none focus:border-[#4D3C82] transition-colors"
          />
        </div>
      )}

      {isLoading ? (
        <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-12 flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#4D3C82] animate-spin" />
        </div>
      ) : errorMsg ? (
        <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-8 text-center">
          <p className="text-sm text-red-700">{errorMsg}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-10 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#F8F7FC] text-[#8B85C9] flex items-center justify-center mx-auto">
            <MessageSquareText className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold font-cairo text-[#2A2048]">
            {searchQuery
              ? 'لا توجد نتائج مطابقة لبحثك'
              : 'لا توجد أسئلة متكررة محفوظة لهذا الدرس بعد'}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            كل سؤال أكاديمي جديد يُسأل للمعلم الذكي ويُعتمد علمياً يظهر هنا لمساعدة الطلبة لاحقاً.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const isOpen = expandedId === item.id;
            return (
              <article
                key={item.id}
                className="bg-white rounded-2xl border border-[#8B85C9]/20 overflow-hidden transition-colors hover:border-[#8B85C9]/40"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : item.id)}
                  aria-expanded={isOpen}
                  className="w-full text-start p-5 flex items-start justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {item.isVerified ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-[#4D3C82]/10 text-[#4D3C82] border border-[#4D3C82]/20">
                          <BadgeCheck className="w-3.5 h-3.5" />
                          إجابة معتمدة من مِعيار
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[#8B85C9]">
                          ذاكرة مِعيار الذكية
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        تكرر {item.hitCount} {item.hitCount === 1 ? 'مرة' : 'مرات'}
                      </span>
                    </div>
                    <div className="text-[15px] font-bold text-[#2A2048] leading-snug">
                      <MathMarkdown content={item.question} inline />
                    </div>
                  </div>
                  <span className="mt-1 text-slate-400 shrink-0">
                    {isOpen ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-5 pb-5 pt-1 border-t border-[#8B85C9]/12 bg-[#F8F7FC]/45">
                    <div className="text-sm sm:text-[14.5px] leading-[1.85] text-slate-700 pt-3">
                      <MathMarkdown content={item.answerMarkdown} />
                    </div>
                    {item.verifiedByName && (
                      <p className="mt-3 pt-2 border-t border-[#8B85C9]/10 text-[11px] text-slate-500">
                        راجعتها واعتمدتها: {item.verifiedByName}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
