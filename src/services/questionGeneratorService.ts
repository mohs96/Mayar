import { Question, Difficulty, QuestionType, ExamVariant } from '../types';
import { questionBankService } from './questionBankService';

export interface TestGenerationCriteria {
  countryId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  topic?: string;
  numberOfQuestions: number;
  difficultyDistribution?: {
    easy?: number; // percentage
    medium?: number;
    hard?: number;
    very_hard?: number;
  };
  allowedTypes?: QuestionType[];
  isMinisterial?: boolean; // undefined = both ministerial & practice
}

export const questionGeneratorService = {
  async generateTest(criteria: TestGenerationCriteria): Promise<Question[]> {
    const filters: any = { status: 'published' };
    if (criteria.chapterId) filters.chapterId = criteria.chapterId;
    if (criteria.unitId) filters.unitId = criteria.unitId;
    if (criteria.lessonId) filters.lessonId = criteria.lessonId;
    if (criteria.topic) filters.topic = criteria.topic;
    if (criteria.isMinisterial !== undefined) filters.isMinisterial = criteria.isMinisterial;

    let availableQuestions = await questionBankService.getQuestions(filters);

    // Filter by multi-country / curriculum hierarchy on fetched pool to avoid composite index limits
    if (criteria.countryId) {
      availableQuestions = availableQuestions.filter(q => !q.countryId || q.countryId === criteria.countryId);
    }
    if (criteria.stageId) {
      availableQuestions = availableQuestions.filter(q => !q.stageId || q.stageId === criteria.stageId);
    }
    if (criteria.gradeId) {
      availableQuestions = availableQuestions.filter(q => !q.gradeId || q.gradeId === criteria.gradeId);
    }
    if (criteria.branchId) {
      availableQuestions = availableQuestions.filter(q => !q.branchId || q.branchId === criteria.branchId);
    }
    if (criteria.subjectId) {
      availableQuestions = availableQuestions.filter(q => !q.subjectId || q.subjectId === criteria.subjectId);
    }

    if (criteria.allowedTypes && criteria.allowedTypes.length > 0) {
      availableQuestions = availableQuestions.filter(q => criteria.allowedTypes!.includes(q.questionType));
    }

    if (availableQuestions.length === 0) return [];

    const dist = criteria.difficultyDistribution || { easy: 25, medium: 50, hard: 25, very_hard: 0 };
    const total = Math.min(criteria.numberOfQuestions, availableQuestions.length);

    const needed = {
      easy: Math.round(total * ((dist.easy || 0) / 100)),
      medium: Math.round(total * ((dist.medium || 0) / 100)),
      hard: Math.round(total * ((dist.hard || 0) / 100)),
      very_hard: Math.round(total * ((dist.very_hard || 0) / 100)),
    };

    const sum = needed.easy + needed.medium + needed.hard + needed.very_hard;
    if (sum !== total) {
      needed.medium += total - sum;
    }

    const categorized = {
      easy: availableQuestions.filter(q => q.difficulty === 'easy'),
      medium: availableQuestions.filter(q => q.difficulty === 'medium'),
      hard: availableQuestions.filter(q => q.difficulty === 'hard'),
      very_hard: availableQuestions.filter(q => q.difficulty === 'very_hard'),
    };

    const selectedQuestions: Question[] = [];
    const pickRandom = (arr: Question[], n: number) => {
      const shuffled = [...arr].sort(() => 0.5 - Math.random());
      return shuffled.slice(0, Math.max(0, n));
    };

    let remaining = 0;
    for (const diff of ['easy', 'medium', 'hard', 'very_hard'] as Difficulty[]) {
      const available = categorized[diff];
      const target = Math.max(0, needed[diff] + remaining);

      if (available.length >= target) {
        selectedQuestions.push(...pickRandom(available, target));
        remaining = 0;
      } else {
        selectedQuestions.push(...available);
        remaining = target - available.length;
      }
    }

    if (remaining > 0) {
      const leftOver = availableQuestions.filter(q => !selectedQuestions.some(s => s.id === q.id));
      selectedQuestions.push(...pickRandom(leftOver, remaining));
    }

    return selectedQuestions.sort(() => 0.5 - Math.random());
  },

  generateVariants(questions: Question[], modelsCount: number): ExamVariant[] {
    const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
    const count = Math.max(1, Math.min(modelsCount, labels.length));
    const baseIds = questions.map(q => q.id);

    const variants: ExamVariant[] = [
      { modelCode: 'A', questionOrder: [...baseIds] },
    ];

    for (let i = 1; i < count; i++) {
      const shuffled = [...baseIds].sort(() => 0.5 - Math.random());
      // Ensure distinct ordering when more than 1 question
      if (shuffled.length > 1 && shuffled.every((id, idx) => id === baseIds[idx])) {
        const first = shuffled.shift()!;
        shuffled.push(first);
      }
      variants.push({
        modelCode: labels[i],
        questionOrder: shuffled,
      });
    }

    return variants;
  },
};
