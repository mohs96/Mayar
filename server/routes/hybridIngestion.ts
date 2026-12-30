import express from 'express';
import { Type } from '@google/genai';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import {
  classifyGeminiError,
  GeminiAutoDiscoveryError,
  generateContentWithAutoDiscovery,
  sanitizeGeminiErrorMessage,
} from '../lib/geminiClient';
import {
  AiClientError,
  getActiveKeyInfo,
  getHttpStatusForAiErrorCode,
  hasConfiguredVisionSupport,
  probeAiHealth,
  sanitizeAiErrorMessage,
} from '../services/aiClient';
import {
  base64ToDocumentBuffer,
  createScannedPdfError,
  DocumentExtractionError,
  extractDocumentText,
  isDocxMimeOrName,
  isLegacyDocMimeOrName,
  isMeaningfulText,
  isPdfMimeOrName,
  normalizeExtractedText,
} from '../lib/documentTextExtractor';
import {
  getActiveRulesPromptBlock,
  incrementActiveRuleHits,
  INTERNAL_MEMORY_TITLE,
  isSystemMemoryRow,
  recordAdminEditDiff,
} from '../lib/learningMemory';
import { recordPlatformIncident } from '../lib/errorTelemetry';
import type {
  DocumentTextPagePayload,
  HybridReviewItemUnit,
  HybridReviewResponse,
  PdfPageImagePayload,
  QuizletExerciseItem,
  QuizletFlashcardItem,
  QuizletSolutionRecord,
  QuizletSolutionStep,
  SmartBatchIngestRequest,
  SmartBatchIngestResponse,
  SmartDifficulty,
  SmartFileType,
  SmartIngestCounts,
  SmartPreviewItem,
  SmartPurposeTrack,
  SmartQuestionOrigin,
  SmartSaveStatus,
} from '../../shared/smartCurriculumTypes';

export const hybridIngestionRouter = express.Router();

const MAX_BATCH_PAGES = 4;
const MAX_BATCH_BASE64_BYTES = Math.floor(6 * 1024 * 1024);

hybridIngestionRouter.use(authenticatePlatformUser);
hybridIngestionRouter.use(requirePlatformRoles(['admin', 'teacher']));

function sanitizeTelegramUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!/(^|\.)t\.me$|(^|\.)telegram\.me$|(^|\.)telegram\.org$/i.test(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function estimateBase64Bytes(base64Data: string): number {
  const clean = base64Data.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function stripDataUrlPrefix(base64Data: string): string {
  return String(base64Data || '')
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/\s+/g, '');
}

function normalizeTextKey(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Arabic diacritics & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();
}

function normalizeDifficulty(raw?: string | null): SmartDifficulty {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'easy' || v === 'medium' || v === 'hard' || v === 'very_hard') return v;
  return 'medium';
}

function difficultyToLevel(d: SmartDifficulty): number {
  if (d === 'easy') return 1;
  if (d === 'medium') return 2;
  if (d === 'hard') return 3;
  return 4;
}

function normalizeTrack(raw?: string | null): SmartPurposeTrack {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'explanation' || v === 'homework' || v === 'exam') return v;
  return 'homework';
}

function normalizeOrigin(raw?: string | null, isMinisterialFlag?: boolean): SmartQuestionOrigin {
  if (isMinisterialFlag) return 'ministerial';
  return String(raw || '').toLowerCase().trim() === 'ministerial' ? 'ministerial' : 'textbook';
}

function normalizeFileType(raw?: string | null, hint?: string): SmartFileType {
  if (hint === 'textbook' || hint === 'ministerial') return hint;
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'textbook' || v === 'ministerial' || v === 'mixed') return v;
  return 'mixed';
}

function normalizeBlockType(raw?: string | null): string {
  const allowed = new Set([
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
  ]);
  const v = String(raw || '').toLowerCase().trim();
  return allowed.has(v) ? v : 'explanation';
}

function normalizeSaveStatus(raw?: string | null): SmartSaveStatus {
  return String(raw || '').toLowerCase() === 'published' ? 'published' : 'draft';
}

function parseTrackFromTags(tags: string[] | null | undefined, isMinisterial: boolean): SmartPurposeTrack {
  const list = Array.isArray(tags) ? tags : [];
  for (const t of list) {
    if (t === 'track:explanation') return 'explanation';
    if (t === 'track:exam') return 'exam';
    if (t === 'track:homework') return 'homework';
  }
  if (isMinisterial) return 'exam';
  return 'homework';
}

function parseOriginFromTags(tags: string[] | null | undefined, isMinisterial: boolean): SmartQuestionOrigin {
  if (isMinisterial) return 'ministerial';
  const list = Array.isArray(tags) ? tags : [];
  if (list.includes('origin:ministerial')) return 'ministerial';
  return 'textbook';
}

function parseLevelFromTags(tags: string[] | null | undefined, difficulty: SmartDifficulty): number {
  const list = Array.isArray(tags) ? tags : [];
  for (const t of list) {
    const m = /^level:([1-4])$/.exec(String(t));
    if (m) return Number(m[1]);
  }
  return difficultyToLevel(difficulty);
}

function buildSmartExtractionSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      detected_file_type: {
        type: Type.STRING,
        description: 'Classify page content as "textbook", "ministerial", or "mixed".',
      },
      chapters_and_lessons: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            chapter_title: { type: Type.STRING },
            chapter_code: { type: Type.STRING },
            lesson_title: { type: Type.STRING },
            lesson_code: { type: Type.STRING },
            summary: { type: Type.STRING },
            page_number: { type: Type.INTEGER },
          },
          required: ['chapter_title', 'lesson_title', 'page_number'],
        },
      },
      explanation_blocks: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            chapter_title: { type: Type.STRING },
            lesson_title: { type: Type.STRING },
            block_type: {
              type: Type.STRING,
              description:
                'One of: explanation, definition, theorem, note, enrichment, table, formula',
            },
            title: { type: Type.STRING },
            content_markdown: {
              type: Type.STRING,
              description: 'Clean RTL Arabic Markdown with accurate LaTeX ($...$ / $$...$$).',
            },
            page_number: { type: Type.INTEGER },
          },
          required: ['lesson_title', 'block_type', 'title', 'content_markdown', 'page_number'],
        },
      },
      questions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            chapter_title: { type: Type.STRING },
            lesson_title: { type: Type.STRING },
            exercise_code: { type: Type.STRING },
            sub_part: { type: Type.STRING },
            title: { type: Type.STRING },
            statement: {
              type: Type.STRING,
              description: 'Full question statement in Arabic Markdown + LaTeX.',
            },
            origin: {
              type: Type.STRING,
              description: '"textbook" or "ministerial".',
            },
            purpose_track: {
              type: Type.STRING,
              description:
                '"explanation" (solved textbook examples or progressive teaching questions), "homework" (unsolved/practice exercises for students), or "exam" (ministerial/test/challenge questions).',
            },
            difficulty: {
              type: Type.STRING,
              description: '"easy", "medium", "hard", or "very_hard".',
            },
            progression_rank: {
              type: Type.INTEGER,
              description: '1=introductory concept, 2=standard practice, 3=advanced/multi-step, 4=ministerial/challenge.',
            },
            marks: { type: Type.NUMBER },
            source_label: { type: Type.STRING },
            source_year: { type: Type.INTEGER },
            source_round: { type: Type.STRING },
            page_number: { type: Type.INTEGER },
            solution: {
              type: Type.OBJECT,
              properties: {
                is_printed_in_source: { type: Type.BOOLEAN },
                method_title: { type: Type.STRING },
                steps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      step_number: { type: Type.INTEGER },
                      title: { type: Type.STRING },
                      body: { type: Type.STRING },
                      math_latex: { type: Type.STRING },
                      why_explanation: { type: Type.STRING },
                      step_type: { type: Type.STRING },
                    },
                    required: ['step_number', 'title', 'body'],
                  },
                },
                final_answer: { type: Type.STRING },
                common_mistake: { type: Type.STRING },
              },
              required: ['is_printed_in_source', 'method_title', 'steps'],
            },
          },
          required: [
            'lesson_title',
            'statement',
            'origin',
            'purpose_track',
            'difficulty',
            'progression_rank',
            'page_number',
          ],
        },
      },
      topic_common_mistakes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            chapter_title: { type: Type.STRING },
            lesson_title: { type: Type.STRING },
            title: { type: Type.STRING },
            mistake: { type: Type.STRING },
            how_to_avoid: { type: Type.STRING },
            example_latex: { type: Type.STRING },
            page_number: { type: Type.INTEGER },
          },
          required: ['lesson_title', 'title', 'mistake', 'page_number'],
        },
      },
      quizlet_flashcards: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            chapter_title: { type: Type.STRING },
            lesson_title: { type: Type.STRING },
            front_prompt: { type: Type.STRING },
            back_content: { type: Type.STRING },
            back_latex: { type: Type.STRING },
            example: { type: Type.STRING },
            page_number: { type: Type.INTEGER },
          },
          required: ['lesson_title', 'front_prompt', 'back_content', 'page_number'],
        },
      },
    },
    required: [
      'detected_file_type',
      'chapters_and_lessons',
      'explanation_blocks',
      'questions',
      'topic_common_mistakes',
      'quizlet_flashcards',
    ],
  };
}

function buildSmartExtractionPrompt(params: {
  textbookTitle: string;
  targetChapterTitle: string | null;
  fileHint: string;
  pageNumbers: number[];
  existingUnitsSummary: string;
  learnedRulesBlock?: string;
}): string {
  return `أنت خبير مناهج عراقية ومهندس استخراج بصري دقيق جداً لمنصة «مِعيار» التعليمية.
المادة/الكتاب: ${params.textbookTitle}
${params.targetChapterTitle ? `الفصل المحدد يدوياً: ${params.targetChapterTitle}` : 'وضع الفصل: توزيع تلقائي ذكي (AI) على الفصول والمواضيع المناسبة.'}
تلميح نوع الملف: ${params.fileHint === 'auto' ? 'اكتشف تلقائياً (كتاب منهجي / أسئلة وزارية / مختلط)' : params.fileHint}
أرقام الصفحات المرسلة بالترتيب: ${params.pageNumbers.join(', ')}

الهيكل الحالي المسجّل في قاعدة البيانات لهذا الكتاب (استخدم نفس الأسماء قدر الإمكان لمنع التكرار):
${params.existingUnitsSummary || 'لا توجد فصول أو دروس مسجلة بعد.'}

المطلوب استخراجه بدقة 100% من صور الصفحات بصيغة JSON مطابقة للمخطط فقط:
1) detected_file_type: صنّف الصفحات إلى "textbook" أو "ministerial" أو "mixed".
2) chapters_and_lessons: حدد الفصول والدروس الظاهرة في الصفحات مع page_number مطابق لرقم الصفحة الحقيقي.
3) explanation_blocks: استخرج الشروحات، التعاريف، المبرهنات، القوانين، الملاحظات، والإثرائيات بصيغة Arabic Markdown + LaTeX دقيق ($...$ للمعادلات السطرية و $$...$$ للمعادلات المستقلة).
4) questions: استخرج كل مثال محلول أو تمرين أو سؤال وزاري مع:
   - origin: "ministerial" إذا ورد فيه سنة/دور وزاري أو «وزاري» أو «تمهيدي» أو «تطبيقي/أحيائي»، وإلا "textbook".
   - purpose_track:
     * "explanation": الأمثلة المحلولة والأسئلة التعليمية المتدرّجة.
     * "homework": تمارين الكتاب والتدريبات غير المحلولة أو للتمرن المنزلي.
     * "exam": الأسئلة الوزارية، الاختبارات، والتحديات.
   - difficulty: "easy" | "medium" | "hard" | "very_hard".
   - progression_rank: من 1 (تأسيسي بسيط) إلى 4 (وزاري/تحدي).
   - solution: إذا كان الحل مطبوعاً في الصفحة فاستخرجه حرفياً مع is_printed_in_source=true. وإذا كان السؤال غير محلول فأنشئ حلاً نموذجياً خطوة بخطوة واضحاً بالرياضيات الدقيقة مع is_printed_in_source=false و why_explanation لكل خطوة + final_answer + common_mistake.
5) topic_common_mistakes: استخرج الأخطاء الشائعة التي يقع فيها الطلاب في هذا الموضوع وكيفية تجنبها مع مثال LaTeX إن وجد.
6) quizlet_flashcards: أنشئ بطاقات مراجعة مركّزة (سؤال/مصطلح/قانون في الوجه الأمامي، وجواب واضح مع LaTeX ومثال في الوجه الخلفي).

ملاحظات صارمة:
- استخدم الأرقام الإنجليزية داخل معادلات LaTeX (مثل $x^2 + 3x - 4 = 0$).
- لا تختلق محتوى غير موجود إلا الحل النموذجي الواضح للتمارين غير المحلولة (وضع is_printed_in_source=false).
- حافظ على تطابق أسماء الفصول والدروس مع الهيكل الحالي متى كان نفس الموضوع.
- ارجع JSON صالحاً فقط.${params.learnedRulesBlock ? `\n\n${params.learnedRulesBlock}` : ''}`;
}

function buildErrorResponse(
  res: express.Response,
  err: any,
  fallbackMessage: string,
  route = 'hybrid-ingestion',
  pageNumbers: number[] = []
) {
  if (err instanceof DocumentExtractionError) {
    return res.status(err.status).json({
      ...err.toJSONPayload(),
      ...(pageNumbers.length > 0 ? { pageNumbers } : {}),
    });
  }
  if (err instanceof AiClientError) {
    if (err.retryAfter) res.setHeader('Retry-After', err.retryAfter);
    return res.status(err.status).json({
      ...err.toJSONPayload(),
      ...(pageNumbers.length > 0 ? { pageNumbers } : {}),
    });
  }
  if (err instanceof GeminiAutoDiscoveryError) {
    return res.status(err.status).json({
      ...err.toJSONPayload(),
      ...(pageNumbers.length > 0 ? { pageNumbers } : {}),
    });
  }
  const message = sanitizeGeminiErrorMessage(err?.message || err) || fallbackMessage;
  const isParseErr =
    /json/i.test(message) && /(parse|empty|structured)/i.test(message);
  const code = String(
    err?.code || (isParseErr ? 'GEMINI_JSON_PARSE_ERROR' : 'HYBRID_INGEST_ERROR')
  );
  recordPlatformIncident({
    code,
    route,
    status: 500,
    message: fallbackMessage,
    detail: message,
  });
  return res.status(isParseErr ? 502 : 500).json({
    ok: false,
    code,
    error: isParseErr
      ? 'أعاد Gemini استجابة غير مطابقة لصيغة JSON المطلوبة. أعد محاولة هذه الدفعة.'
      : fallbackMessage,
    detail: message,
    attemptedModels: Array.isArray(err?.attemptedModels) ? err.attemptedModels : [],
    ...(pageNumbers.length > 0 ? { pageNumbers } : {}),
  });
}

function parseJsonSafely(text: string): any {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Gemini returned empty JSON response.');
  try {
    return JSON.parse(raw);
  } catch {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(raw.slice(start, end + 1));
    }
    throw new Error('Could not parse structured JSON from Gemini output.');
  }
}

async function resolveOrCreateProblemSet(
  supabase: any,
  cache: Map<string, string>,
  params: {
    unitId: string;
    textbookId: string;
    setType: 'examples' | 'exercises' | 'ministerial' | 'quiz';
    title: string;
    status: SmartSaveStatus;
    orderIndex: number;
  }
): Promise<string> {
  const key = `${params.unitId}:${params.setType}`;
  if (cache.has(key)) return cache.get(key)!;

  const { data: existing } = await supabase
    .from('problem_sets')
    .select('id')
    .eq('unit_id', params.unitId)
    .eq('set_type', params.setType)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    cache.set(key, existing.id);
    return existing.id;
  }

  // NEVER pass custom string `id` on INSERT — let Postgres generate UUID
  const { data: created, error } = await supabase
    .from('problem_sets')
    .insert({
      unit_id: params.unitId,
      textbook_id: params.textbookId,
      title: params.title,
      set_type: params.setType,
      description: params.title,
      order_index: params.orderIndex,
      status: params.status,
    })
    .select('id')
    .single();

  if (error || !created?.id) {
    throw new Error(`فشل إنشاء مجموعة الأسئلة (${params.setType}): ${error?.message || 'unknown'}`);
  }

  cache.set(key, created.id);
  return created.id;
}

function getProblemSetMeta(track: SmartPurposeTrack, origin: SmartQuestionOrigin) {
  if (origin === 'ministerial') {
    return { setType: 'ministerial' as const, title: 'الأسئلة الوزارية', orderIndex: 4 };
  }
  if (track === 'explanation') {
    return { setType: 'examples' as const, title: 'الشرح المتدرّج والأمثلة المحلولة', orderIndex: 1 };
  }
  if (track === 'exam') {
    return { setType: 'quiz' as const, title: 'بنك الاختبارات والأسئلة التنافسية', orderIndex: 3 };
  }
  return { setType: 'exercises' as const, title: 'واجبات وتدريبات الدرس', orderIndex: 2 };
}

function collectDescendantUnitIds(units: any[], rootChapterId: string): Set<string> {
  const result = new Set<string>([rootChapterId]);
  let added = true;
  while (added) {
    added = false;
    for (const u of units) {
      if (u.parent_unit_id && result.has(u.parent_unit_id) && !result.has(u.id)) {
        result.add(u.id);
        added = true;
      }
    }
  }
  return result;
}

/**
 * GET /api/admin/hybrid-ingestion/health
 */
hybridIngestionRouter.get('/health', async (_req, res) => {
  try {
    const health = await probeAiHealth();
    if (health.retryAfter) {
      res.setHeader('Retry-After', health.retryAfter);
    }
    const status = health.ok
      ? 200
      : getHttpStatusForAiErrorCode(health.code || health.errorCode);
    return res.status(status).json(health);
  } catch (err: any) {
    if (err instanceof AiClientError) {
      if (err.retryAfter) res.setHeader('Retry-After', err.retryAfter);
      const keyInfo = getActiveKeyInfo();
      return res.status(err.status).json({
        ok: false,
        provider: err.provider ?? keyInfo.provider,
        model: null,
        activeModel: null,
        availableModels: [],
        keyConfigured: keyInfo.keyConfigured,
        keySource: keyInfo.keySource,
        code: err.code,
        errorCode: err.code,
        error: err.message,
        detail: err.detail,
        attemptedModels: err.attemptedModels,
        checkedAt: new Date().toISOString(),
      });
    }
    const classified = classifyGeminiError(err);
    const keyInfo = getActiveKeyInfo();
    const status = getHttpStatusForAiErrorCode(classified.code);
    return res.status(status).json({
      ok: false,
      provider: keyInfo.provider,
      model: null,
      activeModel: null,
      availableModels: [],
      keyConfigured: keyInfo.keyConfigured,
      keySource: keyInfo.keySource,
      code: classified.code,
      errorCode: classified.code,
      error: classified.message,
      detail: sanitizeAiErrorMessage(err?.message || err),
      attemptedModels: [],
      checkedAt: new Date().toISOString(),
    });
  }
});

/**
 * POST /api/admin/hybrid-ingestion/chapters
 */
hybridIngestionRouter.post('/chapters', async (req: PlatformAuthenticatedRequest, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات Supabase غير مهيأة على الخادم.',
    });
  }

  const textbookId = String(req.body?.textbookId || '').trim();
  const title = String(req.body?.title || '').trim();
  const unitCode = req.body?.unitCode ? String(req.body.unitCode).trim() : null;
  const summary = req.body?.summary ? String(req.body.summary).trim() : null;

  if (!textbookId || !title) {
    return res.status(400).json({
      code: 'INVALID_CHAPTER_INPUT',
      error: 'يرجى تحديد الكتاب وعنوان الفصل الجديد.',
    });
  }

  try {
    const { data: siblings } = await supabase
      .from('textbook_units')
      .select('order_index')
      .eq('textbook_id', textbookId)
      .is('parent_unit_id', null)
      .order('order_index', { ascending: false })
      .limit(1);

    const nextOrder = (Number(siblings?.[0]?.order_index) || 0) + 1;

    const { data: created, error } = await supabase
      .from('textbook_units')
      .insert({
        textbook_id: textbookId,
        parent_unit_id: null,
        unit_code: unitCode || `CH${nextOrder}`,
        unit_type: 'chapter',
        title,
        summary,
        order_index: nextOrder,
        status: 'published',
      })
      .select('*')
      .single();

    if (error || !created) {
      return res.status(500).json({
        code: 'SUPABASE_INSERT_FAILED',
        error: 'فشل إنشاء الفصل في قاعدة البيانات.',
        detail: error?.message,
      });
    }

    return res.status(201).json({ ok: true, chapter: created });
  } catch (err: any) {
    return buildErrorResponse(res, err, 'تعذر إنشاء الفصل الجديد.');
  }
});

/**
 * POST /api/admin/hybrid-ingestion/batch
 * Zero-storage batch extraction of 1-4 client-sliced PDF page images.
 */
hybridIngestionRouter.post('/batch', async (req: PlatformAuthenticatedRequest, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات Supabase غير مهيأة على الخادم.',
    });
  }

  const body = (req.body || {}) as SmartBatchIngestRequest;
  const textbookId = String(body.textbookId || '').trim();
  const chapterUnitId = String(body.chapterUnitId || 'auto').trim();
  const fileHint = body.fileHint === 'textbook' || body.fileHint === 'ministerial' ? body.fileHint : 'auto';
  const sourceFileName = String(body.sourceFileName || 'document.pdf').trim().slice(0, 180);
  const telegramUrl = sanitizeTelegramUrl(body.telegramUrl);
  const saveStatus = normalizeSaveStatus(body.saveStatus);
  const replaceExistingForPages = Boolean(body.replaceExistingForPages);
  const pages: PdfPageImagePayload[] = Array.isArray(body.pages) ? body.pages : [];
  const textPages: DocumentTextPagePayload[] = Array.isArray(body.textPages) ? body.textPages : [];
  const documentBase64 = typeof body.documentBase64 === 'string' ? body.documentBase64.trim() : '';
  const documentMimeType = typeof body.documentMimeType === 'string' ? body.documentMimeType.trim().toLowerCase() : '';

  if (!textbookId) {
    return res.status(400).json({ code: 'MISSING_TEXTBOOK', error: 'يرجى اختيار الكتاب الدراسي أولاً.' });
  }

  const hasTextPages = textPages.length > 0;
  const hasDocumentBase64 = documentBase64.length > 0;
  const hasImagePages = pages.length > 0;

  if (!hasTextPages && !hasDocumentBase64 && !hasImagePages) {
    return res.status(400).json({
      code: 'INVALID_BATCH_PAGES',
      error: 'يرجى إرفاق ملف PDF أو Word (.docx) أو نصوص الصفحات للتحليل.',
    });
  }

  if (hasImagePages && !hasTextPages && !hasDocumentBase64 && pages.length > MAX_BATCH_PAGES) {
    return res.status(400).json({
      code: 'INVALID_BATCH_PAGES',
      error: `يجب أن تحتوي الدفعة على 1 إلى ${MAX_BATCH_PAGES} صفحات فقط.`,
    });
  }

  if (hasTextPages && textPages.length > 10) {
    return res.status(400).json({
      code: 'INVALID_BATCH_PAGES',
      error: 'يجب أن تحتوي دفعة النصوص على 10 صفحات كحد أقصى.',
    });
  }

  let extractedDocumentPages: DocumentTextPagePayload[] = [];
  let pageNumbers: number[] = [];

  try {
    if (hasDocumentBase64) {
      const docBuffer = base64ToDocumentBuffer(documentBase64, MAX_BATCH_BASE64_BYTES);
      const isDocLike =
        isLegacyDocMimeOrName(documentMimeType, sourceFileName) ||
        isDocxMimeOrName(documentMimeType, sourceFileName) ||
        isPdfMimeOrName(documentMimeType, sourceFileName);
      if (!isDocLike && !documentMimeType) {
        return res.status(400).json({
          code: 'AI_DOCUMENT_UNSUPPORTED_FORMAT',
          error: 'صيغة الملف غير مدعومة. الصيغ المدعومة هي PDF (.pdf) و Word (.docx) فقط.',
        });
      }
      const docResult = await extractDocumentText({
        buffer: docBuffer,
        mimeType: documentMimeType,
        filename: sourceFileName,
        maxBytes: MAX_BATCH_BASE64_BYTES,
      });
      if (docResult.isEmptyText) {
        if (docResult.format === 'pdf') {
          if (!hasConfiguredVisionSupport() || !hasImagePages) {
            throw createScannedPdfError();
          }
        } else {
          return res.status(422).json({
            ok: false,
            code: 'AI_DOCUMENT_INVALID',
            error: 'مستند Word (.docx) المرفق لا يحتوي على نص قابل للاستخراج.',
            detail: 'DOCX contained no meaningful extractable text.',
          });
        }
      } else {
        extractedDocumentPages =
          docResult.pages.length > 0
            ? docResult.pages
            : [{ pageNumber: 1, text: docResult.text }];
        pageNumbers = extractedDocumentPages.map((p) => p.pageNumber).sort((a, b) => a - b);
      }
    } else if (hasTextPages) {
      for (const tp of textPages) {
        const pNum = Number(tp?.pageNumber);
        if (!Number.isInteger(pNum) || pNum < 1) {
          return res.status(400).json({
            code: 'INVALID_PAGE_PAYLOAD',
            error: 'رقم إحدى الصفحات النصية غير صالح.',
          });
        }
        const cleaned = normalizeExtractedText(String(tp?.text || ''), 24_000);
        if (cleaned) {
          extractedDocumentPages.push({ pageNumber: pNum, text: cleaned });
        }
      }
      const combinedLen = extractedDocumentPages.map((p) => p.text).join(' ');
      if (!isMeaningfulText(combinedLen)) {
        if (!hasConfiguredVisionSupport() || !hasImagePages) {
          throw createScannedPdfError();
        }
      } else {
        pageNumbers = extractedDocumentPages.map((p) => p.pageNumber).sort((a, b) => a - b);
      }
    }

    if (extractedDocumentPages.length === 0 && hasImagePages) {
      let totalBytes = 0;
      for (const p of pages) {
        if (!p?.base64Data || !Number.isInteger(Number(p.pageNumber)) || Number(p.pageNumber) < 1) {
          return res.status(400).json({
            code: 'INVALID_PAGE_PAYLOAD',
            error: 'بيانات إحدى الصفحات غير صالحة.',
          });
        }
        totalBytes += estimateBase64Bytes(p.base64Data);
      }

      if (totalBytes > MAX_BATCH_BASE64_BYTES) {
        return res.status(413).json({
          ok: false,
          code: 'BATCH_PAYLOAD_TOO_LARGE',
          error: 'حجم صور هذه الدفعة يتجاوز الحد الآمن (6 MB). قلّل عدد الصفحات في الدفعة إلى 1 صفحة ثم أعد المحاولة.',
          detail: `Payload bytes: ${totalBytes}, limit: ${MAX_BATCH_BASE64_BYTES}`,
          attemptedModels: [],
          pageNumbers: pages.map((p) => Number(p.pageNumber)).filter((n) => Number.isFinite(n)),
        });
      }

      if (!hasConfiguredVisionSupport()) {
        throw createScannedPdfError();
      }
      pageNumbers = pages.map((p) => Number(p.pageNumber)).sort((a, b) => a - b);
    }
  } catch (preErr: any) {
    return buildErrorResponse(
      res,
      preErr,
      'تعذر قراءة الملف أو استخراج النص منه.',
      'hybrid-ingestion/batch.extract',
      pageNumbers
    );
  }

  try {
    // 1. Load textbook and existing units tree
    const [{ data: textbook, error: tbErr }, { data: existingUnitsRaw, error: unitsErr }] =
      await Promise.all([
        supabase.from('textbooks').select('id, title').eq('id', textbookId).maybeSingle(),
        supabase
          .from('textbook_units')
          .select('*')
          .eq('textbook_id', textbookId)
          .order('order_index', { ascending: true }),
      ]);

    if (tbErr || !textbook) {
      return res.status(404).json({
        ok: false,
        code: 'TEXTBOOK_NOT_FOUND',
        error: 'الكتاب الدراسي المحدد غير موجود في قاعدة البيانات.',
        detail: tbErr?.message,
        attemptedModels: [],
        pageNumbers,
      });
    }
    if (unitsErr) {
      return res.status(500).json({
        ok: false,
        code: 'UNITS_FETCH_FAILED',
        error: 'تعذر قراءة هيكل فصول الكتاب.',
        detail: unitsErr.message,
        attemptedModels: [],
        pageNumbers,
      });
    }

    const existingUnits: any[] = existingUnitsRaw || [];
    const targetChapter =
      chapterUnitId !== 'auto'
        ? existingUnits.find((u) => u.id === chapterUnitId) || null
        : null;

    if (chapterUnitId !== 'auto' && !targetChapter) {
      return res.status(404).json({
        ok: false,
        code: 'CHAPTER_NOT_FOUND',
        error: 'الفصل المحدد غير موجود ضمن هذا الكتاب.',
        attemptedModels: [],
        pageNumbers,
      });
    }

    // 2. Optional clean replacement of draft items for these pages
    if (replaceExistingForPages) {
      const scopedUnitIds = targetChapter
        ? Array.from(collectDescendantUnitIds(existingUnits, targetChapter.id))
        : null;

      let delChunks = supabase
        .from('source_chunks')
        .delete()
        .eq('textbook_id', textbookId)
        .eq('status', 'draft')
        .neq('title', INTERNAL_MEMORY_TITLE)
        .in('page_number', pageNumbers);
      if (scopedUnitIds?.length) delChunks = delChunks.in('unit_id', scopedUnitIds);
      await delChunks;

      let fetchEx = supabase
        .from('exercises')
        .select('id')
        .eq('textbook_id', textbookId)
        .eq('status', 'draft')
        .in('source_page_number', pageNumbers);
      if (scopedUnitIds?.length) fetchEx = fetchEx.in('unit_id', scopedUnitIds);
      const { data: draftExercises } = await fetchEx;
      const draftExIds = (draftExercises || []).map((e: any) => e.id);
      if (draftExIds.length > 0) {
        await supabase.from('exercise_solutions').delete().in('exercise_id', draftExIds);
        await supabase.from('study_flashcards').delete().in('exercise_id', draftExIds).eq('status', 'draft');
        await supabase.from('exercises').delete().in('id', draftExIds);
      }

      // Remove draft flashcards tagged with page:<n>
      const pageTags = pageNumbers.map((n) => `page:${n}`);
      let delCards = supabase
        .from('study_flashcards')
        .delete()
        .eq('textbook_id', textbookId)
        .eq('status', 'draft')
        .overlaps('tags', pageTags);
      if (scopedUnitIds?.length) delCards = delCards.in('unit_id', scopedUnitIds);
      await delCards;
    }

    // 3. Build existing hierarchy summary for Gemini
    const chapterRows = existingUnits.filter((u) => u.unit_type === 'chapter' || !u.parent_unit_id);
    const existingSummaryLines: string[] = [];
    for (const ch of chapterRows) {
      const kids = existingUnits.filter((u) => u.parent_unit_id === ch.id);
      existingSummaryLines.push(`- فصل: ${ch.title} (${ch.unit_code || ''})`);
      for (const k of kids) {
        existingSummaryLines.push(`  * درس: ${k.title}`);
      }
    }

    // 4. Call self-healing Gemini Vision extraction (inject active learned rules)
    const learnedExtractionRules = await getActiveRulesPromptBlock(textbookId, 'extraction');
    const promptText = buildSmartExtractionPrompt({
      textbookTitle: textbook.title,
      targetChapterTitle: targetChapter?.title || null,
      fileHint,
      pageNumbers,
      existingUnitsSummary: existingSummaryLines.slice(0, 60).join('\n'),
      learnedRulesBlock: learnedExtractionRules,
    });

    const contentParts: any[] = [{ text: promptText }];
    if (extractedDocumentPages.length > 0) {
      // Text-first path: route extracted PDF / DOCX text straight to Groq/LLM (never image_url)
      for (const tp of extractedDocumentPages) {
        contentParts.push({
          text: `[نص مستخرج — صفحة رقم ${Number(tp.pageNumber)} من "${sourceFileName}"]\n${tp.text}`,
        });
      }
    } else {
      for (const p of pages) {
        contentParts.push({
          text: `[صفحة رقم ${Number(p.pageNumber)}]`,
        });
        contentParts.push({
          inlineData: {
            mimeType: p.mimeType || 'image/jpeg',
            data: stripDataUrlPrefix(p.base64Data),
          },
        });
      }
    }

    const { response, modelUsed } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [{ role: 'user', parts: contentParts }],
        config: {
          temperature: 0.15,
          responseMimeType: 'application/json',
          responseSchema: buildSmartExtractionSchema(),
        },
      }),
      {
        contextLabel: 'HybridIngestionBatch',
        timeoutMs: 90000,
        stripThinking: true,
      }
    );

    const extracted = parseJsonSafely(String(response?.text || ''));
    const detectedFileType = normalizeFileType(extracted?.detected_file_type, fileHint);

    // 5. Tracking counters & lookup maps
    const counts: SmartIngestCounts = {
      chaptersCreated: 0,
      lessonsCreated: 0,
      explanationBlocks: 0,
      explanationQuestions: 0,
      homeworkQuestions: 0,
      examQuestions: 0,
      ministerialQuestions: 0,
      solutionsCreated: 0,
      commonMistakesExtracted: 0,
      flashcardsCreated: 0,
    };
    const previewItems: SmartPreviewItem[] = [];

    const unitByChapterKey = new Map<string, any>();
    const unitByLessonKey = new Map<string, any>(); // key = `${chapterId}::${normLesson}`
    const problemSetCache = new Map<string, string>();

    for (const u of existingUnits) {
      if (u.unit_type === 'chapter' || !u.parent_unit_id) {
        unitByChapterKey.set(normalizeTextKey(u.title), u);
      } else if (u.parent_unit_id) {
        unitByLessonKey.set(`${u.parent_unit_id}::${normalizeTextKey(u.title)}`, u);
      }
    }

    const ensureChapter = async (rawTitle?: string | null, rawCode?: string | null): Promise<any> => {
      if (targetChapter) return targetChapter;
      const cleanTitle = String(rawTitle || '').trim() || 'الفصل العام';
      const norm = normalizeTextKey(cleanTitle);
      if (unitByChapterKey.has(norm)) return unitByChapterKey.get(norm);

      // Fuzzy check
      for (const [k, row] of unitByChapterKey.entries()) {
        if (k && norm && (k.includes(norm) || norm.includes(k))) {
          return row;
        }
      }

      const nextOrder = unitByChapterKey.size + 1;
      const { data: created, error } = await supabase
        .from('textbook_units')
        .insert({
          textbook_id: textbookId,
          parent_unit_id: null,
          unit_code: rawCode ? String(rawCode).trim() : `CH${nextOrder}`,
          unit_type: 'chapter',
          title: cleanTitle,
          page_start: pageNumbers[0],
          page_end: pageNumbers[pageNumbers.length - 1],
          order_index: nextOrder,
          status: saveStatus,
        })
        .select('*')
        .single();

      if (error || !created) {
        throw new Error(`فشل إنشاء الفصل (${cleanTitle}): ${error?.message || 'unknown'}`);
      }
      unitByChapterKey.set(norm, created);
      counts.chaptersCreated += 1;
      return created;
    };

    const ensureLesson = async (
      chapterRow: any,
      rawLessonTitle?: string | null,
      rawLessonCode?: string | null,
      summary?: string | null,
      pageNum?: number
    ): Promise<any> => {
      const cleanTitle = String(rawLessonTitle || '').trim() || 'الدرس الرئيسي';
      const norm = normalizeTextKey(cleanTitle);
      const mapKey = `${chapterRow.id}::${norm}`;
      if (unitByLessonKey.has(mapKey)) return unitByLessonKey.get(mapKey);

      for (const [k, row] of unitByLessonKey.entries()) {
        if (k.startsWith(`${chapterRow.id}::`)) {
          const existingNorm = k.slice(chapterRow.id.length + 2);
          if (existingNorm && norm && (existingNorm.includes(norm) || norm.includes(existingNorm))) {
            return row;
          }
        }
      }

      let siblingCount = 0;
      for (const k of unitByLessonKey.keys()) {
        if (k.startsWith(`${chapterRow.id}::`)) siblingCount += 1;
      }

      const { data: created, error } = await supabase
        .from('textbook_units')
        .insert({
          textbook_id: textbookId,
          parent_unit_id: chapterRow.id,
          unit_code: rawLessonCode ? String(rawLessonCode).trim() : `L${siblingCount + 1}`,
          unit_type: 'lesson',
          title: cleanTitle,
          summary: summary ? String(summary).trim() : null,
          page_start: pageNum || pageNumbers[0],
          page_end: pageNum || pageNumbers[pageNumbers.length - 1],
          order_index: siblingCount + 1,
          status: saveStatus,
        })
        .select('*')
        .single();

      if (error || !created) {
        throw new Error(`فشل إنشاء الدرس (${cleanTitle}): ${error?.message || 'unknown'}`);
      }
      unitByLessonKey.set(mapKey, created);
      counts.lessonsCreated += 1;
      previewItems.push({
        id: created.id,
        kind: 'lesson',
        title: created.title,
        lessonLabel: chapterRow.title,
        pageNumber: pageNum || pageNumbers[0],
      });
      return created;
    };

    // 6. Seed discovered chapters & lessons
    const discoveredUnits = Array.isArray(extracted?.chapters_and_lessons)
      ? extracted.chapters_and_lessons
      : [];
    for (const entry of discoveredUnits) {
      const ch = await ensureChapter(entry?.chapter_title, entry?.chapter_code);
      await ensureLesson(
        ch,
        entry?.lesson_title,
        entry?.lesson_code,
        entry?.summary,
        Number(entry?.page_number) || pageNumbers[0]
      );
    }

    // 7. Insert explanation blocks -> source_chunks
    const explanationBlocks = Array.isArray(extracted?.explanation_blocks)
      ? extracted.explanation_blocks
      : [];
    for (const blk of explanationBlocks) {
      const content = String(blk?.content_markdown || '').trim();
      if (!content) continue;
      const ch = await ensureChapter(blk?.chapter_title);
      const lesson = await ensureLesson(ch, blk?.lesson_title, null, null, Number(blk?.page_number));
      const pageNum = Number(blk?.page_number) || pageNumbers[0];
      const blockType = normalizeBlockType(blk?.block_type);

      const { data: chunkRow, error } = await supabase
        .from('source_chunks')
        .insert({
          textbook_id: textbookId,
          unit_id: lesson.id,
          page_number: pageNum,
          block_type: blockType,
          title: blk?.title ? String(blk.title).trim() : lesson.title,
          content_markdown: content,
          verification_status: 'verified',
          status: saveStatus,
          created_by: req.platformUser?.uid || null,
          metadata: {
            source: 'hybrid_studio_zero_storage',
            fileType: detectedFileType,
            sourceFileName,
            chapterId: ch.id,
            chapterTitle: ch.title,
            lessonTitle: lesson.title,
            ...(telegramUrl ? { telegramUrl } : {}),
          },
        })
        .select('id')
        .single();

      if (error || !chunkRow) {
        throw new Error(`فشل حفظ كتلة الشرح: ${error?.message || 'unknown'}`);
      }
      counts.explanationBlocks += 1;
      previewItems.push({
        id: chunkRow.id,
        kind: 'chunk',
        title: blk?.title ? String(blk.title).trim() : 'شرح منهجي',
        lessonLabel: lesson.title,
        pageNumber: pageNum,
        subtitle: blockType,
      });
    }

    // 8. Insert questions -> problem_sets + exercises + exercise_solutions
    const questions = Array.isArray(extracted?.questions) ? extracted.questions : [];
    for (let idx = 0; idx < questions.length; idx++) {
      const q = questions[idx];
      const statement = String(q?.statement || '').trim();
      if (!statement) continue;

      const pageNum = Number(q?.page_number) || pageNumbers[0];
      const ch = await ensureChapter(q?.chapter_title);
      const lesson = await ensureLesson(ch, q?.lesson_title, null, null, pageNum);

      const origin = normalizeOrigin(
        q?.origin,
        Boolean(q?.source_year) || /وزاري|تمهيدي/.test(String(q?.source_label || ''))
      );
      const isMinisterial = origin === 'ministerial';
      const track = normalizeTrack(isMinisterial ? 'exam' : q?.purpose_track);
      const difficulty = normalizeDifficulty(q?.difficulty);
      const level = difficultyToLevel(difficulty);
      const rankRaw = Number(q?.progression_rank);
      const progressionRank = Number.isFinite(rankRaw)
        ? Math.max(1, Math.min(4, Math.round(rankRaw)))
        : level;

      const psMeta = getProblemSetMeta(track, origin);
      const problemSetId = await resolveOrCreateProblemSet(supabase, problemSetCache, {
        unitId: lesson.id,
        textbookId,
        setType: psMeta.setType,
        title: psMeta.title,
        status: saveStatus,
        orderIndex: psMeta.orderIndex,
      });

      const tags = [
        `track:${track}`,
        `origin:${origin}`,
        `level:${level}`,
        `page:${pageNum}`,
        ...(isMinisterial ? ['ministerial'] : []),
      ];

      const { data: exRow, error: exErr } = await supabase
        .from('exercises')
        .insert({
          problem_set_id: problemSetId,
          unit_id: lesson.id,
          textbook_id: textbookId,
          exercise_code: q?.exercise_code ? String(q.exercise_code).trim() : null,
          sub_part: q?.sub_part ? String(q.sub_part).trim() : null,
          source_page_number: pageNum,
          title: q?.title ? String(q.title).trim() : null,
          statement,
          difficulty,
          marks: Number.isFinite(Number(q?.marks)) ? Number(q.marks) : null,
          is_ministerial: isMinisterial,
          source_label: q?.source_label ? String(q.source_label).trim() : null,
          source_year: Number.isInteger(Number(q?.source_year)) ? Number(q.source_year) : null,
          source_round: q?.source_round ? String(q.source_round).trim() : null,
          tags,
          order_index: progressionRank * 100 + idx,
          status: saveStatus,
          normalized_signature: normalizeTextKey(statement).slice(0, 120),
        })
        .select('id')
        .single();

      if (exErr || !exRow) {
        throw new Error(`فشل حفظ السؤال: ${exErr?.message || 'unknown'}`);
      }

      if (track === 'explanation') counts.explanationQuestions += 1;
      else if (track === 'homework') counts.homeworkQuestions += 1;
      else counts.examQuestions += 1;
      if (isMinisterial) counts.ministerialQuestions += 1;

      previewItems.push({
        id: exRow.id,
        kind: 'exercise',
        track,
        origin,
        difficulty,
        title: String(q?.title || q?.exercise_code || statement.slice(0, 80)),
        lessonLabel: lesson.title,
        pageNumber: pageNum,
      });

      const sol = q?.solution;
      if (sol && (Array.isArray(sol.steps) && sol.steps.length > 0 || sol.final_answer)) {
        const cleanSteps: QuizletSolutionStep[] = (Array.isArray(sol.steps) ? sol.steps : []).map(
          (st: any, sIdx: number) => ({
            step_number: Number(st?.step_number) || sIdx + 1,
            title: String(st?.title || `خطوة ${sIdx + 1}`).trim(),
            body: String(st?.body || '').trim(),
            ...(st?.math_latex ? { math_latex: String(st.math_latex).trim() } : {}),
            ...(st?.why_explanation ? { why_explanation: String(st.why_explanation).trim() } : {}),
            step_type: st?.step_type || 'derivation',
          })
        );

        const isPrinted = Boolean(sol.is_printed_in_source);
        const { error: solErr } = await supabase.from('exercise_solutions').insert({
          exercise_id: exRow.id,
          author_label: isPrinted ? 'الحل المعتمد من المصدر' : 'حل ذكي مُعدّ بواسطة مِعيار AI',
          method_title: String(sol.method_title || 'الحل النموذجي').trim(),
          steps: cleanSteps,
          final_answer: sol.final_answer ? String(sol.final_answer).trim() : null,
          common_mistake: sol.common_mistake ? String(sol.common_mistake).trim() : null,
          is_primary: true,
          is_verified: isPrinted,
          verification_status: isPrinted ? 'verified' : 'pending',
          verification_log: [
            {
              source: 'hybrid_studio_zero_storage',
              isPrintedInSource: isPrinted,
              modelUsed,
              at: new Date().toISOString(),
            },
          ],
          source_page_number: pageNum,
          status: saveStatus,
          cas_checked: false,
        });

        if (solErr) {
          throw new Error(`فشل حفظ حل السؤال: ${solErr.message}`);
        }
        counts.solutionsCreated += 1;
      }
    }

    // 9. Insert common mistakes -> source_chunks (block_type='note', metadata.kind='common_mistake')
    const mistakes = Array.isArray(extracted?.topic_common_mistakes)
      ? extracted.topic_common_mistakes
      : [];
    for (const cm of mistakes) {
      const mistakeText = String(cm?.mistake || '').trim();
      if (!mistakeText) continue;
      const pageNum = Number(cm?.page_number) || pageNumbers[0];
      const ch = await ensureChapter(cm?.chapter_title);
      const lesson = await ensureLesson(ch, cm?.lesson_title, null, null, pageNum);
      const title = String(cm?.title || 'خطأ شائع').trim();
      const howToAvoid = cm?.how_to_avoid ? String(cm.how_to_avoid).trim() : '';
      const exampleLatex = cm?.example_latex ? String(cm.example_latex).trim() : '';

      const mdParts = [`**الخطأ الشائع:** ${mistakeText}`];
      if (howToAvoid) mdParts.push(`**كيف تتجنبه:** ${howToAvoid}`);
      if (exampleLatex) mdParts.push(`$$${exampleLatex.replace(/^\$\$|\$\$$/g, '')}$$`);

      const { data: cmRow, error } = await supabase
        .from('source_chunks')
        .insert({
          textbook_id: textbookId,
          unit_id: lesson.id,
          page_number: pageNum,
          block_type: 'note',
          title,
          content_markdown: mdParts.join('\n\n'),
          verification_status: 'verified',
          status: saveStatus,
          created_by: req.platformUser?.uid || null,
          metadata: {
            kind: 'common_mistake',
            mistake: mistakeText,
            howToAvoid,
            exampleLatex,
            chapterId: ch.id,
            chapterTitle: ch.title,
            lessonTitle: lesson.title,
            ...(telegramUrl ? { telegramUrl } : {}),
          },
        })
        .select('id')
        .single();

      if (error || !cmRow) {
        throw new Error(`فشل حفظ الخطأ الشائع: ${error?.message || 'unknown'}`);
      }
      counts.commonMistakesExtracted += 1;
      previewItems.push({
        id: cmRow.id,
        kind: 'mistake',
        title,
        lessonLabel: lesson.title,
        pageNumber: pageNum,
      });
    }

    // 10. Insert Quizlet flashcards -> study_flashcards
    const flashcards = Array.isArray(extracted?.quizlet_flashcards)
      ? extracted.quizlet_flashcards
      : [];
    for (let fIdx = 0; fIdx < flashcards.length; fIdx++) {
      const fc = flashcards[fIdx];
      const front = String(fc?.front_prompt || '').trim();
      const back = String(fc?.back_content || '').trim();
      if (!front || !back) continue;

      const pageNum = Number(fc?.page_number) || pageNumbers[0];
      const ch = await ensureChapter(fc?.chapter_title);
      const lesson = await ensureLesson(ch, fc?.lesson_title, null, null, pageNum);

      const { data: fcRow, error } = await supabase
        .from('study_flashcards')
        .insert({
          unit_id: lesson.id,
          exercise_id: null,
          textbook_id: textbookId,
          front_prompt: front,
          back_content: back,
          back_latex: fc?.back_latex ? String(fc.back_latex).trim() : null,
          example: fc?.example ? String(fc.example).trim() : null,
          tags: [`page:${pageNum}`, `chapter:${ch.id}`, `lesson:${lesson.id}`],
          order_index: pageNum * 100 + fIdx,
          status: saveStatus,
        })
        .select('id')
        .single();

      if (error || !fcRow) {
        throw new Error(`فشل حفظ البطاقة التعليمية: ${error?.message || 'unknown'}`);
      }
      counts.flashcardsCreated += 1;
      previewItems.push({
        id: fcRow.id,
        kind: 'flashcard',
        title: front.slice(0, 90),
        lessonLabel: lesson.title,
        pageNumber: pageNum,
      });
    }

    // 11. Upsert / record ingestion job (strictly respecting CHECK mode IN ('textbook','solutions'))
    let resolvedJobId = body.jobId || null;
    const jobMode: 'textbook' | 'solutions' =
      detectedFileType === 'ministerial' ? 'solutions' : 'textbook';
    const jobSummary = {
      source: 'hybrid_studio_zero_storage',
      detectedFileType,
      modelUsed,
      pageNumbers,
      counts,
      ...(telegramUrl ? { telegramUrl } : {}),
      updatedAt: new Date().toISOString(),
    };

    if (resolvedJobId) {
      const { data: prevJob } = await supabase
        .from('ingestion_jobs')
        .select('page_start, page_end, summary')
        .eq('id', resolvedJobId)
        .maybeSingle();

      const mergedCounts: SmartIngestCounts = { ...counts };
      const prevCounts = prevJob?.summary?.counts;
      if (prevCounts && typeof prevCounts === 'object') {
        for (const k of Object.keys(mergedCounts) as Array<keyof SmartIngestCounts>) {
          mergedCounts[k] = (Number(prevCounts[k]) || 0) + mergedCounts[k];
        }
      }

      await supabase
        .from('ingestion_jobs')
        .update({
          page_start: Math.min(Number(prevJob?.page_start) || pageNumbers[0], pageNumbers[0]),
          page_end: Math.max(
            Number(prevJob?.page_end) || pageNumbers[pageNumbers.length - 1],
            pageNumbers[pageNumbers.length - 1]
          ),
          status: 'completed',
          summary: {
            ...(prevJob?.summary || {}),
            ...jobSummary,
            counts: mergedCounts,
          },
        })
        .eq('id', resolvedJobId);
    } else {
      const { data: createdJob } = await supabase
        .from('ingestion_jobs')
        .insert({
          mode: jobMode,
          textbook_id: textbookId,
          unit_id: targetChapter?.id || null,
          source_file_name: sourceFileName,
          page_start: pageNumbers[0],
          page_end: pageNumbers[pageNumbers.length - 1],
          status: 'completed',
          summary: jobSummary,
          created_by: req.platformUser?.uid || null,
        })
        .select('id')
        .maybeSingle();
      resolvedJobId = createdJob?.id || null;
    }

    incrementActiveRuleHits(textbookId, 'extraction').catch(() => {});

    const payload: SmartBatchIngestResponse = {
      ok: true,
      jobId: resolvedJobId,
      modelUsed,
      pageNumbers,
      detectedFileType,
      counts,
      previewItems,
    };
    return res.json(payload);
  } catch (err: any) {
    return buildErrorResponse(
      res,
      err,
      'فشل تحليل وحفظ دفعة الصفحات عبر مزوّد الذكاء الاصطناعي.',
      'hybrid-ingestion/batch',
      pageNumbers
    );
  }
});

/**
 * GET /api/admin/hybrid-ingestion/review/:chapterUnitId?textbookId=...
 */
hybridIngestionRouter.get('/review/:chapterUnitId', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'قاعدة بيانات Supabase غير مهيأة على الخادم.',
    });
  }

  const chapterUnitId = String(req.params.chapterUnitId || '').trim();
  const textbookIdParam = String(req.query.textbookId || '').trim();

  try {
    let chapter: HybridReviewItemUnit | null = null;
    let textbookId = textbookIdParam;

    if (chapterUnitId !== 'auto' && chapterUnitId !== 'all') {
      const { data: chRow, error: chErr } = await supabase
        .from('textbook_units')
        .select('*')
        .eq('id', chapterUnitId)
        .maybeSingle();
      if (chErr || !chRow) {
        return res.status(404).json({ code: 'CHAPTER_NOT_FOUND', error: 'الفصل غير موجود.' });
      }
      chapter = chRow as HybridReviewItemUnit;
      textbookId = chRow.textbook_id;
    }

    if (!textbookId) {
      return res.status(400).json({ code: 'MISSING_TEXTBOOK', error: 'يرجى تحديد textbookId.' });
    }

    const { data: allUnitsRaw } = await supabase
      .from('textbook_units')
      .select('*')
      .eq('textbook_id', textbookId)
      .order('order_index', { ascending: true });

    const allUnits: any[] = allUnitsRaw || [];
    const scopeIds = chapter
      ? collectDescendantUnitIds(allUnits, chapter.id)
      : new Set(allUnits.map((u) => u.id));

    const scopedUnits: HybridReviewItemUnit[] = allUnits.filter((u) => scopeIds.has(u.id));
    const unitTitleMap = new Map<string, string>(allUnits.map((u) => [u.id, u.title]));
    const scopedIdList = Array.from(scopeIds);

    const [chunksRes, exercisesRes, flashcardsRes, jobsRes] = await Promise.all([
      scopedIdList.length > 0
        ? supabase
            .from('source_chunks')
            .select('*')
            .eq('textbook_id', textbookId)
            .neq('title', INTERNAL_MEMORY_TITLE)
            .in('unit_id', scopedIdList)
            .order('page_number', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      scopedIdList.length > 0
        ? supabase
            .from('exercises')
            .select('*')
            .eq('textbook_id', textbookId)
            .in('unit_id', scopedIdList)
            .order('order_index', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      scopedIdList.length > 0
        ? supabase
            .from('study_flashcards')
            .select('*')
            .eq('textbook_id', textbookId)
            .in('unit_id', scopedIdList)
            .order('order_index', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      supabase
        .from('ingestion_jobs')
        .select('summary, unit_id')
        .eq('textbook_id', textbookId)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    const chunks: any[] = ((chunksRes.data || []) as any[]).filter((c) => !isSystemMemoryRow(c));
    const exercisesRaw: any[] = exercisesRes.data || [];
    const flashcardsRaw: any[] = flashcardsRes.data || [];
    const jobsRaw: any[] = jobsRes.data || [];

    const exIds = exercisesRaw.map((e) => e.id);
    let solutionsByEx = new Map<string, QuizletSolutionRecord>();
    if (exIds.length > 0) {
      const { data: sols } = await supabase
        .from('exercise_solutions')
        .select('*')
        .in('exercise_id', exIds)
        .order('is_primary', { ascending: false });
      for (const s of sols || []) {
        if (!solutionsByEx.has(s.exercise_id)) {
          solutionsByEx.set(s.exercise_id, {
            id: s.id,
            exercise_id: s.exercise_id,
            author_label: s.author_label,
            method_title: s.method_title,
            steps: Array.isArray(s.steps) ? s.steps : [],
            final_answer: s.final_answer,
            common_mistake: s.common_mistake,
            is_primary: Boolean(s.is_primary),
            is_verified: Boolean(s.is_verified),
            verification_status: s.verification_status,
            source_page_number: s.source_page_number,
            status: s.status,
          });
        }
      }
    }

    const exercises: QuizletExerciseItem[] = exercisesRaw.map((e) => {
      const diff = normalizeDifficulty(e.difficulty);
      const isMin = Boolean(e.is_ministerial);
      const track = parseTrackFromTags(e.tags, isMin);
      const origin = parseOriginFromTags(e.tags, isMin);
      return {
        id: e.id,
        problem_set_id: e.problem_set_id,
        unit_id: e.unit_id,
        textbook_id: e.textbook_id,
        lesson_title: unitTitleMap.get(e.unit_id) || 'درس',
        exercise_code: e.exercise_code,
        sub_part: e.sub_part,
        source_page_number: e.source_page_number,
        title: e.title,
        statement: e.statement,
        difficulty: diff,
        marks: e.marks !== null ? Number(e.marks) : null,
        is_ministerial: isMin,
        source_label: e.source_label,
        source_year: e.source_year,
        source_round: e.source_round,
        tags: Array.isArray(e.tags) ? e.tags : [],
        order_index: Number(e.order_index) || 0,
        status: e.status,
        track,
        origin,
        level: parseLevelFromTags(e.tags, diff),
        solution: solutionsByEx.get(e.id) || null,
      };
    });

    const flashcards: QuizletFlashcardItem[] = flashcardsRaw.map((f) => ({
      id: f.id,
      unit_id: f.unit_id,
      exercise_id: f.exercise_id,
      textbook_id: f.textbook_id,
      lesson_title: f.unit_id ? unitTitleMap.get(f.unit_id) || 'درس' : undefined,
      front_prompt: f.front_prompt,
      back_content: f.back_content,
      back_latex: f.back_latex,
      example: f.example,
      tags: Array.isArray(f.tags) ? f.tags : [],
      order_index: Number(f.order_index) || 0,
      status: f.status,
    }));

    const telegramUrl =
      jobsRaw.find(
        (j) => (!chapter || !j.unit_id || j.unit_id === chapter.id) && j.summary?.telegramUrl
      )?.summary?.telegramUrl ||
      chunks.find((c) => c.metadata?.telegramUrl)?.metadata?.telegramUrl ||
      null;

    const drafts =
      chunks.filter((c) => c.status === 'draft').length +
      exercises.filter((e) => e.status === 'draft').length +
      flashcards.filter((f) => f.status === 'draft').length;
    const published =
      chunks.filter((c) => c.status === 'published').length +
      exercises.filter((e) => e.status === 'published').length +
      flashcards.filter((f) => f.status === 'published').length;

    const response: HybridReviewResponse = {
      chapter,
      telegramUrl,
      units: scopedUnits,
      chunks: chunks.map((c) => ({
        id: c.id,
        unit_id: c.unit_id,
        page_number: c.page_number,
        block_type: c.block_type,
        title: c.title,
        content_markdown: c.content_markdown,
        verification_status: c.verification_status,
        status: c.status,
        metadata: c.metadata || {},
      })),
      exercises,
      flashcards,
      chapterSummary: chapter?.summary || null,
      counts: {
        drafts,
        published,
        lessons: scopedUnits.filter((u) => u.unit_type !== 'chapter').length,
        chunks: chunks.filter((c) => c.metadata?.kind !== 'common_mistake').length,
        explanationQuestions: exercises.filter((e) => e.track === 'explanation').length,
        homeworkQuestions: exercises.filter((e) => e.track === 'homework').length,
        examQuestions: exercises.filter((e) => e.track === 'exam').length,
        ministerialQuestions: exercises.filter((e) => e.is_ministerial).length,
        commonMistakes:
          chunks.filter((c) => c.metadata?.kind === 'common_mistake').length +
          exercises.filter((e) => Boolean(e.solution?.common_mistake)).length,
        flashcards: flashcards.length,
      },
    };

    return res.json(response);
  } catch (err: any) {
    return buildErrorResponse(res, err, 'تعذر تحميل بيانات مراجعة الفصل.');
  }
});

/**
 * PATCH /api/admin/hybrid-ingestion/items/:kind/:id
 */
hybridIngestionRouter.patch('/items/:kind/:id', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase غير مهيأ.' });
  }

  const kind = String(req.params.kind || '').trim();
  const id = String(req.params.id || '').trim();
  const body = req.body || {};

  try {
    if (kind === 'chunk') {
      const { data: prevChunk } = await supabase
        .from('source_chunks')
        .select('textbook_id, unit_id, title, content_markdown, block_type, status, metadata')
        .eq('id', id)
        .maybeSingle();

      if (isSystemMemoryRow(prevChunk)) {
        return res.status(403).json({
          code: 'PROTECTED_SYSTEM_MEMORY',
          error: 'لا يمكن تعديل سجل الذاكرة الداخلية من شاشة المراجعة.',
        });
      }

      const update: Record<string, any> = {};
      if (body.title !== undefined) update.title = body.title;
      if (body.content_markdown !== undefined) update.content_markdown = body.content_markdown;
      if (body.block_type !== undefined) update.block_type = normalizeBlockType(body.block_type);
      if (body.unit_id !== undefined) update.unit_id = body.unit_id;
      if (body.status !== undefined) update.status = normalizeSaveStatus(body.status);
      if (body.verification_status !== undefined) update.verification_status = body.verification_status;
      if (body.metadata !== undefined) update.metadata = body.metadata;

      const { data, error } = await supabase
        .from('source_chunks')
        .update(update)
        .eq('id', id)
        .select('*')
        .single();
      if (error) return res.status(400).json({ error: error.message, code: 'UPDATE_FAILED' });

      if (prevChunk?.textbook_id) {
        if (body.content_markdown !== undefined && body.content_markdown !== prevChunk.content_markdown) {
          recordAdminEditDiff({
            textbookId: prevChunk.textbook_id,
            chapterUnitId: prevChunk.unit_id,
            kind: 'chunk',
            field: 'content_markdown',
            beforeValue: prevChunk.content_markdown,
            afterValue: body.content_markdown,
          }).catch(() => {});
        }
        if (body.title !== undefined && body.title !== prevChunk.title) {
          recordAdminEditDiff({
            textbookId: prevChunk.textbook_id,
            chapterUnitId: prevChunk.unit_id,
            kind: 'chunk',
            field: 'title',
            beforeValue: prevChunk.title,
            afterValue: body.title,
          }).catch(() => {});
        }
      }
      return res.json({ ok: true, item: data });
    }

    if (kind === 'exercise') {
      const { data: prev } = await supabase
        .from('exercises')
        .select('textbook_id, unit_id, statement, title, tags, is_ministerial, difficulty')
        .eq('id', id)
        .maybeSingle();

      const update: Record<string, any> = {};
      if (body.title !== undefined) update.title = body.title;
      if (body.statement !== undefined) update.statement = body.statement;
      if (body.unit_id !== undefined) update.unit_id = body.unit_id;
      if (body.status !== undefined) update.status = normalizeSaveStatus(body.status);
      if (body.difficulty !== undefined) update.difficulty = normalizeDifficulty(body.difficulty);
      if (body.is_ministerial !== undefined) update.is_ministerial = Boolean(body.is_ministerial);
      if (body.source_label !== undefined) update.source_label = body.source_label;

      if (body.track !== undefined || body.origin !== undefined || body.difficulty !== undefined) {
        const nextDiff = normalizeDifficulty(body.difficulty ?? prev?.difficulty);
        const nextMin =
          body.is_ministerial !== undefined
            ? Boolean(body.is_ministerial)
            : Boolean(prev?.is_ministerial);
        const nextOrigin = normalizeOrigin(body.origin, nextMin);
        const nextTrack = normalizeTrack(
          body.track ?? parseTrackFromTags(prev?.tags, nextMin)
        );
        const otherTags = (Array.isArray(prev?.tags) ? prev.tags : []).filter(
          (t: string) =>
            !t.startsWith('track:') &&
            !t.startsWith('origin:') &&
            !t.startsWith('level:') &&
            t !== 'ministerial'
        );
        update.tags = [
          ...otherTags,
          `track:${nextTrack}`,
          `origin:${nextOrigin}`,
          `level:${difficultyToLevel(nextDiff)}`,
          ...(nextOrigin === 'ministerial' ? ['ministerial'] : []),
        ];
        update.is_ministerial = nextOrigin === 'ministerial';
      }

      const { data, error } = await supabase
        .from('exercises')
        .update(update)
        .eq('id', id)
        .select('*')
        .single();
      if (error) return res.status(400).json({ error: error.message, code: 'UPDATE_FAILED' });

      if (body.solution && typeof body.solution === 'object') {
        const solUpdate: Record<string, any> = {};
        if (body.solution.method_title !== undefined) solUpdate.method_title = body.solution.method_title;
        if (body.solution.steps !== undefined) solUpdate.steps = body.solution.steps;
        if (body.solution.final_answer !== undefined) solUpdate.final_answer = body.solution.final_answer;
        if (body.solution.common_mistake !== undefined) solUpdate.common_mistake = body.solution.common_mistake;
        if (body.status !== undefined) solUpdate.status = normalizeSaveStatus(body.status);
        if (body.solution.id) {
          await supabase.from('exercise_solutions').update(solUpdate).eq('id', body.solution.id);
        } else {
          await supabase.from('exercise_solutions').update(solUpdate).eq('exercise_id', id);
        }
      }

      if (prev?.textbook_id) {
        if (body.statement !== undefined && body.statement !== prev.statement) {
          recordAdminEditDiff({
            textbookId: prev.textbook_id,
            chapterUnitId: prev.unit_id,
            kind: 'exercise',
            field: 'statement',
            beforeValue: prev.statement,
            afterValue: body.statement,
          }).catch(() => {});
        }
        if (body.difficulty !== undefined && body.difficulty !== prev.difficulty) {
          recordAdminEditDiff({
            textbookId: prev.textbook_id,
            chapterUnitId: prev.unit_id,
            kind: 'exercise',
            field: 'difficulty',
            beforeValue: prev.difficulty,
            afterValue: body.difficulty,
          }).catch(() => {});
        }
        if (body.solution?.common_mistake !== undefined) {
          recordAdminEditDiff({
            textbookId: prev.textbook_id,
            chapterUnitId: prev.unit_id,
            kind: 'solution',
            field: 'common_mistake',
            beforeValue: '',
            afterValue: body.solution.common_mistake,
          }).catch(() => {});
        }
      }

      return res.json({ ok: true, item: data });
    }

    if (kind === 'solution') {
      const update: Record<string, any> = {};
      if (body.method_title !== undefined) update.method_title = body.method_title;
      if (body.steps !== undefined) update.steps = body.steps;
      if (body.final_answer !== undefined) update.final_answer = body.final_answer;
      if (body.common_mistake !== undefined) update.common_mistake = body.common_mistake;
      if (body.is_verified !== undefined) update.is_verified = Boolean(body.is_verified);
      if (body.status !== undefined) update.status = normalizeSaveStatus(body.status);
      const { data, error } = await supabase
        .from('exercise_solutions')
        .update(update)
        .eq('id', id)
        .select('*')
        .single();
      if (error) return res.status(400).json({ error: error.message, code: 'UPDATE_FAILED' });
      return res.json({ ok: true, item: data });
    }

    if (kind === 'flashcard') {
      const update: Record<string, any> = {};
      if (body.front_prompt !== undefined) update.front_prompt = body.front_prompt;
      if (body.back_content !== undefined) update.back_content = body.back_content;
      if (body.back_latex !== undefined) update.back_latex = body.back_latex;
      if (body.example !== undefined) update.example = body.example;
      if (body.unit_id !== undefined) update.unit_id = body.unit_id;
      if (body.status !== undefined) update.status = normalizeSaveStatus(body.status);
      const { data, error } = await supabase
        .from('study_flashcards')
        .update(update)
        .eq('id', id)
        .select('*')
        .single();
      if (error) return res.status(400).json({ error: error.message, code: 'UPDATE_FAILED' });
      return res.json({ ok: true, item: data });
    }

    if (kind === 'unit') {
      const update: Record<string, any> = {};
      if (body.title !== undefined) update.title = body.title;
      if (body.summary !== undefined) update.summary = body.summary;
      if (body.status !== undefined) update.status = normalizeSaveStatus(body.status);
      const { data, error } = await supabase
        .from('textbook_units')
        .update(update)
        .eq('id', id)
        .select('*')
        .single();
      if (error) return res.status(400).json({ error: error.message, code: 'UPDATE_FAILED' });
      return res.json({ ok: true, item: data });
    }

    return res.status(400).json({ code: 'UNKNOWN_KIND', error: 'نوع العنصر غير مدعوم للتعديل.' });
  } catch (err: any) {
    return buildErrorResponse(res, err, 'تعذر حفظ التعديلات.');
  }
});

/**
 * DELETE /api/admin/hybrid-ingestion/items/:kind/:id
 */
hybridIngestionRouter.delete('/items/:kind/:id', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase غير مهيأ.' });
  }
  const kind = String(req.params.kind || '').trim();
  const id = String(req.params.id || '').trim();

  const tableMap: Record<string, string> = {
    chunk: 'source_chunks',
    exercise: 'exercises',
    solution: 'exercise_solutions',
    flashcard: 'study_flashcards',
    unit: 'textbook_units',
  };
  const table = tableMap[kind];
  if (!table) {
    return res.status(400).json({ code: 'UNKNOWN_KIND', error: 'نوع العنصر غير مدعوم للحذف.' });
  }

  try {
    if (kind === 'chunk') {
      const { data: existingChunk } = await supabase
        .from('source_chunks')
        .select('id, title, metadata')
        .eq('id', id)
        .maybeSingle();
      if (isSystemMemoryRow(existingChunk)) {
        return res.status(403).json({
          code: 'PROTECTED_SYSTEM_MEMORY',
          error: 'لا يمكن حذف سجل الذاكرة الداخلية.',
        });
      }
    }
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) return res.status(400).json({ error: error.message, code: 'DELETE_FAILED' });
    return res.json({ ok: true, deletedId: id, kind });
  } catch (err: any) {
    return buildErrorResponse(res, err, 'تعذر حذف العنصر.');
  }
});

/**
 * POST /api/admin/hybrid-ingestion/chapter-summary
 */
hybridIngestionRouter.post('/chapter-summary', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase غير مهيأ.' });
  }

  const chapterUnitId = String(req.body?.chapterUnitId || '').trim();
  if (!chapterUnitId) {
    return res.status(400).json({ code: 'MISSING_CHAPTER', error: 'يرجى تحديد الفصل أولاً.' });
  }

  try {
    const { data: chapter, error: chErr } = await supabase
      .from('textbook_units')
      .select('*')
      .eq('id', chapterUnitId)
      .maybeSingle();

    if (chErr || !chapter) {
      return res.status(404).json({ code: 'CHAPTER_NOT_FOUND', error: 'الفصل غير موجود.' });
    }

    const { data: allUnits } = await supabase
      .from('textbook_units')
      .select('*')
      .eq('textbook_id', chapter.textbook_id);
    const scopeIds = Array.from(collectDescendantUnitIds(allUnits || [], chapter.id));

    const [{ data: chunksRaw }, { data: exercises }] = await Promise.all([
      supabase
        .from('source_chunks')
        .select('title, block_type, content_markdown, metadata')
        .neq('title', INTERNAL_MEMORY_TITLE)
        .in('unit_id', scopeIds)
        .limit(40),
      supabase
        .from('exercises')
        .select('title, statement, difficulty, is_ministerial, source_label, source_year, tags')
        .in('unit_id', scopeIds)
        .limit(50),
    ]);
    const chunks = (chunksRaw || []).filter((c: any) => !isSystemMemoryRow(c));
    const learnedSummaryRules = await getActiveRulesPromptBlock(chapter.textbook_id, 'extraction');

    const prompt = `أنت مشرف مناهج عراقية لمنصة «مِعيار».
اكتب ملخصاً دراسياً احترافياً ومكثّفاً للفصل التالي بصيغة RTL Arabic Markdown مع معادلات LaTeX:
الفصل: ${chapter.title}${learnedSummaryRules ? `\n\n${learnedSummaryRules}` : ''}

المواضيع والشروحات المستخرجة (${(chunks || []).length}):
${(chunks || [])
  .slice(0, 20)
  .map((c: any) => `- [${c.block_type}] ${c.title || ''}: ${String(c.content_markdown || '').slice(0, 220)}`)
  .join('\n')}

الأسئلة والوزاريات المستخرجة (${(exercises || []).length}):
${(exercises || [])
  .slice(0, 25)
  .map(
    (e: any) =>
      `- ${e.is_ministerial ? '[وزاري]' : '[منهجي]'} (${e.difficulty}) ${e.source_label || ''}: ${String(e.statement || '').slice(0, 140)}`
  )
  .join('\n')}

نظّم الملخص في الأقسام التالية فقط:
1. ## خريطة المفاهيم والقوانين الأساسية
2. ## خريطة الأسئلة الوزارية الأكثر تكراراً
3. ## أبرز الأخطاء التي يقع فيها الطلاب
4. ## خطة مراجعة سريعة في 30 دقيقة`;

    const { response, modelUsed } = await generateContentWithAutoDiscovery(
      () => ({
        contents: prompt,
        config: { temperature: 0.25, maxOutputTokens: 2500 },
      }),
      { contextLabel: 'HybridChapterSummary', stripThinking: true, timeoutMs: 45000 }
    );

    const summary = String(response?.text || '').trim();
    if (!summary) {
      throw new Error('لم يرجع Gemini نص الملخص.');
    }

    await supabase
      .from('textbook_units')
      .update({ summary })
      .eq('id', chapter.id);

    return res.json({ ok: true, modelUsed, summary });
  } catch (err: any) {
    return buildErrorResponse(res, err, 'تعذر توليد ملخص الفصل وخريطة الوزاريات.');
  }
});

/**
 * POST /api/admin/hybrid-ingestion/publish
 */
hybridIngestionRouter.post('/publish', async (req, res) => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return res.status(503).json({ code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase غير مهيأ.' });
  }

  const chapterUnitId = String(req.body?.chapterUnitId || '').trim();
  const textbookId = String(req.body?.textbookId || '').trim();
  if (!chapterUnitId && !textbookId) {
    return res.status(400).json({ code: 'MISSING_SCOPE', error: 'يرجى تحديد الفصل أو الكتاب للنشر.' });
  }

  try {
    let targetTextbookId = textbookId;
    let scopeIds: string[] = [];

    if (chapterUnitId && chapterUnitId !== 'auto' && chapterUnitId !== 'all') {
      const { data: chapter } = await supabase
        .from('textbook_units')
        .select('id, textbook_id')
        .eq('id', chapterUnitId)
        .maybeSingle();
      if (!chapter) {
        return res.status(404).json({ code: 'CHAPTER_NOT_FOUND', error: 'الفصل غير موجود.' });
      }
      targetTextbookId = chapter.textbook_id;
      const { data: allUnits } = await supabase
        .from('textbook_units')
        .select('id, parent_unit_id')
        .eq('textbook_id', targetTextbookId);
      scopeIds = Array.from(collectDescendantUnitIds(allUnits || [], chapter.id));
    } else {
      const { data: allUnits } = await supabase
        .from('textbook_units')
        .select('id')
        .eq('textbook_id', targetTextbookId);
      scopeIds = (allUnits || []).map((u: any) => u.id);
    }

    if (scopeIds.length === 0) {
      return res.json({ ok: true, publishedUnits: 0 });
    }

    const { data: exercises } = await supabase
      .from('exercises')
      .select('id')
      .in('unit_id', scopeIds);
    const exIds = (exercises || []).map((e: any) => e.id);

    await Promise.all([
      supabase.from('textbook_units').update({ status: 'published' }).in('id', scopeIds),
      supabase.from('problem_sets').update({ status: 'published' }).in('unit_id', scopeIds),
      supabase
        .from('source_chunks')
        .update({ status: 'published', approved_at: new Date().toISOString() })
        .neq('title', INTERNAL_MEMORY_TITLE)
        .in('unit_id', scopeIds),
      supabase.from('exercises').update({ status: 'published' }).in('unit_id', scopeIds),
      supabase.from('study_flashcards').update({ status: 'published' }).in('unit_id', scopeIds),
      exIds.length > 0
        ? supabase
            .from('exercise_solutions')
            .update({ status: 'published', approved_at: new Date().toISOString() })
            .in('exercise_id', exIds)
        : Promise.resolve({ error: null }),
    ]);

    return res.json({
      ok: true,
      publishedUnits: scopeIds.length,
      publishedExercises: exIds.length,
    });
  } catch (err: any) {
    return buildErrorResponse(res, err, 'تعذر نشر محتوى الفصل للطلاب.');
  }
});
