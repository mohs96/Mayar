export type AiAssistantId =
  | 'math_tutor'
  | 'lecture_summarizer'
  | 'formula_extractor'
  | 'mistake_detector'
  | 'exam_generator'
  | 'student_level_analyzer'
  | 'revision_plan_assistant';

export type AiDialectMode = 'iraqi_friendly' | 'formal_arabic' | 'mixed_iraqi_formal';

export interface CurriculumContextInput {
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  unitId?: string;
  unitTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  textbookId?: string;
  textbookTitle?: string;
  editionId?: string;
  pageNumber?: number;
  printedPageNumber?: number;
  pageText?: string;
  educationalFileId?: string;
  allowUnpublishedForStaff?: boolean;
}

export interface RagVerifiedSource {
  sourceId: string;
  sourceType:
    | 'textbook_page'
    | 'lesson'
    | 'learning_objective'
    | 'ministerial_question'
    | 'question_bank'
    | 'educational_file'
    | 'teacher_input';
  sourceTitle: string;
  chapterTitle?: string;
  lessonTitle?: string;
  lectureName?: string;
  topic?: string;
  fileName?: string;
  pageNumber?: number;
  printedPageNumber?: number;
  pdfPageNumber?: number;
  excerpt: string;
  verifiedOfficial: boolean;
  score: number;
}

export interface VerifiedCitation {
  sourceId: string;
  sourceTitle: string;
  sourceType: RagVerifiedSource['sourceType'];
  pageNumber?: number;
  fileName?: string;
  verified: boolean;
}

export interface QuotaSnapshot {
  used: number;
  limit: number;
  remaining: number;
  minuteUsed: number;
  minuteLimit: number;
  minuteRemaining: number;
  enabled: boolean;
  resetAtIso: string;
}

export interface AiActorContext {
  uid: string;
  role: 'student' | 'teacher' | 'admin';
  authProvider: 'firebase' | 'supabase';
  supabaseUserId?: string | null;
  knownPiiValues?: string[];
  language?: 'ar' | 'en';
}

export interface AiEngineUsageTokens {
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface AiEngineResult<TData> {
  assistantId: AiAssistantId;
  dialect: AiDialectMode;
  modelUsed: string;
  data: TData;
  citations: VerifiedCitation[];
  retrievedSourcesCount: number;
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
  quota: QuotaSnapshot;
  tokensUsed?: AiEngineUsageTokens;
  durationMs: number;
}

// ============================================================================
// Anonymized Student Metrics (Strictly zero PII)
// ============================================================================

export interface AnonymizedStudentMetrics {
  gradeLevel: string;
  branch: string;
  questionsAnswered: number;
  correctAnswers: number;
  overallAccuracyPercent: number;
  streakDays: number;
  masteredTopics: Array<{ topic: string; accuracy: number }>;
  weakTopics: Array<{ topic: string; accuracy: number; attempts: number }>;
  mistakeCategorySummary: Record<string, number>;
  recurringMistakePatterns: Array<{
    topic: string;
    category: string;
    diagnosis: string;
    attemptCount: number;
  }>;
  recentExamScores: Array<{
    titleOrChapter: string;
    percentage: number;
    passed: boolean;
  }>;
  activePlanFocusTopics: string[];
}

// ============================================================================
// 1. Math Tutor Input & Output
// ============================================================================

export interface MathTutorInput {
  question: string;
  conversationHistory?: Array<{ role: 'user' | 'assistant' | 'ai'; content: string }>;
  dialect?: AiDialectMode;
  teachingStyle?: 'step_by_step' | 'socratic' | 'concise_ministerial' | 'detailed_beginner';
  context?: CurriculumContextInput;
  imageBase64?: string;
  mimeType?: string;
}

export interface MathTutorOutput {
  greeting: string;
  directAnswerSummary: string;
  conceptExplanation: string;
  steps: Array<{
    stepNumber: number;
    title: string;
    explanation: string;
    formulaLatex?: string;
  }>;
  finalResultLatex?: string;
  keyFormulasUsed: string[];
  hints: string[];
  ministerialTip?: string;
  comprehensionCheck?: {
    question: string;
    expectedHint: string;
  };
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
}

// ============================================================================
// 2. Lecture Summarizer Input & Output
// ============================================================================

export interface LectureSummarizerInput {
  lectureTitle?: string;
  lectureText?: string;
  detailLevel?: 'brief' | 'standard' | 'comprehensive';
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}

export interface LectureSummarizerOutput {
  title: string;
  overview: string;
  learningObjectives: string[];
  keyConcepts: Array<{
    conceptTitle: string;
    explanation: string;
    formulaLatex?: string;
    pageReference?: number | null;
  }>;
  solvedTakeaways: Array<{
    idea: string;
    stepsSummary: string;
    resultLatex?: string;
  }>;
  ministerialFocusPoints: string[];
  commonTraps: string[];
  quickReviewChecklist: string[];
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
}

// ============================================================================
// 3. Formula & Definition Extractor Input & Output
// ============================================================================

export interface FormulaExtractorInput {
  topicQuery?: string;
  sourceText?: string;
  includeDefinitions?: boolean;
  includeTheorems?: boolean;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}

export interface ExtractedFormulaItem {
  name: string;
  itemType: 'formula' | 'definition' | 'theorem' | 'rule';
  chapterOrTopic: string;
  latex: string;
  arabicExplanation: string;
  usageConditions: string;
  commonMistakeWarning: string;
  miniExample?: string;
  pageReference?: number | null;
}

export interface FormulaExtractorOutput {
  scopeTitle: string;
  summary: string;
  items: ExtractedFormulaItem[];
  studyTip: string;
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
}

// ============================================================================
// 4. Math Mistake Detector Input & Output
// ============================================================================

export interface MistakeDetectorInput {
  problemText: string;
  studentSolutionText?: string;
  expectedFinalAnswer?: string;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
  imageBase64?: string;
  mimeType?: string;
}

export type MathMistakeCategory =
  | 'None'
  | 'Conceptual'
  | 'Procedural'
  | 'SignError'
  | 'Calculation'
  | 'Notation'
  | 'FormulaMisapplication'
  | 'IncompleteSolution'
  | 'UnreadableImage';

export interface MistakeDetectorOutput {
  isLegible: boolean;
  isCorrect: boolean;
  scoreEstimatePercent: number;
  errorStepNumber: number | null;
  mistakeCategory: MathMistakeCategory;
  diagnosisArabic: string;
  whyMistakeHappened: string;
  correctedStepLatex: string;
  fullCorrectedSteps: Array<{
    stepNumber: number;
    title: string;
    explanation: string;
    formulaLatex?: string;
  }>;
  encouragementAndTip: string;
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
}

// ============================================================================
// 5. Exam Generator Input & Output
// ============================================================================

export interface ExamGeneratorInput {
  examTitle?: string;
  chapterIds?: string[];
  chapterTitles?: string[];
  topics?: string[];
  questionCount?: number;
  totalMarks?: number;
  difficultyMix?: 'balanced_ministerial' | 'easy_warmup' | 'medium' | 'challenging_ministerial';
  includeSolutions?: boolean;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}

export interface GeneratedExamQuestion {
  questionNumber: number;
  branchLabel: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  marks: number;
  questionType: 'essay' | 'multiple_choice' | 'proof' | 'numerical';
  questionText: string;
  options: string[];
  sourcePageReference?: number | null;
  finalAnswerLatex?: string;
  solutionSteps?: Array<{
    stepNumber: number;
    explanation: string;
    formulaLatex?: string;
  }>;
  markingRubric?: string;
}

export interface ExamGeneratorOutput {
  examTitle: string;
  examMode: 'official_staff_blueprint' | 'student_self_practice';
  durationMinutes: number;
  totalMarks: number;
  instructions: string[];
  questions: GeneratedExamQuestion[];
  distributionSummary: string;
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
}

// ============================================================================
// 6. Student Level Analyzer Input & Output
// ============================================================================

export interface StudentLevelAnalyzerInput {
  targetStudentId?: string;
  dialect?: AiDialectMode;
  focusChapterTitle?: string;
  context?: CurriculumContextInput;
}

export interface StudentLevelAnalyzerOutput {
  estimatedLevel: 'beginner' | 'developing' | 'proficient' | 'advanced';
  estimatedLevelArabic: string;
  readinessScorePercent: number;
  overallDiagnosis: string;
  strengths: Array<{
    topic: string;
    evidence: string;
  }>;
  weaknesses: Array<{
    topic: string;
    severity: 'high' | 'medium' | 'low';
    diagnosis: string;
    recommendedAction: string;
  }>;
  recurringMistakeInsights: string[];
  priorityChaptersToStudy: string[];
  next7DaysGoal: string;
  motivationalMessage: string;
  anonymizedMetricsSnapshot: AnonymizedStudentMetrics;
}

// ============================================================================
// 7. Revision Plan Assistant Input & Output
// ============================================================================

export interface RevisionPlanInput {
  daysAvailable: number;
  dailyStudyHours: number;
  planType?: 'comprehensive_review' | 'chapter_sprint' | 'ministerial_prep' | 'weakness_repair';
  targetChapters?: string[];
  examDateLabel?: string;
  useMyPerformanceData?: boolean;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}

export interface RevisionPlanDayItem {
  dayNumber: number;
  title: string;
  focusChapters: string[];
  estimatedMinutes: number;
  studyTasks: string[];
  practiceGoal: string;
  formulasToMemorize: string[];
  selfTestCheck: string;
}

export interface RevisionPlanOutput {
  planTitle: string;
  planType: string;
  totalDays: number;
  dailyHoursTarget: number;
  strategySummary: string;
  prioritizedWeakTopics: string[];
  schedule: RevisionPlanDayItem[];
  ministerialExamTips: string[];
  burnoutPreventionTip: string;
  hasSufficientSources: boolean;
  insufficientSourceNotice?: string;
}
