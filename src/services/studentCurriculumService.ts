import { auth } from '../firebase/config';
import type {
  IraqiMathChapterSeed,
  StructuredCurriculumTopic,
} from '../lib/curriculum/iraqiMathChapters';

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

export interface ChapterTopicPreview {
  id: string;
  title: string;
  solvedCount: number;
  flashcardsCount: number;
  isCompleted: boolean;
}

export interface StudentChapterOverview extends IraqiMathChapterSeed {
  topicCount: number;
  completedTopicCount: number;
  solvedProblemsCount: number;
  ministerialProblemsCount: number;
  flashcardsCount: number;
  hasVideoCount: number;
  progressPercent: number;
  estimatedMastery: number;
  linkedStudyChapterId?: string | null;
  linkedTextbookId?: string | null;
  linkedTextbookTitle?: string | null;
  hasQuizletSuite?: boolean;
  studyExerciseCount?: number;
  studyFlashcardsCount?: number;
  studyChunksCount?: number;
  topicsPreview: ChapterTopicPreview[];
}

export interface StudentCurriculumOverviewResponse {
  chapters: StudentChapterOverview[];
  progress: StudentCurriculumProgressState;
  summary: {
    totalTopics: number;
    completedTopics: number;
    totalSolvedProblems: number;
    totalFlashcards: number;
    overallMastery: number;
    bookmarkedCount: number;
  };
  dataSourceReady: boolean;
  supabaseStatus?: 'ready' | 'not_configured' | 'error';
  studyDataWarning?: string | null;
}

export interface StudentChapterDetailResponse {
  chapter: IraqiMathChapterSeed;
  topics: StructuredCurriculumTopic[];
  progress: StudentCurriculumProgressState;
  dataSourceReady: boolean;
  linkedStudyChapterId?: string | null;
  linkedTextbookId?: string | null;
  linkedTextbookTitle?: string | null;
  supabaseStatus?: 'ready' | 'missing' | 'not_configured' | 'error';
  supabaseError?: string | null;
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

export function createEmptyStudentProgress(): StudentCurriculumProgressState {
  return {
    completedTopicIds: [],
    bookmarkedTopicIds: [],
    flashcardRatings: {},
    quickCheckScores: {},
  };
}

export function computeTopicMastery(
  topic: StructuredCurriculumTopic,
  progress: StudentCurriculumProgressState
): number {
  const isCompleted = progress.completedTopicIds.includes(topic.id);
  const fcIds = (topic.flashcards || []).map((f) => f.id);
  const knownCards = fcIds.filter((id) => progress.flashcardRatings[id] === 'know').length;
  const fcRatio = fcIds.length > 0 ? knownCards / fcIds.length : null;
  const qc = progress.quickCheckScores[topic.id];
  const qcRatio = qc && qc.total > 0 ? qc.score / qc.total : null;

  let weightedSum = (isCompleted ? 1 : 0) * 0.4;
  let totalWeight = 0.4;

  if (fcRatio !== null) {
    weightedSum += fcRatio * 0.25;
    totalWeight += 0.25;
  }
  if (qcRatio !== null) {
    weightedSum += qcRatio * 0.35;
    totalWeight += 0.35;
  }
  return totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) : 0;
}

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول للوصول إلى المنهج الدراسي.');
  }
  return user.getIdToken();
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getBearerToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'تعذر تحميل بيانات المنهج حالياً.');
  }
  return data as T;
}

export const studentCurriculumService = {
  getOverview(): Promise<StudentCurriculumOverviewResponse> {
    return fetchJson<StudentCurriculumOverviewResponse>('/api/student-curriculum/overview');
  },

  getChapterDetail(chapterId: string): Promise<StudentChapterDetailResponse> {
    return fetchJson<StudentChapterDetailResponse>(
      `/api/student-curriculum/chapters/${encodeURIComponent(chapterId)}`
    );
  },

  getTopicQaMemory(
    topicId: string,
    params: { chapterId?: string; topicTitle?: string }
  ): Promise<{ items: StudentPublicQaItem[] }> {
    const qs = new URLSearchParams();
    if (params.chapterId) qs.set('chapterId', params.chapterId);
    if (params.topicTitle) qs.set('topicTitle', params.topicTitle);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return fetchJson<{ items: StudentPublicQaItem[] }>(
      `/api/student-curriculum/topics/${encodeURIComponent(topicId)}/qa${suffix}`
    );
  },

  getTopicQuickCheck(
    topicId: string,
    chapterId?: string
  ): Promise<{ items: StudentQuickCheckItem[] }> {
    const suffix = chapterId ? `?chapterId=${encodeURIComponent(chapterId)}` : '';
    return fetchJson<{ items: StudentQuickCheckItem[] }>(
      `/api/student-curriculum/topics/${encodeURIComponent(topicId)}/quick-check${suffix}`
    );
  },

  updateProgress(payload: {
    action: 'toggle_complete' | 'toggle_bookmark' | 'rate_flashcard' | 'record_quick_check' | 'visit_topic';
    topicId?: string;
    chapterId?: string;
    cardId?: string;
    rating?: 'know' | 'review';
    score?: number;
    total?: number;
  }): Promise<{ progress: StudentCurriculumProgressState }> {
    return fetchJson<{ progress: StudentCurriculumProgressState }>('/api/student-curriculum/progress', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
