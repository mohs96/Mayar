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
}

export interface VerifiedCitation {
  sourceId: string;
  sourceTitle: string;
  sourceType: string;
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
  tokensUsed?: {
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  durationMs: number;
}

export interface MathTutorPayload {
  question: string;
  conversationHistory?: Array<{ role: 'user' | 'assistant' | 'ai'; content: string }>;
  dialect?: AiDialectMode;
  teachingStyle?: 'step_by_step' | 'socratic' | 'concise_ministerial' | 'detailed_beginner';
  context?: CurriculumContextInput;
  imageBase64?: string;
  mimeType?: string;
}

export interface LectureSummarizerPayload {
  lectureTitle?: string;
  lectureText?: string;
  detailLevel?: 'brief' | 'standard' | 'comprehensive';
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}

export interface FormulaExtractorPayload {
  topicQuery?: string;
  sourceText?: string;
  includeDefinitions?: boolean;
  includeTheorems?: boolean;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}

export interface MistakeDetectorPayload {
  problemText: string;
  studentSolutionText?: string;
  expectedFinalAnswer?: string;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
  imageBase64?: string;
  mimeType?: string;
}

export interface ExamGeneratorPayload {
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

export interface StudentLevelAnalyzerPayload {
  targetStudentId?: string;
  dialect?: AiDialectMode;
  focusChapterTitle?: string;
  context?: CurriculumContextInput;
}

export interface RevisionPlanPayload {
  daysAvailable: number;
  dailyStudyHours: number;
  planType?: 'comprehensive_review' | 'chapter_sprint' | 'ministerial_prep' | 'weakness_repair';
  targetChapters?: string[];
  examDateLabel?: string;
  useMyPerformanceData?: boolean;
  dialect?: AiDialectMode;
  context?: CurriculumContextInput;
}
