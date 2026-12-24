import { collection, doc, getDocs, getDoc, addDoc, updateDoc, deleteDoc, query, where, QueryConstraint, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { Question, MinisterialQuestion, StudentQuestionAttempt, StudentStats, CommonMistakeGuidanceItem, StructuredMathSolution, QuestionRubricStep } from '../types';

export interface CheckAnswerResult {
  id: string;
  isCorrect: boolean;
  correctAnswer: string | string[];
  acceptedAnswers?: string[];
  solution?: string;
  structuredSolution?: StructuredMathSolution;
  explanation?: string;
  commonMistakeGuidance?: CommonMistakeGuidanceItem[];
  rubricSteps?: QuestionRubricStep[];
}

export interface RevealSolutionResult {
  id: string;
  correctAnswer: string | string[];
  acceptedAnswers?: string[];
  solution?: string;
  structuredSolution?: StructuredMathSolution;
  explanation?: string;
  commonMistakeGuidance?: CommonMistakeGuidanceItem[];
  rubricSteps?: QuestionRubricStep[];
}

export const questionBankService = {
  // Questions (fetched securely through authenticated API; answers stripped for non-staff)
  async getQuestions(filters?: any): Promise<Question[]> {
    const params = new URLSearchParams();
    if (filters) {
      if (filters.gradeId) params.set('gradeId', String(filters.gradeId));
      if (filters.branchId) params.set('branchId', String(filters.branchId));
      if (filters.subjectId) params.set('subjectId', String(filters.subjectId));
      if (filters.termId) params.set('termId', String(filters.termId));
      if (filters.editionId) params.set('editionId', String(filters.editionId));
      if (filters.chapterId) params.set('chapterId', String(filters.chapterId));
      if (filters.unitId) params.set('unitId', String(filters.unitId));
      if (filters.lessonId) params.set('lessonId', String(filters.lessonId));
      if (filters.topic) params.set('topic', String(filters.topic));
      if (filters.difficulty) params.set('difficulty', String(filters.difficulty));
      if (filters.questionType) params.set('questionType', String(filters.questionType));
      if (filters.isMinisterial !== undefined) params.set('isMinisterial', String(filters.isMinisterial));
      if (filters.status) params.set('status', String(filters.status));
      if (Array.isArray(filters.tags) && filters.tags.length > 0) {
        params.set('tags', filters.tags.join(','));
      }
    }

    const qs = params.toString();
    const res = await fetch(`/api/question-bank${qs ? `?${qs}` : ''}`, {
      headers: await getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر جلب أسئلة بنك الأسئلة');
    }
    return await parseJsonResponse<Question[]>(res);
  },

  async getQuestion(id: string): Promise<Question | null> {
    const res = await fetch(`/api/question-bank/${encodeURIComponent(id)}`, {
      headers: await getAuthHeaders(),
    });
    if (res.status === 404 || res.status === 403) {
      return null;
    }
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر جلب السؤال');
    }
    return await parseJsonResponse<Question>(res);
  },

  async checkAnswer(
    questionId: string,
    payload: {
      userAnswer?: any;
      matchingAnswer?: Record<string, string>;
      orderingAnswer?: string[];
      timeSpent?: number;
    }
  ): Promise<CheckAnswerResult> {
    const res = await fetch(`/api/question-bank/${encodeURIComponent(questionId)}/check-answer`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر التحقق من الإجابة');
    }
    return await parseJsonResponse<CheckAnswerResult>(res);
  },

  async revealSolution(questionId: string): Promise<RevealSolutionResult> {
    const res = await fetch(`/api/question-bank/${encodeURIComponent(questionId)}/reveal-solution`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر جلب الحل النموذجي');
    }
    return await parseJsonResponse<RevealSolutionResult>(res);
  },

  async addQuestion(question: Omit<Question, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
    const docRef = await addDoc(collection(db, 'questionBank'), {
      ...question,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  },

  async updateQuestion(id: string, updates: Partial<Question>): Promise<void> {
    const docRef = doc(db, 'questionBank', id);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: serverTimestamp()
    });
  },

  async deleteQuestion(id: string): Promise<void> {
    const docRef = doc(db, 'questionBank', id);
    await deleteDoc(docRef);
  },

  // Ministerial Questions specific endpoints
  async getMinisterialQuestions(filters?: any): Promise<MinisterialQuestion[]> {
    let q = query(collection(db, 'ministerialQuestions'));
    
    if (filters) {
      const constraints: QueryConstraint[] = [];
      if (filters.year) constraints.push(where('year', '==', filters.year));
      if (filters.round) constraints.push(where('round', '==', filters.round));
      if (filters.chapterId) constraints.push(where('chapterId', '==', filters.chapterId));
      if (filters.verificationStatus) constraints.push(where('verificationStatus', '==', filters.verificationStatus));
      
      if (constraints.length > 0) {
        q = query(collection(db, 'ministerialQuestions'), ...constraints);
      }
    }

    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as MinisterialQuestion));
  },

  async addMinisterialQuestion(question: Omit<MinisterialQuestion, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
    const docRef = await addDoc(collection(db, 'ministerialQuestions'), {
      ...question,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  },

  // Student Actions
  async recordAttempt(attempt: Omit<StudentQuestionAttempt, 'id' | 'createdAt'>, meta?: Partial<Pick<Question, 'chapterId' | 'topic' | 'difficulty'>>): Promise<void> {
    await addDoc(collection(db, 'questionAttempts'), {
      ...attempt,
      createdAt: serverTimestamp()
    });
    
    // Update student stats
    await this.updateStudentStats(attempt.studentId, attempt, meta);
  },

  async updateStudentStats(
    studentId: string,
    attempt: Omit<StudentQuestionAttempt, 'id' | 'createdAt'>,
    questionMeta?: Partial<Pick<Question, 'chapterId' | 'topic' | 'difficulty'>>
  ): Promise<void> {
    const statsRef = doc(db, 'studentStats', studentId);
    const statsSnap = await getDoc(statsRef);
    const questionData = questionMeta;

    if (!statsSnap.exists()) {
      const newStats: StudentStats = {
        id: studentId,
        questionsAnswered: 1,
        correctAnswers: attempt.isCorrect ? 1 : 0,
        wrongAnswers: attempt.isCorrect ? 0 : 1,
        successRate: attempt.isCorrect ? 100 : 0,
        timeSpent: attempt.timeSpent,
        weakChapters: {},
        weakTopics: {},
        weakDifficulties: { easy: 0, medium: 0, hard: 0, very_hard: 0 }
      };
      
      if (!attempt.isCorrect && questionData) {
        if (questionData.chapterId) newStats.weakChapters[questionData.chapterId] = 1;
        if (questionData.topic) newStats.weakTopics[questionData.topic] = 1;
        if (questionData.difficulty) newStats.weakDifficulties[questionData.difficulty] = 1;
      }
      
      await setDoc(statsRef, newStats);
    } else {
      const current = statsSnap.data() as StudentStats;
      const questionsAnswered = current.questionsAnswered + 1;
      const correctAnswers = current.correctAnswers + (attempt.isCorrect ? 1 : 0);
      const wrongAnswers = current.wrongAnswers + (attempt.isCorrect ? 0 : 1);
      const successRate = Math.round((correctAnswers / questionsAnswered) * 100);
      const timeSpent = (current.timeSpent || 0) + attempt.timeSpent;
      
      const weakChapters = current.weakChapters ? { ...current.weakChapters } : {};
      const weakTopics = current.weakTopics ? { ...current.weakTopics } : {};
      const weakDifficulties = current.weakDifficulties ? { ...current.weakDifficulties } : { easy: 0, medium: 0, hard: 0, very_hard: 0 };
      
      if (!attempt.isCorrect && questionData) {
        if (questionData.chapterId) weakChapters[questionData.chapterId] = (weakChapters[questionData.chapterId] || 0) + 1;
        if (questionData.topic) weakTopics[questionData.topic] = (weakTopics[questionData.topic] || 0) + 1;
        if (questionData.difficulty) weakDifficulties[questionData.difficulty] = (weakDifficulties[questionData.difficulty] || 0) + 1;
      }
      
      await updateDoc(statsRef, {
        questionsAnswered,
        correctAnswers,
        wrongAnswers,
        successRate,
        timeSpent,
        weakChapters,
        weakTopics,
        weakDifficulties
      });
    }
  },
  
  async getStudentStats(studentId: string): Promise<StudentStats | null> {
    const statsRef = doc(db, 'studentStats', studentId);
    const statsSnap = await getDoc(statsRef);
    if (!statsSnap.exists()) return null;
    return { id: statsSnap.id, ...statsSnap.data() } as StudentStats;
  }
};
