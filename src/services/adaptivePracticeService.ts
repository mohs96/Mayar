import { Question, Difficulty } from '../types';
import { questionBankService } from './questionBankService';
import { mistakeService } from './mistakeService';
import { masteryService } from './masteryService';

export interface StudentAcademicProfile {
  academicTier: 'foundation' | 'developing' | 'advanced';
  recommendedDifficulty: 'easy' | 'medium' | 'hard';
  overallAccuracy: number;
  totalAnswered: number;
  unresolvedMistakesCount: number;
  weakTopics: string[];
  strongTopics: string[];
  priorityChapterIds: string[];
}

export interface AdaptiveSessionState {
  topic: string;
  currentDifficulty: Difficulty;
  currentStreak: number;
  totalAnswered: number;
  correctCount: number;
  wrongCount: number;
  history: Array<{
    questionId: string;
    isCorrect: boolean;
    difficulty: Difficulty;
  }>;
}

function normalizeTopicKey(raw?: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

export const adaptivePracticeService = {
  async getStudentAcademicProfile(studentId: string): Promise<StudentAcademicProfile> {
    try {
      const [analysis, unresolvedMistakes] = await Promise.all([
        masteryService.getComprehensiveAcademicAnalysis(studentId),
        mistakeService.getStudentMistakes(studentId, false),
      ]);

      const overallAccuracy = analysis.overallSuccessRate || 0;
      const totalAnswered = analysis.totalQuestionsAnswered || 0;
      const unresolvedCount = Math.max(
        analysis.unresolvedMistakesCount || 0,
        unresolvedMistakes.length
      );

      let academicTier: 'foundation' | 'developing' | 'advanced' = 'developing';
      let recommendedDifficulty: 'easy' | 'medium' | 'hard' = 'medium';

      if (
        (totalAnswered > 0 && overallAccuracy < 55) ||
        (unresolvedCount >= 5 && overallAccuracy < 65)
      ) {
        academicTier = 'foundation';
        recommendedDifficulty = 'easy';
      } else if (
        totalAnswered >= 5 &&
        overallAccuracy >= 80 &&
        unresolvedCount <= 2
      ) {
        academicTier = 'advanced';
        recommendedDifficulty = 'hard';
      }

      const weakTopicsSet = new Set<string>();
      (analysis.weaknesses || []).forEach((w) => {
        if (w.topic) weakTopicsSet.add(w.topic);
      });
      unresolvedMistakes.forEach((m) => {
        if (m.topic) weakTopicsSet.add(m.topic);
      });

      const strongTopics = (analysis.strengths || [])
        .map((s) => s.topic)
        .filter(Boolean)
        .slice(0, 6);

      const priorityChapterIds = Array.from(
        new Set(
          [
            ...(analysis.weaknesses || []).map((w) => w.chapterId).filter(Boolean),
            ...unresolvedMistakes.map((m) => m.chapterId).filter(Boolean),
          ] as string[]
        )
      );

      return {
        academicTier,
        recommendedDifficulty,
        overallAccuracy,
        totalAnswered,
        unresolvedMistakesCount: unresolvedCount,
        weakTopics: Array.from(weakTopicsSet).slice(0, 8),
        strongTopics,
        priorityChapterIds,
      };
    } catch {
      return {
        academicTier: 'developing',
        recommendedDifficulty: 'medium',
        overallAccuracy: 0,
        totalAnswered: 0,
        unresolvedMistakesCount: 0,
        weakTopics: [],
        strongTopics: [],
        priorityChapterIds: [],
      };
    }
  },

  async getQuestionsForTopic(topic?: string, chapterId?: string): Promise<Question[]> {
    const filters: any = { status: 'published' };
    if (topic && topic !== 'all') filters.topic = topic;
    if (chapterId && chapterId !== 'all') filters.chapterId = chapterId;
    return await questionBankService.getQuestions(filters);
  },

  selectNextQuestion(
    availableQuestions: Question[],
    state: AdaptiveSessionState,
    answeredIds: Set<string>,
    options?: { preferredTopics?: string[]; prioritizeWeakTopics?: boolean }
  ): Question | null {
    const unasked = availableQuestions.filter((q) => !answeredIds.has(q.id));
    if (unasked.length === 0) return null;

    const preferredKeys = new Set(
      (options?.preferredTopics || []).map((t) => normalizeTopicKey(t)).filter(Boolean)
    );

    let matched = unasked.filter(
      (q) => (q.difficulty || 'medium') === state.currentDifficulty
    );

    if (options?.prioritizeWeakTopics && preferredKeys.size > 0) {
      const matchedWeak = matched.filter((q) =>
        preferredKeys.has(normalizeTopicKey(q.topic))
      );
      if (matchedWeak.length > 0) {
        matched = matchedWeak;
      } else {
        const anyWeak = unasked.filter((q) =>
          preferredKeys.has(normalizeTopicKey(q.topic))
        );
        if (anyWeak.length > 0) {
          matched = anyWeak;
        }
      }
    }

    if (matched.length === 0) {
      matched = unasked;
    }

    const randomIndex = Math.floor(Math.random() * matched.length);
    return matched[randomIndex];
  },

  computeNextDifficulty(
    currentDifficulty: Difficulty,
    isCorrect: boolean,
    currentStreak: number
  ): { nextDifficulty: Difficulty; newStreak: number } {
    if (isCorrect) {
      const newStreak = currentStreak + 1;
      if (newStreak >= 2) {
        if (currentDifficulty === 'easy') return { nextDifficulty: 'medium', newStreak: 0 };
        if (currentDifficulty === 'medium') return { nextDifficulty: 'hard', newStreak: 0 };
      }
      return { nextDifficulty: currentDifficulty, newStreak };
    } else {
      if (currentDifficulty === 'hard') return { nextDifficulty: 'medium', newStreak: 0 };
      if (currentDifficulty === 'medium') return { nextDifficulty: 'easy', newStreak: 0 };
      return { nextDifficulty: 'easy', newStreak: 0 };
    }
  },
};
