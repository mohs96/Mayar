import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { questionBankService } from './questionBankService';
import {
  Question,
  MinisterialQuestion,
  MinisterialExamPaper,
  MinisterialBatch,
  MinisterialBatchStatus,
  MinisterialRound,
  Difficulty,
} from '../types';

export interface RawImportRow {
  year?: string | number;
  round?: string;
  marks?: string | number;
  chapterId?: string;
  lessonId?: string;
  chapterTitle?: string;
  topic?: string;
  questionText: string;
  options?: string;
  correctAnswer: string;
  solution: string;
  difficulty?: string;
  sourceReference?: string;
  aiClassification?: any;
  aiClassificationStatus?: 'pending' | 'approved' | 'rejected' | 'modified';
  duplicateInfo?: any;
}

export interface OfficialArchiveAnalytics {
  totalQuestions: number;
  verifiedQuestions: number;
  totalPapers: number;
  yearsCovered: number[];
  yearRangeLabel: string;
  topTopicName: string;
  topTopics: Array<{ topic: string; count: number; percentage: number }>;
  byYear: Array<{ year: number; count: number }>;
  byRound: Array<{ round: string; label: string; count: number }>;
  byChapter: Array<{ chapterId: string; chapterTitle: string; questionCount: number; averageMarks: number }>;
  byGrade: Array<{ gradeName: string; paperCount: number }>;
}

const ROUND_LABELS: Record<string, string> = {
  first: 'الدور الأول',
  second: 'الدور الثاني',
  third: 'الدور الثالث',
  preliminary: 'التمهيدي',
  supplementary: 'الدور التكميلي',
};

export const ministerialService = {
  async getBatches(): Promise<MinisterialBatch[]> {
    try {
      const snap = await getDocs(collection(db, 'ministerialBatches'));
      const batches = snap.docs.map(d => ({ id: d.id, ...d.data() } as MinisterialBatch));
      return batches.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch (error) {
      console.error('Error fetching ministerial batches:', error);
      return [];
    }
  },

  async createBatch(data: Omit<MinisterialBatch, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
    const ref = doc(collection(db, 'ministerialBatches'));
    const now = new Date().toISOString();
    const batch: MinisterialBatch = {
      ...data,
      id: ref.id,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, batch);
    return ref.id;
  },

  async updateBatchStatus(id: string, status: MinisterialBatchStatus): Promise<void> {
    const ref = doc(db, 'ministerialBatches', id);
    await updateDoc(ref, {
      status,
      updatedAt: new Date().toISOString(),
    });
  },

  async importQuestions(
    batchId: string,
    rows: RawImportRow[],
    defaults: {
      countryId?: string;
      systemId?: string;
      stageId?: string;
      gradeId?: string;
      branchId?: string;
      subjectId?: string;
      termId?: string;
      editionId?: string;
      chapterId?: string;
      unitId?: string;
      lessonId?: string;
      topic?: string;
      year?: number;
      round?: MinisterialRound;
      marks?: number;
      publishImmediately?: boolean;
    }
  ): Promise<{ successCount: number; errorCount: number }> {
    let successCount = 0;
    let errorCount = 0;

    for (const row of rows) {
      if (!row.questionText || !row.correctAnswer) {
        errorCount++;
        continue;
      }

      try {
        const qRef = doc(collection(db, 'questionBank'));
        const mRef = doc(collection(db, 'ministerialQuestions'));
        const now = new Date().toISOString();

        const yearNum = row.year ? Number(row.year) : (defaults.year || new Date().getFullYear());
        const marksNum = row.marks !== undefined ? Number(row.marks) : (defaults.marks || 10);

        let roundNormalized: MinisterialRound = defaults.round || 'first';
        if (row.round) {
          const rStr = row.round.toLowerCase();
          if (rStr.includes('ثان') || rStr.includes('second')) roundNormalized = 'second';
          else if (rStr.includes('ثالث') || rStr.includes('third')) roundNormalized = 'third';
          else if (rStr.includes('تمهيد') || rStr.includes('prelim')) roundNormalized = 'preliminary';
          else if (rStr.includes('تكميل') || rStr.includes('supp')) roundNormalized = 'supplementary';
        }

        let optionsArray: string[] | undefined = undefined;
        if (row.options) {
          if (row.options.startsWith('[') && row.options.endsWith(']')) {
            try {
              optionsArray = JSON.parse(row.options);
            } catch {
              optionsArray = row.options.split(',').map(s => s.trim());
            }
          } else {
            optionsArray = row.options.split(',').map(s => s.trim());
          }
        }

        let diff: Difficulty = 'medium';
        if (row.difficulty) {
          const dStr = row.difficulty.toLowerCase();
          if (dStr.includes('سهل') || dStr.includes('easy')) diff = 'easy';
          else if (dStr.includes('جداً') || dStr.includes('very')) diff = 'very_hard';
          else if (dStr.includes('صعب') || dStr.includes('hard')) diff = 'hard';
        }

        const targetChapterId = row.chapterId || defaults.chapterId;
        const targetLessonId = row.lessonId || defaults.lessonId;
        const shouldPublish = Boolean(defaults.publishImmediately);

        const question: Question = {
          id: qRef.id,
          questionText: row.questionText.trim(),
          questionType: optionsArray && optionsArray.length > 0 ? 'multiple_choice' : 'essay',
          countryId: defaults.countryId || 'iq',
          systemId: defaults.systemId,
          stageId: defaults.stageId,
          gradeId: defaults.gradeId,
          branchId: defaults.branchId,
          subjectId: defaults.subjectId,
          termId: defaults.termId,
          editionId: defaults.editionId,
          chapterId: targetChapterId,
          unitId: defaults.unitId,
          lessonId: targetLessonId,
          topic: row.topic || defaults.topic || 'المنهج الوزاري',
          difficulty: diff,
          defaultMarks: marksNum,
          options: optionsArray,
          correctAnswer: row.correctAnswer.trim(),
          solution: row.solution || row.correctAnswer,
          tags: ['وزاري', `${yearNum}`, roundNormalized],
          source: `امتحان وزاري ${yearNum} - ${ROUND_LABELS[roundNormalized] || roundNormalized}`,
          sourceYear: yearNum,
          sourceRound: roundNormalized,
          isMinisterial: true,
          status: shouldPublish ? 'published' : 'draft',
          createdAt: now,
          updatedAt: now,
        };

        const ministerialMeta: MinisterialQuestion = {
          id: mRef.id,
          questionBankId: qRef.id,
          year: yearNum,
          round: roundNormalized,
          marks: marksNum,
          countryId: defaults.countryId || 'iq',
          systemId: defaults.systemId,
          stageId: defaults.stageId,
          gradeId: defaults.gradeId,
          branchId: defaults.branchId,
          subjectId: defaults.subjectId,
          termId: defaults.termId,
          editionId: defaults.editionId,
          chapterId: targetChapterId,
          unitId: defaults.unitId,
          lessonId: targetLessonId,
          topic: question.topic,
          sourceReference: row.sourceReference || 'دفتر الفحص الوزاري',
          verificationStatus: shouldPublish ? 'verified' : 'pending',
          recurrenceLevel: 'medium',
          aiClassification: row.aiClassification || undefined,
          aiClassificationStatus: row.aiClassificationStatus || (row.aiClassification ? 'pending' : undefined),
          duplicateInfo: row.duplicateInfo || undefined,
          createdAt: now,
          updatedAt: now,
        };

        await setDoc(qRef, Object.fromEntries(Object.entries(question).filter(([, v]) => v !== undefined)));
        await setDoc(mRef, Object.fromEntries(Object.entries(ministerialMeta).filter(([, v]) => v !== undefined)));
        successCount++;
      } catch (err) {
        console.error('Error importing single row:', err);
        errorCount++;
      }
    }

    try {
      const bRef = doc(db, 'ministerialBatches', batchId);
      await updateDoc(bRef, {
        importedQuestions: successCount,
        status: defaults.publishImmediately ? 'published' : 'review',
        updatedAt: new Date().toISOString(),
      });
    } catch (e) {
      console.error('Error updating batch count:', e);
    }

    return { successCount, errorCount };
  },

  async getMinisterialsForLesson(lessonId: string): Promise<Question[]> {
    try {
      return await questionBankService.getQuestions({
        lessonId,
        isMinisterial: true,
        status: 'published',
      });
    } catch (error) {
      console.error('Error fetching ministerial questions for lesson:', error);
      return [];
    }
  },

  async approveAndPublishQuestion(questionId: string): Promise<void> {
    const qRef = doc(db, 'questionBank', questionId);
    await updateDoc(qRef, {
      status: 'published',
      updatedAt: new Date().toISOString(),
    });

    const mQuery = query(
      collection(db, 'ministerialQuestions'),
      where('questionBankId', '==', questionId)
    );
    const mSnap = await getDocs(mQuery);
    if (!mSnap.empty) {
      await updateDoc(mSnap.docs[0].ref, {
        verificationStatus: 'verified',
        updatedAt: new Date().toISOString(),
      });
    }
  },

  // --- Official Iraqi Ministerial Exam Papers Archive ---
  async getExamPapers(filters?: {
    status?: string;
    gradeId?: string;
    branchId?: string;
    subjectId?: string;
    year?: number;
    round?: string;
  }): Promise<MinisterialExamPaper[]> {
    try {
      const q = filters?.status
        ? query(collection(db, 'ministerialPapers'), where('status', '==', filters.status))
        : query(collection(db, 'ministerialPapers'));
      const snap = await getDocs(q);
      let papers = snap.docs.map(d => ({ id: d.id, ...d.data() } as MinisterialExamPaper));

      if (filters?.gradeId) papers = papers.filter(p => p.gradeId === filters.gradeId);
      if (filters?.branchId) papers = papers.filter(p => p.branchId === filters.branchId);
      if (filters?.subjectId) papers = papers.filter(p => p.subjectId === filters.subjectId);
      if (filters?.year) papers = papers.filter(p => Number(p.year) === Number(filters.year));
      if (filters?.round) papers = papers.filter(p => p.round === filters.round);

      return papers.sort((a, b) => Number(b.year) - Number(a.year));
    } catch (error) {
      console.error('Error fetching ministerial papers:', error);
      return [];
    }
  },

  async createExamPaper(
    data: Omit<MinisterialExamPaper, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<string> {
    const ref = doc(collection(db, 'ministerialPapers'));
    const now = new Date().toISOString();
    const paper: MinisterialExamPaper = {
      ...data,
      id: ref.id,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, paper);
    return ref.id;
  },

  async updateExamPaper(id: string, updates: Partial<MinisterialExamPaper>): Promise<void> {
    await updateDoc(doc(db, 'ministerialPapers', id), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  },

  async deleteExamPaper(id: string): Promise<void> {
    await deleteDoc(doc(db, 'ministerialPapers', id));
  },

  // --- 100% Real Computed Archive Analytics via Authenticated API ---
  async getOfficialArchiveAnalytics(includeUnpublished = false): Promise<OfficialArchiveAnalytics> {
    const res = await fetch(
      `/api/question-bank/ministerial-analytics${includeUnpublished ? '?includeUnpublished=true' : ''}`,
      {
        headers: await getAuthHeaders(),
      }
    );
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر جلب إحصائيات الأرشيف الوزاري');
    }
    return await parseJsonResponse<OfficialArchiveAnalytics>(res);
  },
};
