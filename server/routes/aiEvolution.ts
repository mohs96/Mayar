import express from 'express';
import { Type } from '@google/genai';
import {
  authenticatePlatformUser,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import {
  GeminiAutoDiscoveryError,
  generateContentWithAutoDiscovery,
  sanitizeGeminiErrorMessage,
} from '../lib/geminiClient';
import {
  PLATFORM_EVOLUTION_MASTER_PROMPT,
  type LearnedRule,
  type LearnedRuleScope,
} from '../lib/platformEvolutionPrompt';
import {
  addLearnedRule,
  INTERNAL_MEMORY_TITLE,
  isSystemMemoryRow,
  loadMemory,
  saveMemory,
  withMemoryLock,
  type AppliedPatchSnapshot,
  type CodeIncidentDiagnosis,
  type EvolutionAuditSnapshot,
  type PatchTargetKind,
  type PendingContentPatch,
} from '../lib/learningMemory';
import {
  getRecentPlatformIncidents,
  recordPlatformIncident,
  scrubSecretsAndPii,
} from '../lib/errorTelemetry';

export const aiEvolutionRouter = express.Router();

// Strictly admin-only across every route
aiEvolutionRouter.use(authenticatePlatformUser);
aiEvolutionRouter.use(requirePlatformRoles(['admin']));

const ALLOWED_PATCH_FIELDS: Record<PatchTargetKind, Set<string>> = {
  chunk: new Set(['title', 'content_markdown']),
  exercise: new Set(['title', 'statement', 'difficulty', 'tags']),
  solution: new Set(['method_title', 'final_answer', 'common_mistake']),
  flashcard: new Set(['front_prompt', 'back_content', 'back_latex', 'example']),
};

const PATCH_TABLE_MAP: Record<PatchTargetKind, string> = {
  chunk: 'source_chunks',
  exercise: 'exercises',
  solution: 'exercise_solutions',
  flashcard: 'study_flashcards',
};

function hasUnbalancedLatex(raw?: string | null): string | null {
  const s = String(raw || '');
  if (!s) return null;

  // Ignore escaped dollar signs \$
  const unescaped = s.replace(/\\\$/g, '');
  const doubleCount = (unescaped.match(/\$\$/g) || []).length;
  if (doubleCount % 2 !== 0) return 'عدد علامات $$ غير متوازن';

  const singleOnly = unescaped.replace(/\$\$/g, '');
  const singleCount = (singleOnly.match(/\$/g) || []).length;
  if (singleCount % 2 !== 0) return 'عدد علامات $ غير متوازن';

  let braceDepth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && (s[i + 1] === '{' || s[i + 1] === '}')) {
      i += 1;
      continue;
    }
    if (s[i] === '{') braceDepth += 1;
    else if (s[i] === '}') {
      braceDepth -= 1;
      if (braceDepth < 0) return 'أقواس {} غير متوازنة (قوس إغلاق زائد)';
    }
  }
  if (braceDepth !== 0) return 'أقواس {} غير متوازنة (قوس فتح بلا إغلاق)';
  return null;
}

function normalizeTextSig(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim()
    .slice(0, 120);
}

function normalizeRuleScope(raw?: string | null): LearnedRuleScope {
  const v = String(raw || '').toLowerCase().trim();
  if (
    v === 'global' ||
    v === 'extraction' ||
    v === 'latex' ||
    v === 'classification' ||
    v === 'tutor'
  ) {
    return v;
  }
  return 'extraction';
}

function parseJsonSafe(raw: string): any {
  const trimmed = String(raw || '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim());
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('تعذر تحليل استجابة JSON من Gemini.');
  }
}

interface DeterministicIssue {
  id: string;
  category:
    | 'latex'
    | 'duplicate'
    | 'missing_solution'
    | 'missing_common_mistake'
    | 'lesson_missing_flashcards'
    | 'lesson_missing_explanation';
  severity: 'low' | 'medium' | 'high';
  targetKind: 'chunk' | 'exercise' | 'solution' | 'flashcard' | 'unit';
  targetId: string;
  title: string;
  detail: string;
  currentSnippet?: string;
}

async function runDeterministicAudit(supabase: any, textbookId: string) {
  const [unitsRes, chunksRes, exercisesRes, flashcardsRes, jobsRes, mistakesRes] =
    await Promise.all([
      supabase
        .from('textbook_units')
        .select('id, parent_unit_id, unit_type, title, status')
        .eq('textbook_id', textbookId),
      supabase
        .from('source_chunks')
        .select('id, unit_id, title, block_type, content_markdown, status, metadata, page_number')
        .eq('textbook_id', textbookId)
        .neq('title', INTERNAL_MEMORY_TITLE)
        .limit(300),
      supabase
        .from('exercises')
        .select('id, unit_id, title, statement, difficulty, tags, is_ministerial, status, source_page_number')
        .eq('textbook_id', textbookId)
        .limit(300),
      supabase
        .from('study_flashcards')
        .select('id, unit_id, front_prompt, back_content, back_latex, status')
        .eq('textbook_id', textbookId)
        .limit(300),
      supabase
        .from('ingestion_jobs')
        .select('id, mode, status, source_file_name, page_start, page_end, error_message, created_at')
        .eq('textbook_id', textbookId)
        .order('created_at', { ascending: false })
        .limit(15),
      supabase
        .from('student_mistakes')
        .select('topic, mistake_category')
        .eq('resolved', false)
        .limit(100)
        .then(
          (r: any) => r,
          () => ({ data: [] as any[], error: null })
        ),
    ]);

  const units: any[] = unitsRes.data || [];
  const chunks: any[] = (chunksRes.data || []).filter((c: any) => !isSystemMemoryRow(c));
  const exercises: any[] = exercisesRes.data || [];
  const flashcards: any[] = flashcardsRes.data || [];
  const jobs: any[] = jobsRes.data || [];
  const studentMistakes: any[] = mistakesRes?.data || [];

  const exIds = exercises.map((e) => e.id);
  const solutionsByEx = new Map<string, any>();
  if (exIds.length > 0) {
    const { data: sols } = await supabase
      .from('exercise_solutions')
      .select('id, exercise_id, method_title, steps, final_answer, common_mistake, status')
      .in('exercise_id', exIds);
    for (const s of sols || []) {
      if (!solutionsByEx.has(s.exercise_id)) solutionsByEx.set(s.exercise_id, s);
    }
  }

  const issues: DeterministicIssue[] = [];
  let latexIssues = 0;
  let duplicates = 0;
  let missingSolutions = 0;
  let missingCommonMistake = 0;

  // 1. LaTeX delimiter & brace integrity
  for (const ch of chunks) {
    const bad = hasUnbalancedLatex(ch.content_markdown);
    if (bad) {
      latexIssues += 1;
      issues.push({
        id: `latex_ch_${ch.id}`,
        category: 'latex',
        severity: 'medium',
        targetKind: 'chunk',
        targetId: ch.id,
        title: `خطأ LaTeX في شرح: ${ch.title || 'كتلة شرح'}`,
        detail: bad,
        currentSnippet: String(ch.content_markdown || '').slice(0, 200),
      });
    }
  }

  // 2. Exercises checks (LaTeX, duplicates per unit, missing solutions/common_mistake)
  const seenSigByUnit = new Map<string, string>();
  for (const ex of exercises) {
    const bad = hasUnbalancedLatex(ex.statement);
    if (bad) {
      latexIssues += 1;
      issues.push({
        id: `latex_ex_${ex.id}`,
        category: 'latex',
        severity: 'medium',
        targetKind: 'exercise',
        targetId: ex.id,
        title: `خطأ LaTeX في سؤال ص ${ex.source_page_number || '-'}`,
        detail: bad,
        currentSnippet: String(ex.statement || '').slice(0, 200),
      });
    }

    const sig = normalizeTextSig(ex.statement);
    if (sig.length >= 20) {
      const dupKey = `${ex.unit_id}::${sig}`;
      if (seenSigByUnit.has(dupKey)) {
        duplicates += 1;
        issues.push({
          id: `dup_ex_${ex.id}`,
          category: 'duplicate',
          severity: 'low',
          targetKind: 'exercise',
          targetId: ex.id,
          title: `احتمال سؤال مكرر داخل نفس الدرس`,
          detail: String(ex.statement || '').slice(0, 120),
        });
      } else {
        seenSigByUnit.set(dupKey, ex.id);
      }
    }

    const sol = solutionsByEx.get(ex.id);
    if (!sol) {
      missingSolutions += 1;
      issues.push({
        id: `nosol_${ex.id}`,
        category: 'missing_solution',
        severity: 'high',
        targetKind: 'exercise',
        targetId: ex.id,
        title: `سؤال بدون حل موثّق`,
        detail: String(ex.statement || '').slice(0, 120),
      });
    } else {
      const solBad =
        hasUnbalancedLatex(sol.final_answer) ||
        hasUnbalancedLatex(JSON.stringify(sol.steps || []));
      if (solBad) {
        latexIssues += 1;
        issues.push({
          id: `latex_sol_${sol.id}`,
          category: 'latex',
          severity: 'medium',
          targetKind: 'solution',
          targetId: sol.id,
          title: `خطأ LaTeX في حل سؤال`,
          detail: solBad,
          currentSnippet: String(sol.final_answer || '').slice(0, 160),
        });
      }
      if (!String(sol.common_mistake || '').trim()) {
        missingCommonMistake += 1;
        issues.push({
          id: `nocm_${sol.id}`,
          category: 'missing_common_mistake',
          severity: 'low',
          targetKind: 'solution',
          targetId: sol.id,
          title: `حل بدون تنبيه خطأ شائع`,
          detail: String(ex.statement || '').slice(0, 120),
        });
      }
    }
  }

  // 3. Flashcards LaTeX check
  for (const fc of flashcards) {
    const bad = hasUnbalancedLatex(fc.back_latex) || hasUnbalancedLatex(fc.front_prompt);
    if (bad) {
      latexIssues += 1;
      issues.push({
        id: `latex_fc_${fc.id}`,
        category: 'latex',
        severity: 'low',
        targetKind: 'flashcard',
        targetId: fc.id,
        title: `خطأ LaTeX في بطاقة تعليمية`,
        detail: bad,
        currentSnippet: String(fc.back_latex || fc.front_prompt || '').slice(0, 160),
      });
    }
  }

  // 4. Lesson coverage gaps
  const lessons = units.filter((u) => u.unit_type === 'lesson');
  let lessonsMissingFlashcards = 0;
  let lessonsMissingExplanation = 0;
  for (const l of lessons) {
    const hasCard = flashcards.some((f) => f.unit_id === l.id);
    if (!hasCard) {
      lessonsMissingFlashcards += 1;
      issues.push({
        id: `l_nofc_${l.id}`,
        category: 'lesson_missing_flashcards',
        severity: 'low',
        targetKind: 'unit',
        targetId: l.id,
        title: `درس بدون بطاقات Quizlet: ${l.title}`,
        detail: 'يُنصح بإضافة بطاقات مراجعة مركّزة لهذا الدرس.',
      });
    }
    const hasExplanation = exercises.some(
      (e) =>
        e.unit_id === l.id &&
        Array.isArray(e.tags) &&
        e.tags.includes('track:explanation')
    );
    if (!hasExplanation) {
      lessonsMissingExplanation += 1;
      issues.push({
        id: `l_noexp_${l.id}`,
        category: 'lesson_missing_explanation',
        severity: 'low',
        targetKind: 'unit',
        targetId: l.id,
        title: `درس بدون أمثلة شرح متدرّج: ${l.title}`,
        detail: 'يُنصح بتصنيف أو إضافة أمثلة تأسيسية متدرّجة لهذا الدرس.',
      });
    }
  }

  const failedJobs = jobs.filter((j) => j.status === 'failed');
  const runtimeIncidents = getRecentPlatformIncidents(25);

  // Student weakness aggregation (strictly aggregated counts, zero PII)
  const weaknessMap = new Map<string, number>();
  for (const sm of studentMistakes) {
    const key = `${sm.topic || 'عام'} (${sm.mistake_category || 'Conceptual'})`;
    weaknessMap.set(key, (weaknessMap.get(key) || 0) + 1);
  }
  const topStudentWeaknesses = Array.from(weaknessMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([topic, count]) => ({ topic, count }));

  // Deterministic health score (0..100)
  const penalty =
    latexIssues * 6 +
    missingSolutions * 5 +
    duplicates * 3 +
    missingCommonMistake * 1.5 +
    lessonsMissingFlashcards * 2 +
    lessonsMissingExplanation * 2 +
    failedJobs.length * 4 +
    Math.min(18, runtimeIncidents.length * 3);
  const totalAssets = chunks.length + exercises.length + flashcards.length;
  const healthScore =
    totalAssets === 0 && runtimeIncidents.length === 0
      ? 100
      : Math.max(15, Math.min(100, Math.round(100 - penalty)));

  return {
    healthScore,
    counts: {
      latexIssues,
      duplicates,
      missingSolutions,
      missingCommonMistake,
      lessonsMissingFlashcards,
      lessonsMissingExplanation,
      failedJobs: failedJobs.length,
      runtimeIncidents: runtimeIncidents.length,
    },
    issues: issues.slice(0, 60),
    failedJobs: failedJobs.slice(0, 10),
    runtimeIncidents,
    topStudentWeaknesses,
    units,
    chunks,
    exercises,
    solutionsByEx,
    flashcards,
  };
}

function validateAndVerifyPatchTarget(
  patch: any,
  scan: Awaited<ReturnType<typeof runDeterministicAudit>>
): { ok: true; clean: PendingContentPatch; currentValue: any } | { ok: false } {
  const kind = String(patch?.targetKind || '').trim() as PatchTargetKind;
  const targetId = String(patch?.targetId || '').trim();
  const field = String(patch?.field || '').trim();
  const proposedValue = patch?.proposedValue;
  const reason = scrubSecretsAndPii(patch?.reason || 'تحسين جودة المحتوى تلقائياً', 200);

  if (!ALLOWED_PATCH_FIELDS[kind] || !ALLOWED_PATCH_FIELDS[kind].has(field)) {
    return { ok: false };
  }
  if (!targetId || proposedValue === undefined || proposedValue === null) {
    return { ok: false };
  }

  let row: any = null;
  if (kind === 'chunk') row = scan.chunks.find((c) => c.id === targetId);
  else if (kind === 'exercise') row = scan.exercises.find((e) => e.id === targetId);
  else if (kind === 'flashcard') row = scan.flashcards.find((f) => f.id === targetId);
  else if (kind === 'solution') {
    for (const s of scan.solutionsByEx.values()) {
      if (s.id === targetId) {
        row = s;
        break;
      }
    }
  }
  if (!row) return { ok: false };

  let safeVal: any = proposedValue;
  if (kind === 'exercise' && field === 'tags') {
    if (Array.isArray(proposedValue)) {
      safeVal = proposedValue.map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
    } else if (typeof proposedValue === 'string') {
      safeVal = proposedValue.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12);
    } else {
      return { ok: false };
    }
  } else if (kind === 'exercise' && field === 'difficulty') {
    const allowed = new Set(['easy', 'medium', 'hard', 'very_hard']);
    if (!allowed.has(String(proposedValue))) return { ok: false };
    safeVal = String(proposedValue);
  } else {
    safeVal = String(proposedValue);
    if (!safeVal.trim()) return { ok: false };
  }

  const currentValue = row[field] ?? null;
  if (JSON.stringify(currentValue) === JSON.stringify(safeVal)) return { ok: false };

  return {
    ok: true,
    currentValue,
    clean: {
      patchId: `patch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      targetKind: kind,
      targetId,
      field,
      currentValue,
      proposedValue: safeVal,
      reason,
    },
  };
}

function sendEvolutionError(res: express.Response, err: any, route: string, fallbackAr: string) {
  if (err instanceof GeminiAutoDiscoveryError) {
    return res.status(err.status).json(err.toJSONPayload());
  }
  const detail = sanitizeGeminiErrorMessage(err?.message || err);
  recordPlatformIncident({
    code: err?.code || 'EVOLUTION_ERROR',
    route,
    status: 500,
    message: fallbackAr,
    detail,
  });
  return res.status(500).json({
    code: err?.code || 'EVOLUTION_ERROR',
    error: fallbackAr,
    detail,
  });
}

/**
 * GET /api/admin/ai-evolution/dashboard?textbookId=...
 */
aiEvolutionRouter.get('/dashboard', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات Supabase غير مهيأة على الخادم.',
    });
  }

  const textbookId = String(req.query.textbookId || '').trim();
  if (!textbookId) {
    return res.status(400).json({
      code: 'MISSING_TEXTBOOK_ID',
      error: 'يرجى تحديد الكتاب الدراسي لعرض لوحة التطوير الذاتي.',
    });
  }

  try {
    const [scan, memResult] = await Promise.all([
      runDeterministicAudit(supabase, textbookId),
      loadMemory(textbookId),
    ]);

    return res.json({
      ok: true,
      textbookId,
      healthScore: scan.healthScore,
      counts: scan.counts,
      deterministicIssues: scan.issues,
      failedJobs: scan.failedJobs,
      incidents: scan.runtimeIncidents,
      topStudentWeaknesses: scan.topStudentWeaknesses,
      learnedRules: memResult.memory.learnedRules,
      editDiffsCount: memResult.memory.editDiffs.length,
      recentEditDiffs: memResult.memory.editDiffs.slice(0, 10),
      patchHistory: memResult.memory.patchHistory,
      lastAudit: memResult.memory.lastAudit,
    });
  } catch (err: any) {
    return sendEvolutionError(
      res,
      err,
      'GET /api/admin/ai-evolution/dashboard',
      'تعذر تحميل بيانات مركز التطوير والتعلّم الذاتي.'
    );
  }
});

/**
 * POST /api/admin/ai-evolution/analyze-and-heal
 */
aiEvolutionRouter.post('/analyze-and-heal', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات Supabase غير مهيأة على الخادم.',
    });
  }

  const textbookId = String(req.body?.textbookId || '').trim();
  const mode: 'preview' | 'apply_safe_fixes' =
    req.body?.mode === 'apply_safe_fixes' ? 'apply_safe_fixes' : 'preview';

  if (!textbookId) {
    return res.status(400).json({
      code: 'MISSING_TEXTBOOK_ID',
      error: 'يرجى تحديد الكتاب الدراسي أولاً.',
    });
  }

  try {
    const [scan, memResult] = await Promise.all([
      runDeterministicAudit(supabase, textbookId),
      loadMemory(textbookId),
    ]);

    const promptInput = {
      textbookId,
      deterministicHealthScore: scan.healthScore,
      counts: scan.counts,
      detectedIssues: scan.issues.slice(0, 30),
      recentAdminEditDiffs: memResult.memory.editDiffs.slice(0, 15),
      existingRules: memResult.memory.learnedRules.map((r) => `[${r.scope}] ${r.ruleText}`),
      failedJobs: scan.failedJobs.map((j: any) => ({
        file: j.source_file_name,
        pages: `${j.page_start}-${j.page_end}`,
        error: scrubSecretsAndPii(j.error_message || '', 180),
      })),
      runtimeIncidents: scan.runtimeIncidents.slice(0, 15).map((inc) => ({
        code: inc.code,
        route: inc.route,
        status: inc.status,
        hitCount: inc.hitCount,
        message: inc.message,
        detail: inc.detail,
      })),
      studentWeaknesses: scan.topStudentWeaknesses,
    };

    const schema = {
      type: Type.OBJECT,
      properties: {
        healthScore: { type: Type.INTEGER },
        executiveSummaryAr: { type: Type.STRING },
        newLearnedRules: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              scope: { type: Type.STRING },
              ruleText: { type: Type.STRING },
              source: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
            },
            required: ['scope', 'ruleText', 'source', 'confidence'],
          },
        },
        contentPatches: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              targetKind: { type: Type.STRING },
              targetId: { type: Type.STRING },
              field: { type: Type.STRING },
              proposedValue: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ['targetKind', 'targetId', 'field', 'proposedValue', 'reason'],
          },
        },
        codeIncidents: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              severity: { type: Type.STRING },
              titleAr: { type: Type.STRING },
              rootCauseAr: { type: Type.STRING },
              aiStudioFixPrompt: { type: Type.STRING },
            },
            required: ['severity', 'titleAr', 'rootCauseAr', 'aiStudioFixPrompt'],
          },
        },
      },
      required: [
        'healthScore',
        'executiveSummaryAr',
        'newLearnedRules',
        'contentPatches',
        'codeIncidents',
      ],
    };

    const { response, modelUsed } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `${PLATFORM_EVOLUTION_MASTER_PROMPT}\n\nالبيانات الحقيقية المرصودة للتحليل:\n${JSON.stringify(
                  promptInput,
                  null,
                  2
                )}`,
              },
            ],
          },
        ],
        config: {
          temperature: 0.15,
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      }),
      {
        contextLabel: 'AiEvolutionAnalyzeAndHeal',
        timeoutMs: 70000,
        stripThinking: true,
      }
    );

    const parsed = parseJsonSafe(String(response?.text || ''));
    const aiHealthScore = Math.max(
      0,
      Math.min(100, Math.round(Number(parsed?.healthScore) || scan.healthScore))
    );
    const summaryAr = scrubSecretsAndPii(
      parsed?.executiveSummaryAr || 'تم إكمال الفحص الذكي للمحتوى وقواعد التعلّم.',
      600
    );

    // Strictly validate patches against whitelist & textbook ownership
    const validatedPatches: Array<{ clean: PendingContentPatch; currentValue: any }> = [];
    for (const rawPatch of Array.isArray(parsed?.contentPatches) ? parsed.contentPatches : []) {
      const checked = validateAndVerifyPatchTarget(rawPatch, scan);
      if (checked.ok) {
        validatedPatches.push({ clean: checked.clean, currentValue: checked.currentValue });
      }
    }

    const rawNewRules = Array.isArray(parsed?.newLearnedRules) ? parsed.newLearnedRules : [];
    const codeIncidents: CodeIncidentDiagnosis[] = (
      Array.isArray(parsed?.codeIncidents) ? parsed.codeIncidents : []
    ).map((c: any, idx: number) => ({
      id: `code_inc_${Date.now().toString(36)}_${idx}`,
      severity:
        c?.severity === 'high' || c?.severity === 'medium' || c?.severity === 'low'
          ? c.severity
          : 'medium',
      titleAr: scrubSecretsAndPii(c?.titleAr || 'ملاحظة فنية', 120),
      rootCauseAr: scrubSecretsAndPii(c?.rootCauseAr || '', 400),
      aiStudioFixPrompt: scrubSecretsAndPii(c?.aiStudioFixPrompt || '', 1500),
    }));

    const appliedPatches: AppliedPatchSnapshot[] = [];
    const pendingPatches: PendingContentPatch[] = [];
    const addedRules: LearnedRule[] = [];

    if (mode === 'apply_safe_fixes') {
      // Save high-confidence rules (>= 0.8)
      for (const rr of rawNewRules) {
        const conf = Number(rr?.confidence) || 0;
        if (conf < 0.8) continue;
        const src =
          rr?.source === 'admin_edit' ||
          rr?.source === 'incident' ||
          rr?.source === 'manual'
            ? rr.source
            : 'file_analysis';
        const savedRule = await addLearnedRule(textbookId, {
          scope: normalizeRuleScope(rr?.scope),
          ruleText: String(rr?.ruleText || ''),
          source: src,
          confidence: conf,
        });
        if (savedRule) addedRules.push(savedRule);
      }

      // Apply validated safe content patches with rollback snapshots
      for (const vp of validatedPatches) {
        const p = vp.clean;
        const table = PATCH_TABLE_MAP[p.targetKind];
        const { error: updErr } = await supabase
          .from(table)
          .update({ [p.field]: p.proposedValue })
          .eq('id', p.targetId);

        if (!updErr) {
          appliedPatches.push({
            patchId: p.patchId,
            targetKind: p.targetKind,
            targetId: p.targetId,
            field: p.field,
            previousValue: vp.currentValue,
            newValue: p.proposedValue,
            reason: p.reason,
            appliedAt: new Date().toISOString(),
            rolledBack: false,
          });
        } else {
          pendingPatches.push(p);
        }
      }
    } else {
      for (const vp of validatedPatches) {
        pendingPatches.push(vp.clean);
      }
    }

    const auditSnapshot: EvolutionAuditSnapshot = {
      runAt: new Date().toISOString(),
      healthScore: aiHealthScore,
      summaryAr,
      modelUsed,
      counts: scan.counts,
      pendingPatches,
      codeIncidents,
    };

    await withMemoryLock(textbookId, async () => {
      const { rowId, memory } = await loadMemory(textbookId);
      memory.patchHistory = [...appliedPatches, ...memory.patchHistory].slice(0, 40);
      memory.lastAudit = auditSnapshot;
      await saveMemory(memory, rowId);
    });

    const latestMem = await loadMemory(textbookId);

    return res.json({
      ok: true,
      mode,
      modelUsed,
      healthScore: aiHealthScore,
      summaryAr,
      appliedPatches,
      pendingPatches,
      addedRules,
      suggestedRules: rawNewRules,
      codeIncidents,
      learnedRules: latestMem.memory.learnedRules,
      patchHistory: latestMem.memory.patchHistory,
      lastAudit: auditSnapshot,
    });
  } catch (err: any) {
    return sendEvolutionError(
      res,
      err,
      'POST /api/admin/ai-evolution/analyze-and-heal',
      'فشل تشغيل دورة التحليل والتعلّم الذاتي عبر Gemini.'
    );
  }
});

/**
 * POST /api/admin/ai-evolution/rules
 */
aiEvolutionRouter.post('/rules', async (req, res) => {
  const textbookId = String(req.body?.textbookId || '').trim();
  const ruleText = String(req.body?.ruleText || '').trim();
  const scope = normalizeRuleScope(req.body?.scope);

  if (!textbookId || !ruleText) {
    return res.status(400).json({
      code: 'INVALID_RULE',
      error: 'يرجى تحديد الكتاب ونص القاعدة الجديدة.',
    });
  }

  try {
    const rule = await addLearnedRule(textbookId, {
      scope,
      ruleText,
      source: 'manual',
      confidence: 1,
    });
    if (!rule) {
      return res.status(400).json({ code: 'RULE_SAVE_FAILED', error: 'تعذر حفظ القاعدة.' });
    }
    const { memory } = await loadMemory(textbookId);
    return res.status(201).json({ ok: true, rule, learnedRules: memory.learnedRules });
  } catch (err: any) {
    return sendEvolutionError(res, err, 'POST /api/admin/ai-evolution/rules', 'تعذر إضافة القاعدة.');
  }
});

/**
 * PATCH /api/admin/ai-evolution/rules/:ruleId
 */
aiEvolutionRouter.patch('/rules/:ruleId', async (req, res) => {
  const textbookId = String(req.body?.textbookId || '').trim();
  const ruleId = String(req.params.ruleId || '').trim();
  if (!textbookId || !ruleId) {
    return res.status(400).json({ code: 'INVALID_REQUEST', error: 'بيانات الطلب غير مكتملة.' });
  }

  try {
    const result = await withMemoryLock(textbookId, async () => {
      const { rowId, memory } = await loadMemory(textbookId);
      const target = memory.learnedRules.find((r) => r.id === ruleId);
      if (!target) return null;
      if (req.body?.isActive !== undefined) target.isActive = Boolean(req.body.isActive);
      if (req.body?.ruleText !== undefined && String(req.body.ruleText).trim()) {
        target.ruleText = scrubSecretsAndPii(req.body.ruleText, 240);
      }
      if (req.body?.scope !== undefined) target.scope = normalizeRuleScope(req.body.scope);
      target.updatedAt = new Date().toISOString();
      await saveMemory(memory, rowId);
      return { target, learnedRules: memory.learnedRules };
    });

    if (!result) {
      return res.status(404).json({ code: 'RULE_NOT_FOUND', error: 'القاعدة غير موجودة.' });
    }
    return res.json({ ok: true, rule: result.target, learnedRules: result.learnedRules });
  } catch (err: any) {
    return sendEvolutionError(res, err, 'PATCH /api/admin/ai-evolution/rules/:ruleId', 'تعذر تحديث القاعدة.');
  }
});

/**
 * DELETE /api/admin/ai-evolution/rules/:ruleId?textbookId=...
 */
aiEvolutionRouter.delete('/rules/:ruleId', async (req, res) => {
  const textbookId = String(req.query.textbookId || req.body?.textbookId || '').trim();
  const ruleId = String(req.params.ruleId || '').trim();
  if (!textbookId || !ruleId) {
    return res.status(400).json({ code: 'INVALID_REQUEST', error: 'يرجى تحديد textbookId.' });
  }

  try {
    const learnedRules = await withMemoryLock(textbookId, async () => {
      const { rowId, memory } = await loadMemory(textbookId);
      memory.learnedRules = memory.learnedRules.filter((r) => r.id !== ruleId);
      await saveMemory(memory, rowId);
      return memory.learnedRules;
    });
    return res.json({ ok: true, deletedRuleId: ruleId, learnedRules });
  } catch (err: any) {
    return sendEvolutionError(res, err, 'DELETE /api/admin/ai-evolution/rules/:ruleId', 'تعذر حذف القاعدة.');
  }
});

/**
 * POST /api/admin/ai-evolution/patches/:patchId/apply
 */
aiEvolutionRouter.post('/patches/:patchId/apply', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase غير مهيأ.' });
  }

  const textbookId = String(req.body?.textbookId || '').trim();
  const patchId = String(req.params.patchId || '').trim();
  if (!textbookId || !patchId) {
    return res.status(400).json({ code: 'INVALID_REQUEST', error: 'يرجى تحديد textbookId ومعرف الإصلاح.' });
  }

  try {
    const out = await withMemoryLock(textbookId, async () => {
      const { rowId, memory } = await loadMemory(textbookId);
      const pending = memory.lastAudit?.pendingPatches?.find((p) => p.patchId === patchId);
      if (!pending) return { status: 404 as const, error: 'الإصلاح المعلق غير موجود.' };

      const allowed = ALLOWED_PATCH_FIELDS[pending.targetKind];
      if (!allowed || !allowed.has(pending.field)) {
        return { status: 400 as const, error: 'الحقل المستهدف غير مسموح بتعديله.' };
      }

      const table = PATCH_TABLE_MAP[pending.targetKind];
      const { data: beforeRow } = await supabase
        .from(table)
        .select(pending.field)
        .eq('id', pending.targetId)
        .maybeSingle();

      const { error: updErr } = await supabase
        .from(table)
        .update({ [pending.field]: pending.proposedValue })
        .eq('id', pending.targetId);
      if (updErr) {
        return { status: 500 as const, error: `تعذر تطبيق الإصلاح: ${updErr.message}` };
      }

      const snap: AppliedPatchSnapshot = {
        patchId: pending.patchId,
        targetKind: pending.targetKind,
        targetId: pending.targetId,
        field: pending.field,
        previousValue: beforeRow ? (beforeRow as any)[pending.field] : pending.currentValue ?? null,
        newValue: pending.proposedValue,
        reason: pending.reason,
        appliedAt: new Date().toISOString(),
        rolledBack: false,
      };

      memory.patchHistory = [snap, ...memory.patchHistory].slice(0, 40);
      if (memory.lastAudit) {
        memory.lastAudit.pendingPatches = memory.lastAudit.pendingPatches.filter(
          (p) => p.patchId !== patchId
        );
      }
      await saveMemory(memory, rowId);
      return {
        status: 200 as const,
        applied: snap,
        patchHistory: memory.patchHistory,
        pendingPatches: memory.lastAudit?.pendingPatches || [],
      };
    });

    if (out.status !== 200) {
      return res.status(out.status).json({ code: 'PATCH_APPLY_FAILED', error: out.error });
    }
    return res.json({ ok: true, ...out });
  } catch (err: any) {
    return sendEvolutionError(res, err, 'POST /api/admin/ai-evolution/patches/:patchId/apply', 'تعذر تطبيق الإصلاح.');
  }
});

/**
 * POST /api/admin/ai-evolution/patches/:patchId/rollback
 */
aiEvolutionRouter.post('/patches/:patchId/rollback', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase غير مهيأ.' });
  }

  const textbookId = String(req.body?.textbookId || '').trim();
  const patchId = String(req.params.patchId || '').trim();
  if (!textbookId || !patchId) {
    return res.status(400).json({ code: 'INVALID_REQUEST', error: 'يرجى تحديد textbookId ومعرف الإصلاح.' });
  }

  try {
    const out = await withMemoryLock(textbookId, async () => {
      const { rowId, memory } = await loadMemory(textbookId);
      const snap = memory.patchHistory.find((p) => p.patchId === patchId);
      if (!snap) return { status: 404 as const, error: 'سجل الإصلاح غير موجود.' };
      if (snap.rolledBack) return { status: 400 as const, error: 'تم التراجع عن هذا الإصلاح مسبقاً.' };

      const allowed = ALLOWED_PATCH_FIELDS[snap.targetKind];
      if (!allowed || !allowed.has(snap.field)) {
        return { status: 400 as const, error: 'الحقل المستهدف غير مسموح باستعادته.' };
      }

      const table = PATCH_TABLE_MAP[snap.targetKind];
      const { error: updErr } = await supabase
        .from(table)
        .update({ [snap.field]: snap.previousValue })
        .eq('id', snap.targetId);

      if (updErr) {
        return { status: 500 as const, error: `فشل التراجع عن الإصلاح: ${updErr.message}` };
      }

      snap.rolledBack = true;
      snap.rolledBackAt = new Date().toISOString();
      await saveMemory(memory, rowId);
      return { status: 200 as const, rolledBackPatch: snap, patchHistory: memory.patchHistory };
    });

    if (out.status !== 200) {
      return res.status(out.status).json({ code: 'PATCH_ROLLBACK_FAILED', error: out.error });
    }
    return res.json({ ok: true, ...out });
  } catch (err: any) {
    return sendEvolutionError(
      res,
      err,
      'POST /api/admin/ai-evolution/patches/:patchId/rollback',
      'تعذر التراجع عن الإصلاح.'
    );
  }
});
