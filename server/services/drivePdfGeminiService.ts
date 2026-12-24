import crypto from 'crypto';
import fs from 'fs';
import { FieldValue } from 'firebase-admin/firestore';
import { GoogleGenAI, Schema, ThinkingLevel, Type } from '@google/genai';
import { adminDb } from '../lib/firebaseAdmin';
import { FALLBACK_GEMINI_MODEL, PRIMARY_GEMINI_MODEL } from './aiEngine/geminiClient';
import {
  DriveApiClientError,
  DriveFileMeta,
  SAFE_DRIVE_ID_RE,
  downloadDrivePdfBuffer,
} from '../lib/driveClient';
import {
  MAX_UPLOAD_BYTES,
  cleanupCompletedUploadIfTransient,
  getCompletedUploadFile,
} from '../routes/uploads';

export type DriveExtractionSourceType =
  | 'textbook'
  | 'ministerial'
  | 'solutions'
  | 'general_math';

export type MistakeSeverity = 'simple' | 'intermediate' | 'complex';

export interface CommonMistakeGuidanceRecord {
  severity: MistakeSeverity;
  title: string;
  wrongPattern: string;
  whyStudentsFallForIt: string;
  correctionGuide: string;
  checkRule?: string;
}

export interface ExtractedConceptRecord {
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

export interface TopicBreakdownItemRecord {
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

export interface ProcessDrivePdfInput {
  fileId: string;
  googleAccessToken: string;
  actorUid: string;
  actorEmail?: string;
  sourceType?: DriveExtractionSourceType;
  subjectId?: string;
  subjectName?: string;
  gradeId?: string;
  gradeLabel?: string;
  branchId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  defaultYear?: number;
  defaultRound?: string;
  publishImmediately?: boolean;
}

export interface ProcessUploadedPdfInput {
  fileName: string;
  fileBase64: string;
  fileSizeBytes?: number;
  actorUid: string;
  actorEmail?: string;
  sourceType?: DriveExtractionSourceType;
  subjectId?: string;
  subjectName?: string;
  gradeId?: string;
  gradeLabel?: string;
  branchId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  defaultYear?: number;
  defaultRound?: string;
  publishImmediately?: boolean;
}

export interface ProcessUploadedSessionPdfInput {
  uploadId: string;
  actorUid: string;
  actorEmail?: string;
  isAdmin?: boolean;
  sourceType?: DriveExtractionSourceType;
  subjectId?: string;
  subjectName?: string;
  gradeId?: string;
  gradeLabel?: string;
  branchId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  defaultYear?: number;
  defaultRound?: string;
  publishImmediately?: boolean;
}

export interface StoredMathEquationRecord {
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

export interface DrivePdfExtractionRecord {
  id: string;
  driveFileId: string;
  fileName: string;
  sourceChannel?: 'google_drive' | 'local_upload';
  driveWebViewLink?: string;
  fileSizeBytes: number;
  sourceType: DriveExtractionSourceType;
  subjectId?: string;
  gradeId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  detectedYear?: number;
  detectedRound?: string;
  documentSummary: string;
  extractedTopics: string[];
  topicsBreakdown?: TopicBreakdownItemRecord[];
  extractedConcepts?: ExtractedConceptRecord[];
  commonMistakeGuidance?: CommonMistakeGuidanceRecord[];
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

const MAX_INLINE_PDF_BYTES = 18 * 1024 * 1024;
const PRIMARY_TIMEOUT_MS = 240000;
const FALLBACK_TIMEOUT_MS = 180000;

const VALID_EQUATION_CATEGORIES = new Set([
  'theorem',
  'definition',
  'formula',
  'identity',
  'derivative',
  'integral',
  'differential_equation',
  'complex_number',
  'conic_section',
  'general',
]);

const VALID_QUESTION_TYPES = new Set(['essay', 'multiple_choice', 'numerical']);
const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard', 'very_hard']);
const VALID_ROUNDS = new Set([
  'first',
  'second',
  'third',
  'preliminary',
  'supplementary',
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY غير مضبوط على الخادم.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI Request Timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeArabicKey(val?: string | null): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

function stripOuterMathDelimiters(raw?: string | null): string {
  if (!raw) return '';
  let text = String(raw).trim();
  if (text.startsWith('$$') && text.endsWith('$$') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith('$') && text.endsWith('$') && text.length >= 2) {
    text = text.slice(1, -1).trim();
  } else if (text.startsWith('\\[') && text.endsWith('\\]') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith('\\(') && text.endsWith('\\)') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  }
  return text;
}

function normalizeMathProse(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_m, inner) => `\n$$\n${String(inner).trim()}\n$$\n`)
    .replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, (_m, inner) => `$${String(inner).trim()}$`);
}

function formatPureLatexDisplay(rawLatex: string): string {
  const cleaned = stripOuterMathDelimiters(rawLatex);
  if (!cleaned) return '';
  return `$$\n${cleaned}\n$$`;
}

const SEVERITY_ORDER: Record<MistakeSeverity, number> = {
  simple: 0,
  intermediate: 1,
  complex: 2,
};

function normalizeSeverity(raw?: string | null): MistakeSeverity {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'complex' || v === 'advanced' || v === 'high' || v.includes('معقد')) return 'complex';
  if (v === 'intermediate' || v === 'medium' || v.includes('متوسط')) return 'intermediate';
  return 'simple';
}

function normalizeCommonMistakeGuidance(rawList: any): CommonMistakeGuidanceRecord[] {
  if (!Array.isArray(rawList)) return [];
  const items: CommonMistakeGuidanceRecord[] = rawList
    .filter((item) => item && (item.title || item.wrongPattern || item.correctionGuide))
    .slice(0, 12)
    .map((item) => ({
      severity: normalizeSeverity(item.severity),
      title: String(item.title || 'تنبيه علمي شائع').trim().slice(0, 180),
      wrongPattern: normalizeMathProse(item.wrongPattern || '').slice(0, 900),
      whyStudentsFallForIt: normalizeMathProse(item.whyStudentsFallForIt || '').slice(0, 900),
      correctionGuide: normalizeMathProse(item.correctionGuide || '').slice(0, 1200),
      checkRule: normalizeMathProse(item.checkRule || '').slice(0, 500) || undefined,
    }));

  return items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

function normalizeConceptKind(raw?: string | null): 'explanation' | 'solved_example' | 'definition' {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'solved_example' || v.includes('example') || v.includes('مثال')) return 'solved_example';
  if (v === 'definition' || v.includes('def') || v.includes('تعريف')) return 'definition';
  return 'explanation';
}

const commonMistakeGuidanceItemSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    severity: {
      type: Type.STRING,
      description: 'Must be simple, intermediate, or complex ordered from simple to complex.',
    },
    title: {
      type: Type.STRING,
      description: 'Short clear Arabic label of the common student error.',
    },
    wrongPattern: {
      type: Type.STRING,
      description: 'Exact flawed step/sign/formula students commonly write, using $...$ math.',
    },
    whyStudentsFallForIt: {
      type: Type.STRING,
      description: 'Brief Arabic pedagogical reason why 6th-prep students make this mistake.',
    },
    correctionGuide: {
      type: Type.STRING,
      description: 'Actionable Arabic guidance with correct $...$ math to avoid/fix the error.',
    },
    checkRule: {
      type: Type.STRING,
      description: 'Quick verification check the student can apply during the exam.',
    },
  },
  required: ['severity', 'title', 'wrongPattern', 'whyStudentsFallForIt', 'correctionGuide'],
};

const VALID_TOPIC_CATEGORIES = new Set([
  'definition',
  'theorem',
  'formula',
  'worked_example',
  'ministerial',
  'practice',
  'mixed',
]);

function normalizeTopicCategory(
  raw?: string | null
): TopicBreakdownItemRecord['category'] {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_TOPIC_CATEGORIES.has(val)) {
    return val as TopicBreakdownItemRecord['category'];
  }
  return 'mixed';
}

const topicBreakdownItemSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    topicTitle: {
      type: Type.STRING,
      description: 'Clear Arabic title of a single mathematical topic found in the PDF.',
    },
    chapterTitle: {
      type: Type.STRING,
      description: 'Official Iraqi 6th-prep chapter title this topic belongs to.',
    },
    unitTitle: {
      type: Type.STRING,
      description: 'Sub-unit or lesson title inside the chapter.',
    },
    category: {
      type: Type.STRING,
      description:
        'One of: definition, theorem, formula, worked_example, ministerial, practice, mixed',
    },
    difficultyLevel: {
      type: Type.STRING,
      description: 'One of: easy, medium, hard, very_hard',
    },
    summaryMarkdown: {
      type: Type.STRING,
      description:
        'Complete accurate academic breakdown of this topic in Markdown + KaTeX ($...$ / $$...$$).',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 6 crisp mathematical rules or takeaway bullets with $...$ math.',
    },
    explanationModes: {
      type: Type.OBJECT,
      properties: {
        simplePlainArabic: {
          type: Type.STRING,
          description:
            'Ultra-simple beginner-friendly explanation in clear Arabic that any struggling student can grasp immediately, using $...$ math.',
        },
        realLifeAnalogy: {
          type: Type.STRING,
          description:
            'Memorable everyday analogy or visual mental model connecting the abstract math idea to intuition.',
        },
        stepByStepRecipe: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Ordered actionable checklist ("recipe") showing step 1, 2, 3 to solve problems in this topic.',
        },
        examTipsAndShortcuts: {
          type: Type.STRING,
          description:
            'Practical ministerial exam shortcuts, quick checks, and trap warnings for this specific topic.',
        },
      },
      required: [
        'simplePlainArabic',
        'realLifeAnalogy',
        'stepByStepRecipe',
        'examTipsAndShortcuts',
      ],
    },
    sourcePages: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: '1-based PDF page numbers where this topic appears.',
    },
  },
  required: [
    'topicTitle',
    'chapterTitle',
    'category',
    'difficultyLevel',
    'summaryMarkdown',
    'keyPoints',
    'explanationModes',
  ],
};

const structuredSolutionStepSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    label: { type: Type.STRING, description: 'Short Arabic or equation label e.g. المعادلة (1).' },
    equationLatex: { type: Type.STRING, description: 'Pure LaTeX equation without surrounding $.' },
    annotation: { type: Type.STRING, description: 'Concise Arabic side justification.' },
    accent: { type: Type.STRING, description: 'rule | transform | result' },
    highlightNote: { type: Type.STRING, description: 'Optional expandable tip.' },
  },
  required: ['equationLatex'],
};

const structuredSolutionSchema: Schema = {
  type: Type.OBJECT,
  description:
    'Optional structured pedagogical layout matching one of the 4 templates. Omit if uncertain.',
  properties: {
    template: {
      type: Type.STRING,
      description: 'sequential_steps | multi_stage_linked | word_problem_rates | concept_summary',
    },
    strategySummary: { type: Type.STRING },
    strategyFlow: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    givens: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          symbolLatex: { type: Type.STRING },
          meaning: { type: Type.STRING },
          valueLatex: { type: Type.STRING },
        },
        required: ['meaning'],
      },
    },
    stages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          connectorLabel: { type: Type.STRING },
          steps: {
            type: Type.ARRAY,
            items: structuredSolutionStepSchema,
          },
          conclusionLatex: { type: Type.STRING },
        },
        required: ['title', 'steps'],
      },
    },
    methods: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          steps: {
            type: Type.ARRAY,
            items: structuredSolutionStepSchema,
          },
        },
        required: ['title', 'steps'],
      },
    },
    finalAnswerLatex: { type: Type.STRING },
    finalAnswerText: { type: Type.STRING },
  },
  required: ['template'],
};

const drivePdfExtractionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    documentSummary: {
      type: Type.STRING,
      description: 'Concise Arabic summary of the math topics covered in the PDF.',
    },
    detectedYear: {
      type: Type.INTEGER,
      description: 'Exam year if the PDF is a ministerial exam paper, else 0.',
    },
    detectedRound: {
      type: Type.STRING,
      description: 'first, second, third, preliminary, or supplementary if applicable.',
    },
    extractedTopics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'List of distinct mathematical topics present in the PDF.',
    },
    topicsBreakdown: {
      type: Type.ARRAY,
      description:
        'Individual deep breakdown of EACH mathematical topic separately, including classification and multi-style ultra-simple Arabic explanations.',
      items: topicBreakdownItemSchema,
    },
    concepts: {
      type: Type.ARRAY,
      description:
        'Explanations, solved examples, and definitions classified by topic and chapter/lesson.',
      items: {
        type: Type.OBJECT,
        properties: {
          kind: {
            type: Type.STRING,
            description: 'explanation, solved_example, or definition',
          },
          title: { type: Type.STRING },
          topic: { type: Type.STRING },
          summaryMarkdown: {
            type: Type.STRING,
            description: 'Detailed Arabic mathematical explanation in Markdown + KaTeX ($...$/$$...$$).',
          },
          problemStatement: {
            type: Type.STRING,
            description: 'If solved_example, the original example problem statement.',
          },
          solutionSteps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Step-by-step solved example breakdown in Markdown + KaTeX.',
          },
          sourcePageNumber: { type: Type.INTEGER },
          suggestedChapterTitle: { type: Type.STRING },
          suggestedLessonTitle: { type: Type.STRING },
        },
        required: ['kind', 'title', 'topic', 'summaryMarkdown'],
      },
    },
    commonMistakeGuidance: {
      type: Type.ARRAY,
      description:
        'Tiered pedagogical guidance notes anticipating common student mistakes, ordered from simple to intermediate to complex.',
      items: commonMistakeGuidanceItemSchema,
    },
    equations: {
      type: Type.ARRAY,
      description: 'Mathematical formulas, rules, theorems, identities, and equations extracted from the PDF.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Short clear Arabic name of the equation/law/theorem.',
          },
          latex: {
            type: Type.STRING,
            description: 'Exact mathematical formula written in valid KaTeX/LaTeX syntax.',
          },
          variables: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                symbol: { type: Type.STRING },
                meaning: { type: Type.STRING },
              },
              required: ['symbol', 'meaning'],
            },
          },
          category: {
            type: Type.STRING,
            description:
              'One of: theorem, definition, formula, identity, derivative, integral, differential_equation, complex_number, conic_section, general',
          },
          topic: { type: Type.STRING },
          explanation: { type: Type.STRING },
          whenToUse: { type: Type.STRING },
          conditions: { type: Type.STRING },
          sourcePageNumber: { type: Type.INTEGER },
          suggestedChapterTitle: { type: Type.STRING },
          suggestedLessonTitle: { type: Type.STRING },
        },
        required: ['title', 'latex', 'topic', 'category'],
      },
    },
    questions: {
      type: Type.ARRAY,
      description: 'Mathematical exercises, examples, or ministerial questions extracted from the PDF.',
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumberLabel: {
            type: Type.STRING,
            description: 'Original question identifier e.g. س1/أ or مثال 3 or تمرين 2.',
          },
          questionText: {
            type: Type.STRING,
            description: 'Complete question statement in Arabic with $...$ and $$...$$ LaTeX.',
          },
          questionType: {
            type: Type.STRING,
            description: 'essay, multiple_choice, or numerical',
          },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correctAnswer: {
            type: Type.STRING,
            description: 'Concise final answer in LaTeX or Arabic.',
          },
          solutionSteps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNumber: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                math: { type: Type.STRING },
              },
              required: ['stepNumber', 'explanation', 'math'],
            },
          },
          fullSolution: {
            type: Type.STRING,
            description: 'Complete step-by-step solution formatted in Markdown + KaTeX.',
          },
          structuredSolution: structuredSolutionSchema,
          explanation: {
            type: Type.STRING,
            description: 'Key pedagogical idea or summary note.',
          },
          hints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          commonMistakeGuidance: {
            type: Type.ARRAY,
            description: '2-3 anticipated mistakes specific to this question ordered simple -> intermediate -> complex.',
            items: commonMistakeGuidanceItemSchema,
          },
          topic: { type: Type.STRING },
          difficulty: {
            type: Type.STRING,
            description: 'easy, medium, hard, or very_hard',
          },
          marks: { type: Type.INTEGER },
          year: { type: Type.INTEGER },
          round: { type: Type.STRING },
          isMinisterial: { type: Type.BOOLEAN },
          sourcePageNumber: { type: Type.INTEGER },
          suggestedChapterTitle: { type: Type.STRING },
          suggestedLessonTitle: { type: Type.STRING },
          needsReview: { type: Type.BOOLEAN },
          extractionNotes: { type: Type.STRING },
        },
        required: [
          'questionText',
          'questionType',
          'correctAnswer',
          'fullSolution',
          'topic',
          'difficulty',
          'needsReview',
        ],
      },
    },
  },
  required: [
    'documentSummary',
    'extractedTopics',
    'topicsBreakdown',
    'concepts',
    'commonMistakeGuidance',
    'equations',
    'questions',
  ],
};

async function waitForGeminiFileActive(
  ai: GoogleGenAI,
  initialRecord: { name?: string; uri?: string; state?: unknown }
): Promise<{ name: string; uri: string }> {
  let fileRecord = initialRecord;
  if (!fileRecord.name || !fileRecord.uri) {
    throw new Error('فشل رفع ملف PDF الكبير إلى واجهة Gemini Files API.');
  }

  let attempts = 0;
  while (String(fileRecord.state) === 'PROCESSING' && attempts < 45) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    fileRecord = await ai.files.get({ name: fileRecord.name });
    attempts++;
  }

  if (String(fileRecord.state) === 'FAILED') {
    throw new Error('فشلت معالجة ملف PDF داخل خوادم Gemini Files.');
  }

  return {
    name: String(fileRecord.name),
    uri: String(fileRecord.uri),
  };
}

async function uploadLargePdfToGeminiFiles(
  ai: GoogleGenAI,
  buffer: Buffer,
  displayName: string
): Promise<{ name: string; uri: string }> {
  const blob = new Blob([new Uint8Array(buffer)], { type: 'application/pdf' });
  const fileRecord = await ai.files.upload({
    file: blob,
    config: {
      mimeType: 'application/pdf',
      displayName: displayName.slice(0, 120),
    },
  });
  return waitForGeminiFileActive(ai, fileRecord);
}

async function uploadLargePdfFileToGeminiFiles(
  ai: GoogleGenAI,
  filePath: string,
  displayName: string
): Promise<{ name: string; uri: string }> {
  const fileRecord = await ai.files.upload({
    file: filePath,
    config: {
      mimeType: 'application/pdf',
      displayName: displayName.slice(0, 120),
    },
  });
  return waitForGeminiFileActive(ai, fileRecord);
}

async function extractPdfSampleTextFallbackFromPath(
  filePath: string,
  maxSamplePages = 45
): Promise<{ totalPages: number; sampleText: string } | null> {
  try {
    const stat = await fs.promises.stat(filePath);
    if (stat.size > 600 * 1024 * 1024) {
      return null;
    }
    const rawBuf = await fs.promises.readFile(filePath);
    const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(rawBuf),
      useWorkerFetch: false,
      isEvalSupported: false,
    });
    const doc = await loadingTask.promise;
    const totalPages = Number(doc.numPages || 0);
    if (totalPages <= 0) {
      await doc.cleanup();
      await loadingTask.destroy();
      return null;
    }

    const pageIndices: number[] = [];
    const frontCount = Math.min(totalPages, 15);
    for (let i = 1; i <= frontCount; i++) pageIndices.push(i);
    if (totalPages > frontCount) {
      const remainingSlots = Math.max(1, maxSamplePages - frontCount);
      const step = Math.max(1, Math.floor((totalPages - frontCount) / remainingSlots));
      for (let p = frontCount + 1; p <= totalPages && pageIndices.length < maxSamplePages; p += step) {
        pageIndices.push(p);
      }
    }

    const snippets: string[] = [];
    for (const pNum of pageIndices) {
      const pg = await doc.getPage(pNum);
      const tc = await pg.getTextContent();
      const txt = tc.items
        .map((it: any) => it.str || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (txt) {
        snippets.push(`[صفحة ${pNum}]: ${txt.slice(0, 1400)}`);
      }
    }

    await doc.cleanup();
    await loadingTask.destroy();
    const combined = snippets.join('\n\n');
    return combined ? { totalPages, sampleText: combined.slice(0, 90_000) } : null;
  } catch {
    return null;
  }
}

async function generatePdfExtractionWithFallback(
  ai: GoogleGenAI,
  parts: any[]
): Promise<{ text: string; modelUsed: string }> {
  const models = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];
  let lastError: any;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const thinkingLevel =
      model === FALLBACK_GEMINI_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.MEDIUM;
    const timeoutMs = i === 0 ? PRIMARY_TIMEOUT_MS : FALLBACK_TIMEOUT_MS;

    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            thinkingConfig: { thinkingLevel },
            systemInstruction:
              'أنت محرك خبير لاستخلاص المعادلات الرياضية المعقدة والأسئلة الرياضية من ملفات PDF لمنصة تعليمية. التزم بالأمانة العلمية المطلقة وعدم اختراع أي بيانات خارج الملف، واكتب جميع المعادلات بصيغة LaTeX المتوافقة مع KaTeX ($...$ و $$...$$) وأعد JSON مطابقاً للمخطط فقط.',
            responseMimeType: 'application/json',
            responseSchema: drivePdfExtractionSchema,
          },
        }),
        timeoutMs
      );

      return {
        text: response.text?.trim() || '{}',
        modelUsed: model,
      };
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      const canFallback =
        err?.status === 429 ||
        err?.status === 404 ||
        err?.status === 503 ||
        err?.status === 504 ||
        msg.includes('quota') ||
        msg.includes('not_found') ||
        msg.includes('not found') ||
        msg.includes('unavailable') ||
        msg.includes('timeout');
      if (canFallback && i < models.length - 1) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

async function commitBatchedWrites(
  ops: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, any> }>
) {
  if (!adminDb || ops.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = adminDb.batch();
    for (const op of chunk) {
      batch.set(op.ref, op.data);
    }
    await batch.commit();
  }
}

const VALID_SOLUTION_TEMPLATES = new Set([
  'sequential_steps',
  'multi_stage_linked',
  'word_problem_rates',
  'concept_summary',
]);

const VALID_STEP_ACCENTS = new Set(['rule', 'transform', 'result']);

function normalizeStructuredStep(raw: any, idx: number): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null;
  const equationLatex = String(raw.equationLatex || '').trim();
  if (!equationLatex) return null;
  const accent = VALID_STEP_ACCENTS.has(String(raw.accent || '').trim())
    ? String(raw.accent).trim()
    : undefined;
  return {
    id: String(raw.id || `s-${idx + 1}`).trim(),
    ...(raw.label ? { label: normalizeMathProse(String(raw.label)) } : {}),
    equationLatex,
    ...(raw.annotation ? { annotation: normalizeMathProse(String(raw.annotation)) } : {}),
    ...(accent ? { accent } : {}),
    ...(raw.highlightNote ? { highlightNote: normalizeMathProse(String(raw.highlightNote)) } : {}),
  };
}

function normalizeStructuredSolution(raw: any): Record<string, any> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const template = String(raw.template || '').trim();
  if (!VALID_SOLUTION_TEMPLATES.has(template)) return undefined;

  const givens = Array.isArray(raw.givens)
    ? raw.givens
        .map((g: any) => {
          const meaning = normalizeMathProse(String(g?.meaning || ''));
          if (!meaning) return null;
          return {
            ...(g?.symbolLatex ? { symbolLatex: String(g.symbolLatex).trim() } : {}),
            meaning,
            ...(g?.valueLatex ? { valueLatex: String(g.valueLatex).trim() } : {}),
          };
        })
        .filter(Boolean)
    : [];

  const stages = Array.isArray(raw.stages)
    ? raw.stages
        .map((st: any, sIdx: number) => {
          const title = normalizeMathProse(String(st?.title || ''));
          const steps = Array.isArray(st?.steps)
            ? st.steps.map((step: any, i: number) => normalizeStructuredStep(step, i)).filter(Boolean)
            : [];
          if (!title || steps.length === 0) return null;
          return {
            id: String(st?.id || `stage-${sIdx + 1}`).trim(),
            title,
            ...(st?.subtitle ? { subtitle: normalizeMathProse(String(st.subtitle)) } : {}),
            ...(st?.connectorLabel
              ? { connectorLabel: normalizeMathProse(String(st.connectorLabel)) }
              : {}),
            steps,
            ...(st?.conclusionLatex ? { conclusionLatex: String(st.conclusionLatex).trim() } : {}),
          };
        })
        .filter(Boolean)
    : [];

  const methods = Array.isArray(raw.methods)
    ? raw.methods
        .map((m: any, mIdx: number) => {
          const title = normalizeMathProse(String(m?.title || ''));
          const steps = Array.isArray(m?.steps)
            ? m.steps.map((step: any, i: number) => normalizeStructuredStep(step, i)).filter(Boolean)
            : [];
          if (!title || steps.length === 0) return null;
          return {
            id: String(m?.id || `method-${mIdx + 1}`).trim(),
            title,
            steps,
          };
        })
        .filter(Boolean)
    : [];

  if (stages.length === 0 && methods.length === 0 && givens.length === 0) {
    return undefined;
  }

  const strategyFlow = Array.isArray(raw.strategyFlow)
    ? raw.strategyFlow.map((s: any) => normalizeMathProse(String(s || ''))).filter(Boolean)
    : [];

  return {
    template,
    ...(raw.strategySummary
      ? { strategySummary: normalizeMathProse(String(raw.strategySummary)) }
      : {}),
    ...(strategyFlow.length > 0 ? { strategyFlow } : {}),
    ...(givens.length > 0 ? { givens } : {}),
    ...(stages.length > 0 ? { stages } : {}),
    ...(methods.length > 0 ? { methods } : {}),
    ...(raw.finalAnswerLatex ? { finalAnswerLatex: String(raw.finalAnswerLatex).trim() } : {}),
    ...(raw.finalAnswerText
      ? { finalAnswerText: normalizeMathProse(String(raw.finalAnswerText)) }
      : {}),
  };
}

interface AnalyzePdfSourceInput {
  buffer?: Buffer;
  filePath?: string;
  fileSizeBytes?: number;
  meta: DriveFileMeta;
  sourceChannel: 'google_drive' | 'local_upload';
  actorUid: string;
  actorEmail?: string;
  sourceType?: DriveExtractionSourceType;
  subjectId?: string;
  subjectName?: string;
  gradeId?: string;
  gradeLabel?: string;
  branchId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  defaultYear?: number;
  defaultRound?: string;
  publishImmediately?: boolean;
}

async function analyzePdfBufferWithGemini(
  input: AnalyzePdfSourceInput
): Promise<{
  extraction: DrivePdfExtractionRecord;
  equations: StoredMathEquationRecord[];
  questions: Array<Record<string, any>>;
  driveMeta: DriveFileMeta;
}> {
  if (!adminDb) {
    throw new Error('خدمة قاعدة البيانات Firestore (Admin SDK) غير متاحة حالياً.');
  }

  const { buffer, filePath, meta, sourceChannel } = input;
  const resolvedByteSize = Number(
    input.fileSizeBytes || buffer?.length || meta.size || 0
  );

  if (!buffer && !filePath) {
    throw new Error('مصدر ملف PDF مفقود.');
  }

  // 1. Load curriculum chapters & lessons for accurate relational linking
  const [chaptersSnap, lessonsSnap] = await Promise.all([
    adminDb.collection('chapters').get(),
    adminDb.collection('lessons').get(),
  ]);

  const chapters = chaptersSnap.docs.map((d) => ({
    id: d.id,
    title: String(d.data()?.title || ''),
  }));
  const lessons = lessonsSnap.docs.map((d) => ({
    id: d.id,
    chapterId: String(d.data()?.chapterId || ''),
    unitId: String(d.data()?.unitId || ''),
    title: String(d.data()?.title || ''),
  }));

  const chapterByTitle = new Map<string, { id: string; title: string }>();
  chapters.forEach((c) => chapterByTitle.set(normalizeArabicKey(c.title), c));

  const lessonByTitle = new Map<string, { id: string; chapterId: string; unitId: string; title: string }>();
  lessons.forEach((l) => lessonByTitle.set(normalizeArabicKey(l.title), l));

  // 2. Prepare multimodal payload for Gemini (inlineData <= 18MB, else Files API streaming from disk or Buffer)
  const ai = getGeminiClient();
  const parts: any[] = [];
  let uploadedFileName: string | null = null;

  try {
    if (buffer && buffer.length <= MAX_INLINE_PDF_BYTES) {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: buffer.toString('base64'),
        },
      });
    } else if (filePath && resolvedByteSize <= MAX_INLINE_PDF_BYTES) {
      const diskBuf = await fs.promises.readFile(filePath);
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: diskBuf.toString('base64'),
        },
      });
    } else if (filePath) {
      const uploaded = await uploadLargePdfFileToGeminiFiles(ai, filePath, meta.name);
      uploadedFileName = uploaded.name;
      parts.push({
        fileData: {
          fileUri: uploaded.uri,
          mimeType: 'application/pdf',
        },
      });
    } else if (buffer) {
      const uploaded = await uploadLargePdfToGeminiFiles(ai, buffer, meta.name);
      uploadedFileName = uploaded.name;
      parts.push({
        fileData: {
          fileUri: uploaded.uri,
          mimeType: 'application/pdf',
        },
      });
    }

    const sourceType: DriveExtractionSourceType = input.sourceType || 'general_math';
    const chaptersContext = chapters
      .slice(0, 25)
      .map((c) => `- ${c.title}`)
      .join('\n');
    const lessonsContext = lessons
      .slice(0, 45)
      .map((l) => `- ${l.title}`)
      .join('\n');

    const prompt = `حلل ملف PDF الرياضي المرفق بدقة متناهية لمادة الرياضيات للصف السادس الإعدادي العلمي:
- اسم الملف: "${meta.name}"
- المادة: ${input.subjectName || 'الرياضيات'} (${input.gradeLabel || 'السادس الإعدادي العلمي'})
- نوع المصدر: ${sourceType}
${input.defaultYear ? `- السنة الاسترشادية: ${input.defaultYear}` : ''}
${input.defaultRound ? `- الدور الاسترشادي: ${input.defaultRound}` : ''}

قائمة الفصول الموجودة بالمنصة للمطابقة:
${chaptersContext || 'غير محددة'}

قائمة الدروس الموجودة بالمنصة للمطابقة:
${lessonsContext || 'غير محددة'}

المطلوب بدقة وأمانة علمية صارمة (Zero Hallucination) وبأسلوب تدريسي فائق الوضوح:
1. التعامل مع كل موضوع على حدة (topicsBreakdown):
   - افصل كل موضوع رياضي ورد في الملف كعنصر مستقل داخل مصفوفة topicsBreakdown.
   - صنّف كل موضوع بدقة ضمن: chapterTitle (الفصل المناسب)، unitTitle (الوحدة/الدرس)، category (definition | theorem | formula | worked_example | ministerial | practice | mixed)، و difficultyLevel.
   - استخرج خلاصة المعلومات والنقاط الجوهرية في summaryMarkdown و keyPoints.
   - الأهم: اشرح كل موضوع بأبسط صورة ممكنة وبكل الطرق الممكنة في explanationModes:
     * simplePlainArabic: شرح بسيط جداً وسلس باللغة العربية الواضحة يوصّل الفكرة حتى للطالب المبتدئ دون تعقيد لفظي.
     * realLifeAnalogy: تشبيه أو مثال تقريبي ملموس يقرّب الفكرة الرياضية المجردة إلى الذهن.
     * stepByStepRecipe: وصفة عملية مرتبة (خطوة 1، خطوة 2، ...) تبيّن للطالب كيف يبدأ ويكمل حل أي مسألة على هذا الموضوع.
     * examTipsAndShortcuts: أسرار الحل السريع، متى تتوقع السؤال وزارياً، وأهم الأفخاخ التي تحفظ درجتك الكاملة.
2. استخرج الشروحات والتعريفات والأمثلة المحلولة الموجودة في الملف وصنّفها حسب الموضوع والفصل والدرس في مصفوفة concepts:
   - ميّز النوع (explanation للشرْح النظري، solved_example للمثال المحلول، definition للتعريف)، مع نص المسألة وخطوات الحل إن كان مثالاً محلولاً.
3. استخرج جميع المعادلات والقوانين والمبرهنات والعلاقات الرياضية البارزة من الملف في مصفوفة equations:
   - اكتب نص المعادلة بالصيغة العلمية الكاملة في latex باستخدام KaTeX الصحيح.
   - فصّل المتغيرات والثوابت في variables (symbol + meaning) واذكر شروط التطبيق ومتى يُستخدم القانون.
4. استخرج جميع الأسئلة والتمارين والمسائل الوزارية الموجودة فعلياً في الملف في مصفوفة questions واربطها بالموضوع والفصل والدرس المناسبين:
   - حافظ على نص السؤال الدقيق مع تنسيق المعادلات بـ $...$ و $$...$$.
   - أرفق الإجابة النهائية الدقيقة في correctAnswer، وخطوات الحل الرياضي الكاملة خطوة بخطوة في solutionSteps و fullSolution، وعند وضوح خطوات الحل يمكنك تعبئة structuredSolution الاختياري بأحد القوالب (sequential_steps للخطوات المتسلسلة أو تعدد طرق الحل، multi_stage_linked للمسائل متعددة المراحل، word_problem_rates للمسائل الكلامية والمعدلات الزمنية مع givens، concept_summary للملخصات والمفاهيم).
   - صنف السؤال: هل هو وزاري (isMinisterial)، نوع السؤال (essay / multiple_choice / numerical)، ومستوى الصعوبة.
   - إذا ورد سؤال دون حل مطبوع في الملف، أعدّ الحل النموذجي الدقيق خطوة بخطوة وفعّل needsReview: true.
   - أضف لكل سؤال مصفوفة commonMistakeGuidance تتوقع الأخطاء الشائعة التي قد يقع فيها الطالب أثناء حله، مرتبة تصاعدياً من البسيط (simple) إلى المتوسط (intermediate) فالمعقد (complex).
5. صِغ في مصفوفة commonMistakeGuidance العامة على مستوى الملف ملخصاً توجيهياً متدرجاً للأخطاء الشائعة في موضوعات هذا الملف بدءاً من الأخطاء البسيطة مروراً بالمتوسطة وصولاً إلى المعقدة.
6. امنع تماماً استخدام المحددات \\(...\\) أو \\[...\\]، والتزم حصراً بـ $...$ للمعادلات المضمنة و $$...$$ للمعادلات المستقلة، وضع الكلمات العربية داخل المعادلة ضمن \\text{...}.`;

    parts.push({ text: prompt });

    let rawJson = '{}';
    let modelUsed = PRIMARY_GEMINI_MODEL;
    try {
      const generated = await generatePdfExtractionWithFallback(ai, parts);
      rawJson = generated.text;
      modelUsed = generated.modelUsed;
    } catch (geminiErr: any) {
      const errMsg = String(geminiErr?.message || '').toLowerCase();
      const isDocLimitErr =
        geminiErr?.status === 400 ||
        errMsg.includes('exceed') ||
        errMsg.includes('page') ||
        errMsg.includes('token') ||
        errMsg.includes('too large') ||
        errMsg.includes('size');

      if (isDocLimitErr && filePath) {
        const extractedSample = await extractPdfSampleTextFallbackFromPath(filePath);
        if (extractedSample && extractedSample.sampleText.trim()) {
          const fallbackPrompt = `${prompt}\n\nملاحظة فنية: تعذّر تمرير ملف PDF بالكامل دفعة واحدة (${extractedSample.totalPages} صفحة)، لذا نرفق أدناه عينات النصوص المستخلصة من صفحات الكتاب للتحليل الدقيق:\n\n${extractedSample.sampleText}`;
          const generatedFallback = await generatePdfExtractionWithFallback(ai, [
            { text: fallbackPrompt },
          ]);
          rawJson = generatedFallback.text;
          modelUsed = generatedFallback.modelUsed;
        } else {
          throw geminiErr;
        }
      } else {
        throw geminiErr;
      }
    }

    let parsed: any = {};
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = {};
    }

    const nowIso = new Date().toISOString();
    const targetStatus: 'draft' | 'published' = input.publishImmediately ? 'published' : 'draft';
    const extractionRef = adminDb.collection('drivePdfExtractions').doc();
    const extractionId = extractionRef.id;

    const resolveHierarchy = (suggestedChapter?: string, suggestedLesson?: string) => {
      let resolvedChapterId = input.chapterId || undefined;
      let resolvedUnitId = input.unitId || undefined;
      let resolvedLessonId = input.lessonId || undefined;

      if (!resolvedChapterId && suggestedChapter) {
        const ch = chapterByTitle.get(normalizeArabicKey(suggestedChapter));
        if (ch) resolvedChapterId = ch.id;
      }

      if (!resolvedLessonId && suggestedLesson) {
        const lsn = lessonByTitle.get(normalizeArabicKey(suggestedLesson));
        if (lsn) {
          resolvedLessonId = lsn.id;
          if (!resolvedChapterId && lsn.chapterId) resolvedChapterId = lsn.chapterId;
          if (!resolvedUnitId && lsn.unitId) resolvedUnitId = lsn.unitId;
        }
      }

      return { resolvedChapterId, resolvedUnitId, resolvedLessonId };
    };

    const rawEquations: any[] = Array.isArray(parsed.equations) ? parsed.equations : [];
    const rawQuestions: any[] = Array.isArray(parsed.questions) ? parsed.questions : [];
    const rawTopicsBreakdown: any[] = Array.isArray(parsed.topicsBreakdown)
      ? parsed.topicsBreakdown
      : [];

    const writeOps: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, any> }> = [];
    const storedEquations: StoredMathEquationRecord[] = [];
    const storedQuestions: Array<Record<string, any>> = [];
    const equationIds: string[] = [];
    const questionBankIds: string[] = [];
    const ministerialQuestionIds: string[] = [];

    const sourceTagLabel = sourceChannel === 'local_upload' ? 'PDF مرفوع' : 'Google Drive';

    for (const eq of rawEquations) {
      if (!eq || typeof eq.latex !== 'string' || !eq.latex.trim()) continue;
      const cleanLatex = stripOuterMathDelimiters(eq.latex);
      if (!cleanLatex) continue;

      const eqRef = adminDb.collection('mathEquations').doc();
      const { resolvedChapterId, resolvedUnitId, resolvedLessonId } = resolveHierarchy(
        eq.suggestedChapterTitle,
        eq.suggestedLessonTitle
      );

      const category = VALID_EQUATION_CATEGORIES.has(String(eq.category || '').trim())
        ? String(eq.category).trim()
        : 'general';

      const variables = Array.isArray(eq.variables)
        ? eq.variables
            .filter((v: any) => v && v.symbol && v.meaning)
            .slice(0, 12)
            .map((v: any) => ({
              symbol: String(v.symbol).trim(),
              meaning: String(v.meaning).trim(),
            }))
        : [];

      const record: StoredMathEquationRecord = {
        id: eqRef.id,
        extractionId,
        driveFileId: meta.id,
        sourceFileName: meta.name,
        title: String(eq.title || eq.topic || 'معادلة رياضية').trim().slice(0, 240),
        latex: cleanLatex.slice(0, 3900),
        formattedMarkdown: formatPureLatexDisplay(cleanLatex).slice(0, 4400),
        variables,
        category,
        topic: String(eq.topic || input.subjectName || 'الرياضيات').trim().slice(0, 190),
        explanation: normalizeMathProse(eq.explanation).slice(0, 2900),
        whenToUse: normalizeMathProse(eq.whenToUse).slice(0, 1400),
        conditions: normalizeMathProse(eq.conditions).slice(0, 1400),
        sourcePageNumber: Number(eq.sourcePageNumber) > 0 ? Number(eq.sourcePageNumber) : undefined,
        chapterId: resolvedChapterId,
        unitId: resolvedUnitId,
        lessonId: resolvedLessonId,
        subjectId: input.subjectId || undefined,
        gradeId: input.gradeId || undefined,
        isPublished: targetStatus === 'published',
        status: targetStatus,
        createdBy: input.actorUid,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      equationIds.push(eqRef.id);
      storedEquations.push(record);
      writeOps.push({ ref: eqRef, data: record });
    }

    const fallbackYear =
      Number(parsed.detectedYear) > 1990
        ? Number(parsed.detectedYear)
        : Number(input.defaultYear) > 1990
        ? Number(input.defaultYear)
        : new Date().getFullYear();

    const fallbackRound = VALID_ROUNDS.has(String(parsed.detectedRound || '').trim())
      ? String(parsed.detectedRound).trim()
      : VALID_ROUNDS.has(String(input.defaultRound || '').trim())
      ? String(input.defaultRound).trim()
      : 'first';

    for (const q of rawQuestions) {
      if (!q || typeof q.questionText !== 'string' || !q.questionText.trim()) continue;

      const qRef = adminDb.collection('questionBank').doc();
      const { resolvedChapterId, resolvedUnitId, resolvedLessonId } = resolveHierarchy(
        q.suggestedChapterTitle,
        q.suggestedLessonTitle
      );

      const qType = VALID_QUESTION_TYPES.has(String(q.questionType || '').trim())
        ? String(q.questionType).trim()
        : 'essay';
      const difficulty = VALID_DIFFICULTIES.has(String(q.difficulty || '').trim())
        ? String(q.difficulty).trim()
        : 'medium';

      const steps = Array.isArray(q.solutionSteps)
        ? q.solutionSteps.map((st: any, idx: number) => ({
            stepNumber: Number(st?.stepNumber || idx + 1),
            explanation: normalizeMathProse(st?.explanation || ''),
            math: stripOuterMathDelimiters(st?.math || ''),
          }))
        : [];

      const formattedSteps =
        steps.length > 0
          ? steps
              .map(
                (st) =>
                  `${st.stepNumber}. **${st.explanation}**${st.math ? `\n$$\n${st.math}\n$$` : ''}`
              )
              .join('\n\n')
          : '';

      const fullSolution =
        normalizeMathProse(q.fullSolution) ||
        formattedSteps ||
        normalizeMathProse(q.correctAnswer) ||
        '';

      const isMinisterial =
        sourceType === 'ministerial' ||
        sourceType === 'solutions' ||
        Boolean(q.isMinisterial);

      const resolvedYear = Number(q.year) > 1990 ? Number(q.year) : fallbackYear;
      const resolvedRound = VALID_ROUNDS.has(String(q.round || '').trim())
        ? String(q.round).trim()
        : fallbackRound;

      const structuredSolution = normalizeStructuredSolution(q.structuredSolution);

      const qRecord: Record<string, any> = {
        id: qRef.id,
        extractionId,
        driveFileId: meta.id,
        sourceFileName: meta.name,
        questionNumberLabel: String(q.questionNumberLabel || '').trim() || undefined,
        questionText: normalizeMathProse(q.questionText),
        questionType: qType,
        difficulty,
        options: Array.isArray(q.options)
          ? q.options.map((o: any) => normalizeMathProse(String(o))).filter(Boolean)
          : [],
        correctAnswer: normalizeMathProse(q.correctAnswer) || fullSolution.slice(0, 140),
        solution: fullSolution,
        ...(structuredSolution ? { structuredSolution } : {}),
        solutionSteps: steps,
        explanation: normalizeMathProse(q.explanation || q.extractionNotes || ''),
        hints: Array.isArray(q.hints)
          ? q.hints.map((h: any) => normalizeMathProse(String(h))).filter(Boolean)
          : [],
        commonMistakeGuidance: normalizeCommonMistakeGuidance(q.commonMistakeGuidance),
        topic: String(q.topic || input.subjectName || 'الرياضيات').trim(),
        tags: Array.from(
          new Set(
            [
              String(q.topic || '').trim(),
              isMinisterial ? 'وزاري' : 'منهجي',
              sourceTagLabel,
            ].filter(Boolean)
          )
        ),
        defaultMarks: Number(q.marks) > 0 ? Number(q.marks) : 10,
        chapterId: resolvedChapterId,
        unitId: resolvedUnitId,
        lessonId: resolvedLessonId,
        subjectId: input.subjectId || undefined,
        gradeId: input.gradeId || undefined,
        branchId: input.branchId || undefined,
        source: `${sourceTagLabel}: ${meta.name}`,
        sourceYear: isMinisterial ? resolvedYear : undefined,
        sourceRound: isMinisterial ? resolvedRound : undefined,
        sourcePageNumber: Number(q.sourcePageNumber) > 0 ? Number(q.sourcePageNumber) : undefined,
        isMinisterial,
        needsReview: Boolean(q.needsReview),
        status: targetStatus,
        createdBy: input.actorUid,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      questionBankIds.push(qRef.id);
      storedQuestions.push(qRecord);
      writeOps.push({ ref: qRef, data: qRecord });

      if (isMinisterial) {
        const minRef = adminDb.collection('ministerialQuestions').doc();
        ministerialQuestionIds.push(minRef.id);
        writeOps.push({
          ref: minRef,
          data: {
            id: minRef.id,
            extractionId,
            driveFileId: meta.id,
            questionBankId: qRef.id,
            year: resolvedYear,
            round: resolvedRound,
            subjectId: input.subjectId || undefined,
            gradeId: input.gradeId || undefined,
            branchId: input.branchId || undefined,
            chapterId: resolvedChapterId,
            unitId: resolvedUnitId,
            lessonId: resolvedLessonId,
            topic: qRecord.topic,
            marks: qRecord.defaultMarks,
            sourceReference: meta.name,
            verificationStatus: targetStatus === 'published' ? 'verified' : 'pending',
            recurrenceLevel: 'medium',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        });
      }
    }

    const rawConcepts: any[] = Array.isArray(parsed.concepts) ? parsed.concepts : [];
    const extractedConcepts: ExtractedConceptRecord[] = rawConcepts
      .filter((c) => c && (c.title || c.summaryMarkdown))
      .slice(0, 30)
      .map((c, idx) => {
        const { resolvedChapterId, resolvedUnitId, resolvedLessonId } = resolveHierarchy(
          c.suggestedChapterTitle,
          c.suggestedLessonTitle
        );
        return {
          id: `${extractionId}_concept_${idx + 1}`,
          kind: normalizeConceptKind(c.kind),
          title: String(c.title || c.topic || `مفهوم #${idx + 1}`).trim().slice(0, 220),
          topic: String(c.topic || input.subjectName || 'الرياضيات').trim().slice(0, 180),
          chapterId: resolvedChapterId,
          unitId: resolvedUnitId,
          lessonId: resolvedLessonId,
          summaryMarkdown: normalizeMathProse(c.summaryMarkdown || '').slice(0, 3500),
          problemStatement: c.problemStatement
            ? normalizeMathProse(c.problemStatement).slice(0, 1800)
            : undefined,
          solutionSteps: Array.isArray(c.solutionSteps)
            ? c.solutionSteps
                .map((st: any) => normalizeMathProse(String(st || '')))
                .filter(Boolean)
                .slice(0, 15)
            : undefined,
          sourcePageNumber: Number(c.sourcePageNumber) > 0 ? Number(c.sourcePageNumber) : undefined,
        };
      });

    const topicsBreakdown: TopicBreakdownItemRecord[] = rawTopicsBreakdown
      .filter((t) => t && (t.topicTitle || t.summaryMarkdown))
      .slice(0, 24)
      .map((t, idx) => {
        const { resolvedChapterId, resolvedUnitId, resolvedLessonId } = resolveHierarchy(
          t.chapterTitle,
          t.unitTitle
        );
        const diff = VALID_DIFFICULTIES.has(String(t.difficultyLevel || '').trim())
          ? (String(t.difficultyLevel).trim() as TopicBreakdownItemRecord['difficultyLevel'])
          : 'medium';
        const rawModes = t.explanationModes || {};
        return {
          id: `${extractionId}_topic_${idx + 1}`,
          topicTitle: String(t.topicTitle || `موضوع #${idx + 1}`).trim().slice(0, 220),
          chapterTitle: String(t.chapterTitle || 'المنهج الرسمي').trim().slice(0, 180),
          unitTitle: t.unitTitle ? String(t.unitTitle).trim().slice(0, 180) : undefined,
          category: normalizeTopicCategory(t.category),
          difficultyLevel: diff,
          summaryMarkdown: normalizeMathProse(t.summaryMarkdown || '').slice(0, 3600),
          keyPoints: Array.isArray(t.keyPoints)
            ? t.keyPoints
                .map((kp: any) => normalizeMathProse(String(kp || '')))
                .filter(Boolean)
                .slice(0, 8)
            : [],
          explanationModes: {
            simplePlainArabic: normalizeMathProse(
              rawModes.simplePlainArabic || t.summaryMarkdown || ''
            ).slice(0, 2400),
            realLifeAnalogy: normalizeMathProse(rawModes.realLifeAnalogy || '').slice(0, 1600),
            stepByStepRecipe: Array.isArray(rawModes.stepByStepRecipe)
              ? rawModes.stepByStepRecipe
                  .map((s: any) => normalizeMathProse(String(s || '')))
                  .filter(Boolean)
                  .slice(0, 10)
              : [],
            examTipsAndShortcuts: normalizeMathProse(rawModes.examTipsAndShortcuts || '').slice(
              0,
              1600
            ),
          },
          chapterId: resolvedChapterId,
          unitId: resolvedUnitId,
          lessonId: resolvedLessonId,
          sourcePages: Array.isArray(t.sourcePages)
            ? t.sourcePages
                .map((p: any) => Number(p))
                .filter((p: number) => Number.isInteger(p) && p > 0)
                .slice(0, 20)
            : undefined,
        };
      });

    const documentMistakeGuidance = normalizeCommonMistakeGuidance(parsed.commonMistakeGuidance);

    const extractedTopicsSet = new Set<string>(
      Array.isArray(parsed.extractedTopics)
        ? parsed.extractedTopics.map((t: any) => String(t).trim()).filter(Boolean)
        : []
    );
    topicsBreakdown.forEach((tb) => {
      if (tb.topicTitle) extractedTopicsSet.add(tb.topicTitle);
    });
    const extractedTopics = Array.from(extractedTopicsSet).slice(0, 25);

    const extractionRecord: DrivePdfExtractionRecord = {
      id: extractionId,
      driveFileId: meta.id,
      fileName: meta.name,
      sourceChannel,
      driveWebViewLink: meta.webViewLink || undefined,
      fileSizeBytes: Number(meta.size || resolvedByteSize),
      sourceType,
      subjectId: input.subjectId || undefined,
      gradeId: input.gradeId || undefined,
      chapterId: input.chapterId || undefined,
      unitId: input.unitId || undefined,
      lessonId: input.lessonId || undefined,
      detectedYear: fallbackYear,
      detectedRound: fallbackRound,
      documentSummary: String(parsed.documentSummary || '').trim().slice(0, 4800),
      extractedTopics,
      topicsBreakdown,
      extractedConcepts,
      commonMistakeGuidance: documentMistakeGuidance,
      equationsCount: storedEquations.length,
      questionsCount: storedQuestions.length,
      generatedPracticeCount: 0,
      generatedPracticeIds: [],
      equationIds,
      questionBankIds,
      ministerialQuestionIds,
      modelUsed,
      status: targetStatus === 'published' ? 'published' : 'completed',
      createdBy: input.actorUid,
      createdByEmail: input.actorEmail || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    writeOps.push({ ref: extractionRef, data: extractionRecord });
    await commitBatchedWrites(writeOps);

    return {
      extraction: extractionRecord,
      equations: storedEquations,
      questions: storedQuestions,
      driveMeta: meta,
    };
  } finally {
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

export async function processGoogleDrivePdfWithGemini(
  input: ProcessDrivePdfInput
): Promise<{
  extraction: DrivePdfExtractionRecord;
  equations: StoredMathEquationRecord[];
  questions: Array<Record<string, any>>;
  driveMeta: DriveFileMeta;
}> {
  if (!SAFE_DRIVE_ID_RE.test(input.fileId)) {
    throw new DriveApiClientError('معرف ملف Google Drive غير صالح.', 400, 'INVALID_DRIVE_FILE_ID');
  }

  const { meta, buffer } = await downloadDrivePdfBuffer(input.fileId, input.googleAccessToken);
  return analyzePdfBufferWithGemini({
    buffer,
    meta,
    sourceChannel: 'google_drive',
    actorUid: input.actorUid,
    actorEmail: input.actorEmail,
    sourceType: input.sourceType,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    gradeId: input.gradeId,
    gradeLabel: input.gradeLabel,
    branchId: input.branchId,
    chapterId: input.chapterId,
    unitId: input.unitId,
    lessonId: input.lessonId,
    defaultYear: input.defaultYear,
    defaultRound: input.defaultRound,
    publishImmediately: input.publishImmediately,
  });
}

export async function processUploadedPdfWithGemini(
  input: ProcessUploadedPdfInput
): Promise<{
  extraction: DrivePdfExtractionRecord;
  equations: StoredMathEquationRecord[];
  questions: Array<Record<string, any>>;
  driveMeta: DriveFileMeta;
}> {
  const cleanName = String(input.fileName || 'document.pdf').trim().slice(0, 180) || 'document.pdf';
  const rawBase64 = String(input.fileBase64 || '').replace(/^data:application\/pdf;base64,/i, '').trim();
  if (!rawBase64) {
    throw new Error('بيانات ملف PDF المرفوع فارغة.');
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length < 32) {
    throw new Error('ملف PDF المرفوع تالف أو غير مكتمل.');
  }
  if (buffer.length > 28 * 1024 * 1024) {
    throw new Error('يرجى استخدام مسار الرفع المجزأ للملفات الكبيرة (حتى 1 جيجابايت).');
  }

  // Verify PDF magic signature when present
  const headerAscii = buffer.subarray(0, 1024).toString('ascii');
  if (!headerAscii.includes('%PDF-')) {
    throw new Error('الملف المرفوع ليس ملف PDF صالحاً.');
  }

  const meta: DriveFileMeta = {
    id: `local_upload_${crypto.randomBytes(6).toString('hex')}`,
    name: cleanName,
    mimeType: 'application/pdf',
    size: String(buffer.length),
  };

  return analyzePdfBufferWithGemini({
    buffer,
    fileSizeBytes: buffer.length,
    meta,
    sourceChannel: 'local_upload',
    actorUid: input.actorUid,
    actorEmail: input.actorEmail,
    sourceType: input.sourceType,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    gradeId: input.gradeId,
    gradeLabel: input.gradeLabel,
    branchId: input.branchId,
    chapterId: input.chapterId,
    unitId: input.unitId,
    lessonId: input.lessonId,
    defaultYear: input.defaultYear,
    defaultRound: input.defaultRound,
    publishImmediately: input.publishImmediately,
  });
}

export async function processUploadedSessionPdfWithGemini(
  input: ProcessUploadedSessionPdfInput
): Promise<{
  extraction: DrivePdfExtractionRecord;
  equations: StoredMathEquationRecord[];
  questions: Array<Record<string, any>>;
  driveMeta: DriveFileMeta;
}> {
  const record = await getCompletedUploadFile(
    input.uploadId,
    input.actorUid,
    Boolean(input.isAdmin)
  );
  if (!record) {
    throw new Error('الملف المرفوع غير موجود أو انتهت صلاحية جلسة الرفع.');
  }
  if (record.sizeBytes > MAX_UPLOAD_BYTES) {
    throw new Error('حجم ملف PDF يتجاوز الحد الأقصى المسموح به (1 جيجابايت).');
  }

  const meta: DriveFileMeta = {
    id: `chunk_upload_${record.uploadId}`,
    name: record.fileName,
    mimeType: record.mimeType || 'application/pdf',
    size: String(record.sizeBytes),
  };

  try {
    return await analyzePdfBufferWithGemini({
      filePath: record.filePath,
      fileSizeBytes: record.sizeBytes,
      meta,
      sourceChannel: 'local_upload',
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      sourceType: input.sourceType,
      subjectId: input.subjectId,
      subjectName: input.subjectName,
      gradeId: input.gradeId,
      gradeLabel: input.gradeLabel,
      branchId: input.branchId,
      chapterId: input.chapterId,
      unitId: input.unitId,
      lessonId: input.lessonId,
      defaultYear: input.defaultYear,
      defaultRound: input.defaultRound,
      publishImmediately: input.publishImmediately,
    });
  } finally {
    await cleanupCompletedUploadIfTransient(record.uploadId);
  }
}

export async function listDrivePdfExtractions(limitCount = 25): Promise<DrivePdfExtractionRecord[]> {
  if (!adminDb) return [];
  const snap = await adminDb
    .collection('drivePdfExtractions')
    .orderBy('createdAt', 'desc')
    .limit(Math.min(100, Math.max(1, limitCount)))
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as DrivePdfExtractionRecord[];
}

export async function getDrivePdfExtractionDetail(extractionId: string): Promise<{
  extraction: DrivePdfExtractionRecord;
  equations: StoredMathEquationRecord[];
  questions: Array<Record<string, any>>;
} | null> {
  if (!adminDb) return null;
  const docSnap = await adminDb.collection('drivePdfExtractions').doc(extractionId).get();
  if (!docSnap.exists) return null;

  const extraction = { id: docSnap.id, ...(docSnap.data() as any) } as DrivePdfExtractionRecord;

  const [eqSnap, qSnap] = await Promise.all([
    adminDb.collection('mathEquations').where('extractionId', '==', extractionId).get(),
    adminDb.collection('questionBank').where('extractionId', '==', extractionId).get(),
  ]);

  return {
    extraction,
    equations: eqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as StoredMathEquationRecord[],
    questions: qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })),
  };
}

export async function listMathEquations(filters: {
  chapterId?: string;
  lessonId?: string;
  extractionId?: string;
  status?: 'draft' | 'published';
  includeUnpublished?: boolean;
}): Promise<StoredMathEquationRecord[]> {
  if (!adminDb) return [];
  let q: FirebaseFirestore.Query = adminDb.collection('mathEquations');

  if (filters.extractionId) q = q.where('extractionId', '==', filters.extractionId);
  if (filters.chapterId) q = q.where('chapterId', '==', filters.chapterId);
  if (filters.lessonId) q = q.where('lessonId', '==', filters.lessonId);

  if (!filters.includeUnpublished) {
    q = q.where('status', '==', 'published');
  } else if (filters.status) {
    q = q.where('status', '==', filters.status);
  }

  const snap = await q.limit(200).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as StoredMathEquationRecord[];
}

export async function setExtractionPublishStatus(
  extractionId: string,
  targetStatus: 'published' | 'draft'
): Promise<{ updatedEquations: number; updatedQuestions: number }> {
  if (!adminDb) throw new Error('Database unavailable');
  const extRef = adminDb.collection('drivePdfExtractions').doc(extractionId);
  const extSnap = await extRef.get();
  if (!extSnap.exists) {
    throw new Error('سجل المعالجة غير موجود.');
  }

  const extData = extSnap.data() as DrivePdfExtractionRecord;
  const nowIso = new Date().toISOString();

  const allOps: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, any> }> = [];
  const eqIds = Array.isArray(extData.equationIds) ? extData.equationIds : [];
  const qIds = Array.isArray(extData.questionBankIds) ? extData.questionBankIds : [];
  const genIds = Array.isArray(extData.generatedPracticeIds) ? extData.generatedPracticeIds : [];
  const mIds = Array.isArray(extData.ministerialQuestionIds)
    ? extData.ministerialQuestionIds
    : [];

  for (const id of eqIds) {
    allOps.push({
      ref: adminDb.collection('mathEquations').doc(id),
      data: {
        status: targetStatus,
        isPublished: targetStatus === 'published',
        updatedAt: nowIso,
      },
    });
  }

  for (const id of [...qIds, ...genIds]) {
    allOps.push({
      ref: adminDb.collection('questionBank').doc(id),
      data: {
        status: targetStatus,
        updatedAt: nowIso,
      },
    });
  }

  for (const id of mIds) {
    allOps.push({
      ref: adminDb.collection('ministerialQuestions').doc(id),
      data: {
        verificationStatus: targetStatus === 'published' ? 'verified' : 'pending',
        updatedAt: nowIso,
      },
    });
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < allOps.length; i += CHUNK_SIZE) {
    const chunk = allOps.slice(i, i + CHUNK_SIZE);
    const batch = adminDb.batch();
    for (const op of chunk) {
      batch.set(op.ref, op.data, { merge: true });
    }
    await batch.commit();
  }

  await extRef.update({
    status: targetStatus === 'published' ? 'published' : 'completed',
    updatedAt: nowIso,
  });

  return {
    updatedEquations: eqIds.length,
    updatedQuestions: qIds.length + genIds.length,
  };
}

export async function deleteExtractionAndRecords(extractionId: string): Promise<number> {
  if (!adminDb) throw new Error('Database unavailable');
  const extRef = adminDb.collection('drivePdfExtractions').doc(extractionId);
  const extSnap = await extRef.get();
  if (!extSnap.exists) return 0;

  const extData = extSnap.data() as DrivePdfExtractionRecord;
  const refs: FirebaseFirestore.DocumentReference[] = [
    ...(Array.isArray(extData.equationIds)
      ? extData.equationIds.map((id) => adminDb!.collection('mathEquations').doc(id))
      : []),
    ...(Array.isArray(extData.questionBankIds)
      ? extData.questionBankIds.map((id) => adminDb!.collection('questionBank').doc(id))
      : []),
    ...(Array.isArray(extData.generatedPracticeIds)
      ? extData.generatedPracticeIds.map((id) => adminDb!.collection('questionBank').doc(id))
      : []),
    ...(Array.isArray(extData.ministerialQuestionIds)
      ? extData.ministerialQuestionIds.map((id) =>
          adminDb!.collection('ministerialQuestions').doc(id)
        )
      : []),
    extRef,
  ];

  const CHUNK_SIZE = 400;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const batch = adminDb.batch();
    for (const ref of refs.slice(i, i + CHUNK_SIZE)) {
      batch.delete(ref);
    }
    await batch.commit();
  }

  return refs.length;
}

export interface GenerateExamFromMinisterialInput {
  extractionId?: string;
  questionIds?: string[];
  chapterId?: string;
  topic?: string;
  count?: number;
  targetDifficulty?: 'mixed' | 'easy' | 'medium' | 'hard';
  questionType?: 'multiple_choice' | 'essay' | 'numerical';
  focusNote?: string;
  publishImmediately?: boolean;
  actorUid: string;
}

const generatedExamQuestionsSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionText: { type: Type.STRING },
          questionType: {
            type: Type.STRING,
            description: 'multiple_choice, essay, or numerical',
          },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correctAnswer: { type: Type.STRING },
          solutionSteps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNumber: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                math: { type: Type.STRING },
              },
              required: ['stepNumber', 'explanation', 'math'],
            },
          },
          fullSolution: { type: Type.STRING },
          explanation: { type: Type.STRING },
          topic: { type: Type.STRING },
          difficulty: {
            type: Type.STRING,
            description: 'easy, medium, or hard',
          },
          marks: { type: Type.INTEGER },
          commonMistakeGuidance: {
            type: Type.ARRAY,
            description:
              '3 anticipated student mistakes ordered explicitly from simple to intermediate to complex.',
            items: commonMistakeGuidanceItemSchema,
          },
        },
        required: [
          'questionText',
          'questionType',
          'correctAnswer',
          'fullSolution',
          'topic',
          'difficulty',
          'commonMistakeGuidance',
        ],
      },
    },
  },
  required: ['questions'],
};

export async function generateExamQuestionsFromMinisterial(
  input: GenerateExamFromMinisterialInput
): Promise<{
  generatedQuestions: Array<Record<string, any>>;
  sourceQuestionCount: number;
  modelUsed: string;
}> {
  if (!adminDb) {
    throw new Error('خدمة قاعدة البيانات Firestore غير متاحة حالياً.');
  }

  const count = Math.min(8, Math.max(1, Number(input.count || 3)));
  const requestedType =
    input.questionType && VALID_QUESTION_TYPES.has(input.questionType)
      ? input.questionType
      : 'multiple_choice';

  // 1. Collect source ministerial/reference questions from Firestore
  const sourceDocs: Array<{ id: string; data: Record<string, any> }> = [];

  if (Array.isArray(input.questionIds) && input.questionIds.length > 0) {
    const snaps = await Promise.all(
      input.questionIds.slice(0, 12).map((id) => adminDb!.collection('questionBank').doc(id).get())
    );
    snaps.forEach((s) => {
      if (s.exists) sourceDocs.push({ id: s.id, data: s.data() || {} });
    });
  } else if (input.extractionId) {
    const qSnap = await adminDb
      .collection('questionBank')
      .where('extractionId', '==', input.extractionId)
      .limit(20)
      .get();
    qSnap.docs.forEach((d) => sourceDocs.push({ id: d.id, data: d.data() || {} }));
  } else {
    let queryRef: FirebaseFirestore.Query = adminDb
      .collection('questionBank')
      .where('isMinisterial', '==', true);
    if (input.chapterId) queryRef = queryRef.where('chapterId', '==', input.chapterId);
    if (input.topic) queryRef = queryRef.where('topic', '==', input.topic);
    const snap = await queryRef.limit(15).get();
    snap.docs.forEach((d) => sourceDocs.push({ id: d.id, data: d.data() || {} }));
  }

  if (sourceDocs.length === 0) {
    throw new Error('لا توجد أسئلة وزارية أو مرجعية كافية لتوليد أسئلة اختبارية منها.');
  }

  const primaryRef = sourceDocs[0].data;
  const derivedFromQuestionIds = sourceDocs.slice(0, 6).map((s) => s.id);

  const referencesSummary = sourceDocs
    .slice(0, 6)
    .map(
      (s, i) =>
        `[مرجع ${i + 1} | ${s.data.topic || 'رياضيات'} | صعوبة: ${s.data.difficulty || 'medium'} | وزاري: ${s.data.sourceYear || 'منهجي'}]\nالسؤال: ${String(s.data.questionText || '').slice(0, 600)}\nالإجابة: ${String(s.data.correctAnswer || '').slice(0, 160)}`
    )
    .join('\n\n');

  const difficultyInstruction =
    input.targetDifficulty && input.targetDifficulty !== 'mixed'
      ? `مستوى الصعوبة المطلوب لجميع الأسئلة المولدة: ${input.targetDifficulty}.`
      : 'نوّع مستويات الصعوبة بين (easy و medium و hard) لتناسب التقييم المتدرج لمستوى الطالب.';

  const typeInstruction =
    requestedType === 'multiple_choice'
      ? 'اجعل جميع الأسئلة من نوع multiple_choice مع 4 خيارات دقيقة ومشتتات تحاكي الأخطاء الشائعة في الحساب والإشارات.'
      : requestedType === 'numerical'
      ? 'اجعل الأسئلة من نوع numerical بحيث تكون الإجابة النهائية قيمة عددية واضحة.'
      : 'اجعل الأسئلة من نوع essay تتطلب حلاً خطوة بخطوة على غرار الأسئلة الوزارية الرسمية.';

  const prompt = `بناءً على الأسئلة الوزارية/المرجعية التالية لمادة الرياضيات — الصف السادس الإعدادي العلمي:

${referencesSummary}

المطلوب:
أنشئ ${count} أسئلة اختبارية جديدة كلياً ومبتكرة مستوحاة في بنيتها الرياضية وأسلوبها من الأسئلة المرجعية أعلاه (تجنب التكرار الحرفي؛ غيّر المعطيات والدوال والقيم بحيث تختبر نفس المهارات بعمق):
- ${difficultyInstruction}
- ${typeInstruction}
${input.focusNote ? `- تركيز إضافي من الأستاذ: ${input.focusNote}` : ''}
- أرفق لكل سؤال:
  1. الحل الكامل خطوة بخطوة بصيغة Markdown + KaTeX.
  2. مصفوفة commonMistakeGuidance تتوقع الأخطاء الشائعة لدى طلاب السادس الإعدادي في هذا السؤال تحديداً، مرتبة بدءاً من البسيط (simple) ثم المتوسط (intermediate) ثم المعقد (complex).
- استخدم حصراً $...$ و $$...$$ للمعادلات الرياضية، ولا تستخدم \\(...\\) أو \\[...\\].`;

  const ai = getGeminiClient();
  const models = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];
  let rawText = '{}';
  let modelUsed = models[0];
  let lastError: any;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const thinkingLevel =
      model === FALLBACK_GEMINI_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
    const timeoutMs = i === 0 ? PRIMARY_TIMEOUT_MS : FALLBACK_TIMEOUT_MS;
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            thinkingConfig: { thinkingLevel },
            systemInstruction:
              'أنت أستاذ خبير ومؤلف أسئلة وزارية في الرياضيات للصف السادس الإعدادي العلمي. التزم بالدقة الرياضية المطلقة وبصياغة KaTeX الصحيحة ($...$ و $$...$$) وأعد JSON مطابقاً للمخطط فقط.',
            responseMimeType: 'application/json',
            responseSchema: generatedExamQuestionsSchema,
          },
        }),
        timeoutMs
      );
      rawText = response.text?.trim() || '{}';
      modelUsed = model;
      break;
    } catch (err: any) {
      lastError = err;
      if (i < models.length - 1) continue;
      throw lastError;
    }
  }

  let parsed: any = {};
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {};
  }

  const rawGenerated: any[] = Array.isArray(parsed.questions) ? parsed.questions : [];
  if (rawGenerated.length === 0) {
    throw new Error('لم يولّد الذكاء الاصطناعي أسئلة اختبارية صالحة.');
  }

  const nowIso = new Date().toISOString();
  const targetStatus: 'draft' | 'published' = input.publishImmediately ? 'published' : 'draft';
  const generatedRecords: Array<Record<string, any>> = [];
  const writeOps: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, any> }> = [];
  const newIds: string[] = [];

  for (const item of rawGenerated.slice(0, count)) {
    if (!item || !item.questionText) continue;
    const qRef = adminDb.collection('questionBank').doc();
    newIds.push(qRef.id);

    const qType = VALID_QUESTION_TYPES.has(String(item.questionType || '').trim())
      ? String(item.questionType).trim()
      : requestedType;
    const difficulty = VALID_DIFFICULTIES.has(String(item.difficulty || '').trim())
      ? String(item.difficulty).trim()
      : 'medium';

    const steps = Array.isArray(item.solutionSteps)
      ? item.solutionSteps.map((st: any, idx: number) => ({
          stepNumber: Number(st?.stepNumber || idx + 1),
          explanation: normalizeMathProse(st?.explanation || ''),
          math: stripOuterMathDelimiters(st?.math || ''),
        }))
      : [];

    const fullSolution =
      normalizeMathProse(item.fullSolution) ||
      steps
        .map((st) => `${st.stepNumber}. **${st.explanation}**${st.math ? `\n$$\n${st.math}\n$$` : ''}`)
        .join('\n\n');

    const topicVal = String(item.topic || input.topic || primaryRef.topic || 'الرياضيات').trim();

    const record: Record<string, any> = {
      id: qRef.id,
      extractionId: input.extractionId || primaryRef.extractionId || undefined,
      questionText: normalizeMathProse(item.questionText),
      questionType: qType,
      difficulty,
      options: Array.isArray(item.options)
        ? item.options.map((o: any) => normalizeMathProse(String(o))).filter(Boolean)
        : [],
      correctAnswer: normalizeMathProse(item.correctAnswer || ''),
      solution: fullSolution,
      solutionSteps: steps,
      explanation: normalizeMathProse(item.explanation || ''),
      commonMistakeGuidance: normalizeCommonMistakeGuidance(item.commonMistakeGuidance),
      derivedFromQuestionIds,
      topic: topicVal,
      tags: Array.from(
        new Set([topicVal, 'اختباري مولد من الوزاري', 'تقييم ذكي'].filter(Boolean))
      ),
      defaultMarks: Number(item.marks) > 0 ? Number(item.marks) : 10,
      chapterId: input.chapterId || primaryRef.chapterId || undefined,
      unitId: primaryRef.unitId || undefined,
      lessonId: primaryRef.lessonId || undefined,
      subjectId: primaryRef.subjectId || undefined,
      gradeId: primaryRef.gradeId || undefined,
      branchId: primaryRef.branchId || undefined,
      source: 'توليد ذكي مبني على الأسئلة الوزارية',
      isMinisterial: false,
      needsReview: targetStatus === 'draft',
      status: targetStatus,
      createdBy: input.actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    generatedRecords.push(record);
    writeOps.push({ ref: qRef, data: record });
  }

  await commitBatchedWrites(writeOps);

  if (input.extractionId && newIds.length > 0) {
    await adminDb
      .collection('drivePdfExtractions')
      .doc(input.extractionId)
      .set(
        {
          generatedPracticeIds: FieldValue.arrayUnion(...newIds),
          generatedPracticeCount: FieldValue.increment(newIds.length),
          updatedAt: nowIso,
        },
        { merge: true }
      );
  }

  return {
    generatedQuestions: generatedRecords,
    sourceQuestionCount: sourceDocs.length,
    modelUsed,
  };
}
