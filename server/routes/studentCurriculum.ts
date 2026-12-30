import express, { Response } from 'express';
import { adminDb } from '../lib/firebaseAdmin';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import { INTERNAL_MEMORY_TITLE } from '../lib/learningMemory';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import {
  IRAQI_MATH_CHAPTERS,
  type StructuredCurriculumTopic,
} from '../../src/lib/curriculum/iraqiMathChapters';
import {
  matchChapterToSupabaseUnit,
  type SupabaseChapterCandidate,
} from '../../shared/quizletCurriculumNormalizer';
import { QA_MEMORY_COLLECTION } from '../services/qaMemoryService';

const TOPICS_COLLECTION = 'curriculum_structured_topics';
const PROGRESS_COLLECTION = 'student_curriculum_progress';
const QUESTIONS_COLLECTION = 'questions';
const ALLOWED_ROLES = ['student', 'teacher', 'admin', 'super_admin'];
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,100}$/;

export const studentCurriculumRouter = express.Router();

studentCurriculumRouter.use(express.json({ limit: '1mb' }));
studentCurriculumRouter.use(authenticateFirebaseUser);
studentCurriculumRouter.use(requireRoles(ALLOWED_ROLES));

export interface QuickCheckScoreRecord {
  score: number;
  total: number;
  updatedAt: string;
}

export interface StudentCurriculumProgressState {
  completedTopicIds: string[];
  bookmarkedTopicIds: string[];
  flashcardRatings: Record<string, 'know' | 'review'>;
  quickCheckScores: Record<string, QuickCheckScoreRecord>;
  lastVisitedTopicId?: string;
  lastVisitedChapterId?: string;
  updatedAt?: string;
}

export interface StudentPublicQaItem {
  id: string;
  question: string;
  answerMarkdown: string;
  chapterId?: string;
  chapterTitle?: string;
  lessonTitle?: string;
  hitCount: number;
  isVerified: boolean;
  verifiedByName?: string;
  hasMathTokens: boolean;
  lastAskedAt: string;
}

export interface StudentQuickCheckItem {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
  sourceLabel?: string;
  isMinisterial?: boolean;
  sourceType: 'bank' | 'formula' | 'example';
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function mapDocToTopic(id: string, data: Record<string, any>): StructuredCurriculumTopic {
  const chapterMeta = IRAQI_MATH_CHAPTERS.find((c) => c.id === data.chapterId);
  return {
    id,
    chapterId: String(data.chapterId || 'chapter-1'),
    chapterTitle: String(data.chapterTitle || chapterMeta?.title || 'الفصل الدراسي'),
    title: String(data.title || 'موضوع دراسي'),
    summary: String(data.summary || ''),
    order: typeof data.order === 'number' && Number.isFinite(data.order) ? data.order : 0,
    solvedExamples: Array.isArray(data.solvedExamples) ? data.solvedExamples : [],
    flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
    videoWalkthrough: data.videoWalkthrough || null,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

function emptyProgress(): StudentCurriculumProgressState {
  return {
    completedTopicIds: [],
    bookmarkedTopicIds: [],
    flashcardRatings: {},
    quickCheckScores: {},
  };
}

function sanitizeProgress(raw: Record<string, any> | undefined): StudentCurriculumProgressState {
  if (!raw) return emptyProgress();
  const completedTopicIds = Array.isArray(raw.completedTopicIds)
    ? Array.from(new Set(raw.completedTopicIds.filter((x): x is string => typeof x === 'string' && SAFE_ID_RE.test(x)))).slice(0, 500)
    : [];
  const bookmarkedTopicIds = Array.isArray(raw.bookmarkedTopicIds)
    ? Array.from(new Set(raw.bookmarkedTopicIds.filter((x): x is string => typeof x === 'string' && SAFE_ID_RE.test(x)))).slice(0, 500)
    : [];

  const flashcardRatings: Record<string, 'know' | 'review'> = {};
  if (raw.flashcardRatings && typeof raw.flashcardRatings === 'object') {
    for (const [k, v] of Object.entries(raw.flashcardRatings).slice(0, 1000)) {
      if (SAFE_ID_RE.test(k) && (v === 'know' || v === 'review')) {
        flashcardRatings[k] = v;
      }
    }
  }

  const quickCheckScores: Record<string, QuickCheckScoreRecord> = {};
  if (raw.quickCheckScores && typeof raw.quickCheckScores === 'object') {
    for (const [k, v] of Object.entries(raw.quickCheckScores).slice(0, 500)) {
      if (SAFE_ID_RE.test(k) && v && typeof v === 'object') {
        const obj = v as Record<string, unknown>;
        const score = Math.max(0, Math.min(50, Math.round(Number(obj.score) || 0)));
        const total = Math.max(1, Math.min(50, Math.round(Number(obj.total) || 1)));
        quickCheckScores[k] = {
          score: Math.min(score, total),
          total,
          updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
        };
      }
    }
  }

  return {
    completedTopicIds,
    bookmarkedTopicIds,
    flashcardRatings,
    quickCheckScores,
    ...(typeof raw.lastVisitedTopicId === 'string' && SAFE_ID_RE.test(raw.lastVisitedTopicId)
      ? { lastVisitedTopicId: raw.lastVisitedTopicId }
      : {}),
    ...(typeof raw.lastVisitedChapterId === 'string' && SAFE_ID_RE.test(raw.lastVisitedChapterId)
      ? { lastVisitedChapterId: raw.lastVisitedChapterId }
      : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

function estimateTopicMastery(
  topic: StructuredCurriculumTopic,
  progress: StudentCurriculumProgressState
): number {
  const isCompleted = progress.completedTopicIds.includes(topic.id);
  const fcIds = (topic.flashcards || []).map((f) => f.id);
  const knownCards = fcIds.filter((id) => progress.flashcardRatings[id] === 'know').length;
  const fcRatio = fcIds.length > 0 ? knownCards / fcIds.length : null;
  const qc = progress.quickCheckScores[topic.id];
  const qcRatio = qc && qc.total > 0 ? qc.score / qc.total : null;

  let weightedSum = 0;
  let totalWeight = 0;

  weightedSum += (isCompleted ? 1 : 0) * 0.4;
  totalWeight += 0.4;

  if (fcRatio !== null) {
    weightedSum += fcRatio * 0.25;
    totalWeight += 0.25;
  }
  if (qcRatio !== null) {
    weightedSum += qcRatio * 0.35;
    totalWeight += 0.35;
  }

  if (totalWeight <= 0) return 0;
  return Math.round((weightedSum / totalWeight) * 100);
}

function normalizeArabicTokens(raw: string): Set<string> {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ');
  const stopWords = new Set(['في', 'من', 'على', 'الى', 'عن', 'مع', 'ما', 'هل', 'هو', 'هي', 'هذا', 'هذه', 'التي', 'الذي', 'او', 'ثم', 'كل', 'بين', 'درس', 'الفصل', 'الاول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس']);
  return new Set(
    cleaned
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !stopWords.has(t))
  );
}

interface PublishedSupabaseChapterIndex {
  status: 'ready' | 'not_configured' | 'error';
  candidates: SupabaseChapterCandidate[];
  errorMessage?: string;
}

async function fetchPublishedSupabaseChapterIndex(): Promise<PublishedSupabaseChapterIndex> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return { status: 'not_configured', candidates: [] };
  }

  try {
    const [unitsRes, booksRes] = await Promise.all([
      supabase
        .from('textbook_units')
        .select('id, textbook_id, parent_unit_id, unit_code, unit_type, title, summary, order_index, status')
        .eq('status', 'published')
        .order('order_index', { ascending: true }),
      supabase
        .from('textbooks')
        .select('id, title, is_active, status'),
    ]);

    if (unitsRes.error) {
      console.error('[StudentCurriculum] supabase units query failed:', unitsRes.error.message);
      return {
        status: 'error',
        candidates: [],
        errorMessage: 'تعذر جلب فصول الدراسة التفاعلية (Quizlet) من قاعدة البيانات.',
      };
    }

    const activeBookTitles = new Map<string, string>();
    if (!booksRes.error) {
      for (const b of (booksRes.data || []) as Array<{ id: string; title: string; is_active?: boolean; status?: string }>) {
        if (b.is_active !== false && b.status !== 'archived') {
          activeBookTitles.set(b.id, b.title || '');
        }
      }
    }

    const allUnits = ((unitsRes.data || []) as Array<{
      id: string;
      textbook_id: string;
      parent_unit_id: string | null;
      unit_code: string | null;
      unit_type: string;
      title: string;
      summary: string | null;
      order_index: number | null;
    }>).filter((u) => activeBookTitles.size === 0 || activeBookTitles.has(u.textbook_id));

    const chapterUnits = allUnits.filter((u) => u.unit_type === 'chapter' || !u.parent_unit_id);
    if (chapterUnits.length === 0) {
      return { status: 'ready', candidates: [] };
    }

    // Build unit -> root chapter map so child lessons count toward their parent chapter
    const unitParent = new Map<string, string | null>();
    for (const u of allUnits) {
      unitParent.set(u.id, u.parent_unit_id);
    }
    const chapterIdSet = new Set(chapterUnits.map((c) => c.id));
    const resolveRootChapterId = (unitId: string | null | undefined): string | null => {
      if (!unitId) return null;
      let cur: string | null | undefined = unitId;
      let guard = 0;
      while (cur && guard < 10) {
        if (chapterIdSet.has(cur)) return cur;
        cur = unitParent.get(cur);
        guard += 1;
      }
      return null;
    };

    const bookIds = Array.from(new Set(chapterUnits.map((c) => c.textbook_id)));
    const [exRes, fcRes, chRes] = await Promise.all([
      supabase
        .from('exercises')
        .select('id, unit_id, is_ministerial')
        .in('textbook_id', bookIds)
        .eq('status', 'published'),
      supabase
        .from('study_flashcards')
        .select('id, unit_id')
        .in('textbook_id', bookIds)
        .eq('status', 'published'),
      supabase
        .from('source_chunks')
        .select('id, unit_id, title')
        .in('textbook_id', bookIds)
        .eq('status', 'published')
        .neq('title', INTERNAL_MEMORY_TITLE),
    ]);

    if (exRes.error || fcRes.error || chRes.error) {
      console.error('[StudentCurriculum] supabase content counts failed:', {
        exercises: exRes.error?.message,
        flashcards: fcRes.error?.message,
        chunks: chRes.error?.message,
      });
    }

    const exCount = new Map<string, number>();
    const minCount = new Map<string, number>();
    const fcCount = new Map<string, number>();
    const chunkCount = new Map<string, number>();

    for (const e of (exRes.data || []) as Array<{ unit_id: string | null; is_ministerial?: boolean }>) {
      const root = resolveRootChapterId(e.unit_id);
      if (!root) continue;
      exCount.set(root, (exCount.get(root) || 0) + 1);
      if (e.is_ministerial) minCount.set(root, (minCount.get(root) || 0) + 1);
    }
    for (const f of (fcRes.data || []) as Array<{ unit_id: string | null }>) {
      const root = resolveRootChapterId(f.unit_id);
      if (!root) continue;
      fcCount.set(root, (fcCount.get(root) || 0) + 1);
    }
    for (const c of (chRes.data || []) as Array<{ unit_id: string | null }>) {
      const root = resolveRootChapterId(c.unit_id);
      if (!root) continue;
      chunkCount.set(root, (chunkCount.get(root) || 0) + 1);
    }

    const candidates: SupabaseChapterCandidate[] = chapterUnits.map((c) => ({
      id: c.id,
      textbook_id: c.textbook_id,
      textbook_title: activeBookTitles.get(c.textbook_id) || null,
      unit_code: c.unit_code || null,
      title: c.title,
      summary: c.summary || null,
      order_index: c.order_index ?? 0,
      exercise_count: exCount.get(c.id) || 0,
      ministerial_count: minCount.get(c.id) || 0,
      flashcards_count: fcCount.get(c.id) || 0,
      chunks_count: chunkCount.get(c.id) || 0,
    }));

    return { status: 'ready', candidates };
  } catch (err: any) {
    console.error('[StudentCurriculum] supabase index exception:', err?.message || err);
    return {
      status: 'error',
      candidates: [],
      errorMessage: 'تعذر الاتصال بفصول الدراسة التفاعلية حالياً.',
    };
  }
}

studentCurriculumRouter.get('/overview', async (req: AuthenticatedRequest, res: Response) => {
  const uid = String(req.user?.uid || '');

  try {
    const [firestoreResult, supaIndex] = await Promise.all([
      adminDb
        ? Promise.all([
            adminDb.collection(TOPICS_COLLECTION).get(),
            uid ? adminDb.collection(PROGRESS_COLLECTION).doc(uid).get() : Promise.resolve(null),
          ])
        : Promise.resolve(null),
      fetchPublishedSupabaseChapterIndex(),
    ]);

    const allTopics = firestoreResult
      ? firestoreResult[0].docs
          .map((doc) => mapDocToTopic(doc.id, doc.data() || {}))
          .sort((a, b) => a.order - b.order)
      : [];

    const progress = sanitizeProgress(
      firestoreResult && firestoreResult[1]?.exists ? firestoreResult[1].data() : undefined
    );

    let totalTopics = 0;
    let completedTopics = 0;
    let totalSolvedProblems = 0;
    let totalFlashcards = 0;
    let masterySum = 0;

    const chapters = IRAQI_MATH_CHAPTERS.map((ch) => {
      const chTopics = allTopics.filter((t) => t.chapterId === ch.id);
      const chCompleted = chTopics.filter((t) => progress.completedTopicIds.includes(t.id)).length;
      const chSolved = chTopics.reduce((acc, t) => acc + (t.solvedExamples?.length || 0), 0);
      const chMinisterial = chTopics.reduce(
        (acc, t) =>
          acc + (t.solvedExamples || []).filter((ex) => Boolean(ex.ministerialYear?.trim())).length,
        0
      );
      const chFlashcards = chTopics.reduce((acc, t) => acc + (t.flashcards?.length || 0), 0);
      const chVideos = chTopics.filter((t) => Boolean(t.videoWalkthrough?.url)).length;
      const progressPercent =
        chTopics.length > 0 ? Math.round((chCompleted / chTopics.length) * 100) : 0;
      const estimatedMastery =
        chTopics.length > 0
          ? Math.round(
              chTopics.reduce((sum, t) => sum + estimateTopicMastery(t, progress), 0) /
                chTopics.length
            )
          : 0;

      const matchedSupa = matchChapterToSupabaseUnit(ch, supaIndex.candidates);
      const studyExerciseCount = matchedSupa?.exercise_count || 0;
      const studyMinisterialCount = matchedSupa?.ministerial_count || 0;
      const studyFlashcardsCount = matchedSupa?.flashcards_count || 0;
      const studyChunksCount = matchedSupa?.chunks_count || 0;
      const hasQuizletSuite = Boolean(
        matchedSupa && (studyExerciseCount > 0 || studyFlashcardsCount > 0 || studyChunksCount > 0)
      );

      totalTopics += chTopics.length;
      completedTopics += chCompleted;
      totalSolvedProblems += Math.max(chSolved, studyExerciseCount);
      totalFlashcards += Math.max(chFlashcards, studyFlashcardsCount);
      masterySum += estimatedMastery * chTopics.length;

      return {
        ...ch,
        topicCount: chTopics.length,
        completedTopicCount: chCompleted,
        solvedProblemsCount: Math.max(chSolved, studyExerciseCount),
        ministerialProblemsCount: Math.max(chMinisterial, studyMinisterialCount),
        flashcardsCount: Math.max(chFlashcards, studyFlashcardsCount),
        hasVideoCount: chVideos,
        progressPercent,
        estimatedMastery,
        linkedStudyChapterId: matchedSupa?.id || null,
        linkedTextbookId: matchedSupa?.textbook_id || null,
        linkedTextbookTitle: matchedSupa?.textbook_title || null,
        hasQuizletSuite,
        studyExerciseCount,
        studyFlashcardsCount,
        studyChunksCount,
        topicsPreview: chTopics.slice(0, 4).map((t) => ({
          id: t.id,
          title: t.title,
          solvedCount: t.solvedExamples?.length || 0,
          flashcardsCount: t.flashcards?.length || 0,
          isCompleted: progress.completedTopicIds.includes(t.id),
        })),
      };
    });

    const overallMastery = totalTopics > 0 ? Math.round(masterySum / totalTopics) : 0;

    return res.json({
      chapters,
      progress,
      summary: {
        totalTopics,
        completedTopics,
        totalSolvedProblems,
        totalFlashcards,
        overallMastery,
        bookmarkedCount: progress.bookmarkedTopicIds.length,
      },
      dataSourceReady: Boolean(adminDb) || supaIndex.status === 'ready',
      supabaseStatus: supaIndex.status,
      studyDataWarning: supaIndex.errorMessage || null,
    });
  } catch (err) {
    console.error('[StudentCurriculum GET /overview] error:', err);
    return res.status(500).json({ error: 'تعذر تحميل نظرة المنهج الدراسي حالياً.' });
  }
});

studentCurriculumRouter.get('/chapters/:chapterId', async (req: AuthenticatedRequest, res: Response) => {
  const chapterId = cleanText(req.params.chapterId, 60);
  const chapter = IRAQI_MATH_CHAPTERS.find((c) => c.id === chapterId);
  if (!chapter) {
    return res.status(404).json({ error: 'لم يتم العثور على الفصل المطلوب.' });
  }

  const uid = String(req.user?.uid || '');

  try {
    const [firestoreResult, supaIndex] = await Promise.all([
      adminDb
        ? Promise.all([
            adminDb.collection(TOPICS_COLLECTION).where('chapterId', '==', chapter.id).get(),
            uid ? adminDb.collection(PROGRESS_COLLECTION).doc(uid).get() : Promise.resolve(null),
          ])
        : Promise.resolve(null),
      fetchPublishedSupabaseChapterIndex(),
    ]);

    const topics = firestoreResult
      ? firestoreResult[0].docs
          .map((doc) => mapDocToTopic(doc.id, doc.data() || {}))
          .sort((a, b) => {
            if (a.order !== b.order) return a.order - b.order;
            return (a.createdAt || '').localeCompare(b.createdAt || '');
          })
      : [];

    const progress = sanitizeProgress(
      firestoreResult && firestoreResult[1]?.exists ? firestoreResult[1].data() : undefined
    );

    const matchedSupa = matchChapterToSupabaseUnit(chapter, supaIndex.candidates);
    const hasSupaContent = Boolean(
      matchedSupa &&
        ((matchedSupa.exercise_count || 0) > 0 ||
          (matchedSupa.flashcards_count || 0) > 0 ||
          (matchedSupa.chunks_count || 0) > 0)
    );

    return res.json({
      chapter,
      topics,
      progress,
      dataSourceReady: Boolean(adminDb) || supaIndex.status === 'ready',
      linkedStudyChapterId: hasSupaContent && matchedSupa ? matchedSupa.id : null,
      linkedTextbookId: hasSupaContent && matchedSupa ? matchedSupa.textbook_id : null,
      linkedTextbookTitle: hasSupaContent && matchedSupa ? matchedSupa.textbook_title || null : null,
      supabaseStatus:
        supaIndex.status === 'ready'
          ? hasSupaContent
            ? 'ready'
            : 'missing'
          : supaIndex.status,
      supabaseError: supaIndex.errorMessage || null,
    });
  } catch (err) {
    console.error('[StudentCurriculum GET /chapters/:chapterId] error:', err);
    return res.status(500).json({ error: 'تعذر تحميل مواضيع الفصل الدراسي.' });
  }
});

studentCurriculumRouter.get('/topics/:topicId/qa', async (req: AuthenticatedRequest, res: Response) => {
  if (!adminDb) {
    return res.json({ items: [] });
  }

  const topicId = cleanText(req.params.topicId, 80);
  const chapterId = cleanText(req.query.chapterId, 60);
  const topicTitle = cleanText(req.query.topicTitle, 200);

  try {
    const col = adminDb.collection(QA_MEMORY_COLLECTION);
    const snap = chapterId
      ? await col.where('chapterId', '==', chapterId).limit(40).get()
      : await col.limit(60).get();

    const topicTokens = normalizeArabicTokens(topicTitle);
    const scored: { item: StudentPublicQaItem; relevance: number }[] = [];

    for (const doc of snap.docs) {
      const data = doc.data() || {};
      if (data.status === 'disabled' || data.status === 'flagged') continue;
      if (!data.originalQuestion || !data.answerMarkdown) continue;

      const qText = String(data.originalQuestion || '');
      const lessonTitle = data.lessonTitle ? String(data.lessonTitle) : '';
      const qTokens = normalizeArabicTokens(`${qText} ${lessonTitle}`);

      let overlap = 0;
      for (const tk of topicTokens) {
        if (qTokens.has(tk)) overlap += 1;
      }

      const exactLessonMatch =
        topicId && (String(data.lessonId || '') === topicId || lessonTitle === topicTitle);

      const relevance =
        (exactLessonMatch ? 10 : 0) +
        overlap * 2 +
        (data.status === 'teacher_verified' ? 4 : 0) +
        Math.min(5, Math.log10(Number(data.hitCount || 1) + 1) * 2);

      if (chapterId && String(data.chapterId || '') !== chapterId && overlap === 0 && !exactLessonMatch) {
        continue;
      }

      scored.push({
        relevance,
        item: {
          id: doc.id,
          question: qText,
          answerMarkdown: String(data.answerMarkdown || ''),
          chapterId: data.chapterId ? String(data.chapterId) : undefined,
          chapterTitle: data.chapterTitle ? String(data.chapterTitle) : undefined,
          lessonTitle: lessonTitle || undefined,
          hitCount: Math.max(1, Number(data.hitCount || 1)),
          isVerified: data.status === 'teacher_verified',
          verifiedByName:
            data.status === 'teacher_verified' && data.verifiedByName
              ? String(data.verifiedByName)
              : undefined,
          hasMathTokens: Boolean(data.hasMathTokens),
          lastAskedAt: String(data.lastAskedAt || data.updatedAt || data.createdAt || ''),
        },
      });
    }

    scored.sort((a, b) => {
      if (a.item.isVerified !== b.item.isVerified) return a.item.isVerified ? -1 : 1;
      if (b.relevance !== a.relevance) return b.relevance - a.relevance;
      return b.item.hitCount - a.item.hitCount;
    });

    return res.json({
      items: scored.slice(0, 12).map((s) => s.item),
    });
  } catch (err) {
    console.error('[StudentCurriculum GET /topics/:topicId/qa] error:', err);
    return res.status(500).json({ error: 'تعذر تحميل أسئلة الطلبة الموثّقة لهذا الدرس.' });
  }
});

studentCurriculumRouter.get('/topics/:topicId/quick-check', async (req: AuthenticatedRequest, res: Response) => {
  if (!adminDb) {
    return res.json({ items: [] });
  }

  const topicId = cleanText(req.params.topicId, 80);
  const chapterId = cleanText(req.query.chapterId, 60);

  try {
    const items: StudentQuickCheckItem[] = [];

    if (chapterId) {
      try {
        const qSnap = await adminDb
          .collection(QUESTIONS_COLLECTION)
          .where('chapterId', '==', chapterId)
          .limit(25)
          .get();

        const mcqCandidates = qSnap.docs
          .map((d) => ({ id: d.id, data: d.data() || {} }))
          .filter(({ data }) => {
            const opts = Array.isArray(data.options) ? data.options.filter((o: any) => typeof o === 'string' && o.trim()) : [];
            return data.questionText && opts.length >= 2 && typeof data.correctAnswer === 'string';
          })
          .slice(0, 5);

        for (const { id, data } of mcqCandidates) {
          const opts: string[] = data.options.map((o: any) => String(o));
          let correctIdx = opts.findIndex((o) => o.trim() === String(data.correctAnswer).trim());
          if (correctIdx < 0) {
            const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, أ: 0, ب: 1, ج: 2, د: 3 };
            const mapped = letterMap[String(data.correctAnswer).trim().toUpperCase()];
            correctIdx = typeof mapped === 'number' && mapped < opts.length ? mapped : 0;
          }
          const diff = data.difficulty === 'easy' || data.difficulty === 'hard' ? data.difficulty : 'medium';
          items.push({
            id,
            prompt: String(data.questionText),
            options: opts,
            correctIndex: correctIdx,
            explanation: String(data.explanation || data.solution || 'راجع خطوات الحل في تبويب الحلول خطوة بخطوة.'),
            difficulty: diff,
            sourceLabel: data.sourceYear
              ? `وزاري ${data.sourceYear}${data.sourceRound ? ` ${data.sourceRound}` : ''}`
              : data.source
                ? String(data.source)
                : undefined,
            isMinisterial: Boolean(data.isMinisterial),
            sourceType: 'bank',
          });
        }
      } catch {
        // Silently fall back to topic's own curated flashcards below
      }
    }

    if (items.length < 3 && SAFE_ID_RE.test(topicId)) {
      const topicDoc = await adminDb.collection(TOPICS_COLLECTION).doc(topicId).get();
      if (topicDoc.exists) {
        const topic = mapDocToTopic(topicDoc.id, topicDoc.data() || {});
        const validCards = (topic.flashcards || []).filter((f) => f.front && f.backLatex);
        if (validCards.length >= 2) {
          const needed = Math.min(4 - items.length, validCards.length);
          for (let i = 0; i < needed; i++) {
            const card = validCards[i];
            const distractors = validCards
              .filter((c) => c.id !== card.id)
              .slice(0, 3)
              .map((c) => c.backLatex);
            const options = [...distractors];
            const insertAt = i % (options.length + 1);
            options.splice(insertAt, 0, card.backLatex);

            items.push({
              id: `fc-check-${card.id}`,
              prompt: `اختر الصيغة أو القانون الصحيح لـ: ${card.front}`,
              options,
              correctIndex: insertAt,
              explanation: card.example
                ? `الصيغة الصحيحة هي $${card.backLatex.replace(/^\$+|\$+$/g, '')}$. مثال تطبيقي: ${card.example}`
                : `الصيغة المعتمدة هي $${card.backLatex.replace(/^\$+|\$+$/g, '')}$.`,
              difficulty: 'medium',
              sourceLabel: 'اختبار سريع من قوانين الدرس',
              sourceType: 'formula',
            });
          }
        }
      }
    }

    return res.json({ items: items.slice(0, 5) });
  } catch (err) {
    console.error('[StudentCurriculum GET /topics/:topicId/quick-check] error:', err);
    return res.status(500).json({ error: 'تعذر تجهيز الاختبار السريع لهذا الدرس.' });
  }
});

studentCurriculumRouter.post('/progress', async (req: AuthenticatedRequest, res: Response) => {
  const uid = String(req.user?.uid || '');
  if (!uid) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول لحفظ تقدمك الدراسي.' });
  }
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة حفظ التقدم غير متاحة مؤقتاً.' });
  }

  try {
    const docRef = adminDb.collection(PROGRESS_COLLECTION).doc(uid);
    const snap = await docRef.get();
    const current = sanitizeProgress(snap.exists ? snap.data() : undefined);

    const action = cleanText(req.body?.action, 40);
    const topicId = cleanText(req.body?.topicId, 80);
    const chapterId = cleanText(req.body?.chapterId, 60);
    const nowIso = new Date().toISOString();

    if (action === 'toggle_complete' && SAFE_ID_RE.test(topicId)) {
      const exists = current.completedTopicIds.includes(topicId);
      current.completedTopicIds = exists
        ? current.completedTopicIds.filter((id) => id !== topicId)
        : [...current.completedTopicIds, topicId];
    } else if (action === 'toggle_bookmark' && SAFE_ID_RE.test(topicId)) {
      const exists = current.bookmarkedTopicIds.includes(topicId);
      current.bookmarkedTopicIds = exists
        ? current.bookmarkedTopicIds.filter((id) => id !== topicId)
        : [...current.bookmarkedTopicIds, topicId];
    } else if (action === 'rate_flashcard') {
      const cardId = cleanText(req.body?.cardId, 80);
      const rating = req.body?.rating === 'know' || req.body?.rating === 'review' ? req.body.rating : null;
      if (!SAFE_ID_RE.test(cardId) || !rating) {
        return res.status(400).json({ error: 'بيانات تقييم البطاقة غير صالحة.' });
      }
      current.flashcardRatings[cardId] = rating;
    } else if (action === 'record_quick_check' && SAFE_ID_RE.test(topicId)) {
      const total = Math.max(1, Math.min(50, Math.round(Number(req.body?.total) || 1)));
      const score = Math.max(0, Math.min(total, Math.round(Number(req.body?.score) || 0)));
      current.quickCheckScores[topicId] = {
        score,
        total,
        updatedAt: nowIso,
      };
    } else if (action === 'visit_topic' && SAFE_ID_RE.test(topicId)) {
      current.lastVisitedTopicId = topicId;
      if (SAFE_ID_RE.test(chapterId)) {
        current.lastVisitedChapterId = chapterId;
      }
    } else {
      return res.status(400).json({ error: 'إجراء حفظ التقدم غير مدعوم.' });
    }

    current.updatedAt = nowIso;
    await docRef.set(current, { merge: true });

    return res.json({ progress: current });
  } catch (err) {
    console.error('[StudentCurriculum POST /progress] error:', err);
    return res.status(500).json({ error: 'تعذر حفظ تقدمك الدراسي حالياً.' });
  }
});
