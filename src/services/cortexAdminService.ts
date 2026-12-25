import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import type {
  CortexInsightsResponse,
  CortexProposalContent,
  CortexProposalTargetType,
  CortexQaMemoryEntry,
  CortexQaMemoryListResponse,
  CortexQaMemoryStatus,
  CortexUpgradeProposal,
} from '../types/cortex';

export interface GenerateProposalPayload {
  targetType: CortexProposalTargetType;
  targetId: string;
  targetTitle: string;
  skillId?: string;
  metricsSnapshot: CortexUpgradeProposal['metricsSnapshot'];
}

export async function getCortexInsights(): Promise<CortexInsightsResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/cortex/insights', { method: 'GET', headers });
  const data = await parseJsonResponse<CortexInsightsResponse & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data?.error || 'تعذر تحميل مؤشرات نواة مِعيار.');
  }
  return data;
}

export async function runCortexAnalyze(): Promise<CortexInsightsResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/cortex/analyze', { method: 'POST', headers });
  const data = await parseJsonResponse<CortexInsightsResponse & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data?.error || 'تعذر تشغيل التحليل الجماعي حالياً.');
  }
  return data;
}

export async function generateCortexProposal(
  payload: GenerateProposalPayload
): Promise<CortexUpgradeProposal> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/cortex/proposals/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ proposal: CortexUpgradeProposal; error?: string }>(res);
  if (!res.ok || !data?.proposal) {
    throw new Error(data?.error || 'تعذر توليد مقترح التطوير الذكي حالياً.');
  }
  return data.proposal;
}

export async function updateCortexProposal(
  proposalId: string,
  action: 'approve_apply' | 'edit' | 'dismiss',
  editedContent?: Partial<CortexProposalContent>
): Promise<CortexUpgradeProposal> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/cortex/proposals/${encodeURIComponent(proposalId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ action, editedContent }),
  });
  const data = await parseJsonResponse<{ proposal: CortexUpgradeProposal; error?: string }>(res);
  if (!res.ok || !data?.proposal) {
    throw new Error(data?.error || 'تعذر تحديث حالة المقترح.');
  }
  return data.proposal;
}

export async function downloadDktDataset(): Promise<{ rowCount: number; filename: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/cortex/export-dkt-dataset', { method: 'GET', headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || 'تعذر تصدير مجموعة بيانات التدريب.');
  }
  const rowCountHeader = Number(res.headers.get('x-cortex-row-count') || '0');
  const blob = await res.blob();
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `miyar-dkt-dataset-${dateStamp}.jsonl`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { rowCount: rowCountHeader, filename };
}

export async function getQaMemory(params?: {
  status?: string;
  search?: string;
}): Promise<CortexQaMemoryListResponse> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  const url = `/api/cortex/qa-memory${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await fetch(url, { method: 'GET', headers });
  const data = await parseJsonResponse<CortexQaMemoryListResponse & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data?.error || 'تعذر تحميل ذاكرة الأسئلة الذكية.');
  }
  return data;
}

export async function updateQaMemory(
  id: string,
  payload: { answerMarkdown?: string; status?: CortexQaMemoryStatus }
): Promise<CortexQaMemoryEntry> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/cortex/qa-memory/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ entry: CortexQaMemoryEntry; error?: string }>(res);
  if (!res.ok || !data?.entry) {
    throw new Error(data?.error || 'تعذر تحديث الإجابة المحفوظة.');
  }
  return data.entry;
}

export async function escalateQaMemoryToProposal(
  id: string
): Promise<{ entry: CortexQaMemoryEntry; proposal: CortexUpgradeProposal }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/cortex/qa-memory/${encodeURIComponent(id)}/escalate-proposal`, {
    method: 'POST',
    headers,
  });
  const data = await parseJsonResponse<{
    entry: CortexQaMemoryEntry;
    proposal: CortexUpgradeProposal;
    error?: string;
  }>(res);
  if (!res.ok || !data?.proposal) {
    throw new Error(data?.error || 'تعذر تحويل السؤال إلى مقترح تطوير.');
  }
  return { entry: data.entry, proposal: data.proposal };
}

export const cortexAdminService = {
  getCortexInsights,
  runCortexAnalyze,
  generateCortexProposal,
  updateCortexProposal,
  downloadDktDataset,
  getQaMemory,
  updateQaMemory,
  escalateQaMemoryToProposal,
};
