import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Edit3,
  Flame,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import { Button, cn } from '../../components/ui/Button';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { useAuthStore } from '../../store/authStore';
import { useTranslation } from '../../i18n';
import { cortexAdminService } from '../../services/cortexAdminService';
import { CortexQaMemoryTab } from '../../components/admin/CortexQaMemoryTab';
import type {
  ChapterHeatmapCell,
  CortexInsightsResponse,
  CortexProposalStatus,
  CortexUpgradeProposal,
  CurriculumBottleneckItem,
  SearchSignalItem,
} from '../../types/cortex';

type CortexTab = 'pulse' | 'bottlenecks' | 'search' | 'qa_memory' | 'upgrades';

function getHeatmapTone(readiness: number, trackedProfiles: number): {
  bg: string;
  border: string;
  bar: string;
  badge: string;
  text: string;
} {
  if (trackedProfiles === 0) {
    return {
      bg: 'bg-[#F8F7FC]',
      border: 'border-[#DDD9EE]',
      bar: 'bg-[#C8C3E6]',
      badge: 'bg-[#EAE7F5] text-[#5B557E]',
      text: 'text-[#5B557E]',
    };
  }
  if (readiness >= 75) {
    return {
      bg: 'bg-gradient-to-br from-[#4D3C82] to-[#3A2B66]',
      border: 'border-[#8B85C9]/50',
      bar: 'bg-[#F0B775]',
      badge: 'bg-white/15 text-[#FDE4C4]',
      text: 'text-white',
    };
  }
  if (readiness >= 55) {
    return {
      bg: 'bg-gradient-to-br from-[#EFEDFB] to-[#E5E2F7]',
      border: 'border-[#8B85C9]/45',
      bar: 'bg-[#4D3C82]',
      badge: 'bg-[#4D3C82]/12 text-[#4D3C82]',
      text: 'text-[#1E1B3A]',
    };
  }
  return {
    bg: 'bg-gradient-to-br from-[#FFF7EC] to-[#FDEBD2]',
    border: 'border-[#F0B775]/60',
    bar: 'bg-[#C76A15]',
    badge: 'bg-[#C76A15]/12 text-[#8C470A]',
    text: 'text-[#3D2209]',
  };
}

function formatDurationMinutes(seconds: number, isEn: boolean): string {
  if (seconds < 60) return isEn ? `${seconds}s` : `${seconds} ث`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return isEn ? `${mins}m` : `${mins} د`;
  const hours = (mins / 60).toFixed(1);
  return isEn ? `${hours}h` : `${hours} س`;
}

export function AdminCortex() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';

  const [activeTab, setActiveTab] = useState<CortexTab>('pulse');
  const [insights, setInsights] = useState<CortexInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [exportingDkt, setExportingDkt] = useState(false);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [mutatingProposalId, setMutatingProposalId] = useState<string | null>(null);

  const [proposalFilter, setProposalFilter] = useState<'all' | CortexProposalStatus>('all');
  const [expandedProposalId, setExpandedProposalId] = useState<string | null>(null);
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    diagnosis: string;
    improvedExplanationPatch: string;
    trapTitle: string;
    wrongApproachLatex: string;
    rightApproachLatex: string;
    goldenRule: string;
  } | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    try {
      const data = await cortexAdminService.getCortexInsights();
      setInsights(data);
      if (data.proposals.length > 0 && !expandedProposalId) {
        const firstPending = data.proposals.find((p) => p.status === 'pending') || data.proposals[0];
        setExpandedProposalId(firstPending.id);
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to load Cortex insights.' : 'تعذر تحميل مؤشرات نواة مِعيار.'),
      });
    } finally {
      setLoading(false);
    }
  }, [isEn, expandedProposalId]);

  useEffect(() => {
    loadInsights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRunAnalyze = async () => {
    setAnalyzing(true);
    setFeedback(null);
    try {
      const data = await cortexAdminService.runCortexAnalyze();
      setInsights(data);
      setFeedback({
        type: 'success',
        text: isEn
          ? 'Collective cognitive snapshot refreshed and saved.'
          : 'تم تشغيل التحليل الجماعي وتحديث اللقطة التنفيذية بنجاح.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to run analysis.' : 'تعذر تشغيل التحليل الجماعي.'),
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExportDkt = async () => {
    if (!isAdmin) return;
    setExportingDkt(true);
    setFeedback(null);
    try {
      const { rowCount, filename } = await cortexAdminService.downloadDktDataset();
      setFeedback({
        type: 'success',
        text: isEn
          ? `Exported ${rowCount} anonymized sequences to ${filename}.`
          : `تم تصدير ${rowCount} تفاعل مجهول الهوية إلى الملف ${filename}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to export dataset.' : 'تعذر تصدير مجموعة البيانات.'),
      });
    } finally {
      setExportingDkt(false);
    }
  };

  const handleGenerateFromBottleneck = async (item: CurriculumBottleneckItem) => {
    const key = `bn:${item.docId}`;
    setGeneratingKey(key);
    setFeedback(null);
    try {
      const proposal = await cortexAdminService.generateCortexProposal({
        targetType: item.entityType === 'lesson' ? 'lesson' : 'question',
        targetId: item.entityId,
        targetTitle: item.title,
        skillId: item.skillId,
        metricsSnapshot: {
          confusionScore: item.confusionScore,
          rereadEvents: item.rereadEvents,
          aiTutorEscalations: item.aiTutorEscalations,
          wrongRatePct: item.wrongRatePct,
        },
      });
      setInsights((prev) =>
        prev
          ? {
              ...prev,
              summary: {
                ...prev.summary,
                pendingProposalsCount: prev.summary.pendingProposalsCount + 1,
              },
              proposals: [proposal, ...prev.proposals],
            }
          : prev
      );
      setExpandedProposalId(proposal.id);
      setProposalFilter('all');
      setActiveTab('upgrades');
      setFeedback({
        type: 'success',
        text: isEn
          ? 'Smart upgrade proposal generated and queued for review.'
          : 'تم توليد مقترح تطوير ذكي وإضافته إلى مختبر المراجعة بنجاح.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Could not generate proposal.' : 'تعذر توليد مقترح التطوير الذكي.'),
      });
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleGenerateFromSearchGap = async (gap: SearchSignalItem) => {
    const key = `gap:${gap.docId}`;
    setGeneratingKey(key);
    setFeedback(null);
    try {
      const proposal = await cortexAdminService.generateCortexProposal({
        targetType: 'search_gap',
        targetId: gap.docId,
        targetTitle: gap.query,
        metricsSnapshot: {
          totalSearches: gap.totalSearches,
          zeroResultCount: gap.zeroResultCount,
        },
      });
      setInsights((prev) =>
        prev
          ? {
              ...prev,
              summary: {
                ...prev.summary,
                pendingProposalsCount: prev.summary.pendingProposalsCount + 1,
              },
              proposals: [proposal, ...prev.proposals],
            }
          : prev
      );
      setExpandedProposalId(proposal.id);
      setProposalFilter('all');
      setActiveTab('upgrades');
      setFeedback({
        type: 'success',
        text: isEn
          ? 'Search-gap curriculum proposal generated.'
          : 'تم توليد مقترح لسد فجوة البحث وإضافته إلى مختبر التطوير.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Could not generate proposal.' : 'تعذر توليد مقترح سد الفجوة.'),
      });
    } finally {
      setGeneratingKey(null);
    }
  };

  const startEditingProposal = (p: CortexUpgradeProposal) => {
    setExpandedProposalId(p.id);
    setEditingProposalId(p.id);
    setEditDraft({
      title: p.title,
      diagnosis: p.diagnosis,
      improvedExplanationPatch: p.improvedExplanationPatch,
      trapTitle: p.ministerialTrapWarning?.trapTitle || '',
      wrongApproachLatex: p.ministerialTrapWarning?.wrongApproachLatex || '',
      rightApproachLatex: p.ministerialTrapWarning?.rightApproachLatex || '',
      goldenRule: p.ministerialTrapWarning?.goldenRule || '',
    });
  };

  const handleProposalAction = async (
    proposal: CortexUpgradeProposal,
    action: 'approve_apply' | 'edit' | 'dismiss'
  ) => {
    if (action === 'approve_apply' && !isAdmin) return;
    setMutatingProposalId(proposal.id);
    setFeedback(null);
    try {
      const editedPayload =
        editingProposalId === proposal.id && editDraft
          ? {
              title: editDraft.title,
              diagnosis: editDraft.diagnosis,
              improvedExplanationPatch: editDraft.improvedExplanationPatch,
              ministerialTrapWarning: {
                trapTitle: editDraft.trapTitle,
                wrongApproachLatex: editDraft.wrongApproachLatex,
                rightApproachLatex: editDraft.rightApproachLatex,
                goldenRule: editDraft.goldenRule,
              },
            }
          : undefined;

      const updated = await cortexAdminService.updateCortexProposal(
        proposal.id,
        action,
        editedPayload
      );

      setInsights((prev) => {
        if (!prev) return prev;
        const nextProposals = prev.proposals.map((p) => (p.id === updated.id ? updated : p));
        return {
          ...prev,
          proposals: nextProposals,
          summary: {
            ...prev.summary,
            pendingProposalsCount: nextProposals.filter((p) => p.status === 'pending').length,
            appliedProposalsCount: nextProposals.filter(
              (p) => p.status === 'applied' || p.status === 'approved'
            ).length,
          },
        };
      });

      if (action === 'edit' || action === 'approve_apply' || action === 'dismiss') {
        setEditingProposalId(null);
        setEditDraft(null);
      }

      setFeedback({
        type: 'success',
        text:
          action === 'approve_apply'
            ? updated.status === 'applied'
              ? isEn
                ? 'Proposal approved and applied directly to the live lesson.'
                : 'تم اعتماد المقترح وتطبيقه مباشرة على الدرس المنهجي بنجاح.'
              : isEn
                ? 'Proposal approved and marked ready for Content Studio.'
                : 'تم اعتماد المقترح وتجهيزه للإنشاء في استوديو المحتوى.'
            : action === 'dismiss'
              ? isEn
                ? 'Proposal dismissed.'
                : 'تم رفض المقترح وحفظ القرار.'
              : isEn
                ? 'Proposal edits saved.'
                : 'تم حفظ تعديلات المقترح بنجاح.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to update proposal.' : 'تعذر تحديث المقترح.'),
      });
    } finally {
      setMutatingProposalId(null);
    }
  };

  const filteredProposals = useMemo(() => {
    const list = insights?.proposals || [];
    if (proposalFilter === 'all') return list;
    if (proposalFilter === 'applied') {
      return list.filter((p) => p.status === 'applied' || p.status === 'approved');
    }
    return list.filter((p) => p.status === proposalFilter);
  }, [insights?.proposals, proposalFilter]);

  const errorChartData = useMemo(() => {
    return (insights?.errorDnaBreakdown || []).map((item) => ({
      name: isEn ? item.labelEn : item.labelAr,
      count: item.count,
      sharePct: item.sharePct,
    }));
  }, [insights?.errorDnaBreakdown, isEn]);

  const tabs: Array<{
    id: CortexTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      id: 'pulse',
      label: isEn ? 'Live Cognitive Pulse' : 'الرادار الحي',
      icon: Activity,
    },
    {
      id: 'bottlenecks',
      label: isEn ? 'Curriculum Bottlenecks' : 'اختناقات المنهج والشرح',
      icon: Flame,
      badge: insights?.summary.totalBottlenecks || 0,
    },
    {
      id: 'search',
      label: isEn ? 'Search & Focus Intelligence' : 'رادار البحث والتركيز',
      icon: Search,
      badge: insights?.summary.unmetSearchGapsCount || 0,
    },
    {
      id: 'qa_memory',
      label: isEn ? 'Smart Q&A Memory' : 'ذاكرة الأسئلة الذكية',
      icon: Database,
    },
    {
      id: 'upgrades',
      label: isEn ? 'Self-Healing Queue' : 'مختبر التطوير الذاتي',
      icon: Sparkles,
      badge: insights?.summary.pendingProposalsCount || 0,
    },
  ];

  const statusMeta: Record<CortexProposalStatus, { labelAr: string; labelEn: string; cls: string }> = {
    pending: {
      labelAr: 'قيد المراجعة',
      labelEn: 'Pending Review',
      cls: 'bg-[#F0B775]/20 text-[#8C470A] border-[#F0B775]/50',
    },
    approved: {
      labelAr: 'معتمد للتجهيز',
      labelEn: 'Approved',
      cls: 'bg-[#8B85C9]/20 text-[#4D3C82] border-[#8B85C9]/45',
    },
    applied: {
      labelAr: 'مطبّق على المنهج',
      labelEn: 'Applied Live',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    dismissed: {
      labelAr: 'مرفوض',
      labelEn: 'Dismissed',
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
    },
  };

  return (
    <div className="space-y-6 pb-14 min-w-0">
      {/* Executive Obsidian-Iris Command Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-[#141026] text-white border border-[#8B85C9]/25 shadow-[0_24px_60px_-28px_rgba(20,16,38,0.65)]">
        {/* Subtle Architectural Blueprint Grid */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.08]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="cortex-grid" width="44" height="44" patternUnits="userSpaceOnUse">
              <path d="M 44 0 L 0 0 0 44" fill="none" stroke="#8B85C9" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#cortex-grid)" />
          <circle cx="88%" cy="18%" r="160" fill="none" stroke="#F0B775" strokeWidth="1" />
          <circle cx="88%" cy="18%" r="220" fill="none" stroke="#8B85C9" strokeWidth="0.7" />
        </svg>

        <div className="relative z-10 p-5 sm:p-7 lg:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#4D3C82]/70 border border-[#8B85C9]/40 text-xs font-bold text-[#FDE4C4]">
                <BrainCircuit className="w-3.5 h-3.5 text-[#F0B775]" />
                {isEn ? 'Miyar Cortex • Phase 3' : 'نواة مِعيار العصبية • المرحلة 3'}
              </span>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold',
                  isAdmin
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-[#8B85C9]/20 border-[#8B85C9]/40 text-[#E6E3FA]'
                )}
              >
                {isAdmin ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isEn ? 'Executive Control' : 'تحكّم إداري كامل'}
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    {isEn ? 'Classroom Insights (Read-Only Apply)' : 'رؤى الصف الدراسي (تطبيق المنهج للإدارة فقط)'}
                  </>
                )}
              </span>
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-black font-cairo tracking-tight text-white">
                {isEn
                  ? 'Self-Healing Curriculum & Intelligence Command'
                  : 'مركز قيادة التطوير الذاتي والذكاء المنهجي'}
              </h1>
              <p className="text-sm text-[#CFC9E8] mt-1.5 max-w-2xl leading-relaxed">
                {isEn
                  ? 'Aggregated, strictly anonymized signals across all 6 Iraqi 6th Scientific Math chapters — turning real learning friction into reviewed curriculum upgrades.'
                  : 'قراءة جماعية مجهولة الهوية بالكامل لجميع فصول رياضيات السادس العلمي الستة، لتحويل نقاط التعثر والبحث غير المغطى إلى ترقيات منهجية تخضع للمراجعة البشرية.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              onClick={handleRunAnalyze}
              disabled={analyzing || loading}
              className="min-h-[44px] px-4 rounded-xl bg-[#F0B775] hover:bg-[#e5a862] text-[#1E1B3A] font-bold gap-2 border-0"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              {isEn ? 'Run Collective Analysis' : 'تشغيل التحليل الجماعي'}
            </Button>

            {isAdmin ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleExportDkt}
                disabled={exportingDkt}
                className="min-h-[44px] px-4 rounded-xl bg-[#1F183B] hover:bg-[#2B2252] text-white border-[#8B85C9]/45 font-bold gap-2"
              >
                {exportingDkt ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4 text-[#F0B775]" />
                )}
                {isEn ? 'Export DKT JSONL' : 'تصدير بيانات DKT'}
              </Button>
            ) : (
              <div className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-white/5 border border-white/15 text-xs text-[#CFC9E8]">
                <Lock className="w-3.5 h-3.5 text-[#F0B775]" />
                {isEn ? 'DKT Export: Admin Only' : 'التصدير متاح للإدارة فقط'}
              </div>
            )}
          </div>
        </div>

        {/* Integrated Telemetry Strip (Not generic KPI cards) */}
        <div className="relative z-10 border-t border-[#8B85C9]/20 bg-[#100C20]/70 px-5 sm:px-7 lg:px-8 py-4 grid grid-cols-2 md:grid-cols-5 gap-4">
          <div>
            <p className="text-[11px] font-medium text-[#A9A2CD]">
              {isEn ? 'Readiness Band' : 'نطاق الجاهزية التقديري'}
            </p>
            <p className="text-lg sm:text-xl font-black text-[#F0B775] tabular-nums mt-0.5" dir="ltr">
              {insights && insights.summary.trackedStudentProfiles > 0
                ? `${insights.summary.avgReadinessLow}–${insights.summary.avgReadinessHigh}/100`
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#A9A2CD]">
              {isEn ? 'Active Profiles' : 'الملفات النشطة'}
            </p>
            <p className="text-lg sm:text-xl font-black text-white tabular-nums mt-0.5">
              {insights?.summary.trackedStudentProfiles ?? '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#A9A2CD]">
              {isEn ? 'Curriculum Bottlenecks' : 'اختناقات مرصودة'}
            </p>
            <p className="text-lg sm:text-xl font-black text-white tabular-nums mt-0.5">
              {insights?.summary.totalBottlenecks ?? '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#A9A2CD]">
              {isEn ? 'Unmet Search Gaps' : 'فجوات بحث غير مغطاة'}
            </p>
            <p className="text-lg sm:text-xl font-black text-[#FDE4C4] tabular-nums mt-0.5">
              {insights?.summary.unmetSearchGapsCount ?? '—'}
            </p>
          </div>
          <div className="col-span-2 md:col-span-1">
            <p className="text-[11px] font-medium text-[#A9A2CD]">
              {isEn ? 'Upgrades Pending / Live' : 'مقترحات معلّقة / مطبّقة'}
            </p>
            <p className="text-lg sm:text-xl font-black text-white tabular-nums mt-0.5">
              {insights ? (
                <>
                  <span className="text-[#F0B775]">{insights.summary.pendingProposalsCount}</span>
                  <span className="text-[#7F78A8] mx-1">/</span>
                  <span className="text-emerald-300">{insights.summary.appliedProposalsCount}</span>
                </>
              ) : (
                '—'
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Inline Status Feedback Banner */}
      {feedback && (
        <div
          className={cn(
            'rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 text-sm font-medium',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Command Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-2xl border border-[#DDD9EE] shadow-sm">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex-1 min-w-[160px] flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer',
                isActive
                  ? 'bg-[#4D3C82] text-white shadow-[0_8px_20px_-10px_rgba(77,60,130,0.85)]'
                  : 'text-[#4E4A6E] hover:bg-[#F3F1FA] hover:text-[#1E1B3A]'
              )}
            >
              <tab.icon className={cn('w-4 h-4 shrink-0', isActive ? 'text-[#F0B775]' : 'text-[#8B85C9]')} />
              <span className="truncate">{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={cn(
                    'text-[11px] font-black px-2 py-0.5 rounded-full tabular-nums',
                    isActive ? 'bg-[#F0B775] text-[#1E1B3A]' : 'bg-[#EFEDF8] text-[#4D3C82]'
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="rounded-3xl border border-[#DDD9EE] bg-white py-20 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#4D3C82]" />
          <p className="text-sm font-semibold text-[#5B557E]">
            {isEn ? 'Synthesizing collective cognitive pulse...' : 'جاري تجميع النبض المعرفي للمنصة...'}
          </p>
        </div>
      ) : !insights ? (
        <div className="rounded-3xl border border-[#DDD9EE] bg-white py-16 px-6 text-center space-y-3">
          <BrainCircuit className="w-10 h-10 text-[#8B85C9] mx-auto" />
          <p className="text-base font-bold text-[#1E1B3A]">
            {isEn ? 'No insights loaded yet' : 'لم يتم تحميل المؤشرات بعد'}
          </p>
          <Button onClick={loadInsights} className="bg-[#4D3C82] text-white">
            {isEn ? 'Retry' : 'إعادة المحاولة'}
          </Button>
        </div>
      ) : (
        <>
          {/* ═════════════════ TAB 1: LIVE COGNITIVE PULSE ═════════════════ */}
          {activeTab === 'pulse' && (
            <div className="space-y-6">
              {/* 6-Chapter Iraqi Math Mastery Heatmap */}
              <section className="rounded-3xl border border-[#DDD9EE] bg-white p-5 sm:p-6 space-y-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                      <Layers className="w-5 h-5 text-[#4D3C82]" />
                      {isEn
                        ? '6-Chapter Iraqi Math Mastery Heatmap'
                        : 'خريطة الحرارة المعرفية لفصول السادس العلمي الستة'}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#5B557E] mt-0.5">
                      {isEn
                        ? 'Aggregated readiness, active retention stability, and leading trap per chapter.'
                        : 'متوسط الجاهزية وثبات التذكّر وأكثر فخ وزاري تكرراً في كل فصل.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-bold text-[#5B557E]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#4D3C82]" />
                      {isEn ? 'Strong (≥75%)' : 'قوي (75%+)'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#8B85C9]" />
                      {isEn ? 'Building (55–74%)' : 'متنامٍ (55–74%)'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#F0B775]" />
                      {isEn ? 'Needs Focus (<55%)' : 'يحتاج تركيز'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {insights.chapterHeatmap.map((cell: ChapterHeatmapCell) => {
                    const tone = getHeatmapTone(cell.avgReadiness, cell.trackedProfiles);
                    const isDark = cell.trackedProfiles > 0 && cell.avgReadiness >= 75;
                    return (
                      <div
                        key={cell.chapterNumber}
                        className={cn(
                          'rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-transform hover:-translate-y-0.5',
                          tone.bg,
                          tone.border
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span
                              className={cn(
                                'inline-block text-[11px] font-black px-2 py-0.5 rounded-md',
                                tone.badge
                              )}
                            >
                              {isEn ? `Chapter ${cell.chapterNumber}` : `الفصل ${cell.chapterNumber}`}
                            </span>
                            <h3 className={cn('text-base font-black font-cairo mt-2', tone.text)}>
                              {isEn ? cell.titleEn : cell.titleAr}
                            </h3>
                          </div>
                          <div className="text-end shrink-0">
                            <div
                              className={cn(
                                'text-2xl font-black tabular-nums leading-none',
                                tone.text
                              )}
                            >
                              {cell.trackedProfiles > 0 ? `${cell.avgReadiness}%` : '—'}
                            </div>
                            <p
                              className={cn(
                                'text-[10px] mt-1 font-semibold',
                                isDark ? 'text-[#DDD8F3]' : 'text-[#6D678F]'
                              )}
                            >
                              {cell.trackedProfiles > 0
                                ? isEn
                                  ? `${cell.trackedProfiles} active`
                                  : `${cell.trackedProfiles} ملف`
                                : isEn
                                  ? 'Awaiting activity'
                                  : 'بانتظار النشاط'}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div
                            className={cn(
                              'h-2 w-full rounded-full overflow-hidden',
                              isDark ? 'bg-white/15' : 'bg-black/8'
                            )}
                          >
                            <div
                              className={cn('h-full rounded-full transition-all duration-500', tone.bar)}
                              style={{ width: `${Math.min(100, Math.max(0, cell.avgReadiness))}%` }}
                            />
                          </div>

                          <div
                            className={cn(
                              'flex items-center justify-between text-[11px] font-semibold',
                              isDark ? 'text-[#E6E3FA]' : 'text-[#5B557E]'
                            )}
                          >
                            <span>
                              {isEn ? 'Mastery:' : 'الإتقان:'}{' '}
                              <strong className="tabular-nums">{cell.avgMasteryPct}%</strong>
                            </span>
                            <span>
                              {isEn ? 'Retention:' : 'الاستبقاء:'}{' '}
                              <strong className="tabular-nums">{cell.avgRetentionPct}%</strong>
                            </span>
                          </div>
                        </div>

                        <div
                          className={cn(
                            'pt-3 border-t flex items-center justify-between gap-2 text-xs',
                            isDark ? 'border-white/15 text-[#FDE4C4]' : 'border-black/8 text-[#4E4A6E]'
                          )}
                        >
                          <span className="truncate font-semibold">
                            {cell.topErrorDna
                              ? `${isEn ? 'Trap:' : 'الفخ:'} ${
                                  isEn ? cell.topErrorDna.labelEn : cell.topErrorDna.labelAr
                                }`
                              : isEn
                                ? 'No recurring trap yet'
                                : 'لا يوجد فخ متكرر مرصود'}
                          </span>
                          {cell.frictionCount > 0 && (
                            <span
                              className={cn(
                                'shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black',
                                isDark ? 'bg-[#F0B775] text-[#1E1B3A]' : 'bg-[#4D3C82] text-white'
                              )}
                            >
                              {cell.frictionCount} {isEn ? 'alerts' : 'تنبيه'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Platform-Wide Error DNA Matrix */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <section className="lg:col-span-7 rounded-3xl border border-[#DDD9EE] bg-white p-5 sm:p-6 space-y-4 shadow-sm min-w-0">
                  <div>
                    <h2 className="text-lg font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                      <ShieldAlert className="w-5 h-5 text-[#C76A15]" />
                      {isEn
                        ? 'Platform-Wide Error DNA Distribution'
                        : 'خريطة الفخاخ الوزارية الحية (Error DNA)'}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#5B557E] mt-0.5">
                      {isEn
                        ? 'Most frequent reasoning mistakes recorded across student attempts.'
                        : 'أكثر أنماط الأخطاء الرياضية تكراراً عبر محاولات الطلبة.'}
                    </p>
                  </div>

                  {errorChartData.length === 0 ? (
                    <div className="h-60 rounded-2xl bg-[#F8F7FC] border border-dashed border-[#C8C3E6] flex flex-col items-center justify-center gap-2 text-center p-6">
                      <ShieldAlert className="w-7 h-7 text-[#8B85C9]" />
                      <p className="text-sm font-semibold text-[#4E4A6E]">
                        {isEn
                          ? 'Error DNA signals populate automatically as students solve problems.'
                          : 'تُبنى خريطة الفخاخ تلقائياً فور بدء الطلبة بحل الأسئلة والتشخيصات.'}
                      </p>
                    </div>
                  ) : (
                    <div className="h-72 w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={errorChartData}
                          layout="vertical"
                          margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#EAE7F5" horizontal={false} />
                          <XAxis type="number" tick={{ fontSize: 11, fill: '#5B557E' }} />
                          <YAxis
                            dataKey="name"
                            type="category"
                            width={150}
                            tick={{ fontSize: 11, fill: '#1E1B3A', fontWeight: 600 }}
                          />
                          <Tooltip
                            contentStyle={{
                              borderRadius: '12px',
                              border: '1px solid #DDD9EE',
                              background: '#FFFFFF',
                              fontSize: '12px',
                            }}
                          />
                          <Bar dataKey="count" radius={[0, 8, 8, 0]}>
                            {errorChartData.map((entry, idx) => (
                              <Cell
                                key={entry.name}
                                fill={idx === 0 ? '#4D3C82' : idx === 1 ? '#8B85C9' : idx === 2 ? '#F0B775' : '#C8C3E6'}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                <section className="lg:col-span-5 rounded-3xl border border-[#DDD9EE] bg-white p-5 sm:p-6 space-y-4 shadow-sm min-w-0">
                  <h2 className="text-base sm:text-lg font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                    <Target className="w-5 h-5 text-[#4D3C82]" />
                    {isEn ? 'Live Traps per Chapter' : 'توزيع الفخاخ حسب الفصل'}
                  </h2>

                  <div className="space-y-2.5">
                    {insights.chapterErrorDnaMatrix.map((row) => (
                      <div
                        key={row.chapterNumber}
                        className="rounded-xl border border-[#EAE7F5] bg-[#F8F7FC] p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-[#1E1B3A]">
                            {isEn ? `Ch ${row.chapterNumber}: ${row.titleEn}` : `فصل ${row.chapterNumber}: ${row.titleAr}`}
                          </span>
                          <span className="text-[11px] font-bold text-[#4D3C82] tabular-nums">
                            {row.totalErrors} {isEn ? 'traps' : 'فخ'}
                          </span>
                        </div>
                        {row.topTraps.length === 0 ? (
                          <span className="text-[11px] text-[#7D77A0]">
                            {isEn ? 'No traps flagged in this chapter yet' : 'لا توجد فخاخ مسجلة في هذا الفصل حالياً'}
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {row.topTraps.map((trap) => (
                              <span
                                key={trap.type}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#DDD9EE] text-[11px] font-semibold text-[#3C3366]"
                              >
                                {isEn ? trap.labelEn : trap.labelAr}
                                <span className="text-[#C76A15] font-black tabular-nums">
                                  ({trap.count})
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ═════════════════ TAB 2: CURRICULUM BOTTLENECKS ═════════════════ */}
          {activeTab === 'bottlenecks' && (
            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-black font-cairo text-[#1E1B3A]">
                    {isEn ? 'Curriculum Bottleneck Radar' : 'رادار اختناقات المنهج والشرح'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5B557E]">
                    {isEn
                      ? 'Lessons and questions ranked by combined confusion index (rereads + tutor escalations + wrong attempts).'
                      : 'الدروس والأسئلة المرتبة حسب أعلى مؤشر ارتباك (حلقات إعادة القراءة + تصعيد للمعلم الذكي + نسبة الخطأ).'}
                  </p>
                </div>
              </div>

              {insights.bottlenecks.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-[#C8C3E6] bg-white py-16 px-6 text-center space-y-2">
                  <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
                  <p className="text-base font-bold text-[#1E1B3A]">
                    {isEn ? 'No curriculum bottlenecks detected yet' : 'لا توجد اختناقات منهجية مرصودة حالياً'}
                  </p>
                  <p className="text-xs text-[#6D678F] max-w-md mx-auto">
                    {isEn
                      ? 'As students reread lessons, ask the AI tutor, or miss questions, friction cards appear here automatically.'
                      : 'فور تفاعل الطلبة مع الدروس والأسئلة والمعلم الذكي ستظهر هنا النقاط الأشد احتياجاً لتحسين الشرح.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {insights.bottlenecks.map((item) => {
                    const maxConfusion = Math.max(20, insights.bottlenecks[0]?.confusionScore || 20);
                    const pct = Math.min(100, Math.round((item.confusionScore / maxConfusion) * 100));
                    const isGenerating = generatingKey === `bn:${item.docId}`;

                    return (
                      <div
                        key={item.docId}
                        className="rounded-2xl border border-[#DDD9EE] bg-white p-5 space-y-4 shadow-sm hover:border-[#8B85C9] transition-colors flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#4D3C82]/10 text-[#4D3C82]">
                                  {item.entityType === 'lesson'
                                    ? isEn
                                      ? 'Lesson'
                                      : 'درس منهجي'
                                    : item.entityType === 'exam'
                                      ? isEn
                                        ? 'Exam'
                                        : 'امتحان'
                                      : isEn
                                        ? 'Question'
                                        : 'سؤال'}
                                </span>
                                {item.chapterTitleAr && (
                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F3F1FA] text-[#5B557E]">
                                    {isEn ? item.chapterTitleEn : item.chapterTitleAr}
                                  </span>
                                )}
                              </div>
                              <h3 className="text-base font-black font-cairo text-[#1E1B3A] line-clamp-2">
                                {item.title}
                              </h3>
                              {item.skillTitleAr && (
                                <p className="text-xs text-[#6D678F]">
                                  {isEn ? item.skillTitleEn : item.skillTitleAr}
                                </p>
                              )}
                            </div>

                            <div className="shrink-0 text-center bg-[#FFF5E8] border border-[#F0B775]/55 rounded-xl px-3 py-2 min-w-[72px]">
                              <span className="block text-[10px] font-bold text-[#8C470A]">
                                {isEn ? 'Friction' : 'الارتباك'}
                              </span>
                              <span className="text-lg font-black text-[#C76A15] tabular-nums">
                                {item.confusionScore}
                              </span>
                            </div>
                          </div>

                          <div className="h-2 rounded-full bg-[#F3F1FA] overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                pct >= 70 ? 'bg-[#C76A15]' : pct >= 40 ? 'bg-[#4D3C82]' : 'bg-[#8B85C9]'
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                            <div className="rounded-xl bg-[#F8F7FC] border border-[#EAE7F5] py-2 px-1">
                              <span className="block text-[10px] font-semibold text-[#6D678F]">
                                {isEn ? 'Re-reads' : 'إعادة القراءة'}
                              </span>
                              <span className="text-sm font-black text-[#1E1B3A] tabular-nums">
                                {item.rereadEvents}
                              </span>
                            </div>
                            <div className="rounded-xl bg-[#F8F7FC] border border-[#EAE7F5] py-2 px-1">
                              <span className="block text-[10px] font-semibold text-[#6D678F]">
                                {isEn ? 'AI Tutor Spikes' : 'تصعيد للمعلم'}
                              </span>
                              <span className="text-sm font-black text-[#4D3C82] tabular-nums">
                                {item.aiTutorEscalations}
                              </span>
                            </div>
                            <div className="rounded-xl bg-[#F8F7FC] border border-[#EAE7F5] py-2 px-1">
                              <span className="block text-[10px] font-semibold text-[#6D678F]">
                                {isEn ? 'Error Rate' : 'نسبة الخطأ'}
                              </span>
                              <span className="text-sm font-black text-[#C76A15] tabular-nums">
                                {item.wrongRatePct}%
                              </span>
                            </div>
                            <div className="rounded-xl bg-[#F8F7FC] border border-[#EAE7F5] py-2 px-1">
                              <span className="block text-[10px] font-semibold text-[#6D678F]">
                                {isEn ? 'Avg Hesitation' : 'متوسط التردد'}
                              </span>
                              <span className="text-sm font-black text-[#1E1B3A] tabular-nums">
                                {item.avgHesitationSec}s
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#EAE7F5] flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#7D77A0]">
                            {item.examDropOffs > 0
                              ? isEn
                                ? `${item.examDropOffs} exam drop-offs`
                                : `${item.examDropOffs} انسحاب امتحاني`
                              : isEn
                                ? `${item.totalScrollBacks} scroll-backs`
                                : `${item.totalScrollBacks} رجوع للشرح`}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isGenerating}
                            onClick={() => handleGenerateFromBottleneck(item)}
                            className="min-h-[40px] px-3.5 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold gap-1.5"
                          >
                            {isGenerating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 text-[#F0B775]" />
                            )}
                            {isEn
                              ? 'Request Upgrade Proposal'
                              : 'اطلب من الخلية اقتراح تطوير للشرح'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ═════════════════ TAB 3: SEARCH & FOCUS INTELLIGENCE ═════════════════ */}
          {activeTab === 'search' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Unmet Search Gaps */}
              <section className="lg:col-span-7 rounded-3xl border border-[#F0B775]/55 bg-gradient-to-b from-[#FFFBF5] to-white p-5 sm:p-6 space-y-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5 text-[#C76A15]" />
                      {isEn ? 'Unmet Search Gaps' : 'فجوات البحث غير المغطاة'}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#6B5A45] mt-0.5">
                      {isEn
                        ? 'Queries students search for repeatedly with zero or weak results.'
                        : 'الموضوعات التي يبحث عنها الطلبة ولا يجدون نتائج كافية داخل المنصة.'}
                    </p>
                  </div>
                </div>

                {insights.unmetSearchGaps.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#F0B775]/50 bg-white/80 py-12 px-6 text-center text-sm font-medium text-[#7D664B]">
                    {isEn
                      ? 'No unmet search gaps recorded yet.'
                      : 'لا توجد فجوات بحث غير مغطاة مسجلة حالياً.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {insights.unmetSearchGaps.map((gap) => {
                      const isGenerating = generatingKey === `gap:${gap.docId}`;
                      return (
                        <div
                          key={gap.docId}
                          className="rounded-2xl border border-[#F0B775]/45 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-black text-[#1E1B3A] truncate">
                                «{gap.query}»
                              </span>
                              <span
                                className={cn(
                                  'text-[10px] font-black px-2 py-0.5 rounded-full',
                                  gap.gapSeverity === 'high'
                                    ? 'bg-rose-100 text-rose-800'
                                    : gap.gapSeverity === 'medium'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-slate-100 text-slate-600'
                                )}
                              >
                                {gap.gapSeverity === 'high'
                                  ? isEn
                                    ? 'High Demand'
                                    : 'فجوة عاجلة'
                                  : gap.gapSeverity === 'medium'
                                    ? isEn
                                      ? 'Moderate'
                                      : 'متوسطة'
                                    : isEn
                                      ? 'Low'
                                      : 'منخفضة'}
                              </span>
                            </div>
                            <p className="text-xs text-[#6D678F] tabular-nums">
                              {isEn
                                ? `${gap.totalSearches} searches • ${gap.zeroResultCount} zero-result hits • ${gap.clickCount} clicks`
                                : `${gap.totalSearches} بحث • ${gap.zeroResultCount} بدون نتيجة • ${gap.clickCount} نقرة`}
                            </p>
                          </div>

                          <Button
                            type="button"
                            size="sm"
                            disabled={isGenerating}
                            onClick={() => handleGenerateFromSearchGap(gap)}
                            className="shrink-0 min-h-[38px] rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold gap-1.5"
                          >
                            {isGenerating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 text-[#F0B775]" />
                            )}
                            {isEn ? 'Propose Content' : 'اقتراح محتوى'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Top Searches + Focus Hotspots */}
              <div className="lg:col-span-5 space-y-5">
                <section className="rounded-3xl border border-[#DDD9EE] bg-white p-5 space-y-3.5 shadow-sm">
                  <h2 className="text-base font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                    <Search className="w-4 h-4 text-[#4D3C82]" />
                    {isEn ? 'Top Searched Topics' : 'أكثر ما يبحث عنه الطلبة'}
                  </h2>

                  {insights.topSearches.length === 0 ? (
                    <p className="text-xs text-[#7D77A0] py-6 text-center">
                      {isEn ? 'No search signals yet.' : 'لا توجد إشارات بحث بعد.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {insights.topSearches.slice(0, 8).map((s, idx) => (
                        <div
                          key={s.docId}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8F7FC] border border-[#EAE7F5] text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-5 h-5 rounded-md bg-[#4D3C82]/10 text-[#4D3C82] font-black flex items-center justify-center shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            <span className="font-bold text-[#1E1B3A] truncate">{s.query}</span>
                          </div>
                          <span className="font-black text-[#4D3C82] tabular-nums shrink-0">
                            {s.totalSearches}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-3xl border border-[#DDD9EE] bg-white p-5 space-y-3.5 shadow-sm">
                  <h2 className="text-base font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                    <Flame className="w-4 h-4 text-[#C76A15]" />
                    {isEn ? 'Highest Study Focus Hotspots' : 'بؤر التركيز الدراسي الأعلى'}
                  </h2>

                  {insights.focusHotspots.length === 0 ? (
                    <p className="text-xs text-[#7D77A0] py-6 text-center">
                      {isEn ? 'No active focus hotspots yet.' : 'لا توجد بؤر تركيز مسجلة بعد.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {insights.focusHotspots.slice(0, 8).map((spot) => (
                        <div
                          key={spot.docId}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8F7FC] border border-[#EAE7F5] text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#1E1B3A] truncate">{spot.title}</p>
                            {spot.chapterTitleAr && (
                              <p className="text-[10px] text-[#7D77A0]">
                                {isEn ? spot.chapterTitleEn : spot.chapterTitleAr}
                              </p>
                            )}
                          </div>
                          <span className="font-black text-[#4D3C82] bg-white border border-[#DDD9EE] px-2 py-0.5 rounded-md tabular-nums shrink-0">
                            {formatDurationMinutes(spot.totalActiveSeconds, isEn)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ═════════════════ TAB 4: SELF-HEALING UPGRADE QUEUE ═════════════════ */}
          {activeTab === 'upgrades' && (
            <div className="space-y-5">
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { key: 'all', label: isEn ? 'All' : 'الكل' },
                      { key: 'pending', label: isEn ? 'Pending' : 'قيد المراجعة' },
                      { key: 'applied', label: isEn ? 'Approved / Applied' : 'معتمد / مطبّق' },
                      { key: 'dismissed', label: isEn ? 'Dismissed' : 'مرفوض' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setProposalFilter(opt.key)}
                      className={cn(
                        'px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer',
                        proposalFilter === opt.key
                          ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                          : 'bg-white text-[#5B557E] border-[#DDD9EE] hover:bg-[#F3F1FA]'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {!isAdmin && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B557E] bg-[#EFEDF8] border border-[#DDD9EE] px-3 py-1.5 rounded-xl">
                    <Lock className="w-3.5 h-3.5 text-[#4D3C82]" />
                    {isEn
                      ? 'Teachers can edit/review; live curriculum apply is Admin only.'
                      : 'يمكن للأستاذ المراجعة والتعديل؛ تطبيق التعديلات على المنهج للإدارة فقط.'}
                  </span>
                )}
              </div>

              {filteredProposals.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-[#C8C3E6] bg-white py-16 px-6 text-center space-y-2.5">
                  <Sparkles className="w-9 h-9 text-[#8B85C9] mx-auto" />
                  <p className="text-base font-bold text-[#1E1B3A]">
                    {isEn ? 'No upgrade proposals in this view' : 'لا توجد مقترحات تطوير في هذه القائمة'}
                  </p>
                  <p className="text-xs text-[#6D678F] max-w-md mx-auto">
                    {isEn
                      ? 'Go to Curriculum Bottlenecks or Search Gaps and request an AI-generated explanation patch.'
                      : 'انتقل إلى رادار اختناقات المنهج أو فجوات البحث واضغط «اطلب من الخلية اقتراح تطوير للشرح» لتوليد مقترح جديد.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredProposals.map((proposal) => {
                    const isExpanded = expandedProposalId === proposal.id;
                    const isEditing = editingProposalId === proposal.id && editDraft;
                    const isBusy = mutatingProposalId === proposal.id;
                    const st = statusMeta[proposal.status] || statusMeta.pending;

                    return (
                      <article
                        key={proposal.id}
                        className="rounded-3xl border border-[#DDD9EE] bg-white overflow-hidden shadow-sm"
                      >
                        {/* Header Row */}
                        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F8F7FC]/70 border-b border-[#EAE7F5]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProposalId(isExpanded ? null : proposal.id)
                            }
                            className="flex-1 text-start space-y-1.5 min-w-0 cursor-pointer"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  'text-[11px] font-bold px-2.5 py-0.5 rounded-full border',
                                  st.cls
                                )}
                              >
                                {isEn ? st.labelEn : st.labelAr}
                              </span>
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#DDD9EE] text-[#4D3C82]">
                                {proposal.targetType === 'search_gap'
                                  ? isEn
                                    ? 'Search Gap'
                                    : 'فجوة بحث'
                                  : isEn
                                    ? 'Lesson Patch'
                                    : 'تطوير درس'}
                              </span>
                              {proposal.chapterTitleAr && (
                                <span className="text-[11px] font-semibold text-[#6D678F]">
                                  {isEn ? proposal.chapterTitleEn : proposal.chapterTitleAr}
                                </span>
                              )}
                            </div>
                            <h3 className="text-base sm:text-lg font-black font-cairo text-[#1E1B3A]">
                              {proposal.title}
                            </h3>
                            <p className="text-xs text-[#6D678F]">
                              {isEn ? 'Target:' : 'الهدف:'} {proposal.targetTitle}
                            </p>
                          </button>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedProposalId(isExpanded ? null : proposal.id)
                              }
                              className="w-10 h-10 rounded-xl border border-[#DDD9EE] bg-white hover:bg-[#F3F1FA] flex items-center justify-center text-[#4D3C82] cursor-pointer"
                              aria-label={isExpanded ? 'Collapse' : 'Expand'}
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Expanded Content with Side-by-Side KaTeX Preview */}
                        {isExpanded && (
                          <div className="p-5 sm:p-6 space-y-6">
                            {/* Diagnosis */}
                            <div className="rounded-2xl border border-[#8B85C9]/30 bg-[#F8F7FC] p-4 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-xs font-black uppercase tracking-wider text-[#4D3C82]">
                                  {isEn
                                    ? 'Root-Cause Diagnosis (Metric-Backed)'
                                    : 'تشخيص سبب التعثر (مستند للمؤشرات الفعلية)'}
                                </h4>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-[#5B557E] tabular-nums">
                                  {proposal.metricsSnapshot.confusionScore !== undefined && (
                                    <span>
                                      {isEn ? 'Friction:' : 'الارتباك:'}{' '}
                                      {proposal.metricsSnapshot.confusionScore}
                                    </span>
                                  )}
                                  {proposal.metricsSnapshot.rereadEvents !== undefined && (
                                    <span>
                                      {isEn ? 'Re-reads:' : 'إعادة قراءة:'}{' '}
                                      {proposal.metricsSnapshot.rereadEvents}
                                    </span>
                                  )}
                                  {proposal.metricsSnapshot.wrongRatePct !== undefined && (
                                    <span>
                                      {isEn ? 'Error:' : 'الخطأ:'}{' '}
                                      {proposal.metricsSnapshot.wrongRatePct}%
                                    </span>
                                  )}
                                  {proposal.metricsSnapshot.zeroResultCount !== undefined && (
                                    <span>
                                      {isEn ? 'Zero hits:' : 'بلا نتائج:'}{' '}
                                      {proposal.metricsSnapshot.zeroResultCount}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {isEditing ? (
                                <textarea
                                  rows={3}
                                  value={editDraft.diagnosis}
                                  onChange={(e) =>
                                    setEditDraft({ ...editDraft, diagnosis: e.target.value })
                                  }
                                  className="w-full rounded-xl border border-[#C8C3E6] bg-white p-3 text-sm text-[#1E1B3A] focus:outline-none focus:ring-2 focus:ring-[#4D3C82]"
                                />
                              ) : (
                                <MathMarkdown
                                  content={proposal.diagnosis}
                                  className="text-sm text-[#1E1B3A]"
                                />
                              )}
                            </div>

                            {/* Improved Explanation Patch (Side-by-Side Edit + Live KaTeX Preview) */}
                            <div className="space-y-2.5">
                              <h4 className="text-sm font-black font-cairo text-[#1E1B3A]">
                                {isEn
                                  ? 'Improved Explanation Patch (Simplified + Visual Analogy)'
                                  : 'رقعة الشرح البديل المبسّط مع التشبيه البصري'}
                              </h4>
                              {isEditing ? (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                  <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-[#5B557E]">
                                      {isEn ? 'Source (Arabic + LaTeX)' : 'النص المصدر (عربي + LaTeX)'}
                                    </label>
                                    <textarea
                                      rows={8}
                                      value={editDraft.improvedExplanationPatch}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          improvedExplanationPatch: e.target.value,
                                        })
                                      }
                                      className="w-full rounded-2xl border border-[#C8C3E6] bg-[#FCFBFF] p-3.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#4D3C82]"
                                    />
                                  </div>
                                  <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-[#4D3C82]">
                                      {isEn ? 'Live KaTeX Preview' : 'معاينة KaTeX الحية'}
                                    </label>
                                    <div className="rounded-2xl border border-[#8B85C9]/40 bg-white p-4 min-h-[200px]">
                                      <MathMarkdown
                                        content={editDraft.improvedExplanationPatch}
                                        className="text-sm text-[#1E1B3A]"
                                      />
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="rounded-2xl border border-[#DDD9EE] bg-white p-4 sm:p-5">
                                  <MathMarkdown
                                    content={proposal.improvedExplanationPatch}
                                    className="text-sm text-[#1E1B3A]"
                                  />
                                </div>
                              )}
                            </div>

                            {/* Ministerial Trap Warning Box */}
                            {proposal.ministerialTrapWarning?.trapTitle && (
                              <div className="rounded-2xl border border-[#F0B775]/65 bg-[#FFF9F0] p-4 sm:p-5 space-y-3">
                                <h4 className="text-sm font-black font-cairo text-[#8C470A] flex items-center gap-2">
                                  <AlertTriangle className="w-4 h-4 text-[#C76A15]" />
                                  {isEn ? 'Ministerial Trap Warning:' : 'صندوق تنبيه الفخ الوزاري:'}{' '}
                                  {proposal.ministerialTrapWarning.trapTitle}
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 space-y-1">
                                    <span className="inline-flex items-center gap-1 text-[11px] font-black text-rose-800">
                                      <XCircle className="w-3.5 h-3.5" />
                                      {isEn ? 'Common Trap' : 'الخطأ الشائع'}
                                    </span>
                                    <MathMarkdown
                                      content={proposal.ministerialTrapWarning.wrongApproachLatex}
                                      className="text-sm text-rose-950"
                                    />
                                  </div>
                                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
                                    <span className="inline-flex items-center gap-1 text-[11px] font-black text-emerald-800">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {isEn ? 'Correct Method' : 'الحل الصحيح'}
                                    </span>
                                    <MathMarkdown
                                      content={proposal.ministerialTrapWarning.rightApproachLatex}
                                      className="text-sm text-emerald-950"
                                    />
                                  </div>
                                </div>
                                <div className="rounded-xl bg-white border border-[#F0B775]/45 px-3.5 py-2.5 text-xs font-bold text-[#4D3C82]">
                                  {isEn ? 'Golden Rule:' : 'القاعدة الذهبية:'}{' '}
                                  <MathMarkdown
                                    inline
                                    content={proposal.ministerialTrapWarning.goldenRule}
                                  />
                                </div>
                              </div>
                            )}

                            {/* 2 Targeted Micro-Drill Questions */}
                            {proposal.microDrillQuestions?.length > 0 && (
                              <div className="space-y-3">
                                <h4 className="text-sm font-black font-cairo text-[#1E1B3A]">
                                  {isEn
                                    ? '2 Targeted Micro-Drill Questions'
                                    : 'سؤالان تدريبيان مستهدفان (Micro-Drills)'}
                                </h4>
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                  {proposal.microDrillQuestions.map((q, qIdx) => (
                                    <div
                                      key={qIdx}
                                      className="rounded-2xl border border-[#DDD9EE] bg-[#F8F7FC] p-4 space-y-3"
                                    >
                                      <span className="inline-block text-[11px] font-black px-2 py-0.5 rounded-md bg-[#4D3C82] text-white">
                                        {isEn ? `Drill #${qIdx + 1}` : `تدريب ${qIdx + 1}`}
                                      </span>
                                      <MathMarkdown
                                        content={q.questionText}
                                        className="text-sm font-semibold text-[#1E1B3A]"
                                      />
                                      <ul className="space-y-1.5">
                                        {q.options.map((opt, oIdx) => {
                                          const isAns = opt.trim() === q.correctAnswer.trim();
                                          return (
                                            <li
                                              key={oIdx}
                                              className={cn(
                                                'px-3 py-1.5 rounded-lg border text-xs flex items-center justify-between gap-2',
                                                isAns
                                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                                  : 'bg-white border-[#E5E1F2] text-[#4E4A6E]'
                                              )}
                                            >
                                              <MathMarkdown inline content={opt} />
                                              {isAns && (
                                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                              )}
                                            </li>
                                          );
                                        })}
                                      </ul>
                                      {q.explanation && (
                                        <p className="text-[11px] text-[#5B557E] border-t border-[#E5E1F2] pt-2">
                                          <strong className="text-[#4D3C82]">
                                            {isEn ? 'Explanation:' : 'التفسير:'}
                                          </strong>{' '}
                                          <MathMarkdown inline content={q.explanation} />
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Human-in-the-Loop Action Bar */}
                            <div className="pt-4 border-t border-[#EAE7F5] flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-2">
                                {isEditing ? (
                                  <>
                                    <Button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleProposalAction(proposal, 'edit')}
                                      className="min-h-[42px] px-4 rounded-xl bg-[#4D3C82] text-white text-xs font-bold gap-1.5"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Save className="w-3.5 h-3.5" />
                                      )}
                                      {isEn ? 'Save Edits' : 'حفظ التعديلات'}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      onClick={() => {
                                        setEditingProposalId(null);
                                        setEditDraft(null);
                                      }}
                                      className="min-h-[42px] rounded-xl text-xs font-bold"
                                    >
                                      {isEn ? 'Cancel' : 'إلغاء'}
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      disabled={isBusy || proposal.status === 'applied'}
                                      onClick={() => startEditingProposal(proposal)}
                                      className="min-h-[42px] px-4 rounded-xl border-[#8B85C9]/45 text-[#4D3C82] text-xs font-bold gap-1.5"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      {isEn ? 'Edit Patch' : 'تعديل'}
                                    </Button>
                                    {proposal.status === 'pending' && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        disabled={isBusy}
                                        onClick={() => handleProposalAction(proposal, 'dismiss')}
                                        className="min-h-[42px] px-4 rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold gap-1.5"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        {isEn ? 'Dismiss' : 'رفض'}
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>

                              {proposal.status !== 'applied' && (
                                <Button
                                  type="button"
                                  disabled={!isAdmin || isBusy}
                                  onClick={() => handleProposalAction(proposal, 'approve_apply')}
                                  className={cn(
                                    'min-h-[44px] px-5 rounded-xl text-xs font-bold gap-2',
                                    isAdmin
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                      : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                  )}
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : isAdmin ? (
                                    <CheckCircle2 className="w-4 h-4" />
                                  ) : (
                                    <Lock className="w-4 h-4" />
                                  )}
                                  {isAdmin
                                    ? isEn
                                      ? 'Approve & Apply to Curriculum'
                                      : 'اعتماد وتطبيق على المنهج'
                                    : isEn
                                      ? 'Apply Locked (Admin Only)'
                                      : 'التطبيق متاح للإدارة فقط'}
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Future-Proof Deep Learning DKT Export Console (Admin Only) */}
              {isAdmin && (
                <section className="rounded-3xl border border-[#8B85C9]/35 bg-[#141026] text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <h3 className="text-base font-black font-cairo flex items-center gap-2 text-[#FDE4C4]">
                      <Database className="w-4 h-4 text-[#F0B775]" />
                      {isEn
                        ? 'Future-Proof DKT / SAINT+ Training Dataset Export'
                        : 'تصدير بيانات التدريب المستقبلية (DKT / ONNX JSONL)'}
                    </h3>
                    <p className="text-xs text-[#CFC9E8] max-w-2xl leading-relaxed">
                      {isEn
                        ? 'Strictly anonymized JSONL interaction sequences (studentHash, timestamp, skillId, prerequisites, isCorrect, hesitationMs, errorDna) ready to train a PyTorch/ONNX Deep Knowledge Tracing model.'
                        : 'تصدير تسلسلات تفاعل مجهولة الهوية تماماً بصيغة JSONL (دون أسماء أو إيميلات أو معرّفات) جاهزة لتدريب نماذج PyTorch / ONNX مستقبلاً.'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={handleExportDkt}
                    disabled={exportingDkt}
                    className="shrink-0 min-h-[44px] px-5 rounded-xl bg-[#F0B775] hover:bg-[#e5a862] text-[#1E1B3A] font-bold text-xs gap-2"
                  >
                    {exportingDkt ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    {isEn ? 'Download .JSONL Dataset' : 'تحميل ملف .JSONL'}
                  </Button>
                </section>
              )}
            </div>
          )}

          {/* ═════════════════ TAB 5: SMART Q&A MEMORY ═════════════════ */}
          {activeTab === 'qa_memory' && (
            <CortexQaMemoryTab
              onFeedback={(fb) => setFeedback(fb)}
              onProposalCreated={(proposal) => {
                setInsights((prev) =>
                  prev
                    ? {
                        ...prev,
                        summary: {
                          ...prev.summary,
                          pendingProposalsCount: prev.summary.pendingProposalsCount + 1,
                        },
                        proposals: [proposal, ...prev.proposals],
                      }
                    : prev
                );
                setExpandedProposalId(proposal.id);
                setProposalFilter('all');
                setActiveTab('upgrades');
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
