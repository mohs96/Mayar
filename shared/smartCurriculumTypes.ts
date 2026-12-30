export type SmartQuestionOrigin = 'textbook' | 'ministerial';
export type SmartPurposeTrack = 'explanation' | 'homework' | 'exam';
export type SmartFileType = 'textbook' | 'ministerial' | 'mixed';
export type SmartDifficulty = 'easy' | 'medium' | 'hard' | 'very_hard';
export type SmartSaveStatus = 'draft' | 'published';

export interface PdfPageImagePayload {
  pageNumber: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
}

export interface DocumentTextPagePayload {
  pageNumber: number;
  text: string;
}

export interface SmartBatchIngestRequest {
  textbookId: string;
  chapterUnitId: string | 'auto';
  fileHint?: 'auto' | 'textbook' | 'ministerial';
  sourceFileName: string;
  telegramUrl?: string | null;
  saveStatus?: SmartSaveStatus;
  replaceExistingForPages?: boolean;
  jobId?: string | null;
  pages?: PdfPageImagePayload[];
  textPages?: DocumentTextPagePayload[];
  documentBase64?: string;
  documentMimeType?: string;
}

export interface SmartIngestCounts {
  chaptersCreated: number;
  lessonsCreated: number;
  explanationBlocks: number;
  explanationQuestions: number;
  homeworkQuestions: number;
  examQuestions: number;
  ministerialQuestions: number;
  solutionsCreated: number;
  commonMistakesExtracted: number;
  flashcardsCreated: number;
}

export interface SmartPreviewItem {
  id: string;
  kind: 'lesson' | 'chunk' | 'exercise' | 'flashcard' | 'mistake';
  track?: SmartPurposeTrack;
  origin?: SmartQuestionOrigin;
  difficulty?: SmartDifficulty;
  title: string;
  lessonLabel?: string;
  pageNumber: number;
  subtitle?: string;
}

export interface SmartBatchIngestResponse {
  ok: true;
  jobId: string | null;
  modelUsed: string;
  pageNumbers: number[];
  detectedFileType: SmartFileType;
  counts: SmartIngestCounts;
  previewItems: SmartPreviewItem[];
}

export interface GeminiAttemptDiagnostic {
  model: string;
  status: number | null;
  code?: string;
  message: string;
}

export interface GeminiHealthResponse {
  ok: boolean;
  provider?: 'groq' | 'gemini' | null;
  model?: string | null;
  activeModel: string | null;
  latencyMs?: number;
  availableModels: string[];
  keyConfigured?: boolean;
  keySource?: 'GROQ_API_KEY' | 'GEMINI_API_KEY' | 'GOOGLE_API_KEY' | null;
  code?: string;
  errorCode?: string;
  error?: string;
  detail?: string;
  retryAfter?: string;
  attemptedModels?: GeminiAttemptDiagnostic[];
  checkedAt?: string;
}

export interface QuizletSolutionStep {
  step_number: number;
  title: string;
  body: string;
  math_latex?: string;
  why_explanation?: string;
  step_type?: 'concept' | 'derivation' | 'substitution' | 'calculation' | 'conclusion' | 'warning';
}

export interface QuizletSolutionRecord {
  id: string;
  exercise_id: string;
  author_label: string | null;
  method_title: string;
  steps: QuizletSolutionStep[];
  final_answer: string | null;
  common_mistake: string | null;
  is_primary: boolean;
  is_verified: boolean;
  verification_status?: string | null;
  source_page_number?: number | null;
  status: SmartSaveStatus | 'archived';
}

export interface QuizletExerciseItem {
  id: string;
  problem_set_id: string;
  unit_id: string;
  textbook_id: string;
  lesson_title: string;
  exercise_code: string | null;
  sub_part: string | null;
  source_page_number: number | null;
  title: string | null;
  statement: string;
  difficulty: SmartDifficulty;
  marks: number | null;
  is_ministerial: boolean;
  source_label: string | null;
  source_year: number | null;
  source_round: string | null;
  tags: string[];
  order_index: number;
  status: SmartSaveStatus | 'archived';
  track: SmartPurposeTrack;
  origin: SmartQuestionOrigin;
  level: number;
  solution: QuizletSolutionRecord | null;
}

export interface QuizletCommonMistakeItem {
  id: string;
  unitId: string;
  lessonTitle: string;
  title: string;
  mistake: string;
  howToAvoid?: string;
  exampleLatex?: string;
  pageNumber?: number | null;
  relatedExerciseId?: string | null;
}

export interface QuizletFlashcardItem {
  id: string;
  unit_id: string | null;
  exercise_id: string | null;
  textbook_id: string | null;
  lesson_title?: string;
  front_prompt: string;
  back_content: string;
  back_latex: string | null;
  example: string | null;
  tags: string[];
  order_index: number;
  status: SmartSaveStatus | 'archived';
}

export interface QuizletStudyPayload {
  chapter: {
    id: string;
    textbook_id: string;
    unit_code: string | null;
    title: string;
    summary: string | null;
    page_start: number | null;
    page_end: number | null;
  };
  lessons: Array<{
    id: string;
    unit_code: string | null;
    title: string;
    summary: string | null;
    page_start: number | null;
    page_end: number | null;
    order_index: number;
  }>;
  telegramUrl: string | null;
  chunks: Array<{
    id: string;
    unit_id: string | null;
    lesson_title: string;
    page_number: number | null;
    block_type: string;
    title: string | null;
    content_markdown: string;
    metadata: Record<string, any>;
    status: SmartSaveStatus | 'archived';
  }>;
  explanationLadder: QuizletExerciseItem[];
  homeworkBank: QuizletExerciseItem[];
  examBank: QuizletExerciseItem[];
  ministerialBank: QuizletExerciseItem[];
  commonMistakes: QuizletCommonMistakeItem[];
  flashcards: QuizletFlashcardItem[];
}

export interface HybridReviewItemUnit {
  id: string;
  parent_unit_id: string | null;
  unit_code: string | null;
  unit_type: 'chapter' | 'section' | 'lesson' | 'topic';
  title: string;
  summary: string | null;
  page_start: number | null;
  page_end: number | null;
  status: SmartSaveStatus | 'archived';
}

export interface HybridReviewResponse {
  chapter: HybridReviewItemUnit | null;
  telegramUrl: string | null;
  units: HybridReviewItemUnit[];
  chunks: Array<{
    id: string;
    unit_id: string | null;
    page_number: number | null;
    block_type: string;
    title: string | null;
    content_markdown: string;
    verification_status: string;
    status: SmartSaveStatus | 'archived';
    metadata: Record<string, any>;
  }>;
  exercises: QuizletExerciseItem[];
  flashcards: QuizletFlashcardItem[];
  chapterSummary: string | null;
  counts: {
    drafts: number;
    published: number;
    lessons: number;
    chunks: number;
    explanationQuestions: number;
    homeworkQuestions: number;
    examQuestions: number;
    ministerialQuestions: number;
    commonMistakes: number;
    flashcards: number;
  };
}
