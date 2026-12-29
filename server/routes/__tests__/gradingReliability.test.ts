import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  executeAssignmentSubmission,
  executeExamSubmission,
  loadAuthorizedAssignmentQuestions,
  stripSensitiveQuestionFields,
} from '../grading';

interface DocRecord {
  [key: string]: any;
}

/**
 * Minimal in-memory Firestore-compatible mock with serialized `runTransaction`
 * so concurrent race conditions, ownership checks, and rollback/retry paths
 * run deterministically without a live emulator.
 */
function createMemoryFirestore(initial: Record<string, Record<string, DocRecord>>) {
  const store = new Map<string, Map<string, DocRecord>>();
  const writeCounts = new Map<string, number>();
  let txChain: Promise<unknown> = Promise.resolve();
  let autoId = 1;

  for (const [colName, docs] of Object.entries(initial)) {
    const col = new Map<string, DocRecord>();
    for (const [id, data] of Object.entries(docs)) {
      col.set(id, structuredClone(data));
    }
    store.set(colName, col);
  }

  const getCol = (name: string) => {
    let col = store.get(name);
    if (!col) {
      col = new Map<string, DocRecord>();
      store.set(name, col);
    }
    return col;
  };

  const makeSnap = (id: string, data: DocRecord | undefined) => ({
    id,
    exists: data !== undefined,
    data: () => (data !== undefined ? structuredClone(data) : undefined),
  });

  const makeDocRef = (colName: string, id: string) => ({
    __col: colName,
    id,
    async get() {
      return makeSnap(id, getCol(colName).get(id));
    },
  });

  const makeQuery = (colName: string, filters: Array<[string, string, any]> = []) => ({
    where(field: string, op: string, val: any) {
      return makeQuery(colName, [...filters, [field, op, val]]);
    },
    async get() {
      const col = getCol(colName);
      const docs: any[] = [];
      for (const [id, data] of col.entries()) {
        const matches = filters.every(([f, op, v]) => {
          if (op === '==') return data[f] === v;
          return false;
        });
        if (matches) docs.push(makeSnap(id, data));
      }
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });

  const bumpWrite = (colName: string, id: string) => {
    const key = `${colName}/${id}`;
    writeCounts.set(key, (writeCounts.get(key) || 0) + 1);
  };

  const db = {
    collection(colName: string) {
      return {
        doc(id?: string) {
          return makeDocRef(colName, id || `auto_${autoId++}`);
        },
        where(field: string, op: string, val: any) {
          return makeQuery(colName, [[field, op, val]]);
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const run = async () => {
        const staged: Array<() => void> = [];
        const tx = {
          async get(ref: any) {
            return makeSnap(ref.id, getCol(ref.__col).get(ref.id));
          },
          set(ref: any, data: DocRecord, opts?: { merge?: boolean }) {
            staged.push(() => {
              const col = getCol(ref.__col);
              const existing = col.get(ref.id);
              const next =
                opts?.merge && existing
                  ? { ...existing, ...structuredClone(data) }
                  : structuredClone(data);
              col.set(ref.id, next);
              bumpWrite(ref.__col, ref.id);
            });
          },
          update(ref: any, patch: DocRecord) {
            staged.push(() => {
              const col = getCol(ref.__col);
              const existing = col.get(ref.id);
              if (!existing) throw new Error(`Missing doc ${ref.__col}/${ref.id}`);
              col.set(ref.id, { ...existing, ...structuredClone(patch) });
              bumpWrite(ref.__col, ref.id);
            });
          },
        };
        const result = await fn(tx);
        for (const apply of staged) apply();
        return result;
      };

      const next = txChain.then(run, run);
      txChain = next.catch(() => {});
      return next as Promise<T>;
    },
    peek(colName: string, id: string): DocRecord | undefined {
      const d = getCol(colName).get(id);
      return d ? structuredClone(d) : undefined;
    },
    writeCount(colName: string, id: string): number {
      return writeCounts.get(`${colName}/${id}`) || 0;
    },
  };

  return db;
}

describe('grading reliability: atomic assignment submission', () => {
  it('prevents duplicate and concurrent submissions from double-grading or duplicating writes', async () => {
    const db = createMemoryFirestore({
      assignments: {
        asgn_1: {
          title: 'Algebra HW',
          status: 'published',
          questionIds: ['q1', 'q2'],
          totalMarks: 20,
        },
      },
      assignmentAttempts: {
        att_1: {
          assignmentId: 'asgn_1',
          studentId: 'stu_1',
          status: 'in_progress',
          passingScore: 50,
        },
      },
      questionBank: {
        q1: { questionType: 'mcq', correctAnswer: 'A', status: 'published' },
        q2: { questionType: 'mcq', correctAnswer: 'B', status: 'published' },
      },
    });

    const answers = [
      { questionId: 'q1', selectedAnswer: 'A' },
      { questionId: 'q2', selectedAnswer: 'C' },
    ];

    const [r1, r2] = await Promise.all([
      executeAssignmentSubmission({ db, attemptId: 'att_1', answers, uid: 'stu_1' }),
      executeAssignmentSubmission({ db, attemptId: 'att_1', answers, uid: 'stu_1' }),
    ]);

    const successes = [r1, r2].filter((r) => r.ok === true);
    const conflicts = [r1, r2].filter((r) => r.ok === false && (r as { status: number }).status === 409);

    assert.equal(successes.length, 1, 'Exactly one concurrent submission should succeed');
    assert.equal(conflicts.length, 1, 'Second concurrent submission must return 409');
    assert.equal(db.writeCount('studentAnswers', 'att_1_q1'), 1);
    assert.equal(db.writeCount('studentAnswers', 'att_1_q2'), 1);

    const saved = db.peek('assignmentAttempts', 'att_1');
    assert.equal(saved?.status, 'submitted');
    assert.equal(saved?.earnedMarks, 10);
    assert.equal(saved?.percentage, 50);
    assert.equal(saved?.passed, true);

    // Subsequent duplicate submit returns 409 without overwriting finalized result
    const r3 = await executeAssignmentSubmission({ db, attemptId: 'att_1', answers, uid: 'stu_1' });
    assert.equal(r3.ok, false);
    if (!r3.ok) {
      assert.equal(r3.status, 409);
      assert.equal(r3.code, 'ATTEMPT_ALREADY_FINALIZED');
    }
    assert.equal(db.writeCount('studentAnswers', 'att_1_q1'), 1);
  });
});

describe('grading reliability: recoverable online exam submission', () => {
  it('moves attempt to grading_failed on mid-grading error, preserves answers, recovers cleanly, and blocks overwrite', async () => {
    const db = createMemoryFirestore({
      exams: {
        ex_1: { title: 'Midterm', passingScore: 50, totalMarks: 20 },
      },
      examQuestions: {
        eq1: { examId: 'ex_1', questionId: 'q1', marks: 10 },
        eq2: { examId: 'ex_1', questionId: 'q2', marks: 10 },
      },
      questionBank: {
        q1: { questionType: 'mcq', correctAnswer: 'A', status: 'published', topic: 'Complex' },
        q2: { questionType: 'mcq', correctAnswer: 'B', status: 'published', topic: 'Complex' },
      },
      attempts: {
        att_ex_1: {
          examId: 'ex_1',
          studentId: 'stu_1',
          status: 'in_progress',
          passingScore: 50,
          totalMarks: 20,
        },
      },
    });

    const answers = [
      { questionId: 'q1', selectedAnswer: 'A' },
      { questionId: 'q2', selectedAnswer: 'B' },
    ];

    // Simulated mid-grading failure
    const failed = await executeExamSubmission({
      db,
      attemptId: 'att_ex_1',
      answers,
      uid: 'stu_1',
      email: 'stu1@example.com',
      onBeforeCommit: () => {
        throw new Error('transient commit failure');
      },
    });

    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.equal(failed.status, 500);
      assert.equal(failed.code, 'EXAM_GRADING_INCOMPLETE_RETRYABLE');
    }

    const failedDoc = db.peek('attempts', 'att_ex_1');
    assert.equal(failedDoc?.status, 'grading_failed');
    assert.deepEqual(failedDoc?.submittedAnswers, answers);
    assert.match(String(failedDoc?.lastGradingError || ''), /transient commit failure/);
    assert.equal(db.writeCount('studentStats', 'stu_1'), 0);

    // Retry recovery using preserved answers (empty answers array falls back to persisted submittedAnswers!)
    const recovered = await executeExamSubmission({
      db,
      attemptId: 'att_ex_1',
      answers: [],
      uid: 'stu_1',
      email: 'stu1@example.com',
    });

    assert.equal(recovered.ok, true);
    if (recovered.ok) {
      assert.equal(recovered.attempt.status, 'submitted');
      assert.equal(recovered.attempt.gradingStatus, 'AUTO_GRADED');
      assert.equal(recovered.attempt.earnedMarks, 20);
      assert.equal(recovered.attempt.percentage, 100);
      assert.equal(recovered.attempt.passed, true);
      assert.ok(recovered.attempt.gradedAt);
    }

    // Attempt to re-submit finalized exam must fail with 409 without overwriting or duplicating stats
    const replay = await executeExamSubmission({
      db,
      attemptId: 'att_ex_1',
      answers: [{ questionId: 'q1', selectedAnswer: 'WRONG' }],
      uid: 'stu_1',
    });
    assert.equal(replay.ok, false);
    if (!replay.ok) {
      assert.equal(replay.status, 409);
      assert.equal(replay.code, 'ATTEMPT_ALREADY_FINALIZED');
    }
    assert.equal(db.peek('attempts', 'att_ex_1')?.earnedMarks, 20);
    assert.equal(db.writeCount('studentStats', 'stu_1'), 1);
  });
});

describe('grading reliability: assignment question access control & answer-key stripping', () => {
  it('returns 403 for unpublished or ineligible assignments and strips answer-key fields for eligible students', async () => {
    const db = createMemoryFirestore({
      assignments: {
        draft_asgn: { status: 'draft', questionIds: ['q1'] },
        group_asgn: { status: 'published', questionIds: ['q1'] },
      },
      assignmentTargets: {
        tgt_1: { assignmentId: 'group_asgn', targetType: 'group', targetId: 'grp_alpha' },
      },
      students: {
        stu_allowed: { groupId: 'grp_alpha', academicYear: '6th' },
        stu_blocked: { groupId: 'grp_beta', academicYear: '6th' },
      },
      questionBank: {
        q1: {
          questionType: 'mcq',
          questionText: 'What is 2+2?',
          options: ['3', '4'],
          correctAnswer: '4',
          correctOptionIndex: 1,
          modelAnswer: '4',
          solution: '2+2=4',
          explanation: 'Simple addition',
          rubricAnswerKey: 'Award full marks for 4',
          status: 'published',
        },
      },
    });

    // Draft assignment -> 403 for student
    const draftRes = await loadAuthorizedAssignmentQuestions({
      db,
      assignmentId: 'draft_asgn',
      uid: 'stu_allowed',
      isStaff: false,
    });
    assert.equal(draftRes.ok, false);
    if (!draftRes.ok) assert.equal(draftRes.status, 403);

    // Wrong group -> 403
    const blockedRes = await loadAuthorizedAssignmentQuestions({
      db,
      assignmentId: 'group_asgn',
      uid: 'stu_blocked',
      isStaff: false,
    });
    assert.equal(blockedRes.ok, false);
    if (!blockedRes.ok) assert.equal(blockedRes.status, 403);

    // Eligible student -> 200 with ALL answer-key fields stripped
    const okRes = await loadAuthorizedAssignmentQuestions({
      db,
      assignmentId: 'group_asgn',
      uid: 'stu_allowed',
      isStaff: false,
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.questions.length, 1);
      const q = okRes.questions[0];
      assert.equal('correctAnswer' in q, false);
      assert.equal('correctOptionIndex' in q, false);
      assert.equal('modelAnswer' in q, false);
      assert.equal('solution' in q, false);
      assert.equal('explanation' in q, false);
      assert.equal('rubricAnswerKey' in q, false);
    }

    // Direct helper check
    const stripped = stripSensitiveQuestionFields(
      {
        id: 'q9',
        questionText: 'Test',
        correctAnswer: 'B',
        correctOptionIndex: 1,
        modelAnswer: 'B',
        solution: 'Steps',
        explanation: 'Why',
        rubricAnswerKey: 'Key',
      },
      'seed',
      false
    );
    assert.equal('correctAnswer' in stripped, false);
    assert.equal('correctOptionIndex' in stripped, false);
    assert.equal('modelAnswer' in stripped, false);
    assert.equal('rubricAnswerKey' in stripped, false);
  });
});
