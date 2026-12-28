import type { PersonalMistakeRecord } from './activeThinkingTypes';
import type { FocusStatsState } from './focusOfflineTypes';
import type { CompactExamHistoryItem, RepairedPrerequisiteItem } from './rescueAndExamTypes';

export type StudentTrack = 'external' | 'regular' | 'revision';

export type DailyMinutesOption = 30 | 45 | 60 | 90 | 120;

export interface StudentStudyProfile {
  textbookId: string;
  studentTrack: StudentTrack;
  dailyMinutes: DailyMinutesOption;
  examDateIso: string;
  onboardingCompleted: boolean;
  diagnosticCompletedAt: string | null;
  lastActiveDateIso: string | null;
  streakDays: number;
}

export interface DiagnosticQuestionItem {
  exerciseId: string;
  chapterId: string;
  chapterTitle: string;
  unitId: string;
  lessonTitle: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  isMinisterial: boolean;
  statement: string;
  options: string[];
  correctOptionIndex: number;
  finalAnswer: string;
  commonMistake?: string | null;
}

export interface DiagnosticResponse {
  textbookId: string;
  textbookTitle: string;
  estimatedMinutes: number;
  questions: DiagnosticQuestionItem[];
  sourceMode: 'gemini' | 'deterministic' | 'mixed';
  emptyReasonAr?: string | null;
}

export interface UnitMasteryRecord {
  unitId: string;
  chapterId: string;
  title: string;
  masteryPct: number;
  attempts: number;
  correct: number;
  lastPracticedIso: string | null;
  nextReviewIso: string | null;
  ministerialWeight: number;
}

export type DailyMissionTaskKind =
  | 'lesson_concept'
  | 'guided_practice'
  | 'flashcard_review'
  | 'weakness_rescue';

export interface DailyMissionTask {
  id: string;
  kind: DailyMissionTaskKind;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  chapterId: string;
  unitId: string;
  targetRoute: string;
  priorityReason: string;
  completed: boolean;
  completedAtIso?: string | null;
}

export interface SilentRescheduleNotice {
  triggered: boolean;
  missedDays: number;
  messageAr: string;
  quickWinTitle: string;
}

export interface WeakPointAction {
  unitId: string;
  chapterId: string;
  lessonTitle: string;
  chapterTitle: string;
  currentMasteryPct: number;
  potentialScoreGain: number;
  targetRoute: string;
  reasonAr: string;
}

export type ScoreConfidenceLabelAr = 'تقدير أولي' | 'تقدير متوسط' | 'تقدير دقيق';

export interface ExpectedScoreBreakdown {
  expectedScore: number;
  confidenceLabelAr: ScoreConfidenceLabelAr;
  answeredCount: number;
  ministerialReadinessPct: number;
  syllabusCoveragePct: number;
  topWeakPoints: WeakPointAction[];
}

export interface ChapterProgressSummary {
  chapterId: string;
  title: string;
  masteryPct: number;
  completedLessons: number;
  totalLessons: number;
}

export interface StudyOsStateResponse {
  profile: StudentStudyProfile | null;
  hasPublishedContent: boolean;
  availableTextbooks: Array<{ id: string; title: string }>;
  todayDateIso: string;
  daysUntilExam: number | null;
  rescheduleNotice: SilentRescheduleNotice | null;
  scoreBreakdown: ExpectedScoreBreakdown;
  dailyMission: {
    dateIso: string;
    totalMinutes: number;
    completedCount: number;
    totalCount: number;
    tasks: DailyMissionTask[];
  };
  chapterProgress: ChapterProgressSummary[];
}

export interface DiagnosticSubmitAnswer {
  exerciseId: string;
  unitId: string;
  chapterId: string;
  selectedOptionIndex: number | null;
  selfAssessed?: 'known' | 'unsure' | 'unknown';
  timeSpentSec?: number;
}

export interface DiagnosticPerUnitResult {
  unitId: string;
  chapterId: string;
  title: string;
  answered: number;
  correct: number;
  masteryPct: number;
  nextReviewIso: string;
}

export interface DiagnosticSubmitResponse {
  scorePct: number;
  correctCount: number;
  totalCount: number;
  expectedScoreBreakdown: ExpectedScoreBreakdown;
  perUnitResults: DiagnosticPerUnitResult[];
  dailyMission: StudyOsStateResponse['dailyMission'];
  state: StudyOsStateResponse;
}

export interface PracticeSignalPayload {
  unitId: string;
  chapterId: string;
  isCorrect: boolean;
  kind: 'flashcard' | 'learn' | 'test' | 'solution';
  textbookId?: string;
}

export interface StoredStudyOsState {
  version: 1;
  profile: StudentStudyProfile;
  masteryByUnit: Record<string, UnitMasteryRecord>;
  dailyMissionDateIso: string | null;
  dailyMissionTasks: Array<{
    id: string;
    kind: DailyMissionTaskKind;
    chapterId: string;
    unitId: string;
    title: string;
    subtitle: string;
    estimatedMinutes: number;
    priorityReason: string;
    completed: boolean;
    completedAtIso?: string | null;
  }>;
  lastRescheduleDateIso?: string | null;
  lastRescheduleMissedDays?: number | null;
  totalPracticeSignals?: number;
  mistakeLog?: PersonalMistakeRecord[];
  repairedPrerequisites?: RepairedPrerequisiteItem[];
  examHistory?: CompactExamHistoryItem[];
  focusStats?: FocusStatsState;
  updatedAtIso: string;
}
