import {
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
  setDoc,
  writeBatch,
  QueryConstraint,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  Exam,
  ExamQuestion,
  Attempt,
  StudentAnswer,
  Question,
  ExamVariant,
} from '../types';
import { parseJsonResponse } from '../lib/api';

function toIsoString(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val?.toDate === 'function') {
    try {
      const d = val.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : '';
    } catch {
      return '';
    }
  }
  if (typeof val?.seconds === 'number' && Number.isFinite(val.seconds)) {
    const d = new Date(val.seconds * 1000);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  try {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  } catch {
    return '';
  }
}

function normalizeExam(id: string, raw: any): Exam {
  return {
    id,
    ...raw,
    createdAt: toIsoString(raw.createdAt) || new Date().toISOString(),
    updatedAt: toIsoString(raw.updatedAt) || new Date().toISOString(),
    startAt: raw.startAt ? toIsoString(raw.startAt) : undefined,
    endAt: raw.endAt ? toIsoString(raw.endAt) : undefined,
  } as Exam;
}

function normalizeAttempt(id: string, raw: any): Attempt {
  return {
    id,
    ...raw,
    startedAt: toIsoString(raw.startedAt) || new Date().toISOString(),
    submittedAt: raw.submittedAt ? toIsoString(raw.submittedAt) : undefined,
    createdAt: toIsoString(raw.createdAt) || new Date().toISOString(),
    updatedAt: toIsoString(raw.updatedAt) || new Date().toISOString(),
  } as Attempt;
}

async function getAuthToken(): Promise<string> {
  const { getAuth } = await import('firebase/auth');
  const auth = getAuth();
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('يرجى تسجيل الدخول أولاً');
  return token;
}

export const examService = {
  // --- Exams ---
  async getExams(filters?: any): Promise<Exam[]> {
    const constraints: QueryConstraint[] = [];
    if (filters?.status) {
      constraints.push(where('status', '==', filters.status));
    }
    if (filters?.type) {
      constraints.push(where('type', '==', filters.type));
    }

    const q = constraints.length > 0
      ? query(collection(db, 'exams'), ...constraints)
      : query(collection(db, 'exams'));

    const snapshot = await getDocs(q);
    let exams = snapshot.docs.map(d => normalizeExam(d.id, d.data()));

    if (filters) {
      if (filters.deliveryMode) exams = exams.filter(e => e.deliveryMode === filters.deliveryMode);
      if (filters.subjectId) exams = exams.filter(e => e.subjectId === filters.subjectId);
      if (filters.chapterId) exams = exams.filter(e => e.chapterId === filters.chapterId);
      if (filters.gradeId) exams = exams.filter(e => e.gradeId === filters.gradeId);
      if (filters.countryId) exams = exams.filter(e => e.countryId === filters.countryId);
    }

    return exams.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async getExam(id: string): Promise<Exam | null> {
    const docRef = doc(db, 'exams', id);
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists()) return null;
    return normalizeExam(snapshot.id, snapshot.data());
  },

  async createExam(
    exam: Omit<Exam, 'id' | 'createdAt' | 'updatedAt'>,
    questions: Array<Question & { customMarks?: number }>
  ): Promise<string> {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();

    const examRef = doc(collection(db, 'exams'));
    const fallbackMarks = questions.length > 0 ? Math.round((exam.totalMarks / questions.length) * 100) / 100 : 10;

    let computedTotal = 0;
    const eqList = questions.map((q, index) => {
      const m = Number(q.customMarks ?? q.defaultMarks ?? fallbackMarks);
      computedTotal += m;
      return { q, index, marks: m };
    });

    const finalTotalMarks = computedTotal > 0 ? Math.round(computedTotal * 100) / 100 : exam.totalMarks;

    batch.set(examRef, {
      ...exam,
      questionCount: questions.length,
      totalMarks: finalTotalMarks,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    eqList.forEach(({ q, index, marks }) => {
      const eqRef = doc(collection(db, 'examQuestions'));
      batch.set(eqRef, {
        examId: examRef.id,
        questionId: q.id,
        order: index + 1,
        marks,
        createdAt: nowIso,
      });
    });

    await batch.commit();
    return examRef.id;
  },

  async updateExam(id: string, updates: Partial<Exam>): Promise<void> {
    const docRef = doc(db, 'exams', id);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  },

  async updateExamWithQuestions(
    id: string,
    updates: Partial<Exam>,
    questions: Array<Question & { customMarks?: number }>
  ): Promise<void> {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    const fallbackMarks = questions.length > 0 ? Math.round(((updates.totalMarks || 100) / questions.length) * 100) / 100 : 10;

    let computedTotal = 0;
    const eqList = questions.map((q, index) => {
      const m = Number(q.customMarks ?? q.defaultMarks ?? fallbackMarks);
      computedTotal += m;
      return { q, index, marks: m };
    });

    batch.update(doc(db, 'exams', id), {
      ...updates,
      questionCount: questions.length,
      totalMarks: computedTotal > 0 ? Math.round(computedTotal * 100) / 100 : (updates.totalMarks || 100),
      updatedAt: nowIso,
    });

    const oldEq = await getDocs(query(collection(db, 'examQuestions'), where('examId', '==', id)));
    oldEq.docs.forEach(d => batch.delete(d.ref));

    eqList.forEach(({ q, index, marks }) => {
      const eqRef = doc(collection(db, 'examQuestions'));
      batch.set(eqRef, {
        examId: id,
        questionId: q.id,
        order: index + 1,
        marks,
        createdAt: nowIso,
      });
    });

    await batch.commit();
  },

  async deleteExam(id: string): Promise<void> {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'exams', id));

    const eqQuery = query(collection(db, 'examQuestions'), where('examId', '==', id));
    const snapshot = await getDocs(eqQuery);
    snapshot.docs.forEach(d => batch.delete(d.ref));

    await batch.commit();
  },

  async getExamQuestions(examId: string, variantCode?: string): Promise<{ examQuestion: ExamQuestion; question: Question }[]> {
    const token = await getAuthToken();
    const url = variantCode
      ? `/api/grading/exams/${examId}/questions?variantCode=${encodeURIComponent(variantCode)}`
      : `/api/grading/exams/${examId}/questions`;

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const errorData = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(errorData.error || `فشل تحميل الأسئلة (رمز الخطأ: ${response.status})`);
    }
    return await parseJsonResponse(response);
  },

  async getExamQuestionsWithKeysForPrint(examId: string): Promise<{ examQuestion: ExamQuestion; question: Question }[]> {
    // Staff-only client query for printable exam + answer key
    const eqSnap = await getDocs(query(collection(db, 'examQuestions'), where('examId', '==', examId)));
    const result: { examQuestion: ExamQuestion; question: Question }[] = [];
    for (const eqDoc of eqSnap.docs) {
      const eq = { id: eqDoc.id, ...(eqDoc.data() as any) } as ExamQuestion;
      const qSnap = await getDoc(doc(db, 'questionBank', eq.questionId));
      if (qSnap.exists()) {
        result.push({
          examQuestion: eq,
          question: { id: qSnap.id, ...(qSnap.data() as any) } as Question,
        });
      }
    }
    return result.sort((a, b) => (a.examQuestion.order || 0) - (b.examQuestion.order || 0));
  },

  // --- Attempts & Answers ---
  async getUserAttempts(studentId: string, examId?: string): Promise<Attempt[]> {
    const q = examId
      ? query(collection(db, 'attempts'), where('studentId', '==', studentId), where('examId', '==', examId))
      : query(collection(db, 'attempts'), where('studentId', '==', studentId));

    const snapshot = await getDocs(q);
    return snapshot.docs
      .map(d => normalizeAttempt(d.id, d.data()))
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  },

  async getAllAttempts(): Promise<Attempt[]> {
    const snapshot = await getDocs(collection(db, 'attempts'));
    return snapshot.docs.map(d => normalizeAttempt(d.id, d.data()));
  },

  async getAttempt(attemptId: string): Promise<Attempt | null> {
    const docRef = doc(db, 'attempts', attemptId);
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists()) return null;
    return normalizeAttempt(snapshot.id, snapshot.data());
  },

  async startAttempt(studentId: string, exam: Exam, studentName?: string): Promise<Attempt> {
    const now = Date.now();
    if (exam.startAt && now < new Date(exam.startAt).getTime()) {
      throw new Error('لم يبدأ موعد هذا الامتحان بعد.');
    }
    if (exam.endAt && now > new Date(exam.endAt).getTime()) {
      throw new Error('انتهى موعد التقديم لهذا الامتحان.');
    }

    const existing = await this.getUserAttempts(studentId, exam.id);
    const inProgress = existing.find(a => a.status === 'in_progress');
    if (inProgress) return inProgress;

    const completedCount = existing.filter(a => a.status === 'submitted').length;
    if (!exam.allowRetake && completedCount > 0) {
      throw new Error('لا يمكنك إعادة هذا الامتحان.');
    }
    if (exam.allowRetake && exam.maxAttempts > 0 && completedCount >= exam.maxAttempts) {
      throw new Error('لقد استنفدت عدد المحاولات المسموحة.');
    }

    const attemptNumber = existing.length + 1;
    let variantCode = 'A';
    if (Array.isArray(exam.variants) && exam.variants.length > 0) {
      const hash = studentId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const variantIdx = (hash + attemptNumber) % exam.variants.length;
      variantCode = exam.variants[variantIdx].modelCode;
    }

    const nowIso = new Date().toISOString();
    const attemptData: Omit<Attempt, 'id'> = {
      examId: exam.id,
      studentId,
      studentName: studentName || undefined,
      attemptNumber,
      variantCode,
      startedAt: nowIso,
      lastHeartbeatAt: nowIso,
      currentQuestionIndex: 0,
      markedForReview: [],
      status: 'in_progress',
      chapterId: exam.chapterId || '',
      subjectId: exam.subjectId || '',
      passingScore: exam.passingScore || 50,
      totalQuestions: exam.questionCount,
      answeredQuestions: 0,
      correctAnswers: 0,
      wrongAnswers: 0,
      skippedQuestions: 0,
      earnedMarks: 0,
      totalMarks: exam.totalMarks,
      percentage: 0,
      passed: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const docRef = await addDoc(collection(db, 'attempts'), attemptData);
    return { id: docRef.id, ...attemptData };
  },

  async saveAnswer(answer: Omit<StudentAnswer, 'id' | 'createdAt' | 'updatedAt'>): Promise<void> {
    const answerId = `${answer.attemptId}_${answer.questionId}`;
    const docRef = doc(db, 'studentAnswers', answerId);
    const nowIso = new Date().toISOString();

    const payload: Record<string, any> = {
      attemptId: answer.attemptId,
      examId: answer.examId,
      studentId: answer.studentId,
      questionId: answer.questionId,
      selectedAnswer: answer.selectedAnswer ?? null,
      textAnswer: answer.textAnswer ?? null,
      matchingAnswer: answer.matchingAnswer ?? null,
      orderingAnswer: answer.orderingAnswer ?? null,
      imageUrls: answer.imageUrls ?? null,
      submissionId: answer.submissionId ?? null,
      timeSpentSeconds: answer.timeSpentSeconds || 0,
      answeredAt: answer.answeredAt || nowIso,
      updatedAt: nowIso,
    };

    const snapshot = await getDoc(docRef);
    if (snapshot.exists()) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: nowIso,
      });
    }
  },

  async syncAttemptProgress(
    attemptId: string,
    progress: {
      currentQuestionIndex?: number;
      markedForReview?: string[];
      answeredQuestions?: number;
    }
  ): Promise<void> {
    try {
      await updateDoc(doc(db, 'attempts', attemptId), {
        ...progress,
        lastHeartbeatAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Heartbeat failure should never interrupt the student's exam
    }
  },

  async getAttemptAnswers(attemptId: string, studentId?: string): Promise<StudentAnswer[]> {
    const q = studentId
      ? query(
          collection(db, 'studentAnswers'),
          where('attemptId', '==', attemptId),
          where('studentId', '==', studentId)
        )
      : query(collection(db, 'studentAnswers'), where('attemptId', '==', attemptId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as StudentAnswer));
  },

  // --- Offline Resilience Helpers ---
  saveOfflineAnswersSnapshot(attemptId: string, data: { answers: Record<string, any>; markedForReview: string[]; currentIdx: number }) {
    try {
      localStorage.setItem(`meyar_exam_backup_${attemptId}`, JSON.stringify({
        ...data,
        savedAt: new Date().toISOString(),
      }));
    } catch {
      // Ignore storage quota issues
    }
  },

  loadOfflineAnswersSnapshot(attemptId: string): { answers: Record<string, any>; markedForReview: string[]; currentIdx: number; savedAt: string } | null {
    try {
      const raw = localStorage.getItem(`meyar_exam_backup_${attemptId}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  clearOfflineAnswersSnapshot(attemptId: string) {
    try {
      localStorage.removeItem(`meyar_exam_backup_${attemptId}`);
    } catch {
      // Ignore
    }
  },

  async submitAttempt(attemptId: string, explicitAnswers?: StudentAnswer[], durationSeconds?: number): Promise<Attempt> {
    const attempt = await this.getAttempt(attemptId);
    if (!attempt) throw new Error('محاولة غير موجودة.');
    if (attempt.status !== 'in_progress') return attempt;

    const answers = explicitAnswers && explicitAnswers.length > 0
      ? explicitAnswers
      : await this.getAttemptAnswers(attemptId, attempt.studentId);

    const token = await getAuthToken();

    const response = await fetch(`/api/grading/exams/${attemptId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ answers, durationSeconds }),
    });

    if (!response.ok) {
      const errorData = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(errorData.error || `حدث خطأ أثناء تصحيح الامتحان (رمز الخطأ: ${response.status})`);
    }

    const data = await parseJsonResponse(response);
    this.clearOfflineAnswersSnapshot(attemptId);
    return normalizeAttempt(attemptId, data.attempt);
  },

  async getSecureExamResult(examId: string, attemptId: string): Promise<{
    hiddenResult: boolean;
    reason?: string;
    exam: any;
    attempt?: Attempt;
    attemptSummary?: any;
    details?: Array<{ examQuestion: ExamQuestion; question: Question; answer: StudentAnswer | null; submission: any | null }>;
  }> {
    const token = await getAuthToken();
    const response = await fetch(`/api/grading/exams/${examId}/results/${attemptId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const err = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(err.error || 'فشل تحميل نتيجة الامتحان');
    }
    return await parseJsonResponse(response);
  },

  async getExamLiveMonitor(examId: string): Promise<{
    exam: Exam;
    questions: Array<{ examQuestion: ExamQuestion; question: Question }>;
    attempts: Array<Attempt & { studentCode?: string; studentGroupId?: string; studentBranch?: string; answers: StudentAnswer[]; submissions: any[] }>;
  }> {
    const token = await getAuthToken();
    const response = await fetch(`/api/grading/exams/${examId}/live-monitor`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const err = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(err.error || 'فشل تحميل لوحة المراقبة والتصحيح');
    }
    return await parseJsonResponse(response);
  },

  async requestAiGradingSuggestions(attemptId: string): Promise<{ suggestions: Array<{ questionId: string; suggestedMarks: number; feedback: string; mistakesDetected: string[] }> }> {
    const token = await getAuthToken();
    const response = await fetch(`/api/grading/exams/${attemptId}/ai-suggest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      const err = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(err.error || 'فشل طلب تقييم الذكاء الاصطناعي');
    }
    return await parseJsonResponse(response);
  },

  async approveExamGrades(
    attemptId: string,
    grades: Array<{ questionId: string; earnedMarks: number; maxMarks?: number; teacherFeedback?: string; mistakeCategory?: string }>,
    teacherNotes?: string
  ): Promise<Attempt> {
    const token = await getAuthToken();
    const response = await fetch(`/api/grading/exams/${attemptId}/grade-answers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ grades, teacherNotes }),
    });
    if (!response.ok) {
      const err = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(err.error || 'فشل اعتماد الدرجات');
    }
    const data = await parseJsonResponse(response);
    return normalizeAttempt(attemptId, data.attempt);
  },
};
