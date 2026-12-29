import express from 'express';
import { GoogleGenAI, Type, Schema } from '@google/genai';
import { adminDb, adminAuth, getAdminInitError } from '../lib/firebaseAdmin';
import { isSuperAdminEmail } from '../lib/superAdmin';
import { generateContentWithFallback } from '../lib/aiModels';
import { authenticateFirebaseUser as authenticate, requireRoles } from '../middleware/auth';
import { notifyExamResultPublished, notifyPaperGradingCompleted } from '../lib/smartNotifications';

export const gradingRouter = express.Router();
gradingRouter.use(express.json({ limit: '10mb' }));

// --- Helpers ---
function normalizeText(val: any): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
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

function isSubjectiveType(q: any): boolean {
  if (q.requiresPaperUpload === true) return true;
  const t = String(q.questionType || '');
  return [
    'definition',
    'essay',
    'math_problem',
    'proof',
    'image_response',
    'handwritten',
    'WORKED_SOLUTION',
    'PROOF',
    'DERIVATION',
    'IMAGE_SUBMISSION',
  ].includes(t);
}

export function stripSensitiveQuestionFields(q: any, seedStr: string, keepAnswerKey = false) {
  const copy = { ...q };

  // Build non-leaking interactive options for matching and ordering
  if (copy.questionType === 'matching' && Array.isArray(copy.matchingPairs)) {
    copy.matchingLefts = copy.matchingPairs.map((p: any) => p.left);
    copy.matchingRights = deterministicShuffle(
      copy.matchingPairs.map((p: any) => p.right),
      seedStr + '_matching_' + (copy.id || '')
    );
  }
  if (copy.questionType === 'ordering') {
    const baseItems = Array.isArray(copy.orderingItems) && copy.orderingItems.length > 0
      ? copy.orderingItems
      : Array.isArray(copy.correctAnswer)
        ? copy.correctAnswer
        : [];
    copy.orderingShuffled = deterministicShuffle(
      baseItems,
      seedStr + '_ordering_' + (copy.id || '')
    );
  }

  if (!keepAnswerKey) {
    delete copy.correctAnswer;
    delete copy.correctOptionIndex;
    delete copy.acceptedAnswers;
    delete copy.modelAnswer;
    delete copy.solution;
    delete copy.explanation;
    delete copy.hints;
    delete copy.rubricSteps;
    delete copy.rubricAnswerKey;
    delete copy.matchingPairs;
    delete copy.orderingItems;
  }
  return copy;
}

function toTimestampMs(value: any): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value.toDate === 'function') {
    try {
      const ms = value.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    } catch {
      return null;
    }
  }
  if (typeof value._seconds === 'number') {
    return value._seconds * 1000;
  }
  if (typeof value.seconds === 'number') {
    return value.seconds * 1000;
  }
  return null;
}

function isAssignmentWindowOpen(assignment: any, nowMs: number): boolean {
  const startMs = toTimestampMs(assignment?.availableFrom ?? assignment?.startDate);
  if (startMs !== null && nowMs < startMs) return false;
  if (assignment?.allowLateSubmission === false) {
    const dueMs = toTimestampMs(assignment?.dueAt ?? assignment?.dueDate);
    if (dueMs !== null && nowMs > dueMs) return false;
  }
  return true;
}

export interface GradingWorkflowError {
  status: number;
  code: string;
  error: string;
  detail?: string;
  attempt?: any;
}

export async function executeExamSubmission(params: {
  db: any;
  attemptId: string;
  answers: any[];
  durationSeconds?: number;
  uid: string;
  email?: string;
  nowIso?: string;
  onBeforeCommit?: () => Promise<void> | void;
}): Promise<{ ok: true; attempt: any } | ({ ok: false } & GradingWorkflowError)> {
  const { db, attemptId, durationSeconds, uid, email, onBeforeCommit } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const attemptRef = db.collection('attempts').doc(attemptId);
  let lockedInGrading = false;
  let attempt: any = null;
  let effectiveAnswers: any[] = params.answers;

  // Phase 1: Atomic lock transaction (prevents double submission & enables grading_failed recovery)
  try {
    attempt = await db.runTransaction(async (tx: any) => {
      const attemptDoc = await tx.get(attemptRef);
      if (!attemptDoc.exists) {
        throw { status: 404, code: 'ATTEMPT_NOT_FOUND', message: 'Attempt not found' };
      }
      const data = attemptDoc.data()!;
      if (data.studentId !== uid) {
        throw {
          status: 403,
          code: 'FORBIDDEN',
          message: 'Permission denied. Attempt does not belong to user.',
        };
      }
      if (data.status === 'grading') {
        throw {
          status: 409,
          code: 'SUBMISSION_IN_PROGRESS',
          message: 'جاري تسليم وتصحيح هذه المحاولة حالياً.',
        };
      }
      if (data.status === 'submitted' || data.status === 'graded') {
        throw {
          status: 409,
          code: 'ATTEMPT_ALREADY_FINALIZED',
          message: 'Attempt is already submitted or graded.',
          attempt: data,
        };
      }
      if (data.status !== 'in_progress' && data.status !== 'grading_failed') {
        throw {
          status: 409,
          code: 'INVALID_ATTEMPT_STATE',
          message: 'Attempt cannot be submitted in its current state.',
        };
      }

      const rawAnswersToPersist =
        params.answers.length > 0
          ? params.answers
          : Array.isArray(data.submittedAnswers)
            ? data.submittedAnswers
            : [];

      tx.update(attemptRef, {
        status: 'grading',
        submittedAnswers: rawAnswersToPersist,
        submissionStartedAt: nowIso,
        lastGradingError: null,
        updatedAt: nowIso,
      });
      return { ...data, submittedAnswers: rawAnswersToPersist };
    });
    lockedInGrading = true;
    effectiveAnswers = Array.isArray(attempt.submittedAnswers)
      ? attempt.submittedAnswers
      : params.answers;
  } catch (err: any) {
    if (err?.status) {
      return {
        ok: false,
        status: err.status,
        code: err.code || 'SUBMISSION_REJECTED',
        error: err.message || 'تعذر تسليم الامتحان.',
        ...(err.attempt ? { attempt: err.attempt } : {}),
      };
    }
    return {
      ok: false,
      status: 500,
      code: 'EXAM_LOCK_FAILED',
      error: 'تعذر قفل محاولة الامتحان حالياً.',
      detail: String(err?.message || '').slice(0, 200) || undefined,
    };
  }

  // Phase 2: Compute grading cleanly outside the lock transaction
  try {
    const [examDoc, examQuestionsSnap, existingSubmissionsSnap] = await Promise.all([
      db.collection('exams').doc(attempt.examId).get(),
      db.collection('examQuestions').where('examId', '==', attempt.examId).get(),
      db.collection('studentSubmissions').where('examAttemptId', '==', attemptId).get(),
    ]);

    const exam = examDoc.exists ? examDoc.data()! : {};
    const passingScore = exam.passingScore || attempt.passingScore || 50;

    const submissionByQuestion = new Map<string, string>();
    (existingSubmissionsSnap.docs || []).forEach((d: any) => {
      const sd = d.data();
      if (sd.questionId) submissionByQuestion.set(sd.questionId, d.id);
    });

    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let answeredQuestions = 0;
    let earnedMarks = 0;
    let computedTotalMarks = 0;
    let pendingSubjectiveCount = 0;

    const pendingAnswerWrites: Array<{ id: string; data: any }> = [];
    const pendingQuestionAttemptWrites: Array<{ id: string; data: any }> = [];
    const pendingMistakeWrites: Array<{ id: string; data: any }> = [];
    const affectedTopics = new Set<{ topic: string; chapterId: string }>();

    for (const eqDoc of examQuestionsSnap.docs || []) {
      const eqData = eqDoc.data();
      const questionDoc = await db.collection('questionBank').doc(eqData.questionId).get();
      if (!questionDoc.exists) continue;

      const q = { id: questionDoc.id, ...questionDoc.data() } as any;
      const maxMarks = Number(eqData.marks || q.defaultMarks || 10);
      computedTotalMarks += maxMarks;

      const ansRaw = effectiveAnswers.find((a: any) => a?.questionId === q.id);
      const ans = ansRaw ? { ...ansRaw } : undefined;
      const linkedSubId = ans?.submissionId || submissionByQuestion.get(q.id) || null;
      if (linkedSubId && ans) {
        ans.submissionId = linkedSubId;
      }

      const evalRes = gradeObjectiveQuestion(q, ans, maxMarks);

      if (!evalRes.isSkipped) {
        answeredQuestions++;
      } else {
        skipped++;
      }

      if (evalRes.isSubjective) {
        pendingSubjectiveCount++;
      } else if (!evalRes.isSkipped) {
        if (evalRes.isCorrect) correct++;
        else wrong++;
      }

      earnedMarks += evalRes.earnedMarks;

      pendingAnswerWrites.push({
        id: `${attemptId}_${q.id}`,
        data: {
          id: `${attemptId}_${q.id}`,
          attemptId,
          examId: attempt.examId,
          studentId: uid,
          questionId: q.id,
          selectedAnswer: ans?.selectedAnswer ?? null,
          textAnswer: ans?.textAnswer ?? null,
          matchingAnswer: ans?.matchingAnswer ?? null,
          orderingAnswer: Array.isArray(ans?.orderingAnswer) ? ans.orderingAnswer : null,
          imageUrls: Array.isArray(ans?.imageUrls) ? ans.imageUrls : null,
          submissionId: linkedSubId,
          isCorrect: evalRes.isSubjective ? false : evalRes.isCorrect,
          earnedMarks: evalRes.earnedMarks,
          maxMarks,
          gradingStatus: evalRes.isSubjective ? 'PENDING_TEACHER' : 'AUTO_GRADED',
          timeSpentSeconds: Number(ans?.timeSpentSeconds || 0),
          answeredAt: ans?.answeredAt || nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      });

      if (!evalRes.isSubjective && !evalRes.isSkipped) {
        const topic = q.topic || 'رياضيات عام';
        const topicId = q.topic || 'general';
        const chapterId = q.chapterId || exam.chapterId || '';
        affectedTopics.add({ topic, chapterId });

        pendingQuestionAttemptWrites.push({
          id: `${uid}_${q.id}`,
          data: {
            id: `${uid}_${q.id}`,
            studentId: uid,
            questionId: q.id,
            examAttemptId: attemptId,
            isCorrect: evalRes.isCorrect,
            userAnswer: ans?.matchingAnswer
              ? JSON.stringify(ans.matchingAnswer)
              : ans?.orderingAnswer
                ? ans.orderingAnswer
                : (ans?.selectedAnswer ?? ans?.textAnswer ?? ''),
            earnedMarks: evalRes.earnedMarks,
            maxMarks,
            topic,
            topicId,
            chapterId,
            attemptType: 'EXAM_AUTO',
            timeSpent: Number(ans?.timeSpentSeconds || 0),
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        });

        if (!evalRes.isCorrect) {
          pendingMistakeWrites.push({
            id: `${uid}_${q.id}`,
            data: {
              id: `${uid}_${q.id}`,
              studentId: uid,
              questionId: q.id,
              questionText: q.questionText || '',
              options: q.options || [],
              userAnswer: ans?.matchingAnswer
                ? JSON.stringify(ans.matchingAnswer)
                : ans?.orderingAnswer
                  ? ans.orderingAnswer
                  : (ans?.selectedAnswer ?? ans?.textAnswer ?? ''),
              correctAnswer: q.correctAnswer ?? q.orderingItems ?? '',
              topic,
              topicId,
              chapterId,
              lessonId: q.lessonId || exam.lessonId || '',
              mistakeCategory: 'Conceptual',
              source: 'AI_SUGGESTED',
              teacherVerified: false,
              earnedMarks: evalRes.earnedMarks,
              maxMarks,
              diagnosis: `إجابة غير مكتملة أو خاطئة في امتحان "${exam.title || 'الامتحان'}"`,
              remediation: q.explanation || q.solution || 'راجع خطوات الحل النموذجي لهذا السؤال.',
              resolved: false,
              attemptCount: 1,
              lastAttemptedAt: nowIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          });
        }
      }
    }

    if (onBeforeCommit) {
      await onBeforeCommit();
    }

    const totalMarks = computedTotalMarks > 0 ? computedTotalMarks : (attempt.totalMarks || 100);
    earnedMarks = Math.round(earnedMarks * 100) / 100;
    const percentage = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const passed = percentage >= passingScore;
    const gradingStatus = pendingSubjectiveCount > 0 ? 'PENDING_TEACHER' : 'AUTO_GRADED';

    const updateData = {
      status: 'submitted',
      gradingStatus,
      submittedAt: nowIso,
      ...(gradingStatus === 'AUTO_GRADED' ? { gradedAt: nowIso } : {}),
      durationSeconds: typeof durationSeconds === 'number' ? durationSeconds : (attempt.durationSeconds || 0),
      answeredQuestions,
      correctAnswers: correct,
      wrongAnswers: wrong,
      skippedQuestions: skipped,
      earnedMarks,
      totalMarks,
      percentage,
      passed,
      passingScore,
      chapterId: exam.chapterId || attempt.chapterId || '',
      subjectId: exam.subjectId || attempt.subjectId || '',
      lastGradingError: null,
      updatedAt: nowIso,
    };

    // Phase 3: Atomic commit verifying status is STILL 'grading' (never overwrite finalized grade)
    const statsRef = db.collection('studentStats').doc(uid);
    const auditRef = db.collection('auditLogs').doc();

    await db.runTransaction(async (tx: any) => {
      const currentDoc = await tx.get(attemptRef);
      if (!currentDoc.exists) {
        throw { status: 404, code: 'ATTEMPT_NOT_FOUND', message: 'Attempt not found' };
      }
      const current = currentDoc.data()!;
      if (current.status !== 'grading') {
        throw {
          status: 409,
          code: 'ATTEMPT_ALREADY_FINALIZED',
          message: 'Attempt state changed before grading commit.',
        };
      }

      const statsDoc = await tx.get(statsRef);
      const curStats = statsDoc.exists
        ? statsDoc.data()!
        : {
            id: uid,
            questionsAnswered: 0,
            correctAnswers: 0,
            wrongAnswers: 0,
            successRate: 0,
            timeSpent: 0,
            weakChapters: {},
            weakTopics: {},
            weakDifficulties: { easy: 0, medium: 0, hard: 0, very_hard: 0 },
          };
      const nextTotalQ = (curStats.questionsAnswered || 0) + correct + wrong;
      const nextCorrect = (curStats.correctAnswers || 0) + correct;
      const nextWrong = (curStats.wrongAnswers || 0) + wrong;

      for (const w of pendingAnswerWrites) {
        tx.set(db.collection('studentAnswers').doc(w.id), w.data, { merge: true });
      }
      for (const w of pendingQuestionAttemptWrites) {
        tx.set(db.collection('questionAttempts').doc(w.id), w.data, { merge: true });
      }
      for (const w of pendingMistakeWrites) {
        tx.set(db.collection('studentMistakes').doc(w.id), w.data, { merge: true });
      }

      tx.set(
        statsRef,
        {
          ...curStats,
          id: uid,
          questionsAnswered: nextTotalQ,
          correctAnswers: nextCorrect,
          wrongAnswers: nextWrong,
          successRate: nextTotalQ > 0 ? Math.round((nextCorrect / nextTotalQ) * 100) : 0,
          lastStudyDate: nowIso,
        },
        { merge: true }
      );

      tx.set(auditRef, {
        id: auditRef.id,
        actorUid: uid,
        actorId: uid,
        actorName: email || uid,
        actorRole: 'student',
        action: 'SUBMIT_EXAM_ATTEMPT',
        targetType: 'EXAM_ATTEMPT',
        targetId: attemptId,
        details: {
          examId: attempt.examId,
          earnedMarks,
          totalMarks,
          percentage,
          gradingStatus,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      });

      tx.update(attemptRef, updateData);
    });

    // Best-effort side effects only when using real adminDb
    if (db === adminDb) {
      for (const item of affectedTopics) {
        updateTopicMasteryServer(uid, item.topic, item.topic, item.chapterId).catch(() => {});
      }
      if (gradingStatus === 'AUTO_GRADED') {
        notifyExamResultPublished({
          studentId: uid,
          examId: attempt.examId,
          examTitle: exam.title || 'امتحان',
          attemptId,
          earnedMarks,
          totalMarks,
          percentage,
          passed,
        }).catch((nErr) => console.warn('Smart notif error:', nErr));
      }
    }

    return { ok: true, attempt: { ...attempt, ...updateData } };
  } catch (err: any) {
    if (err?.status === 409 || err?.status === 404) {
      return {
        ok: false,
        status: err.status,
        code: err.code || 'ATTEMPT_STATE_CHANGED',
        error: err.message || 'تغيرت حالة المحاولة قبل حفظ النتيجة.',
      };
    }

    const detail = String(err?.message || err || 'Unknown grading error').slice(0, 240);
    if (lockedInGrading) {
      await db
        .runTransaction(async (tx: any) => {
          const cur = await tx.get(attemptRef);
          if (cur.exists && cur.data()!.status === 'grading') {
            tx.update(attemptRef, {
              status: 'grading_failed',
              lastGradingError: detail,
              updatedAt: new Date().toISOString(),
            });
          }
        })
        .catch(() => {});
    }

    return {
      ok: false,
      status: 500,
      code: 'EXAM_GRADING_INCOMPLETE_RETRYABLE',
      error: 'تعذر إكمال تصحيح الامتحان حالياً؛ تم حفظ إجاباتك ويمكنك إعادة المحاولة بأمان.',
      detail,
    };
  }
}

export async function executeAssignmentSubmission(params: {
  db: any;
  attemptId: string;
  answers: any[];
  uid: string;
  nowIso?: string;
  onBeforeCommit?: () => Promise<void> | void;
}): Promise<{ ok: true; attempt: any } | ({ ok: false } & GradingWorkflowError)> {
  const { db, attemptId, uid, onBeforeCommit } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const attemptRef = db.collection('assignmentAttempts').doc(attemptId);
  let lockedInGrading = false;
  let attempt: any = null;
  let assignment: any = null;
  let effectiveAnswers: any[] = params.answers;

  // Phase 1: Atomic lock transaction (verifies ownership, published assignment, prevents double grading)
  try {
    const locked = await db.runTransaction(async (tx: any) => {
      const attemptDoc = await tx.get(attemptRef);
      if (!attemptDoc.exists) {
        throw { status: 404, code: 'ATTEMPT_NOT_FOUND', message: 'Attempt not found' };
      }
      const att = attemptDoc.data()!;
      if (att.studentId !== uid) {
        throw {
          status: 403,
          code: 'FORBIDDEN',
          message: 'Permission denied. Attempt does not belong to user.',
        };
      }
      if (att.status === 'grading') {
        throw {
          status: 409,
          code: 'SUBMISSION_IN_PROGRESS',
          message: 'جاري تسليم وتصحيح هذا الواجب حالياً.',
        };
      }
      if (att.status === 'submitted' || att.status === 'graded') {
        throw {
          status: 409,
          code: 'ATTEMPT_ALREADY_FINALIZED',
          message: 'Attempt is already submitted or graded.',
          attempt: att,
        };
      }
      if (att.status !== 'in_progress' && att.status !== 'grading_failed') {
        throw {
          status: 409,
          code: 'INVALID_ATTEMPT_STATE',
          message: 'Attempt cannot be submitted in its current state.',
        };
      }

      const assignmentRef = db.collection('assignments').doc(att.assignmentId);
      const assignmentDoc = await tx.get(assignmentRef);
      if (!assignmentDoc.exists) {
        throw { status: 404, code: 'ASSIGNMENT_NOT_FOUND', message: 'Assignment not found' };
      }
      const asgn = assignmentDoc.data()!;
      if (asgn.status !== 'published') {
        throw {
          status: 403,
          code: 'ASSIGNMENT_UNAVAILABLE',
          message: 'هذا الواجب غير متاح للتسليم حالياً.',
        };
      }
      if (!isAssignmentWindowOpen(asgn, Date.now())) {
        throw {
          status: 403,
          code: 'ASSIGNMENT_WINDOW_CLOSED',
          message: 'الواجب خارج نافذة الإتاحة المحددة للتسليم.',
        };
      }

      const rawAnswersToPersist =
        params.answers.length > 0
          ? params.answers
          : Array.isArray(att.submittedAnswers)
            ? att.submittedAnswers
            : [];

      tx.update(attemptRef, {
        status: 'grading',
        submittedAnswers: rawAnswersToPersist,
        gradingStartedAt: nowIso,
        lastGradingError: null,
        updatedAt: nowIso,
      });

      return { attempt: { ...att, submittedAnswers: rawAnswersToPersist }, assignment: asgn };
    });

    lockedInGrading = true;
    attempt = locked.attempt;
    assignment = locked.assignment;
    effectiveAnswers = Array.isArray(attempt.submittedAnswers)
      ? attempt.submittedAnswers
      : params.answers;
  } catch (err: any) {
    if (err?.status) {
      return {
        ok: false,
        status: err.status,
        code: err.code || 'SUBMISSION_REJECTED',
        error: err.message || 'تعذر تسليم الواجب.',
        ...(err.attempt ? { attempt: err.attempt } : {}),
      };
    }
    return {
      ok: false,
      status: 500,
      code: 'ASSIGNMENT_LOCK_FAILED',
      error: 'تعذر قفل محاولة الواجب حالياً.',
      detail: String(err?.message || '').slice(0, 200) || undefined,
    };
  }

  // Phase 2: Compute grading outside lock transaction
  try {
    const qIds: string[] = Array.isArray(assignment.questionIds) ? assignment.questionIds : [];
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let earnedMarks = 0;
    let pendingSubjectiveCount = 0;
    const totalMarks = Number(assignment.totalMarks || 0);
    const marksPerQuestion = totalMarks > 0 && qIds.length > 0 ? totalMarks / qIds.length : 1;
    const pendingAnswerWrites: Array<{ id: string; data: any }> = [];

    for (const qId of qIds) {
      const questionDoc = await db.collection('questionBank').doc(qId).get();
      if (!questionDoc.exists) continue;

      const q = { id: questionDoc.id, ...questionDoc.data() } as any;
      const ans = effectiveAnswers.find((a: any) => a?.questionId === q.id);
      const evalRes = gradeObjectiveQuestion(q, ans, marksPerQuestion);

      if (evalRes.isSkipped) skipped++;
      else if (evalRes.isSubjective) pendingSubjectiveCount++;
      else if (evalRes.isCorrect) correct++;
      else wrong++;
      earnedMarks += evalRes.earnedMarks;

      pendingAnswerWrites.push({
        id: `${attemptId}_${q.id}`,
        data: {
          id: `${attemptId}_${q.id}`,
          attemptId,
          studentId: uid,
          questionId: q.id,
          selectedAnswer: ans?.selectedAnswer ?? null,
          textAnswer: ans?.textAnswer ?? null,
          matchingAnswer: ans?.matchingAnswer ?? null,
          orderingAnswer: ans?.orderingAnswer ?? null,
          earnedMarks: evalRes.earnedMarks,
          maxMarks: marksPerQuestion,
          isCorrect: evalRes.isSubjective ? false : evalRes.isCorrect,
          gradingStatus: evalRes.isSubjective ? 'PENDING_TEACHER' : 'AUTO_GRADED',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      });
    }

    if (onBeforeCommit) {
      await onBeforeCommit();
    }

    earnedMarks = Math.round(earnedMarks * 100) / 100;
    const percentage = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const passed = percentage >= (attempt.passingScore || 50);
    const gradingStatus = pendingSubjectiveCount > 0 ? 'PENDING_TEACHER' : 'AUTO_GRADED';

    const updateData = {
      status: 'submitted',
      gradingStatus,
      submittedAt: nowIso,
      ...(gradingStatus === 'AUTO_GRADED' ? { gradedAt: nowIso } : {}),
      correctAnswers: correct,
      wrongAnswers: wrong,
      skippedQuestions: skipped,
      earnedMarks,
      percentage,
      passed,
      lastGradingError: null,
      updatedAt: nowIso,
    };

    // Phase 3: Atomic commit checking status === 'grading'
    await db.runTransaction(async (tx: any) => {
      const currentDoc = await tx.get(attemptRef);
      if (!currentDoc.exists) {
        throw { status: 404, code: 'ATTEMPT_NOT_FOUND', message: 'Attempt not found' };
      }
      if (currentDoc.data()!.status !== 'grading') {
        throw {
          status: 409,
          code: 'ATTEMPT_ALREADY_FINALIZED',
          message: 'Attempt state changed before grading commit.',
        };
      }

      for (const w of pendingAnswerWrites) {
        tx.set(db.collection('studentAnswers').doc(w.id), w.data, { merge: true });
      }
      tx.update(attemptRef, updateData);
    });

    return { ok: true, attempt: { ...attempt, ...updateData } };
  } catch (err: any) {
    if (err?.status === 409 || err?.status === 404) {
      return {
        ok: false,
        status: err.status,
        code: err.code || 'ATTEMPT_STATE_CHANGED',
        error: err.message || 'تغيرت حالة محاولة الواجب قبل حفظ النتيجة.',
      };
    }

    const detail = String(err?.message || err || 'Unknown grading error').slice(0, 240);
    if (lockedInGrading) {
      await db
        .runTransaction(async (tx: any) => {
          const cur = await tx.get(attemptRef);
          if (cur.exists && cur.data()!.status === 'grading') {
            tx.update(attemptRef, {
              status: 'grading_failed',
              lastGradingError: detail,
              updatedAt: new Date().toISOString(),
            });
          }
        })
        .catch(() => {});
    }

    return {
      ok: false,
      status: 500,
      code: 'ASSIGNMENT_GRADING_INCOMPLETE_RETRYABLE',
      error: 'تعذر إكمال تصحيح الواجب حالياً؛ تم حفظ إجاباتك ويمكنك إعادة المحاولة بأمان.',
      detail,
    };
  }
}

export async function loadAuthorizedAssignmentQuestions(params: {
  db: any;
  assignmentId: string;
  uid: string;
  isStaff: boolean;
  nowMs?: number;
}): Promise<{ ok: true; questions: any[] } | ({ ok: false } & GradingWorkflowError)> {
  const { db, assignmentId, uid, isStaff } = params;
  const nowMs = params.nowMs ?? Date.now();

  const assignmentDoc = await db.collection('assignments').doc(assignmentId).get();
  if (!assignmentDoc.exists) {
    return { ok: false, status: 404, code: 'ASSIGNMENT_NOT_FOUND', error: 'Assignment not found' };
  }

  const assignment = assignmentDoc.data()!;
  if (!isStaff) {
    if (assignment.status !== 'published' && assignment.status !== 'closed') {
      return {
        ok: false,
        status: 403,
        code: 'ASSIGNMENT_UNAVAILABLE',
        error: 'هذا الواجب غير منشور أو غير متاح حالياً.',
      };
    }

    const [attemptsSnap, targetsSnap, studentDoc] = await Promise.all([
      db
        .collection('assignmentAttempts')
        .where('assignmentId', '==', assignmentId)
        .where('studentId', '==', uid)
        .get(),
      db.collection('assignmentTargets').where('assignmentId', '==', assignmentId).get(),
      db.collection('students').doc(uid).get(),
    ]);

    const hasAttempt = Array.isArray(attemptsSnap.docs) && attemptsSnap.docs.length > 0;
    const student = studentDoc.exists ? studentDoc.data()! : {};
    const groupId = student.groupId || null;
    const year = student.academicYear || student.grade || null;

    const isTargeted = (targetsSnap.docs || []).some((d: any) => {
      const t = d.data();
      return (
        t.targetType === 'all' ||
        (t.targetType === 'student' && t.targetId === uid) ||
        (t.targetType === 'group' && Boolean(groupId) && t.targetId === groupId) ||
        (t.targetType === 'academicYear' && Boolean(year) && t.targetId === year)
      );
    });

    if (!hasAttempt && !isTargeted) {
      return {
        ok: false,
        status: 403,
        code: 'ASSIGNMENT_ACCESS_DENIED',
        error: 'غير مصرح لك بالوصول إلى أسئلة هذا الواجب.',
      };
    }

    if (!hasAttempt && !isAssignmentWindowOpen(assignment, nowMs)) {
      return {
        ok: false,
        status: 403,
        code: 'ASSIGNMENT_WINDOW_CLOSED',
        error: 'هذا الواجب خارج نافذة الإتاحة الزمنية حالياً.',
      };
    }
  }

  const qIds: string[] = Array.isArray(assignment.questionIds) ? assignment.questionIds : [];
  const result: any[] = [];
  for (const qId of qIds) {
    const questionDoc = await db.collection('questionBank').doc(qId).get();
    if (!questionDoc.exists) continue;
    const q = { id: questionDoc.id, ...questionDoc.data() } as any;
    if (!isStaff && q.status !== 'published') continue;
    result.push(stripSensitiveQuestionFields(q, assignmentId + '_' + uid, false));
  }
  return { ok: true, questions: result };
}

function gradeObjectiveQuestion(q: any, ans: any, maxMarks: number): {
  isSkipped: boolean;
  isSubjective: boolean;
  isCorrect: boolean;
  earnedMarks: number;
} {
  if (isSubjectiveType(q)) {
    const hasSubmission = Boolean(
      ans?.submissionId ||
      (Array.isArray(ans?.imageUrls) && ans.imageUrls.length > 0) ||
      (ans?.textAnswer && String(ans.textAnswer).trim().length > 0) ||
      (ans?.selectedAnswer && String(ans.selectedAnswer).trim().length > 0)
    );
    return {
      isSkipped: !hasSubmission,
      isSubjective: true,
      isCorrect: false,
      earnedMarks: 0,
    };
  }

  const qType = String(q.questionType || '');

  // Matching
  if (qType === 'matching') {
    const pairs: Array<{ left: string; right: string }> = Array.isArray(q.matchingPairs) ? q.matchingPairs : [];
    const studentMap = ans?.matchingAnswer && typeof ans.matchingAnswer === 'object' ? ans.matchingAnswer : null;
    if (!studentMap || Object.keys(studentMap).length === 0 || pairs.length === 0) {
      return { isSkipped: true, isSubjective: false, isCorrect: false, earnedMarks: 0 };
    }
    let matched = 0;
    for (const pair of pairs) {
      if (normalizeText(studentMap[pair.left]) === normalizeText(pair.right)) {
        matched++;
      }
    }
    const earned = Math.round(((matched / pairs.length) * maxMarks) * 100) / 100;
    return {
      isSkipped: false,
      isSubjective: false,
      isCorrect: matched === pairs.length,
      earnedMarks: earned,
    };
  }

  // Ordering
  if (qType === 'ordering') {
    const expected: string[] = Array.isArray(q.orderingItems) && q.orderingItems.length > 0
      ? q.orderingItems
      : Array.isArray(q.correctAnswer) ? q.correctAnswer : [];
    const studentSeq: string[] = Array.isArray(ans?.orderingAnswer)
      ? ans.orderingAnswer
      : Array.isArray(ans?.selectedAnswer) ? ans.selectedAnswer : [];

    if (studentSeq.length === 0 || expected.length === 0) {
      return { isSkipped: true, isSubjective: false, isCorrect: false, earnedMarks: 0 };
    }
    let matches = 0;
    for (let i = 0; i < expected.length; i++) {
      if (normalizeText(studentSeq[i]) === normalizeText(expected[i])) {
        matches++;
      }
    }
    const earned = Math.round(((matches / expected.length) * maxMarks) * 100) / 100;
    return {
      isSkipped: false,
      isSubjective: false,
      isCorrect: matches === expected.length,
      earnedMarks: earned,
    };
  }

  // MCQ / True-False
  if (['multiple_choice', 'MULTIPLE_CHOICE', 'mcq', 'true_false'].includes(qType)) {
    const val = ans?.selectedAnswer;
    if (val === undefined || val === null || String(val).trim() === '') {
      return { isSkipped: true, isSubjective: false, isCorrect: false, earnedMarks: 0 };
    }
    const normVal = normalizeText(val);
    let isCorrect = false;
    if (Array.isArray(q.correctAnswer)) {
      isCorrect = q.correctAnswer.some((c: any) => normalizeText(c) === normVal);
    } else {
      isCorrect = normVal === normalizeText(q.correctAnswer);
    }
    return {
      isSkipped: false,
      isSubjective: false,
      isCorrect,
      earnedMarks: isCorrect ? maxMarks : 0,
    };
  }

  // Numerical / Fill-blank / Short answer
  const rawInput = ans?.textAnswer ?? ans?.selectedAnswer;
  if (rawInput === undefined || rawInput === null || String(rawInput).trim() === '') {
    return { isSkipped: true, isSubjective: false, isCorrect: false, earnedMarks: 0 };
  }

  const normInput = normalizeText(rawInput);
  const candidateAnswers: string[] = [];
  if (Array.isArray(q.correctAnswer)) {
    candidateAnswers.push(...q.correctAnswer.map(String));
  } else if (q.correctAnswer !== undefined && q.correctAnswer !== null) {
    candidateAnswers.push(String(q.correctAnswer));
  }
  if (Array.isArray(q.acceptedAnswers)) {
    candidateAnswers.push(...q.acceptedAnswers.map(String));
  }

  const inputNum = Number(String(rawInput).trim());
  const isCorrect = candidateAnswers.some(cand => {
    if (normalizeText(cand) === normInput) return true;
    const candNum = Number(String(cand).trim());
    if (!Number.isNaN(inputNum) && !Number.isNaN(candNum) && Number.isFinite(inputNum) && Number.isFinite(candNum)) {
      return Math.abs(inputNum - candNum) <= 1e-3;
    }
    return false;
  });

  return {
    isSkipped: false,
    isSubjective: false,
    isCorrect,
    earnedMarks: isCorrect ? maxMarks : 0,
  };
}

// Helper: Authoritative Topic Mastery Update on Server
async function updateTopicMasteryServer(studentId: string, topic: string, topicId: string, chapterId?: string) {
  if (!adminDb || !topicId) return;
  try {
    const attemptsSnap = await adminDb.collection('questionAttempts')
      .where('studentId', '==', studentId)
      .get();

    const topicAttempts = attemptsSnap.docs
      .map(d => d.data())
      .filter(a => a.topic === topic || a.topicId === topicId || a.topicId === topic);

    const totalAttempts = topicAttempts.length;
    const correctCount = topicAttempts.filter(a => a.isCorrect).length;
    const wrongCount = totalAttempts - correctCount;
    const accuracy = totalAttempts > 0 ? Math.round((correctCount / totalAttempts) * 100) : 0;
    const safeDocId = `${studentId}_${topicId.replace(/[\/\s]/g, '_')}`;
    const masteryRef = adminDb.collection('studentTopicMastery').doc(safeDocId);
    const nowIso = new Date().toISOString();

    if (totalAttempts < 2) {
      await masteryRef.set({
        id: safeDocId,
        studentId,
        topic,
        topicName: topic,
        topicId,
        chapterId: chapterId || '',
        masteryScore: accuracy,
        masteryPercent: accuracy,
        accuracy,
        masteryLevel: 'INSUFFICIENT_DATA',
        status: accuracy >= 70 ? 'DEVELOPING' : 'INSUFFICIENT_DATA',
        hasSufficientData: false,
        confidence: 'low',
        attempts: totalAttempts,
        attemptCount: totalAttempts,
        correct: correctCount,
        correctCount,
        wrong: wrongCount,
        wrongCount,
        recentPerformance: accuracy >= 70 ? 'promising' : 'new',
        lastStudied: nowIso,
        lastAttemptAt: nowIso
      }, { merge: true });
      return;
    }

    let masteryLevel: 'MASTERED' | 'PROFICIENT' | 'PRACTICING' | 'NEEDS_FOCUS' = 'PRACTICING';
    let status: 'MASTERED' | 'DEVELOPING' | 'WEAK' | 'CRITICAL' = 'DEVELOPING';
    if (accuracy >= 85) {
      masteryLevel = 'MASTERED';
      status = 'MASTERED';
    } else if (accuracy >= 65) {
      masteryLevel = 'PROFICIENT';
      status = 'DEVELOPING';
    } else if (accuracy >= 45) {
      masteryLevel = 'PRACTICING';
      status = 'WEAK';
    } else {
      masteryLevel = 'NEEDS_FOCUS';
      status = 'CRITICAL';
    }

    await masteryRef.set({
      id: safeDocId,
      studentId,
      topic,
      topicName: topic,
      topicId,
      chapterId: chapterId || '',
      masteryScore: accuracy,
      masteryPercent: accuracy,
      accuracy,
      masteryLevel,
      status,
      hasSufficientData: true,
      confidence: totalAttempts >= 5 ? 'high' : 'medium',
      attempts: totalAttempts,
      attemptCount: totalAttempts,
      correct: correctCount,
      correctCount,
      wrong: wrongCount,
      wrongCount,
      recentPerformance: accuracy >= 70 ? 'mastered' : 'struggling',
      lastStudied: nowIso,
      lastAttemptAt: nowIso
    }, { merge: true });
  } catch (err) {
    console.warn('Mastery calculation error on server:', err);
  }
}

// Helper: Recalculate parent Exam Attempt totals from authoritative studentAnswers
async function recalculateExamAttemptTotals(attemptId: string) {
  if (!adminDb) return null;
  const attemptRef = adminDb.collection('attempts').doc(attemptId);
  const attemptDoc = await attemptRef.get();
  if (!attemptDoc.exists) return null;
  const attempt = attemptDoc.data()!;

  const [eqSnap, ansSnap] = await Promise.all([
    adminDb.collection('examQuestions').where('examId', '==', attempt.examId).get(),
    adminDb.collection('studentAnswers').where('attemptId', '==', attemptId).get(),
  ]);

  const ansMap = new Map<string, any>();
  ansSnap.docs.forEach(d => {
    const data = d.data();
    ansMap.set(data.questionId, data);
  });

  let totalMarks = 0;
  let earnedMarks = 0;
  let correctAnswers = 0;
  let wrongAnswers = 0;
  let skippedQuestions = 0;
  let pendingCount = 0;
  let gradedCount = 0;

  for (const eqDoc of eqSnap.docs) {
    const eq = eqDoc.data();
    const qMax = Number(eq.marks || 0);
    totalMarks += qMax;
    const sa = ansMap.get(eq.questionId);
    if (!sa) {
      skippedQuestions++;
      continue;
    }
    const qEarned = Math.min(qMax, Math.max(0, Number(sa.earnedMarks || 0)));
    earnedMarks += qEarned;

    if (sa.gradingStatus === 'PENDING_TEACHER') {
      pendingCount++;
    } else {
      gradedCount++;
      if (sa.isCorrect || (qMax > 0 && qEarned >= qMax * 0.6)) {
        correctAnswers++;
      } else {
        wrongAnswers++;
      }
    }
  }

  totalMarks = totalMarks > 0 ? totalMarks : (attempt.totalMarks || 100);
  earnedMarks = Math.round(earnedMarks * 100) / 100;
  const percentage = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
  const passed = percentage >= (attempt.passingScore || 50);

  let gradingStatus: 'AUTO_GRADED' | 'PENDING_TEACHER' | 'PARTIALLY_GRADED' | 'FULLY_GRADED' = 'FULLY_GRADED';
  if (pendingCount > 0 && gradedCount > 0) gradingStatus = 'PARTIALLY_GRADED';
  else if (pendingCount > 0) gradingStatus = 'PENDING_TEACHER';

  const nowIso = new Date().toISOString();
  const updates = {
    earnedMarks,
    totalMarks,
    percentage,
    passed,
    correctAnswers,
    wrongAnswers,
    skippedQuestions,
    gradingStatus,
    updatedAt: nowIso,
  };
  await attemptRef.update(updates);
  return { ...attempt, ...updates };
}

gradingRouter.get('/diagnostics', authenticate, requireRoles(['admin', 'super_admin']), async (_req, res) => {
  let dbAccess = 'untested';
  if (adminDb) {
    try {
      await adminDb.collection('questionBank').limit(1).get();
      dbAccess = 'success';
    } catch (e: any) {
      console.error('Grading diagnostics DB check failed:', e);
      dbAccess = 'error';
    }
  }

  res.json({
    firebaseAdmin: adminDb ? 'available' : 'unavailable',
    firestore: adminDb ? 'available' : 'unavailable',
    auth: adminAuth ? 'available' : 'unavailable',
    dbAccess,
  });
});

// Securely fetch exam questions (enforces publish/schedule & strips all answer keys + supports variants)
gradingRouter.get('/exams/:examId/questions', authenticate, async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { examId } = req.params;
    const requestedVariant = typeof req.query.variantCode === 'string' ? req.query.variantCode : undefined;
    const uid = (req as any).user.uid;
    const email = (req as any).user.email;
    const emailVerified = (req as any).user.email_verified === true;
    const staff = await isStaffUser(uid, email, emailVerified);

    const examDoc = await adminDb.collection('exams').doc(examId).get();
    if (!examDoc.exists) {
      return res.status(404).json({ error: 'الامتحان غير موجود' });
    }
    const exam = examDoc.data()!;

    if (!staff) {
      if (exam.status !== 'published') {
        return res.status(403).json({ error: 'هذا الامتحان غير منشور حالياً.' });
      }
      const now = Date.now();
      if (exam.startAt && now < new Date(exam.startAt).getTime()) {
        return res.status(403).json({ error: 'لم يحن موعد بدء هذا الامتحان بعد.' });
      }
      if (exam.endAt && now > new Date(exam.endAt).getTime()) {
        return res.status(403).json({ error: 'انتهى وقت التقديم لهذا الامتحان.' });
      }
    }

    const examQuestionsSnap = await adminDb.collection('examQuestions')
      .where('examId', '==', examId)
      .get();

    const result: Array<{ id: string; examQuestion: any; question: any }> = [];

    for (const eqDoc of examQuestionsSnap.docs) {
      const eqData = eqDoc.data();
      const questionDoc = await adminDb.collection('questionBank').doc(eqData.questionId).get();
      if (!questionDoc.exists) continue;

      const q = { id: questionDoc.id, ...questionDoc.data() } as any;
      if (!staff && q.status !== 'published') continue;

      const sanitized = stripSensitiveQuestionFields(q, `${examId}_${requestedVariant || uid}`, false);

      result.push({
        id: eqDoc.id,
        examQuestion: { id: eqDoc.id, ...eqData },
        question: sanitized
      });
    }

    // Order according to variant if provided
    if (requestedVariant && Array.isArray(exam.variants)) {
      const variant = exam.variants.find((v: any) => v.modelCode === requestedVariant);
      if (variant && Array.isArray(variant.questionOrder)) {
        const orderIndex = new Map<string, number>();
        variant.questionOrder.forEach((qid: string, idx: number) => orderIndex.set(qid, idx));
        result.sort((a, b) => {
          const ia = orderIndex.has(a.question.id) ? orderIndex.get(a.question.id)! : a.examQuestion.order;
          const ib = orderIndex.has(b.question.id) ? orderIndex.get(b.question.id)! : b.examQuestion.order;
          return ia - ib;
        });
        return res.json(result);
      }
    }

    result.sort((a, b) => (a.examQuestion.order || 0) - (b.examQuestion.order || 0));
    return res.json(result);
  } catch (error: any) {
    console.error('Error fetching exam questions:', error);
    return res.status(500).json({ error: 'تعذر تحميل أسئلة الامتحان حالياً.' });
  }
});

// Exam submission (3-phase atomic lock + recoverable grading_failed state + 10 question types)
gradingRouter.post('/exams/:attemptId/submit', authenticate, async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  const { attemptId } = req.params;
  const { answers, durationSeconds } = req.body;
  const uid = (req as any).user.uid;
  const email = (req as any).user.email;

  if (!Array.isArray(answers)) {
    return res.status(400).json({ error: 'Invalid answers format' });
  }

  const result = await executeExamSubmission({
    db: adminDb,
    attemptId,
    answers,
    durationSeconds,
    uid,
    email,
  });

  if (result.ok === false) {
    return res.status(result.status).json({
      code: result.code,
      error: result.error,
      ...(result.detail ? { detail: result.detail } : {}),
      ...(result.attempt ? { attempt: result.attempt } : {}),
    });
  }

  return res.json({ success: true, attempt: result.attempt });
});

// Secure Exam Result Endpoint (respects showResultTiming & showCorrectAnswers)
gradingRouter.get('/exams/:examId/results/:attemptId', authenticate, async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { examId, attemptId } = req.params;
    const uid = (req as any).user.uid;
    const email = (req as any).user.email;
    const emailVerified = (req as any).user.email_verified === true;
    const staff = await isStaffUser(uid, email, emailVerified);

    const [examDoc, attemptDoc] = await Promise.all([
      adminDb.collection('exams').doc(examId).get(),
      adminDb.collection('attempts').doc(attemptId).get(),
    ]);

    if (!examDoc.exists || !attemptDoc.exists) {
      return res.status(404).json({ error: 'الامتحان أو المحاولة غير موجودة' });
    }

    const exam = { id: examDoc.id, ...examDoc.data() } as any;
    const attempt = { id: attemptDoc.id, ...attemptDoc.data() } as any;

    if (!staff && attempt.studentId !== uid) {
      return res.status(403).json({ error: 'غير مصرح لك بعرض هذه النتيجة.' });
    }

    // Check result release policy for non-staff
    if (!staff) {
      const timing = exam.showResultTiming || (exam.showResultImmediately === false ? 'after_teacher_approval' : 'immediate');
      if (timing === 'after_teacher_approval' && attempt.gradingStatus !== 'FULLY_GRADED' && attempt.gradingStatus !== 'AUTO_GRADED') {
        return res.json({
          hiddenResult: true,
          reason: 'النتيجة محجوبة حالياً بانتظار تصحيح الأسئلة المقالية واعتماد الدرجة من أستاذ المادة.',
          exam: { id: exam.id, title: exam.title, totalMarks: exam.totalMarks, passingScore: exam.passingScore },
          attemptSummary: {
            id: attempt.id,
            status: attempt.status,
            gradingStatus: attempt.gradingStatus || 'PENDING_TEACHER',
            submittedAt: attempt.submittedAt,
            variantCode: attempt.variantCode,
          }
        });
      }
      if (timing === 'after_close' && exam.endAt && Date.now() < new Date(exam.endAt).getTime()) {
        return res.json({
          hiddenResult: true,
          reason: 'ستظهر النتيجة والدرجة التفصيلية بعد انتهاء وقت إتاحة الامتحان لجميع الطلبة.',
          exam: { id: exam.id, title: exam.title, totalMarks: exam.totalMarks, endAt: exam.endAt },
          attemptSummary: {
            id: attempt.id,
            status: attempt.status,
            gradingStatus: attempt.gradingStatus,
            submittedAt: attempt.submittedAt,
            variantCode: attempt.variantCode,
          }
        });
      }
    }

    const [eqSnap, ansSnap, subSnap] = await Promise.all([
      adminDb.collection('examQuestions').where('examId', '==', examId).get(),
      adminDb.collection('studentAnswers').where('attemptId', '==', attemptId).get(),
      adminDb.collection('studentSubmissions').where('examAttemptId', '==', attemptId).get(),
    ]);

    const answersMap = new Map<string, any>();
    ansSnap.docs.forEach(d => answersMap.set(d.data().questionId, { id: d.id, ...d.data() }));

    const submissionsMap = new Map<string, any>();
    subSnap.docs.forEach(d => {
      const s = { id: d.id, ...d.data() } as any;
      if (s.questionId) submissionsMap.set(s.questionId, s);
    });

    const allowAnswerKey = staff || Boolean(exam.showCorrectAnswers);
    const details: Array<any> = [];

    for (const eqDoc of eqSnap.docs) {
      const eq = { id: eqDoc.id, ...eqDoc.data() } as any;
      const qDoc = await adminDb.collection('questionBank').doc(eq.questionId).get();
      if (!qDoc.exists) continue;
      const rawQ = { id: qDoc.id, ...qDoc.data() } as any;
      const q = stripSensitiveQuestionFields(rawQ, attemptId, allowAnswerKey);

      details.push({
        examQuestion: eq,
        question: q,
        answer: answersMap.get(eq.questionId) || null,
        submission: submissionsMap.get(eq.questionId) || null,
      });
    }

    details.sort((a, b) => (a.examQuestion.order || 0) - (b.examQuestion.order || 0));

    return res.json({
      hiddenResult: false,
      exam,
      attempt,
      details,
    });
  } catch (error: any) {
    console.error('Error loading secure exam result:', error);
    return res.status(500).json({ error: 'تعذر تحميل نتيجة الامتحان حالياً.' });
  }
});

// Teacher Live Monitor & Comparative Report Endpoint
gradingRouter.get('/exams/:examId/live-monitor', authenticate, requireRoles(['super_admin', 'admin', 'teacher', 'supervisor']), async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { examId } = req.params;
    const [examDoc, attemptsSnap, eqSnap, studentsSnap] = await Promise.all([
      adminDb.collection('exams').doc(examId).get(),
      adminDb.collection('attempts').where('examId', '==', examId).get(),
      adminDb.collection('examQuestions').where('examId', '==', examId).get(),
      adminDb.collection('students').get(),
    ]);

    if (!examDoc.exists) {
      return res.status(404).json({ error: 'الامتحان غير موجود' });
    }

    const studentMap = new Map<string, any>();
    studentsSnap.docs.forEach(d => studentMap.set(d.id, { id: d.id, ...d.data() }));

    const questions: any[] = [];
    for (const eqDoc of eqSnap.docs) {
      const eq = { id: eqDoc.id, ...eqDoc.data() } as any;
      const qDoc = await adminDb.collection('questionBank').doc(eq.questionId).get();
      if (qDoc.exists) {
        questions.push({ examQuestion: eq, question: { id: qDoc.id, ...qDoc.data() } });
      }
    }
    questions.sort((a, b) => (a.examQuestion.order || 0) - (b.examQuestion.order || 0));

    const attempts = await Promise.all(
      attemptsSnap.docs.map(async (d) => {
        const a = { id: d.id, ...d.data() } as any;
        const st = studentMap.get(a.studentId);
        const [ansSnap, subSnap] = await Promise.all([
          adminDb!.collection('studentAnswers').where('attemptId', '==', a.id).get(),
          adminDb!.collection('studentSubmissions').where('examAttemptId', '==', a.id).get(),
        ]);
        const answers = ansSnap.docs.map(ad => ({ id: ad.id, ...ad.data() }));
        const submissions = subSnap.docs.map(sd => ({ id: sd.id, ...sd.data() }));
        return {
          ...a,
          studentName: st?.fullName || a.studentName || st?.email || a.studentId,
          studentCode: st?.studentCode || '',
          studentGroupId: st?.groupId || '',
          studentBranch: st?.branch || '',
          answers,
          submissions,
        };
      })
    );

    attempts.sort((a, b) => new Date(b.startedAt || 0).getTime() - new Date(a.startedAt || 0).getTime());

    return res.json({
      exam: { id: examDoc.id, ...examDoc.data() },
      questions,
      attempts,
    });
  } catch (error: any) {
    console.error('Error loading live exam monitor:', error);
    return res.status(500).json({ error: 'تعذر تحميل لوحة المتابعة المباشرة للامتحان.' });
  }
});

// AI-Assisted Grading Suggestions for Subjective Exam Answers (NEVER auto-approves!)
const aiGradeSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionId: { type: Type.STRING },
          suggestedMarks: { type: Type.NUMBER },
          feedback: { type: Type.STRING },
          mistakesDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['questionId', 'suggestedMarks', 'feedback', 'mistakesDetected'],
      },
    },
  },
  required: ['suggestions'],
};

gradingRouter.post('/exams/:attemptId/ai-suggest', authenticate, requireRoles(['super_admin', 'admin', 'teacher', 'supervisor']), async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { attemptId } = req.params;
    const attemptDoc = await adminDb.collection('attempts').doc(attemptId).get();
    if (!attemptDoc.exists) return res.status(404).json({ error: 'المحاولة غير موجودة' });
    const attempt = attemptDoc.data()!;

    const [eqSnap, ansSnap] = await Promise.all([
      adminDb.collection('examQuestions').where('examId', '==', attempt.examId).get(),
      adminDb.collection('studentAnswers').where('attemptId', '==', attemptId).get(),
    ]);

    const ansMap = new Map<string, any>();
    ansSnap.docs.forEach(d => ansMap.set(d.data().questionId, { id: d.id, ...d.data() }));

    const pendingItems: Array<{ question: any; answer: any; maxMarks: number }> = [];
    for (const eqDoc of eqSnap.docs) {
      const eq = eqDoc.data();
      const sa = ansMap.get(eq.questionId);
      const qDoc = await adminDb.collection('questionBank').doc(eq.questionId).get();
      if (!qDoc.exists) continue;
      const q = { id: qDoc.id, ...qDoc.data() } as any;
      if (isSubjectiveType(q) || sa?.gradingStatus === 'PENDING_TEACHER') {
        pendingItems.push({
          question: q,
          answer: sa || null,
          maxMarks: Number(eq.marks || q.defaultMarks || 10),
        });
      }
    }

    if (pendingItems.length === 0) {
      return res.json({ suggestions: [], message: 'لا توجد أسئلة مقالية أو ورقية تحتاج تقييماً في هذه المحاولة.' });
    }

    let suggestions: Array<{ questionId: string; suggestedMarks: number; feedback: string; mistakesDetected: string[] }> = [];

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
        const payload = pendingItems.map(item => ({
          questionId: item.question.id,
          questionText: item.question.questionText,
          questionType: item.question.questionType,
          modelSolution: item.question.solution || item.question.correctAnswer,
          rubricSteps: item.question.rubricSteps || [],
          maxMarks: item.maxMarks,
          studentTextAnswer: item.answer?.textAnswer || '',
          hasPaperUpload: Boolean(item.answer?.submissionId || (item.answer?.imageUrls && item.answer.imageUrls.length > 0)),
        }));

        const prompt = `أنت مساعد تصحيح أكاديمي للأستاذ في منصة مِعيار التعليمية (العراق).
قيّم إجابات الطالب المقالية/الرياضية التالية مقارنةً بالحل النموذجي ومعيار توزيع الدرجات، وقدّم **اقتراحاً استرشادياً فقط** للأستاذ (لا تُعتمد الدرجة دون موافقة الأستاذ).
إذا كان الطالب قد رفع صورة أو ورقة حل دون نص مكتوب، اقترح الدرجة المبدئية 0 أو 50% فقط إذا تعذر قراءة الورقة نصياً ونبّه الأستاذ لمراجعة الورقة المرفقة.

البيانات:
${JSON.stringify(payload)}`;

        const { response: aiResp } = await generateContentWithFallback(
          ai,
          () => ({
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: aiGradeSchema,
            },
          }),
          {
            timeoutMs: 12000,
            contextLabel: 'Grading:suggest',
          }
        );
        const parsed = JSON.parse(aiResp.text?.trim() || '{"suggestions":[]}');
        if (Array.isArray(parsed.suggestions)) {
          suggestions = parsed.suggestions;
        }
      } catch (aiErr) {
        console.warn('AI grading suggestion fallback used:', aiErr);
      }
    }

    // Rule-based intelligent fallback when API key missing or timeout
    if (suggestions.length === 0) {
      suggestions = pendingItems.map(item => {
        const text = String(item.answer?.textAnswer || '').trim();
        const hasImages = Boolean(item.answer?.submissionId || (item.answer?.imageUrls && item.answer.imageUrls.length > 0));
        if (!text && !hasImages) {
          return {
            questionId: item.question.id,
            suggestedMarks: 0,
            feedback: 'لم يقدّم الطالب إجابة نصية أو ورقة مرفقة لهذا السؤال.',
            mistakesDetected: ['إجابة فارغة'],
          };
        }
        if (hasImages && !text) {
          return {
            questionId: item.question.id,
            suggestedMarks: Math.round(item.maxMarks * 0.5),
            feedback: 'أرفق الطالب صورة/ورقة حل؛ يرجى من الأستاذ تدقيق الخطوات يدوياً عبر عارض الورقة لاعتماد الدرجة النهائية.',
            mistakesDetected: ['يتطلب تدقيق خطوات الحل الورقي'],
          };
        }
        const solutionKeywords = String(item.question.solution || item.question.correctAnswer || '')
          .split(/\s+/)
          .filter(w => w.length >= 3);
        const hitCount = solutionKeywords.filter(k => text.includes(k)).length;
        const ratio = solutionKeywords.length > 0 ? Math.min(1, hitCount / Math.max(2, Math.min(5, solutionKeywords.length))) : 0.6;
        const suggested = Math.round(item.maxMarks * ratio * 2) / 2;
        return {
          questionId: item.question.id,
          suggestedMarks: suggested,
          feedback: ratio >= 0.7
            ? 'تتضمن الإجابة معظم المفاهيم الأساسية؛ يُنصح بمراجعة دقة الصياغة النهائية قبل الاعتماد.'
            : 'الإجابة جزئية وتفتقد بعض خطوات البرهان أو المصطلحات الدقيقة في الحل النموذجي.',
          mistakesDetected: ratio < 0.7 ? ['نقص في خطوات الحل أو الصياغة العلمية'] : [],
        };
      });
    }

    // Persist ONLY advisory AI fields (never overwrite earnedMarks or gradingStatus!)
    const nowIso = new Date().toISOString();
    const batch = adminDb.batch();
    for (const s of suggestions) {
      const item = pendingItems.find(p => p.question.id === s.questionId);
      const clamped = item ? Math.min(item.maxMarks, Math.max(0, Number(s.suggestedMarks || 0))) : 0;
      const saRef = adminDb.collection('studentAnswers').doc(`${attemptId}_${s.questionId}`);
      batch.set(saRef, {
        attemptId,
        examId: attempt.examId,
        studentId: attempt.studentId,
        questionId: s.questionId,
        aiSuggestedMarks: clamped,
        aiFeedback: s.feedback || '',
        aiMistakesDetected: Array.isArray(s.mistakesDetected) ? s.mistakesDetected : [],
        updatedAt: nowIso,
      }, { merge: true });
    }
    await batch.commit();

    return res.json({ success: true, suggestions });
  } catch (error: any) {
    console.error('Error generating AI exam grading suggestions:', error);
    return res.status(500).json({ error: 'تعذر توليد مقترحات التصحيح الآلي حالياً.' });
  }
});

// Teacher Authoritative Exam Grade Approval Endpoint
gradingRouter.post('/exams/:attemptId/grade-answers', authenticate, requireRoles(['super_admin', 'admin', 'teacher', 'supervisor']), async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { attemptId } = req.params;
    const { grades, teacherNotes } = req.body;
    const teacherId = (req as any).user.uid;
    const teacherName = (req as any).user.name || (req as any).user.email || 'أستاذ المادة';

    if (!Array.isArray(grades) || grades.length === 0) {
      return res.status(400).json({ error: 'يرجى تحديد درجات الأسئلة المراد اعتمادها.' });
    }

    const attemptRef = adminDb.collection('attempts').doc(attemptId);
    const attemptDoc = await attemptRef.get();
    if (!attemptDoc.exists) {
      return res.status(404).json({ error: 'المحاولة غير موجودة.' });
    }
    const attempt = attemptDoc.data()!;
    const studentId = attempt.studentId;
    const examId = attempt.examId;

    const [examDoc, eqSnap, ansSnap] = await Promise.all([
      adminDb.collection('exams').doc(examId).get(),
      adminDb.collection('examQuestions').where('examId', '==', examId).get(),
      adminDb.collection('studentAnswers').where('attemptId', '==', attemptId).get(),
    ]);

    const exam = examDoc.exists ? examDoc.data()! : {};
    const eqMap = new Map<string, any>();
    eqSnap.docs.forEach(d => eqMap.set(d.data().questionId, d.data()));

    const existingAnsMap = new Map<string, any>();
    ansSnap.docs.forEach(d => existingAnsMap.set(d.data().questionId, d.data()));

    const nowIso = new Date().toISOString();
    const batch = adminDb.batch();
    const affectedTopics: Array<{ topic: string; chapterId: string }> = [];

    for (const g of grades) {
      const qId = g.questionId;
      const eq = eqMap.get(qId);
      const qMax = Number(eq?.marks || g.maxMarks || 10);
      const awarded = Math.min(qMax, Math.max(0, Number(g.earnedMarks || 0)));
      const passedQ = qMax > 0 ? awarded >= qMax * 0.6 : false;

      const qDoc = await adminDb.collection('questionBank').doc(qId).get();
      const qData = qDoc.exists ? qDoc.data()! : {};
      const topic = qData.topic || 'رياضيات عام';
      const chapterId = qData.chapterId || exam.chapterId || '';
      affectedTopics.push({ topic, chapterId });

      const prevAns = existingAnsMap.get(qId) || {};
      const saRef = adminDb.collection('studentAnswers').doc(`${attemptId}_${qId}`);
      batch.set(saRef, {
        id: `${attemptId}_${qId}`,
        attemptId,
        examId,
        studentId,
        questionId: qId,
        earnedMarks: awarded,
        maxMarks: qMax,
        isCorrect: passedQ,
        gradingStatus: 'GRADED',
        teacherFeedback: g.teacherFeedback ? String(g.teacherFeedback).trim() : (prevAns.teacherFeedback || ''),
        mistakeCategory: g.mistakeCategory || prevAns.mistakeCategory || '',
        gradedBy: teacherId,
        gradedAt: nowIso,
        updatedAt: nowIso,
      }, { merge: true });

      // Update linked paper submission if present
      if (prevAns.submissionId) {
        const subRef = adminDb.collection('studentSubmissions').doc(prevAns.submissionId);
        batch.set(subRef, {
          status: 'GRADED',
          teacherGrade: awarded,
          maxGrade: qMax,
          percentage: qMax > 0 ? Math.round((awarded / qMax) * 100) : 0,
          passed: passedQ,
          teacherFeedback: g.teacherFeedback ? String(g.teacherFeedback).trim() : 'تم اعتماد الدرجة من خلال تصحيح الامتحان.',
          mistakeTags: g.mistakeCategory ? [g.mistakeCategory] : [],
          gradedBy: teacherId,
          gradedByName: teacherName,
          gradedAt: nowIso,
          updatedAt: nowIso,
        }, { merge: true });
      }

      // Authoritative questionAttempts & studentMistakes
      const qaRef = adminDb.collection('questionAttempts').doc(`${studentId}_${qId}`);
      batch.set(qaRef, {
        id: `${studentId}_${qId}`,
        studentId,
        questionId: qId,
        examAttemptId: attemptId,
        topic,
        topicId: topic,
        chapterId,
        isCorrect: passedQ,
        earnedMarks: awarded,
        maxMarks: qMax,
        percentage: qMax > 0 ? Math.round((awarded / qMax) * 100) : 0,
        passed: passedQ,
        attemptType: 'EXAM_TEACHER_GRADED',
        gradedBy: teacherId,
        gradedByName: teacherName,
        gradedAt: nowIso,
        updatedAt: nowIso,
      }, { merge: true });

      const mistakeRef = adminDb.collection('studentMistakes').doc(`${studentId}_${qId}`);
      if (awarded < qMax) {
        const category = g.mistakeCategory || 'Conceptual';
        batch.set(mistakeRef, {
          id: `${studentId}_${qId}`,
          studentId,
          questionId: qId,
          questionText: qData.questionText || '',
          topic,
          topicId: topic,
          chapterId,
          lessonId: qData.lessonId || '',
          mistakeCategory: category,
          mistakeType: category,
          source: 'TEACHER_VERIFIED',
          teacherVerified: true,
          verifiedBy: teacherId,
          verifiedByName: teacherName,
          teacherFeedback: g.teacherFeedback || '',
          diagnosis: g.teacherFeedback || `خصم درجة في امتحان "${exam.title || ''}" (${awarded}/${qMax})`,
          remediation: qData.solution || 'راجع الحل النموذجي وملاحظات الأستاذ.',
          earnedMarks: awarded,
          maxMarks: qMax,
          resolved: false,
          lastAttemptedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        }, { merge: true });
      } else {
        batch.set(mistakeRef, {
          resolved: true,
          resolvedAt: nowIso,
          updatedAt: nowIso,
        }, { merge: true });
      }
    }

    if (teacherNotes !== undefined) {
      batch.update(attemptRef, {
        teacherNotes: String(teacherNotes),
        gradedBy: teacherId,
        gradedByName: teacherName,
        gradedAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      batch.update(attemptRef, {
        gradedBy: teacherId,
        gradedByName: teacherName,
        gradedAt: nowIso,
        updatedAt: nowIso,
      });
    }

    await batch.commit();

    // Recalculate authoritative attempt totals across all questions
    const updatedAttempt = await recalculateExamAttemptTotals(attemptId);

    // Log audit + notify student
    const postBatch = adminDb.batch();
    const auditRef = adminDb.collection('auditLogs').doc();
    postBatch.set(auditRef, {
      id: auditRef.id,
      actorUid: teacherId,
      actorId: teacherId,
      actorName: teacherName,
      actorRole: (req as any).userRole || 'teacher',
      action: 'APPROVE_EXAM_GRADES',
      targetType: 'EXAM_ATTEMPT',
      targetId: attemptId,
      details: {
        examId,
        studentId,
        gradedCount: grades.length,
        earnedMarks: updatedAttempt?.earnedMarks,
        totalMarks: updatedAttempt?.totalMarks,
        percentage: updatedAttempt?.percentage,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    await postBatch.commit();

    notifyExamResultPublished({
      studentId,
      examId,
      examTitle: exam.title || 'امتحان',
      attemptId,
      earnedMarks: Number(updatedAttempt?.earnedMarks ?? 0),
      totalMarks: Number(updatedAttempt?.totalMarks ?? 0),
      percentage: Number(updatedAttempt?.percentage ?? 0),
      passed: Boolean(updatedAttempt?.passed),
      teacherName,
    }).catch((nErr) => console.warn('Smart notif error:', nErr));

    for (const item of affectedTopics) {
      updateTopicMasteryServer(studentId, item.topic, item.topic, item.chapterId).catch(() => {});
    }

    return res.json({ success: true, attempt: updatedAttempt });
  } catch (error: any) {
    console.error('Error approving exam grades:', error);
    return res.status(500).json({ error: 'تعذر اعتماد درجات الامتحان حالياً.' });
  }
});

// Assignment submission (3-phase atomic lock + recoverable grading_failed state)
gradingRouter.post('/assignments/:attemptId/submit', authenticate, async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  const { attemptId } = req.params;
  const { answers } = req.body;
  const uid = (req as any).user.uid;

  if (!Array.isArray(answers)) {
    return res.status(400).json({ error: 'Invalid answers format' });
  }

  const result = await executeAssignmentSubmission({
    db: adminDb,
    attemptId,
    answers,
    uid,
  });

  if (result.ok === false) {
    return res.status(result.status).json({
      code: result.code,
      error: result.error,
      ...(result.detail ? { detail: result.detail } : {}),
      ...(result.attempt ? { attempt: result.attempt } : {}),
    });
  }

  return res.json({ success: true, attempt: result.attempt });
});

// Fetch assignment questions securely (published/window/eligibility checked, answer keys stripped)
gradingRouter.get('/assignments/:assignmentId/questions', authenticate, async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { assignmentId } = req.params;
    const uid = (req as any).user.uid;
    const email = (req as any).user.email;
    const emailVerified = (req as any).user.email_verified === true;
    const staff = await isStaffUser(uid, email, emailVerified);

    const result = await loadAuthorizedAssignmentQuestions({
      db: adminDb,
      assignmentId,
      uid,
      isStaff: staff,
    });

    if (result.ok === false) {
      return res.status(result.status).json({
        code: result.code,
        error: result.error,
      });
    }

    return res.json(result.questions);
  } catch (error: any) {
    console.error('Error fetching assignment questions:', error);
    return res.status(500).json({ error: 'تعذر تحميل أسئلة الواجب حالياً.' });
  }
});

// Authoritative Teacher Submissions Endpoint (Paper Grading Center)
gradingRouter.get('/submissions', authenticate, requireRoles(['super_admin', 'admin', 'teacher', 'supervisor']), async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { status, questionId, examAttemptId, limit: limitCount } = req.query;
    let queryRef: FirebaseFirestore.Query = adminDb.collection('studentSubmissions');

    if (status && status !== 'ALL') {
      queryRef = queryRef.where('status', '==', status);
    }
    if (questionId) {
      queryRef = queryRef.where('questionId', '==', questionId);
    }
    if (examAttemptId) {
      queryRef = queryRef.where('examAttemptId', '==', examAttemptId);
    }

    queryRef = queryRef.limit(Number(limitCount) || 100);
    const snap = await queryRef.get();
    const submissions = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    submissions.sort((a: any, b: any) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

    return res.json({ submissions });
  } catch (err: any) {
    console.warn('Error fetching submissions from backend:', err?.message || err);
    return res.status(500).json({ error: 'تعذر تحميل أوراق الحلول حالياً.' });
  }
});

// Authoritative Teacher Paper Grading Endpoint (Transaction & Atomic Verification + Exam Attempt Sync)
gradingRouter.post('/submissions/:submissionId/grade', authenticate, requireRoles(['super_admin', 'admin', 'teacher', 'supervisor']), async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { submissionId } = req.params;
    const { grade, maxGrade, feedback, stepNotes, mistakeTags, questionDetails } = req.body;
    const teacherId = (req as any).user.uid;
    const teacherName = (req as any).user.name || (req as any).user.email || 'أستاذ المادة';

    if (grade === undefined || grade === null || isNaN(Number(grade))) {
      return res.status(400).json({ error: 'Grade is required and must be a number' });
    }

    const finalMaxGrade = maxGrade ? Math.max(1, Number(maxGrade)) : 20;
    const awardedGrade = Math.min(finalMaxGrade, Math.max(0, Number(grade)));

    const submissionRef = adminDb.collection('studentSubmissions').doc(submissionId);
    const submissionDoc = await submissionRef.get();

    if (!submissionDoc.exists) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    const subData = submissionDoc.data()!;
    const studentId = subData.studentId;
    const questionId = subData.questionId;

    if (!studentId || !questionId) {
      return res.status(400).json({ error: 'Invalid submission data: studentId or questionId missing' });
    }

    let questionInfo: any = {};
    const questionDoc = await adminDb.collection('questionBank').doc(questionId).get();
    if (questionDoc.exists) {
      questionInfo = questionDoc.data()!;
    }

    const topic = questionDetails?.topic || questionInfo.topic || 'رياضيات عام';
    const topicId = questionDetails?.topic || questionInfo.topic || 'general';
    const chapterId = questionDetails?.chapterId || questionInfo.chapterId || '';
    const lessonId = questionDetails?.lessonId || questionInfo.lessonId || '';

    const percentage = Math.round((awardedGrade / finalMaxGrade) * 100);
    const passed = percentage >= 50;
    const nowIso = new Date().toISOString();

    const batch = adminDb.batch();

    // 1. Authoritative update to studentSubmissions
    const submissionUpdates: Record<string, any> = {
      status: 'GRADED',
      teacherGrade: awardedGrade,
      maxGrade: finalMaxGrade,
      percentage,
      passed,
      teacherFeedback: feedback?.trim() || 'تم تدقيق الحل واعتماد الدرجة من قبل الأستاذ.',
      stepNotes: Array.isArray(stepNotes) ? stepNotes : [],
      mistakeTags: Array.isArray(mistakeTags) ? mistakeTags : [],
      gradedBy: teacherId,
      gradedByName: teacherName,
      gradedAt: nowIso,
      updatedAt: nowIso
    };
    batch.update(submissionRef, submissionUpdates);

    // 2. Authoritative attempt in questionAttempts
    const qaId = `${studentId}_${questionId}`;
    const questionAttemptRef = adminDb.collection('questionAttempts').doc(qaId);
    batch.set(questionAttemptRef, {
      id: qaId,
      studentId,
      questionId,
      submissionId,
      topic,
      topicId,
      chapterId,
      isCorrect: awardedGrade >= (finalMaxGrade * 0.6),
      earnedMarks: awardedGrade,
      maxMarks: finalMaxGrade,
      percentage,
      passed,
      attemptType: 'PAPER_SOLUTION',
      gradedBy: teacherId,
      gradedByName: teacherName,
      createdAt: subData.submittedAt || nowIso,
      gradedAt: nowIso,
      updatedAt: nowIso
    }, { merge: true });

    // 3. Exam or Assignment answer update if linked
    if (subData.examAttemptId) {
      const studentAnswerRef = adminDb.collection('studentAnswers').doc(`${subData.examAttemptId}_${questionId}`);
      batch.set(studentAnswerRef, {
        id: `${subData.examAttemptId}_${questionId}`,
        attemptId: subData.examAttemptId,
        studentId,
        questionId,
        submissionId,
        earnedMarks: awardedGrade,
        maxMarks: finalMaxGrade,
        isCorrect: passed,
        gradingStatus: 'GRADED',
        teacherFeedback: feedback?.trim() || '',
        mistakeCategory: mistakeTags?.[0] || '',
        gradedBy: teacherId,
        gradedAt: nowIso,
        updatedAt: nowIso
      }, { merge: true });
    }

    if (subData.assignmentAttemptId) {
      const studentAnswerRef = adminDb.collection('studentAnswers').doc(`${subData.assignmentAttemptId}_${questionId}`);
      batch.set(studentAnswerRef, {
        id: `${subData.assignmentAttemptId}_${questionId}`,
        attemptId: subData.assignmentAttemptId,
        studentId,
        questionId,
        submissionId,
        earnedMarks: awardedGrade,
        maxMarks: finalMaxGrade,
        isCorrect: passed,
        gradingStatus: 'GRADED',
        teacherFeedback: feedback?.trim() || '',
        updatedAt: nowIso
      }, { merge: true });
    }

    // 4. Mistake Record Management
    const mistakeRef = adminDb.collection('studentMistakes').doc(`${studentId}_${questionId}`);
    if (awardedGrade < finalMaxGrade && (mistakeTags?.length > 0 || feedback)) {
      const primaryCategory = mistakeTags?.[0] || 'Calculation';
      batch.set(mistakeRef, {
        id: `${studentId}_${questionId}`,
        studentId,
        questionId,
        questionText: questionInfo.questionText || 'مسألة رياضية مصححة من الأستاذ',
        topic,
        topicId,
        chapterId,
        lessonId,
        mistakeCategory: primaryCategory,
        mistakeType: primaryCategory,
        source: 'TEACHER_VERIFIED',
        teacherVerified: true,
        verifiedBy: teacherId,
        verifiedByName: teacherName,
        teacherFeedback: feedback?.trim() || '',
        diagnosis: feedback?.trim() || 'خطأ في خطوات الحل تم رصده وتوثيقه من قبل الأستاذ.',
        remediation: stepNotes?.map((s: any) => s.comment).join(' | ') || 'راجع تصحيح الأستاذ التفصيلي لورقة الحل الرياضي.',
        earnedMarks: awardedGrade,
        maxMarks: finalMaxGrade,
        resolved: false,
        attemptCount: 1,
        lastAttemptedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso
      }, { merge: true });
    } else if (awardedGrade >= finalMaxGrade) {
      batch.set(mistakeRef, {
        resolved: true,
        resolvedAt: nowIso,
        updatedAt: nowIso
      }, { merge: true });
    }

    // 5. Audit Log (includes both createdAt & timestamp for query compatibility)
    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      actorUid: teacherId,
      actorId: teacherId,
      actorName: teacherName,
      actorRole: (req as any).userRole || 'teacher',
      action: 'APPROVE_STUDENT_PAPER_GRADE',
      targetType: 'STUDENT_SUBMISSION',
      targetId: submissionId,
      details: {
        studentId,
        questionId,
        examAttemptId: subData.examAttemptId || null,
        grade: awardedGrade,
        maxGrade: finalMaxGrade,
        percentage,
        mistakeTags: mistakeTags || []
      },
      createdAt: nowIso,
      timestamp: nowIso
    });

    await batch.commit();

    // Sync parent Exam Attempt score atomically after answer commit!
    if (subData.examAttemptId) {
      await recalculateExamAttemptTotals(subData.examAttemptId);
    }

    notifyPaperGradingCompleted({
      studentId,
      studentName: subData.studentName,
      submissionId,
      questionId,
      examAttemptId: subData.examAttemptId,
      grade: awardedGrade,
      maxGrade: finalMaxGrade,
      percentage,
      teacherName,
    }).catch((nErr) => console.warn('Smart notif error:', nErr));

    // 7. Update Topic Mastery in background
    updateTopicMasteryServer(studentId, topic, topicId, chapterId).catch(mErr => {
      console.warn('Could not update topic mastery on server:', mErr);
    });

    return res.json({
      success: true,
      submission: {
        ...subData,
        ...submissionUpdates
      }
    });
  } catch (error: any) {
    console.error('Error in teacher grading endpoint:', error);
    return res.status(500).json({ error: 'تعذر حفظ درجة ورقة الحل حالياً.' });
  }
});

// Teacher Request Resubmission Endpoint
gradingRouter.post('/submissions/:submissionId/request-resubmission', authenticate, requireRoles(['super_admin', 'admin', 'teacher', 'supervisor']), async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  try {
    const { submissionId } = req.params;
    const { reason } = req.body;
    const teacherId = (req as any).user.uid;
    const teacherName = (req as any).user.name || (req as any).user.email || 'أستاذ المادة';

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Resubmission reason is required' });
    }

    const submissionRef = adminDb.collection('studentSubmissions').doc(submissionId);
    const submissionDoc = await submissionRef.get();

    if (!submissionDoc.exists) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    const subData = submissionDoc.data()!;
    const nowIso = new Date().toISOString();

    const batch = adminDb.batch();
    batch.update(submissionRef, {
      status: 'RESUBMISSION_REQUIRED',
      resubmissionReason: reason.trim(),
      gradedBy: teacherId,
      gradedByName: teacherName,
      gradedAt: nowIso,
      updatedAt: nowIso
    });

    const notifRef = adminDb.collection('notifications').doc();
    batch.set(notifRef, {
      id: notifRef.id,
      studentId: subData.studentId,
      userId: subData.studentId,
      title: 'طلب إعادة رفع ورقة الحل',
      message: `طلب الأستاذ ${teacherName} إعادة رفع ورقة حل السؤال: ${reason.trim()}`,
      type: 'RESUBMISSION_REQUIRED',
      link: subData.examAttemptId ? `/student/result/${subData.examAttemptId}` : `/student/question/${subData.questionId}`,
      read: false,
      createdAt: nowIso
    });

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      actorUid: teacherId,
      actorId: teacherId,
      actorName: teacherName,
      actorRole: (req as any).userRole || 'teacher',
      action: 'REQUEST_SUBMISSION_RETRY',
      targetType: 'STUDENT_SUBMISSION',
      targetId: submissionId,
      details: { reason: reason.trim() },
      createdAt: nowIso,
      timestamp: nowIso
    });

    await batch.commit();

    return res.json({ success: true });
  } catch (error: any) {
    console.error('Error requesting resubmission:', error);
    return res.status(500).json({ error: 'تعذر إرسال طلب إعادة رفع ورقة الحل حالياً.' });
  }
});
