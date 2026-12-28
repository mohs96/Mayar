import { getAuthHeaders } from '../lib/api';

export interface LearnedRuleClient {
  id: string;
  scope: 'global' | 'extraction' | 'latex' | 'classification' | 'tutor';
  ruleText: string;
  source: 'file_analysis' | 'admin_edit' | 'incident' | 'manual';
  confidence: number;
  hitCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppliedPatchClient {
  patchId: string;
  targetKind: 'chunk' | 'exercise' | 'solution' | 'flashcard';
  targetId: string;
  field: string;
  previousValue: any;
  newValue: any;
  reason: string;
  appliedAt: string;
  rolledBack: boolean;
  rolledBackAt?: string;
}

export interface PendingPatchClient {
  patchId: string;
  targetKind: 'chunk' | 'exercise' | 'solution' | 'flashcard';
  targetId: string;
  field: string;
  currentValue?: any;
  proposedValue: any;
  reason: string;
}

export interface CodeIncidentClient {
  id: string;
  severity: 'low' | 'medium' | 'high';
  titleAr: string;
  rootCauseAr: string;
  aiStudioFixPrompt: string;
}

export interface EvolutionCountsClient {
  latexIssues: number;
  duplicates: number;
  missingSolutions: number;
  missingCommonMistake: number;
  lessonsMissingFlashcards: number;
  lessonsMissingExplanation: number;
  failedJobs: number;
  runtimeIncidents: number;
}

export interface EvolutionDashboardResponse {
  ok: true;
  textbookId: string;
  healthScore: number;
  counts: EvolutionCountsClient;
  deterministicIssues: Array<{
    id: string;
    category: string;
    severity: 'low' | 'medium' | 'high';
    targetKind: string;
    targetId: string;
    title: string;
    detail: string;
  }>;
  failedJobs: Array<{
    id: string;
    source_file_name?: string;
    page_start?: number;
    page_end?: number;
    error_message?: string;
    created_at?: string;
  }>;
  incidents: Array<{
    id: string;
    code: string;
    route: string;
    status: number | null;
    hitCount: number;
    message: string;
    detail?: string;
    lastSeenAt: string;
  }>;
  topStudentWeaknesses: Array<{ topic: string; count: number }>;
  learnedRules: LearnedRuleClient[];
  editDiffsCount: number;
  patchHistory: AppliedPatchClient[];
  lastAudit: {
    runAt: string;
    healthScore: number;
    summaryAr: string;
    modelUsed?: string;
    counts: EvolutionCountsClient;
    pendingPatches: PendingPatchClient[];
    codeIncidents: CodeIncidentClient[];
  } | null;
}

export class EvolutionApiError extends Error {
  public readonly code: string;
  public readonly detail?: string;
  constructor(message: string, code: string, detail?: string) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

async function parseEvolutionRes<T>(res: Response): Promise<T> {
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    throw new EvolutionApiError(
      String(data?.error || `فشل الطلب (${res.status})`),
      String(data?.code || `HTTP_${res.status}`),
      data?.detail ? String(data.detail) : undefined
    );
  }
  return data as T;
}

export async function fetchEvolutionDashboard(textbookId: string): Promise<EvolutionDashboardResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/ai-evolution/dashboard?textbookId=${encodeURIComponent(textbookId)}`,
    { headers }
  );
  return parseEvolutionRes(res);
}

export async function runEvolutionAnalyzeAndHeal(
  textbookId: string,
  mode: 'preview' | 'apply_safe_fixes'
): Promise<{
  ok: true;
  mode: 'preview' | 'apply_safe_fixes';
  modelUsed: string;
  healthScore: number;
  summaryAr: string;
  appliedPatches: AppliedPatchClient[];
  pendingPatches: PendingPatchClient[];
  addedRules: LearnedRuleClient[];
  codeIncidents: CodeIncidentClient[];
  learnedRules: LearnedRuleClient[];
  patchHistory: AppliedPatchClient[];
  lastAudit: EvolutionDashboardResponse['lastAudit'];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/ai-evolution/analyze-and-heal', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ textbookId, mode }),
  });
  return parseEvolutionRes(res);
}

export async function addEvolutionRule(params: {
  textbookId: string;
  scope: LearnedRuleClient['scope'];
  ruleText: string;
}): Promise<{ ok: true; rule: LearnedRuleClient; learnedRules: LearnedRuleClient[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/ai-evolution/rules', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseEvolutionRes(res);
}

export async function updateEvolutionRule(
  ruleId: string,
  patch: { textbookId: string; isActive?: boolean; ruleText?: string; scope?: LearnedRuleClient['scope'] }
): Promise<{ ok: true; learnedRules: LearnedRuleClient[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/ai-evolution/rules/${encodeURIComponent(ruleId)}`, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseEvolutionRes(res);
}

export async function deleteEvolutionRule(
  ruleId: string,
  textbookId: string
): Promise<{ ok: true; learnedRules: LearnedRuleClient[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/ai-evolution/rules/${encodeURIComponent(ruleId)}?textbookId=${encodeURIComponent(textbookId)}`,
    { method: 'DELETE', headers }
  );
  return parseEvolutionRes(res);
}

export async function applyPendingEvolutionPatch(
  patchId: string,
  textbookId: string
): Promise<{
  ok: true;
  applied: AppliedPatchClient;
  patchHistory: AppliedPatchClient[];
  pendingPatches: PendingPatchClient[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/ai-evolution/patches/${encodeURIComponent(patchId)}/apply`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ textbookId }),
  });
  return parseEvolutionRes(res);
}

export async function rollbackEvolutionPatch(
  patchId: string,
  textbookId: string
): Promise<{ ok: true; patchHistory: AppliedPatchClient[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/ai-evolution/patches/${encodeURIComponent(patchId)}/rollback`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ textbookId }),
  });
  return parseEvolutionRes(res);
}
