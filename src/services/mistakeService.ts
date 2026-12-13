import { 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  updateDoc, 
  query, 
  where, 
  orderBy, 
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { StudentMistakeRecord, Question, MistakeCategory } from '../types';
import { aiLearningService } from './aiLearningService';

export const mistakeService = {
  async recordMistake(
    studentId: string, 
    question: Question, 
    userAnswer: string | string[]
  ): Promise<StudentMistakeRecord> {
    const mistakeId = `${studentId}_${question.id}`;
    const mistakeRef = doc(db, 'studentMistakes', mistakeId);

    // Call AI to diagnose the mistake
    const diagnosisResult = await aiLearningService.diagnoseMistake({
      questionText: question.questionText,
      options: question.options,
      userAnswer,
      correctAnswer: question.correctAnswer,
      topic: question.topic,
      studentId
    });

    const existingSnap = await getDoc(mistakeRef);
    const prevAttempts = existingSnap.exists() ? (existingSnap.data().attemptCount || 1) : 0;

    const record: StudentMistakeRecord = {
      id: mistakeId,
      studentId,
      questionId: question.id,
      questionText: question.questionText,
      options: question.options,
      userAnswer,
      correctAnswer: question.correctAnswer,
      topic: question.topic || 'عام',
      lessonId: question.lessonId,
      chapterId: question.chapterId,
      mistakeCategory: diagnosisResult.mistakeCategory,
      diagnosis: diagnosisResult.diagnosis,
      remediation: diagnosisResult.remediationTip,
      resolved: false,
      attemptCount: prevAttempts + 1,
      lastAttemptedAt: new Date().toISOString(),
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : new Date().toISOString()
    };

    await setDoc(mistakeRef, {
      ...record,
      updatedAt: serverTimestamp()
    });

    return record;
  },

  async getStudentMistakes(studentId: string, resolved?: boolean): Promise<StudentMistakeRecord[]> {
    try {
      const colRef = collection(db, 'studentMistakes');
      let q = query(colRef, where('studentId', '==', studentId));
      
      if (resolved !== undefined) {
        q = query(colRef, where('studentId', '==', studentId), where('resolved', '==', resolved));
      }

      const snap = await getDocs(q);
      const records = snap.docs.map(d => ({ id: d.id, ...d.data() } as StudentMistakeRecord));
      // Sort newest first
      return records.sort((a, b) => new Date(b.lastAttemptedAt).getTime() - new Date(a.lastAttemptedAt).getTime());
    } catch (e) {
      console.error('Error fetching mistakes:', e);
      return [];
    }
  },

  async resolveMistake(studentId: string, questionId: string): Promise<void> {
    try {
      const mistakeId = `${studentId}_${questionId}`;
      const mistakeRef = doc(db, 'studentMistakes', mistakeId);
      const snap = await getDoc(mistakeRef);
      if (snap.exists()) {
        await updateDoc(mistakeRef, {
          resolved: true,
          resolvedAt: new Date().toISOString(),
          updatedAt: serverTimestamp()
        });
      }
    } catch (e) {
      console.error('Error resolving mistake:', e);
    }
  },

  async recordTeacherIdentifiedMistake(params: {
    studentId: string;
    questionId: string;
    topic: string;
    chapterId?: string;
    userAnswer: string;
    correctAnswer: string;
    mistakeCategory: MistakeCategory;
    diagnosis: string;
    remediation: string;
  }): Promise<void> {
    try {
      const mistakeId = `${params.studentId}_${params.questionId}`;
      const mistakeRef = doc(db, 'studentMistakes', mistakeId);
      const existingSnap = await getDoc(mistakeRef);
      const prevAttempts = existingSnap.exists() ? (existingSnap.data().attemptCount || 1) : 0;

      const record: StudentMistakeRecord = {
        id: mistakeId,
        studentId: params.studentId,
        questionId: params.questionId,
        questionText: 'مسألة رياضية مصححة من الأستاذ',
        userAnswer: params.userAnswer,
        correctAnswer: params.correctAnswer,
        topic: params.topic,
        chapterId: params.chapterId,
        mistakeCategory: params.mistakeCategory,
        diagnosis: params.diagnosis,
        remediation: params.remediation,
        resolved: false,
        attemptCount: prevAttempts + 1,
        lastAttemptedAt: new Date().toISOString(),
        createdAt: existingSnap.exists() ? existingSnap.data().createdAt : new Date().toISOString()
      };

      await setDoc(mistakeRef, {
        ...record,
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      console.warn('Error recording teacher mistake:', e);
    }
  },

  async getMistakeStats(studentId: string): Promise<{
    totalMistakes: number;
    unresolvedMistakes: number;
    resolvedMistakes: number;
    categoryCounts: Record<MistakeCategory, number>;
    mostCommonCategory: MistakeCategory | null;
  }> {
    const mistakes = await this.getStudentMistakes(studentId);
    const categoryCounts: Record<MistakeCategory, number> = {
      Conceptual: 0,
      Formula: 0,
      Calculation: 0,
      Sign: 0,
      Algebra: 0,
      'Method selection': 0,
      Misreading: 0
    };

    let unresolvedCount = 0;
    let resolvedCount = 0;

    mistakes.forEach(m => {
      if (m.resolved) {
        resolvedCount++;
      } else {
        unresolvedCount++;
      }
      if (categoryCounts[m.mistakeCategory] !== undefined) {
        categoryCounts[m.mistakeCategory]++;
      } else {
        categoryCounts[m.mistakeCategory] = 1;
      }
    });

    let mostCommonCategory: MistakeCategory | null = null;
    let maxCount = 0;
    (Object.keys(categoryCounts) as MistakeCategory[]).forEach(cat => {
      if (categoryCounts[cat] > maxCount) {
        maxCount = categoryCounts[cat];
        mostCommonCategory = cat;
      }
    });

    return {
      totalMistakes: mistakes.length,
      unresolvedMistakes: unresolvedCount,
      resolvedMistakes: resolvedCount,
      categoryCounts,
      mostCommonCategory
    };
  }
};
