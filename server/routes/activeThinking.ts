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
  addDaysIso,
  clampPct,
  computeExpectedMinisterialScore,
  diffDaysIso,
  getIraqDateIso,
  nextReviewDateForMastery,
} from '../lib/studyOsEngine';
import { loadStudyOsState, saveStudyOsState } from '../lib/studyOsStore';
import {
  MISTAKE_CATEGORY_LABELS_AR,
  type MistakeCategory,
  type MistakeJournalSummary,
  type MistakeRetestPackResponse,
  type MistakeRetestQuestion,
  type MistakeRetestSubmitResponse,
  type MistakesListResponse,
  type PaperGradeResponse,
  type PaperRubricCriterion,
  type PersonalMistakeRecord,
  type StartCueResponse,
  type TwinExercisePayload,
} from '../../shared/activeThinkingTypes';
import type { StoredStudyOsState } from '../../shared/studyOsTypes';

export const activeThinkingRouter = express.Router();

// Protect ALL routes with dual-auth verification
activeThinkingRouter.use(authenticatePlatformUser);

const VALID_MISTAKE_CATEGORIES = new Set<MistakeCategory>([
  'sign_error',
  'algebra_error',
  'formula_error',
  'missing_justification',
  'quadrant_angle_error',
  'incomplete_answer',
  'concept_gap',
]);

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_BYTES = 2.6 * 1024 * 1024;
const MAX_MISTAKES = 50;

// Bounded in-memory cache for Start Cues (instant repeat clicks, zero token waste)
const startCueCache = new Map<string, StartCueResponse>();
function setStartCueCache(key: string, value: StartCueResponse) {
  startCueCache.set(key, value);
  if (startCueCache.size > 300) {
    const oldest = startCueCache.keys().next().value;
    if (oldest) startCueCache.delete(oldest);
  }
}

function normalizeCategory(raw: unknown): MistakeCategory {
  const s = String(raw || '').trim() as MistakeCategory;
  return VALID_MISTAKE_CATEGORIES.has(s) ? s : 'concept_gap';
}

function sendAiError(res: Response, err: any, fallbackMessage: string, fallbackCode: string) {
  const status =
    Number(err?.status) >= 400 && Number(err?.status) < 600
      ? Number(err.status)
      : extractGeminiErrorStatus(err) || 502;
  const code = String(err?.code || extractGeminiErrorCode(err) || fallbackCode);
  const detail = sanitizeGeminiErrorMessage(err?.detail || err?.message || err);
  return res.status(status).json({
    ok: false,
    code,
    error: err?.name === 'GeminiAutoDiscoveryError' ? err.message : fallbackMessage,
    detail,
    ...(Array.isArray(err?.attemptedModels) ? { attemptedModels: err.attemptedModels } : {}),
  });
}

export function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

export function validatePaperImageInput(input: {
  mimeType?: unknown;
  imageBase64?: unknown;
}):
  | { ok: true; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; base64Clean: string; byteSize: number }
  | { ok: false; status: number; code: string; error: string } {
  const mimeType = String(input.mimeType || '').trim().toLowerCase();
  const rawBase64 = String(input.imageBase64 || '').trim();

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_IMAGE_MIME',
      error: 'صيغة الصورة غير مدعومة. يرجى إرسال صورة JPEG أو PNG أو WEBP.',
    };
  }
  if (!rawBase64) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_IMAGE',
      error: 'لم تصل صورة الحل. يرجى التقاط صورة أو اختيارها من الجهاز.',
    };
  }

  const base64Clean = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
  const byteSize = estimateBase64Bytes(base64Clean);
  if (byteSize > MAX_BASE64_BYTES) {
    return {
      ok: false,
      status: 413,
      code: 'IMAGE_TOO_LARGE',
      error: 'حجم الصورة يتجاوز الحد المسموح (2.6 MB). يرجى تقليل الدقة أو قص الحواف.',
    };
  }

  return {
    ok: true,
    mimeType: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
    base64Clean,
    byteSize,
  };
}

export function normalizePaperRubricBreakdown(
  rawBreakdown: unknown,
  maxMarks: number,
  imageReadability: PaperGradeResponse['imageReadability']
): {
  rubricBreakdown: PaperRubricCriterion[];
  totalScore: number;
  percentage: number;
  verdict: PaperGradeResponse['verdict'];
} {
  if (imageReadability === 'unreadable') {
    return {
      rubricBreakdown: [],
      totalScore: 0,
      percentage: 0,
      verdict: 'needs_retry',
    };
  }

  const safeMaxMarks = Math.max(1, Math.min(20, Math.round(Number(maxMarks) || 10)));
  const rubricBreakdown: PaperRubricCriterion[] = (Array.isArray(rawBreakdown) ? rawBreakdown : [])
    .filter((r) => r && typeof r === 'object')
    .map((r: any) => {
      const mMax = Math.max(0.5, Math.min(safeMaxMarks, Number(r?.maxMarks) || 1));
      const mAward = Math.max(0, Math.min(mMax, Number(r?.awardedMarks) || 0));
      const st = String(r?.status || '');
      const status: PaperRubricCriterion['status'] =
        st === 'correct' || st === 'partial' || st === 'missing' || st === 'wrong'
          ? st
          : mAward >= mMax
          ? 'correct'
          : mAward > 0
          ? 'partial'
          : 'wrong';
      return {
        criterionAr: String(r?.criterionAr || 'معيار تصحيح').trim(),
        awardedMarks: Number(mAward.toFixed(1)),
        maxMarks: Number(mMax.toFixed(1)),
        status,
        noteAr: String(r?.noteAr || '').trim(),
      };
    });

  const rubricMaxSum = rubricBreakdown.reduce((s, r) => s + r.maxMarks, 0);
  if (rubricBreakdown.length > 0 && rubricMaxSum > 0 && Math.abs(rubricMaxSum - safeMaxMarks) > 0.05) {
    const ratio = safeMaxMarks / rubricMaxSum;
    for (const r of rubricBreakdown) {
      r.maxMarks = Number(Math.max(0.5, r.maxMarks * ratio).toFixed(1));
      r.awardedMarks = Number(Math.max(0, Math.min(r.maxMarks, r.awardedMarks * ratio)).toFixed(1));
    }
    // Absorb rounding drift on the largest-weight criterion so maxMarks sum equals safeMaxMarks cleanly
    const driftedSum = rubricBreakdown.reduce((s, r) => s + r.maxMarks, 0);
    const drift = Number((safeMaxMarks - driftedSum).toFixed(1));
    if (drift !== 0) {
      let targetIdx = 0;
      for (let i = 1; i < rubricBreakdown.length; i += 1) {
        if (rubricBreakdown[i].maxMarks > rubricBreakdown[targetIdx].maxMarks) targetIdx = i;
      }
      const wasFull = rubricBreakdown[targetIdx].awardedMarks >= rubricBreakdown[targetIdx].maxMarks;
      const nextMax = Number(Math.max(0.5, rubricBreakdown[targetIdx].maxMarks + drift).toFixed(1));
      rubricBreakdown[targetIdx].maxMarks = nextMax;
      rubricBreakdown[targetIdx].awardedMarks = wasFull
        ? nextMax
        : Number(Math.min(nextMax, rubricBreakdown[targetIdx].awardedMarks).toFixed(1));
    }
  }

  const rawTotal = rubricBreakdown.reduce((s, r) => s + r.awardedMarks, 0);
  const totalScore = Math.max(0, Math.min(safeMaxMarks, Number(rawTotal.toFixed(1))));
  const percentage = clampPct((totalScore / safeMaxMarks) * 100);
  const verdict: PaperGradeResponse['verdict'] =
    percentage >= 95
      ? 'full_mark'
      : percentage >= 70
      ? 'good_with_deductions'
      : percentage >= 40
      ? 'partial'
      : 'needs_retry';

  return { rubricBreakdown, totalScore, percentage, verdict };
}

function summarizeMistakes(mistakes: PersonalMistakeRecord[], todayIso: string): MistakeJournalSummary {
  let activeCount = 0;
  let dueTodayCount = 0;
  let improvingCount = 0;
  let eliminatedCount = 0;
  const catCounts = new Map<MistakeCategory, number>();

  for (const m of mistakes) {
    if (m.status === 'eliminated') {
      eliminatedCount += 1;
    } else {
      if (m.status === 'improving') improvingCount += 1;
      else activeCount += 1;
      if (m.nextRetestIso && m.nextRetestIso <= todayIso) dueTodayCount += 1;
      catCounts.set(m.category, (catCounts.get(m.category) || 0) + Math.max(1, m.occurrences));
    }
  }

  const topCategories = Array.from(catCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([category, count]) => ({
      category,
      labelAr: MISTAKE_CATEGORY_LABELS_AR[category],
      count,
    }));

  return {
    activeCount,
    dueTodayCount,
    improvingCount,
    eliminatedCount,
    topCategories,
  };
}

function upsertMistakesIntoState(
  existingList: PersonalMistakeRecord[],
  incoming: Array<{
    unitId: string;
    chapterId: string;
    lessonTitle: string;
    exerciseId: string | null;
    category: MistakeCategory;
    titleAr: string;
    whatWentWrongAr: string;
    howToAvoidAr: string;
  }>,
  todayIso: string
): { nextList: PersonalMistakeRecord[]; touchedIds: string[] } {
  const list = existingList.map((m) => ({ ...m }));
  const touchedIds: string[] = [];

  for (const inc of incoming) {
    const category = normalizeCategory(inc.category);
    const idx = list.findIndex((m) => m.unitId === inc.unitId && m.category === category);
    if (idx >= 0) {
      const cur = list[idx];
      cur.occurrences = (cur.occurrences || 1) + 1;
      cur.status = 'active';
      cur.consecutiveCorrect = 0;
      cur.lastSeenIso = todayIso;
      cur.nextRetestIso = addDaysIso(todayIso, 1);
      if (inc.titleAr) cur.titleAr = inc.titleAr.slice(0, 65);
      if (inc.whatWentWrongAr) cur.whatWentWrongAr = inc.whatWentWrongAr.slice(0, 120);
      if (inc.howToAvoidAr) cur.howToAvoidAr = inc.howToAvoidAr.slice(0, 120);
      if (inc.exerciseId) cur.exerciseId = inc.exerciseId;
      touchedIds.push(cur.id);
    } else {
      const id = `mst-${crypto.randomBytes(4).toString('hex')}`;
      list.unshift({
        id,
        unitId: inc.unitId,
        chapterId: inc.chapterId,
        lessonTitle: String(inc.lessonTitle || 'درس منهجي').slice(0, 50),
        exerciseId: inc.exerciseId || null,
        category,
        titleAr: String(inc.titleAr || MISTAKE_CATEGORY_LABELS_AR[category]).slice(0, 65),
        whatWentWrongAr: String(inc.whatWentWrongAr || 'خطأ متكرر يحتاج مراجعة هادئة.').slice(0, 120),
        howToAvoidAr: String(inc.howToAvoidAr || 'راجع خطوات الحل النموذجي وتأكد من الإشارة والتبرير.').slice(0, 120),
        occurrences: 1,
        status: 'active',
        consecutiveCorrect: 0,
        lastSeenIso: todayIso,
        nextRetestIso: addDaysIso(todayIso, 1),
      });
      touchedIds.push(id);
    }
  }

  list.sort((a, b) => {
    const rank = (s: string) => (s === 'active' ? 0 : s === 'improving' ? 1 : 2);
    return rank(a.status) - rank(b.status) || String(b.lastSeenIso).localeCompare(String(a.lastSeenIso));
  });

  return {
    nextList: list.slice(0, MAX_MISTAKES),
    touchedIds,
  };
}

async function fetchPublishedExerciseRef(exerciseId: string) {
  const supabase = getSupabaseAdminClient();
  if (!supabase || !exerciseId) return null;

  const { data: ex } = await supabase
    .from('exercises')
    .select('id, textbook_id, unit_id, statement, difficulty, marks, is_ministerial, status')
    .eq('id', exerciseId)
    .eq('status', 'published')
    .maybeSingle();

  if (!ex) return null;

  const [solRes, unitRes] = await Promise.all([
    supabase
      .from('exercise_solutions')
      .select('id, steps, final_answer, common_mistake, method_title, is_primary, upvotes, status')
      .eq('exercise_id', exerciseId)
      .eq('status', 'published')
      .order('is_primary', { ascending: false })
      .order('upvotes', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('textbook_units')
      .select('id, parent_unit_id, title')
      .eq('id', ex.unit_id)
      .maybeSingle(),
  ]);

  const unit = unitRes.data;
  const chapterId = String(unit?.parent_unit_id || ex.unit_id);

  return {
    id: String(ex.id),
    textbookId: String(ex.textbook_id),
    unitId: String(ex.unit_id),
    chapterId,
    lessonTitle: String(unit?.title || 'درس منهجي'),
    statement: String(ex.statement || ''),
    difficulty: String(ex.difficulty || 'medium'),
    marks: Number(ex.marks) > 0 ? Number(ex.marks) : 10,
    isMinisterial: Boolean(ex.is_ministerial),
    solution: solRes.data
      ? {
          steps: Array.isArray(solRes.data.steps) ? solRes.data.steps : [],
          finalAnswer: String(solRes.data.final_answer || ''),
          commonMistake: String(solRes.data.common_mistake || ''),
        }
      : { steps: [], finalAnswer: '', commonMistake: '' },
  };
}

function buildEnsureStoredState(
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
    totalPracticeSignals: 0,
    updatedAtIso: new Date().toISOString(),
  };
}

function parseJsonSafe(raw: string): any {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Empty JSON response from Gemini');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Invalid JSON response format');
  }
}

/**
 * POST /api/student/active-thinking/start-cue
 * Non-spoiling "شلون أبدأ؟" cue + progressive micro-hints (cached in-memory per exerciseId).
 */
activeThinkingRouter.post('/start-cue', async (req: PlatformAuthenticatedRequest, res: Response) => {
  try {
    const exerciseId = String(req.body?.exerciseId || '').trim();
    if (!exerciseId) {
      return res.status(400).json({ code: 'MISSING_EXERCISE_ID', error: 'معرّف السؤال مطلوب.' });
    }

    const cached = startCueCache.get(exerciseId);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    const ref = await fetchPublishedExerciseRef(exerciseId);
    const statement = ref?.statement || String(req.body?.statement || '').trim();
    const steps = ref?.solution.steps?.length
      ? ref.solution.steps
      : Array.isArray(req.body?.steps)
      ? req.body.steps
      : [];
    const commonMistake =
      ref?.solution.commonMistake || String(req.body?.commonMistake || '').trim();

    if (!statement) {
      return res.status(404).json({ code: 'EXERCISE_NOT_FOUND', error: 'لم يتم العثور على السؤال المطلوب.' });
    }

    const { response } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `أنت أستاذ رياضيات عراقي خبير في السادس العلمي.\nأعطِ الطالب «شلون أبدأ؟» بدون حرق الحل أو الجواب النهائي أو خطوات الجبر الكاملة!\n- startCueAr: فكرة البداية فقط (كيف تميّز نمط السؤال وما أول حركة تكتبها في الدفتر).\n- methodChoiceReasonAr: لماذا نختار هذه الطريقة بالذات دون غيرها.\n- keyLawLatex: القانون المفتاحي بصيغة LaTeX قصيرة (اختياري، بدون تعويض أرقام السؤال).\n- stepHints: تلميح قصير غير حارق لكل خطوة في الحل.\nتذكّر: ممنوع تماماً ذكر الجواب النهائي!\n\nالسؤال:\n${statement}\n\nعدد خطوات الحل: ${steps.length || 3}\nملخص عناوين الخطوات (للمساعدة في التلميح فقط دون نسخها):\n${JSON.stringify(
                  steps.map((s: any, i: number) => ({
                    stepNumber: s.step_number || i + 1,
                    title: String(s.title || '').slice(0, 60),
                  }))
                )}\nالخطأ الشائع: ${commonMistake || 'لا يوجد'}`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              startCueAr: { type: Type.STRING },
              methodChoiceReasonAr: { type: Type.STRING },
              keyLawLatex: { type: Type.STRING },
              stepHints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    stepNumber: { type: Type.INTEGER },
                    hintAr: { type: Type.STRING },
                    nudgeLatex: { type: Type.STRING },
                  },
                  required: ['stepNumber', 'hintAr'],
                },
              },
            },
            required: ['startCueAr', 'methodChoiceReasonAr', 'stepHints'],
          },
        },
      }),
      { contextLabel: 'ActiveThinkingStartCue', timeoutMs: 25000 }
    );

    const parsed = parseJsonSafe(String(response?.text || ''));
    const payload: StartCueResponse = {
      exerciseId,
      startCueAr: String(parsed?.startCueAr || '').trim() || 'حدّد المعطيات والمطلوب أولاً واكتب القانون الأساسي المرتبط بنمط السؤال.',
      methodChoiceReasonAr: String(parsed?.methodChoiceReasonAr || '').trim() || 'هذا المدخل هو الأقصر والأوضح حسب أسلوب التصحيح الوزاري.',
      keyLawLatex: parsed?.keyLawLatex ? String(parsed.keyLawLatex).trim() : null,
      stepHints: Array.isArray(parsed?.stepHints)
        ? parsed.stepHints.slice(0, 8).map((h: any, idx: number) => ({
            stepNumber: Number(h?.stepNumber) || idx + 1,
            hintAr: String(h?.hintAr || '').trim(),
            nudgeLatex: h?.nudgeLatex ? String(h.nudgeLatex).trim() : null,
          }))
        : [],
      cached: false,
    };

    setStartCueCache(exerciseId, payload);
    return res.json(payload);
  } catch (err: any) {
    return sendAiError(res, err, 'تعذر توليد تلميح البداية حالياً.', 'START_CUE_FAILED');
  }
});

/**
 * POST /api/student/active-thinking/twin-question
 * Anti-memorization isomorphic Twin Problem generator.
 */
activeThinkingRouter.post('/twin-question', async (req: PlatformAuthenticatedRequest, res: Response) => {
  try {
    const exerciseId = String(req.body?.exerciseId || '').trim();
    if (!exerciseId) {
      return res.status(400).json({ code: 'MISSING_EXERCISE_ID', error: 'معرّف السؤال الأصلي مطلوب.' });
    }

    const ref = await fetchPublishedExerciseRef(exerciseId);
    if (!ref) {
      return res.status(404).json({ code: 'EXERCISE_NOT_FOUND', error: 'السؤال المرجعي غير موجود أو غير منشور.' });
    }

    const { response } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `أنت مؤلف أسئلة وزارية لمادة الرياضيات (السادس العلمي العراقي).\nاصنع «سؤالاً توأماً» متماثلاً في الفكرة والطريقة تماماً مع السؤال الأصلي أدناه، لكن بأرقام ومعاملات وإشارات جديدة بالكامل لاختبار الفهم الحقيقي ومنع الحفظ الأعمى.\n\nشروط صارمة:\n1. حافظ على نفس المفهوم ومستوى الصعوبة (${ref.difficulty}).\n2. اختر معاملات وأرقاماً نظيفة وواقعية وزارياً (تجنب الكسور والجذور المزعجة إلا إن كانت جزءاً من الفكرة).\n3. تحقّق رياضياً من كل خطوة ومن صحة الجواب النهائي بالتعويض العكسي قبل الإخراج.\n4. استخدم صيغة LaTeX سليمة داخل $...$ في النصوص، وحقل math_latex منفصل للخطوة.\n\nالسؤال الأصلي:\n${ref.statement}\n\nالجواب الأصلي (مرجع للأسلوب فقط): ${ref.solution.finalAnswer}\nالخطأ الشائع الأصلي: ${ref.solution.commonMistake || 'أخطاء الإشارات والتبسيط'}`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              statement: { type: Type.STRING },
              startCueAr: { type: Type.STRING },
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
                    why_explanation: { type: Type.STRING },
                  },
                  required: ['step_number', 'title', 'body', 'math_latex', 'why_explanation'],
                },
              },
              final_answer: { type: Type.STRING },
              common_mistake: { type: Type.STRING },
            },
            required: ['title', 'statement', 'startCueAr', 'steps', 'final_answer', 'common_mistake'],
          },
        },
      }),
      { contextLabel: 'ActiveThinkingTwinProblem', timeoutMs: 40000 }
    );

    const parsed = parseJsonSafe(String(response?.text || ''));
    const rawDiff = String(parsed?.difficulty || ref.difficulty);
    const difficulty =
      rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard' || rawDiff === 'very_hard'
        ? rawDiff
        : (ref.difficulty as TwinExercisePayload['difficulty']);

    const payload: TwinExercisePayload = {
      twinId: `twin-${crypto.randomBytes(4).toString('hex')}`,
      sourceExerciseId: ref.id,
      unitId: ref.unitId,
      chapterId: ref.chapterId,
      difficulty,
      title: String(parsed?.title || 'سؤال توأم للتأكّد من الفهم').trim(),
      statement: String(parsed?.statement || '').trim(),
      startCueAr: String(parsed?.startCueAr || '').trim(),
      steps: Array.isArray(parsed?.steps)
        ? parsed.steps.map((st: any, idx: number) => ({
            step_number: Number(st?.step_number) || idx + 1,
            title: String(st?.title || `الخطوة ${idx + 1}`).trim(),
            body: String(st?.body || '').trim(),
            math_latex: String(st?.math_latex || '').trim(),
            why_explanation: String(st?.why_explanation || '').trim(),
          }))
        : [],
      final_answer: String(parsed?.final_answer || '').trim(),
      common_mistake: String(parsed?.common_mistake || '').trim(),
    };

    if (!payload.statement) {
      throw new Error('لم يتم توليد نص السؤال التوأم بشكل مكتمل.');
    }

    return res.json(payload);
  } catch (err: any) {
    return sendAiError(res, err, 'تعذر توليد السؤال التوأم حالياً.', 'TWIN_QUESTION_FAILED');
  }
});

/**
 * POST /api/student/active-thinking/grade-paper
 * Zero-storage handwritten notebook grader using Iraqi Ministerial Committee Rubric (/10).
 * Supports both `mode: 'exercise'` (linked to curriculum/customProblem) and `mode: 'freeform'`
 * (standalone photo of any Iraqi 6th Scientific math problem + handwritten solution).
 */
activeThinkingRouter.post('/grade-paper', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const validatedImage = validatePaperImageInput({
      mimeType: req.body?.mimeType,
      imageBase64: req.body?.imageBase64,
    });
    if (validatedImage.ok === false) {
      return res.status(validatedImage.status).json({
        ok: false,
        code: validatedImage.code,
        error: validatedImage.error,
      });
    }

    const { mimeType, base64Clean } = validatedImage;
    const mode: 'exercise' | 'freeform' =
      req.body?.mode === 'freeform' ? 'freeform' : 'exercise';
    const subjectTopicAr = String(req.body?.subjectTopicAr || '').trim().slice(0, 80);
    const questionHintText = String(req.body?.questionHintText || '').trim().slice(0, 1000);
    const exerciseId = req.body?.exerciseId ? String(req.body.exerciseId).trim() : null;
    const customProblem = req.body?.customProblem;

    const isFreeform = mode === 'freeform';
    const ref = !isFreeform && exerciseId ? await fetchPublishedExerciseRef(exerciseId) : null;
    const refStatement = isFreeform
      ? questionHintText
      : ref?.statement || String(customProblem?.statement || '').trim();
    const refFinalAnswer = isFreeform
      ? ''
      : ref?.solution.finalAnswer || String(customProblem?.finalAnswer || '').trim();
    const refSteps = isFreeform
      ? []
      : ref?.solution.steps?.length
      ? ref.solution.steps
      : Array.isArray(customProblem?.steps)
      ? customProblem.steps
      : [];
    const maxMarks = isFreeform
      ? 10
      : Math.max(1, Math.min(20, Math.round(Number(ref?.marks || customProblem?.marks || 10))));
    const unitId = isFreeform
      ? 'freeform'
      : ref?.unitId || String(customProblem?.unitId || '').trim();
    const chapterId = isFreeform
      ? 'freeform'
      : ref?.chapterId || String(customProblem?.chapterId || unitId).trim();
    const lessonTitle = isFreeform
      ? subjectTopicAr || 'تصحيح دفتر فوري'
      : ref?.lessonTitle || 'تمرين محلول في الدفتر';

    if (!isFreeform && !refStatement) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_REFERENCE_PROBLEM',
        error: 'تعذر تحديد نص السؤال المرجعي لتصحيح الورقة.',
      });
    }

    const rubricPrompt = isFreeform
      ? `أنت عضو في لجنة التصحيح الوزاري لمادة الرياضيات (السادس العلمي العراقي).
وصلتك صورة من دفتر طالب تحتوي على سؤال رياضيات وحلّه بخط اليد (بدون نص مرجعي مسبق). نفّذ التالي بأمانة رياضية صارمة:

الخطوة 1 — قراءة الصورة والتحقق من الوضوح (OCR أمين بدون تخمين):
- استخرج نص السؤال الظاهر في الورقة إلى detectedProblemLatex بصيغة LaTeX واضحة (مع تضمين ملاحظة الطالب النصية إن وُجدت فقط كمساعدة لتوضيح الرموز غير الواضحة).
- انقل كل ما كتبه الطالب فعلياً بخط اليد إلى transcribedStudentWorkLatex بصيغة LaTeX واضحة.
- إذا كانت الصورة ضبابية أو مظلمة أو فارغة أو مقطوعة أو لا تحتوي على خط رياضيات مقروء: اضبط imageReadability = "unreadable"، واكتب توجيهاً عربياً واضحاً في readabilityWarningAr يطلب إعادة التصوير بإضاءة جيدة وزاوية عمودية، واجعل rubricBreakdown = [] و extractedMistakes = [] و correctedContinuationLatex = "" وممنوع تماماً تخمين أو اختلاق حل غير موجود في الصورة!
- إذا كانت بعض الرموز أو الخطوات غير واضحة جزئياً اضبط imageReadability = "partially_unclear" ونبّه الطالب في readabilityWarningAr.

الخطوة 2 — الحل المستقل والتحقق قبل التصحيح:
- حلّ السؤال بنفسك خطوة بخطوة وتحقق من الجواب النهائي رياضياً قبل إعطاء أي درجة.
- اقبل أي طريقة حل رياضية صحيحة معتمدة في المنهج العراقي (مثلاً: الدستور أو إكمال المربع أو التحليل، طريقة الفرضية أو القانون).

الخطوة 3 — التصحيح بسُلّم اللجنة الوزارية (من 10 درجات):
- قسّم الـ 10 درجات في rubricBreakdown إلى معايير وزارية واضحة بحيث مجموع maxMarks = 10 بالضبط.
- حدّد firstErrorStepAr بدقة (أين وقع أول خطأ فعلي؟ أو اجعله "" إذا كان الحل صحيحاً بالكامل).
- اكتب correctedContinuationLatex يوضّح التكملة الصحيحة والنهائية للحل ابتداءً من نقطة الخطأ (بصيغة LaTeX منظمة وواضحة داخل $...$ أو $$...$$؛ وإذا كان الحل كاملاً وصحيحاً اتركه "").
- اذكر تنبيهات تنقيص الدرجة الوزارية الحقيقية في ministerialDeductionWarnings (مثل: نسيان عبارة «يُهمل»، نسيان إشارة ± عند الجذر التربيعي، خطأ إشارة الربع، عدم كتابة الصيغة الجبرية a+bi، تخطّي خطوة التعويض أو التحقق).
- استخرج الأخطاء الحقيقية فقط في extractedMistakes مستخدماً أحد التصنيفات حصراً: sign_error, algebra_error, formula_error, missing_justification, quadrant_angle_error, incomplete_answer, concept_gap.

الموضوع/الفصل المحدد من الطالب: ${subjectTopicAr || 'غير محدد'}
ملاحظة الطالب النصية حول السؤال (اختيارية): ${questionHintText || 'لا توجد'}`
      : `أنت عضو في لجنة التصحيح الوزاري لمادة الرياضيات (السادس العلمي العراقي).
صحّح صورة ورقة الطالب المكتوبة بخط اليد بدقة وأمانة كاملة:

الخطوة 1 — التفريغ الأمين فقط (OCR):
- انقل كل ما هو مكتوب فعلياً في الصورة إلى transcribedStudentWorkLatex بصيغة LaTeX واضحة.
- إذا كانت الصورة ضبابية أو فارغة أو مقطوعة أو غير مقروءة إطلاقاً: اضبط imageReadability = "unreadable"، واكتب تحذيراً عربياً واضحاً في readabilityWarningAr يطلب إعادة التصوير بإضاءة جيدة، واجعل totalScore = 0 و extractedMistakes = [] وممنوع تماماً تخمين أو اختلاق حل غير موجود!

الخطوة 2 — المقارنة بسُلّم الدرجات الوزاري (من ${maxMarks} درجات):
- اقبل أي طريقة حل رياضية صحيحة معتمدة في المنهج العراقي حتى لو اختلفت عن الحل المرجعي.
- قسّم الدرجة إلى معايير واضحة في rubricBreakdown بحيث يكون مجموع maxMarks للمعايير = ${maxMarks}، ومجموع awardedMarks = totalScore.
- نبّه الطالب لأي خصم وزاري محتمل في ministerialDeductionWarnings (مثل: نسيان عبارة «يُهمل لأن x ∈ R»، نسيان إشارة ± عند أخذ الجذر التربيعي، خطأ إشارة في الربع، عدم كتابة الصيغة الجبرية a+bi، تخطّي خطوة تعويض).
- استخرج الأخطاء الحقيقية فقط في extractedMistakes مستخدماً أحد التصنيفات التالية حصراً: sign_error, algebra_error, formula_error, missing_justification, quadrant_angle_error, incomplete_answer, concept_gap.

السؤال المرجعي:
${refStatement}

الحل المرجعي النموذجي (للقياس):
${JSON.stringify(refSteps.slice(0, 8))}
الجواب النهائي المعتمد: ${refFinalAnswer || 'انظر خطوات الحل'}
الدرجة الكاملة للسؤال: ${maxMarks}`;

    const schemaProperties: Record<string, any> = {
      imageReadability: { type: Type.STRING },
      readabilityWarningAr: { type: Type.STRING },
      detectedProblemLatex: { type: Type.STRING },
      transcribedStudentWorkLatex: { type: Type.STRING },
      rubricBreakdown: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            criterionAr: { type: Type.STRING },
            awardedMarks: { type: Type.NUMBER },
            maxMarks: { type: Type.NUMBER },
            status: { type: Type.STRING },
            noteAr: { type: Type.STRING },
          },
          required: ['criterionAr', 'awardedMarks', 'maxMarks', 'status', 'noteAr'],
        },
      },
      firstErrorStepAr: { type: Type.STRING },
      correctedContinuationLatex: { type: Type.STRING },
      ministerialDeductionWarnings: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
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
      encouragementAr: { type: Type.STRING },
    };

    const { response, modelUsed } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [
          {
            role: 'user',
            parts: [
              { text: rubricPrompt },
              {
                inlineData: {
                  mimeType,
                  data: base64Clean,
                },
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: schemaProperties,
            required: [
              'imageReadability',
              ...(isFreeform ? ['detectedProblemLatex'] : []),
              'transcribedStudentWorkLatex',
              'rubricBreakdown',
              'ministerialDeductionWarnings',
              'extractedMistakes',
              'encouragementAr',
            ],
          },
        },
      }),
      {
        contextLabel: isFreeform ? 'ActiveThinkingFreeformPaperGrader' : 'ActiveThinkingPaperGrader',
        timeoutMs: 55000,
      }
    );

    let parsed: any;
    try {
      parsed = parseJsonSafe(String(response?.text || ''));
    } catch (parseErr: any) {
      return res.status(502).json({
        ok: false,
        code: 'GEMINI_JSON_PARSE_ERROR',
        error: 'تعذر تفسير نتيجة التصحيح المستلمة من محرك الذكاء الاصطناعي. يرجى إعادة المحاولة.',
        detail: sanitizeGeminiErrorMessage(parseErr?.message || parseErr),
      });
    }

    const rawRead = String(parsed?.imageReadability || 'clear').toLowerCase();
    const imageReadability: PaperGradeResponse['imageReadability'] =
      rawRead === 'unreadable'
        ? 'unreadable'
        : rawRead === 'partially_unclear'
        ? 'partially_unclear'
        : 'clear';

    const { rubricBreakdown, totalScore, percentage, verdict } = normalizePaperRubricBreakdown(
      parsed?.rubricBreakdown,
      maxMarks,
      imageReadability
    );

    const extractedMistakes: PaperGradeResponse['extractedMistakes'] =
      imageReadability === 'unreadable'
        ? []
        : (Array.isArray(parsed?.extractedMistakes) ? parsed.extractedMistakes : [])
            .slice(0, 5)
            .map((m: any) => ({
              category: normalizeCategory(m?.category),
              titleAr: String(m?.titleAr || '').trim().slice(0, 65),
              whatWentWrongAr: String(m?.whatWentWrongAr || '').trim().slice(0, 120),
              howToAvoidAr: String(m?.howToAvoidAr || '').trim().slice(0, 120),
            }))
            .filter((m: any) => m.titleAr);

    let loggedMistakeIds: string[] = [];
    let updatedExpectedScore: number | undefined;

    // Server-side side effects ONLY when paper is readable
    if (imageReadability !== 'unreadable' && unitId) {
      try {
        const todayIso = getIraqDateIso();
        const loaded = await loadStudyOsState(user);
        const textbookId = ref?.textbookId || loaded.state?.profile?.textbookId || '';
        const stored = buildEnsureStoredState(loaded.state, textbookId, todayIso);

        // Log extracted mistakes into Personal Mistake Journal (both exercise & freeform modes)
        if (extractedMistakes.length > 0) {
          const { nextList, touchedIds } = upsertMistakesIntoState(
            stored.mistakeLog || [],
            extractedMistakes.map((m) => ({
              unitId,
              chapterId,
              lessonTitle,
              exerciseId: isFreeform ? null : exerciseId,
              ...m,
            })),
            todayIso
          );
          stored.mistakeLog = nextList;
          loggedMistakeIds = touchedIds;
        }

        // Only update curriculum unit mastery for mapped exercises (avoid polluting masteryByUnit with 'freeform')
        if (!isFreeform) {
          const prev = stored.masteryByUnit[unitId];
          const nextMastery = prev
            ? clampPct(prev.masteryPct * 0.65 + percentage * 0.35)
            : clampPct(percentage);

          stored.masteryByUnit[unitId] = {
            unitId,
            chapterId,
            title: (prev?.title || lessonTitle).slice(0, 60),
            masteryPct: nextMastery,
            attempts: (prev?.attempts || 0) + 1,
            correct: (prev?.correct || 0) + (percentage >= 70 ? 1 : 0),
            lastPracticedIso: todayIso,
            nextReviewIso: nextReviewDateForMastery(nextMastery, todayIso),
            ministerialWeight: prev?.ministerialWeight || (ref?.isMinisterial ? 4 : 1.5),
          };
        }

        const prevActive = stored.profile.lastActiveDateIso;
        if (prevActive !== todayIso) {
          const gap = prevActive ? diffDaysIso(prevActive, todayIso) : 1;
          stored.profile.streakDays = gap === 1 ? (stored.profile.streakDays || 0) + 1 : 1;
          stored.profile.lastActiveDateIso = todayIso;
        }

        await saveStudyOsState(user, stored);

        if (!isFreeform) {
          const unitNodes = Object.values(stored.masteryByUnit).map((u) => ({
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
          updatedExpectedScore = computeExpectedMinisterialScore(
            stored.profile.textbookId,
            unitNodes,
            stored.masteryByUnit
          ).scoreBreakdown.expectedScore;
        }
      } catch (persistErr) {
        console.warn('[ActiveThinking] Non-fatal mistake/mastery save warning:', persistErr);
      }
    }

    const payload: PaperGradeResponse = {
      modelUsed,
      mode,
      subjectTopicAr: isFreeform ? subjectTopicAr || 'تصحيح دفتر فوري' : null,
      detectedProblemLatex: parsed?.detectedProblemLatex
        ? String(parsed.detectedProblemLatex).trim()
        : refStatement || null,
      totalScore,
      maxMarks,
      percentage,
      verdict,
      transcribedStudentWorkLatex: String(parsed?.transcribedStudentWorkLatex || '').trim(),
      imageReadability,
      readabilityWarningAr: parsed?.readabilityWarningAr
        ? String(parsed.readabilityWarningAr).trim()
        : null,
      rubricBreakdown,
      firstErrorStepAr:
        imageReadability === 'unreadable'
          ? null
          : parsed?.firstErrorStepAr
          ? String(parsed.firstErrorStepAr).trim() || null
          : null,
      correctedContinuationLatex:
        imageReadability === 'unreadable'
          ? null
          : parsed?.correctedContinuationLatex
          ? String(parsed.correctedContinuationLatex).trim() || null
          : null,
      ministerialDeductionWarnings:
        imageReadability === 'unreadable'
          ? []
          : Array.isArray(parsed?.ministerialDeductionWarnings)
          ? parsed.ministerialDeductionWarnings
              .map((w: any) => String(w || '').trim())
              .filter(Boolean)
          : [],
      extractedMistakes,
      encouragementAr:
        String(parsed?.encouragementAr || '').trim() ||
        (imageReadability === 'unreadable'
          ? 'صوّر الصفحة بإضاءة واضحة وبشكل عمودي لنتمكن من قراءة حلك بدقة.'
          : percentage >= 85
          ? 'عمل ممتاز ومرتّب! واصل بنفس الأسلوب الوزاري.'
          : 'محاولة رائعة، راجع الخطوة المحددة وحاول مرة ثانية.'),
      loggedMistakeIds,
      updatedExpectedScore,
    };

    return res.json(payload);
  } catch (err: any) {
    return sendAiError(
      res,
      err,
      'تعذر تصحيح صورة الدفتر حالياً. يرجى المحاولة مرة أخرى.',
      'PAPER_GRADE_FAILED'
    );
  }
});

/**
 * GET /api/student/active-thinking/mistakes
 */
activeThinkingRouter.get('/mistakes', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);
    const list = [...(loaded.state?.mistakeLog || [])];

    list.sort((a, b) => {
      const aDue = a.status !== 'eliminated' && a.nextRetestIso <= todayIso ? 0 : 1;
      const bDue = b.status !== 'eliminated' && b.nextRetestIso <= todayIso ? 0 : 1;
      if (aDue !== bDue) return aDue - bDue;
      const statusRank = (s: string) => (s === 'active' ? 0 : s === 'improving' ? 1 : 2);
      if (statusRank(a.status) !== statusRank(b.status)) {
        return statusRank(a.status) - statusRank(b.status);
      }
      return (b.occurrences || 1) - (a.occurrences || 1);
    });

    const payload: MistakesListResponse = {
      summary: summarizeMistakes(list, todayIso),
      mistakes: list,
    };
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({
      code: 'MISTAKES_FETCH_FAILED',
      error: 'تعذر تحميل سجل الأخطاء الحيّ.',
      detail: err?.message,
    });
  }
});

/**
 * POST /api/student/active-thinking/mistakes/log
 * Non-blocking hook for Quizlet Learn / Test wrong answers.
 */
activeThinkingRouter.post('/mistakes/log', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const unitId = String(req.body?.unitId || '').trim();
    const chapterId = String(req.body?.chapterId || unitId).trim();
    const lessonTitle = String(req.body?.lessonTitle || 'درس منهجي').trim();
    const exerciseId = req.body?.exerciseId ? String(req.body.exerciseId).trim() : null;
    const category = normalizeCategory(req.body?.category);
    const titleAr = String(req.body?.titleAr || MISTAKE_CATEGORY_LABELS_AR[category]).trim();
    const whatWentWrongAr = String(req.body?.whatWentWrongAr || '').trim();
    const howToAvoidAr = String(req.body?.howToAvoidAr || '').trim();
    const textbookId = String(req.body?.textbookId || '').trim();

    if (!unitId || !whatWentWrongAr) {
      return res.json({ ok: true, skipped: true });
    }

    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);
    const stored = buildEnsureStoredState(loaded.state, textbookId, todayIso);
    const { nextList, touchedIds } = upsertMistakesIntoState(
      stored.mistakeLog || [],
      [
        {
          unitId,
          chapterId,
          lessonTitle,
          exerciseId,
          category,
          titleAr,
          whatWentWrongAr,
          howToAvoidAr: howToAvoidAr || 'راجع خطوات الحل النموذجي وتأكد من عدم تكرار الخطأ.',
        },
      ],
      todayIso
    );
    stored.mistakeLog = nextList;
    await saveStudyOsState(user, stored);
    return res.json({ ok: true, loggedMistakeIds: touchedIds });
  } catch (err: any) {
    return res.status(500).json({
      code: 'MISTAKE_LOG_FAILED',
      error: 'تعذر تسجيل الخطأ في السجل الحيّ.',
      detail: err?.message,
    });
  }
});

/**
 * POST /api/student/active-thinking/mistakes/retest-pack
 */
activeThinkingRouter.post('/mistakes/retest-pack', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const todayIso = getIraqDateIso();
    const maxCount = Math.max(1, Math.min(5, Number(req.body?.maxCount || 4)));
    const requestedIds = Array.isArray(req.body?.mistakeIds)
      ? new Set(req.body.mistakeIds.map((x: any) => String(x)))
      : null;

    const loaded = await loadStudyOsState(user);
    const allMistakes = loaded.state?.mistakeLog || [];

    let targets: PersonalMistakeRecord[] = [];
    if (requestedIds && requestedIds.size > 0) {
      targets = allMistakes.filter((m) => requestedIds.has(m.id));
    } else {
      const due = allMistakes.filter((m) => m.status !== 'eliminated' && m.nextRetestIso <= todayIso);
      const active = allMistakes.filter((m) => m.status !== 'eliminated');
      targets = (due.length > 0 ? due : active).slice(0, maxCount);
    }

    if (targets.length === 0) {
      return res.json({ questions: [], sourceMode: 'fallback' } satisfies MistakeRetestPackResponse);
    }

    const { response } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `أنت أستاذ رياضيات عراقي خبير.\nاصنع اختباراً سريعاً مركزاً (سؤال اختيار من متعدد واحد لكل خطأ مسجل أدناه) يختبر بالذات «فخ الخطأ» الذي وقع فيه الطالب سابقاً، بأسلوب السادس العلمي العراقي وبصيغة LaTeX صحيحة داخل $...$.\nيجب أن تكون الخيارات الأربعة مختلفة وواضحة ومحددة، وcorrectOptionIndex من 0 إلى 3.\n\nالأخطاء المستهدفة:\n${JSON.stringify(
                  targets.map((m) => ({
                    mistakeId: m.id,
                    lessonTitle: m.lessonTitle,
                    category: m.category,
                    titleAr: m.titleAr,
                    whatWentWrongAr: m.whatWentWrongAr,
                    howToAvoidAr: m.howToAvoidAr,
                  }))
                )}`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    mistakeId: { type: Type.STRING },
                    statement: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    correctOptionIndex: { type: Type.INTEGER },
                    explanationAr: { type: Type.STRING },
                    finalAnswerLatex: { type: Type.STRING },
                  },
                  required: [
                    'mistakeId',
                    'statement',
                    'options',
                    'correctOptionIndex',
                    'explanationAr',
                    'finalAnswerLatex',
                  ],
                },
              },
            },
            required: ['questions'],
          },
        },
      }),
      { contextLabel: 'ActiveThinkingRetestPack', timeoutMs: 35000 }
    );

    const parsed = parseJsonSafe(String(response?.text || ''));
    const targetMap = new Map(targets.map((t) => [t.id, t]));
    const questions: MistakeRetestQuestion[] = (Array.isArray(parsed?.questions) ? parsed.questions : [])
      .map((q: any) => {
        const ref = targetMap.get(String(q?.mistakeId || ''));
        if (!ref || !Array.isArray(q?.options) || q.options.length < 2) return null;
        const opts = q.options.slice(0, 4).map((o: any) => String(o || '').trim());
        const cIdx = Math.max(0, Math.min(opts.length - 1, Number(q?.correctOptionIndex) || 0));
        return {
          mistakeId: ref.id,
          unitId: ref.unitId,
          chapterId: ref.chapterId,
          category: ref.category,
          mistakeTitleAr: ref.titleAr,
          statement: String(q?.statement || '').trim(),
          options: opts,
          correctOptionIndex: cIdx,
          explanationAr: String(q?.explanationAr || '').trim(),
          finalAnswerLatex: String(q?.finalAnswerLatex || opts[cIdx]).trim(),
        };
      })
      .filter(Boolean) as MistakeRetestQuestion[];

    return res.json({ questions, sourceMode: 'gemini' } satisfies MistakeRetestPackResponse);
  } catch (err: any) {
    return sendAiError(res, err, 'تعذر توليد اختبار إغلاق الأخطاء حالياً.', 'RETEST_PACK_FAILED');
  }
});

/**
 * POST /api/student/active-thinking/mistakes/retest-submit
 * Spaced-repetition state machine for eliminating personal mistakes.
 */
activeThinkingRouter.post('/mistakes/retest-submit', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const results = Array.isArray(req.body?.results)
      ? (req.body.results as Array<{ mistakeId: string; isCorrect: boolean }>)
      : [];
    if (results.length === 0) {
      return res.status(400).json({ code: 'EMPTY_RESULTS', error: 'لا توجد إجابات لتحديث سجل الأخطاء.' });
    }

    const loaded = await loadStudyOsState(user);
    if (!loaded.state) {
      return res.status(404).json({ code: 'STATE_NOT_FOUND', error: 'لا يوجد سجل أخطاء بعد.' });
    }

    const stored = loaded.state;
    const todayIso = getIraqDateIso();
    const list = [...(stored.mistakeLog || [])];
    const eliminatedNowIds: string[] = [];

    for (const r of results) {
      const m = list.find((item) => item.id === String(r.mistakeId));
      if (!m) continue;

      if (r.isCorrect) {
        m.consecutiveCorrect = (m.consecutiveCorrect || 0) + 1;
        m.lastSeenIso = todayIso;
        if (m.consecutiveCorrect >= 2) {
          if (m.status !== 'eliminated') eliminatedNowIds.push(m.id);
          m.status = 'eliminated';
          m.nextRetestIso = addDaysIso(todayIso, 14);
        } else {
          m.status = 'improving';
          m.nextRetestIso = addDaysIso(todayIso, 3);
        }
      } else {
        m.occurrences = (m.occurrences || 1) + 1;
        m.consecutiveCorrect = 0;
        m.status = 'active';
        m.lastSeenIso = todayIso;
        m.nextRetestIso = addDaysIso(todayIso, 1);
      }

      // Nudge unit mastery & expected score
      const prev = stored.masteryByUnit[m.unitId];
      if (prev) {
        const nextPct = clampPct(
          prev.masteryPct * 0.78 + (r.isCorrect ? 94 : 32) * 0.22
        );
        stored.masteryByUnit[m.unitId] = {
          ...prev,
          masteryPct: nextPct,
          attempts: prev.attempts + 1,
          correct: prev.correct + (r.isCorrect ? 1 : 0),
          lastPracticedIso: todayIso,
          nextReviewIso: nextReviewDateForMastery(nextPct, todayIso),
        };
      }
    }

    stored.mistakeLog = list;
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
    const expectedScore = computeExpectedMinisterialScore(
      saved.state.profile.textbookId,
      unitNodes,
      saved.state.masteryByUnit
    ).scoreBreakdown.expectedScore;

    const payload: MistakeRetestSubmitResponse = {
      updatedMistakes: saved.state.mistakeLog || [],
      eliminatedNowIds,
      expectedScore,
      summary: summarizeMistakes(saved.state.mistakeLog || [], todayIso),
    };
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({
      code: 'RETEST_SUBMIT_FAILED',
      error: 'تعذر تحديث نتائج اختبار إغلاق الأخطاء.',
      detail: err?.message,
    });
  }
});
