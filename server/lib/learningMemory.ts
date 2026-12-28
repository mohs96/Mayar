import { getSupabaseAdminClient } from './supabaseAdmin';
import {
  formatLearnedRulesForPrompt,
  type LearnedRule,
  type LearnedRuleScope,
  type LearnedRuleSource,
} from './platformEvolutionPrompt';
import { scrubSecretsAndPii } from './errorTelemetry';

/**
 * Zero-migration Continuous Learning Memory persisted inside `public.source_chunks`
 * using a dedicated draft sentinel row that is strictly excluded from every public,
 * student, RAG, and admin review query.
 */

export const INTERNAL_MEMORY_TITLE = '__MIYAR_INTERNAL_AI_MEMORY__';

export interface AdminEditDiffRecord {
  id: string;
  kind: 'chunk' | 'exercise' | 'solution' | 'flashcard' | 'unit';
  field: string;
  beforeSnippet: string;
  afterSnippet: string;
  textbookId: string;
  chapterUnitId?: string | null;
  at: string;
}

export type PatchTargetKind = 'chunk' | 'exercise' | 'solution' | 'flashcard';

export interface AppliedPatchSnapshot {
  patchId: string;
  targetKind: PatchTargetKind;
  targetId: string;
  field: string;
  previousValue: any;
  newValue: any;
  reason: string;
  appliedAt: string;
  rolledBack: boolean;
  rolledBackAt?: string;
}

export interface PendingContentPatch {
  patchId: string;
  targetKind: PatchTargetKind;
  targetId: string;
  field: string;
  currentValue?: any;
  proposedValue: any;
  reason: string;
}

export interface CodeIncidentDiagnosis {
  id: string;
  severity: 'low' | 'medium' | 'high';
  titleAr: string;
  rootCauseAr: string;
  aiStudioFixPrompt: string;
}

export interface EvolutionAuditSnapshot {
  runAt: string;
  healthScore: number;
  summaryAr: string;
  modelUsed?: string;
  counts: {
    latexIssues: number;
    duplicates: number;
    missingSolutions: number;
    missingCommonMistake: number;
    lessonsMissingFlashcards: number;
    lessonsMissingExplanation: number;
    failedJobs: number;
    runtimeIncidents: number;
  };
  pendingPatches: PendingContentPatch[];
  codeIncidents: CodeIncidentDiagnosis[];
}

export interface LearningMemoryPayload {
  isSystemMemory: true;
  textbookId: string;
  version: number;
  updatedAt: string;
  learnedRules: LearnedRule[];
  editDiffs: AdminEditDiffRecord[];
  patchHistory: AppliedPatchSnapshot[];
  lastAudit: EvolutionAuditSnapshot | null;
}

const MAX_RULES = 25;
const MAX_EDIT_DIFFS = 30;
const MAX_PATCH_HISTORY = 40;
const MAX_SNIPPET_CHARS = 300;

// In-process mutex queue per textbookId to prevent concurrent read-modify-write races
const mutexChains = new Map<string, Promise<unknown>>();

export async function withMemoryLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = mutexChains.get(key) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  mutexChains.set(key, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (mutexChains.get(key) === next) {
      mutexChains.delete(key);
    }
  }
}

export function isSystemMemoryRow(row: { title?: string | null; metadata?: any } | null | undefined): boolean {
  if (!row) return false;
  if (row.title === INTERNAL_MEMORY_TITLE) return true;
  if (row.metadata && typeof row.metadata === 'object' && row.metadata.isSystemMemory === true) {
    return true;
  }
  return false;
}

function createEmptyMemory(textbookId: string): LearningMemoryPayload {
  return {
    isSystemMemory: true,
    textbookId,
    version: 1,
    updatedAt: new Date().toISOString(),
    learnedRules: [],
    editDiffs: [],
    patchHistory: [],
    lastAudit: null,
  };
}

function normalizeRuleKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();
}

function sanitizeMemoryRow(raw: any, textbookId: string): LearningMemoryPayload {
  if (!raw || typeof raw !== 'object') return createEmptyMemory(textbookId);
  return {
    isSystemMemory: true,
    textbookId,
    version: Number(raw.version) || 1,
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
    learnedRules: Array.isArray(raw.learnedRules) ? raw.learnedRules.slice(0, MAX_RULES) : [],
    editDiffs: Array.isArray(raw.editDiffs) ? raw.editDiffs.slice(0, MAX_EDIT_DIFFS) : [],
    patchHistory: Array.isArray(raw.patchHistory) ? raw.patchHistory.slice(0, MAX_PATCH_HISTORY) : [],
    lastAudit: raw.lastAudit && typeof raw.lastAudit === 'object' ? raw.lastAudit : null,
  };
}

/**
 * Resolves the sentinel row inside `source_chunks` for the given `textbookId`.
 * Returns `{ rowId, memory }`. Never throws on transient Supabase failures.
 */
export async function loadMemory(textbookId: string): Promise<{
  rowId: string | null;
  memory: LearningMemoryPayload;
}> {
  const safeTbId = String(textbookId || '').trim();
  if (!safeTbId) return { rowId: null, memory: createEmptyMemory('') };

  const supabase = getSupabaseAdminClient();
  if (!supabase) return { rowId: null, memory: createEmptyMemory(safeTbId) };

  try {
    const { data, error } = await supabase
      .from('source_chunks')
      .select('id, metadata')
      .eq('textbook_id', safeTbId)
      .eq('title', INTERNAL_MEMORY_TITLE)
      .eq('status', 'draft')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      return { rowId: null, memory: createEmptyMemory(safeTbId) };
    }
    return {
      rowId: data.id,
      memory: sanitizeMemoryRow(data.metadata, safeTbId),
    };
  } catch (err) {
    console.warn('[learningMemory] loadMemory fallback:', err);
    return { rowId: null, memory: createEmptyMemory(safeTbId) };
  }
}

/**
 * Persists memory strictly as a `draft` / `pending` sentinel row (`block_type: 'note'`).
 * NEVER sets status to 'published'.
 */
export async function saveMemory(
  memory: LearningMemoryPayload,
  existingRowId?: string | null
): Promise<boolean> {
  const safeTbId = String(memory.textbookId || '').trim();
  if (!safeTbId) return false;

  const supabase = getSupabaseAdminClient();
  if (!supabase) return false;

  const payload: LearningMemoryPayload = {
    isSystemMemory: true,
    textbookId: safeTbId,
    version: (Number(memory.version) || 0) + 1,
    updatedAt: new Date().toISOString(),
    learnedRules: (memory.learnedRules || []).slice(0, MAX_RULES),
    editDiffs: (memory.editDiffs || []).slice(0, MAX_EDIT_DIFFS),
    patchHistory: (memory.patchHistory || []).slice(0, MAX_PATCH_HISTORY),
    lastAudit: memory.lastAudit || null,
  };

  try {
    let rowId = existingRowId || null;
    if (!rowId) {
      const { data: found } = await supabase
        .from('source_chunks')
        .select('id')
        .eq('textbook_id', safeTbId)
        .eq('title', INTERNAL_MEMORY_TITLE)
        .eq('status', 'draft')
        .limit(1)
        .maybeSingle();
      rowId = found?.id || null;
    }

    if (rowId) {
      const { error } = await supabase
        .from('source_chunks')
        .update({
          block_type: 'note',
          verification_status: 'pending',
          status: 'draft',
          content_markdown: 'MIYAR_INTERNAL_AI_MEMORY_DO_NOT_PUBLISH',
          metadata: payload,
        })
        .eq('id', rowId);
      if (error) {
        console.warn('[learningMemory] saveMemory update failed:', error.message);
        return false;
      }
      return true;
    }

    // Omit `id` so Postgres generates UUID automatically
    const { error } = await supabase.from('source_chunks').insert({
      textbook_id: safeTbId,
      unit_id: null,
      page_number: null,
      block_type: 'note',
      title: INTERNAL_MEMORY_TITLE,
      content_markdown: 'MIYAR_INTERNAL_AI_MEMORY_DO_NOT_PUBLISH',
      verification_status: 'pending',
      status: 'draft',
      metadata: payload,
    });
    if (error) {
      console.warn('[learningMemory] saveMemory insert failed:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[learningMemory] saveMemory exception:', err);
    return false;
  }
}

export async function addLearnedRule(
  textbookId: string,
  input: {
    scope: LearnedRuleScope;
    ruleText: string;
    source: LearnedRuleSource;
    confidence?: number;
  }
): Promise<LearnedRule | null> {
  const cleanText = scrubSecretsAndPii(input.ruleText, 240);
  if (!textbookId || !cleanText) return null;

  return withMemoryLock(textbookId, async () => {
    const { rowId, memory } = await loadMemory(textbookId);
    const key = normalizeRuleKey(cleanText);
    const now = new Date().toISOString();

    const existing = memory.learnedRules.find((r) => normalizeRuleKey(r.ruleText) === key);
    if (existing) {
      existing.hitCount += 1;
      existing.confidence = Math.max(existing.confidence, Math.min(1, Number(input.confidence ?? 0.85)));
      existing.isActive = true;
      existing.updatedAt = now;
      await saveMemory(memory, rowId);
      return existing;
    }

    const newRule: LearnedRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      scope: input.scope,
      ruleText: cleanText,
      source: input.source,
      confidence: Math.max(0.1, Math.min(1, Number(input.confidence ?? 0.85))),
      hitCount: 1,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    memory.learnedRules = [newRule, ...memory.learnedRules]
      .sort((a, b) => b.confidence - a.confidence || b.hitCount - a.hitCount)
      .slice(0, MAX_RULES);

    await saveMemory(memory, rowId);
    return newRule;
  });
}

export async function recordAdminEditDiff(diff: {
  textbookId: string;
  chapterUnitId?: string | null;
  kind: AdminEditDiffRecord['kind'];
  field: string;
  beforeValue: unknown;
  afterValue: unknown;
}): Promise<void> {
  if (!diff.textbookId) return;
  const beforeSnippet = scrubSecretsAndPii(
    typeof diff.beforeValue === 'string' ? diff.beforeValue : JSON.stringify(diff.beforeValue ?? ''),
    MAX_SNIPPET_CHARS
  );
  const afterSnippet = scrubSecretsAndPii(
    typeof diff.afterValue === 'string' ? diff.afterValue : JSON.stringify(diff.afterValue ?? ''),
    MAX_SNIPPET_CHARS
  );
  if (beforeSnippet === afterSnippet) return;

  try {
    await withMemoryLock(diff.textbookId, async () => {
      const { rowId, memory } = await loadMemory(diff.textbookId);
      const entry: AdminEditDiffRecord = {
        id: `diff_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        kind: diff.kind,
        field: scrubSecretsAndPii(diff.field, 60),
        beforeSnippet,
        afterSnippet,
        textbookId: diff.textbookId,
        chapterUnitId: diff.chapterUnitId || null,
        at: new Date().toISOString(),
      };
      memory.editDiffs = [entry, ...memory.editDiffs].slice(0, MAX_EDIT_DIFFS);
      await saveMemory(memory, rowId);
    });
  } catch (err) {
    console.warn('[learningMemory] recordAdminEditDiff skipped:', err);
  }
}

export async function incrementActiveRuleHits(
  textbookId: string,
  scope?: LearnedRuleScope
): Promise<void> {
  if (!textbookId) return;
  try {
    await withMemoryLock(textbookId, async () => {
      const { rowId, memory } = await loadMemory(textbookId);
      if (!rowId || memory.learnedRules.length === 0) return;
      let changed = false;
      for (const r of memory.learnedRules) {
        if (!r.isActive) continue;
        if (
          !scope ||
          scope === 'global' ||
          r.scope === 'global' ||
          r.scope === scope ||
          (scope === 'extraction' && (r.scope === 'latex' || r.scope === 'classification'))
        ) {
          r.hitCount = (Number(r.hitCount) || 0) + 1;
          changed = true;
        }
      }
      if (changed) {
        await saveMemory(memory, rowId);
      }
    });
  } catch {
    // non-fatal
  }
}

/**
 * Returns a compact prompt block (<= 1800 chars) of active learned rules for injection
 * into Vision-OCR extraction, chapter summaries, and AI Tutor prompts.
 */
export async function getActiveRulesPromptBlock(
  textbookId?: string | null,
  scope?: LearnedRuleScope
): Promise<string> {
  const safeTbId = String(textbookId || '').trim();
  if (!safeTbId) return '';
  try {
    const { memory } = await loadMemory(safeTbId);
    return formatLearnedRulesForPrompt(memory.learnedRules, scope);
  } catch {
    return '';
  }
}
