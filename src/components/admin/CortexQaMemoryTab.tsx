import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { MathMarkdown } from '../ui/MathMarkdown';
import { useTranslation } from '../../i18n';
import { cortexAdminService } from '../../services/cortexAdminService';
import type {
  CortexQaMemoryEntry,
  CortexQaMemoryListResponse,
  CortexQaMemoryStatus,
  CortexUpgradeProposal,
} from '../../types/cortex';

interface CortexQaMemoryTabProps {
  onProposalCreated?: (proposal: CortexUpgradeProposal) => void;
  onFeedback?: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function CortexQaMemoryTab({
  onProposalCreated,
  onFeedback,
}: CortexQaMemoryTabProps) {
  const { language } = useTranslation();
  const isEn = language === 'en';

  const [data, setData] = useState<CortexQaMemoryListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAnswer, setEditAnswer] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [escalatingId, setEscalatingId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const loadMemory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cortexAdminService.getQaMemory({
        status: statusFilter,
        search: debouncedSearch,
      });
      setData(res);
    } catch (err: any) {
      onFeedback?.({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to load QA memory.' : 'تعذر تحميل ذاكرة الأسئلة الذكية.'),
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, debouncedSearch, isEn, onFeedback]);

  useEffect(() => {
    loadMemory();
  }, [loadMemory]);

  const handleVerifyGolden = async (entry: CortexQaMemoryEntry, editedText?: string) => {
    setBusyId(entry.id);
    try {
      const updated = await cortexAdminService.updateQaMemory(entry.id, {
        status: 'teacher_verified',
        ...(editedText !== undefined ? { answerMarkdown: editedText } : {}),
      });
      setData((prev) => {
        if (!prev) return prev;
        const nextEntries = prev.entries.map((e) => (e.id === updated.id ? updated : e));
        return {
          summary: {
            ...prev.summary,
            teacherVerifiedCount: nextEntries.filter((e) => e.status === 'teacher_verified').length,
            needsReviewCount: nextEntries.filter(
              (e) => e.needsCurriculumReview && e.status !== 'disabled'
            ).length,
          },
          entries: nextEntries,
        };
      });
      setEditingId(null);
      setEditAnswer('');
      onFeedback?.({
        type: 'success',
        text: isEn
          ? 'Answer verified as Golden Miyar Answer.'
          : 'تم اعتماد الإجابة كإجابة ذهبية من مِعيار بنجاح.',
      });
    } catch (err: any) {
      onFeedback?.({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to verify answer.' : 'تعذر اعتماد الإجابة.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDisable = async (entry: CortexQaMemoryEntry) => {
    setBusyId(entry.id);
    try {
      const updated = await cortexAdminService.updateQaMemory(entry.id, {
        status: entry.status === 'disabled' ? 'auto_cached' : 'disabled',
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              entries: prev.entries.map((e) => (e.id === updated.id ? updated : e)),
            }
          : prev
      );
      onFeedback?.({
        type: 'success',
        text:
          updated.status === 'disabled'
            ? isEn
              ? 'Entry disabled from instant recall.'
              : 'تم تعطيل السؤال وحذفه من الاسترجاع الفوري.'
            : isEn
              ? 'Entry re-enabled.'
              : 'تمت إعادة تفعيل السؤال في الذاكرة.',
      });
    } catch (err: any) {
      onFeedback?.({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to update status.' : 'تعذر تحديث حالة السؤال.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleEscalate = async (entry: CortexQaMemoryEntry) => {
    setEscalatingId(entry.id);
    try {
      const { entry: updatedEntry, proposal } =
        await cortexAdminService.escalateQaMemoryToProposal(entry.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              entries: prev.entries.map((e) => (e.id === updatedEntry.id ? updatedEntry : e)),
            }
          : prev
      );
      onProposalCreated?.(proposal);
      onFeedback?.({
        type: 'success',
        text: isEn
          ? 'Recurring question escalated into a Curriculum Upgrade Proposal.'
          : 'تم تحويل السؤال المتكرر إلى مقترح تطوير للمنهج بنجاح.',
      });
    } catch (err: any) {
      onFeedback?.({
        type: 'error',
        text: err?.message || (isEn ? 'Could not escalate question.' : 'تعذر تحويل السؤال إلى مقترح تطوير.'),
      });
    } finally {
      setEscalatingId(null);
    }
  };

  const statusBadgeMeta: Record<
    CortexQaMemoryStatus,
    { labelAr: string; labelEn: string; cls: string }
  > = {
    teacher_verified: {
      labelAr: 'إجابة ذهبية معتمدة',
      labelEn: 'Golden Verified',
      cls: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    },
    auto_cached: {
      labelAr: 'محفوظة تلقائياً',
      labelEn: 'Auto-Saved',
      cls: 'bg-[#EFEDF8] border-[#C8C3E6] text-[#4D3C82]',
    },
    flagged: {
      labelAr: 'قيد التدقيق',
      labelEn: 'Flagged',
      cls: 'bg-amber-50 border-amber-200 text-amber-800',
    },
    disabled: {
      labelAr: 'معطّلة',
      labelEn: 'Disabled',
      cls: 'bg-slate-100 border-slate-200 text-slate-500',
    },
  };

  const summary = data?.summary;

  return (
    <div className="space-y-5">
      {/* Top Live Token & Efficiency Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-[#DDD9EE] bg-white p-4 shadow-sm">
          <p className="text-[11px] font-bold text-[#6D678F]">
            {isEn ? 'Saved Questions' : 'إجمالي الأسئلة المحفوظة'}
          </p>
          <p className="text-2xl font-black text-[#1E1B3A] tabular-nums mt-1">
            {summary?.totalSaved ?? '—'}
          </p>
          <p className="text-[11px] text-[#8B85C9] mt-0.5 font-semibold">
            {isEn ? 'Math-signature guarded' : 'محمية ببصمة المعادلة'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#DDD9EE] bg-white p-4 shadow-sm">
          <p className="text-[11px] font-bold text-[#6D678F]">
            {isEn ? 'Instant Recalls (Repeats)' : 'مرات الاسترجاع الفوري'}
          </p>
          <p className="text-2xl font-black text-[#4D3C82] tabular-nums mt-1 flex items-center gap-1.5">
            <Zap className="w-5 h-5 text-[#F0B775] shrink-0" />
            {summary?.repeatHits ?? '—'}
          </p>
          <p className="text-[11px] text-[#6D678F] mt-0.5 tabular-nums">
            {isEn
              ? `${summary?.totalHits ?? 0} total asks`
              : `من أصل ${summary?.totalHits ?? 0} سؤال`}
          </p>
        </div>

        <div className="rounded-2xl border border-[#F0B775]/55 bg-gradient-to-br from-[#FFF9F0] to-white p-4 shadow-sm">
          <p className="text-[11px] font-bold text-[#8C470A]">
            {isEn ? 'AI Token Savings' : 'نسبة التوفير في استهلاك AI'}
          </p>
          <p className="text-2xl font-black text-[#C76A15] tabular-nums mt-1">
            {summary ? `${summary.savingsRatioPct}%` : '—'}
          </p>
          <p className="text-[11px] text-[#8C470A]/80 mt-0.5 tabular-nums">
            {isEn
              ? `~${(summary?.totalEstimatedTokensSaved ?? 0).toLocaleString()} tokens saved`
              : `~${(summary?.totalEstimatedTokensSaved ?? 0).toLocaleString()} رمز موفّر`}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/60 to-white p-4 shadow-sm">
          <p className="text-[11px] font-bold text-emerald-800">
            {isEn ? 'Golden Verified Answers' : 'الإجابات الذهبية المعتمدة'}
          </p>
          <p className="text-2xl font-black text-emerald-700 tabular-nums mt-1 flex items-center gap-1.5">
            <Award className="w-5 h-5 text-emerald-600 shrink-0" />
            {summary?.teacherVerifiedCount ?? '—'}
          </p>
          <p className="text-[11px] text-emerald-700/80 mt-0.5 tabular-nums">
            {summary && summary.needsReviewCount > 0
              ? isEn
                ? `${summary.needsReviewCount} high-demand alerts`
                : `${summary.needsReviewCount} سؤال متكرر للمراجعة`
              : isEn
                ? 'All caught up'
                : 'لا توجد تنبيهات معلّقة'}
          </p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="rounded-2xl border border-[#DDD9EE] bg-white p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8B85C9] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isEn ? 'Search saved questions or lessons...' : 'ابحث في الأسئلة المحفوظة أو الدروس...'}
            className="w-full min-h-[42px] ps-9 pe-3 rounded-xl border border-[#DDD9EE] bg-[#F8F7FC] text-sm text-[#1E1B3A] focus:outline-none focus:ring-2 focus:ring-[#4D3C82]/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'all', label: isEn ? 'All' : 'الكل' },
              { key: 'needs_review', label: isEn ? 'High Demand (5+)' : 'الأكثر تكراراً (5+)' },
              { key: 'teacher_verified', label: isEn ? 'Golden' : 'ذهبية معتمدة' },
              { key: 'auto_cached', label: isEn ? 'Auto-Saved' : 'تلقائية' },
              { key: 'disabled', label: isEn ? 'Disabled' : 'معطّلة' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key)}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer',
                statusFilter === f.key
                  ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                  : 'bg-[#F8F7FC] text-[#5B557E] border-[#DDD9EE] hover:bg-[#EFEDF8]'
              )}
            >
              {f.label}
            </button>
          ))}

          <button
            type="button"
            onClick={loadMemory}
            className="w-9 h-9 rounded-xl border border-[#DDD9EE] bg-white hover:bg-[#F3F1FA] text-[#4D3C82] flex items-center justify-center cursor-pointer"
            title={isEn ? 'Refresh' : 'تحديث'}
          >
            <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* Entries List */}
      {loading ? (
        <div className="rounded-3xl border border-[#DDD9EE] bg-white py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-[#4D3C82]" />
          <p className="text-sm font-semibold text-[#5B557E]">
            {isEn ? 'Loading smart Q&A memory...' : 'جاري تحميل ذاكرة الأسئلة الذكية...'}
          </p>
        </div>
      ) : !data || data.entries.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#C8C3E6] bg-white py-16 px-6 text-center space-y-2">
          <ShieldCheck className="w-9 h-9 text-[#8B85C9] mx-auto" />
          <p className="text-base font-bold text-[#1E1B3A]">
            {isEn ? 'No saved Q&A entries match this filter' : 'لا توجد أسئلة محفوظة مطابقة حالياً'}
          </p>
          <p className="text-xs text-[#6D678F] max-w-md mx-auto">
            {isEn
              ? 'Standalone academic questions answered by the AI Tutor are automatically normalized, math-guarded, and stored here.'
              : 'تُحفظ تلقائياً كل الأسئلة العلمية المستقلة التي يجيب عنها المعلم الذكي مع حماية دقيقة لبصمة المعادلات.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {data.entries.map((entry) => {
            const isExpanded = expandedId === entry.id;
            const isEditing = editingId === entry.id;
            const isBusy = busyId === entry.id;
            const isEscalating = escalatingId === entry.id;
            const st = statusBadgeMeta[entry.status] || statusBadgeMeta.auto_cached;

            return (
              <article
                key={entry.id}
                className={cn(
                  'rounded-2xl border bg-white overflow-hidden shadow-sm transition-colors',
                  entry.needsCurriculumReview && entry.status !== 'disabled'
                    ? 'border-[#F0B775]'
                    : 'border-[#DDD9EE]'
                )}
              >
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F8F7FC]/60">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    className="flex-1 text-start space-y-1.5 min-w-0 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border',
                          st.cls
                        )}
                      >
                        {entry.status === 'teacher_verified' && <Award className="w-3 h-3" />}
                        {isEn ? st.labelEn : st.labelAr}
                      </span>

                      {entry.needsCurriculumReview && entry.status !== 'disabled' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-full bg-[#F0B775]/25 border border-[#F0B775]/60 text-[#8C470A]">
                          <AlertTriangle className="w-3 h-3" />
                          {isEn ? 'High Demand — Review' : 'إقبال عالٍ — مرشّح للتطوير'}
                        </span>
                      )}

                      {entry.hasMathTokens && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#8B85C9]/35 text-[#4D3C82]">
                          {isEn ? 'Math Guarded' : 'بصمة معادلة محمية'}
                        </span>
                      )}

                      {(entry.chapterTitle || entry.lessonTitle) && (
                        <span className="text-[11px] font-semibold text-[#6D678F]">
                          {[entry.chapterTitle, entry.lessonTitle].filter(Boolean).join(' • ')}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-black font-cairo text-[#1E1B3A] line-clamp-2">
                      {entry.originalQuestion}
                    </h3>
                  </button>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-center px-3 py-1.5 rounded-xl bg-white border border-[#DDD9EE] min-w-[68px]">
                      <span className="block text-[10px] font-bold text-[#6D678F]">
                        {isEn ? 'Repeats' : 'التكرار'}
                      </span>
                      <span className="text-base font-black text-[#4D3C82] tabular-nums">
                        {entry.hitCount}×
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="w-10 h-10 rounded-xl border border-[#DDD9EE] bg-white hover:bg-[#F3F1FA] text-[#4D3C82] flex items-center justify-center cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-4 sm:p-5 space-y-4 border-t border-[#EAE7F5]">
                    {entry.hasMathTokens && entry.mathSignature && (
                      <div className="rounded-xl bg-[#F3F1FA] border border-[#DDD9EE] px-3 py-2 text-[11px] text-[#4D3C82] font-mono overflow-x-auto" dir="ltr">
                        <strong>Math Signature:</strong> {entry.mathSignature}
                      </div>
                    )}

                    {isEditing ? (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-[#5B557E]">
                            {isEn ? 'Edit Golden Answer (Markdown + KaTeX)' : 'تحرير الإجابة الذهبية (عربي + KaTeX)'}
                          </label>
                          <textarea
                            rows={7}
                            value={editAnswer}
                            onChange={(e) => setEditAnswer(e.target.value)}
                            className="w-full rounded-xl border border-[#C8C3E6] bg-[#FCFBFF] p-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#4D3C82]"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-[#4D3C82]">
                            {isEn ? 'Live KaTeX Preview' : 'معاينة KaTeX الحية'}
                          </label>
                          <div className="rounded-xl border border-[#8B85C9]/40 bg-white p-3.5 min-h-[170px]">
                            <MathMarkdown content={editAnswer} className="text-sm text-[#1E1B3A]" />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-[#EAE7F5] bg-white p-4">
                        <MathMarkdown content={entry.answerMarkdown} className="text-sm text-[#1E1B3A]" />
                      </div>
                    )}

                    <div className="pt-3 border-t border-[#EAE7F5] flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {isEditing ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleVerifyGolden(entry, editAnswer)}
                              className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              {isEn ? 'Save & Verify Golden' : 'حفظ واعتماد كإجابة ذهبية'}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingId(null);
                                setEditAnswer('');
                              }}
                              className="min-h-[40px] rounded-xl text-xs font-bold"
                            >
                              {isEn ? 'Cancel' : 'إلغاء'}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingId(entry.id);
                                setEditAnswer(entry.answerMarkdown);
                              }}
                              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              {isEn ? 'Edit & Verify Golden' : 'تعديل واعتماد كإجابة ذهبية'}
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isEscalating}
                              onClick={() => handleEscalate(entry)}
                              className="min-h-[40px] px-3.5 rounded-xl border-[#8B85C9]/45 text-[#4D3C82] text-xs font-bold gap-1.5"
                            >
                              {isEscalating ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5 text-[#C76A15]" />
                              )}
                              {isEn ? 'Convert to Curriculum Proposal' : 'تحويل إلى مقترح تطوير للمنهج'}
                            </Button>
                          </>
                        )}
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleDisable(entry)}
                        className="min-h-[40px] px-3.5 rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold gap-1.5"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        {entry.status === 'disabled'
                          ? isEn
                            ? 'Re-enable'
                            : 'إعادة تفعيل'
                          : isEn
                            ? 'Disable from Memory'
                            : 'تعطيل / حذف من الذاكرة'}
                      </Button>
                    </div>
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
