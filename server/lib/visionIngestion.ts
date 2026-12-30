import { Type, type Schema } from '@google/genai';
import { getGeminiClient, isGeminiConfigured } from '../services/aiEngine/geminiClient';
import { getSharedGeminiClient } from './geminiClient';
import {
  AiClientError,
  resolveAiProviderOrNull,
} from '../services/aiClient';
import {
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  generateContentWithFallback,
} from './aiModels';
import { extractMathSignature, normalizeArabicQuestion } from './mathSafeNormalizer';
import type { DomainProfile } from '../../shared/curriculumTypes';

/**
 * Multimodal Vision-OCR Ingestion Service for Miyar (مِعيار)
 *
 * Uses Gemini 3.x multimodal `generateContent` with automatic fallback chain
 * on rendered page images (never naive `pdf-parse` text scraping) so Arabic RTL
 * prose and mathematical symbols like `27i`, radicals, fractions, and polar forms
 * are preserved accurately.
 */

export const VISION_OCR_MODEL = DEFAULT_GEMINI_PRIMARY_MODEL;
export const EMBEDDING_MODEL = DEFAULT_GEMINI_EMBEDDING_MODEL;
export const EMBEDDING_DIMENSIONS = 768;

export interface VisionPageInput {
  pageNumber: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  dataBase64: string;
}

/* ── Mode A Types: Textbook Structure & Exercise Extractor ── */

export interface ExtractedUnit {
  code?: string | null;
  title: string;
  unitType: 'chapter' | 'section' | 'lesson' | 'topic';
  parentCode?: string | null;
  pageStart?: number | null;
  pageEnd?: number | null;
  summary?: string | null;
  isEnrichmentOnly: boolean;
}

export interface ExtractedProblemSet {
  unitCode?: string | null;
  unitTitle?: string | null;
  title: string;
  setType: 'exercises' | 'examples' | 'ministerial' | 'review' | 'quiz';
  pageNumber?: number | null;
}

export interface ExtractedExercise {
  problemSetTitle?: string | null;
  unitCode?: string | null;
  number: string;
  subPart?: string | null;
  title?: string | null;
  statementLatex: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  isMinisterial: boolean;
  sourceYear?: number | null;
  sourceRound?: string | null;
  pageNumber?: number | null;
}

export interface ExtractedSourceChunk {
  unitCode?: string | null;
  title?: string | null;
  blockType:
    | 'explanation'
    | 'definition'
    | 'theorem'
    | 'example'
    | 'exercise'
    | 'solution'
    | 'note'
    | 'enrichment'
    | 'table'
    | 'formula';
  contentMarkdown: string;
  pageNumber: number;
}

export interface TextbookVisionExtractionResult {
  units: ExtractedUnit[];
  problemSets: ExtractedProblemSet[];
  exercises: ExtractedExercise[];
  sourceChunks: ExtractedSourceChunk[];
  modelUsed: string;
}

/* ── Mode B Types: Solution Manual Splitter & Auto-Matcher ── */

export interface ExtractedSolutionStep {
  stepNo: number;
  titleAr: string;
  contentMarkdown: string;
  mathLatex?: string;
  whyAr?: string;
  sympyExpr?: string;
}

export interface ExtractedSolutionItem {
  matchedExerciseHint: string;
  matchedPageNumber?: number | null;
  matchedNumber?: string | null;
  matchedSubPart?: string | null;
  methodTitleAr: string;
  steps: ExtractedSolutionStep[];
  finalResultMarkdown: string;
  commonMistakeAr?: string | null;
  rootsChecks?: Array<{ equation: string; variable?: string; roots: string[] }>;
  polarChecks?: Array<{ x: string; y: string; arg: string }>;
  sourcePageNumber?: number | null;
}

export interface SolutionsVisionExtractionResult {
  solutions: ExtractedSolutionItem[];
  modelUsed: string;
}

/* ── Safe Base64 Normalizer ── */
function stripDataUrlPrefix(raw: string): string {
  const s = String(raw || '').trim();
  const idx = s.indexOf('base64,');
  if (idx >= 0) return s.slice(idx + 7).replace(/\s+/g, '');
  return s.replace(/\s+/g, '');
}

function parseJsonSafe<T>(rawText: string | undefined, fallback: T): T {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return fallback;
  const unfenced = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const first = unfenced.indexOf('{');
    const last = unfenced.lastIndexOf('}');
    if (first >= 0 && last > first) {
      return JSON.parse(unfenced.slice(first, last + 1)) as T;
    }
    throw new Error('استجابة النموذج البصري لم تكن بصيغة JSON صالحة.');
  }
}

const TEXTBOOK_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    units: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING, description: 'Optional unit code like 1, 1-1, 1-2' },
          title: { type: Type.STRING },
          unitType: { type: Type.STRING, enum: ['chapter', 'section', 'lesson', 'topic'] },
          parentCode: { type: Type.STRING },
          pageStart: { type: Type.INTEGER },
          pageEnd: { type: Type.INTEGER },
          summary: { type: Type.STRING },
          isEnrichmentOnly: {
            type: Type.BOOLEAN,
            description: 'True whenever the page marks this section as للاطلاع فقط or إثرائي',
          },
        },
        required: ['title', 'unitType', 'isEnrichmentOnly'],
      },
    },
    problemSets: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          unitCode: { type: Type.STRING },
          unitTitle: { type: Type.STRING },
          title: { type: Type.STRING },
          setType: {
            type: Type.STRING,
            enum: ['exercises', 'examples', 'ministerial', 'review', 'quiz'],
          },
          pageNumber: { type: Type.INTEGER },
        },
        required: ['title', 'setType'],
      },
    },
    exercises: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          problemSetTitle: { type: Type.STRING },
          unitCode: { type: Type.STRING },
          number: { type: Type.STRING, description: 'Exercise number e.g. 1, 2, 3' },
          subPart: { type: Type.STRING, description: 'Optional sub-part like a, b, c, أ, ب' },
          title: { type: Type.STRING },
          statementLatex: {
            type: Type.STRING,
            description: 'Exact Arabic problem statement with clean KaTeX math ($...$ / $$...$$)',
          },
          difficulty: {
            type: Type.STRING,
            enum: ['easy', 'medium', 'hard', 'very_hard'],
          },
          isMinisterial: { type: Type.BOOLEAN },
          sourceYear: { type: Type.INTEGER },
          sourceRound: { type: Type.STRING },
          pageNumber: { type: Type.INTEGER },
        },
        required: ['number', 'statementLatex', 'difficulty', 'isMinisterial'],
      },
    },
    sourceChunks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          unitCode: { type: Type.STRING },
          title: { type: Type.STRING },
          blockType: {
            type: Type.STRING,
            enum: [
              'explanation',
              'definition',
              'theorem',
              'example',
              'exercise',
              'solution',
              'note',
              'enrichment',
              'table',
              'formula',
            ],
          },
          contentMarkdown: {
            type: Type.STRING,
            description: 'Clean grounded Markdown + LaTeX transcription of this block.',
          },
          pageNumber: { type: Type.INTEGER },
        },
        required: ['blockType', 'contentMarkdown', 'pageNumber'],
      },
    },
  },
  required: ['units', 'problemSets', 'exercises', 'sourceChunks'],
};

const SOLUTIONS_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    solutions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          matchedExerciseHint: {
            type: Type.STRING,
            description: 'Hint describing which textbook exercise this solves, e.g. تمارين (1-1) ص26 س3 فرع a',
          },
          matchedPageNumber: { type: Type.INTEGER },
          matchedNumber: { type: Type.STRING },
          matchedSubPart: { type: Type.STRING },
          methodTitleAr: {
            type: Type.STRING,
            description: 'Arabic name of the method, e.g. طريقة الفرضية الجبرية or نتيجة مبرهنة ديموافر',
          },
          steps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNo: { type: Type.INTEGER },
                titleAr: { type: Type.STRING },
                contentMarkdown: { type: Type.STRING },
                mathLatex: { type: Type.STRING },
                whyAr: {
                  type: Type.STRING,
                  description: 'Concise pedagogical Arabic explanation of WHY this step is performed.',
                },
                sympyExpr: {
                  type: Type.STRING,
                  description: 'Pure ASCII SymPy-parseable equality if applicable, e.g. (1+i)^2 = 2*i. Empty if prose only.',
                },
              },
              required: ['stepNo', 'titleAr', 'contentMarkdown'],
            },
          },
          finalResultMarkdown: { type: Type.STRING },
          commonMistakeAr: { type: Type.STRING },
          sourcePageNumber: { type: Type.INTEGER },
          rootsChecks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                equation: { type: Type.STRING, description: 'e.g. z^2 + 4 = 0' },
                variable: { type: Type.STRING, description: 'e.g. z' },
                roots: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['equation', 'roots'],
            },
          },
          polarChecks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                x: { type: Type.STRING },
                y: { type: Type.STRING },
                arg: { type: Type.STRING, description: 'Expected principal argument in radians, e.g. 5*pi/6' },
              },
              required: ['x', 'y', 'arg'],
            },
          },
        },
        required: ['matchedExerciseHint', 'methodTitleAr', 'steps', 'finalResultMarkdown'],
      },
    },
  },
  required: ['solutions'],
};

/**
 * Mode A: Extract textbook units, problem sets, exercises, and grounded source chunks
 * from rendered page images using Gemini Multimodal Vision-OCR.
 */
export async function extractTextbookPagesWithVision(params: {
  pages: VisionPageInput[];
  textbookTitle: string;
  domainProfile?: DomainProfile;
}): Promise<TextbookVisionExtractionResult> {
  if (!isGeminiConfigured()) {
    throw new AiClientError({
      code: 'AI_KEY_MISSING',
      status: 503,
      provider: null,
      message: 'لا يوجد مفتاح مزوّد ذكاء اصطناعي مضبوط على الخادم (GROQ_API_KEY أو GEMINI_API_KEY).',
      detail: 'Neither GROQ_API_KEY nor GEMINI_API_KEY is configured.',
    });
  }
  if (!params.pages.length) {
    return { units: [], problemSets: [], exercises: [], sourceChunks: [], modelUsed: VISION_OCR_MODEL };
  }

  const ai = resolveAiProviderOrNull() === 'groq' ? (undefined as any) : getGeminiClient();
  const pageLabels = params.pages.map((p) => p.pageNumber).join(', ');

  const systemInstruction = `أنت مهندس مناهج ومدقق OCR بصري فائق الدقة لمنصة مِعيار (المناهج العراقية وغيرها).
قواعد حرجة:
1. اقرأ الرموز الرياضية من الصورة بصرياً بدقة تامة — لا تخلط بين الوحدة التخيلية (i) والرقم (1)، ولا تحذف الإشارات السالبة أو الأسس أو الجذور أو الكسور (مثال: حافظ على 27i كما هي تماماً).
2. اكتب كل صيغة رياضية أو كيميائية بصيغة LaTeX سليمة داخل $...$ للنص المضمن أو $$...$$ للمعادلات المستقلة.
3. إذا ظهر تنبيه "للاطلاع فقط" أو "إثرائي" على فصل أو درس أو نشاط، اضبط isEnrichmentOnly = true وضع blockType = "enrichment".
4. استخرج كل تمرين/سؤال منفرداً مع رقم التمرين (number) والفرع (subPart مثل a, b, أ, ب) والنص الدقيق والصفحة.
5. استخرج مقاطع sourceChunks نظيفة ومقسّمة منطقياً (تعريف، مبرهنة، مثال، شرح، تمرين، ملاحظة) لاسترجاعها لاحقاً في المعلم الذكي دون هلوسة.
6. أعد البيانات حصراً بصيغة JSON المطابقة للـ schema.`;

  const parts: any[] = [];
  for (const page of params.pages) {
    parts.push({
      text: `--- صفحة الكتاب رقم ${page.pageNumber} (الكتاب: ${params.textbookTitle} | النمط: ${params.domainProfile || 'stem_math'}) ---`,
    });
    parts.push({
      inlineData: {
        mimeType: page.mimeType,
        data: stripDataUrlPrefix(page.dataBase64),
      },
    });
  }
  parts.push({
    text: `حلل الصفحات [${pageLabels}] بصرياً واستخرج: units و problemSets و exercises و sourceChunks بدقة عالية مع المحافظة على جميع الرموز الرياضية العربية والإنكليزية.`,
  });

  const { response, modelUsed } = await generateContentWithFallback(
    ai,
    () => ({
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: TEXTBOOK_EXTRACTION_SCHEMA,
      },
    }),
    {
      timeoutMs: 75000,
      contextLabel: 'VisionOCR:textbook',
    }
  );

  const parsed = parseJsonSafe<Partial<TextbookVisionExtractionResult>>(response.text, {});

  return {
    units: Array.isArray(parsed.units) ? parsed.units : [],
    problemSets: Array.isArray(parsed.problemSets) ? parsed.problemSets : [],
    exercises: Array.isArray(parsed.exercises) ? parsed.exercises : [],
    sourceChunks: Array.isArray(parsed.sourceChunks) ? parsed.sourceChunks : [],
    modelUsed,
  };
}

/**
 * Mode B: Split uploaded solution manual PDF pages / teacher note images
 * into structured step-by-step solutions with SymPy verification expressions.
 */
export async function extractSolutionsPagesWithVision(params: {
  pages: VisionPageInput[];
  textbookTitle: string;
  unitTitle?: string | null;
  domainProfile?: DomainProfile;
}): Promise<SolutionsVisionExtractionResult> {
  if (!isGeminiConfigured()) {
    throw new AiClientError({
      code: 'AI_KEY_MISSING',
      status: 503,
      provider: null,
      message: 'لا يوجد مفتاح مزوّد ذكاء اصطناعي مضبوط على الخادم (GROQ_API_KEY أو GEMINI_API_KEY).',
      detail: 'Neither GROQ_API_KEY nor GEMINI_API_KEY is configured.',
    });
  }
  if (!params.pages.length) {
    return { solutions: [], modelUsed: VISION_OCR_MODEL };
  }

  const ai = resolveAiProviderOrNull() === 'groq' ? (undefined as any) : getGeminiClient();
  const pageLabels = params.pages.map((p) => p.pageNumber).join(', ');

  const systemInstruction = `أنت خبير رياضيات وعلوم ومدقق حلول نموذجية لمنصة مِعيار.
مهمتك: قراءة صور صفحات الحلول/الملازم/الأجوبة النموذجية الوزارية بصرياً وتفكيك كل حل إلى خطوات تعليمية منظمة.
قواعد حرجة:
1. لا تفترض أو تختصر الرموز — دقّق الوحدة التخيلية i، الإشارات السالبة، الجذور، والأرباع في الصيغة القطبية وديموافر.
2. لكل حل، اذكر matchedExerciseHint (مثل: "تمارين (1-1) ص26 س3 فرع a")، و matchedPageNumber و matchedNumber و matchedSubPart إن ظهرت.
3. قسّم الحل إلى steps متسلسلة واضحة مع titleAr و contentMarkdown و mathLatex و whyAr (شرح تربوي مختصر لسبب القيام بهذه الخطوة).
4. عندما تتضمن الخطوة معادلة أو مساواة جبرية قابلة للتحقق الرمزي، اكتبها بصيغة ASCII نظيفة داخل sympyExpr (مثال: (1+i)^2 = 2*i، أو استخدام sqrt(...) و pi و cos(...)) — اتركها فارغة للخطوات النصية فقط.
5. للمعادلات التربيعية/المركّبة/الجذور أضف rootsChecks (المعادلة والجذور الناتجة) وللصيغة القطبية أضف polarChecks (x, y, arg بالراديان) ليفحصها محرك SymPy.
6. أضف commonMistakeAr إن وُجد خطأ شائع مهم ينتبه إليه الطالب.`;

  const parts: any[] = [];
  for (const page of params.pages) {
    parts.push({
      text: `--- صفحة ملف الحلول رقم ${page.pageNumber} (الكتاب: ${params.textbookTitle}${params.unitTitle ? ` | الفصل: ${params.unitTitle}` : ''} | النمط: ${params.domainProfile || 'stem_math'}) ---`,
    });
    parts.push({
      inlineData: {
        mimeType: page.mimeType,
        data: stripDataUrlPrefix(page.dataBase64),
      },
    });
  }
  parts.push({
    text: `فكّك جميع الحلول الموجودة في الصفحات [${pageLabels}] بدقة تامة إلى JSON مطابق للـ schema.`,
  });

  const { response, modelUsed } = await generateContentWithFallback(
    ai,
    () => ({
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: SOLUTIONS_EXTRACTION_SCHEMA,
      },
    }),
    {
      timeoutMs: 75000,
      contextLabel: 'VisionOCR:solutions',
    }
  );

  const parsed = parseJsonSafe<Partial<SolutionsVisionExtractionResult>>(response.text, {});
  return {
    solutions: Array.isArray(parsed.solutions) ? parsed.solutions : [],
    modelUsed,
  };
}

/* ── Deterministic Auto-Matcher against existing textbook exercises ── */

export interface ExistingExerciseCandidate {
  id: string;
  unit_id: string;
  problem_set_id: string;
  exercise_code?: string | null;
  sub_part?: string | null;
  source_page_number?: number | null;
  title?: string | null;
  statement: string;
  normalized_signature?: string | null;
}

function normalizeCodeToken(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/^(?:سؤال|س|q|ex|exercise)\s*/i, '')
    .replace(/[\s()[\]-]/g, '');
}

export function matchSolutionToExercise(
  sol: ExtractedSolutionItem,
  candidates: ExistingExerciseCandidate[]
): { exercise: ExistingExerciseCandidate | null; confidence: number; reason: string } {
  if (!candidates.length) {
    return { exercise: null, confidence: 0, reason: 'لا توجد تمارين مسجلة في الكتاب بعد.' };
  }

  const solNum = normalizeCodeToken(sol.matchedNumber);
  const solSub = normalizeCodeToken(sol.matchedSubPart);
  const solPage = sol.matchedPageNumber ?? null;
  const hintSig = extractMathSignature(sol.matchedExerciseHint || '').signature;
  const hintNorm = normalizeArabicQuestion(sol.matchedExerciseHint || '');

  let best: ExistingExerciseCandidate | null = null;
  let bestScore = 0;
  let bestReason = '';

  for (const cand of candidates) {
    let score = 0;
    const reasons: string[] = [];

    const candCode = normalizeCodeToken(cand.exercise_code);
    const candSub = normalizeCodeToken(cand.sub_part);

    // Page match
    if (solPage && cand.source_page_number && solPage === cand.source_page_number) {
      score += 0.35;
      reasons.push('تطابق الصفحة');
    }

    // Number + subpart match
    if (solNum && candCode) {
      const combinedSol = `${solNum}${solSub}`;
      if (candCode === combinedSol && combinedSol.length > 0) {
        score += 0.5;
        reasons.push('تطابق رقم التمرين والفرع');
      } else if (candCode === solNum && (!solSub || !candSub || solSub === candSub)) {
        score += 0.4;
        reasons.push('تطابق رقم التمرين');
      } else if (candCode.startsWith(solNum) && solSub && candCode.includes(solSub)) {
        score += 0.42;
        reasons.push('تطابق جزئي للفرع');
      }
    }

    // Math signature match (strict safety against e.g. +4 vs -4)
    if (hintSig) {
      const candSig = cand.normalized_signature || extractMathSignature(cand.statement).signature;
      if (candSig && candSig === hintSig) {
        score += 0.55;
        reasons.push('تطابق التوقيع الرياضي');
      }
    }

    // Arabic title overlap
    if (hintNorm && cand.title) {
      const titleNorm = normalizeArabicQuestion(cand.title);
      if (titleNorm && (hintNorm.includes(titleNorm) || titleNorm.includes(hintNorm))) {
        score += 0.2;
        reasons.push('تشابه العنوان');
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
      bestReason = reasons.join(' + ');
    }
  }

  if (best && bestScore >= 0.45) {
    return {
      exercise: best,
      confidence: Math.min(1, Number(bestScore.toFixed(2))),
      reason: bestReason || 'مطابقة تلقائية',
    };
  }

  return {
    exercise: null,
    confidence: Number(bestScore.toFixed(2)),
    reason: 'لم يتم العثور على تمرين مطابق — سيتم إنشاؤه كمسودة في بنك الأسئلة الوزارية والإثرائية.',
  };
}

/**
 * Generates a 768-dimension embedding via Gemini Embedding API (`gemini-embedding-2`)
 * for storing approved `source_chunks.embedding` in Supabase pgvector.
 */
export async function generateChunkEmbedding768(text: string): Promise<number[]> {
  let ai;
  try {
    ai = getSharedGeminiClient();
  } catch {
    throw new AiClientError({
      code: 'AI_KEY_MISSING',
      status: 503,
      provider: 'gemini',
      message: 'توليد التضمينات (Embeddings) يتطلب ضبط مفتاح GEMINI_API_KEY على الخادم.',
      detail: 'Gemini embeddings require GEMINI_API_KEY; Groq chat/completions does not provide embeddings.',
    });
  }
  const clean = String(text || '').trim().slice(0, 8000);
  if (!clean) {
    throw new Error('النص فارغ ولا يمكن توليد تضمين (embedding) له.');
  }

  const result = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: clean,
    config: {
      outputDimensionality: EMBEDDING_DIMENSIONS,
    },
  });

  const values =
    (result as any)?.embeddings?.[0]?.values ||
    (result as any)?.embedding?.values ||
    [];

  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('تعذر توليد متجه التضمين من خدمة Gemini Embedding.');
  }

  // Ensure exact 768-dim vector length for pgvector(768) column compatibility
  if (values.length === EMBEDDING_DIMENSIONS) {
    return values.map((v) => Number(v));
  }
  if (values.length > EMBEDDING_DIMENSIONS) {
    return values.slice(0, EMBEDDING_DIMENSIONS).map((v) => Number(v));
  }
  const padded = values.map((v) => Number(v));
  while (padded.length < EMBEDDING_DIMENSIONS) padded.push(0);
  return padded;
}
