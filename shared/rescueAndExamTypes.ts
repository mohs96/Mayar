export type PrerequisiteSkillId =
  | 'signs_and_powers'
  | 'factoring_and_identities'
  | 'quadratic_formula'
  | 'complex_i_powers'
  | 'conjugate_division'
  | 'trig_special_angles'
  | 'unit_circle_quadrants'
  | 'trig_identities'
  | 'fractions_and_radicals'
  | 'derivative_rules'
  | 'integration_basics'
  | 'custom_ai';

export interface PrerequisiteDrillItem {
  id: string;
  statement: string;
  options: string[];
  correctOptionIndex: number;
  explanationAr: string;
}

export interface PrerequisiteRescueCard {
  skillId: PrerequisiteSkillId;
  titleAr: string;
  estimatedMinutes: 3;
  whyNeededAr: string;
  coreRuleMarkdown: string;
  coreRuleLatex: string;
  memoryTrickAr: string;
  workedExample: {
    problemLatex: string;
    steps: Array<{ labelAr: string; mathLatex: string }>;
  };
  drills: PrerequisiteDrillItem[];
  cached?: boolean;
}

export interface RepairedPrerequisiteItem {
  skillId: PrerequisiteSkillId;
  titleAr: string;
  repairedAtIso: string;
}

export type MinisterialExamMode = 'full_100' | 'half_50' | 'chapter_50';

export interface MinisterialBranch {
  branchId: string;
  branchLetter: 'أ' | 'ب' | 'ج';
  maxMarks: 10;
  sourceOrigin: 'published_bank' | 'ai_isomorphic_variant';
  exerciseId: string | null;
  unitId: string;
  chapterId: string;
  chapterTitle: string;
  lessonTitle: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  sourceLabel: string;
  statement: string;
  referenceSteps: Array<{
    step_number: number;
    title: string;
    body: string;
    math_latex: string;
  }>;
  referenceFinalAnswer: string;
  commonMistake?: string | null;
}

export interface MinisterialQuestion {
  questionNumber: number;
  questionLabelAr: string;
  maxMarks: 20 | 10;
  requiredBranchesCount: 2 | 1;
  hasInternalSkip: boolean;
  branches: MinisterialBranch[];
}

export interface MinisterialExamPaper {
  examId: string;
  textbookId: string;
  textbookTitle?: string;
  mode: MinisterialExamMode;
  titleAr: string;
  durationMinutes: number;
  totalMaxMarks: number;
  requiredQuestionsCount: number;
  allowFullQuestionSkip: boolean;
  instructionsAr: string[];
  publishedCoverageNoticeAr?: string | null;
  questions: MinisterialQuestion[];
  createdAtIso: string;
}

export interface BranchSubmissionResult {
  branchId: string;
  gradingMethod: 'paper_photo' | 'guided_self_check';
  awardedMarks: number;
  maxMarks: 10;
  rubricNotesAr: string[];
  firstErrorStepAr?: string | null;
  transcribedStudentWorkLatex?: string;
  extractedMistakes?: Array<{
    category: string;
    titleAr: string;
    whatWentWrongAr: string;
    howToAvoidAr: string;
  }>;
}

export interface MinisterialExamSummary {
  examId: string;
  dateIso: string;
  mode: MinisterialExamMode;
  totalScore: number;
  maxMarks: number;
  percentage: number;
  verdictAr: 'امتياز وزاري' | 'جيد جداً' | 'ناجح' | 'يحتاج إنقاذ';
  skippedQuestionNumber: number | null;
  autoDroppedNoticeAr?: string | null;
  elapsedMinutes: number;
  perChapterBreakdown: Array<{
    chapterId: string;
    chapterTitle: string;
    earned: number;
    max: number;
    pct: number;
  }>;
  loggedMistakesCount: number;
  recommendedRescueSkills: Array<{
    skillId: PrerequisiteSkillId;
    titleAr: string;
  }>;
  updatedExpectedScore: number;
}

export interface CompactExamHistoryItem {
  examId: string;
  dateIso: string;
  mode: MinisterialExamMode;
  totalScore: number;
  maxMarks: number;
  percentage: number;
  verdictAr: MinisterialExamSummary['verdictAr'];
  elapsedMinutes: number;
}

export interface ExamHistoryResponse {
  history: CompactExamHistoryItem[];
  bestScorePct: number;
  avgScorePct: number;
  completedExamsCount: number;
  repairedPrerequisitesCount: number;
  repairedPrerequisites: RepairedPrerequisiteItem[];
}
