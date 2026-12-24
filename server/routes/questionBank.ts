import express from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../lib/firebaseAdmin';
import { isSuperAdminEmail } from '../lib/superAdmin';
import { authenticateFirebaseUser, AuthenticatedRequest } from '../middleware/auth';

export const questionBankRouter = express.Router();
questionBankRouter.use(authenticateFirebaseUser);

const ROUND_LABELS: Record<string, string> = {
  first: 'الدور الأول',
  second: 'الدور الثاني',
  third: 'الدور الثالث',
  preliminary: 'التمهيدي',
  supplementary: 'الدور التكميلي',
};

function normalizeText(val: any): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function isStaffUser(uid: string, email?: string, emailVerified?: boolean): Promise<boolean> {
  if (!adminDb) return false;
  if (isSuperAdminEmail(email, emailVerified)) return true;
  const roleDoc = await adminDb.collection('userRoles').doc(uid).get();
  if (!roleDoc.exists) return false;
  const role = roleDoc.data()?.role;
  return ['super_admin', 'admin', 'teacher', 'supervisor', 'editor'].includes(role);
}

function sanitizeQuestionForStudent(q: any, seedStr: string) {
  const copy = { ...q };

  if (copy.questionType === 'matching' && Array.isArray(copy.matchingPairs)) {
    copy.matchingLefts = copy.matchingPairs.map((p: any) => p.left);
    copy.matchingRights = deterministicShuffle(
      copy.matchingPairs.map((p: any) => p.right),
      seedStr + '_matching_' + (copy.id || '')
    );
  }
  if (copy.questionType === 'ordering') {
    const baseItems =
      Array.isArray(copy.orderingItems) && copy.orderingItems.length > 0
        ? copy.orderingItems
        : Array.isArray(copy.correctAnswer)
        ? copy.correctAnswer
        : [];
    copy.orderingShuffled = deterministicShuffle(baseItems, seedStr + '_ordering_' + (copy.id || ''));
  }

  delete copy.correctAnswer;
  delete copy.acceptedAnswers;
  delete copy.solution;
  delete copy.structuredSolution;
  delete copy.explanation;
  delete copy.hints;
  delete copy.commonMistakeGuidance;
  delete copy.rubricSteps;
  delete copy.matchingPairs;
  delete copy.orderingItems;

  return copy;
}

function gradePracticeQuestion(
  q: any,
  body: { userAnswer?: any; matchingAnswer?: Record<string, string>; orderingAnswer?: string[] }
): boolean {
  const qType = String(q.questionType || 'multiple_choice');

  if (qType === 'matching') {
    const pairs: Array<{ left: string; right: string }> = Array.isArray(q.matchingPairs) ? q.matchingPairs : [];
    const studentMap = body.matchingAnswer && typeof body.matchingAnswer === 'object' ? body.matchingAnswer : null;
    if (!studentMap || pairs.length === 0) return false;
    return pairs.every((pair) => normalizeText(studentMap[pair.left]) === normalizeText(pair.right));
  }

  if (qType === 'ordering') {
    const expected: string[] =
      Array.isArray(q.orderingItems) && q.orderingItems.length > 0
        ? q.orderingItems
        : Array.isArray(q.correctAnswer)
        ? q.correctAnswer
        : [];
    const studentSeq: string[] = Array.isArray(body.orderingAnswer)
      ? body.orderingAnswer
      : Array.isArray(body.userAnswer)
      ? body.userAnswer
      : [];
    if (expected.length === 0 || studentSeq.length !== expected.length) return false;
    return expected.every((item, idx) => normalizeText(studentSeq[idx]) === normalizeText(item));
  }

  const submittedVal = Array.isArray(body.userAnswer) ? body.userAnswer[0] : body.userAnswer;
  const normSub = normalizeText(submittedVal);
  if (!normSub) return false;

  const acceptedList: string[] = [];
  if (Array.isArray(q.correctAnswer)) {
    q.correctAnswer.forEach((a: any) => acceptedList.push(normalizeText(a)));
  } else if (q.correctAnswer !== undefined && q.correctAnswer !== null) {
    acceptedList.push(normalizeText(q.correctAnswer));
  }
  if (Array.isArray(q.acceptedAnswers)) {
    q.acceptedAnswers.forEach((a: any) => acceptedList.push(normalizeText(a)));
  }

  if (qType === 'numerical') {
    const numSub = Number(String(submittedVal).trim());
    if (!Number.isNaN(numSub)) {
      for (const acc of acceptedList) {
        const numAcc = Number(acc);
        if (!Number.isNaN(numAcc) && Math.abs(numSub - numAcc) <= 0.01) {
          return true;
        }
      }
    }
  }

  return acceptedList.some((acc) => acc && acc === normSub);
}

// ---------------------------------------------------------------------------
// GET /api/question-bank — List questions (Answer-protected for students)
// ---------------------------------------------------------------------------
questionBankRouter.get('/', async (req: AuthenticatedRequest, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

  try {
    const staff = await isStaffUser(req.user.uid, req.user.email);
    const {
      chapterId,
      unitId,
      lessonId,
      topic,
      difficulty,
      questionType,
      isMinisterial,
      status,
      tags,
      gradeId,
      branchId,
      subjectId,
      termId,
      editionId,
    } = req.query;

    let q: FirebaseFirestore.Query = adminDb.collection('questionBank');
    if (chapterId) q = q.where('chapterId', '==', String(chapterId));
    if (unitId) q = q.where('unitId', '==', String(unitId));
    if (lessonId) q = q.where('lessonId', '==', String(lessonId));
    if (topic) q = q.where('topic', '==', String(topic));
    if (difficulty) q = q.where('difficulty', '==', String(difficulty));
    if (questionType) q = q.where('questionType', '==', String(questionType));

    if (isMinisterial === 'true') q = q.where('isMinisterial', '==', true);
    else if (isMinisterial === 'false') q = q.where('isMinisterial', '==', false);

    if (!staff) {
      q = q.where('status', '==', 'published');
    } else if (status) {
      q = q.where('status', '==', String(status));
    }

    const snap = await q.get();
    let items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

    if (gradeId) items = items.filter((item) => item.gradeId === String(gradeId));
    if (branchId) items = items.filter((item) => item.branchId === String(branchId));
    if (subjectId) items = items.filter((item) => item.subjectId === String(subjectId));
    if (termId) items = items.filter((item) => item.termId === String(termId));
    if (editionId) items = items.filter((item) => item.editionId === String(editionId));

    if (tags) {
      const requestedTags = String(tags)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (requestedTags.length > 0) {
        items = items.filter((item) => Array.isArray(item.tags) && item.tags.some((t: string) => requestedTags.includes(t)));
      }
    }

    if (!staff) {
      items = items
        .filter((item) => item.status === 'published' && item.examOnly !== true)
        .map((item) => sanitizeQuestionForStudent(item, req.user.uid));
    }

    return res.json(items);
  } catch (error: any) {
    console.error('Error listing questionBank:', error);
    return res.status(500).json({ error: 'تعذر جلب أسئلة بنك الأسئلة.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/question-bank/ministerial-analytics — Safe aggregated stats
// ---------------------------------------------------------------------------
questionBankRouter.get('/ministerial-analytics', async (req: AuthenticatedRequest, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

  try {
    const staff = await isStaffUser(req.user.uid, req.user.email);
    const includeUnpublished = staff && req.query.includeUnpublished === 'true';

    const qBankQuery = includeUnpublished
      ? adminDb.collection('questionBank').where('isMinisterial', '==', true)
      : adminDb.collection('questionBank').where('isMinisterial', '==', true).where('status', '==', 'published');

    const papersQuery = includeUnpublished
      ? adminDb.collection('ministerialPapers')
      : adminDb.collection('ministerialPapers').where('status', '==', 'published');

    const [qSnap, mSnap, papersSnap, chaptersSnap] = await Promise.all([
      qBankQuery.get(),
      adminDb.collection('ministerialQuestions').get(),
      papersQuery.get(),
      adminDb.collection('chapters').get(),
    ]);

    const rawQuestions = qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    const questions = includeUnpublished
      ? rawQuestions
      : rawQuestions.filter((q) => q.examOnly !== true);

    const metas = mSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    const papers = papersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

    const chaptersMap = new Map<string, string>();
    chaptersSnap.docs.forEach((d) => {
      chaptersMap.set(d.id, String(d.data()?.title || d.id));
    });

    const metaByQId = new Map<string, any>();
    metas.forEach((m) => metaByQId.set(m.questionBankId, m));

    const yearsSet = new Set<number>();
    const yearCounts: Record<number, number> = {};
    const roundCounts: Record<string, number> = {};
    const topicCounts: Record<string, number> = {};
    const chapterAgg: Record<string, { count: number; totalMarks: number }> = {};
    const gradeCounts: Record<string, number> = {};

    questions.forEach((q) => {
      const meta = metaByQId.get(q.id);
      const y = Number(meta?.year || q.sourceYear || q.year || 0);
      if (y > 1990) {
        yearsSet.add(y);
        yearCounts[y] = (yearCounts[y] || 0) + 1;
      }

      const r = meta?.round || q.sourceRound || q.round || 'first';
      roundCounts[r] = (roundCounts[r] || 0) + 1;

      const t = String(meta?.topic || q.topic || 'غير مصنف').trim();
      topicCounts[t] = (topicCounts[t] || 0) + 1;

      const chId = meta?.chapterId || q.chapterId || 'other';
      if (!chapterAgg[chId]) chapterAgg[chId] = { count: 0, totalMarks: 0 };
      chapterAgg[chId].count++;
      chapterAgg[chId].totalMarks += Number(meta?.marks || q.defaultMarks || 10);
    });

    papers.forEach((p) => {
      if (p.year > 1990) yearsSet.add(p.year);
      const gName = p.gradeName || p.gradeId || 'غير محدد';
      gradeCounts[gName] = (gradeCounts[gName] || 0) + 1;
      if (Array.isArray(p.markDistribution)) {
        p.markDistribution.forEach((md: any) => {
          const chKey = md.chapterId || md.chapterTitle || 'other';
          if (!chapterAgg[chKey]) chapterAgg[chKey] = { count: 0, totalMarks: 0 };
          if (!chaptersMap.has(chKey) && md.chapterTitle) chaptersMap.set(chKey, md.chapterTitle);
          chapterAgg[chKey].totalMarks += Number(md.marks || 0);
        });
      }
    });

    const yearsCovered = Array.from(yearsSet).sort((a, b) => b - a);
    const yearRangeLabel =
      yearsCovered.length === 0
        ? 'لا توجد سنوات مسجلة بعد'
        : yearsCovered.length === 1
        ? `${yearsCovered[0]}`
        : `${yearsCovered[yearsCovered.length - 1]} - ${yearsCovered[0]}`;

    const totalQ = questions.length;
    const topTopics = Object.entries(topicCounts)
      .map(([topic, count]) => ({
        topic,
        count,
        percentage: totalQ > 0 ? Math.round((count / totalQ) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const byYear = Object.entries(yearCounts)
      .map(([year, count]) => ({ year: Number(year), count }))
      .sort((a, b) => a.year - b.year);

    const byRound = Object.entries(roundCounts)
      .map(([round, count]) => ({
        round,
        label: ROUND_LABELS[round] || round,
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const byChapter = Object.entries(chapterAgg)
      .map(([chapterId, agg]) => ({
        chapterId,
        chapterTitle: chaptersMap.get(chapterId) || (chapterId === 'other' ? 'موضوعات عامة' : chapterId),
        questionCount: agg.count,
        averageMarks: agg.count > 0 ? Math.round(agg.totalMarks / agg.count) : agg.totalMarks,
      }))
      .sort((a, b) => b.questionCount - a.questionCount);

    const byGrade = Object.entries(gradeCounts).map(([gradeName, paperCount]) => ({ gradeName, paperCount }));

    return res.json({
      totalQuestions: totalQ,
      verifiedQuestions: metas.filter((m) => m.verificationStatus === 'verified').length,
      totalPapers: papers.length,
      yearsCovered,
      yearRangeLabel,
      topTopicName: topTopics[0]?.topic || 'لا توجد بيانات كافية',
      topTopics,
      byYear,
      byRound,
      byChapter,
      byGrade,
    });
  } catch (error: any) {
    console.error('Error computing ministerial analytics:', error);
    return res.status(500).json({ error: 'تعذر تحميل إحصائيات الأرشيف الوزاري.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/question-bank/:id — Single question (Answer-protected for students)
// ---------------------------------------------------------------------------
questionBankRouter.get('/:id', async (req: AuthenticatedRequest, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

  try {
    const staff = await isStaffUser(req.user.uid, req.user.email);
    const snap = await adminDb.collection('questionBank').doc(req.params.id).get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'السؤال غير موجود' });
    }

    const data = { id: snap.id, ...(snap.data() as any) };
    if (!staff && (data.status !== 'published' || data.examOnly === true)) {
      return res.status(403).json({ error: 'غير مصرح بالوصول إلى هذا السؤال' });
    }

    return res.json(staff ? data : sanitizeQuestionForStudent(data, req.user.uid));
  } catch (error: any) {
    console.error('Error fetching questionBank doc:', error);
    return res.status(500).json({ error: 'تعذر جلب تفاصيل السؤال.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/question-bank/:id/check-answer — Server-authoritative grading
// ---------------------------------------------------------------------------
questionBankRouter.post('/:id/check-answer', async (req: AuthenticatedRequest, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

  try {
    const studentId = req.user.uid;
    const staff = await isStaffUser(studentId, req.user.email);
    const questionId = req.params.id;
    const { userAnswer: rawUserAnswer, answer, matchingAnswer, orderingAnswer, timeSpent = 0 } = req.body || {};
    const userAnswer = rawUserAnswer !== undefined ? rawUserAnswer : answer;

    const qSnap = await adminDb.collection('questionBank').doc(questionId).get();
    if (!qSnap.exists) {
      return res.status(404).json({ error: 'السؤال غير موجود.' });
    }

    const qData = qSnap.data()!;
    if (!staff && (qData.status !== 'published' || qData.examOnly === true)) {
      return res.status(403).json({ error: 'هذا السؤال مخصص للامتحانات الرسمية فقط ولا يمكن حله في التدريب المفتوح.' });
    }

    if (userAnswer === undefined && !matchingAnswer && !orderingAnswer) {
      return res.status(400).json({ error: 'الإجابة مطلوبة للتحقق.' });
    }

    const isCorrect = gradePracticeQuestion(qData, { userAnswer, matchingAnswer, orderingAnswer });
    const parsedTime = Math.max(0, Number(timeSpent || 0));
    const nowIso = new Date().toISOString();

    // 1. Authoritatively record questionAttempt
    const attemptRef = adminDb.collection('questionAttempts').doc();
    await attemptRef.set({
      id: attemptRef.id,
      studentId,
      questionId,
      isCorrect,
      userAnswer: matchingAnswer || orderingAnswer || userAnswer || '',
      timeSpent: parsedTime,
      topic: qData.topic || '',
      chapterId: qData.chapterId || '',
      lessonId: qData.lessonId || '',
      subjectId: qData.subjectId || '',
      source: 'QUESTION_BANK_PRACTICE',
      createdAt: FieldValue.serverTimestamp(),
      createdAtIso: nowIso,
    });

    // 2. Atomically update studentStats
    const statsRef = adminDb.collection('studentStats').doc(studentId);
    await adminDb.runTransaction(async (tx) => {
      const sSnap = await tx.get(statsRef);
      if (!sSnap.exists) {
        const initStats: any = {
          id: studentId,
          questionsAnswered: 1,
          correctAnswers: isCorrect ? 1 : 0,
          wrongAnswers: isCorrect ? 0 : 1,
          successRate: isCorrect ? 100 : 0,
          timeSpent: parsedTime,
          weakChapters: {},
          weakTopics: {},
          weakDifficulties: { easy: 0, medium: 0, hard: 0, very_hard: 0 },
        };
        if (!isCorrect) {
          if (qData.chapterId) initStats.weakChapters[qData.chapterId] = 1;
          if (qData.topic) initStats.weakTopics[qData.topic] = 1;
          if (qData.difficulty) initStats.weakDifficulties[qData.difficulty] = 1;
        }
        tx.set(statsRef, initStats);
      } else {
        const cur = sSnap.data()!;
        const questionsAnswered = Number(cur.questionsAnswered || 0) + 1;
        const correctAnswers = Number(cur.correctAnswers || 0) + (isCorrect ? 1 : 0);
        const wrongAnswers = Number(cur.wrongAnswers || 0) + (isCorrect ? 0 : 1);
        const successRate = Math.round((correctAnswers / questionsAnswered) * 100);
        const totalTime = Number(cur.timeSpent || 0) + parsedTime;

        const weakChapters = cur.weakChapters ? { ...cur.weakChapters } : {};
        const weakTopics = cur.weakTopics ? { ...cur.weakTopics } : {};
        const weakDifficulties = cur.weakDifficulties
          ? { ...cur.weakDifficulties }
          : { easy: 0, medium: 0, hard: 0, very_hard: 0 };

        if (!isCorrect) {
          if (qData.chapterId) weakChapters[qData.chapterId] = Number(weakChapters[qData.chapterId] || 0) + 1;
          if (qData.topic) weakTopics[qData.topic] = Number(weakTopics[qData.topic] || 0) + 1;
          if (qData.difficulty) weakDifficulties[qData.difficulty] = Number(weakDifficulties[qData.difficulty] || 0) + 1;
        }

        tx.update(statsRef, {
          questionsAnswered,
          correctAnswers,
          wrongAnswers,
          successRate,
          timeSpent: totalTime,
          weakChapters,
          weakTopics,
          weakDifficulties,
        });
      }
    });

    // 3. Atomically update studentTopicMastery
    const topic = String(qData.topic || 'عام');
    const topicSlug = topic.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 80) || 'general';
    const masteryRef = adminDb.collection('studentTopicMastery').doc(`${studentId}_${topicSlug}`);
    await adminDb.runTransaction(async (tx) => {
      const mSnap = await tx.get(masteryRef);
      const prevTotal = mSnap.exists ? Number(mSnap.data()?.attemptCount || mSnap.data()?.attempts || 0) : 0;
      const prevCorrect = mSnap.exists ? Number(mSnap.data()?.correctCount || mSnap.data()?.correct || 0) : 0;
      const newTotal = prevTotal + 1;
      const newCorrect = prevCorrect + (isCorrect ? 1 : 0);
      const accuracy = Math.round((newCorrect / newTotal) * 100);
      const masteryLevel =
        newTotal < 2 ? 'INSUFFICIENT_DATA' : accuracy >= 85 ? 'MASTERED' : accuracy >= 65 ? 'GOOD' : accuracy >= 40 ? 'REVIEW' : 'FOUNDATION';
      const status =
        newTotal < 2
          ? accuracy >= 70
            ? 'DEVELOPING'
            : 'INSUFFICIENT_DATA'
          : accuracy >= 85
          ? 'MASTERED'
          : accuracy >= 65
          ? 'DEVELOPING'
          : accuracy >= 45
          ? 'WEAK'
          : 'CRITICAL';

      tx.set(
        masteryRef,
        {
          studentId,
          topic,
          topicName: topic,
          topicId: topicSlug,
          subjectId: qData.subjectId || '',
          chapterId: qData.chapterId || '',
          lessonId: qData.lessonId || '',
          attempts: newTotal,
          attemptCount: newTotal,
          correct: newCorrect,
          correctCount: newCorrect,
          wrong: newTotal - newCorrect,
          wrongCount: newTotal - newCorrect,
          accuracy,
          masteryScore: accuracy,
          masteryPercent: accuracy,
          masteryLevel,
          status,
          hasSufficientData: newTotal >= 2,
          lastStudied: nowIso,
          lastAttemptAt: nowIso,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    return res.json({
      id: questionId,
      isCorrect,
      correctAnswer: qData.correctAnswer,
      acceptedAnswers: qData.acceptedAnswers || undefined,
      solution: qData.solution || '',
      structuredSolution: qData.structuredSolution || undefined,
      explanation: qData.explanation || '',
      commonMistakeGuidance: Array.isArray(qData.commonMistakeGuidance)
        ? qData.commonMistakeGuidance
        : [],
      rubricSteps: Array.isArray(qData.rubricSteps) ? qData.rubricSteps : undefined,
    });
  } catch (error: any) {
    console.error('Error checking answer:', error);
    return res.status(500).json({ error: 'تعذر التحقق من الإجابة.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/question-bank/:id/reveal-solution — Explicit self-study reveal
// ---------------------------------------------------------------------------
questionBankRouter.post('/:id/reveal-solution', async (req: AuthenticatedRequest, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

  try {
    const staff = await isStaffUser(req.user.uid, req.user.email);
    const qSnap = await adminDb.collection('questionBank').doc(req.params.id).get();
    if (!qSnap.exists) {
      return res.status(404).json({ error: 'السؤال غير موجود.' });
    }

    const qData = qSnap.data()!;
    if (!staff && (qData.status !== 'published' || qData.examOnly === true)) {
      return res.status(403).json({ error: 'لا يمكن كشف الحل النموذجي لأسئلة الامتحانات المغلقة.' });
    }

    return res.json({
      id: qSnap.id,
      correctAnswer: qData.correctAnswer,
      acceptedAnswers: qData.acceptedAnswers || undefined,
      solution: qData.solution || '',
      structuredSolution: qData.structuredSolution || undefined,
      explanation: qData.explanation || '',
      commonMistakeGuidance: Array.isArray(qData.commonMistakeGuidance)
        ? qData.commonMistakeGuidance
        : [],
      rubricSteps: Array.isArray(qData.rubricSteps) ? qData.rubricSteps : undefined,
    });
  } catch (error: any) {
    console.error('Error revealing solution:', error);
    return res.status(500).json({ error: 'تعذر جلب الحل التفصيلي.' });
  }
});
