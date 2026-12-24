export type UserRole = 'student' | 'teacher' | 'supervisor' | 'parent' | 'editor' | 'admin' | 'super_admin';
export type StudentGender = 'male' | 'female';
export type StudentStatus = 'pending' | 'active' | 'suspended' | 'expired' | 'graduated' | 'archived';

export * from './curriculumHierarchy';

export interface BaseUser {
  id: string; // Document ID
  uid: string; // Firebase Auth UID
  fullName: string;
  email: string;
  role: UserRole;
  gender?: StudentGender;
  studentCode?: string;
  status?: StudentStatus;
  isActive?: boolean;
  photoURL?: string;
  authProvider?: string;
  loginCount?: number;
  lastLoginAt?: string;
  governorate?: string;
  phone?: string;
  school?: string;
  className?: string;
  grade?: string;
  studyGoal?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  authProvider?: string;
  role: UserRole;
  gender?: StudentGender;
  governorate?: string;
  phone?: string;
  school?: string;
  className?: string;
  grade?: string;
  branch?: string;
  section?: string;
  studyGoal?: string;
  loginCount?: number;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Student extends BaseUser {
  studentCode: string;
  gender?: StudentGender;
  phone?: string;
  parentPhone?: string;
  governorate?: string;
  grade?: string;
  className?: string;
  school?: string;
  section?: string;
  branch?: 'scientific' | 'literary' | string;
  academicYear?: string;
  groupId?: string;
  status: StudentStatus;
  isActive: boolean;
  activatedAt?: string;
  lastLoginAt?: string;
}

export type CodeStatus = 'unused' | 'active' | 'used' | 'suspended' | 'expired' | 'revoked';

export interface StudentCode {
  id: string; // Document ID
  code: string;
  studentId?: string; // Set when activated
  uid?: string;
  usedBy?: string;
  activatedByName?: string;
  assignedStudentName?: string;
  gender?: StudentGender;
  governorate?: string;
  school?: string;
  phone?: string;
  branch?: string;
  batchId?: string;
  importSource?: 'manual' | 'bulk_generator' | 'excel' | 'csv' | 'google_sheets';
  status: CodeStatus;
  academicYear?: string;
  groupId?: string;
  createdBy?: string;
  createdAt: string;
  activatedAt?: string;
  expiresAt?: string;
  notes?: string;
  updatedAt: string;
}

export type ContentStatus = 'draft' | 'published' | 'archived';

export interface Chapter {
  id: string;
  countryId?: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  termId?: string;
  editionId?: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  order: number;
  status: ContentStatus;
  coverImage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Unit {
  id: string;
  chapterId: string;
  termId?: string;
  subjectId?: string;
  gradeId?: string;
  branchId?: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  order: number;
  status: ContentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface LessonFormula {
  title: string;
  latex: string;
  meaning: string;
  whenToUse: string;
  howToIdentify: string;
}

export interface LessonWorkedStep {
  stepNumber: number;
  action: string;
  math: string;
  why: string;
}

export interface LessonWorkedExample {
  title?: string;
  problem: string;
  steps: LessonWorkedStep[];
  result: string;
}

export interface LessonCommonMistake {
  mistake: string;
  correction: string;
  tip: string;
}

export interface LessonInteractiveQuestion {
  questionText: string;
  options?: string[];
  correctAnswer: string;
  hint: string;
  explanation: string;
}

export interface ExecutiveSummaryCard {
  badge: string;
  title: string;
  keyPoint: string;
  formulaLatex?: string;
}

export interface ComparisonTableData {
  title?: string;
  headers: string[];
  rows: string[][];
}

export type ProgressiveExampleLevel = 'starter' | 'textbook' | 'ministerial_level';

export interface WorkedExampleStep {
  stepNumber: number;
  stageLabel: string;
  mathLatex: string;
  whyIraqi: string;
  watchOut?: string;
}

export interface ProgressiveWorkedExample {
  id?: string;
  level: ProgressiveExampleLevel;
  title: string;
  problem: string;
  steps: WorkedExampleStep[];
  result: string;
  label?: string;
}

export interface MinisterialTrapItem {
  trapTitle: string;
  wrongApproachLatex: string;
  rightApproachLatex: string;
  goldenRule: string;
}

export interface ExamBlueprint {
  typicalMarks: string;
  keyIndicatorsInQuestion: string[];
  decisionTreeSteps: string[];
}

export interface LessonStructuredContent {
  beforeYouStart?: {
    whatYouWillLearn: string[];
    prerequisites: string[];
    whyItMatters: string;
  };
  coreConcept?: string;
  detailedExplanation?: string;
  formulas?: LessonFormula[];
  workedExample?: LessonWorkedExample;
  workedExamples?: ProgressiveWorkedExample[];
  commonMistakes?: LessonCommonMistake[];
  ministerialTraps?: MinisterialTrapItem[];
  executiveSummaryCards?: ExecutiveSummaryCard[];
  comparisonTable?: ComparisonTableData;
  examBlueprint?: ExamBlueprint;
  tryYourself?: LessonInteractiveQuestion;
  miniQuiz?: LessonInteractiveQuestion[];
  explanationLevels?: {
    quick: string; // Level 1: سريع جداً
    simplified: string; // Level 2: مبسط مع تشبيه واقعي
    detailed: string; // Level 3: تفصيلي أكاديمي
    advanced: string; // Level 4: أكاديمي متقدم مع حالات خاصة
  };
}

export interface Lesson {
  id: string;
  unitId: string;
  chapterId: string; // Added to make querying easier
  title: string;
  titleEn?: string;
  slug: string;
  description: string;
  descriptionEn?: string;
  learningObjectives: string[];
  learningObjectivesEn?: string[];
  content: string; // Markdown Content
  contentEn?: string;
  structuredContent?: LessonStructuredContent;
  formulas?: string[];
  examples?: string[];
  notes?: string;
  notesEn?: string;
  videoUrl?: string;
  attachments?: { name: string; url: string }[];
  duration: number; // in minutes
  order: number;
  status: ContentStatus;
  // Hierarchy & Multi-Country Scope (Optional for backward compatibility)
  countryId?: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  termId?: string;
  editionId?: string;
  bookId?: string;
  learningObjectiveDetails?: Array<{
    id: string;
    title: string;
    bloomLevel?: string;
  }>;
  textbookPageStart?: number;
  textbookPageEnd?: number;
  textbookExcerpt?: string;
  textbookDocumentId?: string;
  linkedMinisterialQuestionIds?: string[];
  linkedFlashcardIds?: string[];
  linkedQuizExamId?: string;
  mediaFiles?: Array<{
    type: 'pdf' | 'image' | 'audio' | 'video' | 'doc';
    title: string;
    url: string;
    sizeBytes?: number;
  }>;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentProgress {
  id: string;
  studentId: string;
  lessonId: string;
  chapterId: string;
  unitId: string;
  status: 'not_started' | 'in_progress' | 'completed';
  progressPercent: number;
  startedAt: string;
  completedAt?: string;
  lastAccessedAt: string;
  timeSpent: number; // in seconds
}

export interface Note {
  id: string;
  studentId: string;
  lessonId?: string;
  questionId?: string; // Added for question notes
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface Bookmark {
  id: string;
  studentId: string;
  lessonId?: string;
  questionId?: string; // Added for question bookmarks
  createdAt: string;
}

export type QuestionResponseType = 
  | 'WORKED_SOLUTION'
  | 'PROOF'
  | 'DERIVATION'
  | 'SHORT_TEXT'
  | 'NUMERIC'
  | 'MULTIPLE_CHOICE'
  | 'IMAGE_SUBMISSION';

export type QuestionType = 
  | QuestionResponseType
  | 'multiple_choice' 
  | 'true_false' 
  | 'fill_blank'
  | 'definition'
  | 'essay'
  | 'math_problem'
  | 'proof'
  | 'matching'
  | 'ordering'
  | 'image_response'
  | 'handwritten'
  | 'numerical';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'very_hard';

export type SubmissionStatus = 
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PROCESSING'
  | 'AI_ANALYZED'
  | 'WAITING_FOR_TEACHER'
  | 'GRADED'
  | 'RETURNED'
  | 'RESUBMISSION_REQUIRED';

export interface SubmissionPage {
  id: string;
  pageNumber: number;
  originalUrl: string; // Original uploaded image
  storagePath?: string;
  rotation?: number; // 0, 90, 180, 270
  filter?: 'none' | 'contrast' | 'sharpen';
  thumbnailUrl?: string;
  uploadedAt: string;
}

export interface SubmissionAiAnalysis {
  isLegible: boolean;
  legibilityConfidence: number;
  legibilityMessage?: string;
  detectedSteps?: {
    stepNumber: number;
    description: string;
    mathExpression?: string;
    isCorrect: boolean;
    mistakeType?: string;
    feedback?: string;
  }[];
  lawsUsed?: string[];
  finalResultMatches?: boolean;
  identifiedMistakeCategory?: string; // Sign Error, Formula Selection, Integration Constant, etc.
  suggestedScore?: number;
  maxScore?: number;
  suggestedFeedback?: string;
  analyzedAt: string;
}

export interface StudentSubmission {
  id: string;
  studentId: string;
  studentName?: string;
  questionId: string;
  examAttemptId?: string;
  assignmentAttemptId?: string;
  pages: SubmissionPage[];
  submittedAt: string;
  status: SubmissionStatus;
  aiAnalysis?: SubmissionAiAnalysis;
  teacherGrade?: number;
  maxGrade?: number;
  teacherFeedback?: string;
  gradedBy?: string;
  gradedByName?: string;
  gradedAt?: string;
  revisionNumber: number;
  stepNotes?: {
    stepIndex: number;
    comment: string;
    deduction?: number;
  }[];
  mistakeTags?: string[];
  resubmissionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionMatchingPair {
  left: string;
  right: string;
}

export interface QuestionRubricStep {
  stepTitle: string;
  marks: number;
}

export type MistakeSeverity = 'simple' | 'intermediate' | 'complex';

export interface CommonMistakeGuidanceItem {
  severity: MistakeSeverity;
  title: string;
  wrongPattern: string;
  whyStudentsFallForIt: string;
  correctionGuide: string;
  checkRule?: string;
}

export interface ExtractedConceptItem {
  id: string;
  kind: 'explanation' | 'solved_example' | 'definition';
  title: string;
  topic: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  summaryMarkdown: string;
  problemStatement?: string;
  solutionSteps?: string[];
  sourcePageNumber?: number;
}

export type SolutionTemplateType =
  | 'sequential_steps'     // Integrals, complex numbers, algebraic simplifications
  | 'multi_stage_linked'   // Conic sections & linked multi-concept problems
  | 'word_problem_rates'   // Related rates & applied word problems
  | 'concept_summary';     // Rules, tables, flowcharts

export interface StructuredSolutionStep {
  id?: string;
  mathLatex: string;             // Pure LaTeX/math line (rendered LTR)
  annotation?: string;           // Short Arabic badge beside step e.g. "توفير مشتقة داخل القوس"
  highlightNote?: string;        // Optional expandable student tip / common trap note
  equationLabel?: string;        // Optional e.g. "(1)", "(2)", "(*)"
  accent?: 'default' | 'transform' | 'rule' | 'result';
}

export interface StructuredSolutionStage {
  title: string;                 // e.g. "القطع المكافئ", "القطع الزائد", "العلاقة الأساسية"
  badge?: string;                // e.g. "المرحلة 1"
  steps: StructuredSolutionStep[];
  connectorToNext?: string;      // e.g. "بؤرة المكافئ = إحدى بؤرتي الزائد ⬅ c = 4"
}

export interface StructuredSolutionGiven {
  symbol: string;                // e.g. "x", "dy/dt", "A"
  label: string;                 // e.g. "طول الصفيحة", "معدل تغير العرض"
  value: string;                 // e.g. "?", "8 cm", "96 cm² (ثابت)"
  isTarget?: boolean;            // Highlights the unknown being solved for
}

export interface StructuredSolutionMethod {
  label: string;                 // e.g. "الطريقة الأولى", "الطريقة الثانية"
  steps: StructuredSolutionStep[];
}

export interface StructuredMathSolution {
  template: SolutionTemplateType;
  strategySummary?: string;      // 1-line roadmap before calculations
  strategyFlow?: string[];       // Optional micro-flowchart chips
  givens?: StructuredSolutionGiven[]; // Used by word_problem_rates
  stages?: StructuredSolutionStage[]; // Used by multi_stage_linked & word_problem_rates
  methods?: StructuredSolutionMethod[]; // Used by sequential_steps (supports tabs for 2+ methods)
  finalAnswerLatex?: string;
  finalAnswerText?: string;      // e.g. "معدل النقصان في العرض 2 cm/s"
  diagramSvg?: string;           // Optional sanitized inline SVG for geometry/conics
  footerCredit?: string;         // Subtle footer attribution instead of intrusive watermarks
}

export interface Question {
  id: string;
  questionText: string;
  questionTextEn?: string;
  questionType: QuestionType;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  topic?: string;
  topicEn?: string;
  difficulty: Difficulty;
  options?: string[]; // For MCQ
  optionsEn?: string[];
  matchingPairs?: QuestionMatchingPair[]; // For matching questions
  orderingItems?: string[]; // Correct order for ordering questions
  orderingShuffled?: string[]; // Shuffled items served to students during exam attempts
  acceptedAnswers?: string[]; // Multiple accepted text/numeric answers for fill_blank/definition
  rubricSteps?: QuestionRubricStep[]; // Step-by-step mark distribution for math/proof/essay
  requiresPaperUpload?: boolean; // Enables handwritten paper upload for this question
  defaultMarks?: number;
  correctAnswer: string | string[]; // Can be an array for multiple correct options or ordering
  solution: string; // The full solution (Markdown + Math)
  solutionEn?: string;
  structuredSolution?: StructuredMathSolution; // Optional rich adaptive pedagogical solution
  explanation?: string;
  explanationEn?: string;
  hints?: string[];
  hintsEn?: string[];
  commonMistakeGuidance?: CommonMistakeGuidanceItem[];
  derivedFromQuestionIds?: string[];
  tags: string[];
  source?: string;
  sourceYear?: number;
  sourceRound?: string;
  isMinisterial: boolean;
  // Multi-Country & Central Bank Classification
  countryId?: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  termId?: string;
  editionId?: string;
  bookId?: string;
  objectiveIds?: string[];
  status: ContentStatus;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type VerificationStatus = 'pending' | 'verified' | 'rejected';
export type RecurrenceLevel = 'low' | 'medium' | 'high';
export type MinisterialRound = 'first' | 'second' | 'third' | 'preliminary' | 'supplementary';

export interface MinisterialQuestion {
  id: string;
  questionBankId: string; // Refers to the Question above
  year: number;
  round: MinisterialRound;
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
  marks?: number;
  sourceReference?: string;
  verificationStatus: VerificationStatus;
  recurrenceLevel: RecurrenceLevel;
  aiClassification?: AiClassificationConfidence;
  aiClassificationStatus?: 'pending' | 'approved' | 'rejected' | 'modified';
  duplicateInfo?: DuplicateMatchInfo;
  createdAt: string;
  updatedAt: string;
}

export interface MinisterialExamPaper {
  id: string;
  title: string;
  titleEn?: string;
  countryId?: string;
  stageId: string;
  gradeId: string; // e.g., grade-6-primary, grade-3-intermediate, grade-6-preparatory
  gradeName: string;
  gradeNameEn?: string;
  branchId?: string;
  branchName?: string;
  branchNameEn?: string;
  subjectId: string;
  subjectName: string;
  subjectNameEn?: string;
  year: number;
  round: MinisterialRound;
  officialQuestionsUrl?: string;
  officialAnswersUrl?: string;
  totalMarks: number;
  durationMinutes?: number;
  markDistribution: Array<{
    chapterId?: string;
    chapterTitle: string;
    marks: number;
    questionCount?: number;
  }>;
  linkedQuestionIds: string[];
  verifiedOfficial: boolean; // True only for verified official papers
  notes?: string;
  status: ContentStatus;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

// Stats tracking for students
export interface StudentStats {
  id: string; // Same as studentId
  questionsAnswered: number;
  correctAnswers: number;
  wrongAnswers: number;
  successRate: number; // percentage
  timeSpent: number; // in seconds
  weakChapters: Record<string, number>; // chapterId -> error count
  weakTopics: Record<string, number>; // topic -> error count
  weakDifficulties: Record<Difficulty, number>;
  currentStreak?: number;
  longestStreak?: number;
  lastStudyDate?: string;
}

export interface StudentQuestionAttempt {
  id: string;
  studentId: string;
  questionId: string;
  isCorrect: boolean;
  userAnswer: string | string[];
  earnedMarks?: number;
  maxMarks?: number;
  topic?: string;
  topicId?: string;
  chapterId?: string;
  attemptType?: string;
  timeSpent: number; // in seconds
  createdAt: string;
}

export type ExamType = 'practice' | 'lesson_test' | 'unit_test' | 'chapter_test' | 'comprehensive' | 'ministerial_simulation' | 'diagnostic';

export type ExamDeliveryMode = 'electronic' | 'paper' | 'hybrid';

export interface ExamVariant {
  modelCode: string; // 'A', 'B', 'C', 'D'
  questionOrder: string[]; // Ordered question IDs for this model
}

export interface Exam {
  id: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  instructions: string;
  instructionsEn?: string;
  type: ExamType;
  deliveryMode?: ExamDeliveryMode;
  creationMode?: 'manual' | 'auto';
  // Hierarchy linking
  countryId?: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  topic?: string;
  difficulty: Difficulty;
  difficultyDistribution?: {
    easy: number;
    medium: number;
    hard: number;
    very_hard: number;
  };
  questionCount: number;
  durationMinutes: number;
  totalMarks: number;
  passingScore: number;
  modelsCount?: number;
  variants?: ExamVariant[];
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  showResultImmediately: boolean;
  showResultTiming?: 'immediate' | 'after_close' | 'after_teacher_approval';
  showCorrectAnswers: boolean;
  allowRetake: boolean;
  maxAttempts: number;
  allowConnectionRecovery?: boolean;
  includeMinisterial?: boolean;
  includePractice?: boolean;
  paperExamConfig?: {
    ministryHeader?: string;
    schoolName?: string;
    academicYear?: string;
    notes?: string;
  };
  startAt?: string;
  endAt?: string;
  status: ContentStatus | 'closed';
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExamQuestion {
  id: string; 
  examId: string;
  questionId: string;
  order: number;
  marks: number;
  createdAt: string;
}

export type AttemptStatus = 'in_progress' | 'submitted' | 'graded' | 'expired' | 'cancelled';
export type AttemptGradingStatus = 'AUTO_GRADED' | 'PENDING_TEACHER' | 'PARTIALLY_GRADED' | 'FULLY_GRADED';

export interface Attempt {
  id: string;
  examId: string;
  studentId: string;
  studentName?: string;
  attemptNumber: number;
  variantCode?: string;
  startedAt: string;
  submittedAt?: string;
  durationSeconds?: number;
  status: AttemptStatus;
  gradingStatus?: AttemptGradingStatus;
  currentQuestionIndex?: number;
  markedForReview?: string[];
  lastHeartbeatAt?: string;
  chapterId?: string;
  subjectId?: string;
  totalQuestions: number;
  answeredQuestions: number;
  correctAnswers: number;
  wrongAnswers: number;
  skippedQuestions: number;
  earnedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  passingScore?: number;
  gradedBy?: string;
  gradedByName?: string;
  gradedAt?: string;
  teacherNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentAnswer {
  id: string; 
  attemptId: string;
  studentId: string;
  examId: string;
  questionId: string;
  selectedAnswer?: string | string[]; 
  textAnswer?: string;
  matchingAnswer?: Record<string, string>;
  orderingAnswer?: string[];
  imageUrls?: string[];
  submissionId?: string; // Link to studentSubmissions if handwritten/paper solution uploaded
  isCorrect?: boolean; 
  earnedMarks?: number;
  maxMarks?: number;
  gradingStatus?: 'AUTO_GRADED' | 'PENDING_TEACHER' | 'GRADED';
  teacherFeedback?: string;
  mistakeCategory?: string;
  aiSuggestedMarks?: number;
  aiFeedback?: string;
  aiMistakesDetected?: string[];
  gradedBy?: string;
  gradedAt?: string;
  timeSpentSeconds?: number; 
  answeredAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalStudyPlanItem {
  id: string;
  dayIndex: number;
  dateLabel: string;
  taskType: 'lesson_review' | 'mistake_fix' | 'practice_drill' | 'textbook_reading' | 'mock_exam';
  title: string;
  description: string;
  topic?: string;
  chapterId?: string;
  lessonId?: string;
  textbookId?: string;
  textbookPage?: number;
  questionIds?: string[];
  estimatedMinutes: number;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
}

export interface PersonalStudyPlan {
  id: string; // studentId
  studentId: string;
  dailyAvailableMinutes: number;
  upcomingExamDate?: string;
  upcomingExamTitle?: string;
  focusTopics: string[];
  items: PersonalStudyPlanItem[];
  generatedAt: string;
  updatedAt: string;
}


export interface StudentGroup {
  id: string;
  name: string;
  description?: string;
  academicYear?: string;
  school?: string;
  branch?: string;
  section?: string;
  teacherId?: string;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export type ImportStatus = 'in_progress' | 'completed' | 'failed' | 'partial';

export interface StudentImportLog {
  id: string;
  source: 'google_sheets' | 'csv' | 'excel';
  fileName?: string;
  sheetId?: string;
  importedBy: string;
  startedAt: string;
  completedAt?: string;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  status: ImportStatus;
  errors?: any[];
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: any;
  createdAt: string;
}

export type MistakeCategory = 
  | 'Conceptual' 
  | 'Formula' 
  | 'Calculation' 
  | 'Sign' 
  | 'Algebra' 
  | 'Method selection' 
  | 'Misreading';

export interface StudentMistakeRecord {
  id: string;
  studentId: string;
  questionId: string;
  questionText: string;
  options?: string[];
  userAnswer: string | string[];
  correctAnswer: string | string[];
  topic: string;
  topicId?: string;
  lessonId?: string;
  chapterId?: string;
  mistakeCategory: MistakeCategory;
  mistakeType?: string;
  source?: 'TEACHER_VERIFIED' | 'AI_SUGGESTED' | 'SELF_REPORTED';
  teacherVerified?: boolean;
  verifiedBy?: string;
  verifiedByName?: string;
  teacherFeedback?: string;
  earnedMarks?: number;
  maxMarks?: number;
  diagnosis: string;
  remediation: string;
  resolved: boolean;
  attemptCount: number;
  lastAttemptedAt: string;
  createdAt: string;
  updatedAt?: string;
}

export interface StudentTopicMastery {
  id: string;
  studentId: string;
  topic: string;
  chapterId?: string;
  unitId?: string;
  masteryPercent: number;
  masteryLevel?: 'MASTERED' | 'PROFICIENT' | 'PRACTICING' | 'NEEDS_FOCUS' | 'INSUFFICIENT_DATA' | 'UNKNOWN';
  hasSufficientData?: boolean;
  confidence: 'low' | 'medium' | 'high';
  attempts: number;
  correct: number;
  wrong: number;
  totalPointsEarned?: number;
  totalPointsPossible?: number;
  verifiedMistakesCount?: number;
  recentPerformance: 'improving' | 'struggling' | 'mastered' | 'new';
  lastStudied: string;
  difficultyReached: Difficulty;
}

export interface SmartStudySession {
  id: string;
  studentId: string;
  durationMinutes: 15 | 30 | 45 | 60;
  topic: string;
  currentStepIndex: number;
  steps: Array<{
    type: 'review' | 'learn' | 'practice' | 'test' | 'summary';
    title: string;
    durationMinutes: number;
    completed: boolean;
  }>;
  learnedPoints: string[];
  mistakesMade: Array<{
    question: string;
    errorType: string;
    note: string;
  }>;
  reviewRecommendations: string[];
  scorePercent?: number;
  masteryGained?: number;
  completed: boolean;
  startedAt: string;
  completedAt?: string;
}

export interface AiGeneratedQuestion {
  id: string;
  topic: string;
  difficulty: Difficulty;
  questionType: QuestionType;
  questionText: string;
  options?: string[];
  correctAnswer: string;
  solution: string;
  explanation: string;
  hints: string[];
  mistakeTrap?: string;
  isAiGenerated: true;
  verified: boolean;
  createdAt: string;
}

export type ContentWorkflowStatus = 'draft' | 'review' | 'approved' | 'published';

export interface TextbookChapterSource {
  id: string; // e.g. 'ch-src-1'
  chapterOrder: number; // 1..6
  chapterId?: string; // Firestore chapters doc ID if linked
  chapterTitle: string;
  pdfUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileHashSha256?: string;
  totalPdfPages?: number;
  pdfPageOffset: number; // Independent offset per PDF: printedPage = pdfPage + pdfPageOffset
  printedPageStart?: number;
  printedPageEnd?: number;
  indexedPagesCount?: number;
  ocrPagesCount?: number;
  failedPagesCount?: number;
  extractionStatus?: 'pending' | 'previewed' | 'indexed' | 'partial' | 'failed';
  lastValidatedAt?: string;
}

export interface Textbook {
  id: string;
  title: string;
  titleEn?: string;
  grade: string;
  academicYear?: string;
  edition?: string;
  editionId?: string; // Reference to curriculumBookEditions document
  editionNumber?: string;
  publicationYear?: number;
  hijriYear?: string | number;
  publisher?: string;
  language?: string;
  subject?: string;
  description?: string;
  descriptionEn?: string;
  fileUrl?: string;
  fileName?: string;
  pdfUrl?: string;
  fileSize?: number;
  totalPages?: number;
  pdfPageOffset?: number; // فارق ترقيم صفحات PDF عن أرقام الصفحات المطبوعة في الكتاب (e.g. -4 when printed p1 is PDF p5)
  sourceMode?: 'single_pdf' | 'multi_chapter_pdf';
  expectedChaptersCount?: number;
  chapterSources?: TextbookChapterSource[];
  // Multi-Country Hierarchy Integration
  countryId?: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  termIds?: string[];
  coverImageUrl?: string;
  dedupKey?: string;
  indexingStatus?: 'empty' | 'partial' | 'needs_ocr' | 'has_failures' | 'indexed';
  indexedPagesCount?: number;
  needsOcrPagesCount?: number;
  failedPagesCount?: number;
  status: ContentWorkflowStatus;
  chapters?: Array<{
    chapterNumber: number;
    title: string;
    startPage: number;
    endPage: number;
    chapterId?: string;
    chapterSourceId?: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

// التفاعل مع الكتاب الرقمي (Highlights, Notes, Bookmarks, Reading Progress)
export interface TextbookHighlight {
  id: string;
  studentId: string;
  textbookId: string;
  pageNumber: number; // رقم صفحة PDF
  printedPageNumber?: number; // رقم الصفحة المطبوعة
  selectedText: string;
  color: 'yellow' | 'green' | 'blue' | 'pink' | 'purple';
  position?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  };
  note?: string; // ملاحظة مرفقة مع التظليل
  createdAt: string;
  updatedAt?: string;
}

export interface TextbookNote {
  id: string;
  studentId: string;
  textbookId: string;
  pageNumber: number;
  printedPageNumber?: number;
  lessonId?: string;
  chapterId?: string;
  title?: string;
  content: string;
  tags?: string[];
  color?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TextbookBookmark {
  id: string;
  studentId: string;
  textbookId: string;
  pageNumber: number;
  printedPageNumber?: number;
  title: string;
  createdAt: string;
}

export interface StudentTextbookProgress {
  id: string; // `${studentId}_${textbookId}`
  studentId: string;
  textbookId: string;
  lastReadPage: number;
  lastReadPrintedPage?: number;
  highestReadPage: number;
  totalPages: number;
  progressPercent: number; // (highestReadPage / totalPages) * 100
  totalTimeSpentSeconds: number;
  completedLessonIds?: string[];
  answeredQuestionIds?: string[];
  lastReadAt: string;
  updatedAt: string;
}

export type TextbookPageExtractionMethod = 'text' | 'ocr' | 'manual' | 'failed';
export type TextbookPageExtractionStatus = 'indexed' | 'needs_ocr' | 'failed' | 'pending';

export interface TextbookPage {
  id: string;
  textbookId: string;
  editionId?: string;
  chapterSourceId?: string;
  chapterOrder?: number;
  pdfFileName?: string;
  pdfFileHashSha256?: string;
  countryId?: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId?: string;
  termId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  pageNumber: number; // Canonical display/printed page number (for backward compatibility)
  pdfPageNumber?: number; // Exact 1-based page number inside the PDF file
  printedPageNumber?: number; // Printed book page number inside textbook margin
  detectedPrintedPageNumber?: number;
  printedPageNumberSource?: 'detected' | 'offset' | 'manual';
  pdfPageOffsetApplied?: number;
  title?: string;
  heading?: string;
  summary?: string;
  extractedText?: string;
  extractedFormulas?: string[];
  hasGarbledMath?: boolean;
  contentSnippet?: string;
  pageImageUrl?: string;
  extractionMethod?: TextbookPageExtractionMethod;
  extractionStatus?: TextbookPageExtractionStatus;
  failureReason?: string;
  dedupKey?: string;
  status?: ContentWorkflowStatus;
  topics?: string[];
  aiLinking?: TextbookPageAiLinking;
  createdAt: string;
  updatedAt?: string;
}

export type FlashcardCategory = 
  | 'common_mistake' 
  | 'critical_note' 
  | 'exam_warning' 
  | 'must_remember_idea' 
  | 'formula_trap'
  | 'sign_error'
  | 'missing_constant'
  | 'simplification_trap'
  | 'domain_error'
  | 'formula_confusion'
  | 'other';

export type FlashcardPriority = 'high' | 'medium' | 'low';

export interface FlashcardAiExplanation {
  simplifiedTitle: string; // عنوان مبسط مثل: ⚠️ لا تنسَ C
  shortExplanation: string; // شرح مختصر
  whyIsItWrong: string; // لماذا هذا خطأ؟
  howToAvoid: string; // كيف أتجنبه؟
  whatToRemember: string; // ماذا أتذكر في الامتحان؟
  formulaOrLatex?: string; // معادلة أو صيغة KaTeX
  relatedFormula?: string;
}

export interface Flashcard {
  id: string;
  title: string;
  originalImageUrl: string;
  imageFileName?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  topic: string;
  category: FlashcardCategory;
  priority: FlashcardPriority;
  status: ContentWorkflowStatus;
  aiExplanation?: FlashcardAiExplanation;
  aiClassification?: FlashcardAiClassification;
  aiClassificationStatus?: 'pending' | 'approved' | 'rejected' | 'modified';
  tags?: string[];
  relatedQuestionIds?: string[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FlashcardReview {
  id: string;
  studentId: string;
  flashcardId: string;
  mastered: boolean;
  needsReview: boolean;
  reviewedAt: string;
  reviewCount: number;
}

export type MinisterialBatchStatus = 'imported' | 'processing' | 'review' | 'approved' | 'published';

export interface AiClassificationConfidence {
  chapterTitle?: string;
  chapterConfidence?: number; // e.g. 0.96 (96%)
  topic?: string;
  topicConfidence?: number; // e.g. 0.91 (91%)
  unitTitle?: string;
  lessonTitle?: string;
  questionType?: QuestionType;
  difficulty?: Difficulty;
  mistakeCategory?: string;
  priority?: FlashcardPriority;
  explanation?: string;
  overallConfidence: number; // 0 to 1
  needsReview: boolean;
}

export interface DuplicateMatchInfo {
  matchStatus: 'new' | 'similar' | 'duplicate';
  similarityScore: number; // 0 to 1
  similarQuestionId?: string;
  similarQuestionText?: string;
  notes?: string;
}

export interface FlashcardAiClassification {
  chapterTitle?: string;
  chapterConfidence?: number;
  unitTitle?: string;
  lessonTitle?: string;
  topic?: string;
  topicConfidence?: number;
  mistakeCategory?: FlashcardCategory;
  priority?: FlashcardPriority;
  confidence: number;
  title?: string;
  whyIsItWrong?: string;
  howToAvoid?: string;
  whatToRemember?: string;
  shortExample?: string;
  goldenRule?: string;
  isReliable: boolean;
  unreliableReason?: string;
}

export interface MinisterialBatch {
  id: string;
  title: string;
  sourceType?: 'pdf' | 'image' | 'csv' | 'excel' | 'json';
  sourceDocumentName?: string;
  fileName?: string;
  year?: number;
  round?: MinisterialRound;
  chapterId?: string;
  unitId?: string;
  totalQuestions: number;
  importedQuestions: number;
  status: MinisterialBatchStatus;
  notes?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TextbookPageAiLinking {
  suggestedChapterId?: string;
  suggestedChapterTitle?: string;
  suggestedLessonId?: string;
  suggestedLessonTitle?: string;
  heading?: string;
  confidence: number;
  extractedKeyTopics?: string[];
  status?: 'pending' | 'approved' | 'rejected';
}

// ==========================================================
// Phase 4: Parent Portal & Educational Supervisor Models
// ==========================================================

export type ParentLinkStatus = 'pending_student_consent' | 'active' | 'rejected' | 'revoked';
export type ParentRelationship = 'father' | 'mother' | 'guardian' | 'other';

export interface ParentStudentLink {
  id: string;
  parentId: string;
  parentEmail?: string;
  parentName?: string;
  studentId: string;
  studentName?: string;
  studentCode?: string;
  relationship: ParentRelationship;
  status: ParentLinkStatus;
  consentMethod: 'student_code_with_approval' | 'admin_verified' | 'direct_invite';
  inviteCode?: string;
  requestedAt: string;
  approvedAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParentLinkInvite {
  id: string; // Uppercase alphanumeric code e.g. MYR-48291A
  code: string;
  studentId: string;
  studentName?: string;
  studentCode?: string;
  createdBy: string;
  createdByRole: 'student' | 'admin' | 'super_admin';
  targetParentEmail?: string;
  requireStudentApproval: boolean;
  status: 'active' | 'used' | 'expired' | 'revoked';
  usedByParentId?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupervisorScope {
  id: string; // supervisorUid
  supervisorId: string;
  supervisorName?: string;
  supervisorEmail?: string;
  scopeMode: 'scoped' | 'all';
  allowedSchools: string[];
  allowedGroupIds: string[];
  allowedGradeIds: string[];
  allowedBranches: string[];
  allowedSubjectIds: string[];
  allowedTeacherIds: string[];
  notes?: string;
  assignedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type SupervisorReviewTargetType = 'question' | 'lesson' | 'textbook' | 'exam' | 'ministerial_paper';
export type SupervisorReviewDecision = 'approved' | 'needs_revision' | 'scientific_error' | 'pedagogical_note';

export interface SupervisorReview {
  id: string;
  supervisorId: string;
  supervisorName?: string;
  targetType: SupervisorReviewTargetType;
  targetId: string;
  targetTitle?: string;
  decision: SupervisorReviewDecision;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  comment: string;
  resolved: boolean;
  resolvedAt?: string;
  resolvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type RecommendationTargetType = 'student' | 'teacher' | 'group' | 'curriculum';

export interface SupervisorRecommendation {
  id: string;
  supervisorId: string;
  supervisorName?: string;
  targetType: RecommendationTargetType;
  targetId: string;
  targetName?: string;
  title: string;
  message: string;
  priority: 'low' | 'normal' | 'high';
  status: 'open' | 'acknowledged' | 'completed';
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedMathEquation {
  id: string;
  extractionId: string;
  driveFileId: string;
  sourceFileName: string;
  title: string;
  latex: string;
  formattedMarkdown: string;
  variables: Array<{ symbol: string; meaning: string }>;
  category: string;
  topic: string;
  explanation: string;
  whenToUse: string;
  conditions: string;
  sourcePageNumber?: number;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  subjectId?: string;
  gradeId?: string;
  isPublished: boolean;
  status: 'draft' | 'published';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TopicBreakdownItem {
  id: string;
  topicTitle: string;
  chapterTitle: string;
  unitTitle?: string;
  category:
    | 'definition'
    | 'theorem'
    | 'formula'
    | 'worked_example'
    | 'ministerial'
    | 'practice'
    | 'mixed';
  difficultyLevel: 'easy' | 'medium' | 'hard' | 'very_hard';
  summaryMarkdown: string;
  keyPoints: string[];
  explanationModes: {
    simplePlainArabic: string;
    realLifeAnalogy: string;
    stepByStepRecipe: string[];
    examTipsAndShortcuts: string;
  };
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  sourcePages?: number[];
}

export interface DrivePdfExtraction {
  id: string;
  driveFileId: string;
  fileName: string;
  sourceChannel?: 'google_drive' | 'local_upload';
  driveWebViewLink?: string;
  fileSizeBytes: number;
  sourceType: 'textbook' | 'ministerial' | 'solutions' | 'general_math';
  subjectId?: string;
  gradeId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  detectedYear?: number;
  detectedRound?: string;
  documentSummary: string;
  extractedTopics: string[];
  topicsBreakdown?: TopicBreakdownItem[];
  extractedConcepts?: ExtractedConceptItem[];
  commonMistakeGuidance?: CommonMistakeGuidanceItem[];
  equationsCount: number;
  questionsCount: number;
  generatedPracticeCount?: number;
  generatedPracticeIds?: string[];
  equationIds: string[];
  questionBankIds: string[];
  ministerialQuestionIds: string[];
  modelUsed: string;
  status: 'completed' | 'published' | 'failed';
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
}
