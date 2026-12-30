import crypto from 'node:crypto';
import express, { Response } from 'express';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import { INTERNAL_MEMORY_TITLE, isSystemMemoryRow } from '../lib/learningMemory';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import {
  canAccessFullExercise,
  getGuestEntitlement,
  getOrInitUserEntitlement,
  getPaymentSettings,
} from '../lib/entitlements';
import { createRateLimiter, extractClientIp } from '../middleware/security';
import {
  DOMAIN_PROFILES,
  type AcademicGrade,
  type AcademicStage,
  type AcademicSubject,
  type AcademicTextbook,
  type AcademicUnitType,
  type CatalogGradeNode,
  type CatalogStageNode,
  type CatalogSubjectNode,
  type CurriculumExercise,
  type CurriculumPublishStatus,
  type DomainProfile,
  type ExerciseBreadcrumbItem,
  type ExerciseDifficulty,
  type ExerciseSolution,
  type ExerciseSolutionStep,
  type ProblemSet,
  type ProblemSetExerciseSummary,
  type ProblemSetWithCount,
  type StudyFlashcard,
  type TextbookUnit,
  type TextbookUnitTreeNode,
} from '../../shared/curriculumTypes';
import type {
  QuizletCommonMistakeItem,
  QuizletExerciseItem,
  QuizletFlashcardItem,
  QuizletSolutionRecord,
  QuizletStudyPayload,
  SmartDifficulty,
  SmartPurposeTrack,
  SmartQuestionOrigin,
} from '../../shared/smartCurriculumTypes';
import { normalizeQuizletStudyPayload } from '../../shared/quizletCurriculumNormalizer';

export const curriculumRouter = express.Router();

const SAFE_ENTITY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const SAFE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,95}$/;
const VALID_STATUSES = new Set<CurriculumPublishStatus>(['draft', 'published', 'archived']);
const VALID_UNIT_TYPES = new Set<AcademicUnitType>(['chapter', 'section', 'lesson', 'topic']);
const VALID_DIFFICULTIES = new Set<ExerciseDifficulty>(['easy', 'medium', 'hard', 'very_hard']);
const VALID_SET_TYPES = new Set(['exercises', 'examples', 'ministerial', 'review', 'quiz']);
const VALID_DOMAIN_PROFILES = new Set<DomainProfile>(DOMAIN_PROFILES);

const voteLimiter = createRateLimiter({
  name: 'curriculum_solution_vote',
  windowMs: 60_000,
  maxRequests: 40,
  message: 'تم إرسال عدد كبير من التصويتات في وقت قصير، يرجى التمهل لحظة.',
  keyGenerator: (req) => `vote:${extractClientIp(req)}`,
});

function cleanText(val: unknown, maxLen = 250): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanNullableText(val: unknown, maxLen = 250): string | null {
  const s = cleanText(val, maxLen);
  return s ? s : null;
}

function cleanSlug(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96);
}

function cleanInt(val: unknown, fallback: number, min = -1000, max = 100000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanNullableInt(val: unknown, min = 0, max = 100000): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanStringArray(val: unknown, maxItems = 25, maxLen = 60): string[] {
  if (!Array.isArray(val)) return [];
  return Array.from(
    new Set(
      val
        .map((x) => cleanText(x, maxLen))
        .filter(Boolean)
    )
  ).slice(0, maxItems);
}

function sanitizeSteps(raw: unknown): ExerciseSolutionStep[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set([
    'concept',
    'derivation',
    'substitution',
    'calculation',
    'conclusion',
    'warning',
  ]);
  return raw
    .slice(0, 40)
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const body = cleanText(obj.body, 4000);
      const mathLatex = cleanText(obj.math_latex ?? obj.mathLatex, 2500);
      if (!body && !mathLatex) return null;
      const stepTypeRaw = cleanText(obj.step_type ?? obj.stepType, 30);
      return {
        step_number: cleanInt(obj.step_number ?? idx + 1, idx + 1, 1, 100),
        title: cleanText(obj.title, 200) || `الخطوة ${idx + 1}`,
        body,
        ...(mathLatex ? { math_latex: mathLatex } : {}),
        ...(cleanText(obj.why_explanation ?? obj.whyExplanation, 2000)
          ? { why_explanation: cleanText(obj.why_explanation ?? obj.whyExplanation, 2000) }
          : {}),
        ...(validTypes.has(stepTypeRaw)
          ? { step_type: stepTypeRaw as ExerciseSolutionStep['step_type'] }
          : {}),
      };
    })
    .filter((s): s is ExerciseSolutionStep => Boolean(s));
}

function isMissingTableOrColumnError(err: any): { missingTable: boolean; missingColumn: boolean; code: string } {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  const missingTable =
    code === 'PGRST205' ||
    code === '42P01' ||
    /relation .* does not exist|could not find the table/i.test(msg);
  const missingColumn =
    code === 'PGRST204' ||
    code === '42703' ||
    /column .* does not exist|could not find the .* column/i.test(msg);
  return { missingTable, missingColumn, code };
}

function sendSupabaseError(res: Response, err: any, fallbackArabic: string, context: string) {
  const check = isMissingTableOrColumnError(err);
  if (check.missingTable || check.missingColumn) {
    return res.status(503).json({
      error:
        'جداول الهيكل الأكاديمي غير مكتملة في Supabase بعد. يرجى تنفيذ ملف الترحيل 0009_universal_academic_curriculum.sql في Supabase SQL Editor.',
      debugCode: check.missingTable ? 'CURRICULUM_SCHEMA_MISSING' : 'CURRICULUM_COLUMN_MISSING',
    });
  }
  if (check.code === '23505') {
    return res.status(409).json({
      error: 'هذا السجل أو المعرّف (slug) موجود مسبقاً.',
      debugCode: 'DUPLICATE_RECORD',
    });
  }
  if (check.code === '23503') {
    return res.status(400).json({
      error: 'المرجع الأب المرتبط بهذا السجل غير موجود.',
      debugCode: 'INVALID_REFERENCE',
    });
  }
  if (check.code === '22P02' || check.code === '23514') {
    return res.status(400).json({
      error: 'إحدى القيم المرسلة لا تطابق القيود المسموحة في قاعدة البيانات.',
      debugCode: 'INVALID_INPUT_CONSTRAINT',
    });
  }
  console.error(`[CurriculumAPI ${context}] error:`, { code: check.code || 'UNKNOWN' });
  return res.status(500).json({
    error: fallbackArabic,
    debugCode: check.code ? `DB_${check.code}` : 'CURRICULUM_DB_ERROR',
  });
}

function requireSupabase(res: Response) {
  const client = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: 'اتصال قاعدة بيانات Supabase غير مهيأ حالياً على الخادم.',
      debugCode: 'SUPABASE_NOT_CONFIGURED',
    });
    return null;
  }
  return client;
}

function assertSafeId(raw: unknown, res: Response, label: string): string | null {
  const id = String(raw || '').trim();
  if (!SAFE_ENTITY_ID_RE.test(id)) {
    res.status(400).json({
      error: `معرّف ${label} غير صالح.`,
      debugCode: 'INVALID_ENTITY_ID',
    });
    return null;
  }
  return id;
}

function assertSafeUuid(raw: unknown, res: Response, label: string): string | null {
  const id = String(raw || '').trim();
  if (!SAFE_UUID_RE.test(id)) {
    res.status(400).json({
      error: `معرّف ${label} غير صالح (يجب أن يكون بصيغة UUID).`,
      debugCode: 'INVALID_UUID',
    });
    return null;
  }
  return id;
}

function cleanOptionalUuid(raw: unknown): string | null {
  const s = cleanNullableText(raw, 64);
  return s && SAFE_UUID_RE.test(s) ? s : null;
}

/* ── Recursive Tree Builder ── */
function buildTextbookUnitsTree(
  units: TextbookUnit[],
  problemSets: ProblemSet[],
  exercisesBySetId: Map<string, number>,
  exerciseSummariesBySetId?: Map<string, ProblemSetExerciseSummary[]>
): TextbookUnitTreeNode[] {
  const psByUnit = new Map<string, ProblemSetWithCount[]>();
  for (const ps of problemSets) {
    const arr = psByUnit.get(ps.unit_id) || [];
    const summaries = exerciseSummariesBySetId?.get(ps.id);
    arr.push({
      ...ps,
      exercise_count: exercisesBySetId.get(ps.id) || 0,
      ...(summaries ? { exercises: summaries } : {}),
    });
    psByUnit.set(ps.unit_id, arr);
  }

  const nodeMap = new Map<string, TextbookUnitTreeNode>();
  for (const u of units) {
    const unitSets = (psByUnit.get(u.id) || []).sort((a, b) => a.order_index - b.order_index);
    const directCount = unitSets.reduce((sum, ps) => sum + ps.exercise_count, 0);
    nodeMap.set(u.id, {
      ...u,
      children: [],
      problem_sets: unitSets,
      direct_exercise_count: directCount,
      exercise_count: directCount,
    });
  }

  const roots: TextbookUnitTreeNode[] = [];
  for (const u of units) {
    const node = nodeMap.get(u.id)!;
    if (u.parent_unit_id && u.parent_unit_id !== u.id && nodeMap.has(u.parent_unit_id)) {
      nodeMap.get(u.parent_unit_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortAndRollup = (nodes: TextbookUnitTreeNode[], depth = 0): number => {
    nodes.sort((a, b) => a.order_index - b.order_index || a.title.localeCompare(b.title));
    if (depth > 16) return 0; // Safety guard against malformed cyclic rows
    let subtreeSum = 0;
    for (const node of nodes) {
      const childTotal = sortAndRollup(node.children, depth + 1);
      node.exercise_count = node.direct_exercise_count + childTotal;
      subtreeSum += node.exercise_count;
    }
    return subtreeSum;
  };

  sortAndRollup(roots);
  return roots;
}

/* ── Cycle Check for recursive parent_unit_id updates ── */
async function wouldCreateUnitCycle(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  unitId: string,
  newParentId: string
): Promise<boolean> {
  if (unitId === newParentId) return true;
  let current: string | null = newParentId;
  const visited = new Set<string>([unitId]);
  let hops = 0;
  while (current && hops < 25) {
    if (visited.has(current)) return true;
    visited.add(current);
    const { data, error } = await supabase
      .from('textbook_units')
      .select('parent_unit_id')
      .eq('id', current)
      .maybeSingle();
    if (error || !data) break;
    current = (data as { parent_unit_id?: string | null }).parent_unit_id || null;
    hops += 1;
  }
  return false;
}

/* ============================================================================
 * PUBLIC / STUDENT READ ENDPOINTS
 * ============================================================================ */

/**
 * GET /api/curriculum/catalog
 * Returns stages -> grades -> subjects -> textbooks nested catalog tree.
 */
curriculumRouter.get('/catalog', async (_req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  try {
    const [stagesRes, gradesRes, subjectsRes, textbooksRes] = await Promise.all([
      supabase
        .from('academic_stages')
        .select('id, slug, name, name_en, description, order_index, is_active, created_at, updated_at')
        .eq('is_active', true)
        .order('order_index', { ascending: true }),
      supabase
        .from('academic_grades')
        .select('id, stage_id, slug, name, name_en, branch, description, order_index, is_active, created_at, updated_at')
        .eq('is_active', true)
        .order('order_index', { ascending: true }),
      supabase
        .from('subjects')
        .select('id, stage_id, grade_id, slug, title, grade_level, branch, domain_profile, description, order_index, is_active, status, created_at, updated_at')
        .order('order_index', { ascending: true }),
      supabase
        .from('textbooks')
        .select('id, subject_id, grade_id, title, edition_year, edition_label, cover_url, page_count, order_index, is_active, status, created_at, updated_at')
        .order('order_index', { ascending: true }),
    ]);

    if (stagesRes.error) return sendSupabaseError(res, stagesRes.error, 'تعذر تحميل المراحل الدراسية.', 'catalog.stages');
    if (gradesRes.error) return sendSupabaseError(res, gradesRes.error, 'تعذر تحميل الصفوف الدراسية.', 'catalog.grades');
    if (subjectsRes.error) return sendSupabaseError(res, subjectsRes.error, 'تعذر تحميل المواد الدراسية.', 'catalog.subjects');
    if (textbooksRes.error) return sendSupabaseError(res, textbooksRes.error, 'تعذر تحميل الكتب المنهجية.', 'catalog.textbooks');

    const stages = (stagesRes.data || []) as AcademicStage[];
    const grades = (gradesRes.data || []) as AcademicGrade[];
    const subjects = ((subjectsRes.data || []) as AcademicSubject[]).filter(
      (s) => s.is_active !== false && s.status !== 'archived'
    );
    const textbooks = ((textbooksRes.data || []) as AcademicTextbook[]).filter(
      (t) => t.is_active !== false && t.status !== 'archived'
    );

    // Optional lightweight aggregate counts per textbook (chapters, exercises, verified solutions)
    const chapterCountByBook = new Map<string, number>();
    const exerciseCountByBook = new Map<string, number>();
    const exerciseToBook = new Map<string, string>();
    const verifiedCountByBook = new Map<string, number>();

    if (textbooks.length > 0) {
      const bookIds = textbooks.map((t) => t.id);
      const [unitCountsRes, exCountsRes] = await Promise.all([
        supabase
          .from('textbook_units')
          .select('id, textbook_id, parent_unit_id, unit_type')
          .in('textbook_id', bookIds)
          .neq('status', 'archived'),
        supabase
          .from('exercises')
          .select('id, textbook_id')
          .in('textbook_id', bookIds)
          .neq('status', 'archived'),
      ]);

      if (!unitCountsRes.error && Array.isArray(unitCountsRes.data)) {
        for (const u of unitCountsRes.data as { id: string; textbook_id: string; parent_unit_id: string | null; unit_type: string }[]) {
          if (u.unit_type === 'chapter' || !u.parent_unit_id) {
            chapterCountByBook.set(u.textbook_id, (chapterCountByBook.get(u.textbook_id) || 0) + 1);
          }
        }
      }

      if (!exCountsRes.error && Array.isArray(exCountsRes.data)) {
        const exRows = exCountsRes.data as { id: string; textbook_id: string }[];
        for (const ex of exRows) {
          exerciseCountByBook.set(ex.textbook_id, (exerciseCountByBook.get(ex.textbook_id) || 0) + 1);
          exerciseToBook.set(ex.id, ex.textbook_id);
        }

        if (exRows.length > 0) {
          const exIds = exRows.map((e) => e.id).slice(0, 2000);
          const solRes = await supabase
            .from('exercise_solutions')
            .select('exercise_id, is_verified')
            .in('exercise_id', exIds)
            .neq('status', 'archived');
          if (!solRes.error && Array.isArray(solRes.data)) {
            const verifiedExerciseIds = new Set<string>();
            for (const s of solRes.data as { exercise_id: string; is_verified: boolean }[]) {
              if (s.is_verified && !verifiedExerciseIds.has(s.exercise_id)) {
                verifiedExerciseIds.add(s.exercise_id);
                const bId = exerciseToBook.get(s.exercise_id);
                if (bId) {
                  verifiedCountByBook.set(bId, (verifiedCountByBook.get(bId) || 0) + 1);
                }
              }
            }
          }
        }
      }
    }

    const booksBySubject = new Map<string, AcademicTextbook[]>();
    for (const book of textbooks) {
      if (!book.subject_id) continue;
      const list = booksBySubject.get(book.subject_id) || [];
      list.push({
        ...book,
        chapter_count: chapterCountByBook.get(book.id) || 0,
        exercise_count: exerciseCountByBook.get(book.id) || 0,
        verified_solution_count: verifiedCountByBook.get(book.id) || 0,
      });
      booksBySubject.set(book.subject_id, list);
    }

    const subjectNodes: CatalogSubjectNode[] = subjects.map((s) => ({
      ...s,
      domain_profile: VALID_DOMAIN_PROFILES.has(s.domain_profile) ? s.domain_profile : 'stem_math',
      textbooks: booksBySubject.get(s.id) || [],
    }));

    const gradeIds = new Set(grades.map((g) => g.id));
    const subjectsByGrade = new Map<string, CatalogSubjectNode[]>();
    const unassignedSubjects: CatalogSubjectNode[] = [];

    for (const sn of subjectNodes) {
      if (sn.grade_id && gradeIds.has(sn.grade_id)) {
        const arr = subjectsByGrade.get(sn.grade_id) || [];
        arr.push(sn);
        subjectsByGrade.set(sn.grade_id, arr);
      } else {
        unassignedSubjects.push(sn);
      }
    }

    const gradesByStage = new Map<string, CatalogGradeNode[]>();
    for (const g of grades) {
      const arr = gradesByStage.get(g.stage_id) || [];
      arr.push({
        ...g,
        subjects: subjectsByGrade.get(g.id) || [],
      });
      gradesByStage.set(g.stage_id, arr);
    }

    const stageTree: CatalogStageNode[] = stages.map((st) => ({
      ...st,
      grades: gradesByStage.get(st.id) || [],
    }));

    return res.json({
      stages: stageTree,
      unassignedSubjects,
      counts: {
        stages: stages.length,
        grades: grades.length,
        subjects: subjectNodes.length,
        textbooks: textbooks.length,
      },
    });
  } catch (err) {
    return sendSupabaseError(res, err, 'تعذر تحميل دليل المناهج الدراسية.', 'catalog');
  }
});

/**
 * GET /api/curriculum/textbooks/:textbookId
 * Returns textbook metadata + nested recursive textbook_units tree + problem_sets + exercise counts.
 */
curriculumRouter.get('/textbooks/:textbookId', async (req, res: Response) => {
  const textbookId = assertSafeId(req.params.textbookId, res, 'الكتاب');
  if (!textbookId) return;

  const supabase = requireSupabase(res);
  if (!supabase) return;

  try {
    const { data: textbookRow, error: bookErr } = await supabase
      .from('textbooks')
      .select('id, subject_id, grade_id, title, edition_year, edition_label, cover_url, page_count, order_index, is_active, status, created_at, updated_at')
      .eq('id', textbookId)
      .maybeSingle();

    if (bookErr) return sendSupabaseError(res, bookErr, 'تعذر تحميل بيانات الكتاب.', 'textbook.get');
    if (!textbookRow) {
      return res.status(404).json({ error: 'الكتاب المنهجي المطلوب غير موجود.', debugCode: 'TEXTBOOK_NOT_FOUND' });
    }

    const textbook = textbookRow as AcademicTextbook;

    const [subjectRes, gradeRes, unitsRes, setsRes, exRes] = await Promise.all([
      textbook.subject_id
        ? supabase
            .from('subjects')
            .select('id, stage_id, grade_id, slug, title, grade_level, branch, domain_profile, description, order_index, is_active, status')
            .eq('id', textbook.subject_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      textbook.grade_id
        ? supabase
            .from('academic_grades')
            .select('id, stage_id, slug, name, name_en, branch, description, order_index, is_active')
            .eq('id', textbook.grade_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from('textbook_units')
        .select('id, textbook_id, parent_unit_id, unit_code, unit_type, title, summary, page_start, page_end, order_index, status, created_at, updated_at')
        .eq('textbook_id', textbookId)
        .neq('status', 'archived')
        .order('order_index', { ascending: true }),
      supabase
        .from('problem_sets')
        .select('id, unit_id, textbook_id, title, set_type, description, order_index, status, created_at, updated_at')
        .eq('textbook_id', textbookId)
        .neq('status', 'archived')
        .order('order_index', { ascending: true }),
      supabase
        .from('exercises')
        .select('id, problem_set_id, exercise_code, title, order_index, difficulty, is_ministerial')
        .eq('textbook_id', textbookId)
        .neq('status', 'archived')
        .order('order_index', { ascending: true }),
    ]);

    if (unitsRes.error) return sendSupabaseError(res, unitsRes.error, 'تعذر تحميل وحدات الكتاب.', 'textbook.units');
    if (setsRes.error) return sendSupabaseError(res, setsRes.error, 'تعذر تحميل مجموعات التمارين.', 'textbook.sets');
    if (exRes.error) return sendSupabaseError(res, exRes.error, 'تعذر إحصاء التمارين.', 'textbook.exercises');

    const subject = (subjectRes.data as AcademicSubject | null) || null;
    const grade = (gradeRes.data as AcademicGrade | null) || null;
    let stage: AcademicStage | null = null;
    const stageId = grade?.stage_id || subject?.stage_id || null;
    if (stageId) {
      const stageRes = await supabase
        .from('academic_stages')
        .select('id, slug, name, name_en, description, order_index, is_active')
        .eq('id', stageId)
        .maybeSingle();
      if (!stageRes.error && stageRes.data) {
        stage = stageRes.data as AcademicStage;
      }
    }

    const rawExercises = (exRes.data || []) as {
      id: string;
      problem_set_id: string;
      exercise_code?: string | null;
      title?: string | null;
      order_index: number;
      difficulty: ExerciseDifficulty;
      is_ministerial: boolean;
    }[];

    const verifiedExIds = new Set<string>();
    const solutionCountByEx = new Map<string, number>();

    if (rawExercises.length > 0) {
      const exIds = rawExercises.map((e) => e.id).slice(0, 2000);
      const solRes = await supabase
        .from('exercise_solutions')
        .select('exercise_id, is_verified')
        .in('exercise_id', exIds)
        .neq('status', 'archived');
      if (!solRes.error && Array.isArray(solRes.data)) {
        for (const s of solRes.data as { exercise_id: string; is_verified: boolean }[]) {
          solutionCountByEx.set(s.exercise_id, (solutionCountByEx.get(s.exercise_id) || 0) + 1);
          if (s.is_verified) verifiedExIds.add(s.exercise_id);
        }
      }
    }

    const exercisesBySet = new Map<string, number>();
    const exerciseSummariesBySet = new Map<string, ProblemSetExerciseSummary[]>();
    for (const row of rawExercises) {
      exercisesBySet.set(row.problem_set_id, (exercisesBySet.get(row.problem_set_id) || 0) + 1);
      const list = exerciseSummariesBySet.get(row.problem_set_id) || [];
      list.push({
        id: row.id,
        exercise_code: row.exercise_code ?? null,
        title: row.title ?? null,
        order_index: Number(row.order_index || 0),
        difficulty: VALID_DIFFICULTIES.has(row.difficulty) ? row.difficulty : 'medium',
        is_ministerial: Boolean(row.is_ministerial),
        has_verified_solution: verifiedExIds.has(row.id),
        solution_count: solutionCountByEx.get(row.id) || 0,
      });
      exerciseSummariesBySet.set(row.problem_set_id, list);
    }

    for (const list of exerciseSummariesBySet.values()) {
      list.sort((a, b) => a.order_index - b.order_index);
    }

    const units = (unitsRes.data || []) as TextbookUnit[];
    const problemSets = (setsRes.data || []) as ProblemSet[];
    const tree = buildTextbookUnitsTree(units, problemSets, exercisesBySet, exerciseSummariesBySet);

    return res.json({
      textbook,
      subject,
      grade,
      stage,
      units: tree,
      totals: {
        units: units.length,
        problem_sets: problemSets.length,
        exercises: rawExercises.length,
        verified_solutions: verifiedExIds.size,
      },
    });
  } catch (err) {
    return sendSupabaseError(res, err, 'تعذر تحميل شجرة الكتاب المنهجي.', 'textbook');
  }
});

/**
 * GET /api/curriculum/exercises/:exerciseId
 * Returns exercise statement, breadcrumbs, sibling exercises in the same problem_set,
 * all exercise_solutions ordered by is_primary DESC, upvotes DESC, and linked flashcards.
 */
curriculumRouter.get('/exercises/:exerciseId', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const exerciseId = assertSafeId(req.params.exerciseId, res, 'التمرين');
  if (!exerciseId) return;

  const supabase = requireSupabase(res);
  if (!supabase) return;

  try {
    const { data: exRow, error: exErr } = await supabase
      .from('exercises')
      .select('id, problem_set_id, unit_id, textbook_id, exercise_code, title, statement, difficulty, marks, is_ministerial, source_label, source_year, source_round, tags, order_index, status, created_at, updated_at')
      .eq('id', exerciseId)
      .maybeSingle();

    if (exErr) return sendSupabaseError(res, exErr, 'تعذر تحميل بيانات التمرين.', 'exercise.get');
    if (!exRow) {
      return res.status(404).json({ error: 'التمرين المطلوب غير موجود.', debugCode: 'EXERCISE_NOT_FOUND' });
    }

    const exercise = exRow as CurriculumExercise;

    const [psRes, allUnitsRes, bookRes, siblingsRes, solutionsRes, flashcardsRes] = await Promise.all([
      supabase
        .from('problem_sets')
        .select('id, unit_id, textbook_id, title, set_type, description, order_index, status')
        .eq('id', exercise.problem_set_id)
        .maybeSingle(),
      supabase
        .from('textbook_units')
        .select('id, textbook_id, parent_unit_id, unit_code, unit_type, title, summary, page_start, page_end, order_index, status')
        .eq('textbook_id', exercise.textbook_id),
      supabase
        .from('textbooks')
        .select('id, subject_id, grade_id, title, edition_year, edition_label, cover_url, page_count, status')
        .eq('id', exercise.textbook_id)
        .maybeSingle(),
      supabase
        .from('exercises')
        .select('id, exercise_code, title, order_index, difficulty, is_ministerial')
        .eq('problem_set_id', exercise.problem_set_id)
        .neq('status', 'archived')
        .order('order_index', { ascending: true }),
      supabase
        .from('exercise_solutions')
        .select('id, exercise_id, author_label, method_title, steps, final_answer, common_mistake, is_primary, is_verified, upvotes, downvotes, status, created_at, updated_at')
        .eq('exercise_id', exercise.id)
        .neq('status', 'archived')
        .order('is_primary', { ascending: false })
        .order('upvotes', { ascending: false }),
      supabase
        .from('study_flashcards')
        .select('id, unit_id, exercise_id, textbook_id, front_prompt, back_content, back_latex, example, tags, order_index, status')
        .or(`exercise_id.eq.${exercise.id},unit_id.eq.${exercise.unit_id}`)
        .neq('status', 'archived')
        .order('order_index', { ascending: true }),
    ]);

    if (solutionsRes.error) return sendSupabaseError(res, solutionsRes.error, 'تعذر تحميل حلول التمرين.', 'exercise.solutions');

    const problemSet = (psRes.data as ProblemSet | null) || null;
    const textbook = (bookRes.data as AcademicTextbook | null) || null;
    const allUnits = (allUnitsRes.data || []) as TextbookUnit[];
    const unitMap = new Map(allUnits.map((u) => [u.id, u]));
    const currentUnit = unitMap.get(exercise.unit_id) || null;

    let subject: AcademicSubject | null = null;
    let grade: AcademicGrade | null = null;
    let stage: AcademicStage | null = null;

    if (textbook?.subject_id) {
      const sRes = await supabase
        .from('subjects')
        .select('id, stage_id, grade_id, slug, title, grade_level, branch, domain_profile, description, status')
        .eq('id', textbook.subject_id)
        .maybeSingle();
      if (!sRes.error && sRes.data) subject = sRes.data as AcademicSubject;
    }
    const gradeId = textbook?.grade_id || subject?.grade_id || null;
    if (gradeId) {
      const gRes = await supabase
        .from('academic_grades')
        .select('id, stage_id, slug, name, name_en, branch, order_index, is_active')
        .eq('id', gradeId)
        .maybeSingle();
      if (!gRes.error && gRes.data) grade = gRes.data as AcademicGrade;
    }
    const stageId = grade?.stage_id || subject?.stage_id || null;
    if (stageId) {
      const stRes = await supabase
        .from('academic_stages')
        .select('id, slug, name, name_en, order_index, is_active')
        .eq('id', stageId)
        .maybeSingle();
      if (!stRes.error && stRes.data) stage = stRes.data as AcademicStage;
    }

    const breadcrumbs: ExerciseBreadcrumbItem[] = [];
    if (stage) breadcrumbs.push({ type: 'stage', id: stage.id, title: stage.name });
    if (grade) breadcrumbs.push({ type: 'grade', id: grade.id, title: grade.name });
    if (subject) breadcrumbs.push({ type: 'subject', id: subject.id, title: subject.title });
    if (textbook) breadcrumbs.push({ type: 'textbook', id: textbook.id, title: textbook.title });

    // Walk up recursive unit ancestors safely
    const unitChain: TextbookUnit[] = [];
    const seen = new Set<string>();
    let cursor: TextbookUnit | undefined = currentUnit || undefined;
    while (cursor && !seen.has(cursor.id) && unitChain.length < 12) {
      seen.add(cursor.id);
      unitChain.unshift(cursor);
      cursor = cursor.parent_unit_id ? unitMap.get(cursor.parent_unit_id) : undefined;
    }
    for (const u of unitChain) {
      breadcrumbs.push({ type: 'unit', id: u.id, title: u.title, unit_code: u.unit_code });
    }
    if (problemSet) {
      breadcrumbs.push({ type: 'problem_set', id: problemSet.id, title: problemSet.title });
    }

    // Server-side entitlement & paywall check (optional auth: guests receive Step 1 preview only)
    let entitlement;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      let resolvedUser = false;
      await new Promise<void>((resolve) => {
        authenticatePlatformUser(
          req,
          {
            status: () => ({ json: () => resolve() }),
          } as unknown as Response,
          () => {
            resolvedUser = true;
            resolve();
          }
        );
      });
      if (resolvedUser && req.platformUser) {
        entitlement = await getOrInitUserEntitlement(req.platformUser);
      }
    }
    if (!entitlement) {
      const settings = await getPaymentSettings(supabase);
      entitlement = getGuestEntitlement(settings);
    }

    const rawSolutions = (solutionsRes.data || []) as ExerciseSolution[];
    const siblingList = (siblingsRes.data || []) as Array<{ id: string }>;
    const siblingIdx = siblingList.findIndex((s) => s.id === exercise.id);
    const exercisePositionOneBased = siblingIdx >= 0 ? siblingIdx + 1 : Number(exercise.order_index || 0) + 1;
    const maxStepsAcrossSolutions = rawSolutions.reduce(
      (max, sol) => Math.max(max, Array.isArray(sol.steps) ? sol.steps.length : 0),
      0
    );

    const accessGate = canAccessFullExercise(entitlement, {
      unitOrderIndex: currentUnit ? Number(currentUnit.order_index ?? 99) : 99,
      exercisePositionOneBased,
      totalStepsCount: maxStepsAcrossSolutions,
    });

    const gatedSolutions: ExerciseSolution[] = accessGate.locked
      ? rawSolutions.map((sol) => ({
          ...sol,
          steps: Array.isArray(sol.steps) ? sol.steps.slice(0, accessGate.previewStepsAllowed) : [],
          final_answer: null,
          common_mistake: null,
        }))
      : rawSolutions;

    return res.json({
      exercise,
      problem_set: problemSet,
      unit: currentUnit,
      textbook,
      subject,
      breadcrumbs,
      siblings: siblingsRes.data || [],
      solutions: gatedSolutions,
      flashcards: (flashcardsRes.data || []) as StudyFlashcard[],
      accessGate,
    });
  } catch (err) {
    return sendSupabaseError(res, err, 'تعذر تحميل تفاصيل التمرين وحلوله.', 'exercise');
  }
});

/**
 * POST /api/curriculum/solutions/:solutionId/vote
 * Body: { direction: 'up' | 'down' }
 */
curriculumRouter.post('/solutions/:solutionId/vote', voteLimiter, async (req, res: Response) => {
  const solutionId = assertSafeId(req.params.solutionId, res, 'الحل');
  if (!solutionId) return;

  const direction = String(req.body?.direction || '').trim().toLowerCase();
  if (direction !== 'up' && direction !== 'down') {
    return res.status(400).json({
      error: 'قيمة التصويت غير صالحة. يجب أن تكون up أو down.',
      debugCode: 'INVALID_VOTE_DIRECTION',
    });
  }

  const supabase = requireSupabase(res);
  if (!supabase) return;

  try {
    // Prefer atomic RPC from 0009_universal_academic_curriculum.sql
    const rpcRes = await supabase.rpc('vote_exercise_solution', {
      p_solution_id: solutionId,
      p_direction: direction,
    });

    if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
      const row = rpcRes.data[0] as { solution_id: string; upvotes: number; downvotes: number };
      return res.json({
        solution_id: row.solution_id,
        direction,
        upvotes: Number(row.upvotes || 0),
        downvotes: Number(row.downvotes || 0),
      });
    }

    if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length === 0) {
      return res.status(404).json({ error: 'الحل المطلوب غير موجود.', debugCode: 'SOLUTION_NOT_FOUND' });
    }

    // Fallback read-increment if RPC function is missing (e.g., manual table creation)
    const { data: existing, error: fetchErr } = await supabase
      .from('exercise_solutions')
      .select('id, upvotes, downvotes')
      .eq('id', solutionId)
      .maybeSingle();

    if (fetchErr) return sendSupabaseError(res, fetchErr, 'تعذر تسجيل التصويت.', 'solution.vote.fetch');
    if (!existing) {
      return res.status(404).json({ error: 'الحل المطلوب غير موجود.', debugCode: 'SOLUTION_NOT_FOUND' });
    }

    const nextUp = Number((existing as any).upvotes || 0) + (direction === 'up' ? 1 : 0);
    const nextDown = Number((existing as any).downvotes || 0) + (direction === 'down' ? 1 : 0);

    const { data: updated, error: updErr } = await supabase
      .from('exercise_solutions')
      .update({ upvotes: nextUp, downvotes: nextDown })
      .eq('id', solutionId)
      .select('id, upvotes, downvotes')
      .single();

    if (updErr) return sendSupabaseError(res, updErr, 'تعذر تحديث التصويت.', 'solution.vote.update');

    return res.json({
      solution_id: updated.id,
      direction,
      upvotes: Number(updated.upvotes || 0),
      downvotes: Number(updated.downvotes || 0),
    });
  } catch (err) {
    return sendSupabaseError(res, err, 'تعذر تسجيل التصويت حالياً.', 'solution.vote');
  }
});

/* ============================================================================
 * PROTECTED ADMIN / TEACHER WRITE ROUTES
 * ============================================================================ */

const staffWrite = [authenticatePlatformUser, requirePlatformRoles(['teacher', 'admin'])];
const adminOnly = [authenticatePlatformUser, requirePlatformRoles(['admin'])];

/* ── STAGES CRUD ── */
curriculumRouter.post('/stages', ...adminOnly, async (req: PlatformAuthenticatedRequest, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const name = cleanText(req.body?.name, 160);
  const slug = cleanSlug(req.body?.slug || name);
  if (!name || !SAFE_SLUG_RE.test(slug)) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المرحلة ومعرّف slug إنجليزي صالح.' });
  }

  const { data, error } = await supabase
    .from('academic_stages')
    .insert({
      ...(req.body?.id && SAFE_ENTITY_ID_RE.test(String(req.body.id)) ? { id: String(req.body.id) } : {}),
      slug,
      name,
      name_en: cleanNullableText(req.body?.name_en, 160),
      description: cleanNullableText(req.body?.description, 600),
      order_index: cleanInt(req.body?.order_index, 1, 0, 1000),
      is_active: req.body?.is_active !== false,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء المرحلة الدراسية.', 'stages.create');
  return res.status(201).json({ stage: data });
});

curriculumRouter.patch('/stages/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'المرحلة');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.name !== undefined) patch.name = cleanText(req.body.name, 160);
  if (req.body?.name_en !== undefined) patch.name_en = cleanNullableText(req.body.name_en, 160);
  if (req.body?.slug !== undefined) {
    const s = cleanSlug(req.body.slug);
    if (!SAFE_SLUG_RE.test(s)) return res.status(400).json({ error: 'قيمة slug غير صالحة.' });
    patch.slug = s;
  }
  if (req.body?.description !== undefined) patch.description = cleanNullableText(req.body.description, 600);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 1000);
  if (req.body?.is_active !== undefined) patch.is_active = Boolean(req.body.is_active);

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('academic_stages').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث المرحلة.', 'stages.update');
  if (!data) return res.status(404).json({ error: 'المرحلة غير موجودة.' });
  return res.json({ stage: data });
});

curriculumRouter.delete('/stages/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'المرحلة');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('academic_stages').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف المرحلة.', 'stages.delete');
  return res.json({ deleted: true, id });
});

/* ── GRADES CRUD ── */
curriculumRouter.post('/grades', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const stageId = cleanText(req.body?.stage_id, 120);
  const name = cleanText(req.body?.name, 160);
  const slug = cleanSlug(req.body?.slug);
  if (!SAFE_ENTITY_ID_RE.test(stageId) || !name || !SAFE_SLUG_RE.test(slug)) {
    return res.status(400).json({ error: 'يرجى تحديد المرحلة واسم الصف ومعرّف slug صالح.' });
  }

  const { data, error } = await supabase
    .from('academic_grades')
    .insert({
      stage_id: stageId,
      slug,
      name,
      name_en: cleanNullableText(req.body?.name_en, 160),
      branch: cleanNullableText(req.body?.branch, 80),
      description: cleanNullableText(req.body?.description, 600),
      order_index: cleanInt(req.body?.order_index, 1, 0, 1000),
      is_active: req.body?.is_active !== false,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء الصف الدراسي.', 'grades.create');
  return res.status(201).json({ grade: data });
});

curriculumRouter.patch('/grades/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'الصف');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.stage_id !== undefined) patch.stage_id = cleanText(req.body.stage_id, 120);
  if (req.body?.name !== undefined) patch.name = cleanText(req.body.name, 160);
  if (req.body?.name_en !== undefined) patch.name_en = cleanNullableText(req.body.name_en, 160);
  if (req.body?.slug !== undefined) {
    const s = cleanSlug(req.body.slug);
    if (!SAFE_SLUG_RE.test(s)) return res.status(400).json({ error: 'قيمة slug غير صالحة.' });
    patch.slug = s;
  }
  if (req.body?.branch !== undefined) patch.branch = cleanNullableText(req.body.branch, 80);
  if (req.body?.description !== undefined) patch.description = cleanNullableText(req.body.description, 600);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 1000);
  if (req.body?.is_active !== undefined) patch.is_active = Boolean(req.body.is_active);

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('academic_grades').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث الصف.', 'grades.update');
  if (!data) return res.status(404).json({ error: 'الصف غير موجود.' });
  return res.json({ grade: data });
});

curriculumRouter.delete('/grades/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'الصف');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('academic_grades').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف الصف.', 'grades.delete');
  return res.json({ deleted: true, id });
});

/* ── SUBJECTS CRUD ── */
curriculumRouter.post('/subjects', ...adminOnly, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const title = cleanText(req.body?.title, 160);
  const rawProfile = cleanText(req.body?.domain_profile || 'stem_math', 40) as DomainProfile;
  if (!title) return res.status(400).json({ error: 'عنوان المادة الدراسية مطلوب.' });
  if (!VALID_DOMAIN_PROFILES.has(rawProfile)) {
    return res.status(400).json({ error: 'قيمة domain_profile غير صالحة.' });
  }

  const slug = req.body?.slug ? cleanSlug(req.body.slug) : null;
  if (slug !== null && !SAFE_SLUG_RE.test(slug)) {
    return res.status(400).json({ error: 'قيمة slug غير صالحة.' });
  }

  const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published';
  const rawStageId = cleanNullableText(req.body?.stage_id, 120);
  const rawGradeId = cleanNullableText(req.body?.grade_id, 120);
  if (rawStageId && !SAFE_UUID_RE.test(rawStageId)) {
    return res.status(400).json({ error: 'معرّف المرحلة (stage_id) غير صالح.' });
  }
  if (rawGradeId && !SAFE_UUID_RE.test(rawGradeId)) {
    return res.status(400).json({ error: 'معرّف الصف (grade_id) غير صالح.' });
  }

  const { data, error } = await supabase
    .from('subjects')
    .insert({
      id: crypto.randomUUID(),
      stage_id: rawStageId,
      grade_id: rawGradeId,
      slug,
      title,
      grade_level: cleanText(req.body?.grade_level, 120) || 'السادس العلمي',
      branch: cleanText(req.body?.branch, 60) || 'scientific',
      domain_profile: rawProfile,
      description: cleanNullableText(req.body?.description, 1000),
      order_index: cleanInt(req.body?.order_index, 1, 0, 1000),
      is_active: req.body?.is_active !== false,
      status,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء المادة الدراسية.', 'subjects.create');
  return res.status(201).json({ subject: data });
});

curriculumRouter.patch('/subjects/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeUuid(req.params.id, res, 'المادة');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.stage_id !== undefined) patch.stage_id = cleanOptionalUuid(req.body.stage_id);
  if (req.body?.grade_id !== undefined) patch.grade_id = cleanOptionalUuid(req.body.grade_id);
  if (req.body?.title !== undefined) patch.title = cleanText(req.body.title, 160);
  if (req.body?.grade_level !== undefined) patch.grade_level = cleanText(req.body.grade_level, 120);
  if (req.body?.branch !== undefined) patch.branch = cleanText(req.body.branch, 60);
  if (req.body?.domain_profile !== undefined) {
    const dp = cleanText(req.body.domain_profile, 40) as DomainProfile;
    if (!VALID_DOMAIN_PROFILES.has(dp)) {
      return res.status(400).json({ error: 'قيمة domain_profile غير صالحة.' });
    }
    patch.domain_profile = dp;
  }
  if (req.body?.description !== undefined) patch.description = cleanNullableText(req.body.description, 1000);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 1000);
  if (req.body?.is_active !== undefined) patch.is_active = Boolean(req.body.is_active);
  if (req.body?.status !== undefined && VALID_STATUSES.has(req.body.status)) patch.status = req.body.status;

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('subjects').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث المادة الدراسية.', 'subjects.update');
  if (!data) return res.status(404).json({ error: 'المادة الدراسية غير موجودة.' });
  return res.json({ subject: data });
});

curriculumRouter.delete('/subjects/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeUuid(req.params.id, res, 'المادة');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('subjects').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف المادة.', 'subjects.delete');
  return res.json({ deleted: true, id });
});

/* ── TEXTBOOKS CRUD ── */
curriculumRouter.post('/textbooks', ...staffWrite, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const title = cleanText(req.body?.title, 220);
  if (!title) return res.status(400).json({ error: 'عنوان الكتاب المنهجي مطلوب.' });
  const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published';
  const rawSubjectId = cleanNullableText(req.body?.subject_id, 120);
  const rawGradeId = cleanNullableText(req.body?.grade_id, 120);
  if (rawSubjectId && !SAFE_UUID_RE.test(rawSubjectId)) {
    return res.status(400).json({ error: 'معرّف المادة (subject_id) غير صالح.' });
  }
  if (rawGradeId && !SAFE_UUID_RE.test(rawGradeId)) {
    return res.status(400).json({ error: 'معرّف الصف (grade_id) غير صالح.' });
  }

  const { data, error } = await supabase
    .from('textbooks')
    .insert({
      id: crypto.randomUUID(),
      subject_id: rawSubjectId,
      grade_id: rawGradeId,
      title,
      edition_year: cleanNullableInt(req.body?.edition_year, 1990, 2100),
      edition_label: cleanNullableText(req.body?.edition_label, 120),
      cover_url: cleanNullableText(req.body?.cover_url, 600),
      page_count: cleanNullableInt(req.body?.page_count, 1, 5000),
      order_index: cleanInt(req.body?.order_index, 1, 0, 1000),
      is_active: req.body?.is_active !== false,
      status,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء الكتاب المنهجي.', 'textbooks.create');
  return res.status(201).json({ textbook: data });
});

curriculumRouter.patch('/textbooks/:id', ...staffWrite, async (req, res: Response) => {
  const id = assertSafeUuid(req.params.id, res, 'الكتاب');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.subject_id !== undefined) patch.subject_id = cleanOptionalUuid(req.body.subject_id);
  if (req.body?.grade_id !== undefined) patch.grade_id = cleanOptionalUuid(req.body.grade_id);
  if (req.body?.title !== undefined) patch.title = cleanText(req.body.title, 220);
  if (req.body?.edition_year !== undefined) patch.edition_year = cleanNullableInt(req.body.edition_year, 1990, 2100);
  if (req.body?.edition_label !== undefined) patch.edition_label = cleanNullableText(req.body.edition_label, 120);
  if (req.body?.cover_url !== undefined) patch.cover_url = cleanNullableText(req.body.cover_url, 600);
  if (req.body?.page_count !== undefined) patch.page_count = cleanNullableInt(req.body.page_count, 1, 5000);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 1000);
  if (req.body?.is_active !== undefined) patch.is_active = Boolean(req.body.is_active);
  if (req.body?.status !== undefined && VALID_STATUSES.has(req.body.status)) patch.status = req.body.status;

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('textbooks').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث الكتاب المنهجي.', 'textbooks.update');
  if (!data) return res.status(404).json({ error: 'الكتاب غير موجود.' });
  return res.json({ textbook: data });
});

curriculumRouter.delete('/textbooks/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeUuid(req.params.id, res, 'الكتاب');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('textbooks').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف الكتاب.', 'textbooks.delete');
  return res.json({ deleted: true, id });
});

/* ── TEXTBOOK UNITS (RECURSIVE) CRUD ── */
curriculumRouter.post('/units', ...staffWrite, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const textbookId = cleanText(req.body?.textbook_id, 120);
  const title = cleanText(req.body?.title, 220);
  const unitType = (VALID_UNIT_TYPES.has(req.body?.unit_type)
    ? req.body.unit_type
    : 'lesson') as AcademicUnitType;

  if (!SAFE_ENTITY_ID_RE.test(textbookId) || !title) {
    return res.status(400).json({ error: 'معرّف الكتاب وعنوان الوحدة مطلوبان.' });
  }

  const parentUnitId = cleanNullableText(req.body?.parent_unit_id, 120);
  if (parentUnitId && !SAFE_ENTITY_ID_RE.test(parentUnitId)) {
    return res.status(400).json({ error: 'معرّف الوحدة الأب غير صالح.' });
  }

  const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published';
  const { data, error } = await supabase
    .from('textbook_units')
    .insert({
      textbook_id: textbookId,
      parent_unit_id: parentUnitId,
      unit_code: cleanNullableText(req.body?.unit_code, 40),
      unit_type: unitType,
      title,
      summary: cleanNullableText(req.body?.summary, 2000),
      page_start: cleanNullableInt(req.body?.page_start, 1, 5000),
      page_end: cleanNullableInt(req.body?.page_end, 1, 5000),
      order_index: cleanInt(req.body?.order_index, 1, 0, 5000),
      status,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء الوحدة المنهجية.', 'units.create');
  return res.status(201).json({ unit: data });
});

curriculumRouter.patch('/units/:id', ...staffWrite, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'الوحدة');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.parent_unit_id !== undefined) {
    const parentId = cleanNullableText(req.body.parent_unit_id, 120);
    if (parentId) {
      if (!SAFE_ENTITY_ID_RE.test(parentId)) {
        return res.status(400).json({ error: 'معرّف الوحدة الأب غير صالح.' });
      }
      const cyclic = await wouldCreateUnitCycle(supabase, id, parentId);
      if (cyclic) {
        return res.status(400).json({
          error: 'لا يمكن تعيين الوحدة كعنصر فرعي لنفسها أو لأحد أبنائها.',
          debugCode: 'UNIT_HIERARCHY_CYCLE',
        });
      }
    }
    patch.parent_unit_id = parentId;
  }
  if (req.body?.unit_code !== undefined) patch.unit_code = cleanNullableText(req.body.unit_code, 40);
  if (req.body?.unit_type !== undefined && VALID_UNIT_TYPES.has(req.body.unit_type)) {
    patch.unit_type = req.body.unit_type;
  }
  if (req.body?.title !== undefined) patch.title = cleanText(req.body.title, 220);
  if (req.body?.summary !== undefined) patch.summary = cleanNullableText(req.body.summary, 2000);
  if (req.body?.page_start !== undefined) patch.page_start = cleanNullableInt(req.body.page_start, 1, 5000);
  if (req.body?.page_end !== undefined) patch.page_end = cleanNullableInt(req.body.page_end, 1, 5000);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 5000);
  if (req.body?.status !== undefined && VALID_STATUSES.has(req.body.status)) patch.status = req.body.status;

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('textbook_units').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث الوحدة المنهجية.', 'units.update');
  if (!data) return res.status(404).json({ error: 'الوحدة غير موجودة.' });
  return res.json({ unit: data });
});

curriculumRouter.delete('/units/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'الوحدة');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('textbook_units').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف الوحدة.', 'units.delete');
  return res.json({ deleted: true, id });
});

/* ── PROBLEM SETS CRUD ── */
curriculumRouter.post('/problem-sets', ...staffWrite, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const unitId = cleanText(req.body?.unit_id, 120);
  const textbookId = cleanText(req.body?.textbook_id, 120);
  const title = cleanText(req.body?.title, 220);
  if (!SAFE_ENTITY_ID_RE.test(unitId) || !SAFE_ENTITY_ID_RE.test(textbookId) || !title) {
    return res.status(400).json({ error: 'معرّفات الوحدة والكتاب وعنوان المجموعة مطلوبة.' });
  }

  const setType = VALID_SET_TYPES.has(req.body?.set_type) ? req.body.set_type : 'exercises';
  const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published';

  const { data, error } = await supabase
    .from('problem_sets')
    .insert({
      unit_id: unitId,
      textbook_id: textbookId,
      title,
      set_type: setType,
      description: cleanNullableText(req.body?.description, 1000),
      order_index: cleanInt(req.body?.order_index, 1, 0, 5000),
      status,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء مجموعة التمارين.', 'problem_sets.create');
  return res.status(201).json({ problem_set: data });
});

curriculumRouter.patch('/problem-sets/:id', ...staffWrite, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'مجموعة التمارين');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.title !== undefined) patch.title = cleanText(req.body.title, 220);
  if (req.body?.set_type !== undefined && VALID_SET_TYPES.has(req.body.set_type)) patch.set_type = req.body.set_type;
  if (req.body?.description !== undefined) patch.description = cleanNullableText(req.body.description, 1000);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 5000);
  if (req.body?.status !== undefined && VALID_STATUSES.has(req.body.status)) patch.status = req.body.status;

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('problem_sets').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث مجموعة التمارين.', 'problem_sets.update');
  if (!data) return res.status(404).json({ error: 'مجموعة التمارين غير موجودة.' });
  return res.json({ problem_set: data });
});

curriculumRouter.delete('/problem-sets/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'مجموعة التمارين');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('problem_sets').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف مجموعة التمارين.', 'problem_sets.delete');
  return res.json({ deleted: true, id });
});

/* ── EXERCISES CRUD ── */
curriculumRouter.post('/exercises', ...staffWrite, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const problemSetId = cleanText(req.body?.problem_set_id, 120);
  const unitId = cleanText(req.body?.unit_id, 120);
  const textbookId = cleanText(req.body?.textbook_id, 120);
  const statement = cleanText(req.body?.statement, 6000);
  if (
    !SAFE_ENTITY_ID_RE.test(problemSetId) ||
    !SAFE_ENTITY_ID_RE.test(unitId) ||
    !SAFE_ENTITY_ID_RE.test(textbookId) ||
    !statement
  ) {
    return res.status(400).json({ error: 'معرّفات المجموعة والوحدة والكتاب ونص التمرين مطلوبة.' });
  }

  const difficulty = VALID_DIFFICULTIES.has(req.body?.difficulty) ? req.body.difficulty : 'medium';
  const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published';

  const { data, error } = await supabase
    .from('exercises')
    .insert({
      problem_set_id: problemSetId,
      unit_id: unitId,
      textbook_id: textbookId,
      exercise_code: cleanNullableText(req.body?.exercise_code, 60),
      title: cleanNullableText(req.body?.title, 240),
      statement,
      difficulty,
      marks: req.body?.marks !== undefined && req.body?.marks !== null ? Number(req.body.marks) : null,
      is_ministerial: Boolean(req.body?.is_ministerial),
      source_label: cleanNullableText(req.body?.source_label, 120),
      source_year: cleanNullableInt(req.body?.source_year, 1990, 2100),
      source_round: cleanNullableText(req.body?.source_round, 60),
      tags: cleanStringArray(req.body?.tags),
      order_index: cleanInt(req.body?.order_index, 1, 0, 5000),
      status,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء التمرين.', 'exercises.create');
  return res.status(201).json({ exercise: data });
});

curriculumRouter.patch('/exercises/:id', ...staffWrite, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'التمرين');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.exercise_code !== undefined) patch.exercise_code = cleanNullableText(req.body.exercise_code, 60);
  if (req.body?.title !== undefined) patch.title = cleanNullableText(req.body.title, 240);
  if (req.body?.statement !== undefined) patch.statement = cleanText(req.body.statement, 6000);
  if (req.body?.difficulty !== undefined && VALID_DIFFICULTIES.has(req.body.difficulty)) {
    patch.difficulty = req.body.difficulty;
  }
  if (req.body?.marks !== undefined) patch.marks = req.body.marks === null ? null : Number(req.body.marks);
  if (req.body?.is_ministerial !== undefined) patch.is_ministerial = Boolean(req.body.is_ministerial);
  if (req.body?.source_label !== undefined) patch.source_label = cleanNullableText(req.body.source_label, 120);
  if (req.body?.source_year !== undefined) patch.source_year = cleanNullableInt(req.body.source_year, 1990, 2100);
  if (req.body?.source_round !== undefined) patch.source_round = cleanNullableText(req.body.source_round, 60);
  if (req.body?.tags !== undefined) patch.tags = cleanStringArray(req.body.tags);
  if (req.body?.order_index !== undefined) patch.order_index = cleanInt(req.body.order_index, 1, 0, 5000);
  if (req.body?.status !== undefined && VALID_STATUSES.has(req.body.status)) patch.status = req.body.status;

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('exercises').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث التمرين.', 'exercises.update');
  if (!data) return res.status(404).json({ error: 'التمرين غير موجود.' });
  return res.json({ exercise: data });
});

curriculumRouter.delete('/exercises/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'التمرين');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('exercises').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف التمرين.', 'exercises.delete');
  return res.json({ deleted: true, id });
});

/* ── EXERCISE SOLUTIONS CRUD ── */
curriculumRouter.post('/solutions', ...staffWrite, async (req: PlatformAuthenticatedRequest, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const exerciseId = cleanText(req.body?.exercise_id, 120);
  if (!SAFE_ENTITY_ID_RE.test(exerciseId)) {
    return res.status(400).json({ error: 'معرّف التمرين غير صالح.' });
  }

  const steps = sanitizeSteps(req.body?.steps);
  if (steps.length === 0 && !cleanText(req.body?.final_answer, 2000)) {
    return res.status(400).json({ error: 'يرجى إدخال خطوة حل واحدة على الأقل أو الإجابة النهائية.' });
  }

  const status = VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published';
  const { data, error } = await supabase
    .from('exercise_solutions')
    .insert({
      exercise_id: exerciseId,
      author_label: cleanNullableText(req.body?.author_label, 120) || req.platformUser?.displayName || 'فريق مِعيار العلمي',
      method_title: cleanText(req.body?.method_title, 180) || 'الحل النموذجي',
      steps,
      final_answer: cleanNullableText(req.body?.final_answer, 2000),
      common_mistake: cleanNullableText(req.body?.common_mistake, 1500),
      is_primary: Boolean(req.body?.is_primary),
      is_verified: req.body?.is_verified !== false,
      status,
    })
    .select('*')
    .single();

  if (error) return sendSupabaseError(res, error, 'تعذر حفظ الحل.', 'solutions.create');
  return res.status(201).json({ solution: data });
});

curriculumRouter.patch('/solutions/:id', ...staffWrite, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'الحل');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const patch: Record<string, any> = {};
  if (req.body?.author_label !== undefined) patch.author_label = cleanNullableText(req.body.author_label, 120);
  if (req.body?.method_title !== undefined) patch.method_title = cleanText(req.body.method_title, 180);
  if (req.body?.steps !== undefined) patch.steps = sanitizeSteps(req.body.steps);
  if (req.body?.final_answer !== undefined) patch.final_answer = cleanNullableText(req.body.final_answer, 2000);
  if (req.body?.common_mistake !== undefined) patch.common_mistake = cleanNullableText(req.body.common_mistake, 1500);
  if (req.body?.is_primary !== undefined) patch.is_primary = Boolean(req.body.is_primary);
  if (req.body?.is_verified !== undefined) patch.is_verified = Boolean(req.body.is_verified);
  if (req.body?.status !== undefined && VALID_STATUSES.has(req.body.status)) patch.status = req.body.status;

  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'لا توجد حقول للتحديث.' });
  const { data, error } = await supabase.from('exercise_solutions').update(patch).eq('id', id).select('*').maybeSingle();
  if (error) return sendSupabaseError(res, error, 'تعذر تحديث الحل.', 'solutions.update');
  if (!data) return res.status(404).json({ error: 'الحل غير موجود.' });
  return res.json({ solution: data });
});

curriculumRouter.delete('/solutions/:id', ...adminOnly, async (req, res: Response) => {
  const id = assertSafeId(req.params.id, res, 'الحل');
  if (!id) return;
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const { error } = await supabase.from('exercise_solutions').delete().eq('id', id);
  if (error) return sendSupabaseError(res, error, 'تعذر حذف الحل.', 'solutions.delete');
  return res.json({ deleted: true, id });
});

/* ── STUDY FLASHCARDS CRUD ── */
curriculumRouter.post('/flashcards', ...staffWrite, async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;
  const frontPrompt = cleanText(req.body?.front_prompt, 1000);
  const backContent = cleanText(req.body?.back_content, 2000);
  if (!frontPrompt || !backContent) {
    return res.status(400).json({ error: 'نص وجه البطاقة وخلفها مطلوبان.' });
  }
  const { data, error } = await supabase
    .from('study_flashcards')
    .insert({
      unit_id: cleanNullableText(req.body?.unit_id, 120),
      exercise_id: cleanNullableText(req.body?.exercise_id, 120),
      textbook_id: cleanNullableText(req.body?.textbook_id, 120),
      front_prompt: frontPrompt,
      back_content: backContent,
      back_latex: cleanNullableText(req.body?.back_latex, 1500),
      example: cleanNullableText(req.body?.example, 1000),
      tags: cleanStringArray(req.body?.tags),
      order_index: cleanInt(req.body?.order_index, 1, 0, 5000),
      status: VALID_STATUSES.has(req.body?.status) ? req.body.status : 'published',
    })
    .select('*')
    .single();
  if (error) return sendSupabaseError(res, error, 'تعذر إنشاء البطاقة التعليمية.', 'flashcards.create');
  return res.status(201).json({ flashcard: data });
});

/* ============================================================================
 * IDEMPOTENT DEFAULT SEED (ADMIN ONLY)
 * ============================================================================ */

/**
 * POST /api/curriculum/seed-default
 * Idempotently seeds Iraqi 6th Scientific Math Stage, Grade, Subject (stem_math),
 * 13th Edition (2025) Textbook, Chapter 1 "الأعداد المركبة", lessons [1-1]..[1-9],
 * problem sets, and sample verified exercises with step-by-step solutions & flashcards.
 */
curriculumRouter.post('/seed-default', ...adminOnly, async (_req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const STAGE_ID = 'stage-preparatory-iq';
  const GRADE_ID = 'grade-6th-scientific-iq';
  const SUBJECT_ID = 'subject-math-6th-sci-iq';
  const TEXTBOOK_ID = 'textbook-math-6th-sci-2025-ed13';
  const CHAPTER_1_ID = 'unit-math6-ch1-complex';

  try {
    // 1. Academic Stage
    const stageRes = await supabase
      .from('academic_stages')
      .upsert(
        {
          id: STAGE_ID,
          slug: 'preparatory-iq',
          name: 'المرحلة الإعدادية',
          name_en: 'Preparatory Stage',
          description: 'المرحلة الإعدادية في جمهورية العراق — الفرع العلمي',
          order_index: 3,
          is_active: true,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    if (stageRes.error) return sendSupabaseError(res, stageRes.error, 'تعذر تهيئة المرحلة الدراسية.', 'seed.stage');

    // 2. Academic Grade
    const gradeRes = await supabase
      .from('academic_grades')
      .upsert(
        {
          id: GRADE_ID,
          stage_id: STAGE_ID,
          slug: '6th-scientific-iq',
          name: 'السادس العلمي',
          name_en: '6th Scientific',
          branch: 'scientific',
          description: 'الصف السادس الإعدادي — الفرع العلمي (المنهج العراقي)',
          order_index: 6,
          is_active: true,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    if (gradeRes.error) return sendSupabaseError(res, gradeRes.error, 'تعذر تهيئة الصف الدراسي.', 'seed.grade');

    // 3. Subject (domain_profile: stem_math)
    const subjectRes = await supabase
      .from('subjects')
      .upsert(
        {
          id: SUBJECT_ID,
          stage_id: STAGE_ID,
          grade_id: GRADE_ID,
          slug: 'iraqi-6th-scientific-math',
          title: 'الرياضيات',
          grade_level: 'السادس العلمي',
          branch: 'scientific',
          domain_profile: 'stem_math',
          description: 'منهج الرياضيات للصف السادس العلمي — الأعداد المركبة، القطوع المخروطية، التفاضل، التكامل، المعادلات التفاضلية، والهندسة الفضائية.',
          order_index: 1,
          is_active: true,
          status: 'published',
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    if (subjectRes.error) return sendSupabaseError(res, subjectRes.error, 'تعذر تهيئة مادة الرياضيات.', 'seed.subject');

    // 4. Textbook (13th Edition, 2025)
    const textbookRes = await supabase
      .from('textbooks')
      .upsert(
        {
          id: TEXTBOOK_ID,
          subject_id: SUBJECT_ID,
          grade_id: GRADE_ID,
          title: 'الرياضيات للصف السادس العلمي — الطبعة الثالثة عشرة (2025)',
          edition_year: 2025,
          edition_label: 'الطبعة الثالثة عشرة (2025)',
          order_index: 1,
          is_active: true,
          status: 'published',
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    if (textbookRes.error) return sendSupabaseError(res, textbookRes.error, 'تعذر تهيئة الكتاب المنهجي.', 'seed.textbook');

    // 5. Chapter 1 + Lessons [1-1] through [1-9]
    const ch1Res = await supabase.from('textbook_units').upsert(
      {
        id: CHAPTER_1_ID,
        textbook_id: TEXTBOOK_ID,
        parent_unit_id: null,
        unit_code: 'CH-1',
        unit_type: 'chapter',
        title: 'الفصل الأول: الأعداد المركبة',
        summary: 'دراسة مجموعة الأعداد المركبة والعمليات الجبرية عليها، مرافق العدد، الجذور التربيعية، المعادلات التربيعية، التمثيل الهندسي (أرجاند)، الصيغة القطبية، ومبرهنة ديموافر ونتيجتها.',
        order_index: 1,
        status: 'published',
      },
      { onConflict: 'id' }
    );
    if (ch1Res.error) return sendSupabaseError(res, ch1Res.error, 'تعذر تهيئة الفصل الأول.', 'seed.ch1');

    const ch1Lessons = [
      { code: '[1-1]', id: 'unit-math6-ch1-l1', title: 'الحاجة إلى توسيع مجموعة الأعداد الحقيقية', summary: 'مقدمة حول الوحدة التخيلية $i = \\sqrt{-1}$ وقوى $i$ الدورية.' },
      { code: '[1-2]', id: 'unit-math6-ch1-l2', title: 'العمليات على مجموعة الأعداد المركبة', summary: 'الجمع، الطرح، الضرب، وتساوي عددين مركبين وإيجاد قيم $x, y \\in \\mathbb{R}$.' },
      { code: '[1-3]', id: 'unit-math6-ch1-l3', title: 'مرافق العدد المركب والقسمة', summary: 'خصائص مرافق العدد المركب $\\bar{z}$ وطريقة وضع القسمة بالصيغة العادية $a+bi$.' },
      { code: '[1-4]', id: 'unit-math6-ch1-l4', title: 'تحليل العدد الحقيقي إلى عاملين مركبين', summary: 'استخدام العلاقة $x^2 + y^2 = x^2 - y^2 i^2 = (x-yi)(x+yi)$.' },
      { code: '[1-5]', id: 'unit-math6-ch1-l5', title: 'الجذور التربيعية للعدد المركب', summary: 'إيجاد الجذرين التربيعيين بفرض $\\sqrt{c} = x + yi$ ومساواة الجزأين الحقيقي والتخيلي.' },
      { code: '[1-6]', id: 'unit-math6-ch1-l6', title: 'حل المعادلة التربيعية في $\\mathbb{C}$', summary: 'استخدام قانون الدستور وتكوين المعادلة التربيعية بمعلومية جذريها.' },
      { code: '[1-7]', id: 'unit-math6-ch1-l7', title: 'التمثيل الهندسي للأعداد المركبة (شكل أرجاند)', summary: 'تمثيل العدد المركب كنقطة أو متجه في المستوى الإحداثي المركب.' },
      { code: '[1-8]', id: 'unit-math6-ch1-l8', title: 'الصيغة القطبية للعدد المركب', summary: 'حساب المقياس $r = |z|$ والسعة الأساسية $\\arg(z)$ وكتابة $z = r(\\cos\\theta + i\\sin\\theta)$.' },
      { code: '[1-9]', id: 'unit-math6-ch1-l9', title: 'مبرهنة ديموافر ونتيجتها', summary: 'رفع العدد المركب بالصيغة القطبية إلى أس صحيح وإيجاد الجذور النونية.' },
    ];

    const lessonsPayload = ch1Lessons.map((l, idx) => ({
      id: l.id,
      textbook_id: TEXTBOOK_ID,
      parent_unit_id: CHAPTER_1_ID,
      unit_code: l.code,
      unit_type: 'lesson',
      title: `${l.code} ${l.title}`,
      summary: l.summary,
      order_index: idx + 1,
      status: 'published',
    }));

    const lessonsRes = await supabase.from('textbook_units').upsert(lessonsPayload, { onConflict: 'id' });
    if (lessonsRes.error) return sendSupabaseError(res, lessonsRes.error, 'تعذر تهيئة دروس الفصل الأول.', 'seed.lessons');

    // 6. Problem Sets
    const problemSetsPayload = [
      {
        id: 'ps-math6-ch1-l2-ex',
        unit_id: 'unit-math6-ch1-l2',
        textbook_id: TEXTBOOK_ID,
        title: 'تمارين (1-1) — العمليات وتساوي الأعداد المركبة',
        set_type: 'exercises',
        description: 'تمارين منتقاة لإتقان الصيغة العادية وإيجاد قيم المتغيرات الحقيقية.',
        order_index: 1,
        status: 'published',
      },
      {
        id: 'ps-math6-ch1-l5-min',
        unit_id: 'unit-math6-ch1-l5',
        textbook_id: TEXTBOOK_ID,
        title: 'وزاريات الجذور التربيعية للأعداد المركبة',
        set_type: 'ministerial',
        description: 'أسئلة وزارية محلولة خطوة بخطوة حول الجذرين التربيعيين.',
        order_index: 1,
        status: 'published',
      },
      {
        id: 'ps-math6-ch1-l9-min',
        unit_id: 'unit-math6-ch1-l9',
        textbook_id: TEXTBOOK_ID,
        title: 'وزاريات مبرهنة ديموافر ونتيجتها',
        set_type: 'ministerial',
        description: 'تطبيقات وزارية شاملة على الصيغة القطبية والجذور التكعيبية.',
        order_index: 1,
        status: 'published',
      },
    ];

    const psRes = await supabase.from('problem_sets').upsert(problemSetsPayload, { onConflict: 'id' });
    if (psRes.error) return sendSupabaseError(res, psRes.error, 'تعذر تهيئة مجموعات التمارين.', 'seed.problem_sets');

    // 7. Sample Verified Exercises
    const exercisesPayload = [
      {
        id: 'ex-math6-ch1-001',
        problem_set_id: 'ps-math6-ch1-l2-ex',
        unit_id: 'unit-math6-ch1-l2',
        textbook_id: TEXTBOOK_ID,
        exercise_code: 'س1-أ',
        title: 'ضع بالصيغة العادية للعدد المركب',
        statement: 'ضع المقدار التالي بالصيغة العادية للعدد المركب: $(1 + i)^4 - (1 - i)^4$.',
        difficulty: 'medium',
        marks: 10,
        is_ministerial: true,
        source_label: 'تمارين الكتاب (1-1)',
        source_year: 2023,
        source_round: 'د1',
        tags: ['الأعداد المركبة', 'الصيغة العادية', 'قوى القوس'],
        order_index: 1,
        status: 'published',
      },
      {
        id: 'ex-math6-ch1-002',
        problem_set_id: 'ps-math6-ch1-l5-min',
        unit_id: 'unit-math6-ch1-l5',
        textbook_id: TEXTBOOK_ID,
        exercise_code: 'وزاري-1',
        title: 'الجذور التربيعية للعدد المركب',
        statement: 'جد الجذرين التربيعيين للعدد المركب: $c = 8 + 6i$.',
        difficulty: 'medium',
        marks: 10,
        is_ministerial: true,
        source_label: 'وزاري 2022 د1',
        source_year: 2022,
        source_round: 'د1',
        tags: ['الجذور التربيعية', 'الأعداد المركبة'],
        order_index: 1,
        status: 'published',
      },
      {
        id: 'ex-math6-ch1-003',
        problem_set_id: 'ps-math6-ch1-l9-min',
        unit_id: 'unit-math6-ch1-l9',
        textbook_id: TEXTBOOK_ID,
        exercise_code: 'ديموافر-1',
        title: 'تطبيق مباشر على مبرهنة ديموافر',
        statement: 'احسب باستخدام مبرهنة ديموافر: $(1 + i)^{11}$.',
        difficulty: 'hard',
        marks: 10,
        is_ministerial: true,
        source_label: 'وزاري 2023 د2',
        source_year: 2023,
        source_round: 'د2',
        tags: ['ديموافر', 'الصيغة القطبية'],
        order_index: 1,
        status: 'published',
      },
    ];

    const exRes = await supabase.from('exercises').upsert(exercisesPayload, { onConflict: 'id' });
    if (exRes.error) return sendSupabaseError(res, exRes.error, 'تعذر تهيئة التمارين النموذجية.', 'seed.exercises');

    // 8. Verified Step-by-Step Solutions
    const solutionsPayload = [
      {
        id: 'sol-math6-ch1-001-primary',
        exercise_id: 'ex-math6-ch1-001',
        author_label: 'فريق مِعيار العلمي',
        method_title: 'الحل النموذجي بتجزئة الأس إلى مربع مربع',
        steps: [
          {
            step_number: 1,
            title: 'تجزئة الأس الرابع',
            body: 'نكتب كل قوس على صورة مربع مرفوع للتربيع لتسهيل الحساب.',
            math_latex: '[(1+i)^2]^2 - [(1-i)^2]^2',
            why_explanation: 'لأن $(1+i)^2 = 2i$ و $(1-i)^2 = -2i$ وهي متطابقات أساسية سريعة في الوزاري.',
            step_type: 'derivation',
          },
          {
            step_number: 2,
            title: 'تبسيط المربع الداخلي',
            body: 'نفك كل مربع كامل ونعوض $i^2 = -1$.',
            math_latex: '(2i)^2 - (-2i)^2 = 4i^2 - 4i^2',
            why_explanation: 'لاحظ أن $(-2i)^2 = (-2)^2 i^2 = 4i^2$ وليس $-4i^2$.',
            step_type: 'substitution',
          },
          {
            step_number: 3,
            title: 'الوصول إلى الصيغة العادية',
            body: 'نحسب الفرق ونكتب الناتج بصيغة $a + bi$.',
            math_latex: '-4 - (-4) = 0 = 0 + 0i',
            why_explanation: 'طلب السؤال الصيغة العادية لذا نُظهر الجزأين الحقيقي والتخيلي بوضوح.',
            step_type: 'conclusion',
          },
        ],
        final_answer: '$0 + 0i$',
        common_mistake: 'الخطأ الأكثر شيوعاً هو إهمال إشارة السالب عند تربيع $(-2i)$ وكتابتها $-4i^2$ مما يعطي نتيجة خاطئة.',
        is_primary: true,
        is_verified: true,
        status: 'published',
      },
      {
        id: 'sol-math6-ch1-002-primary',
        exercise_id: 'ex-math6-ch1-002',
        author_label: 'فريق مِعيار العلمي',
        method_title: 'الحل النموذجي بفرض $x + yi$',
        steps: [
          {
            step_number: 1,
            title: 'فرض الجذر التربيعي وتربيع الطرفين',
            body: 'نفرض أن الجذر التربيعي هو $x + yi$ حيث $x, y \\in \\mathbb{R}$.',
            math_latex: '(x + yi)^2 = 8 + 6i \\implies (x^2 - y^2) + 2xyi = 8 + 6i',
            why_explanation: 'تساوي عددين مركبين يعني تساوي الجزء الحقيقي مع الحقيقي والتخيلي مع التخيلي.',
            step_type: 'concept',
          },
          {
            step_number: 2,
            title: 'تكوين المعادلتين وحلهما',
            body: 'نحصل على معادلتين ونعوض الثانية في الأولى.',
            math_latex: 'x^2 - y^2 = 8, \\quad 2xy = 6 \\implies y = \\frac{3}{x}',
            why_explanation: 'التعويض يحول النظام إلى معادلة تربيعية في $x^2$ سهلة التحليل.',
            step_type: 'derivation',
          },
          {
            step_number: 3,
            title: 'حل المعادلة واستبعاد السالب',
            body: 'نضرب في $x^2$ ونحلل بالتجربة، ونرفض القيمة السالبة لأن $x \\in \\mathbb{R}$.',
            math_latex: 'x^4 - 8x^2 - 9 = 0 \\implies (x^2 - 9)(x^2 + 1) = 0 \\implies x = \\pm 3',
            why_explanation: 'لأن $x$ عدد حقيقي فإن $x^2 + 1 = 0$ يهمل فوراً.',
            step_type: 'calculation',
          },
          {
            step_number: 4,
            title: 'كتابة الجذرين التربيعيين',
            body: 'نعوض قيم $x$ في $y = 3/x$ لكتابة الجذرين النهائيين.',
            math_latex: 'x = 3 \\Rightarrow y = 1, \\quad x = -3 \\Rightarrow y = -1 \\implies \\pm(3 + i)',
            why_explanation: 'التحقق السريع: $(3+i)^2 = 9 + 6i - 1 = 8 + 6i$.',
            step_type: 'conclusion',
          },
        ],
        final_answer: '$3 + i$ و $-3 - i$',
        common_mistake: 'لا تنسَ أن تذكر كلا الجذرين ($+$ و $-$)، فإهمال أحد الجذرين ينقص درجة الحل الوزاري.',
        is_primary: true,
        is_verified: true,
        status: 'published',
      },
      {
        id: 'sol-math6-ch1-003-primary',
        exercise_id: 'ex-math6-ch1-003',
        author_label: 'فريق مِعيار العلمي',
        method_title: 'الحل النموذجي عبر الصيغة القطبية وديموافر',
        steps: [
          {
            step_number: 1,
            title: 'إيجاد المقياس والسعة الأساسية',
            body: 'نكتب $z = 1 + i$ بالصيغة الديكارتية $(1, 1)$ في الربع الأول.',
            math_latex: 'r = \\sqrt{1^2 + 1^2} = \\sqrt{2}, \\quad \\theta = \\frac{\\pi}{4}',
            why_explanation: 'لأن $\\cos\\theta = \\sin\\theta = \\frac{1}{\\sqrt{2}}$ في الربع الأول.',
            step_type: 'concept',
          },
          {
            step_number: 2,
            title: 'تطبيق مبرهنة ديموافر للأس 11',
            body: 'نرفع المقياس للأس 11 ونضرب الزاوية في 11.',
            math_latex: 'z^{11} = (\\sqrt{2})^{11}\\left(\\cos\\frac{11\\pi}{4} + i\\sin\\frac{11\\pi}{4}\\right)',
            why_explanation: 'تنص مبرهنة ديموافر على أن $(r(\\cos\\theta + i\\sin\\theta))^n = r^n(\\cos n\\theta + i\\sin n\\theta)$.',
            step_type: 'derivation',
          },
          {
            step_number: 3,
            title: 'تبسيط الزاوية للربع الصحيح وإيجاد الناتج',
            body: 'نطرح دورة كاملة $2\\pi = \\frac{8\\pi}{4}$ لنحصل على $\\frac{3\\pi}{4}$ في الربع الثاني.',
            math_latex: 'z^{11} = 32\\sqrt{2}\\left(-\\frac{1}{\\sqrt{2}} + \\frac{1}{\\sqrt{2}}i\\right) = -32 + 32i',
            why_explanation: 'تختصر $\\sqrt{2}$ مع المقام فيبقى العدد الصحيح البسيط.',
            step_type: 'conclusion',
          },
        ],
        final_answer: '$-32 + 32i$',
        common_mistake: 'انتبه لإشارة دالة $\\cos$ في الربع الثاني (سالبة) مقابل $\\sin$ (موجبة) عند حساب $\\frac{3\\pi}{4}$.',
        is_primary: true,
        is_verified: true,
        status: 'published',
      },
    ];

    const solRes = await supabase.from('exercise_solutions').upsert(solutionsPayload, { onConflict: 'id' });
    if (solRes.error) return sendSupabaseError(res, solRes.error, 'تعذر تهيئة الحلول النموذجية.', 'seed.solutions');

    // 9. Study Flashcards
    const flashcardsPayload = [
      {
        id: 'fc-math6-ch1-001',
        unit_id: 'unit-math6-ch1-l2',
        exercise_id: 'ex-math6-ch1-001',
        textbook_id: TEXTBOOK_ID,
        front_prompt: 'ما ناتج المربعين الشهيرين $(1+i)^2$ و $(1-i)^2$؟',
        back_content: 'ناتج الأول موجب تخيلي والثاني سالب تخيلي.',
        back_latex: '(1+i)^2 = 2i, \\quad (1-i)^2 = -2i',
        example: '$(1+i)^4 = (2i)^2 = -4$',
        tags: ['الأعداد المركبة', 'متطابقات سريعة'],
        order_index: 1,
        status: 'published',
      },
      {
        id: 'fc-math6-ch1-002',
        unit_id: 'unit-math6-ch1-l9',
        exercise_id: 'ex-math6-ch1-003',
        textbook_id: TEXTBOOK_ID,
        front_prompt: 'اذكر صيغة مبرهنة ديموافر للأس الصحيح $n$',
        back_content: 'نرفع المقياس إلى الأس $n$ ونضرب الزاوية في $n$.',
        back_latex: '\\big[r(\\cos\\theta + i\\sin\\theta)\\big]^n = r^n(\\cos n\\theta + i\\sin n\\theta)',
        example: '$(\\sqrt{2}\\,\\text{cis}(\\pi/4))^2 = 2\\,\\text{cis}(\\pi/2) = 2i$',
        tags: ['ديموافر', 'الصيغة القطبية'],
        order_index: 1,
        status: 'published',
      },
    ];

    const fcRes = await supabase.from('study_flashcards').upsert(flashcardsPayload, { onConflict: 'id' });
    if (fcRes.error) return sendSupabaseError(res, fcRes.error, 'تعذر تهيئة البطاقات التعليمية.', 'seed.flashcards');

    return res.status(200).json({
      seeded: true,
      stage: stageRes.data,
      grade: gradeRes.data,
      subject: subjectRes.data,
      textbook: textbookRes.data,
      counts: {
        chapters: 1,
        lessons: lessonsPayload.length,
        problem_sets: problemSetsPayload.length,
        exercises: exercisesPayload.length,
        solutions: solutionsPayload.length,
        flashcards: flashcardsPayload.length,
      },
    });
  } catch (err) {
    return sendSupabaseError(res, err, 'تعذر تنفيذ التهيئة الافتراضية للمنهج.', 'seed-default');
  }
});

/**
 * GET /api/curriculum/chapters/:chapterId/study-suite
 * Public / student endpoint returning strictly `status = 'published'` content
 * organized for the 6-tab Quizlet Study Suite.
 */
curriculumRouter.get('/chapters/:chapterId/study-suite', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات Supabase غير مهيأة على الخادم.',
    });
  }

  const chapterId = String(req.params.chapterId || '').trim();
  if (!SAFE_ENTITY_ID_RE.test(chapterId)) {
    return res.status(400).json({ code: 'INVALID_CHAPTER_ID', error: 'معرف الفصل غير صالح.' });
  }

  try {
    const { data: chapterRow, error: chErr } = await supabase
      .from('textbook_units')
      .select('id, textbook_id, unit_code, title, summary, page_start, page_end, status')
      .eq('id', chapterId)
      .eq('status', 'published')
      .maybeSingle();

    if (chErr) return sendSupabaseError(res, chErr, 'تعذر جلب بيانات الفصل.', 'study-suite.chapter');
    if (!chapterRow) {
      return res.status(404).json({
        code: 'CHAPTER_NOT_FOUND',
        error: 'الفصل غير موجود أو لم يتم نشره بعد للطلاب.',
      });
    }

    const { data: allUnitsRaw, error: allUnitsErr } = await supabase
      .from('textbook_units')
      .select('id, parent_unit_id, unit_code, unit_type, title, summary, page_start, page_end, order_index, status')
      .eq('textbook_id', chapterRow.textbook_id)
      .eq('status', 'published')
      .order('order_index', { ascending: true });

    if (allUnitsErr) {
      return sendSupabaseError(res, allUnitsErr, 'تعذر جلب وحدات ودروس الفصل.', 'study-suite.units');
    }

    const allUnits: any[] = allUnitsRaw || [];
    const scopeIds = new Set<string>([chapterRow.id]);
    let added = true;
    while (added) {
      added = false;
      for (const u of allUnits) {
        if (u.parent_unit_id && scopeIds.has(u.parent_unit_id) && !scopeIds.has(u.id)) {
          scopeIds.add(u.id);
          added = true;
        }
      }
    }

    const scopeIdArr = Array.from(scopeIds);
    const unitTitleMap = new Map<string, string>(allUnits.map((u) => [u.id, u.title]));
    const lessons = allUnits
      .filter((u) => scopeIds.has(u.id) && u.id !== chapterRow.id)
      .map((u) => ({
        id: u.id,
        unit_code: u.unit_code || null,
        title: u.title,
        summary: u.summary || null,
        page_start: u.page_start ?? null,
        page_end: u.page_end ?? null,
        order_index: Number(u.order_index) || 0,
      }));

    const [chunksRes, exercisesRes, flashcardsRes, jobsRes] = await Promise.all([
      supabase
        .from('source_chunks')
        .select('id, unit_id, page_number, block_type, title, content_markdown, metadata, status')
        .eq('textbook_id', chapterRow.textbook_id)
        .eq('status', 'published')
        .neq('title', INTERNAL_MEMORY_TITLE)
        .in('unit_id', scopeIdArr)
        .order('page_number', { ascending: true }),
      supabase
        .from('exercises')
        .select('*')
        .eq('textbook_id', chapterRow.textbook_id)
        .eq('status', 'published')
        .in('unit_id', scopeIdArr)
        .order('order_index', { ascending: true }),
      supabase
        .from('study_flashcards')
        .select('*')
        .eq('textbook_id', chapterRow.textbook_id)
        .eq('status', 'published')
        .in('unit_id', scopeIdArr)
        .order('order_index', { ascending: true }),
      supabase
        .from('ingestion_jobs')
        .select('unit_id, summary')
        .eq('textbook_id', chapterRow.textbook_id)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    if (chunksRes.error) {
      return sendSupabaseError(res, chunksRes.error, 'تعذر جلب شروحات وملخصات الفصل.', 'study-suite.chunks');
    }
    if (exercisesRes.error) {
      return sendSupabaseError(res, exercisesRes.error, 'تعذر جلب تمارين وأسئلة الفصل.', 'study-suite.exercises');
    }
    if (flashcardsRes.error) {
      return sendSupabaseError(res, flashcardsRes.error, 'تعذر جلب البطاقات التعليمية للفصل.', 'study-suite.flashcards');
    }
    if (jobsRes.error) {
      console.warn('[study-suite.jobs] optional telegramUrl lookup failed:', jobsRes.error.message);
    }

    const chunksRaw: any[] = chunksRes.data || [];
    const exercisesRaw: any[] = exercisesRes.data || [];
    const flashcardsRaw: any[] = flashcardsRes.data || [];
    const jobsRaw: any[] = jobsRes.data || [];

    const exIds = exercisesRaw.map((e) => e.id);
    const solByEx = new Map<string, QuizletSolutionRecord>();
    if (exIds.length > 0) {
      const { data: sols, error: solsErr } = await supabase
        .from('exercise_solutions')
        .select('*')
        .eq('status', 'published')
        .in('exercise_id', exIds)
        .order('is_primary', { ascending: false });
      if (solsErr) {
        return sendSupabaseError(res, solsErr, 'تعذر جلب الحلول النموذجية للفصل.', 'study-suite.solutions');
      }
      for (const s of sols || []) {
        if (!solByEx.has(s.exercise_id)) {
          solByEx.set(s.exercise_id, {
            id: s.id,
            exercise_id: s.exercise_id,
            author_label: s.author_label || null,
            method_title: s.method_title || 'الحل النموذجي',
            steps: Array.isArray(s.steps) ? s.steps : [],
            final_answer: s.final_answer || null,
            common_mistake: s.common_mistake || null,
            is_primary: Boolean(s.is_primary),
            is_verified: Boolean(s.is_verified),
            verification_status: s.verification_status || null,
            source_page_number: s.source_page_number ?? null,
            status: s.status,
          });
        }
      }
    }

    const parseDiff = (raw: string): SmartDifficulty =>
      raw === 'easy' || raw === 'medium' || raw === 'hard' || raw === 'very_hard' ? raw : 'medium';

    const parseTrack = (tags: string[], isMin: boolean): SmartPurposeTrack => {
      if (tags.includes('track:explanation')) return 'explanation';
      if (tags.includes('track:exam')) return 'exam';
      if (tags.includes('track:homework')) return 'homework';
      return isMin ? 'exam' : 'homework';
    };

    const parseOrigin = (tags: string[], isMin: boolean): SmartQuestionOrigin =>
      isMin || tags.includes('origin:ministerial') ? 'ministerial' : 'textbook';

    const parseLevel = (tags: string[], d: SmartDifficulty): number => {
      for (const t of tags) {
        const m = /^level:([1-4])$/.exec(String(t));
        if (m) return Number(m[1]);
      }
      return d === 'easy' ? 1 : d === 'medium' ? 2 : d === 'hard' ? 3 : 4;
    };

    const exercises: QuizletExerciseItem[] = exercisesRaw.map((e) => {
      const tags = Array.isArray(e.tags) ? e.tags : [];
      const isMin = Boolean(e.is_ministerial);
      const diff = parseDiff(String(e.difficulty || 'medium'));
      return {
        id: e.id,
        problem_set_id: e.problem_set_id,
        unit_id: e.unit_id,
        textbook_id: e.textbook_id,
        lesson_title: unitTitleMap.get(e.unit_id) || chapterRow.title,
        exercise_code: e.exercise_code || null,
        sub_part: e.sub_part || null,
        source_page_number: e.source_page_number ?? null,
        title: e.title || null,
        statement: e.statement,
        difficulty: diff,
        marks: e.marks !== null && e.marks !== undefined ? Number(e.marks) : null,
        is_ministerial: isMin,
        source_label: e.source_label || null,
        source_year: e.source_year ?? null,
        source_round: e.source_round || null,
        tags,
        order_index: Number(e.order_index) || 0,
        status: e.status,
        track: parseTrack(tags, isMin),
        origin: parseOrigin(tags, isMin),
        level: parseLevel(tags, diff),
        solution: solByEx.get(e.id) || null,
      };
    });

    const commonMistakes: QuizletCommonMistakeItem[] = [];
    const regularChunks = [];
    for (const c of chunksRaw) {
      if (isSystemMemoryRow(c)) continue;
      if (c.metadata?.kind === 'common_mistake') {
        commonMistakes.push({
          id: c.id,
          unitId: c.unit_id || chapterRow.id,
          lessonTitle: unitTitleMap.get(c.unit_id) || chapterRow.title,
          title: c.title || 'خطأ شائع',
          mistake: String(c.metadata?.mistake || c.content_markdown || ''),
          howToAvoid: c.metadata?.howToAvoid || undefined,
          exampleLatex: c.metadata?.exampleLatex || undefined,
          pageNumber: c.page_number ?? null,
        });
      } else {
        regularChunks.push({
          id: c.id,
          unit_id: c.unit_id || null,
          lesson_title: unitTitleMap.get(c.unit_id) || chapterRow.title,
          page_number: c.page_number ?? null,
          block_type: c.block_type,
          title: c.title || null,
          content_markdown: c.content_markdown,
          metadata: c.metadata || {},
          status: c.status,
        });
      }
    }

    for (const ex of exercises) {
      if (ex.solution?.common_mistake) {
        commonMistakes.push({
          id: `sol_cm_${ex.id}`,
          unitId: ex.unit_id,
          lessonTitle: ex.lesson_title,
          title: ex.title || ex.exercise_code || 'تنبيه أثناء الحل',
          mistake: ex.solution.common_mistake,
          pageNumber: ex.source_page_number,
          relatedExerciseId: ex.id,
        });
      }
    }

    const flashcards: QuizletFlashcardItem[] = flashcardsRaw.map((f) => ({
      id: f.id,
      unit_id: f.unit_id || null,
      exercise_id: f.exercise_id || null,
      textbook_id: f.textbook_id || null,
      lesson_title: f.unit_id ? unitTitleMap.get(f.unit_id) || chapterRow.title : chapterRow.title,
      front_prompt: f.front_prompt,
      back_content: f.back_content,
      back_latex: f.back_latex || null,
      example: f.example || null,
      tags: Array.isArray(f.tags) ? f.tags : [],
      order_index: Number(f.order_index) || 0,
      status: f.status,
    }));

    const telegramUrl =
      jobsRaw.find(
        (j) => (!j.unit_id || j.unit_id === chapterRow.id) && typeof j.summary?.telegramUrl === 'string'
      )?.summary?.telegramUrl ||
      chunksRaw.find((c) => typeof c.metadata?.telegramUrl === 'string')?.metadata?.telegramUrl ||
      null;

    const payload: QuizletStudyPayload = normalizeQuizletStudyPayload({
      chapter: {
        id: chapterRow.id,
        textbook_id: chapterRow.textbook_id,
        unit_code: chapterRow.unit_code || null,
        title: chapterRow.title,
        summary: chapterRow.summary || null,
        page_start: chapterRow.page_start ?? null,
        page_end: chapterRow.page_end ?? null,
      },
      lessons,
      telegramUrl,
      chunks: regularChunks,
      explanationLadder: exercises.filter((e) => e.track === 'explanation'),
      homeworkBank: exercises.filter((e) => e.track === 'homework'),
      examBank: exercises.filter((e) => e.track === 'exam'),
      ministerialBank: exercises.filter((e) => e.is_ministerial),
      commonMistakes,
      flashcards,
    });

    return res.json(payload);
  } catch (err) {
    return sendSupabaseError(res, err, 'تعذر تحميل جناح الدراسة الذكي للفصل.', 'study-suite');
  }
});
