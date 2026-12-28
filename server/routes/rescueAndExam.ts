import express, { Response } from 'express';
import crypto from 'crypto';
import { Type } from '@google/genai';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import {
  extractGeminiErrorCode,
  extractGeminiErrorStatus,
  generateContentWithAutoDiscovery,
  sanitizeGeminiErrorMessage,
} from '../lib/geminiClient';
import {
  authenticatePlatformUser,
  type PlatformAuthenticatedRequest,
} from '../middleware/platformAuth';
import {
  detectPrerequisiteFromContext,
  getOrGeneratePrerequisiteRescueCard,
  PREREQUISITE_REGISTRY,
} from '../lib/prerequisiteRescueEngine';
import {
  addDaysIso,
  clampPct,
  computeExpectedMinisterialScore,
  diffDaysIso,
  getIraqDateIso,
  nextReviewDateForMastery,
} from '../lib/studyOsEngine';
import { loadStudyOsState, saveStudyOsState } from '../lib/studyOsStore';
import type {
  BranchSubmissionResult,
  CompactExamHistoryItem,
  ExamHistoryResponse,
  MinisterialBranch,
  MinisterialExamMode,
  MinisterialExamPaper,
  MinisterialExamSummary,
  MinisterialQuestion,
  PrerequisiteSkillId,
} from '../../shared/rescueAndExamTypes';
import type { MistakeCategory, PersonalMistakeRecord } from '../../shared/activeThinkingTypes';
import type { StoredStudyOsState } from '../../shared/studyOsTypes';

export const rescueAndExamRouter = express.Router();

// Protect ALL routes with dual-auth verification
rescueAndExamRouter.use(authenticatePlatformUser);

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_BYTES = 2.6 * 1024 * 1024;
const VALID_MISTAKE_CATEGORIES = new Set<MistakeCategory>([
  'sign_error',
  'algebra_error',
  'formula_error',
  'missing_justification',
  'quadrant_angle_error',
  'incomplete_answer',
  'concept_gap',
]);

function normalizeMistakeCat(raw: unknown): MistakeCategory {
  const s = String(raw || '').trim() as MistakeCategory;
  return VALID_MISTAKE_CATEGORIES.has(s) ? s : 'concept_gap';
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

function parseJsonSafe(raw: string): any {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Empty JSON response');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('Malformed JSON response');
  }
}

function ensureStoredState(
  existing: StoredStudyOsState | null,
  textbookId: string,
  todayIso: string
): StoredStudyOsState {
  if (existing) return existing;
  return {
    version: 1,
    profile: {
      textbookId,
      studentTrack: 'regular',
      dailyMinutes: 45,
      examDateIso: addDaysIso(todayIso, 120),
      onboardingCompleted: false,
      diagnosticCompletedAt: null,
      lastActiveDateIso: todayIso,
      streakDays: 1,
    },
    masteryByUnit: {},
    dailyMissionDateIso: null,
    dailyMissionTasks: [],
    mistakeLog: [],
    repairedPrerequisites: [],
    examHistory: [],
    totalPracticeSignals: 0,
    updatedAtIso: new Date().toISOString(),
  };
}

function sendError(res: Response, err: any, fallbackMessage: string, fallbackCode: string) {
  const status =
    Number(err?.status) >= 400 && Number(err?.status) < 600
      ? Number(err.status)
      : extractGeminiErrorStatus(err) || 502;
  const code = String(err?.code || extractGeminiErrorCode(err) || fallbackCode);
  const detail = sanitizeGeminiErrorMessage(err?.detail || err?.message || err);
  return res.status(status).json({
    code,
    error: err?.name === 'GeminiAutoDiscoveryError' ? err.message : fallbackMessage,
    detail,
  });
}

// ============================================================
// A. PREREQUISITE RESCUE BRIDGE (3-Minute Micro-Intervention)
// ============================================================

/**
 * POST /api/student/rescue-exam/rescue/card
 */
rescueAndExamRouter.post('/rescue/card', async (req: PlatformAuthenticatedRequest, res: Response) => {
  try {
    const skillId = req.body?.skillId ? (String(req.body.skillId).trim() as PrerequisiteSkillId) : undefined;
    const exerciseId = req.body?.exerciseId ? String(req.body.exerciseId).trim() : '';
    let statement = String(req.body?.statement || '').trim();
    let lessonTitle = String(req.body?.lessonTitle || '').trim();
    let mistakeText = String(req.body?.mistakeText || '').trim();
    const mistakeCategory = String(req.body?.mistakeCategory || '').trim();

    if (exerciseId && (!statement || !lessonTitle)) {
      const supabase = getSupabaseAdminClient();
      if (supabase) {
        const { data: ex } = await supabase
          .from('exercises')
          .select('statement, unit_id')
          .eq('id', exerciseId)
          .eq('status', 'published')
          .maybeSingle();
        if (ex) {
          if (!statement) statement = String(ex.statement || '');
          if (!lessonTitle && ex.unit_id) {
            const { data: unit } = await supabase
              .from('textbook_units')
              .select('title')
              .eq('id', ex.unit_id)
              .maybeSingle();
            if (unit?.title) lessonTitle = String(unit.title);
          }
        }
      }
    }

    const card = await getOrGeneratePrerequisiteRescueCard({
      skillId,
      mistakeCategory,
      mistakeText,
      statement,
      lessonTitle,
    });
    return res.json(card);
  } catch (err: any) {
    return sendError(res, err, 'تعذر تجهيز جسر الأساسيات حالياً.', 'RESCUE_CARD_FAILED');
  }
});

/**
 * POST /api/student/rescue-exam/rescue/complete
 */
rescueAndExamRouter.post('/rescue/complete', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const skillId = String(req.body?.skillId || '').trim() as PrerequisiteSkillId;
    const skillTitleAr = String(req.body?.skillTitleAr || 'أساس رياضي').trim();
    const unitId = String(req.body?.unitId || '').trim();
    const chapterId = String(req.body?.chapterId || unitId).trim();
    const correctDrills = Number(req.body?.correctDrills || 0);
    const totalDrills = Math.max(1, Number(req.body?.totalDrills || 2));

    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);
    const stored = ensureStoredState(loaded.state, String(req.body?.textbookId || ''), todayIso);

    const repaired = correctDrills >= totalDrills;
    if (repaired) {
      const list = [...(stored.repairedPrerequisites || [])].filter((r) => r.skillId !== skillId);
      list.unshift({
        skillId,
        titleAr: skillTitleAr.slice(0, 60),
        repairedAtIso: todayIso,
      });
      stored.repairedPrerequisites = list.slice(0, 30);
    }

    if (unitId) {
      const prev = stored.masteryByUnit[unitId];
      if (prev) {
        const boost = repaired ? 5 : 2;
        stored.masteryByUnit[unitId] = {
          ...prev,
          masteryPct: clampPct(prev.masteryPct + boost),
          lastPracticedIso: todayIso,
        };
      }
    }

    const saved = await saveStudyOsState(user, stored);
    const unitNodes = Object.values(saved.state.masteryByUnit).map((u) => ({
      id: u.unitId,
      chapterId: u.chapterId,
      chapterTitle: u.title,
      title: u.title,
      orderIndex: 1,
      chapterOrderIndex: 1,
      exerciseCount: 1,
      ministerialCount: u.ministerialWeight >= 3 ? 1 : 0,
      flashcardCount: 0,
      chunkCount: 0,
      ministerialWeight: u.ministerialWeight,
    }));
    const updatedExpectedScore = computeExpectedMinisterialScore(
      saved.state.profile.textbookId,
      unitNodes,
      saved.state.masteryByUnit
    ).scoreBreakdown.expectedScore;

    return res.json({
      repaired,
      repairedCount: (saved.state.repairedPrerequisites || []).length,
      updatedExpectedScore,
    });
  } catch (err: any) {
    return sendError(res, err, 'تعذر حفظ إتمام جسر الأساسيات.', 'RESCUE_COMPLETE_FAILED');
  }
});

// ============================================================
// B. AUTHENTIC IRAQI MINISTERIAL EXAM SIMULATOR
// ============================================================

async function generateAiIsomorphicBranches(
  neededCount: number,
  seedTopics: Array<{ unitId: string; chapterId: string; chapterTitle: string; lessonTitle: string; sampleStatement: string }>,
  existingLabels: string[]
): Promise<Omit<MinisterialBranch, 'branchId' | 'branchLetter'>[]> {
  if (neededCount <= 0 || seedTopics.length === 0) return [];

  const chosenTopics = Array.from({ length: neededCount }, (_, i) => seedTopics[i % seedTopics.length]);

  const { response } = await generateContentWithAutoDiscovery(
    () => ({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `أنت عضو لجنة وضع أسئلة وزارية لمادة الرياضيات (السادس العلمي العراقي).
ولّد ${neededCount} أفرع امتحانية متميزة (10 درجات لكل فرع) مشتقة من مواضيع المنهج المنشورة أدناه لاكمال الورقة الوزارية.
شروط صارمة:
- نوّع الصعوبة والأفكار ولا تكرر الأمثلة الموجودة.
- اكتب صيغة LaTeX سليمة داخل $...$ في statement و math_latex منفصل للخطوات.
- تحقّق من صحة الحسابات والجواب النهائي بالتعويض.

المواضيع المرجعية لكل فرع:
${JSON.stringify(chosenTopics.map((t, idx) => ({ idx, chapterTitle: t.chapterTitle, lessonTitle: t.lessonTitle, sample: t.sampleStatement.slice(0, 180) })))}
تجنب تكرار: ${existingLabels.slice(0, 8).join(' | ')}`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            branches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  idx: { type: Type.INTEGER },
                  statement: { type: Type.STRING },
                  difficulty: { type: Type.STRING },
                  steps: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        step_number: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        body: { type: Type.STRING },
                        math_latex: { type: Type.STRING },
                      },
                      required: ['step_number', 'title', 'body', 'math_latex'],
                    },
                  },
                  final_answer: { type: Type.STRING },
                  common_mistake: { type: Type.STRING },
                },
                required: ['idx', 'statement', 'steps', 'final_answer'],
              },
            },
          },
          required: ['branches'],
        },
      },
    }),
    { contextLabel: 'MinisterialExamFill', timeoutMs: 45000 }
  );

  const parsed = parseJsonSafe(String(response?.text || '{}'));
  if (!Array.isArray(parsed?.branches)) return [];

  return parsed.branches.slice(0, neededCount).map((b: any, i: number) => {
    const topic = chosenTopics[Number(b?.idx)] || chosenTopics[i % chosenTopics.length];
    const rawDiff = String(b?.difficulty || 'medium');
    const difficulty =
      rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard' || rawDiff === 'very_hard'
        ? rawDiff
        : 'medium';
    return {
      maxMarks: 10 as const,
      sourceOrigin: 'ai_isomorphic_variant' as const,
      exerciseId: null,
      unitId: topic.unitId,
      chapterId: topic.chapterId,
      chapterTitle: topic.chapterTitle,
      lessonTitle: topic.lessonTitle,
      difficulty,
      sourceLabel: 'توليد محاكي مشتق من المنهج',
      statement: String(b?.statement || '').trim(),
      referenceSteps: Array.isArray(b?.steps)
        ? b.steps.map((s: any, si: number) => ({
            step_number: Number(s?.step_number) || si + 1,
            title: String(s?.title || `خطوة ${si + 1}`).trim(),
            body: String(s?.body || '').trim(),
            math_latex: String(s?.math_latex || '').trim(),
          }))
        : [],
      referenceFinalAnswer: String(b?.final_answer || '').trim(),
      commonMistake: b?.common_mistake ? String(b.common_mistake).trim() : null,
    };
  });
}

/**
 * POST /api/student/rescue-exam/exam/generate
 */
rescueAndExamRouter.post('/exam/generate', async (req: PlatformAuthenticatedRequest, res: Response) => {
  try {
    const textbookId = String(req.body?.textbookId || '').trim();
    const mode = (String(req.body?.mode || 'full_100') as MinisterialExamMode);
    const chapterUnitId = req.body?.chapterUnitId ? String(req.body.chapterUnitId).trim() : null;
    const allowAiFillRemaining = req.body?.allowAiFillRemaining !== false;

    if (!textbookId) {
      return res.status(400).json({ code: 'INVALID_TEXTBOOK', error: 'يرجى اختيار الكتاب المنهجي أولاً.' });
    }
    if (mode !== 'full_100' && mode !== 'half_50' && mode !== 'chapter_50') {
      return res.status(400).json({ code: 'INVALID_MODE', error: 'نوع الامتحان غير صالح.' });
    }

    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'قاعدة البيانات غير مهيأة.' });
    }

    const { data: book } = await supabase
      .from('textbooks')
      .select('id, title, status')
      .eq('id', textbookId)
      .maybeSingle();
    if (!book) {
      return res.status(404).json({ code: 'TEXTBOOK_NOT_FOUND', error: 'الكتاب المنهجي غير موجود.' });
    }

    const [unitsRes, exRes] = await Promise.all([
      supabase
        .from('textbook_units')
        .select('id, parent_unit_id, title, order_index, status')
        .eq('textbook_id', textbookId)
        .eq('status', 'published')
        .order('order_index', { ascending: true }),
      supabase
        .from('exercises')
        .select('id, unit_id, statement, difficulty, is_ministerial, source_label, source_year, source_round, order_index, status')
        .eq('textbook_id', textbookId)
        .eq('status', 'published'),
    ]);

    const units = (unitsRes.data || []) as any[];
    const unitById = new Map<string, any>();
    for (const u of units) unitById.set(String(u.id), u);

    const resolveChapter = (uid: string) => {
      let cur = unitById.get(uid);
      const seen = new Set<string>();
      while (cur && cur.parent_unit_id && unitById.has(String(cur.parent_unit_id)) && !seen.has(String(cur.id))) {
        seen.add(String(cur.id));
        cur = unitById.get(String(cur.parent_unit_id));
      }
      return {
        chapterId: String(cur?.id || uid),
        chapterTitle: String(cur?.title || 'فصل دراسي'),
      };
    };

    let rawExercises = (exRes.data || []) as any[];
    if (mode === 'chapter_50' && chapterUnitId) {
      rawExercises = rawExercises.filter((e) => {
        const ch = resolveChapter(String(e.unit_id));
        return ch.chapterId === chapterUnitId || String(e.unit_id) === chapterUnitId;
      });
    }

    if (rawExercises.length === 0) {
      return res.status(400).json({
        code: 'NO_PUBLISHED_EXERCISES',
        error:
          mode === 'chapter_50'
            ? 'لا توجد تمارين منشورة في هذا الفصل لبناء امتحان منه.'
            : 'لا توجد تمارين منشورة في هذا الكتاب لبناء ورقة وزارية بعد.',
      });
    }

    const exIds = rawExercises.map((e) => String(e.id));
    const { data: solRows } = await supabase
      .from('exercise_solutions')
      .select('exercise_id, steps, final_answer, common_mistake, is_primary, upvotes, status')
      .in('exercise_id', exIds)
      .eq('status', 'published');

    const solByEx = new Map<string, any>();
    for (const s of (solRows || []) as any[]) {
      const id = String(s.exercise_id);
      const cur = solByEx.get(id);
      if (
        !cur ||
        (s.is_primary && !cur.is_primary) ||
        (s.is_primary === cur.is_primary && (s.upvotes || 0) > (cur.upvotes || 0))
      ) {
        solByEx.set(id, s);
      }
    }

    // Prioritize ministerial exercises with verified solutions first, then shuffle gently
    const prioritized = [...rawExercises].sort((a, b) => {
      const aSol = solByEx.has(String(a.id)) ? 1 : 0;
      const bSol = solByEx.has(String(b.id)) ? 1 : 0;
      const aMin = a.is_ministerial ? 1 : 0;
      const bMin = b.is_ministerial ? 1 : 0;
      return bSol - aSol || bMin - aMin || Math.random() - 0.5;
    });

    // Blueprint matching exact Iraqi Ministerial rules:
    // full_100: 6 questions (Q1..Q5 = 2 branches each [20 marks], Q6 = 3 branches [internal skip, 20 marks]), skip 1 full question => 100 marks
    // half_50 / chapter_50: Q1 = 2 branches [20 marks], Q2 = 2 branches [20 marks], Q3 = 2 branches [internal skip, pick 1 = 10 marks] => 50 marks
    const blueprints =
      mode === 'full_100'
        ? [
            { qNum: 1, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 2, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 3, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 4, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 5, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 6, maxMarks: 20 as const, req: 2 as const, count: 3, internalSkip: true },
          ]
        : [
            { qNum: 1, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 2, maxMarks: 20 as const, req: 2 as const, count: 2, internalSkip: false },
            { qNum: 3, maxMarks: 10 as const, req: 1 as const, count: 2, internalSkip: true },
          ];

    const totalNeededBranches = blueprints.reduce((s, b) => s + b.count, 0);
    const pool: Omit<MinisterialBranch, 'branchId' | 'branchLetter'>[] = prioritized
      .slice(0, totalNeededBranches)
      .map((e) => {
        const uid = String(e.unit_id);
        const unit = unitById.get(uid);
        const ch = resolveChapter(uid);
        const sol = solByEx.get(String(e.id));
        const diff =
          e.difficulty === 'easy' ||
          e.difficulty === 'medium' ||
          e.difficulty === 'hard' ||
          e.difficulty === 'very_hard'
            ? e.difficulty
            : 'medium';
        return {
          maxMarks: 10,
          sourceOrigin: 'published_bank',
          exerciseId: String(e.id),
          unitId: uid,
          chapterId: ch.chapterId,
          chapterTitle: ch.chapterTitle,
          lessonTitle: String(unit?.title || ch.chapterTitle),
          difficulty: diff,
          sourceLabel:
            e.is_ministerial
              ? `وزاري ${e.source_year || ''} ${e.source_round || ''}`.trim()
              : String(e.source_label || 'بنك المنهج المنشور'),
          statement: String(e.statement || ''),
          referenceSteps: Array.isArray(sol?.steps) ? sol.steps : [],
          referenceFinalAnswer: String(sol?.final_answer || ''),
          commonMistake: sol?.common_mistake ? String(sol.common_mistake) : null,
        };
      });

    let publishedCoverageNoticeAr: string | null = null;
    const missing = totalNeededBranches - pool.length;
    if (missing > 0) {
      if (allowAiFillRemaining) {
        try {
          const seedTopics = pool.map((p) => ({
            unitId: p.unitId,
            chapterId: p.chapterId,
            chapterTitle: p.chapterTitle,
            lessonTitle: p.lessonTitle,
            sampleStatement: p.statement,
          }));
          const aiBranches = await generateAiIsomorphicBranches(
            missing,
            seedTopics,
            pool.map((p) => p.statement.slice(0, 50))
          );
          pool.push(...aiBranches);
          if (aiBranches.length > 0) {
            publishedCoverageNoticeAr = `تضم الورقة ${pool.length - aiBranches.length} فرعاً من الأسئلة المنشورة الفعلية + ${aiBranches.length} فرعاً محاكياً مشتقاً من المنهج لإكمال الهيكل الوزاري.`;
          }
        } catch {
          publishedCoverageNoticeAr = `تضم الورقة جميع الأسئلة المنشورة المتاحة (${pool.length} من أصل ${totalNeededBranches} فرعاً) — تعذر توليد الأفرع التكميلية حالياً.`;
        }
      } else {
        publishedCoverageNoticeAr = `تضم الورقة جميع الأسئلة المنشورة المتاحة فقط (${pool.length} من أصل ${totalNeededBranches} فرعاً).`;
      }
    }

    const letters: Array<'أ' | 'ب' | 'ج'> = ['أ', 'ب', 'ج'];
    let cursor = 0;
    const questions: MinisterialQuestion[] = [];

    for (const bp of blueprints) {
      const branches: MinisterialBranch[] = [];
      for (let i = 0; i < bp.count; i++) {
        if (cursor >= pool.length) break;
        const item = pool[cursor++];
        branches.push({
          ...item,
          branchId: `q${bp.qNum}-${letters[i]}`,
          branchLetter: letters[i],
        });
      }
      if (branches.length === 0) continue;
      questions.push({
        questionNumber: bp.qNum,
        questionLabelAr: bp.internalSkip
          ? bp.req === 2
            ? `السؤال ${bp.qNum} (أجب عن فرعين فقط — ترك ضمني)`
            : `السؤال ${bp.qNum} (أجب عن فرع واحد فقط — ترك ضمني)`
          : `السؤال ${bp.qNum} (أجب عن فرعين)`,
        maxMarks: bp.maxMarks,
        requiredBranchesCount: Math.min(bp.req, branches.length) as 1 | 2,
        hasInternalSkip: bp.internalSkip && branches.length > bp.req,
        branches,
      });
    }

    const paper: MinisterialExamPaper = {
      examId: `mex-${crypto.randomBytes(5).toString('hex')}`,
      textbookId,
      textbookTitle: String(book.title || 'الرياضيات'),
      mode,
      titleAr:
        mode === 'full_100'
          ? 'محاكي الورقة الوزارية الكاملة (100 درجة)'
          : mode === 'chapter_50'
          ? 'امتحان وزاري لفصل محدد (50 درجة)'
          : 'امتحان نصف وزاري (50 درجة)',
      durationMinutes: mode === 'full_100' ? 180 : mode === 'half_50' ? 75 : 60,
      totalMaxMarks: mode === 'full_100' ? 100 : 50,
      requiredQuestionsCount: mode === 'full_100' ? 5 : questions.length,
      allowFullQuestionSkip: mode === 'full_100' && questions.length >= 6,
      instructionsAr:
        mode === 'full_100'
          ? [
              'الإجابة عن خمسة أسئلة فقط، لكل سؤال 20 درجة (المجموع: 100 درجة).',
              'يحق لك ترك سؤال واحد كاملاً باستخدام زر «تحديد هذا السؤال كـ (سؤال ترك)».',
              'في السؤال السادس يوجد ترك ضمني (أجب عن فرعين من أصل ثلاثة).',
            ]
          : [
              'الإجابة عن السؤال الأول والثاني (20 درجة لكل منهما) وفرع واحد من السؤال الثالث (10 درجات).',
              'المجموع النهائي: 50 درجة.',
            ],
      publishedCoverageNoticeAr,
      questions,
      createdAtIso: new Date().toISOString(),
    };

    return res.json(paper);
  } catch (err: any) {
    return sendError(res, err, 'تعذر توليد ورقة الامتحان الوزاري حالياً.', 'EXAM_GENERATE_FAILED');
  }
});

/**
 * POST /api/student/rescue-exam/exam/grade-branch
 * Zero-storage Vision rubric grading for a single exam branch (out of 10).
 */
rescueAndExamRouter.post('/exam/grade-branch', async (req: PlatformAuthenticatedRequest, res: Response) => {
  try {
    const branchId = String(req.body?.branchId || '').trim();
    const statement = String(req.body?.statement || '').trim();
    const referenceFinalAnswer = String(req.body?.referenceFinalAnswer || '').trim();
    const referenceSteps = Array.isArray(req.body?.referenceSteps) ? req.body.referenceSteps : [];
    const mimeType = String(req.body?.mimeType || '').trim().toLowerCase();
    const rawBase64 = String(req.body?.imageBase64 || '').trim();

    if (!branchId || !statement) {
      return res.status(400).json({ code: 'INVALID_BRANCH', error: 'بيانات الفرع الامتحاني غير مكتملة.' });
    }
    if (!ALLOWED_IMAGE_MIMES.has(mimeType) || !rawBase64) {
      return res.status(400).json({ code: 'INVALID_IMAGE', error: 'يرجى إرسال صورة صالحة بصيغة JPEG أو PNG أو WEBP.' });
    }

    const base64Clean = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
    if (estimateBase64Bytes(base64Clean) > MAX_BASE64_BYTES) {
      return res.status(413).json({ code: 'IMAGE_TOO_LARGE', error: 'حجم الصورة يتجاوز الحد المسموح (2.6 MB).' });
    }

    const { response } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `أنت مصحح في لجنة الرياضيات الوزارية العراقية.
صحّح صورة حل الطالب لهذا الفرع من 10 درجات بدقة وأمانة كاملة.
إذا كانت الصورة غير مقروءة/ضبابية/فارغة، أعد unreadable=true و awardedMarks=0 بدون أي تخمين.
اقبل أي طريقة حل رياضية صحيحة.

الفرع: ${statement}
الخطوات المرجعية: ${JSON.stringify(referenceSteps.slice(0, 6))}
الجواب النهائي المعتمد: ${referenceFinalAnswer || 'انظر الخطوات'}`,
              },
              { inlineData: { mimeType, data: base64Clean } },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              unreadable: { type: Type.BOOLEAN },
              transcribedStudentWorkLatex: { type: Type.STRING },
              awardedMarks: { type: Type.NUMBER },
              rubricNotesAr: { type: Type.ARRAY, items: { type: Type.STRING } },
              firstErrorStepAr: { type: Type.STRING },
              extractedMistakes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    titleAr: { type: Type.STRING },
                    whatWentWrongAr: { type: Type.STRING },
                    howToAvoidAr: { type: Type.STRING },
                  },
                  required: ['category', 'titleAr', 'whatWentWrongAr', 'howToAvoidAr'],
                },
              },
            },
            required: ['unreadable', 'transcribedStudentWorkLatex', 'awardedMarks', 'rubricNotesAr'],
          },
        },
      }),
      { contextLabel: 'MinisterialBranchGrader', timeoutMs: 50000 }
    );

    const parsed = parseJsonSafe(String(response?.text || '{}'));
    if (parsed?.unreadable) {
      return res.status(422).json({
        code: 'IMAGE_UNREADABLE',
        error: 'الصورة غير واضحة بما يكفي للتصحيح — يرجى إعادة التصوير بإضاءة جيدة وزاوية مباشرة.',
      });
    }

    const awardedMarks = Math.max(0, Math.min(10, Number(Number(parsed?.awardedMarks || 0).toFixed(1))));
    const result: BranchSubmissionResult = {
      branchId,
      gradingMethod: 'paper_photo',
      awardedMarks,
      maxMarks: 10,
      rubricNotesAr: Array.isArray(parsed?.rubricNotesAr)
        ? parsed.rubricNotesAr.map(String).filter(Boolean).slice(0, 6)
        : [],
      firstErrorStepAr: parsed?.firstErrorStepAr ? String(parsed.firstErrorStepAr).trim() : null,
      transcribedStudentWorkLatex: String(parsed?.transcribedStudentWorkLatex || '').trim(),
      extractedMistakes: Array.isArray(parsed?.extractedMistakes)
        ? parsed.extractedMistakes.slice(0, 3).map((m: any) => ({
            category: normalizeMistakeCat(m?.category),
            titleAr: String(m?.titleAr || '').slice(0, 65),
            whatWentWrongAr: String(m?.whatWentWrongAr || '').slice(0, 120),
            howToAvoidAr: String(m?.howToAvoidAr || '').slice(0, 120),
          }))
        : [],
    };

    return res.json(result);
  } catch (err: any) {
    return sendError(res, err, 'تعذر تصحيح صورة الفرع حالياً.', 'BRANCH_GRADE_FAILED');
  }
});

/**
 * POST /api/student/rescue-exam/exam/submit
 * Stateless Vercel-resilient grading enforcing authentic Iraqi skip rules.
 */
rescueAndExamRouter.post('/exam/submit', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const examId = String(req.body?.examId || '').trim();
    const textbookId = String(req.body?.textbookId || '').trim();
    const mode = String(req.body?.mode || 'full_100') as MinisterialExamMode;
    const elapsedMinutes = Math.max(1, Math.round(Number(req.body?.elapsedMinutes || 1)));
    let skippedQuestionNumber: number | null =
      req.body?.skippedQuestionNumber !== null && req.body?.skippedQuestionNumber !== undefined
        ? Number(req.body.skippedQuestionNumber)
        : null;
    const skippedBranchIds = new Set<string>(
      Array.isArray(req.body?.skippedBranchIds) ? req.body.skippedBranchIds.map(String) : []
    );
    const branchResults = Array.isArray(req.body?.branchResults) ? req.body.branchResults : [];
    const totalQuestionsInPaper = Number(req.body?.totalQuestionsInPaper || (mode === 'full_100' ? 6 : 3));

    if (!examId) {
      return res.status(400).json({ code: 'INVALID_EXAM_ID', error: 'معرّف الامتحان مطلوب.' });
    }

    let autoDroppedNoticeAr: string | null = null;
    if (mode === 'full_100' && totalQuestionsInPaper >= 6 && skippedQuestionNumber === null) {
      // Authentic Iraqi Ministerial Committee rule: drop Q6 automatically if student leaves none marked as skipped
      skippedQuestionNumber = 6;
      autoDroppedNoticeAr =
        'حسب تعليمات اللجنة الوزارية، تم احتساب السؤال السادس كـ (سؤال ترك) لعدم تحديد سؤال ترك قبل التسليم.';
    }

    // Group active (non-skipped) branch results by question number
    const byQ = new Map<number, any[]>();
    for (const br of branchResults) {
      const qNum = Number(br?.questionNumber || 1);
      if (skippedQuestionNumber !== null && qNum === skippedQuestionNumber) continue;
      if (skippedBranchIds.has(String(br?.branchId || ''))) continue;
      const list = byQ.get(qNum) || [];
      list.push(br);
      byQ.set(qNum, list);
    }

    let totalScore = 0;
    const maxMarks = mode === 'full_100' ? 100 : 50;
    const perChapterMap = new Map<string, { chapterTitle: string; earned: number; max: number }>();
    const perUnitMap = new Map<string, { chapterId: string; title: string; earned: number; max: number }>();
    const skillCounts = new Map<PrerequisiteSkillId, number>();
    const allExtractedMistakes: Array<{
      unitId: string;
      chapterId: string;
      lessonTitle: string;
      exerciseId: string | null;
      category: MistakeCategory;
      titleAr: string;
      whatWentWrongAr: string;
      howToAvoidAr: string;
    }> = [];

    for (const [qNum, list] of byQ.entries()) {
      const reqCount = mode !== 'full_100' && qNum === 3 ? 1 : 2;
      const counted = list.slice(0, reqCount);
      for (const br of counted) {
        const earned = Math.max(0, Math.min(10, Number(br?.awardedMarks || 0)));
        totalScore += earned;

        const chId = String(br?.chapterId || 'unknown');
        const chTitle = String(br?.chapterTitle || 'فصل دراسي');
        const ch = perChapterMap.get(chId) || { chapterTitle: chTitle, earned: 0, max: 0 };
        ch.earned += earned;
        ch.max += 10;
        perChapterMap.set(chId, ch);

        const uId = String(br?.unitId || chId);
        const uTitle = String(br?.lessonTitle || chTitle);
        const un = perUnitMap.get(uId) || { chapterId: chId, title: uTitle, earned: 0, max: 0 };
        un.earned += earned;
        un.max += 10;
        perUnitMap.set(uId, un);

        if (earned < 8) {
          const detected = detectPrerequisiteFromContext({
            mistakeText: br?.firstErrorStepAr || (br?.rubricNotesAr || []).join(' '),
            lessonTitle: uTitle,
          });
          skillCounts.set(detected, (skillCounts.get(detected) || 0) + 1);
        }

        if (Array.isArray(br?.extractedMistakes)) {
          for (const em of br.extractedMistakes.slice(0, 2)) {
            allExtractedMistakes.push({
              unitId: uId,
              chapterId: chId,
              lessonTitle: uTitle,
              exerciseId: br?.exerciseId || null,
              category: normalizeMistakeCat(em?.category),
              titleAr: String(em?.titleAr || 'خطأ في المحاكي الوزاري').slice(0, 65),
              whatWentWrongAr: String(em?.whatWentWrongAr || '').slice(0, 120),
              howToAvoidAr: String(em?.howToAvoidAr || '').slice(0, 120),
            });
          }
        }
      }
    }

    totalScore = Number(Math.min(maxMarks, totalScore).toFixed(1));
    const percentage = clampPct((totalScore / maxMarks) * 100);
    const verdictAr: MinisterialExamSummary['verdictAr'] =
      percentage >= 90
        ? 'امتياز وزاري'
        : percentage >= 75
        ? 'جيد جداً'
        : percentage >= 50
        ? 'ناجح'
        : 'يحتاج إنقاذ';

    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);
    const stored = ensureStoredState(loaded.state, textbookId, todayIso);

    // Update mistakeLog (deduplicated, capped at 50)
    const mistakeLog: PersonalMistakeRecord[] = [...(stored.mistakeLog || [])];
    let loggedMistakesCount = 0;
    for (const inc of allExtractedMistakes) {
      const idx = mistakeLog.findIndex((m) => m.unitId === inc.unitId && m.category === inc.category);
      if (idx >= 0) {
        mistakeLog[idx].occurrences += 1;
        mistakeLog[idx].status = 'active';
        mistakeLog[idx].consecutiveCorrect = 0;
        mistakeLog[idx].lastSeenIso = todayIso;
        mistakeLog[idx].nextRetestIso = addDaysIso(todayIso, 1);
      } else {
        mistakeLog.unshift({
          id: `mst-${crypto.randomBytes(4).toString('hex')}`,
          unitId: inc.unitId,
          chapterId: inc.chapterId,
          lessonTitle: inc.lessonTitle.slice(0, 50),
          exerciseId: inc.exerciseId,
          category: inc.category,
          titleAr: inc.titleAr,
          whatWentWrongAr: inc.whatWentWrongAr,
          howToAvoidAr: inc.howToAvoidAr,
          occurrences: 1,
          status: 'active',
          consecutiveCorrect: 0,
          lastSeenIso: todayIso,
          nextRetestIso: addDaysIso(todayIso, 1),
        });
      }
      loggedMistakesCount += 1;
    }
    stored.mistakeLog = mistakeLog.slice(0, 50);

    // Update UnitMasteryRecord per tested unit
    for (const [uId, agg] of perUnitMap.entries()) {
      const unitPct = clampPct((agg.earned / agg.max) * 100);
      const prev = stored.masteryByUnit[uId];
      const nextMastery = prev ? clampPct(prev.masteryPct * 0.55 + unitPct * 0.45) : unitPct;
      stored.masteryByUnit[uId] = {
        unitId: uId,
        chapterId: agg.chapterId,
        title: (prev?.title || agg.title).slice(0, 60),
        masteryPct: nextMastery,
        attempts: (prev?.attempts || 0) + Math.round(agg.max / 10),
        correct: (prev?.correct || 0) + (unitPct >= 65 ? 1 : 0),
        lastPracticedIso: todayIso,
        nextReviewIso: nextReviewDateForMastery(nextMastery, todayIso),
        ministerialWeight: Math.max(prev?.ministerialWeight || 1, 3),
      };
    }

    // Append compact examHistory (capped at 12)
    const historyItem: CompactExamHistoryItem = {
      examId,
      dateIso: todayIso,
      mode,
      totalScore,
      maxMarks,
      percentage,
      verdictAr,
      elapsedMinutes,
    };
    stored.examHistory = [historyItem, ...(stored.examHistory || [])].slice(0, 12);

    const prevActive = stored.profile.lastActiveDateIso;
    if (prevActive !== todayIso) {
      const gap = prevActive ? diffDaysIso(prevActive, todayIso) : 1;
      stored.profile.streakDays = gap === 1 ? (stored.profile.streakDays || 0) + 1 : 1;
      stored.profile.lastActiveDateIso = todayIso;
    }

    const saved = await saveStudyOsState(user, stored);
    const unitNodes = Object.values(saved.state.masteryByUnit).map((u) => ({
      id: u.unitId,
      chapterId: u.chapterId,
      chapterTitle: u.title,
      title: u.title,
      orderIndex: 1,
      chapterOrderIndex: 1,
      exerciseCount: 1,
      ministerialCount: u.ministerialWeight >= 3 ? 1 : 0,
      flashcardCount: 0,
      chunkCount: 0,
      ministerialWeight: u.ministerialWeight,
    }));
    const updatedExpectedScore = computeExpectedMinisterialScore(
      saved.state.profile.textbookId,
      unitNodes,
      saved.state.masteryByUnit
    ).scoreBreakdown.expectedScore;

    const recommendedRescueSkills = Array.from(skillCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([skillId]) => ({
        skillId,
        titleAr:
          skillId !== 'custom_ai' && skillId in PREREQUISITE_REGISTRY
            ? PREREQUISITE_REGISTRY[skillId].titleAr
            : 'الإشارات والأسس',
      }));

    const summary: MinisterialExamSummary = {
      examId,
      dateIso: todayIso,
      mode,
      totalScore,
      maxMarks,
      percentage,
      verdictAr,
      skippedQuestionNumber,
      autoDroppedNoticeAr,
      elapsedMinutes,
      perChapterBreakdown: Array.from(perChapterMap.entries()).map(([chapterId, c]) => ({
        chapterId,
        chapterTitle: c.chapterTitle,
        earned: Number(c.earned.toFixed(1)),
        max: c.max,
        pct: c.max > 0 ? clampPct((c.earned / c.max) * 100) : 0,
      })),
      loggedMistakesCount,
      recommendedRescueSkills,
      updatedExpectedScore,
    };

    return res.json(summary);
  } catch (err: any) {
    return sendError(res, err, 'تعذر تصحيح وتسليم الدفتر الامتحاني.', 'EXAM_SUBMIT_FAILED');
  }
});

/**
 * GET /api/student/rescue-exam/exam/history
 */
rescueAndExamRouter.get('/exam/history', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const loaded = await loadStudyOsState(user);
    const history = loaded.state?.examHistory || [];
    const repaired = loaded.state?.repairedPrerequisites || [];
    const bestScorePct =
      history.length > 0 ? Math.max(...history.map((h) => h.percentage)) : 0;
    const avgScorePct =
      history.length > 0
        ? Math.round(history.reduce((s, h) => s + h.percentage, 0) / history.length)
        : 0;

    const payload: ExamHistoryResponse = {
      history,
      bestScorePct,
      avgScorePct,
      completedExamsCount: history.length,
      repairedPrerequisitesCount: repaired.length,
      repairedPrerequisites: repaired,
    };
    return res.json(payload);
  } catch (err: any) {
    return sendError(res, err, 'تعذر تحميل سجل الامتحانات الوزارية.', 'EXAM_HISTORY_FAILED');
  }
});
