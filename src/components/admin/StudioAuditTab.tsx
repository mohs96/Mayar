import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import {
  approveChunk,
  approveSolution,
  archiveAuditItem,
  fetchAuditQueue,
  fetchSignedPreviewUrl,
  reverifySolutionCas,
  type AuditChunkRow,
  type AuditDiagnostic,
  type AuditSolutionRow,
  type AuditSolutionStep,
} from '../../services/curriculumStudioService';

interface StudioAuditTabProps {
  textbookId: string;
}

type SelectedItem =
  | { kind: 'solution'; item: AuditSolutionRow }
  | { kind: 'chunk'; item: AuditChunkRow }
  | null;

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  flagged: { label: 'مُعلّم للمراجعة', cls: 'border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]' },
  pending: { label: 'بانتظار الاعتماد', cls: 'border-[#ECC99A] bg-[#FDF6EB] text-[#5C3408]' },
  text_review: { label: 'مراجعة نصية', cls: 'border-[#DDD8EE] bg-[#F5F3FB] text-[#4D3C82]' },
  verified: { label: 'معتمد وموثّق', cls: 'border-[#CFE7DA] bg-[#EFF8F3] text-[#1C5D3B]' },
};

export function StudioAuditTab({ textbookId }: StudioAuditTabProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [solutions, setSolutions] = useState<AuditSolutionRow[]>([]);
  const [chunks, setChunks] = useState<AuditChunkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [selected, setSelected] = useState<SelectedItem>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewIsImage, setPreviewIsImage] = useState(false);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [livePreviewMode, setLivePreviewMode] = useState(false);

  // Editable state for selected Solution
  const [editMethodTitle, setEditMethodTitle] = useState('');
  const [editSteps, setEditSteps] = useState<AuditSolutionStep[]>([]);
  const [editFinalAnswer, setEditFinalAnswer] = useState('');
  const [editCommonMistake, setEditCommonMistake] = useState('');
  const [diagnostics, setDiagnostics] = useState<AuditDiagnostic[]>([]);
  const [currentVerifStatus, setCurrentVerifStatus] = useState<string>('pending');

  // Editable state for selected Chunk
  const [editChunkTitle, setEditChunkTitle] = useState('');
  const [editChunkMarkdown, setEditChunkMarkdown] = useState('');

  const [busyAction, setBusyAction] = useState<'reverify' | 'approve' | 'archive' | null>(null);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 5000);
  };

  const loadQueue = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAuditQueue({
        status: statusFilter,
        textbookId: textbookId || undefined,
      });
      setSolutions(data.solutions);
      setChunks(data.chunks);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل قائمة التدقيق.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQueue();
  }, [statusFilter, textbookId]);

  const loadSignedPreview = async (storageKey?: string | null, pageNum?: number | null) => {
    setPreviewUrl(null);
    setPreviewPage(pageNum || 1);
    if (!storageKey) return;
    setPreviewIsImage(/\.(jpg|jpeg|png|webp)(\?|$)/i.test(storageKey));
    setPreviewLoading(true);
    try {
      const res = await fetchSignedPreviewUrl(storageKey);
      setPreviewUrl(res.url);
    } catch {
      setPreviewUrl(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const selectSolution = (item: AuditSolutionRow) => {
    setSelected({ kind: 'solution', item });
    setEditMethodTitle(item.method_title || 'الحل النموذجي');
    setEditSteps(Array.isArray(item.steps) ? item.steps.map((s) => ({ ...s })) : []);
    setEditFinalAnswer(item.final_answer || '');
    setEditCommonMistake(item.common_mistake || '');
    setDiagnostics(Array.isArray(item.verification_log) ? item.verification_log : []);
    setCurrentVerifStatus(item.verification_status);
    setLivePreviewMode(false);
    void loadSignedPreview(item.source_storage_key, item.source_page_number);
  };

  const selectChunk = (item: AuditChunkRow) => {
    setSelected({ kind: 'chunk', item });
    setEditChunkTitle(item.title || '');
    setEditChunkMarkdown(item.content_markdown || '');
    setDiagnostics(Array.isArray(item.verification_log) ? item.verification_log : []);
    setCurrentVerifStatus(item.verification_status);
    setLivePreviewMode(false);
    void loadSignedPreview(item.source_storage_key, item.page_number);
  };

  const updateStepField = (idx: number, field: keyof AuditSolutionStep, value: string) => {
    setEditSteps((prev) =>
      prev.map((st, i) => (i === idx ? { ...st, [field]: value } : st))
    );
  };

  const addStep = () => {
    setEditSteps((prev) => [
      ...prev,
      {
        step_number: prev.length + 1,
        title: `الخطوة ${prev.length + 1}`,
        body: '',
        math_latex: '',
        why_explanation: '',
        sympy_expr: '',
      },
    ]);
  };

  const handleReverify = async () => {
    if (!selected || selected.kind !== 'solution') return;
    setBusyAction('reverify');
    try {
      const res = await reverifySolutionCas(selected.item.id, editSteps);
      setDiagnostics(res.diagnostics);
      setCurrentVerifStatus(res.overallStatus);
      showToast(
        res.overallStatus === 'flagged' ? 'err' : 'ok',
        res.overallStatus === 'flagged'
          ? 'رصد المحرك الرمزي ملاحظة في إحدى الخطوات — راجع السجل أدناه.'
          : 'اكتمل إعادة الفحص الرمزي بنجاح.'
      );
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر إعادة الفحص الرمزي.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprove = async () => {
    if (!selected) return;
    setBusyAction('approve');
    try {
      if (selected.kind === 'solution') {
        await approveSolution(selected.item.id, {
          methodTitle: editMethodTitle,
          steps: editSteps,
          finalAnswer: editFinalAnswer,
          commonMistake: editCommonMistake,
        });
        showToast('ok', 'تم اعتماد الحل ونشره للطالب بنجاح ✓');
      } else {
        const res = await approveChunk(selected.item.id, {
          title: editChunkTitle,
          contentMarkdown: editChunkMarkdown,
        });
        showToast(
          'ok',
          res.embeddingGenerated
            ? 'تم اعتماد المقطع وتوليد تضمين 768 بُعد ونشره في قاعدة المعرفة ✓'
            : res.warning || 'تم اعتماد ونشر المقطع.'
        );
      }
      setSelected(null);
      await loadQueue();
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر اعتماد ونشر العنصر.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleArchive = async () => {
    if (!selected) return;
    setBusyAction('archive');
    try {
      await archiveAuditItem(
        selected.kind === 'solution' ? 'solutions' : 'chunks',
        selected.item.id
      );
      showToast('ok', 'تمت أرشفة العنصر من بوابة التدقيق.');
      setSelected(null);
      await loadQueue();
    } catch (err: any) {
      showToast('err', err?.message || 'تعذر أرشفة العنصر.');
    } finally {
      setBusyAction(null);
    }
  };

  const filters = [
    { key: 'all', label: 'الكل (معلق ومُعلّم)' },
    { key: 'flagged', label: 'مُعلّم للمراجعة' },
    { key: 'pending', label: 'بانتظار الاعتماد' },
    { key: 'text_review', label: 'مراجعة نصية' },
    { key: 'verified', label: 'معتمد' },
  ];

  const totalItems = solutions.length + chunks.length;

  return (
    <div className="space-y-5">
      {toast ? (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            toast.kind === 'ok'
              ? 'border-[#CFE7DA] bg-[#EFF8F3] text-[#1C5D3B]'
              : 'border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]'
          }`}
        >
          {toast.text}
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4">
        <div className="flex flex-wrap items-center gap-2">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                setStatusFilter(f.key);
                setSelected(null);
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === f.key
                  ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                  : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:bg-[#FAF9FE]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadQueue()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-1.5 text-xs font-semibold text-[#4D3C82] hover:bg-[#F0EDF8]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث القائمة</span>
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[30vh] items-center justify-center gap-2 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] text-sm text-[#5E5875]">
          <Loader2 className="h-5 w-5 animate-spin text-[#4D3C82]" />
          <span>جاري تحميل عناصر التدقيق...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#E8C5BF] bg-[#FFFFFF] p-6 text-center text-sm text-[#9A3C2E]">
          {error}
        </div>
      ) : !selected ? (
        totalItems === 0 ? (
          <div className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] px-6 py-14 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-[#1F7A4D]" />
            <h3 className="font-cairo text-lg font-bold text-[#231B42]">
              لا توجد عناصر بانتظار التدقيق حالياً
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-[#5E5875]">
              عند تفكيك كتاب منهجي أو ملف حلول عبر التبويبات السابقة، ستظهر العناصر هنا للمراجعة جنباً إلى جنب والاعتماد.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Solutions Column */}
            <div className="space-y-3">
              <h3 className="font-cairo text-sm font-bold text-[#231B42]">
                الحلول المفكّكة ({solutions.length})
              </h3>
              {solutions.map((s) => {
                const badge = STATUS_BADGES[s.verification_status] || STATUS_BADGES.pending;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => selectSolution(s)}
                    className="w-full rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4 text-right transition-colors hover:border-[#BEB6DB] hover:bg-[#FAF9FE]"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {s.source_page_number ? (
                        <span className="text-xs text-[#6B6682] tabular-nums">
                          ص {s.source_page_number}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-cairo text-sm font-bold text-[#231B42]">
                      {s.method_title}
                    </p>
                    <p className="mt-0.5 line-clamp-1 text-xs text-[#5E5875]">
                      {s.matched_exercise_hint || s.exercise?.title || 'تمرين مرتبط'}
                    </p>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-[#6B6682] tabular-nums">
                      <span>{s.steps?.length || 0} خطوات</span>
                      {s.match_confidence ? (
                        <span>تطابق {Math.round(Number(s.match_confidence) * 100)}%</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Source Chunks Column */}
            <div className="space-y-3">
              <h3 className="font-cairo text-sm font-bold text-[#231B42]">
                مقاطع المصدر ({chunks.length})
              </h3>
              {chunks.map((c) => {
                const badge = STATUS_BADGES[c.verification_status] || STATUS_BADGES.pending;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectChunk(c)}
                    className="w-full rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4 text-right transition-colors hover:border-[#BEB6DB] hover:bg-[#FAF9FE]"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-xs text-[#6B6682] tabular-nums">
                        {c.block_type} · ص {c.page_number || '-'}
                      </span>
                    </div>
                    <p className="font-cairo text-sm font-bold text-[#231B42]">
                      {c.title || 'مقطع مستخرج بصرياً'}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-[#5E5875]">
                      {c.content_markdown}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )
      ) : (
        /* Split-Screen Side-by-Side Audit Workspace */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg border border-[#E5E3F0] px-3 py-1.5 text-xs font-semibold text-[#4D3C82] hover:bg-[#F8F7FC]"
              >
                → العودة للقائمة
              </button>
              <span
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                  (STATUS_BADGES[currentVerifStatus] || STATUS_BADGES.pending).cls
                }`}
              >
                {(STATUS_BADGES[currentVerifStatus] || STATUS_BADGES.pending).label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setLivePreviewMode((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-1.5 text-xs font-semibold text-[#2B224C] hover:bg-[#F0EDF8]"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{livePreviewMode ? 'وضع التحرير' : 'معاينة KaTeX'}</span>
              </button>

              {selected.kind === 'solution' ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleReverify()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#C9C0E4] bg-[#F5F3FB] px-3 py-1.5 text-xs font-semibold text-[#4D3C82] hover:bg-[#ECE8F8] disabled:opacity-60"
                >
                  {busyAction === 'reverify' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  <span>إعادة الفحص الرمزي</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleArchive()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8C5BF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#9A3C2E] hover:bg-[#FDF2F0] disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>أرشفة</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleApprove()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4D3C82] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-60"
              >
                {busyAction === 'approve' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#C5F3DA]" />
                )}
                <span>اعتماد ونشر للطالب ✓</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {/* RIGHT PANE (RTL first column): Original PDF / Image Preview */}
            <section className="flex flex-col overflow-hidden rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF]">
              <div className="flex items-center justify-between border-b border-[#E5E3F0] bg-[#FAF9FE] px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#231B42]">
                  <FileText className="h-4 w-4 text-[#4D3C82]" />
                  <span>المصدر الأصلي المرفوع (ص {previewPage})</span>
                </div>
                {previewUrl ? (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4D3C82] hover:underline"
                  >
                    <span>فتح منفصل</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>

              <div className="relative min-h-[460px] flex-1 bg-[#F8F7FC]">
                {previewLoading ? (
                  <div className="flex h-full min-h-[460px] items-center justify-center gap-2 text-xs text-[#6B6682]">
                    <Loader2 className="h-5 w-5 animate-spin text-[#4D3C82]" />
                    <span>جاري توليد رابط المعاينة الآمن...</span>
                  </div>
                ) : previewUrl ? (
                  previewIsImage ? (
                    <img
                      src={previewUrl}
                      alt="معاينة صفحة المصدر"
                      className="h-full max-h-[680px] w-full object-contain p-2"
                    />
                  ) : (
                    <iframe
                      title="معاينة ملف PDF الأصلي"
                      src={`${previewUrl}#page=${previewPage}`}
                      className="h-[640px] w-full border-0"
                    />
                  )
                ) : (
                  <div className="flex h-full min-h-[420px] flex-col items-center justify-center p-6 text-center text-xs text-[#6B6682]">
                    <FileText className="mb-2 h-8 w-8 text-[#B5AECB]" />
                    <p>لا يوجد ملف مصدر مرتبط للمعاينة الجانبية لهذا العنصر.</p>
                  </div>
                )}
              </div>
            </section>

            {/* LEFT PANE (RTL second column): Editable KaTeX/Steps Editor + CAS Log */}
            <section className="space-y-4 overflow-y-auto rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 xl:max-h-[700px]">
              {/* CAS Verification Log */}
              {diagnostics.length > 0 ? (
                <div className="rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-3.5">
                  <h4 className="mb-2 font-cairo text-xs font-bold text-[#231B42]">
                    سجل الفحص الرمزي (CAS Diagnostics)
                  </h4>
                  <ul className="space-y-1.5 text-xs">
                    {diagnostics.map((d, idx) => (
                      <li
                        key={idx}
                        className={`flex items-start gap-2 rounded-lg px-2.5 py-1.5 ${
                          d.status === 'failed' || d.status === 'flagged' || !d.ok
                            ? 'bg-[#FDF2F0] text-[#9A3C2E]'
                            : d.status === 'passed'
                              ? 'bg-[#EFF8F3] text-[#1C5D3B]'
                              : 'bg-[#FFFFFF] text-[#5E5875]'
                        }`}
                      >
                        {d.status === 'failed' || !d.ok ? (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{d.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {selected.kind === 'solution' ? (
                <div className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A4561]">
                      عنوان طريقة الحل
                    </label>
                    <input
                      type="text"
                      value={editMethodTitle}
                      onChange={(e) => setEditMethodTitle(e.target.value)}
                      className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-cairo text-sm font-bold text-[#231B42]">
                        الخطوات ({editSteps.length})
                      </h4>
                      {!livePreviewMode ? (
                        <button
                          type="button"
                          onClick={addStep}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E3F0] px-2.5 py-1 text-xs font-semibold text-[#4D3C82] hover:bg-[#FAF9FE]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>إضافة خطوة</span>
                        </button>
                      ) : null}
                    </div>

                    {editSteps.map((st, idx) => (
                      <div
                        key={idx}
                        className="space-y-2 rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-3.5"
                      >
                        {livePreviewMode ? (
                          <div>
                            <p className="font-cairo text-xs font-bold text-[#4D3C82]">
                              الخطوة {idx + 1}: {st.title}
                            </p>
                            <div className="mt-1.5 text-sm">
                              <MathMarkdown forceDir="rtl" content={st.body} />
                            </div>
                            {st.math_latex ? (
                              <div dir="ltr" className="mt-2 rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] p-2">
                                <MathMarkdown forceDir="ltr" content={st.math_latex} mathOnlyDisplay />
                              </div>
                            ) : null}
                            {st.why_explanation ? (
                              <p className="mt-2 rounded-lg bg-[#F0EDF8] px-3 py-1.5 text-xs text-[#3D2E6B]">
                                لماذا هذه الخطوة؟ {st.why_explanation}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <>
                            <input
                              type="text"
                              value={st.title}
                              onChange={(e) => updateStepField(idx, 'title', e.target.value)}
                              placeholder={`عنوان الخطوة ${idx + 1}`}
                              className="w-full rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold"
                            />
                            <textarea
                              rows={2}
                              value={st.body}
                              onChange={(e) => updateStepField(idx, 'body', e.target.value)}
                              placeholder="شرح الخطوة (Markdown + $LaTeX$)"
                              className="w-full rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                            />
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                type="text"
                                dir="ltr"
                                value={st.math_latex || ''}
                                onChange={(e) => updateStepField(idx, 'math_latex', e.target.value)}
                                placeholder="LaTeX formula"
                                className="rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs"
                              />
                              <input
                                type="text"
                                dir="ltr"
                                value={st.sympy_expr || ''}
                                onChange={(e) => updateStepField(idx, 'sympy_expr', e.target.value)}
                                placeholder="SymPy expr e.g. (1+i)^2 = 2*i"
                                className="rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs"
                              />
                            </div>
                            <input
                              type="text"
                              value={st.why_explanation || ''}
                              onChange={(e) => updateStepField(idx, 'why_explanation', e.target.value)}
                              placeholder="لماذا هذه الخطوة؟ (اختياري)"
                              className="w-full rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                            />
                          </>
                        )}
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A4561]">
                      الناتج النهائي
                    </label>
                    {livePreviewMode ? (
                      <div className="rounded-xl border border-[#C9BFE3] bg-[#F4F1FA] p-3 text-sm">
                        <MathMarkdown forceDir="rtl" content={editFinalAnswer} />
                      </div>
                    ) : (
                      <textarea
                        rows={2}
                        value={editFinalAnswer}
                        onChange={(e) => setEditFinalAnswer(e.target.value)}
                        className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-xs"
                      />
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C3408]">
                      انتبه للخطأ الشائع (اختياري)
                    </label>
                    <textarea
                      rows={2}
                      value={editCommonMistake}
                      onChange={(e) => setEditCommonMistake(e.target.value)}
                      className="w-full rounded-xl border border-[#ECC99A] bg-[#FDF6EB] px-3 py-2 text-xs text-[#4A2B0A]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A4561]">
                      عنوان المقطع
                    </label>
                    <input
                      type="text"
                      value={editChunkTitle}
                      onChange={(e) => setEditChunkTitle(e.target.value)}
                      className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A4561]">
                      المحتوى (Markdown + LaTeX)
                    </label>
                    {livePreviewMode ? (
                      <div className="rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-4 text-sm">
                        <MathMarkdown forceDir="rtl" content={editChunkMarkdown} />
                      </div>
                    ) : (
                      <textarea
                        rows={14}
                        value={editChunkMarkdown}
                        onChange={(e) => setEditChunkMarkdown(e.target.value)}
                        className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] p-3 font-mono text-xs leading-relaxed"
                      />
                    )}
                  </div>
                  <p className="text-xs text-[#6B6682]">
                    عند الضغط على «اعتماد ونشر للطالب ✓» سيتم توليد متجه تضمين 768 بُعد عبر Gemini وحفظه في pgvector تلقائياً.
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
