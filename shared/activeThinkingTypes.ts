export type MistakeCategory =
  | 'sign_error'
  | 'algebra_error'
  | 'formula_error'
  | 'missing_justification'
  | 'quadrant_angle_error'
  | 'incomplete_answer'
  | 'concept_gap';

export const MISTAKE_CATEGORY_LABELS_AR: Record<MistakeCategory, string> = {
  sign_error: 'خطأ في الإشارة',
  algebra_error: 'خطأ جبري / حسابي',
  formula_error: 'خطأ في القانون',
  missing_justification: 'نسيان التبرير الوزاري',
  quadrant_angle_error: 'خطأ الربع أو الزاوية',
  incomplete_answer: 'إجابة ناقصة',
  concept_gap: 'فجوة في المفهوم',
};

export interface StartCueStepHint {
  stepNumber: number;
  hintAr: string;
  nudgeLatex?: string | null;
}

export interface StartCueResponse {
  exerciseId: string;
  startCueAr: string;
  methodChoiceReasonAr: string;
  keyLawLatex?: string | null;
  stepHints: StartCueStepHint[];
  cached?: boolean;
}

export interface TwinExerciseStep {
  step_number: number;
  title: string;
  body: string;
  math_latex: string;
  why_explanation: string;
}

export interface TwinExercisePayload {
  twinId: string;
  sourceExerciseId: string;
  unitId: string;
  chapterId: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  title: string;
  statement: string;
  startCueAr: string;
  steps: TwinExerciseStep[];
  final_answer: string;
  common_mistake: string;
}

export interface PaperRubricCriterion {
  criterionAr: string;
  awardedMarks: number;
  maxMarks: number;
  status: 'correct' | 'partial' | 'missing' | 'wrong';
  noteAr: string;
}

export interface PaperGradeResponse {
  modelUsed: string;
  mode?: 'exercise' | 'freeform';
  subjectTopicAr?: string | null;
  detectedProblemLatex?: string | null;
  totalScore: number;
  maxMarks: number;
  percentage: number;
  verdict: 'full_mark' | 'good_with_deductions' | 'partial' | 'needs_retry';
  transcribedStudentWorkLatex: string;
  imageReadability: 'clear' | 'partially_unclear' | 'unreadable';
  readabilityWarningAr?: string | null;
  rubricBreakdown: PaperRubricCriterion[];
  firstErrorStepAr: string | null;
  correctedContinuationLatex?: string | null;
  ministerialDeductionWarnings: string[];
  extractedMistakes: Array<{
    category: MistakeCategory;
    titleAr: string;
    whatWentWrongAr: string;
    howToAvoidAr: string;
  }>;
  encouragementAr: string;
  loggedMistakeIds: string[];
  updatedExpectedScore?: number;
}

export interface PersonalMistakeRecord {
  id: string;
  unitId: string;
  chapterId: string;
  lessonTitle: string;
  exerciseId: string | null;
  category: MistakeCategory;
  titleAr: string;
  whatWentWrongAr: string;
  howToAvoidAr: string;
  occurrences: number;
  status: 'active' | 'improving' | 'eliminated';
  consecutiveCorrect: number;
  lastSeenIso: string;
  nextRetestIso: string;
}

export interface MistakeJournalSummary {
  activeCount: number;
  dueTodayCount: number;
  improvingCount: number;
  eliminatedCount: number;
  topCategories: Array<{
    category: MistakeCategory;
    labelAr: string;
    count: number;
  }>;
}

export interface MistakesListResponse {
  summary: MistakeJournalSummary;
  mistakes: PersonalMistakeRecord[];
}

export interface MistakeRetestQuestion {
  mistakeId: string;
  unitId: string;
  chapterId: string;
  category: MistakeCategory;
  mistakeTitleAr: string;
  statement: string;
  options: string[];
  correctOptionIndex: number;
  explanationAr: string;
  finalAnswerLatex: string;
}

export interface MistakeRetestPackResponse {
  questions: MistakeRetestQuestion[];
  sourceMode: 'gemini' | 'fallback';
}

export interface MistakeRetestSubmitResponse {
  updatedMistakes: PersonalMistakeRecord[];
  eliminatedNowIds: string[];
  expectedScore?: number;
  summary: MistakeJournalSummary;
}
