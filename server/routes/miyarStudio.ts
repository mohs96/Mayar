import express, { NextFunction, Response } from 'express';
import crypto from 'crypto';
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import { INTERNAL_MEMORY_TITLE, isSystemMemoryRow } from '../lib/learningMemory';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
} from '../middleware/platformAuth';
import { getGeminiClient, isGeminiConfigured } from '../services/aiEngine/geminiClient';
import {
  DEFAULT_GEMINI_TTS_MODEL,
  GeminiChainError,
  generateContentWithFallback,
  runWithModelFallback,
} from '../lib/aiModels';
import {
  AiClientError,
  generateText,
  resolveAiProviderOrNull,
} from '../services/aiClient';
import { generateChunkEmbedding768 } from '../lib/visionIngestion';
import {
  listPublicVerifiedFaqs,
  lookupQaMemory,
  persistQaMemoryEntry,
  runCasGateForAnswer,
  type QaCitation,
} from '../lib/qaMemory';
import { consumeAiQuota, getOrInitUserEntitlement } from '../lib/entitlements';
import type { DomainProfile } from '../../shared/curriculumTypes';

export const miyarStudioRouter = express.Router();
export const cortexReasonRouter = express.Router();

const TTS_MODEL = process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL;
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const SAFE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Dedicated module-scope v1beta client for Gemini TTS (per @google/genai >= 3.0 rules)
const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function requireSupabase(res: Response) {
  const client = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: 'اتصال قاعدة بيانات Supabase غير مهيأ حالياً.',
      debugCode: 'SUPABASE_NOT_CONFIGURED',
    });
    return null;
  }
  return client;
}

/** Optional auth middleware: attaches `platformUser` if a valid Bearer token is present, otherwise continues anonymously. */
function optionalPlatformAuth(
  req: PlatformAuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  // Reuse authenticatePlatformUser without blocking anonymous public readers on token error
  return authenticatePlatformUser(req, {
    status: () => ({ json: () => next() }),
  } as unknown as Response, next);
}

function parseJsonSafe<T>(raw: string | undefined, fallback: T): T {
  const trimmed = String(raw || '').trim();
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
    return fallback;
  }
}

async function resolveTextbookDomain(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  textbookId: string
): Promise<{ title: string; domainProfile: DomainProfile } | null> {
  if (!SAFE_UUID_RE.test(textbookId)) return null;
  const { data: book } = await supabase
    .from('textbooks')
    .select('id, title, subject_id')
    .eq('id', textbookId)
    .maybeSingle();
  if (!book) return null;

  let domainProfile: DomainProfile = 'stem_math';
  if ((book as any).subject_id && SAFE_UUID_RE.test(String((book as any).subject_id))) {
    const { data: subj } = await supabase
      .from('subjects')
      .select('domain_profile')
      .eq('id', (book as any).subject_id)
      .maybeSingle();
    if (subj?.domain_profile) domainProfile = subj.domain_profile as DomainProfile;
  }
  return { title: (book as any).title, domainProfile };
}

export interface SourceMatrixItem {
  id: string;
  label: string;
  kind: 'textbook' | 'solutions' | 'ministerial' | 'student_note';
  chunkCount: number;
  selectedByDefault: boolean;
}

/**
 * Retrieves grounded excerpts strictly filtered by `selectedSourceIds[]`
 * (official approved textbook/solution/ministerial chunks + student's own promoted notes).
 */
async function retrieveScopedGroundedSources(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  params: {
    textbookId: string;
    unitId?: string | null;
    question: string;
    selectedSourceIds: string[];
    userId?: string | null;
    limit?: number;
  }
): Promise<QaCitation[]> {
  const selected = new Set(params.selectedSourceIds.filter(Boolean));
  if (selected.size === 0) return [];

  const citations: QaCitation[] = [];
  const limit = Math.max(2, Math.min(params.limit || 6, 12));

  const includeTextbook = selected.has('textbook') || Array.from(selected).some((s) => s.startsWith('file:'));
  const includeSolutions = selected.has('solutions');
  const includeMinisterial = selected.has('ministerial');
  const noteIds = Array.from(selected)
    .filter((s) => s.startsWith('note:'))
    .map((s) => s.slice(5));
  const includeAllNotes = selected.has('student_notes');

  // 1. Source chunks (published & verified/approved only)
  const fileKeyFilters = Array.from(selected)
    .filter((s) => s.startsWith('file:'))
    .map((s) => s.slice(5));

  if (includeTextbook || includeSolutions || includeMinisterial) {
    let query = supabase
      .from('source_chunks')
      .select('id, page_number, block_type, title, content_markdown, source_storage_key, unit_id, metadata')
      .eq('textbook_id', params.textbookId)
      .eq('status', 'published')
      .neq('title', INTERNAL_MEMORY_TITLE)
      .order('page_number', { ascending: true })
      .limit(limit * 2);

    if (params.unitId) {
      query = query.eq('unit_id', params.unitId);
    }
    if (fileKeyFilters.length > 0) {
      query = query.in('source_storage_key', fileKeyFilters);
    }

    const { data: chunkRows } = await query;
    const rows = ((chunkRows || []) as any[]).filter((r) => !isSystemMemoryRow(r));

    const qTokens = params.question
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    const scored = rows
      .filter((r) => {
        if (fileKeyFilters.length > 0) return true;
        const bt = String(r.block_type || '').toLowerCase();
        const isSol = bt === 'solution';
        const isMin = /وزار/i.test(`${r.title || ''} ${r.content_markdown || ''}`);
        if (isSol && includeSolutions) return true;
        if (isMin && includeMinisterial) return true;
        if (!isSol && includeTextbook) return true;
        return false;
      })
      .map((r) => {
        const hay = `${r.title || ''} ${r.content_markdown || ''}`.toLowerCase();
        let score = 0;
        for (const t of qTokens) {
          if (hay.includes(t)) score += 1;
        }
        return { row: r, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    for (const item of scored) {
      const r = item.row;
      const bt = String(r.block_type || '');
      const kind: QaCitation['sourceKind'] =
        bt === 'solution'
          ? 'solutions'
          : /وزار/i.test(`${r.title || ''} ${r.content_markdown || ''}`)
            ? 'ministerial'
            : 'textbook';
      citations.push({
        citationIndex: citations.length + 1,
        chunkId: r.id,
        pageNumber: r.page_number ?? null,
        itemLabel: r.title || (r.page_number ? `صفحة ${r.page_number}` : 'مقطع من الكتاب'),
        excerptMarkdown: String(r.content_markdown || '').slice(0, 750),
        sourceKind: kind,
      });
    }
  }

  // 2. Fallback: pull verified published exercise_solutions if Solutions source is active and chunks are sparse
  if (includeSolutions && citations.length < limit) {
    let solQuery = supabase
      .from('exercise_solutions')
      .select('id, method_title, final_answer, source_page_number, matched_exercise_hint, steps, exercises!inner(textbook_id, unit_id, exercise_code, title)')
      .eq('status', 'published')
      .eq('exercises.textbook_id', params.textbookId)
      .limit(4);

    if (params.unitId) {
      solQuery = solQuery.eq('exercises.unit_id', params.unitId);
    }

    const { data: solRows } = await solQuery;
    if (Array.isArray(solRows)) {
      for (const s of solRows as any[]) {
        if (citations.length >= limit) break;
        const stepPreview = Array.isArray(s.steps)
          ? s.steps
              .slice(0, 2)
              .map((st: any) => `- ${st.title}: ${st.body || st.math_latex || ''}`)
              .join('\n')
          : '';
        citations.push({
          citationIndex: citations.length + 1,
          chunkId: `sol:${s.id}`,
          pageNumber: s.source_page_number ?? null,
          itemLabel: s.matched_exercise_hint || s.exercises?.title || s.method_title || 'حل نموذجي موثّق',
          excerptMarkdown: `${stepPreview}${s.final_answer ? `\n\n**الناتج النهائي:** ${s.final_answer}` : ''}`.trim().slice(0, 700),
          sourceKind: 'solutions',
        });
      }
    }
  }

  // 3. Student's own Promoted Notes
  if (params.userId && (includeAllNotes || noteIds.length > 0)) {
    let noteQuery = supabase
      .from('student_synthesis_notes')
      .select('id, title, content_markdown')
      .eq('user_id', params.userId)
      .eq('textbook_id', params.textbookId)
      .eq('promoted_to_source', true)
      .limit(4);

    if (!includeAllNotes && noteIds.length > 0) {
      noteQuery = noteQuery.in('id', noteIds);
    }

    const { data: noteRows } = await noteQuery;
    if (Array.isArray(noteRows)) {
      for (const n of noteRows as any[]) {
        citations.push({
          citationIndex: citations.length + 1,
          chunkId: `note:${n.id}`,
          pageNumber: null,
          itemLabel: `ملاحظتك: ${n.title}`,
          excerptMarkdown: String(n.content_markdown || '').slice(0, 700),
          sourceKind: 'student_note',
        });
      }
    }
  }

  return citations;
}

function writeSse(res: Response, event: string, data: unknown) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

/* ============================================================================
 * 1. SOURCE-SCOPED HYBRID RAG WITH SSE STREAMING: POST /api/cortex/reason
 * ============================================================================ */
cortexReasonRouter.post(
  '/reason',
  optionalPlatformAuth,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const textbookId = String(req.body?.textbookId || '').trim();
    const unitId = String(req.body?.unitId || '').trim() || null;
    const exerciseId = String(req.body?.exerciseId || '').trim() || null;
    const question = String(req.body?.question || '').trim().slice(0, 2000);
    const socraticMode = Boolean(req.body?.socraticMode);
    const currentStep = String(req.body?.currentStep || '').trim().slice(0, 400);
    const selectedSourceIds = Array.isArray(req.body?.selectedSourceIds)
      ? req.body.selectedSourceIds.map((x: unknown) => String(x)).filter(Boolean)
      : ['textbook', 'solutions', 'ministerial'];

    if (!SAFE_ID_RE.test(textbookId)) {
      return res.status(400).json({ error: 'معرّف الكتاب غير صالح.' });
    }
    if (!question) {
      return res.status(400).json({ error: 'يرجى كتابة سؤالك أولاً.' });
    }

    // Server-side subscription & daily AI quota enforcement
    if (req.platformUser) {
      const quota = await consumeAiQuota(req.platformUser);
      if (!quota.allowed) {
        return res.status(402).json({
          code: 'AI_QUOTA_EXCEEDED',
          upgradeRequired: true,
          error: quota.message || 'لقد وصلت للحد اليومي للأسئلة الذكية.',
          quota: { used: quota.used, limit: quota.limit, remaining: quota.remaining },
        });
      }
    }

    // Configure SSE headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    try {
      const bookCtx = await resolveTextbookDomain(supabase, textbookId);
      const domainProfile: DomainProfile = bookCtx?.domainProfile || 'stem_math';
      const bookTitle = bookCtx?.title || 'الكتاب المنهجي';

      // Tier 1 & Tier 2 Cache Lookup (bypassed in Socratic mode because dialogue depends on active step)
      if (!socraticMode) {
        const hit = await lookupQaMemory(supabase, {
          query: question,
          textbookId,
          lessonId: unitId,
        });

        if (hit && !closed) {
          writeSse(res, 'meta', {
            tier: hit.tier,
            cacheHit: true,
            similarity: hit.similarity ?? 1,
            domainProfile,
            citations: hit.citations,
            casChecked: hit.casChecked,
            verificationStatus: hit.verificationStatus,
          });
          writeSse(res, 'delta', { text: hit.answerMarkdown });
          writeSse(res, 'done', {
            tier: hit.tier,
            cacheHit: true,
            qaMemoryId: hit.id,
            answer: hit.answerMarkdown,
            citations: hit.citations,
            casChecked: hit.casChecked,
            verificationStatus: hit.verificationStatus,
            hitCount: hit.hitCount,
          });
          res.end();
          return;
        }
      }

      // Retrieve strictly scoped grounded chunks
      const citations = await retrieveScopedGroundedSources(supabase, {
        textbookId,
        unitId,
        question,
        selectedSourceIds,
        userId: req.platformUser?.uid || null,
        limit: 6,
      });

      writeSse(res, 'meta', {
        tier: 3,
        cacheHit: false,
        domainProfile,
        citations,
        socraticMode,
      });

      if (!isGeminiConfigured()) {
        writeSse(res, 'error', { error: 'خدمة الذكاء الاصطناعي غير مهيأة حالياً على الخادم.' });
        res.end();
        return;
      }

      const sourceBlock =
        citations.length > 0
          ? citations
              .map(
                (c) =>
                  `[${c.citationIndex}] (${c.itemLabel}${c.pageNumber ? ` - ص ${c.pageNumber}` : ''}):\n${c.excerptMarkdown}`
              )
              .join('\n\n')
          : 'لا توجد مقاطع معتمدة مطابقة داخل المصادر المفعّلة حالياً.';

      const systemInstruction = socraticMode
        ? `أنت معلم سقراطي خبير لمنصة مِعيار للكتاب: "${bookTitle}".
قواعد صارمة:
1. لا تعطِ الناتج النهائي أو الحل الكامل أبداً!
2. وجّه الطالب بسؤال رياضي/علمي واحد ذكي في كل مرة يقوده لاكتشاف الخطوة التالية بنفسه.
3. التزم فقط بالمصادر المرقّمة أدناه، واستشهد بها بصيغة [1] أو [2] عند الإشارة إلى قانون أو فكرة.
4. اكتب جميع المعادلات بـ LaTeX سليم ($...$ أو $$...$$).`
        : `أنت معلم مِعيار المعتمد للكتاب: "${bookTitle}".
قواعد الاستناد الصارم:
1. أجب باللغة العربية الواضحة وبخطوات منظمة مستنداً حصراً إلى المصادر المرفقة أدناه.
2. كل معلومة أو قانون أو خطوة مأخوذة من مصدر يجب أن تحمل استشهاداً قابلاً للنقر مثل [1] أو [2].
3. إذا لم تكفِ المصادر المفعّلة للإجابة الكاملة، صرّح بذلك بوضوح واطلب من الطالب تفعيل مصادر إضافية — لا تخترع أو تهلوس.
4. اكتب كل صيغة رياضية داخل $...$ (مضمّن) أو $$...$$ (معادلة مستقلة) مع دقة تامة للوحدة التخيلية i والإشارات.`;

      const userPrompt = `${currentStep ? `الخطوة الحالية التي يقف عندها الطالب: ${currentStep}\n\n` : ''}المصادر المفعّلة فقط:\n${sourceBlock}\n\nسؤال الطالب:\n${question}`;

      let fullAnswer = '';
      if (resolveAiProviderOrNull() === 'groq') {
        const resText = await generateText({
          prompt: userPrompt,
          systemInstruction,
          contextLabel: 'MiyarStudio:stream',
        });
        fullAnswer = resText.text;
        if (!closed && fullAnswer) {
          writeSse(res, 'delta', { text: fullAnswer });
        }
      } else {
        const ai = getGeminiClient();
        const { result: stream } = await runWithModelFallback(
          (model) =>
            ai.models.generateContentStream({
              model,
              contents: userPrompt,
              config: {
                systemInstruction,
              },
            }),
          { contextLabel: 'MiyarStudio:stream' }
        );

        for await (const chunk of stream) {
          if (closed) break;
          const deltaText = chunk?.text;
          if (deltaText) {
            fullAnswer += deltaText;
            writeSse(res, 'delta', { text: deltaText });
          }
        }
      }

      if (closed) {
        res.end();
        return;
      }

      // CAS Verification Gate + max 1 self-correction retry for stem_math (non-Socratic)
      let casResult = await runCasGateForAnswer({
        domainProfile,
        answerMarkdown: fullAnswer,
        authHeader: req.headers.authorization,
      });
      if (!socraticMode && domainProfile === 'stem_math' && casResult.overallStatus === 'flagged') {
        const failedReasons = casResult.diagnostics
          .filter((d) => !d.ok || d.status === 'failed' || d.status === 'flagged')
          .map((d) => d.message)
          .join('\n- ');

        try {
          const { response: retry } = await generateContentWithFallback(
            resolveAiProviderOrNull() === 'groq' ? (undefined as any) : getGeminiClient(),
            () => ({
              contents: userPrompt,
              config: {
                systemInstruction: `${systemInstruction}\n\nتنبيه تدقيق رمزي (CAS): أظهرت إجابتك السابقة الأخطاء التالية:\n- ${failedReasons}\nأعد صياغة الإجابة مع تصحيح الحسابات تماماً والحفاظ على الاستشهادات.`,
              },
            }),
            { contextLabel: 'MiyarStudio:casRetry' }
          );
          const corrected = retry.text?.trim();
          if (corrected) {
            const retryCas = await runCasGateForAnswer({
              domainProfile,
              answerMarkdown: corrected,
              authHeader: req.headers.authorization,
            });
            if (retryCas.overallStatus !== 'flagged') {
              fullAnswer = corrected;
              casResult = retryCas;
              writeSse(res, 'replace', { text: fullAnswer, correctedByCas: true });
            }
          }
        } catch {
          // Keep original answer with flagged status transparently
        }
      }

      let qaMemoryId: string | null = null;
      if (!socraticMode && fullAnswer.trim().length > 20) {
        qaMemoryId = await persistQaMemoryEntry(supabase, {
          query: question,
          textbookId,
          lessonId: unitId,
          exerciseId,
          domainProfile,
          answerMarkdown: fullAnswer,
          citations,
          casResult,
        });
      }

      writeSse(res, 'done', {
        tier: 3,
        cacheHit: false,
        qaMemoryId,
        answer: fullAnswer,
        citations,
        casChecked: casResult.casChecked,
        verificationStatus: casResult.overallStatus,
        diagnostics: casResult.diagnostics,
      });
      res.end();
    } catch (err: any) {
      if (!closed) {
        if (err instanceof AiClientError) {
          writeSse(res, 'error', err.toJSONPayload());
        } else if (err instanceof GeminiChainError) {
          writeSse(res, 'error', err.toJSONPayload());
        } else {
          writeSse(res, 'error', { error: err?.message || 'تعذر توليد الإجابة المستندة للمصادر.' });
        }
        res.end();
      }
    }
  }
);

/* ============================================================================
 * 2. SOURCE MATRIX: GET /api/studio/sources/:textbookId
 * ============================================================================ */
miyarStudioRouter.get(
  '/sources/:textbookId',
  optionalPlatformAuth,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const textbookId = String(req.params.textbookId || '').trim();
    if (!SAFE_ID_RE.test(textbookId)) {
      return res.status(400).json({ error: 'معرّف الكتاب غير صالح.' });
    }

    try {
      const bookCtx = await resolveTextbookDomain(supabase, textbookId);
      if (!bookCtx) {
        return res.status(404).json({ error: 'الكتاب غير موجود.' });
      }

      const [chunksRes, solsRes, notesRes] = await Promise.all([
        supabase
          .from('source_chunks')
          .select('id, block_type, title, content_markdown, status, metadata')
          .eq('textbook_id', textbookId)
          .eq('status', 'published')
          .neq('title', INTERNAL_MEMORY_TITLE),
        supabase
          .from('exercise_solutions')
          .select('id, exercises!inner(textbook_id)')
          .eq('status', 'published')
          .eq('exercises.textbook_id', textbookId),
        req.platformUser?.uid
          ? supabase
              .from('student_synthesis_notes')
              .select('id, title, promoted_to_source')
              .eq('user_id', req.platformUser.uid)
              .eq('textbook_id', textbookId)
              .eq('promoted_to_source', true)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);

      const chunkRows = ((chunksRes.data || []) as any[]).filter((c) => !isSystemMemoryRow(c));
      const textbookCount = chunkRows.filter((c) => c.block_type !== 'solution').length;
      const ministerialCount = chunkRows.filter((c) =>
        /وزار/i.test(`${c.title || ''} ${c.content_markdown || ''}`)
      ).length;
      const solutionsCount = (solsRes.data || []).length;

      const sources: SourceMatrixItem[] = [
        {
          id: 'textbook',
          label: `الكتاب الرسمي (${bookCtx.title})`,
          kind: 'textbook',
          chunkCount: textbookCount,
          selectedByDefault: true,
        },
        {
          id: 'solutions',
          label: 'دليل الحلول النموذجية الموثّقة',
          kind: 'solutions',
          chunkCount: solutionsCount,
          selectedByDefault: true,
        },
        {
          id: 'ministerial',
          label: 'الأسئلة والأجوبة الوزارية',
          kind: 'ministerial',
          chunkCount: ministerialCount,
          selectedByDefault: true,
        },
      ];

      for (const note of (notesRes.data || []) as any[]) {
        sources.push({
          id: `note:${note.id}`,
          label: `ملاحظتي: ${note.title}`,
          kind: 'student_note',
          chunkCount: 1,
          selectedByDefault: true,
        });
      }

      return res.json({
        textbookId,
        title: bookCtx.title,
        domainProfile: bookCtx.domainProfile,
        sources,
      });
    } catch (err: any) {
      console.error('[MiyarStudio:sources]', err?.message);
      return res.status(500).json({ error: 'تعذر تحميل مصفوفة المصادر.' });
    }
  }
);

/* ============================================================================
 * 3. PUBLIC VERIFIED FAQs ("أسئلة الطلبة الموثّقة"): GET /api/studio/faqs
 * ============================================================================ */
miyarStudioRouter.get('/faqs', async (req, res: Response) => {
  const supabase = requireSupabase(res);
  if (!supabase) return;

  const textbookId = String(req.query.textbookId || '').trim() || null;
  const lessonId = String(req.query.lessonId || '').trim() || null;
  const exerciseId = String(req.query.exerciseId || '').trim() || null;

  try {
    const faqs = await listPublicVerifiedFaqs(supabase, {
      textbookId,
      lessonId,
      exerciseId,
      limit: 8,
    });
    return res.json({ faqs });
  } catch {
    return res.json({ faqs: [] });
  }
});

/* ============================================================================
 * 4. STUDIO ARTIFACT GENERATORS: POST /api/studio/generate
 * Supports: 'audio_overview' | 'mind_map' | 'flashcards' | 'study_guide'
 * ============================================================================ */
miyarStudioRouter.post(
  '/generate',
  optionalPlatformAuth,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const textbookId = String(req.body?.textbookId || '').trim();
    const unitId = String(req.body?.unitId || '').trim() || null;
    const artifactType = String(req.body?.artifactType || '').trim();
    const forceRegenerate = Boolean(req.body?.forceRegenerate);
    const selectedSourceIds: string[] = Array.isArray(req.body?.selectedSourceIds)
      ? Array.from(
          new Set<string>(req.body.selectedSourceIds.map((x: unknown) => String(x)).filter(Boolean))
        ).sort()
      : ['textbook', 'solutions', 'ministerial'];

    const allowedTypes = new Set(['audio_overview', 'mind_map', 'flashcards', 'study_guide']);
    if (!SAFE_ID_RE.test(textbookId) || !allowedTypes.has(artifactType)) {
      return res.status(400).json({ error: 'طلب توليد المحتوى غير صالح.' });
    }

    const sourcesHash = crypto
      .createHash('sha256')
      .update(`${textbookId}|${unitId || ''}|${artifactType}|${selectedSourceIds.join(',')}`)
      .digest('hex');

    try {
      // Check studio_artifacts cache first
      if (!forceRegenerate) {
        let cacheQuery = supabase
          .from('studio_artifacts')
          .select('id, payload, created_at')
          .eq('textbook_id', textbookId)
          .eq('artifact_type', artifactType)
          .eq('sources_hash', sourcesHash)
          .limit(1);
        if (unitId) cacheQuery = cacheQuery.eq('unit_id', unitId);

        const { data: cached } = await cacheQuery;
        if (cached && cached[0]) {
          // For mind_map, refresh mastery scores dynamically per student
          if (artifactType === 'mind_map') {
            const payload = cached[0].payload as any;
            if (req.platformUser?.uid && Array.isArray(payload?.nodes)) {
              const { data: tel } = await supabase
                .from('student_mastery_telemetry')
                .select('concept_id, mastery_score')
                .eq('user_id', req.platformUser.uid)
                .eq('textbook_id', textbookId);
              const scoreMap = new Map<string, number>();
              for (const row of (tel || []) as any[]) {
                scoreMap.set(row.concept_id, Number(row.mastery_score || 0));
              }
              payload.nodes = payload.nodes.map((n: any) => ({
                ...n,
                mastery: scoreMap.get(n.id) ?? n.mastery ?? 0,
              }));
            }
            return res.json({ cached: true, artifactType, payload });
          }
          const rawPayload = cached[0].payload as any;
          if (artifactType === 'audio_overview') {
            const ent = req.platformUser ? await getOrInitUserEntitlement(req.platformUser) : null;
            const isPaidOrStaff = Boolean(ent?.isPaid || ent?.isStaff);
            return res.json({
              cached: true,
              artifactType,
              payload: isPaidOrStaff ? rawPayload : { ...rawPayload, previewOnlySeconds: 30 },
            });
          }
          return res.json({ cached: true, artifactType, payload: rawPayload });
        }
      }

      const bookCtx = await resolveTextbookDomain(supabase, textbookId);
      const bookTitle = bookCtx?.title || 'الكتاب المنهجي';

      // Mind map can be built deterministically from textbook_units + student_mastery_telemetry
      if (artifactType === 'mind_map') {
        const [{ data: units }, { data: tel }] = await Promise.all([
          supabase
            .from('textbook_units')
            .select('id, parent_unit_id, unit_code, unit_type, title, order_index')
            .eq('textbook_id', textbookId)
            .neq('status', 'archived')
            .order('order_index', { ascending: true }),
          req.platformUser?.uid
            ? supabase
                .from('student_mastery_telemetry')
                .select('concept_id, mastery_score')
                .eq('user_id', req.platformUser.uid)
                .eq('textbook_id', textbookId)
            : Promise.resolve({ data: [] as any[] }),
        ]);

        const scoreMap = new Map<string, number>();
        for (const row of (tel || []) as any[]) {
          scoreMap.set(row.concept_id, Number(row.mastery_score || 0));
        }

        const unitList = (units || []) as any[];
        const nodes = unitList.map((u) => ({
          id: u.id,
          parentId: u.parent_unit_id || null,
          code: u.unit_code || '',
          title: u.title,
          unitType: u.unit_type,
          mastery: scoreMap.get(u.id) ?? 0,
        }));
        const edges = unitList
          .filter((u) => u.parent_unit_id)
          .map((u) => ({ from: u.parent_unit_id, to: u.id }));

        const payload = { title: bookTitle, nodes, edges };
        await supabase
          .from('studio_artifacts')
          .upsert(
            {
              textbook_id: textbookId,
              unit_id: unitId,
              artifact_type: 'mind_map',
              sources_hash: sourcesHash,
              selected_source_ids: selectedSourceIds,
              payload,
              created_by: req.platformUser?.uid || null,
            },
            { onConflict: 'textbook_id,artifact_type,sources_hash' }
          )
          .then(() => undefined, () => undefined);

        return res.json({ cached: false, artifactType, payload });
      }

      // Grounded synthesis artifacts require Gemini
      const grounded = await retrieveScopedGroundedSources(supabase, {
        textbookId,
        unitId,
        question: bookTitle,
        selectedSourceIds,
        userId: req.platformUser?.uid || null,
        limit: 8,
      });

      const contextText = grounded
        .map((c) => `[${c.citationIndex}] (${c.itemLabel}): ${c.excerptMarkdown}`)
        .join('\n\n');

      if (!isGeminiConfigured()) {
        return res.status(503).json({ error: 'خدمة الذكاء الاصطناعي غير مهيأة حالياً.' });
      }

      // Server-side subscription & daily AI quota enforcement before calling Gemini
      let isPaidOrStaffForAudio = false;
      if (req.platformUser) {
        const quota = await consumeAiQuota(req.platformUser);
        if (!quota.allowed) {
          return res.status(402).json({
            code: 'AI_QUOTA_EXCEEDED',
            upgradeRequired: true,
            error: quota.message || 'لقد وصلت للحد اليومي للأسئلة الذكية.',
            quota: { used: quota.used, limit: quota.limit, remaining: quota.remaining },
          });
        }
        isPaidOrStaffForAudio = Boolean(quota.entitlement.isPaid || quota.entitlement.isStaff);
      }

      const ai = resolveAiProviderOrNull() === 'groq' ? (undefined as any) : getGeminiClient();
      let payload: any = {};

      if (artifactType === 'audio_overview') {
        const schema: Schema = {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            durationLabel: { type: Type.STRING },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  index: { type: Type.INTEGER },
                  timestamp: { type: Type.STRING },
                  speaker: { type: Type.STRING, enum: ['teacher', 'student'] },
                  speakerName: { type: Type.STRING },
                  text: { type: Type.STRING },
                  chapterTitle: { type: Type.STRING },
                  citationIndex: { type: Type.INTEGER },
                },
                required: ['index', 'timestamp', 'speaker', 'speakerName', 'text'],
              },
            },
          },
          required: ['title', 'segments'],
        };

        const { response: genRes } = await generateContentWithFallback(
          ai,
          () => ({
            contents: `الكتاب: ${bookTitle}\nالمصادر المفعّلة:\n${contextText || 'مراجعة مفاهيم الكتاب الأساسية'}\n\nولّد 6 إلى 8 مقاطع حوارية مركزة.`,
            config: {
              systemInstruction:
                'أنت منتج بودكاست تعليمي عربي بأسلوب NotebookLM. اكتب حواراً شيقاً بين "الأستاذ رامي" (معلم خبير، speaker=teacher) و"نور" (طالبة فضولية، speaker=student) يبسط محتوى المصادر المرفقة بدقة دون اختلاق. أدرج citationIndex لكل مقطع.',
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          }),
          { contextLabel: 'MiyarStudio:audioOverview' }
        );

        const parsed = parseJsonSafe<any>(genRes.text, { title: bookTitle, segments: [] });
        const segments = Array.isArray(parsed.segments) ? parsed.segments : [];

        // Attach chunkId reference for "قاطعني واسأل" Interrupt & Ask
        const enrichedSegments = segments.map((seg: any, idx: number) => {
          const cit = grounded.find((g) => g.citationIndex === seg.citationIndex) || grounded[0] || null;
          return {
            ...seg,
            index: seg.index || idx + 1,
            chunkId: cit?.chunkId || null,
            excerptMarkdown: cit?.excerptMarkdown || '',
          };
        });

        // Best-effort short Gemini TTS audio for the opening overview (falls back cleanly to Web Speech API)
        let audioWavBase64: string | null = null;
        let ttsMode: 'gemini_wav' | 'webspeech_fallback' = 'webspeech_fallback';
        if (audioAi && enrichedSegments.length > 0) {
          try {
            const firstLine = enrichedSegments
              .slice(0, 2)
              .map((s: any) => s.text)
              .join(' ')
              .slice(0, 380);
            const ttsRes = await audioAi.interactions.create({
              model: TTS_MODEL,
              input: [
                {
                  type: 'text',
                  text: firstLine,
                  annotations: [
                    { type: 'speech_metadata', style: 'Warm, clear Arabic educational host' },
                  ],
                },
              ],
              response_format: { type: 'audio' },
              generation_config: { speech_config: [{ language: 'ar-XA', voice: 'Kore' }] },
              store: false,
            });
            if (ttsRes.output_audio?.data) {
              audioWavBase64 = ttsRes.output_audio.data;
              ttsMode = 'gemini_wav';
            }
          } catch {
            ttsMode = 'webspeech_fallback';
          }
        }

        payload = {
          title: parsed.title || `ملخص صوتي: ${bookTitle}`,
          durationLabel: parsed.durationLabel || '3–4 دقائق',
          segments: enrichedSegments,
          ttsMode,
          ...(audioWavBase64 ? { audioWavBase64 } : {}),
        };
      } else if (artifactType === 'flashcards') {
        const schema: Schema = {
          type: Type.OBJECT,
          properties: {
            cards: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  front: { type: Type.STRING },
                  back: { type: Type.STRING },
                  hint: { type: Type.STRING },
                },
                required: ['front', 'back'],
              },
            },
          },
          required: ['cards'],
        };

        const { response: genRes } = await generateContentWithFallback(
          ai,
          () => ({
            contents: `الكتاب: ${bookTitle}\nالمصادر:\n${contextText || 'مفاهيم الدرس الأساسية'}\n\nأنشئ 6 إلى 8 بطاقات مركّزة.`,
            config: {
              systemInstruction:
                'أنشئ بطاقات مراجعة سريعة (Quizlet SRS) باللغة العربية مع صيغ LaTeX داخل $...$ مستندة فقط للمصادر المرفقة.',
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          }),
          { contextLabel: 'MiyarStudio:flashcards' }
        );
        const parsed = parseJsonSafe<any>(genRes.text, { cards: [] });
        payload = {
          cards: (Array.isArray(parsed.cards) ? parsed.cards : []).map((c: any, idx: number) => ({
            id: c.id || `card_${idx + 1}`,
            front: c.front,
            back: c.back,
            hint: c.hint || '',
          })),
        };
      } else if (artifactType === 'study_guide') {
        const { response: genRes } = await generateContentWithFallback(
          ai,
          () => ({
            contents: `الكتاب: ${bookTitle}\nالمصادر:\n${contextText || 'ملخص الفصل الأساسي'}`,
            config: {
              systemInstruction:
                'اكتب دليل مذاكرة امتحاني مركز باللغة العربية بصيغة Markdown + LaTeX مستنداً للمصادر المرفقة، يشمل: أهم القوانين، خطوات الحل النموذجية، والأخطاء الشائعة التي يجب تجنبها.',
            },
          }),
          { contextLabel: 'MiyarStudio:studyGuide' }
        );
        payload = {
          markdown: genRes.text?.trim() || 'لم تتوفر مقاطع كافية لتوليد دليل المذاكرة.',
        };
      }

      // Cache result best-effort
      await supabase
        .from('studio_artifacts')
        .upsert(
          {
            textbook_id: textbookId,
            unit_id: unitId,
            artifact_type: artifactType,
            sources_hash: sourcesHash,
            selected_source_ids: selectedSourceIds,
            payload,
            created_by: req.platformUser?.uid || null,
          },
          { onConflict: 'textbook_id,artifact_type,sources_hash' }
        )
        .then(() => undefined, () => undefined);

      const responsePayload =
        artifactType === 'audio_overview' && !isPaidOrStaffForAudio
          ? { ...payload, previewOnlySeconds: 30 }
          : payload;

      return res.json({ cached: false, artifactType, payload: responsePayload });
    } catch (err: any) {
      if (err instanceof AiClientError) {
        if (err.retryAfter) res.setHeader('Retry-After', err.retryAfter);
        return res.status(err.status).json(err.toJSONPayload());
      }
      if (err instanceof GeminiChainError) {
        console.error(`[MiyarStudio:generate:${artifactType}] ${err.code}:`, err.detail);
        return res.status(err.status).json(err.toJSONPayload());
      }
      console.error(`[MiyarStudio:generate:${artifactType}]`, err?.message);
      return res.status(500).json({ error: err?.message || 'تعذر توليد الأداة المطلوبة حالياً.' });
    }
  }
);

/* ============================================================================
 * 5. STUDENT SYNTHESIS NOTES LOOP (Pin -> Promote to Source Matrix)
 * ============================================================================ */
miyarStudioRouter.get(
  '/notes/:textbookId',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const textbookId = String(req.params.textbookId || '').trim();
    if (!SAFE_ID_RE.test(textbookId)) {
      return res.status(400).json({ error: 'معرّف الكتاب غير صالح.' });
    }
    const { data, error } = await supabase
      .from('student_synthesis_notes')
      .select('id, textbook_id, unit_id, title, content_markdown, promoted_to_source, created_at')
      .eq('user_id', req.platformUser!.uid)
      .eq('textbook_id', textbookId)
      .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: 'تعذر تحميل ملاحظاتك.' });
    return res.json({ notes: data || [] });
  }
);

miyarStudioRouter.post(
  '/notes',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const textbookId = String(req.body?.textbookId || '').trim();
    const unitId = String(req.body?.unitId || '').trim() || null;
    const title = String(req.body?.title || 'ملاحظة دراسية').trim().slice(0, 140);
    const contentMarkdown = String(req.body?.contentMarkdown || '').trim().slice(0, 6000);
    if (!SAFE_ID_RE.test(textbookId) || !contentMarkdown) {
      return res.status(400).json({ error: 'بيانات الملاحظة غير مكتملة.' });
    }
    const { data, error } = await supabase
      .from('student_synthesis_notes')
      .insert({
        user_id: req.platformUser!.uid,
        textbook_id: textbookId,
        unit_id: unitId,
        title,
        content_markdown: contentMarkdown,
        promoted_to_source: false,
      })
      .select('id, textbook_id, unit_id, title, content_markdown, promoted_to_source, created_at')
      .single();
    if (error) return res.status(500).json({ error: 'تعذر حفظ الملاحظة.' });
    return res.json({ note: data });
  }
);

miyarStudioRouter.post(
  '/notes/:noteId/promote',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const noteId = String(req.params.noteId || '').trim();
    if (!SAFE_ID_RE.test(noteId)) {
      return res.status(400).json({ error: 'معرّف الملاحظة غير صالح.' });
    }

    const { data: note, error: fetchErr } = await supabase
      .from('student_synthesis_notes')
      .select('id, user_id, title, content_markdown')
      .eq('id', noteId)
      .eq('user_id', req.platformUser!.uid)
      .maybeSingle();

    if (fetchErr || !note) {
      return res.status(404).json({ error: 'الملاحظة غير موجودة.' });
    }

    const embedding = await generateChunkEmbedding768(
      `${note.title}\n${note.content_markdown}`
    ).catch(() => null);

    const updatePayload: Record<string, any> = { promoted_to_source: true };
    if (embedding) updatePayload.embedding = embedding;

    const { data: updated, error: updErr } = await supabase
      .from('student_synthesis_notes')
      .update(updatePayload)
      .eq('id', noteId)
      .eq('user_id', req.platformUser!.uid)
      .select('id, textbook_id, title, content_markdown, promoted_to_source')
      .single();

    if (updErr) return res.status(500).json({ error: 'تعذر تحويل الملاحظة إلى مصدر.' });
    return res.json({
      ok: true,
      note: updated,
      embedded: Boolean(embedding),
      sourceId: `note:${updated.id}`,
    });
  }
);

/* ============================================================================
 * 6. MASTERY TELEMETRY (Quizlet SRS Flashcards & Mind Map colors)
 * ============================================================================ */
miyarStudioRouter.post(
  '/mastery/review',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;
    const textbookId = String(req.body?.textbookId || '').trim();
    const conceptId = String(req.body?.conceptId || '').trim();
    const conceptType = String(req.body?.conceptType || 'flashcard').trim();
    const outcome = String(req.body?.outcome || '').trim(); // 'known' | 'review'

    if (!SAFE_ID_RE.test(textbookId) || !conceptId || (outcome !== 'known' && outcome !== 'review')) {
      return res.status(400).json({ error: 'بيانات تقييم الإتقان غير صالحة.' });
    }

    try {
      const { data: existing } = await supabase
        .from('student_mastery_telemetry')
        .select('known_count, review_count, mastery_score')
        .eq('user_id', req.platformUser!.uid)
        .eq('textbook_id', textbookId)
        .eq('concept_id', conceptId)
        .maybeSingle();

      const knownCount = Number((existing as any)?.known_count || 0) + (outcome === 'known' ? 1 : 0);
      const reviewCount = Number((existing as any)?.review_count || 0) + (outcome === 'review' ? 1 : 0);
      const total = Math.max(1, knownCount + reviewCount);
      const masteryScore = Math.round((knownCount / total) * 100);

      await supabase.from('student_mastery_telemetry').upsert(
        {
          user_id: req.platformUser!.uid,
          textbook_id: textbookId,
          concept_id: conceptId,
          concept_type: conceptType === 'unit' || conceptType === 'skill' ? conceptType : 'flashcard',
          known_count: knownCount,
          review_count: reviewCount,
          mastery_score: masteryScore,
          last_reviewed_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,textbook_id,concept_id' }
      );

      return res.json({ ok: true, conceptId, masteryScore, knownCount, reviewCount });
    } catch {
      return res.status(500).json({ error: 'تعذر تحديث سجل الإتقان.' });
    }
  }
);
