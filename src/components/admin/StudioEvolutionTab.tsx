import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  addEvolutionRule,
  applyPendingEvolutionPatch,
  deleteEvolutionRule,
  EvolutionApiError,
  fetchEvolutionDashboard,
  rollbackEvolutionPatch,
  runEvolutionAnalyzeAndHeal,
  updateEvolutionRule,
  type EvolutionDashboardResponse,
  type LearnedRuleClient,
} from '../../services/aiEvolutionService';

interface StudioEvolutionTabProps {
  textbookId: string;
}

const SOURCE_LABELS: Record<LearnedRuleClient['source'], { label: string; cls: string }> = {
  file_analysis: { label: 'من الملفات', cls: 'bg-[#EFEBF9] text-[#4D3C82]' },
  admin_edit: { label: 'من تعديلاتك', cls: 'bg-sky-50 text-sky-700' },
  incident: { label: 'من الأعطال', cls: 'bg-rose-50 text-rose-700' },
  manual: { label: 'يدوي', cls: 'bg-[#FEF5E8] text-[#945B1A]' },
};

const SCOPE_LABELS: Record<LearnedRuleClient['scope'], string> = {
  global: 'عام',
  extraction: 'استخراج PDF',
  latex: 'LaTeX',
  classification: 'تصنيف الأسئلة',
  tutor: 'المعلم الذكي',
};

function formatSnippet(val: any): string {
  if (val === null || val === undefined) return '—';
  const s = typeof val === 'string' ? val : JSON.stringify(val);
  return s.length > 220 ? `${s.slice(0, 220)}…` : s;
}

export function StudioEvolutionTab({ textbookId }: StudioEvolutionTabProps) {
  const [dashboard, setDashboard] = useState<EvolutionDashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [runningMode, setRunningMode] = useState<'preview' | 'apply_safe_fixes' | null>(null);
  const [errorState, setErrorState] = useState<{ code?: string; message: string; detail?: string } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newRuleText, setNewRuleText] = useState('');
  const [newRuleScope, setNewRuleScope] = useState<LearnedRuleClient['scope']>('extraction');
  const [addingRule, setAddingRule] = useState(false);

  const [busyPatchId, setBusyPatchId] = useState<string | null>(null);
  const [expandedIncidentId, setExpandedIncidentId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 4000);
  };

  const setErr = (err: any) => {
    if (err instanceof EvolutionApiError) {
      setErrorState({ code: err.code, message: err.message, detail: err.detail });
    } else {
      setErrorState({ message: err?.message || 'حدث خطأ غير متوقع.' });
    }
  };

  const loadDashboard = async () => {
    if (!textbookId) return;
    setLoading(true);
    setErrorState(null);
    try {
      const data = await fetchEvolutionDashboard(textbookId);
      setDashboard(data);
    } catch (err: any) {
      setErr(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [textbookId]);

  const handleAnalyze = async (mode: 'preview' | 'apply_safe_fixes') => {
    if (!textbookId) return;
    setRunningMode(mode);
    setErrorState(null);
    try {
      const res = await runEvolutionAnalyzeAndHeal(textbookId, mode);
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              healthScore: res.healthScore,
              learnedRules: res.learnedRules,
              patchHistory: res.patchHistory,
              lastAudit: res.lastAudit,
            }
          : prev
      );
      if (mode === 'apply_safe_fixes') {
        notify(
          `تم الفحص والتطبيق عبر ${res.modelUsed}: ${res.appliedPatches.length} إصلاحاً، ${res.addedRules.length} قاعدة جديدة.`
        );
      } else {
        notify(
          `اكتملت المعاينة عبر ${res.modelUsed}: ${res.pendingPatches.length} إصلاحاً مقترحاً، ${res.codeIncidents.length} تشخيص كود.`
        );
      }
      await loadDashboard();
    } catch (err: any) {
      setErr(err);
    } finally {
      setRunningMode(null);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textbookId || !newRuleText.trim()) return;
    setAddingRule(true);
    setErrorState(null);
    try {
      const res = await addEvolutionRule({
        textbookId,
        scope: newRuleScope,
        ruleText: newRuleText.trim(),
      });
      setDashboard((prev) => (prev ? { ...prev, learnedRules: res.learnedRules } : prev));
      setNewRuleText('');
      notify('تم حفظ قاعدة التعلّم الجديدة وتفعيلها فوراً.');
    } catch (err: any) {
      setErr(err);
    } finally {
      setAddingRule(false);
    }
  };

  const handleToggleRule = async (rule: LearnedRuleClient) => {
    try {
      const res = await updateEvolutionRule(rule.id, {
        textbookId,
        isActive: !rule.isActive,
      });
      setDashboard((prev) => (prev ? { ...prev, learnedRules: res.learnedRules } : prev));
    } catch (err: any) {
      setErr(err);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      const res = await deleteEvolutionRule(ruleId, textbookId);
      setDashboard((prev) => (prev ? { ...prev, learnedRules: res.learnedRules } : prev));
      notify('تم حذف القاعدة من الذاكرة.');
    } catch (err: any) {
      setErr(err);
    }
  };

  const handleApplyPending = async (patchId: string) => {
    setBusyPatchId(patchId);
    setErrorState(null);
    try {
      const res = await applyPendingEvolutionPatch(patchId, textbookId);
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              patchHistory: res.patchHistory,
              lastAudit: prev.lastAudit
                ? { ...prev.lastAudit, pendingPatches: res.pendingPatches }
                : null,
            }
          : prev
      );
      notify('تم تطبيق الإصلاح وحفظ نسخة تراجع آمنة (Rollback).');
    } catch (err: any) {
      setErr(err);
    } finally {
      setBusyPatchId(null);
    }
  };

  const handleRollback = async (patchId: string) => {
    setBusyPatchId(patchId);
    setErrorState(null);
    try {
      const res = await rollbackEvolutionPatch(patchId, textbookId);
      setDashboard((prev) => (prev ? { ...prev, patchHistory: res.patchHistory } : prev));
      notify('تم التراجع عن الإصلاح واستعادة القيمة الأصلية بنجاح.');
    } catch (err: any) {
      setErr(err);
    } finally {
      setBusyPatchId(null);
    }
  };

  const handleCopyPrompt = async (id: string, prompt: string) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setErrorState({ message: 'تعذر النسخ التلقائي إلى الحافظة. انسخ النص يدوياً.' });
    }
  };

  if (!textbookId) {
    return (
      <div className="bg-white rounded-2xl border border-[#E7E3F3] p-10 text-center text-sm text-[#6B628A]">
        اختر كتاباً دراسياً من القائمة العلوية لتشغيل مركز التطوير والتعلّم الذاتي.
      </div>
    );
  }

  const score = dashboard?.healthScore ?? 0;
  const scoreTone =
    score >= 85
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : score >= 60
      ? 'text-amber-800 bg-amber-50 border-amber-200'
      : 'text-rose-700 bg-rose-50 border-rose-200';

  const pendingPatches = dashboard?.lastAudit?.pendingPatches || [];
  const codeIncidents = dashboard?.lastAudit?.codeIncidents || [];

  return (
    <div dir="rtl" className="space-y-6">
      {/* Honest Capability Banner */}
      <div className="rounded-xl border border-[#D8D2EB] bg-[#F3F0FA] px-4 py-2.5 text-xs text-[#3D3169] flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          الإصلاح التلقائي داخل المنصة يشمل المحتوى والـ LaTeX وقواعد الذكاء والتصنيف؛ أما أعطال الكود المصدري فتظهر كـ «برومبت إصلاح جاهز للنسخ».
        </span>
        {dashboard && (
          <span className="text-[11px] font-bold text-[#4D3C82]">
            تعديلات الإدارة المتعلَّم منها: {dashboard.editDiffsCount}
          </span>
        )}
      </div>

      {feedback && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {errorState && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-900 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {errorState.code ? `[${errorState.code}] ` : ''}
              {errorState.message}
            </span>
          </div>
          {errorState.detail && (
            <div dir="ltr" className="font-mono text-[11px] bg-white/70 rounded p-2 text-left break-all">
              {errorState.detail}
            </div>
          )}
        </div>
      )}

      {/* Health Score & Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#2D2352] flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#4D3C82]" />
              مؤشر صحة المنهج
            </h2>
            <button
              type="button"
              onClick={loadDashboard}
              disabled={loading}
              className="p-1.5 rounded-lg bg-[#F3F0FA] text-[#4D3C82] hover:bg-[#E7E1F6]"
              title="تحديث المؤشرات"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className={`rounded-2xl border-2 p-5 text-center ${scoreTone}`}>
            <div className="text-4xl font-extrabold tabular-nums">
              {loading && !dashboard ? '—' : `${score}%`}
            </div>
            <div className="text-xs font-bold mt-1">
              {score >= 85
                ? 'جودة ممتازة واستقرار عالٍ'
                : score >= 60
                ? 'بحاجة إلى تحسينات محدودة'
                : 'توجد أخطاء تحتاج معالجة فورية'}
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => handleAnalyze('preview')}
              disabled={runningMode !== null}
              className="w-full py-2.5 rounded-xl bg-[#F0B775] hover:bg-[#e5a862] text-[#2D2352] font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              {runningMode === 'preview' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              تشغيل الفحص والتعلّم (معاينة)
            </button>
            <button
              type="button"
              onClick={() => handleAnalyze('apply_safe_fixes')}
              disabled={runningMode !== null}
              className="w-full py-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              {runningMode === 'apply_safe_fixes' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wrench className="w-4 h-4" />
              )}
              فحص + تطبيق الإصلاحات الآمنة تلقائياً
            </button>
          </div>
        </div>

        <div className="lg:col-span-8 bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-[#2D2352]">
            المؤشرات الحتمية المكتشفة (تكلفة AI صفر)
          </h3>
          {dashboard ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'أخطاء LaTeX', value: dashboard.counts.latexIssues, warn: dashboard.counts.latexIssues > 0 },
                { label: 'أسئلة بلا حل', value: dashboard.counts.missingSolutions, warn: dashboard.counts.missingSolutions > 0 },
                { label: 'بلا خطأ شائع', value: dashboard.counts.missingCommonMistake, warn: dashboard.counts.missingCommonMistake > 0 },
                { label: 'تكرار محتمل', value: dashboard.counts.duplicates, warn: dashboard.counts.duplicates > 0 },
                { label: 'دروس بلا بطاقات', value: dashboard.counts.lessonsMissingFlashcards, warn: dashboard.counts.lessonsMissingFlashcards > 0 },
                { label: 'دروس بلا شرح متدرّج', value: dashboard.counts.lessonsMissingExplanation, warn: dashboard.counts.lessonsMissingExplanation > 0 },
                { label: 'مهام رفع فاشلة', value: dashboard.counts.failedJobs, warn: dashboard.counts.failedJobs > 0 },
                { label: 'أعطال تشغيل', value: dashboard.counts.runtimeIncidents, warn: dashboard.counts.runtimeIncidents > 0 },
              ].map((m) => (
                <div
                  key={m.label}
                  className={`rounded-xl border p-3 ${
                    m.warn
                      ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                      : 'bg-[#FAF9FE] border-[#EFEBF9] text-[#2D2352]'
                  }`}
                >
                  <div className="text-2xl font-extrabold tabular-nums">{m.value}</div>
                  <div className="text-[11px] font-semibold mt-0.5">{m.label}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-[#6B628A]">جارٍ فحص محتوى الكتاب...</div>
          )}

          {dashboard?.lastAudit?.summaryAr && (
            <div className="rounded-xl bg-[#FAF9FE] border border-[#E7E3F3] p-3.5 text-xs text-[#2D2352] space-y-1">
              <div className="font-bold text-[#4D3C82] flex items-center justify-between">
                <span>ملخص آخر تشخيص ذكي</span>
                <span className="text-[10px] font-normal text-[#6B628A]">
                  {dashboard.lastAudit.modelUsed || ''}
                </span>
              </div>
              <p className="leading-relaxed">{dashboard.lastAudit.summaryAr}</p>
            </div>
          )}
        </div>
      </div>

      {/* Pending & Applied Patches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Pending Patches */}
        <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-[#2D2352]">
            إصلاحات محتوى مقترحة ({pendingPatches.length})
          </h3>
          {pendingPatches.length === 0 ? (
            <div className="text-xs text-[#6B628A] py-6 text-center bg-[#FAF9FE] rounded-xl border border-dashed border-[#D8D2EB]">
              لا توجد إصلاحات معلّقة حالياً. شغّل «معاينة» لاكتشاف تحسينات جديدة.
            </div>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {pendingPatches.map((p) => (
                <div key={p.patchId} className="rounded-xl border border-[#E7E3F3] bg-[#FAF9FE] p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#4D3C82]">
                      {p.targetKind} • {p.field}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleApplyPending(p.patchId)}
                      disabled={busyPatchId === p.patchId}
                      className="px-3 py-1 rounded-lg bg-[#4D3C82] text-white font-bold text-[11px] flex items-center gap-1 disabled:opacity-50"
                    >
                      {busyPatchId === p.patchId && <Loader2 className="w-3 h-3 animate-spin" />}
                      تطبيق
                    </button>
                  </div>
                  <p className="text-[#59507A]">{p.reason}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-rose-50/70 border border-rose-200 rounded p-2 break-words">
                      <strong className="text-rose-800 block mb-0.5">قبل:</strong>
                      {formatSnippet(p.currentValue)}
                    </div>
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded p-2 break-words">
                      <strong className="text-emerald-800 block mb-0.5">بعد:</strong>
                      {formatSnippet(p.proposedValue)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Applied Patches with Rollback */}
        <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-[#2D2352]">
            سجل الإصلاحات المطبّقة ({dashboard?.patchHistory.length || 0})
          </h3>
          {!dashboard || dashboard.patchHistory.length === 0 ? (
            <div className="text-xs text-[#6B628A] py-6 text-center bg-[#FAF9FE] rounded-xl border border-dashed border-[#D8D2EB]">
              لم تُطبّق إصلاحات تلقائية بعد لهذا الكتاب.
            </div>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {dashboard.patchHistory.map((snap) => (
                <div key={snap.patchId} className="rounded-xl border border-[#E7E3F3] bg-white p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#2D2352]">
                      {snap.targetKind} • {snap.field}
                    </span>
                    {snap.rolledBack ? (
                      <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[10px] font-bold">
                        تم التراجع
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRollback(snap.patchId)}
                        disabled={busyPatchId === snap.patchId}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-bold text-[11px] flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        تراجع (Rollback)
                      </button>
                    )}
                  </div>
                  <p className="text-[#6B628A]">{snap.reason}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-gray-50 rounded p-2 break-words">
                      <strong className="block mb-0.5">القيمة السابقة:</strong>
                      {formatSnippet(snap.previousValue)}
                    </div>
                    <div className="bg-[#FAF9FE] rounded p-2 break-words">
                      <strong className="block mb-0.5">القيمة الجديدة:</strong>
                      {formatSnippet(snap.newValue)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Active Learning Memory Rules */}
      <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-base font-bold text-[#2D2352] flex items-center gap-2">
            <Brain className="w-5 h-5 text-[#4D3C82]" />
            ذاكرة التعلّم الذاتي ({dashboard?.learnedRules.length || 0} / 25 قاعدة)
          </h3>
        </div>

        <form onSubmit={handleAddRule} className="flex flex-col sm:flex-row gap-2">
          <select
            value={newRuleScope}
            onChange={(e) => setNewRuleScope(e.target.value as LearnedRuleClient['scope'])}
            className="h-10 rounded-xl border border-[#D8D2EB] px-3 text-xs font-semibold bg-white"
          >
            <option value="extraction">استخراج PDF</option>
            <option value="latex">LaTeX</option>
            <option value="classification">تصنيف الأسئلة</option>
            <option value="tutor">المعلم الذكي</option>
            <option value="global">عام</option>
          </select>
          <input
            value={newRuleText}
            onChange={(e) => setNewRuleText(e.target.value)}
            placeholder="أضف قاعدة تعلّم جديدة لتوجيه الاستخراج أو المعلم الذكي..."
            className="flex-1 h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
          />
          <button
            type="submit"
            disabled={addingRule || !newRuleText.trim()}
            className="h-10 px-4 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {addingRule ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-4 h-4" />}
            إضافة قاعدة
          </button>
        </form>

        {!dashboard || dashboard.learnedRules.length === 0 ? (
          <div className="text-xs text-[#6B628A] py-6 text-center bg-[#FAF9FE] rounded-xl border border-dashed border-[#D8D2EB]">
            لا توجد قواعد متعلَّمة بعد. أضف قاعدة يدوياً أو شغّل «فحص + تطبيق الإصلاحات الآمنة».
          </div>
        ) : (
          <div className="space-y-2">
            {dashboard.learnedRules.map((rule) => {
              const src = SOURCE_LABELS[rule.source] || SOURCE_LABELS.manual;
              return (
                <div
                  key={rule.id}
                  className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
                    rule.isActive ? 'bg-white border-[#E7E3F3]' : 'bg-gray-50 border-gray-200 opacity-65'
                  }`}
                >
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      <span className={`px-2 py-0.5 rounded-full ${src.cls}`}>{src.label}</span>
                      <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                        {SCOPE_LABELS[rule.scope]}
                      </span>
                      <span className="text-emerald-700">
                        ثقة {Math.round(rule.confidence * 100)}%
                      </span>
                      <span className="text-[#6B628A]">استخدامات: {rule.hitCount}</span>
                    </div>
                    <p className="text-xs font-medium text-[#1E1A2E]">{rule.ruleText}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(rule)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        rule.isActive
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-gray-200 text-gray-700'
                      }`}
                    >
                      {rule.isActive ? 'مفعّلة' : 'معطّلة'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      title="حذف القاعدة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Code Incident Diagnostics & Copyable Repair Prompts */}
      <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-3">
        <h3 className="text-base font-bold text-[#2D2352] flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-rose-600" />
          تشخيص أعطال الكود وبرومبتات الإصلاح الجاهزة ({codeIncidents.length})
        </h3>

        {codeIncidents.length === 0 ? (
          <div className="text-xs text-[#6B628A] py-5 text-center bg-[#FAF9FE] rounded-xl border border-dashed border-[#D8D2EB]">
            لا توجد أعطال برمجية متكررة مرصودة حالياً.
          </div>
        ) : (
          <div className="space-y-3">
            {codeIncidents.map((inc) => {
              const expanded = expandedIncidentId === inc.id;
              return (
                <div key={inc.id} className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-rose-900 flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] ${
                          inc.severity === 'high'
                            ? 'bg-rose-600 text-white'
                            : inc.severity === 'medium'
                            ? 'bg-amber-500 text-white'
                            : 'bg-gray-500 text-white'
                        }`}
                      >
                        {inc.severity === 'high' ? 'عالية' : inc.severity === 'medium' ? 'متوسطة' : 'منخفضة'}
                      </span>
                      <span>{inc.titleAr}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyPrompt(inc.id, inc.aiStudioFixPrompt)}
                        className="px-3 py-1 rounded-lg bg-[#4D3C82] text-white font-bold text-[11px] flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedId === inc.id ? 'تم النسخ!' : 'نسخ برومبت الإصلاح لـ AI Studio'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedIncidentId(expanded ? null : inc.id)}
                        className="p-1 rounded hover:bg-white"
                      >
                        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <p className="text-rose-950">{inc.rootCauseAr}</p>
                  {expanded && (
                    <pre
                      dir="ltr"
                      className="bg-white border border-rose-200 rounded-lg p-3 text-[11px] font-mono whitespace-pre-wrap text-left text-[#1E1A2E]"
                    >
                      {inc.aiStudioFixPrompt}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
export default StudioEvolutionTab;
