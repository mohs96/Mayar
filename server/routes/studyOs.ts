import express, { Response } from 'express';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import { INTERNAL_MEMORY_TITLE, isSystemMemoryRow } from '../lib/learningMemory';
import {
  authenticatePlatformUser,
  type PlatformAuthenticatedRequest,
} from '../middleware/platformAuth';
import {
  addDaysIso,
  buildDiagnosticQuestionsWithFallback,
  buildDeterministicOptionsForExercise,
  buildStudySuiteRoute,
  clampPct,
  computeExpectedMinisterialScore,
  diffDaysIso,
  generateDailyMission,
  getIraqDateIso,
  nextReviewDateForMastery,
  selectDiagnosticExercises,
  type CurriculumUnitNode,
  type PublishedExerciseCandidate,
} from '../lib/studyOsEngine';
import {
  cacheIssuedDiagnosticKeys,
  getCachedDiagnosticKeys,
  loadStudyOsState,
  saveStudyOsState,
} from '../lib/studyOsStore';
import type {
  DailyMinutesOption,
  DiagnosticPerUnitResult,
  DiagnosticResponse,
  DiagnosticSubmitAnswer,
  DiagnosticSubmitResponse,
  PracticeSignalPayload,
  SilentRescheduleNotice,
  StoredStudyOsState,
  StudentStudyProfile,
  StudentTrack,
  StudyOsStateResponse,
  UnitMasteryRecord,
} from '../../shared/studyOsTypes';

export const studyOsRouter = express.Router();

// Protect ALL Study OS endpoints with dual-auth verification
studyOsRouter.use(authenticatePlatformUser);

const VALID_TRACKS = new Set<StudentTrack>(['external', 'regular', 'revision']);
const VALID_DAILY_MINUTES = new Set<number>([30, 45, 60, 90, 120]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sendError(res: Response, status: number, code: string, error: string, detail?: string) {
  return res.status(status).json({
    code,
    error,
    ...(detail ? { detail } : {}),
  });
}

async function fetchPublishedTextbooks() {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('textbooks')
    .select('id, title, status, order_index')
    .order('order_index', { ascending: true });
  if (error || !data) return [];
  return (data as any[])
    .filter((t) => !t.status || t.status === 'published' || t.status === 'active')
    .map((t) => ({ id: String(t.id), title: String(t.title || 'كتاب منهجي') }));
}

interface CurriculumSnapshot {
  textbookId: string;
  textbookTitle: string;
  units: CurriculumUnitNode[];
  exercises: PublishedExerciseCandidate[];
}

/**
 * Load ONLY published curriculum structure & exercises for a textbook.
 * Strictly excludes drafts, archived items, and internal AI memory rows.
 */
async function fetchPublishedCurriculumSnapshot(
  textbookId: string,
  includeExercises = false
): Promise<CurriculumSnapshot | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase || !textbookId) return null;

  const { data: book, error: bookErr } = await supabase
    .from('textbooks')
    .select('id, title, status')
    .eq('id', textbookId)
    .maybeSingle();

  if (bookErr || !book) return null;
  if (book.status && book.status !== 'published' && book.status !== 'active') return null;

  const [unitsRes, exRes, fcRes, chunksRes] = await Promise.all([
    supabase
      .from('textbook_units')
      .select('id, parent_unit_id, title, unit_type, order_index, status')
      .eq('textbook_id', textbookId)
      .eq('status', 'published')
      .order('order_index', { ascending: true }),
    supabase
      .from('exercises')
      .select('id, unit_id, statement, difficulty, is_ministerial, order_index, status')
      .eq('textbook_id', textbookId)
      .eq('status', 'published')
      .order('order_index', { ascending: true }),
    supabase
      .from('study_flashcards')
      .select('id, unit_id, status')
      .eq('textbook_id', textbookId)
      .eq('status', 'published'),
    supabase
      .from('source_chunks')
      .select('id, unit_id, title, metadata, status')
      .eq('textbook_id', textbookId)
      .eq('status', 'published')
      .neq('title', INTERNAL_MEMORY_TITLE),
  ]);

  const rawUnits = (unitsRes.data || []) as any[];
  const rawExercises = (exRes.data || []) as any[];
  const rawFlashcards = (fcRes.data || []) as any[];
  const rawChunks = ((chunksRes.data || []) as any[]).filter((c) => !isSystemMemoryRow(c));

  const unitById = new Map<string, any>();
  for (const u of rawUnits) unitById.set(String(u.id), u);

  // Resolve top-level chapter root for any unit
  const resolveChapter = (unitId: string): { chapterId: string; chapterTitle: string; chapterOrderIndex: number } => {
    let cur = unitById.get(unitId);
    const seen = new Set<string>();
    while (cur && cur.parent_unit_id && unitById.has(String(cur.parent_unit_id)) && !seen.has(String(cur.id))) {
      seen.add(String(cur.id));
      cur = unitById.get(String(cur.parent_unit_id));
    }
    if (cur) {
      return {
        chapterId: String(cur.id),
        chapterTitle: String(cur.title || 'فصل دراسي'),
        chapterOrderIndex: Number(cur.order_index || 1),
      };
    }
    return {
      chapterId: unitId,
      chapterTitle: 'فصل دراسي',
      chapterOrderIndex: 1,
    };
  };

  // Count exercises, ministerial exercises, flashcards, and chunks per unit
  const exCountByUnit = new Map<string, number>();
  const minCountByUnit = new Map<string, number>();
  const fcCountByUnit = new Map<string, number>();
  const chCountByUnit = new Map<string, number>();

  for (const e of rawExercises) {
    const uid = String(e.unit_id || '');
    if (!uid) continue;
    exCountByUnit.set(uid, (exCountByUnit.get(uid) || 0) + 1);
    if (e.is_ministerial) minCountByUnit.set(uid, (minCountByUnit.get(uid) || 0) + 1);
  }
  for (const f of rawFlashcards) {
    const uid = String(f.unit_id || '');
    if (!uid) continue;
    fcCountByUnit.set(uid, (fcCountByUnit.get(uid) || 0) + 1);
  }
  for (const c of rawChunks) {
    const uid = String(c.unit_id || '');
    if (!uid) continue;
    chCountByUnit.set(uid, (chCountByUnit.get(uid) || 0) + 1);
  }

  // Decide canonical learnable units:
  // If chapters have child lessons, use child lessons; otherwise include chapter itself if it has content.
  const parentIds = new Set<string>(
    rawUnits.filter((u) => u.parent_unit_id).map((u) => String(u.parent_unit_id))
  );

  const studyUnits: CurriculumUnitNode[] = rawUnits
    .filter((u) => {
      const id = String(u.id);
      if (parentIds.has(id)) return false; // prefer leaf lessons when children exist
      return true;
    })
    .map((u) => {
      const id = String(u.id);
      const ch = resolveChapter(id);
      const exerciseCount = exCountByUnit.get(id) || 0;
      const ministerialCount = minCountByUnit.get(id) || 0;
      const flashcardCount = fcCountByUnit.get(id) || 0;
      const chunkCount = chCountByUnit.get(id) || 0;
      // Weight driven strictly by real published ministerial + exercise + content density
      const ministerialWeight =
        1 + ministerialCount * 3 + Math.min(8, exerciseCount) * 0.5 + Math.min(4, chunkCount) * 0.25;
      return {
        id,
        chapterId: ch.chapterId,
        chapterTitle: ch.chapterTitle,
        title: String(u.title || 'درس منهجي'),
        orderIndex: Number(u.order_index || 1),
        chapterOrderIndex: ch.chapterOrderIndex,
        exerciseCount,
        ministerialCount,
        flashcardCount,
        chunkCount,
        ministerialWeight: Number(ministerialWeight.toFixed(2)),
      };
    });

  // Also ensure any chapter that holds exercises directly (not on child lessons) is represented
  const representedIds = new Set(studyUnits.map((u) => u.id));
  for (const [unitId, count] of exCountByUnit.entries()) {
    if (!representedIds.has(unitId) && unitById.has(unitId) && count > 0) {
      const u = unitById.get(unitId);
      const ch = resolveChapter(unitId);
      const minC = minCountByUnit.get(unitId) || 0;
      studyUnits.push({
        id: unitId,
        chapterId: ch.chapterId,
        chapterTitle: ch.chapterTitle,
        title: String(u.title || 'درس منهجي'),
        orderIndex: Number(u.order_index || 1),
        chapterOrderIndex: ch.chapterOrderIndex,
        exerciseCount: count,
        ministerialCount: minC,
        flashcardCount: fcCountByUnit.get(unitId) || 0,
        chunkCount: chCountByUnit.get(unitId) || 0,
        ministerialWeight: Number((1 + minC * 3 + Math.min(8, count) * 0.5).toFixed(2)),
      });
    }
  }

  studyUnits.sort(
    (a, b) => a.chapterOrderIndex - b.chapterOrderIndex || a.orderIndex - b.orderIndex
  );

  let exercises: PublishedExerciseCandidate[] = [];
  if (includeExercises && rawExercises.length > 0) {
    const exIds = rawExercises.map((e) => String(e.id));
    const { data: solRows } = await supabase
      .from('exercise_solutions')
      .select('exercise_id, final_answer, common_mistake, is_primary, is_verified, upvotes, status')
      .in('exercise_id', exIds)
      .eq('status', 'published');

    const bestSolByEx = new Map<string, any>();
    for (const s of (solRows || []) as any[]) {
      const exId = String(s.exercise_id);
      if (!s.final_answer || !String(s.final_answer).trim()) continue;
      const cur = bestSolByEx.get(exId);
      if (
        !cur ||
        (s.is_primary && !cur.is_primary) ||
        (s.is_primary === cur.is_primary && (s.upvotes || 0) > (cur.upvotes || 0))
      ) {
        bestSolByEx.set(exId, s);
      }
    }

    exercises = rawExercises
      .filter((e) => bestSolByEx.has(String(e.id)))
      .map((e) => {
        const unitId = String(e.unit_id);
        const unit = unitById.get(unitId);
        const ch = resolveChapter(unitId);
        const sol = bestSolByEx.get(String(e.id));
        const diff =
          e.difficulty === 'easy' ||
          e.difficulty === 'medium' ||
          e.difficulty === 'hard' ||
          e.difficulty === 'very_hard'
            ? e.difficulty
            : 'medium';
        return {
          id: String(e.id),
          unitId,
          chapterId: ch.chapterId,
          chapterTitle: ch.chapterTitle,
          lessonTitle: String(unit?.title || ch.chapterTitle),
          difficulty: diff,
          isMinisterial: Boolean(e.is_ministerial),
          statement: String(e.statement || ''),
          finalAnswer: String(sol.final_answer || '').trim(),
          commonMistake: sol.common_mistake ? String(sol.common_mistake) : null,
          orderIndex: Number(e.order_index || 1),
        };
      });
  }

  return {
    textbookId: String(book.id),
    textbookTitle: String(book.title || 'كتاب منهجي'),
    units: studyUnits,
    exercises,
  };
}

function buildStateResponse(
  stored: StoredStudyOsState | null,
  availableTextbooks: Array<{ id: string; title: string }>,
  snapshot: CurriculumSnapshot | null,
  todayIso: string,
  rescheduleNotice: SilentRescheduleNotice | null,
  missionTasksOverride?: StudyOsStateResponse['dailyMission']['tasks']
): StudyOsStateResponse {
  const units = snapshot?.units || [];
  const masteryMap = stored?.masteryByUnit || {};
  const textbookId = stored?.profile?.textbookId || snapshot?.textbookId || '';

  const { scoreBreakdown, chapterProgress } = computeExpectedMinisterialScore(
    textbookId,
    units,
    masteryMap
  );

  const tasks =
    missionTasksOverride ??
    (stored?.dailyMissionTasks || []).map((t) => ({
      ...t,
      targetRoute: t.id.startsWith('mst-')
        ? '/student/mistakes'
        : buildStudySuiteRoute(textbookId, t.chapterId),
    }));

  const completedCount = tasks.filter((t) => t.completed).length;
  const totalMinutes = tasks.reduce((s, t) => s + (t.estimatedMinutes || 0), 0);

  const daysUntilExam =
    stored?.profile?.examDateIso && ISO_DATE_RE.test(stored.profile.examDateIso)
      ? Math.max(0, diffDaysIso(todayIso, stored.profile.examDateIso))
      : null;

  return {
    profile: stored?.profile || null,
    hasPublishedContent: units.length > 0,
    availableTextbooks,
    todayDateIso: todayIso,
    daysUntilExam,
    rescheduleNotice,
    scoreBreakdown,
    dailyMission: {
      dateIso: stored?.dailyMissionDateIso || todayIso,
      totalMinutes,
      completedCount,
      totalCount: tasks.length,
      tasks,
    },
    chapterProgress,
  };
}

async function ensureTodayMissionAndPersist(
  user: PlatformAuthenticatedRequest['platformUser'],
  stored: StoredStudyOsState,
  snapshot: CurriculumSnapshot | null,
  todayIso: string,
  forceRegenerate = false
): Promise<{
  stored: StoredStudyOsState;
  rescheduleNotice: SilentRescheduleNotice | null;
}> {
  const units = snapshot?.units || [];
  let rescheduleNotice: SilentRescheduleNotice | null = null;

  // Carry over reschedule notice generated earlier today
  if (stored.lastRescheduleDateIso === todayIso && (stored.lastRescheduleMissedDays || 0) >= 2) {
    const daysLeft = Math.max(1, diffDaysIso(todayIso, stored.profile.examDateIso));
    const qw = stored.dailyMissionTasks[0];
    rescheduleNotice = {
      triggered: true,
      missedDays: stored.lastRescheduleMissedDays || 2,
      messageAr: `عدنا بهدوء بعد غياب ${stored.lastRescheduleMissedDays} أيام — أعدنا توزيع خطتك تلقائياً بدون تراكم على الـ ${daysLeft} يوماً المتبقية، وبدأنا لك بمهمة سريعة لمدة 10 دقائق.`,
      quickWinTitle: qw?.title || 'إحماء سريع',
    };
  }

  const needsGeneration =
    forceRegenerate ||
    stored.dailyMissionDateIso !== todayIso ||
    stored.dailyMissionTasks.length === 0;

  if (!needsGeneration || units.length === 0) {
    return { stored, rescheduleNotice };
  }

  const gen = generateDailyMission(
    stored.profile,
    units,
    stored.masteryByUnit,
    todayIso,
    rescheduleNotice,
    stored.mistakeLog
  );

  const nextStored: StoredStudyOsState = {
    ...stored,
    dailyMissionDateIso: todayIso,
    dailyMissionTasks: gen.tasks.map((t) => ({
      id: t.id,
      kind: t.kind,
      chapterId: t.chapterId,
      unitId: t.unitId,
      title: t.title,
      subtitle: t.subtitle,
      estimatedMinutes: t.estimatedMinutes,
      priorityReason: t.priorityReason,
      completed: t.completed,
      completedAtIso: t.completedAtIso ?? null,
    })),
    ...(gen.rescheduleNotice?.triggered
      ? {
          lastRescheduleDateIso: todayIso,
          lastRescheduleMissedDays: gen.rescheduleNotice.missedDays,
        }
      : {}),
    updatedAtIso: new Date().toISOString(),
  };

  if (user) {
    try {
      const saved = await saveStudyOsState(user, nextStored);
      return { stored: saved.state, rescheduleNotice: gen.rescheduleNotice };
    } catch {
      return { stored: nextStored, rescheduleNotice: gen.rescheduleNotice };
    }
  }
  return { stored: nextStored, rescheduleNotice: gen.rescheduleNotice };
}

/**
 * GET /api/student/study-os/state
 */
studyOsRouter.get('/state', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const todayIso = getIraqDateIso();
    const [availableTextbooks, loaded] = await Promise.all([
      fetchPublishedTextbooks(),
      loadStudyOsState(user),
    ]);

    const stored = loaded.state;
    const targetBookId = stored?.profile?.textbookId || availableTextbooks[0]?.id || '';
    const snapshot = targetBookId
      ? await fetchPublishedCurriculumSnapshot(targetBookId, false)
      : null;

    if (!stored) {
      return res.json(
        buildStateResponse(null, availableTextbooks, snapshot, todayIso, null)
      );
    }

    const ensured = await ensureTodayMissionAndPersist(user, stored, snapshot, todayIso, false);
    return res.json(
      buildStateResponse(
        ensured.stored,
        availableTextbooks,
        snapshot,
        todayIso,
        ensured.rescheduleNotice
      )
    );
  } catch (err: any) {
    return sendError(
      res,
      500,
      'STUDY_OS_STATE_FAILED',
      'تعذر تحميل حالة نظام التشغيل الدراسي حالياً.',
      err?.message
    );
  }
});

/**
 * POST /api/student/study-os/onboarding
 */
studyOsRouter.post('/onboarding', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const textbookId = String(req.body?.textbookId || '').trim();
    const studentTrack = String(req.body?.studentTrack || 'regular') as StudentTrack;
    const dailyMinutes = Number(req.body?.dailyMinutes || 45) as DailyMinutesOption;
    const examDateIso = String(req.body?.examDateIso || '').trim();

    if (!textbookId) {
      return sendError(res, 400, 'INVALID_TEXTBOOK', 'يرجى اختيار الكتاب المنهجي أولاً.');
    }
    if (!VALID_TRACKS.has(studentTrack)) {
      return sendError(res, 400, 'INVALID_TRACK', 'نوع مسار الدراسة غير صالح.');
    }
    if (!VALID_DAILY_MINUTES.has(dailyMinutes)) {
      return sendError(res, 400, 'INVALID_DAILY_MINUTES', 'الوقت اليومي يجب أن يكون بين 30 و 120 دقيقة.');
    }
    if (!ISO_DATE_RE.test(examDateIso)) {
      return sendError(res, 400, 'INVALID_EXAM_DATE', 'يرجى إدخال تاريخ اختبار وزاري صالح (YYYY-MM-DD).');
    }

    const todayIso = getIraqDateIso();
    const daysAhead = diffDaysIso(todayIso, examDateIso);
    if (daysAhead < 1 || daysAhead > 730) {
      return sendError(
        res,
        400,
        'EXAM_DATE_OUT_OF_RANGE',
        'يجب أن يكون تاريخ الامتحان الوزاري في المستقبل (خلال سنتين من اليوم).'
      );
    }

    const snapshot = await fetchPublishedCurriculumSnapshot(textbookId, false);
    if (!snapshot) {
      return sendError(res, 404, 'TEXTBOOK_NOT_FOUND', 'الكتاب المنهجي المحدد غير متوفر أو غير منشور.');
    }

    const loaded = await loadStudyOsState(user);
    const prev = loaded.state;

    const profile: StudentStudyProfile = {
      textbookId,
      studentTrack,
      dailyMinutes,
      examDateIso,
      onboardingCompleted: true,
      diagnosticCompletedAt: prev?.profile?.textbookId === textbookId ? prev.profile.diagnosticCompletedAt : null,
      lastActiveDateIso: todayIso,
      streakDays: prev?.profile?.streakDays || 1,
    };

    const nextStored: StoredStudyOsState = {
      version: 1,
      profile,
      masteryByUnit: prev?.profile?.textbookId === textbookId ? prev.masteryByUnit : {},
      dailyMissionDateIso: null,
      dailyMissionTasks: [],
      lastRescheduleDateIso: null,
      lastRescheduleMissedDays: null,
      totalPracticeSignals: prev?.totalPracticeSignals || 0,
      updatedAtIso: new Date().toISOString(),
    };

    const gen = generateDailyMission(profile, snapshot.units, nextStored.masteryByUnit, todayIso);
    nextStored.dailyMissionDateIso = todayIso;
    nextStored.dailyMissionTasks = gen.tasks.map((t) => ({
      id: t.id,
      kind: t.kind,
      chapterId: t.chapterId,
      unitId: t.unitId,
      title: t.title,
      subtitle: t.subtitle,
      estimatedMinutes: t.estimatedMinutes,
      priorityReason: t.priorityReason,
      completed: false,
      completedAtIso: null,
    }));

    const saved = await saveStudyOsState(user, nextStored);
    const availableTextbooks = await fetchPublishedTextbooks();
    return res.json(
      buildStateResponse(saved.state, availableTextbooks, snapshot, todayIso, gen.rescheduleNotice)
    );
  } catch (err: any) {
    return sendError(
      res,
      500,
      'ONBOARDING_SAVE_FAILED',
      'تعذر حفظ إعدادات خطتك الدراسية.',
      err?.message
    );
  }
});

/**
 * GET /api/student/study-os/diagnostic?textbookId=...
 */
studyOsRouter.get('/diagnostic', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    let textbookId = String(req.query?.textbookId || '').trim();
    if (!textbookId) {
      const loaded = await loadStudyOsState(user);
      textbookId = loaded.state?.profile?.textbookId || '';
    }
    if (!textbookId) {
      const books = await fetchPublishedTextbooks();
      textbookId = books[0]?.id || '';
    }
    if (!textbookId) {
      return res.json({
        textbookId: '',
        textbookTitle: '',
        estimatedMinutes: 0,
        questions: [],
        sourceMode: 'deterministic',
        emptyReasonAr: 'لا توجد كتب منهجية منشورة بعد. يمكنك بدء الدراسة فور نشر أول فصل.',
      } satisfies DiagnosticResponse);
    }

    const snapshot = await fetchPublishedCurriculumSnapshot(textbookId, true);
    if (!snapshot) {
      return sendError(res, 404, 'TEXTBOOK_NOT_FOUND', 'الكتاب المنهجي المطلوب غير موجود أو غير منشور.');
    }

    if (snapshot.exercises.length === 0) {
      return res.json({
        textbookId: snapshot.textbookId,
        textbookTitle: snapshot.textbookTitle,
        estimatedMinutes: 0,
        questions: [],
        sourceMode: 'deterministic',
        emptyReasonAr:
          'لا توجد تمارين منشورة مع حلول نموذجية في هذا الكتاب بعد. يمكنك تخطّي الاختبار التشخيصي والبدء مباشرة من خطة اليوم.',
      } satisfies DiagnosticResponse);
    }

    const selected = selectDiagnosticExercises(snapshot.exercises, 8);
    const { questions, sourceMode } = await buildDiagnosticQuestionsWithFallback(selected, {
      allowGemini: true,
    });

    // Cache issued answer keys server-side so submit NEVER trusts client correctOptionIndex
    cacheIssuedDiagnosticKeys(
      user.uid,
      snapshot.textbookId,
      questions.map((q) => ({
        exerciseId: q.exerciseId,
        correctOptionIndex: q.correctOptionIndex,
        finalAnswer: q.finalAnswer,
        unitId: q.unitId,
        chapterId: q.chapterId,
        lessonTitle: q.lessonTitle,
      }))
    );

    const payload: DiagnosticResponse = {
      textbookId: snapshot.textbookId,
      textbookTitle: snapshot.textbookTitle,
      estimatedMinutes: Math.max(4, Math.min(10, Math.round(questions.length * 1.25))),
      questions,
      sourceMode,
      emptyReasonAr: null,
    };

    return res.json(payload);
  } catch (err: any) {
    return sendError(
      res,
      500,
      'DIAGNOSTIC_LOAD_FAILED',
      'تعذر تجهيز الاختبار التشخيصي حالياً.',
      err?.message
    );
  }
});

/**
 * POST /api/student/study-os/diagnostic/submit
 */
studyOsRouter.post('/diagnostic/submit', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const textbookId = String(req.body?.textbookId || '').trim();
    const answers = Array.isArray(req.body?.answers)
      ? (req.body.answers as DiagnosticSubmitAnswer[])
      : [];

    if (!textbookId) {
      return sendError(res, 400, 'INVALID_TEXTBOOK', 'معرّف الكتاب مطلوب لتصحيح الاختبار.');
    }
    if (answers.length === 0) {
      return sendError(res, 400, 'EMPTY_ANSWERS', 'لم يتم إرسال أي إجابات للتصحيح.');
    }

    const snapshot = await fetchPublishedCurriculumSnapshot(textbookId, true);
    if (!snapshot) {
      return sendError(res, 404, 'TEXTBOOK_NOT_FOUND', 'الكتاب المنهجي غير متوفر.');
    }

    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);
    const availableTextbooks = await fetchPublishedTextbooks();

    const baseProfile: StudentStudyProfile = loaded.state?.profile?.textbookId === textbookId
      ? { ...loaded.state.profile }
      : {
          textbookId,
          studentTrack: 'regular',
          dailyMinutes: 45,
          examDateIso: addDaysIso(todayIso, 120),
          onboardingCompleted: true,
          diagnosticCompletedAt: null,
          lastActiveDateIso: todayIso,
          streakDays: 1,
        };

    const cachedKeys = getCachedDiagnosticKeys(user.uid, textbookId);
    const exerciseLookup = new Map<string, PublishedExerciseCandidate>();
    for (const ex of snapshot.exercises) exerciseLookup.set(ex.id, ex);

    const unitNodeMap = new Map<string, CurriculumUnitNode>();
    for (const u of snapshot.units) unitNodeMap.set(u.id, u);

    const perUnitAgg = new Map<string, { chapterId: string; title: string; answered: number; correct: number }>();
    let correctCount = 0;
    let gradedCount = 0;

    for (const ans of answers.slice(0, 20)) {
      const exId = String(ans?.exerciseId || '').trim();
      if (!exId) continue;

      const cached = cachedKeys?.get(exId);
      const ex = exerciseLookup.get(exId);
      if (!cached && !ex) continue;

      const expectedIndex = cached
        ? cached.correctOptionIndex
        : buildDeterministicOptionsForExercise(exId, ex!.finalAnswer).correctOptionIndex;

      const unitId = cached?.unitId || ex!.unitId;
      const chapterId = cached?.chapterId || ex!.chapterId;
      const title = cached?.lessonTitle || ex!.lessonTitle;

      const isUnknown = ans.selfAssessed === 'unknown' || ans.selectedOptionIndex === null || ans.selectedOptionIndex === undefined;
      const isCorrect = !isUnknown && Number(ans.selectedOptionIndex) === expectedIndex;

      gradedCount += 1;
      if (isCorrect) correctCount += 1;

      const agg = perUnitAgg.get(unitId) || { chapterId, title, answered: 0, correct: 0 };
      agg.answered += 1;
      if (isCorrect) agg.correct += 1;
      perUnitAgg.set(unitId, agg);
    }

    if (gradedCount === 0) {
      return sendError(res, 400, 'NO_VALID_QUESTIONS', 'لم تتطابق الإجابات مع تمارين منشورة في هذا الكتاب.');
    }

    const nextMasteryMap: Record<string, UnitMasteryRecord> = {
      ...(loaded.state?.masteryByUnit || {}),
    };
    const perUnitResults: DiagnosticPerUnitResult[] = [];

    for (const [unitId, agg] of perUnitAgg.entries()) {
      const prev = nextMasteryMap[unitId];
      const totalAttempts = (prev?.attempts || 0) + agg.answered;
      const totalCorrect = (prev?.correct || 0) + agg.correct;
      const diagPct = clampPct((agg.correct / agg.answered) * 100);
      const blendedPct = prev ? clampPct(prev.masteryPct * 0.4 + diagPct * 0.6) : diagPct;
      const nextReviewIso = nextReviewDateForMastery(blendedPct, todayIso);
      const unitNode = unitNodeMap.get(unitId);

      nextMasteryMap[unitId] = {
        unitId,
        chapterId: agg.chapterId,
        title: agg.title.slice(0, 60),
        masteryPct: blendedPct,
        attempts: totalAttempts,
        correct: totalCorrect,
        lastPracticedIso: todayIso,
        nextReviewIso,
        ministerialWeight: unitNode?.ministerialWeight || 1,
      };

      perUnitResults.push({
        unitId,
        chapterId: agg.chapterId,
        title: agg.title,
        answered: agg.answered,
        correct: agg.correct,
        masteryPct: blendedPct,
        nextReviewIso,
      });
    }

    baseProfile.onboardingCompleted = true;
    baseProfile.diagnosticCompletedAt = new Date().toISOString();
    baseProfile.lastActiveDateIso = todayIso;
    baseProfile.streakDays = Math.max(1, baseProfile.streakDays || 1);

    const gen = generateDailyMission(baseProfile, snapshot.units, nextMasteryMap, todayIso);

    const nextStored: StoredStudyOsState = {
      version: 1,
      profile: baseProfile,
      masteryByUnit: nextMasteryMap,
      dailyMissionDateIso: todayIso,
      dailyMissionTasks: gen.tasks.map((t) => ({
        id: t.id,
        kind: t.kind,
        chapterId: t.chapterId,
        unitId: t.unitId,
        title: t.title,
        subtitle: t.subtitle,
        estimatedMinutes: t.estimatedMinutes,
        priorityReason: t.priorityReason,
        completed: false,
        completedAtIso: null,
      })),
      totalPracticeSignals: (loaded.state?.totalPracticeSignals || 0) + gradedCount,
      updatedAtIso: new Date().toISOString(),
    };

    const saved = await saveStudyOsState(user, nextStored);
    const stateResp = buildStateResponse(
      saved.state,
      availableTextbooks,
      snapshot,
      todayIso,
      gen.rescheduleNotice
    );

    const payload: DiagnosticSubmitResponse = {
      scorePct: clampPct((correctCount / gradedCount) * 100),
      correctCount,
      totalCount: gradedCount,
      expectedScoreBreakdown: stateResp.scoreBreakdown,
      perUnitResults,
      dailyMission: stateResp.dailyMission,
      state: stateResp,
    };

    return res.json(payload);
  } catch (err: any) {
    return sendError(
      res,
      500,
      'DIAGNOSTIC_SUBMIT_FAILED',
      'تعذر تصحيح وحفظ نتيجة الاختبار التشخيصي.',
      err?.message
    );
  }
});

/**
 * POST /api/student/study-os/mission/complete-task
 */
studyOsRouter.post('/mission/complete-task', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const taskId = String(req.body?.taskId || '').trim();
    const performancePct =
      req.body?.performancePct !== undefined ? clampPct(Number(req.body.performancePct)) : undefined;

    if (!taskId) {
      return sendError(res, 400, 'INVALID_TASK_ID', 'معرّف المهمة مطلوب.');
    }

    const loaded = await loadStudyOsState(user);
    if (!loaded.state) {
      return sendError(res, 404, 'STATE_NOT_FOUND', 'يرجى إعداد خطتك الدراسية أولاً.');
    }

    const todayIso = getIraqDateIso();
    const stored = loaded.state;
    const task = stored.dailyMissionTasks.find((t) => t.id === taskId);
    if (!task) {
      return sendError(res, 404, 'TASK_NOT_FOUND', 'المهمة المطلوبة غير موجودة في خطة اليوم.');
    }

    const snapshot = await fetchPublishedCurriculumSnapshot(stored.profile.textbookId, false);
    const unitNode = snapshot?.units.find((u) => u.id === task.unitId);

    const wasCompleted = task.completed;
    task.completed = !wasCompleted;
    task.completedAtIso = task.completed ? new Date().toISOString() : null;

    // Update streak & lastActiveDateIso when completing a task
    if (task.completed) {
      const prevActive = stored.profile.lastActiveDateIso;
      if (prevActive !== todayIso) {
        const gap = prevActive ? diffDaysIso(prevActive, todayIso) : 1;
        stored.profile.streakDays = gap === 1 ? (stored.profile.streakDays || 0) + 1 : 1;
        stored.profile.lastActiveDateIso = todayIso;
      }

      // Gently nudge mastery for the unit when student completes a task
      const prevRec = stored.masteryByUnit[task.unitId];
      const delta = performancePct !== undefined ? performancePct : 78;
      const attempts = (prevRec?.attempts || 0) + 1;
      const correct = (prevRec?.correct || 0) + (delta >= 65 ? 1 : 0);
      const nextMastery = prevRec
        ? clampPct(prevRec.masteryPct * 0.7 + delta * 0.3)
        : clampPct(delta * 0.75);

      stored.masteryByUnit[task.unitId] = {
        unitId: task.unitId,
        chapterId: task.chapterId,
        title: (prevRec?.title || unitNode?.title || task.title).slice(0, 60),
        masteryPct: nextMastery,
        attempts,
        correct,
        lastPracticedIso: todayIso,
        nextReviewIso: nextReviewDateForMastery(nextMastery, todayIso),
        ministerialWeight: unitNode?.ministerialWeight || prevRec?.ministerialWeight || 1,
      };
    }

    const saved = await saveStudyOsState(user, stored);
    const availableTextbooks = await fetchPublishedTextbooks();
    return res.json(buildStateResponse(saved.state, availableTextbooks, snapshot, todayIso, null));
  } catch (err: any) {
    return sendError(
      res,
      500,
      'COMPLETE_TASK_FAILED',
      'تعذر تحديث حالة المهمة اليومية.',
      err?.message
    );
  }
});

/**
 * POST /api/student/study-os/mission/replan
 */
studyOsRouter.post('/mission/replan', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const loaded = await loadStudyOsState(user);
    if (!loaded.state) {
      return sendError(res, 404, 'STATE_NOT_FOUND', 'يرجى إعداد خطتك الدراسية أولاً.');
    }

    const stored = { ...loaded.state, profile: { ...loaded.state.profile } };
    if (req.body?.dailyMinutes !== undefined) {
      const dm = Number(req.body.dailyMinutes) as DailyMinutesOption;
      if (!VALID_DAILY_MINUTES.has(dm)) {
        return sendError(res, 400, 'INVALID_DAILY_MINUTES', 'الوقت اليومي يجب أن يكون 30 أو 45 أو 60 أو 90 أو 120 دقيقة.');
      }
      stored.profile.dailyMinutes = dm;
    }
    if (req.body?.examDateIso !== undefined) {
      const ed = String(req.body.examDateIso).trim();
      if (!ISO_DATE_RE.test(ed)) {
        return sendError(res, 400, 'INVALID_EXAM_DATE', 'صيغة تاريخ الامتحان غير صالحة.');
      }
      stored.profile.examDateIso = ed;
    }
    if (req.body?.studentTrack !== undefined) {
      const tr = String(req.body.studentTrack) as StudentTrack;
      if (!VALID_TRACKS.has(tr)) {
        return sendError(res, 400, 'INVALID_TRACK', 'المسار الدراسي غير صالح.');
      }
      stored.profile.studentTrack = tr;
    }

    const todayIso = getIraqDateIso();
    const snapshot = await fetchPublishedCurriculumSnapshot(stored.profile.textbookId, false);
    const ensured = await ensureTodayMissionAndPersist(user, stored, snapshot, todayIso, true);
    const availableTextbooks = await fetchPublishedTextbooks();

    return res.json(
      buildStateResponse(
        ensured.stored,
        availableTextbooks,
        snapshot,
        todayIso,
        ensured.rescheduleNotice
      )
    );
  } catch (err: any) {
    return sendError(
      res,
      500,
      'REPLAN_FAILED',
      'تعذر إعادة توزيع خطتك اليومية.',
      err?.message
    );
  }
});

/**
 * POST /api/student/study-os/practice-signal
 * Lightweight hook invoked by QuizletStudySuite when student studies Flashcards, Learn, or Test.
 */
studyOsRouter.post('/practice-signal', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const body = (req.body || {}) as Partial<PracticeSignalPayload>;
    const unitId = String(body.unitId || '').trim();
    const chapterId = String(body.chapterId || unitId).trim();
    const isCorrect = Boolean(body.isCorrect);
    const kind = String(body.kind || 'learn');

    if (!unitId) {
      return sendError(res, 400, 'INVALID_UNIT', 'معرّف الدرس أو الفصل مطلوب.');
    }

    const loaded = await loadStudyOsState(user);
    if (!loaded.state) {
      // No Study OS profile configured yet; acknowledge silently without breaking Quizlet suite
      return res.json({ ok: true, skipped: true });
    }

    const stored = loaded.state;
    const todayIso = getIraqDateIso();
    const targetBookId = String(body.textbookId || stored.profile.textbookId || '');
    const snapshot = targetBookId
      ? await fetchPublishedCurriculumSnapshot(targetBookId, false)
      : null;

    // Resolve matching unit node (handles both chapterId-only and specific lesson unitId)
    const unitNode =
      snapshot?.units.find((u) => u.id === unitId) ||
      snapshot?.units.find((u) => u.chapterId === chapterId);
    const canonicalUnitId = unitNode?.id || unitId;

    const prev = stored.masteryByUnit[canonicalUnitId];
    const weight = kind === 'test' ? 0.35 : kind === 'learn' ? 0.25 : 0.18;
    const signalScore = isCorrect ? 92 : 28;
    const nextMastery = prev
      ? clampPct(prev.masteryPct * (1 - weight) + signalScore * weight)
      : clampPct(isCorrect ? 72 : 30);

    stored.masteryByUnit[canonicalUnitId] = {
      unitId: canonicalUnitId,
      chapterId: unitNode?.chapterId || chapterId,
      title: (prev?.title || unitNode?.title || 'درس منهجي').slice(0, 60),
      masteryPct: nextMastery,
      attempts: (prev?.attempts || 0) + 1,
      correct: (prev?.correct || 0) + (isCorrect ? 1 : 0),
      lastPracticedIso: todayIso,
      nextReviewIso: nextReviewDateForMastery(nextMastery, todayIso),
      ministerialWeight: unitNode?.ministerialWeight || prev?.ministerialWeight || 1,
    };

    const prevActive = stored.profile.lastActiveDateIso;
    if (prevActive !== todayIso) {
      const gap = prevActive ? diffDaysIso(prevActive, todayIso) : 1;
      stored.profile.streakDays = gap === 1 ? (stored.profile.streakDays || 0) + 1 : 1;
      stored.profile.lastActiveDateIso = todayIso;
    }
    stored.totalPracticeSignals = (stored.totalPracticeSignals || 0) + 1;

    const saved = await saveStudyOsState(user, stored);
    const { scoreBreakdown } = computeExpectedMinisterialScore(
      stored.profile.textbookId,
      snapshot?.units || [],
      saved.state.masteryByUnit
    );

    return res.json({ ok: true, scoreBreakdown, masteryPct: nextMastery });
  } catch (err: any) {
    return sendError(
      res,
      500,
      'PRACTICE_SIGNAL_FAILED',
      'تعذر تسجيل إشارة التدريب.',
      err?.message
    );
  }
});
