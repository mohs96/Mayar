import express, { Response } from 'express';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import { INTERNAL_MEMORY_TITLE, isSystemMemoryRow } from '../lib/learningMemory';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import {
  createSignedDownloadWithDriver,
} from '../lib/storageDriver';
import {
  resolveSupabaseObjectPath,
  SUPABASE_STORAGE_BUCKET,
} from '../lib/supabaseStorage';
import { extractMathSignature } from '../lib/mathSafeNormalizer';
import { verifySolutionWithCas } from '../lib/casVerifier';
import {
  EMBEDDING_MODEL,
  extractSolutionsPagesWithVision,
  extractTextbookPagesWithVision,
  generateChunkEmbedding768,
  matchSolutionToExercise,
  type ExistingExerciseCandidate,
  type VisionPageInput,
} from '../lib/visionIngestion';
import { GeminiChainError } from '../lib/aiModels';
import type { DomainProfile } from '../../shared/curriculumTypes';

export const cortexIngestionRouter = express.Router();

const staffOnly = [authenticatePlatformUser, requirePlatformRoles(['admin', 'teacher'])];
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const SAFE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireSupabase(res: Response) {
  const client = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: 'اتصال Supabase غير مهيأ على الخادم.',
      debugCode: 'SUPABASE_NOT_CONFIGURED',
    });
    return null;
  }
  return client;
}

function sendIngestionError(res: Response, err: any, fallback: string, ctx: string) {
  if (err instanceof GeminiChainError) {
    console.error(`[CortexIngestion:${ctx}] ${err.code} (${err.status}):`, err.detail);
    return res.status(err.status).json({
      ...err.toJSONPayload(),
      debugCode: err.code,
    });
  }
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  if (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === '42703' ||
    /does not exist|could not find/i.test(msg)
  ) {
    return res.status(503).json({
      error:
        'جداول أو أعمدة الاستيعاب البصري غير مكتملة بعد. يرجى تنفيذ ملف الترحيل 0010_vision_ingestion_and_audit.sql في Supabase SQL Editor.',
      debugCode: 'INGESTION_SCHEMA_MISSING',
    });
  }
  console.error(`[CortexIngestion:${ctx}]`, { code: code || 'ERR', msg: msg.slice(0, 180) });
  return res.status(500).json({
    error: msg && msg.length < 220 && /[\u0600-\u06FF]/.test(msg) ? msg : fallback,
    debugCode: code || 'INGESTION_ERROR',
  });
}

function normalizePageInputs(rawPages: unknown): VisionPageInput[] {
  if (!Array.isArray(rawPages)) return [];
  const validMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const out: VisionPageInput[] = [];
  for (const item of rawPages.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const pageNumber = Math.max(1, Math.round(Number(obj.pageNumber || 1)));
    const mimeRaw = String(obj.mimeType || 'image/jpeg').trim().toLowerCase();
    const mimeType = (validMimes.has(mimeRaw) ? mimeRaw : 'image/jpeg') as VisionPageInput['mimeType'];
    const dataBase64 = String(obj.dataBase64 || obj.dataUrl || '').trim();
    if (!dataBase64 || dataBase64.length < 40) continue;
    out.push({ pageNumber, mimeType, dataBase64 });
  }
  return out;
}

async function resolveStorageKeyFromFileId(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  fileId: string
): Promise<{ storageKey: string; fileName: string; mimeType: string } | null> {
  if (!SAFE_UUID_RE.test(fileId)) return null;
  const { data } = await supabase
    .from('educational_files')
    .select('id, original_filename, mime_type, r2_object_key, r2_bucket, storage_provider')
    .eq('id', fileId)
    .maybeSingle();
  if (!data) return null;
  const rawKey = String((data as any).r2_object_key || '').trim();
  if (!rawKey) return null;
  return {
    storageKey: resolveSupabaseObjectPath(rawKey),
    fileName: String((data as any).original_filename || 'document.pdf'),
    mimeType: String((data as any).mime_type || 'application/pdf').toLowerCase(),
  };
}

async function resolveTextbookContext(supabase: NonNullable<ReturnType<typeof getSupabaseAdminClient>>, textbookId: string) {
  if (!SAFE_UUID_RE.test(textbookId)) return null;
  const { data: book } = await supabase
    .from('textbooks')
    .select('id, title, subject_id, grade_id')
    .eq('id', textbookId)
    .maybeSingle();
  if (!book) return null;

  let domainProfile: DomainProfile = 'stem_math';
  if ((book as any).subject_id) {
    const { data: subj } = await supabase
      .from('subjects')
      .select('domain_profile')
      .eq('id', (book as any).subject_id)
      .maybeSingle();
    if (subj?.domain_profile) {
      domainProfile = subj.domain_profile as DomainProfile;
    }
  }
  return { textbook: book as { id: string; title: string; subject_id?: string | null }, domainProfile };
}

/**
 * POST /api/cortex/ingest/upload (DEPRECATED / RETIRED)
 * Raw base64 uploads through serverless routes hit Vercel 4.5MB payload limits.
 * All uploads MUST go through the unified direct-to-Supabase signed upload flow.
 */
cortexIngestionRouter.post(
  '/ingest/upload',
  ...staffOnly,
  (_req: PlatformAuthenticatedRequest, res: Response) => {
    return res.status(410).json({
      code: 'USE_UNIFIED_UPLOAD',
      error:
        'تم إيقاف الرفع المباشر عبر هذا المسار. استخدم مسار الرفع الموحّد إلى Supabase Storage (/api/educational-files/presign-upload ثم PUT المباشر ثم /api/educational-files/confirm-upload).',
    });
  }
);

/**
 * GET /api/cortex/ingest/file-url?key=... OR ?fileId=...
 * Returns a short-lived signed preview URL for side-by-side audit PDF/image viewing or client-side rendering.
 */
cortexIngestionRouter.get(
  '/ingest/file-url',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const fileId = String(req.query.fileId || '').trim();
    let key = String(req.query.key || '').trim();
    let hintMimeType: string | undefined;
    let hintFileName: string | undefined;

    if (fileId) {
      if (!SAFE_UUID_RE.test(fileId)) {
        return res.status(400).json({ error: 'معرّف الملف (fileId) غير صالح.' });
      }
      const resolved = await resolveStorageKeyFromFileId(supabase, fileId);
      if (!resolved) {
        return res.status(404).json({ error: 'الملف غير موجود في مكتبة الملفات.' });
      }
      key = resolved.storageKey;
      hintMimeType = resolved.mimeType;
      hintFileName = resolved.fileName;
    }

    if (!key || key.length > 500 || key.includes('..')) {
      return res.status(400).json({ error: 'مفتاح الملف غير صالح.' });
    }

    try {
      const mimeType =
        hintMimeType ||
        (/\.png$/i.test(key)
          ? 'image/png'
          : /\.webp$/i.test(key)
            ? 'image/webp'
            : /\.(jpg|jpeg)$/i.test(key)
              ? 'image/jpeg'
              : 'application/pdf');
      const fileName = hintFileName || key.split('/').pop() || 'document.pdf';
      const signed = await createSignedDownloadWithDriver(supabase, {
        objectKey: key,
        fileName,
        mimeType,
        disposition: 'inline',
        expiresInSeconds: 1800,
      });
      return res.json({
        url: signed.url,
        provider: signed.provider,
        storageKey: resolveSupabaseObjectPath(key),
        fileName,
        mimeType,
        expiresInSeconds: 1800,
      });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر توليد رابط معاينة الملف.', 'file-url');
    }
  }
);

/**
 * POST /api/cortex/ingest/textbook
 * Mode A: Extract units, problem sets, exercises, and grounded source_chunks from rendered page images
 * (or directly downloaded image bytes from Supabase Storage via storageKey/fileId).
 */
cortexIngestionRouter.post(
  '/ingest/textbook',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const textbookId = String(req.body?.textbookId || '').trim();
    if (!SAFE_UUID_RE.test(textbookId)) {
      return res.status(400).json({ error: 'معرّف الكتاب غير صالح (يجب أن يكون بصيغة UUID).' });
    }

    const fileId = String(req.body?.fileId || '').trim() || null;
    if (fileId && !SAFE_UUID_RE.test(fileId)) {
      return res.status(400).json({ error: 'معرّف الملف (fileId) غير صالح.' });
    }

    let sourceStorageKey =
      resolveSupabaseObjectPath(String(req.body?.storageKey || req.body?.sourceStorageKey || '').trim()) || null;
    let sourceFileName = String(req.body?.sourceFileName || '').trim() || null;
    let pages = normalizePageInputs(req.body?.pages);
    const publishImmediately = Boolean(req.body?.publishImmediately);

    try {
      if (!sourceStorageKey && fileId) {
        const resolved = await resolveStorageKeyFromFileId(supabase, fileId);
        if (resolved) {
          sourceStorageKey = resolved.storageKey;
          if (!sourceFileName) sourceFileName = resolved.fileName;
        }
      }

      // If client did not send pre-rendered page images, try downloading directly from Supabase Storage
      if (!pages.length && sourceStorageKey) {
        const cleanPath = resolveSupabaseObjectPath(sourceStorageKey);
        const { data: blob, error: dlErr } = await supabase.storage
          .from(SUPABASE_STORAGE_BUCKET)
          .download(cleanPath);
        if (dlErr || !blob) {
          return res.status(404).json({
            error: 'تعذر تحميل الملف من Supabase Storage. تأكد من صحة storageKey أو أعد رفع الملف.',
            debugCode: 'STORAGE_DOWNLOAD_FAILED',
          });
        }
        const mime = String(blob.type || '').toLowerCase();
        if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
          const buf = Buffer.from(await blob.arrayBuffer());
          pages = [
            {
              pageNumber: Math.max(1, Number(req.body?.pageStart || 1)),
              mimeType: mime as VisionPageInput['mimeType'],
              dataBase64: `data:${mime};base64,${buf.toString('base64')}`,
            },
          ];
        } else {
          return res.status(400).json({
            code: 'PDF_RENDER_REQUIRED',
            error:
              'يرجى إرسال دفعات صفحات PDF المصوّرة (pages) ضمن النطاق المطلوب (pageStart..pageEnd) لضمان دقة الرؤية البصرية وتفادي حد 4.5MB على Vercel.',
          });
        }
      }

      if (!pages.length) {
        return res.status(400).json({ error: 'يرجى إرسال صورة صفحة واحدة على الأقل أو تمرير storageKey/fileId.' });
      }

      const ctx = await resolveTextbookContext(supabase, textbookId);
      if (!ctx) {
        return res.status(404).json({ error: 'الكتاب المحدد غير موجود.' });
      }

      const extraction = await extractTextbookPagesWithVision({
        pages,
        textbookTitle: ctx.textbook.title,
        domainProfile: ctx.domainProfile,
      });

      // Load existing units & problem sets to avoid duplicates across page batches
      const [{ data: existingUnits }, { data: existingSets }] = await Promise.all([
        supabase
          .from('textbook_units')
          .select('id, unit_code, title, parent_unit_id, unit_type')
          .eq('textbook_id', textbookId),
        supabase
          .from('problem_sets')
          .select('id, unit_id, title')
          .eq('textbook_id', textbookId),
      ]);

      const unitByCode = new Map<string, string>();
      const unitByTitle = new Map<string, string>();
      for (const u of (existingUnits || []) as any[]) {
        if (u.unit_code) unitByCode.set(String(u.unit_code).trim().toLowerCase(), u.id);
        unitByTitle.set(String(u.title || '').trim().toLowerCase(), u.id);
      }

      const setByKey = new Map<string, string>();
      for (const ps of (existingSets || []) as any[]) {
        setByKey.set(`${ps.unit_id}::${String(ps.title || '').trim().toLowerCase()}`, ps.id);
      }

      let insertedUnits = 0;
      let insertedSets = 0;
      let insertedExercises = 0;
      let insertedChunks = 0;

      // Insert Units (chapters first, then lessons/topics)
      const sortedUnits = [...extraction.units].sort((a, b) =>
        a.unitType === 'chapter' && b.unitType !== 'chapter' ? -1 : a.unitType !== 'chapter' && b.unitType === 'chapter' ? 1 : 0
      );

      let fallbackUnitId: string | null = (existingUnits?.[0] as any)?.id || null;

      for (let idx = 0; idx < sortedUnits.length; idx++) {
        const u = sortedUnits[idx];
        const titleKey = String(u.title || '').trim().toLowerCase();
        const codeKey = u.code ? String(u.code).trim().toLowerCase() : '';
        if (!titleKey) continue;

        const existingId = (codeKey && unitByCode.get(codeKey)) || unitByTitle.get(titleKey);
        if (existingId) {
          if (!fallbackUnitId) fallbackUnitId = existingId;
          continue;
        }

        const parentId = u.parentCode
          ? unitByCode.get(String(u.parentCode).trim().toLowerCase()) || null
          : null;

        const { data: createdUnit, error: unitErr } = await supabase
          .from('textbook_units')
          .insert({
            textbook_id: textbookId,
            parent_unit_id: parentId,
            unit_code: u.code || null,
            unit_type: u.unitType,
            title: u.title.trim(),
            summary: u.summary || null,
            page_start: u.pageStart ?? null,
            page_end: u.pageEnd ?? null,
            is_enrichment: Boolean(u.isEnrichmentOnly),
            source_storage_key: sourceStorageKey,
            order_index: (existingUnits?.length || 0) + insertedUnits + 1,
            status: 'published',
          })
          .select('id')
          .single();

        if (!unitErr && createdUnit?.id) {
          insertedUnits++;
          unitByTitle.set(titleKey, createdUnit.id);
          if (codeKey) unitByCode.set(codeKey, createdUnit.id);
          if (!fallbackUnitId) fallbackUnitId = createdUnit.id;
        }
      }

      // Ensure at least one fallback unit exists if exercises or problem sets were extracted on a page without headers
      if (!fallbackUnitId && (extraction.problemSets.length > 0 || extraction.exercises.length > 0)) {
        const { data: autoUnit } = await supabase
          .from('textbook_units')
          .insert({
            textbook_id: textbookId,
            unit_type: 'chapter',
            title: 'وحدة مستخرجة تلقائياً',
            source_storage_key: sourceStorageKey,
            order_index: 1,
            status: 'published',
          })
          .select('id')
          .single();
        if (autoUnit?.id) {
          fallbackUnitId = autoUnit.id;
          insertedUnits++;
        }
      }

      // Insert Problem Sets
      const getOrCreateProblemSet = async (unitId: string, title: string, setType = 'exercises') => {
        const key = `${unitId}::${title.trim().toLowerCase()}`;
        const existing = setByKey.get(key);
        if (existing) return existing;
        const { data: ps } = await supabase
          .from('problem_sets')
          .insert({
            unit_id: unitId,
            textbook_id: textbookId,
            title: title.trim(),
            set_type: setType,
            order_index: setByKey.size + 1,
            status: 'published',
          })
          .select('id')
          .single();
        if (ps?.id) {
          setByKey.set(key, ps.id);
          insertedSets++;
          return ps.id as string;
        }
        return null;
      };

      for (const ps of extraction.problemSets) {
        const targetUnitId =
          (ps.unitCode && unitByCode.get(String(ps.unitCode).trim().toLowerCase())) ||
          (ps.unitTitle && unitByTitle.get(String(ps.unitTitle).trim().toLowerCase())) ||
          fallbackUnitId;
        if (!targetUnitId || !ps.title?.trim()) continue;
        await getOrCreateProblemSet(targetUnitId, ps.title, ps.setType || 'exercises');
      }

      // Insert Exercises
      for (let i = 0; i < extraction.exercises.length; i++) {
        const ex = extraction.exercises[i];
        if (!ex.statementLatex?.trim()) continue;
        const targetUnitId =
          (ex.unitCode && unitByCode.get(String(ex.unitCode).trim().toLowerCase())) ||
          fallbackUnitId;
        if (!targetUnitId) continue;

        const setTitle = ex.problemSetTitle?.trim() || (ex.isMinisterial ? 'أسئلة وزارية' : `تمارين ص ${ex.pageNumber || pages[0].pageNumber}`);
        const psId = await getOrCreateProblemSet(targetUnitId, setTitle, ex.isMinisterial ? 'ministerial' : 'exercises');
        if (!psId) continue;

        const code = ex.subPart ? `${ex.number} (${ex.subPart})` : `${ex.number}`;
        const sig = extractMathSignature(ex.statementLatex).signature || null;

        const { error: exErr } = await supabase.from('exercises').insert({
          problem_set_id: psId,
          unit_id: targetUnitId,
          textbook_id: textbookId,
          exercise_code: code,
          sub_part: ex.subPart || null,
          source_page_number: ex.pageNumber ?? pages[0].pageNumber,
          source_storage_key: sourceStorageKey,
          normalized_signature: sig,
          title: ex.title || `تمرين ${code}`,
          statement: ex.statementLatex,
          difficulty: ex.difficulty || 'medium',
          is_ministerial: Boolean(ex.isMinisterial),
          source_year: ex.sourceYear ?? null,
          source_round: ex.sourceRound || null,
          tags: ex.isMinisterial ? ['وزاري'] : [],
          order_index: i + 1,
          status: publishImmediately ? 'published' : 'draft',
        });
        if (!exErr) insertedExercises++;
      }

      // Insert Source Chunks (pending audit unless explicitly approved)
      for (const chunk of extraction.sourceChunks) {
        if (!chunk.contentMarkdown?.trim()) continue;
        const targetUnitId =
          (chunk.unitCode && unitByCode.get(String(chunk.unitCode).trim().toLowerCase())) ||
          fallbackUnitId;

        const verificationStatus =
          ctx.domainProfile === 'life_sciences' || ctx.domainProfile === 'languages_humanities'
            ? 'text_review'
            : 'pending';

        const { error: chErr } = await supabase.from('source_chunks').insert({
          textbook_id: textbookId,
          unit_id: targetUnitId,
          source_storage_key: sourceStorageKey,
          page_number: chunk.pageNumber ?? pages[0].pageNumber,
          block_type: chunk.blockType || 'explanation',
          title: chunk.title || null,
          content_markdown: chunk.contentMarkdown,
          verification_status: verificationStatus,
          verification_log: [
            {
              check: 'vision_ocr',
              status: 'passed',
              ok: true,
              message: `تم الاستخراج البصري عبر ${extraction.modelUsed} من الصفحة ${chunk.pageNumber ?? pages[0].pageNumber}.`,
            },
          ],
          status: publishImmediately ? 'published' : 'draft',
          created_by: req.platformUser?.uid || null,
          metadata: { sourceFileName, modelUsed: extraction.modelUsed },
        });
        if (!chErr) insertedChunks++;
      }

      // Track job record best-effort
      await supabase
        .from('ingestion_jobs')
        .insert({
          mode: 'textbook',
          textbook_id: textbookId,
          source_file_name: sourceFileName,
          source_storage_key: sourceStorageKey,
          page_start: Math.min(...pages.map((p) => p.pageNumber)),
          page_end: Math.max(...pages.map((p) => p.pageNumber)),
          status: 'completed',
          summary: {
            pagesProcessed: pages.length,
            insertedUnits,
            insertedSets,
            insertedExercises,
            insertedChunks,
            modelUsed: extraction.modelUsed,
          },
          created_by: req.platformUser?.uid || null,
        })
        .then(() => undefined, () => undefined);

      return res.json({
        ok: true,
        modelUsed: extraction.modelUsed,
        pagesProcessed: pages.map((p) => p.pageNumber),
        summary: {
          insertedUnits,
          insertedSets,
          insertedExercises,
          insertedChunks,
        },
        extracted: {
          unitsCount: extraction.units.length,
          problemSetsCount: extraction.problemSets.length,
          exercisesCount: extraction.exercises.length,
          sourceChunksCount: extraction.sourceChunks.length,
        },
      });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر تنفيذ التفكيك البصري لصفحات الكتاب.', 'ingest.textbook');
    }
  }
);

/**
 * POST /api/cortex/ingest/solutions
 * Mode B: Split uploaded solution manual PDF/images, auto-match to existing exercises,
 * create draft exercises under "بنك الأسئلة الوزارية والإثرائية" if unmatched,
 * and run the Neuro-Symbolic CAS Verification Gate.
 */
cortexIngestionRouter.post(
  '/ingest/solutions',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const textbookId = String(req.body?.textbookId || '').trim();
    if (!SAFE_UUID_RE.test(textbookId)) {
      return res.status(400).json({ error: 'معرّف الكتاب غير صالح (يجب أن يكون بصيغة UUID).' });
    }

    const unitId = String(req.body?.unitId || '').trim() || null;
    if (unitId && !SAFE_UUID_RE.test(unitId)) {
      return res.status(400).json({ error: 'معرّف الفصل (unitId) غير صالح.' });
    }

    const fileId = String(req.body?.fileId || '').trim() || null;
    if (fileId && !SAFE_UUID_RE.test(fileId)) {
      return res.status(400).json({ error: 'معرّف الملف (fileId) غير صالح.' });
    }

    let sourceStorageKey =
      resolveSupabaseObjectPath(String(req.body?.storageKey || req.body?.sourceStorageKey || '').trim()) || null;
    let sourceFileName = String(req.body?.sourceFileName || '').trim() || null;
    let pages = normalizePageInputs(req.body?.pages);

    try {
      if (!sourceStorageKey && fileId) {
        const resolved = await resolveStorageKeyFromFileId(supabase, fileId);
        if (resolved) {
          sourceStorageKey = resolved.storageKey;
          if (!sourceFileName) sourceFileName = resolved.fileName;
        }
      }

      if (!pages.length && sourceStorageKey) {
        const cleanPath = resolveSupabaseObjectPath(sourceStorageKey);
        const { data: blob, error: dlErr } = await supabase.storage
          .from(SUPABASE_STORAGE_BUCKET)
          .download(cleanPath);
        if (dlErr || !blob) {
          return res.status(404).json({
            error: 'تعذر تحميل ملف الحلول من Supabase Storage.',
            debugCode: 'STORAGE_DOWNLOAD_FAILED',
          });
        }
        const mime = String(blob.type || '').toLowerCase();
        if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
          const buf = Buffer.from(await blob.arrayBuffer());
          pages = [
            {
              pageNumber: Math.max(1, Number(req.body?.pageStart || 1)),
              mimeType: mime as VisionPageInput['mimeType'],
              dataBase64: `data:${mime};base64,${buf.toString('base64')}`,
            },
          ];
        } else {
          return res.status(400).json({
            code: 'PDF_RENDER_REQUIRED',
            error:
              'يرجى إرسال دفعات صفحات PDF المصوّرة (pages) ضمن النطاق المطلوب لضمان دقة استخراج الحلول وتفادي حد 4.5MB على Vercel.',
          });
        }
      }

      if (!pages.length) {
        return res.status(400).json({ error: 'يرجى إرسال صورة صفحة حلول واحدة على الأقل.' });
      }

      const ctx = await resolveTextbookContext(supabase, textbookId);
      if (!ctx) {
        return res.status(404).json({ error: 'الكتاب المحدد غير موجود.' });
      }

      let unitTitle: string | null = null;
      if (unitId) {
        const { data: uRow } = await supabase
          .from('textbook_units')
          .select('title')
          .eq('id', unitId)
          .maybeSingle();
        unitTitle = uRow?.title || null;
      }

      const extraction = await extractSolutionsPagesWithVision({
        pages,
        textbookTitle: ctx.textbook.title,
        unitTitle,
        domainProfile: ctx.domainProfile,
      });

      // Load candidate exercises for auto-matching
      let exQuery = supabase
        .from('exercises')
        .select('id, unit_id, problem_set_id, exercise_code, sub_part, source_page_number, title, statement, normalized_signature')
        .eq('textbook_id', textbookId)
        .neq('status', 'archived');
      if (unitId) exQuery = exQuery.eq('unit_id', unitId);

      const { data: candidateRows } = await exQuery.limit(500);
      const candidates = (candidateRows || []) as ExistingExerciseCandidate[];

      // Helper to locate/create "بنك الأسئلة الوزارية والإثرائية"
      let extraBankSetId: string | null = null;
      let extraBankUnitId: string | null = unitId;
      const ensureExtraBankProblemSet = async () => {
        if (extraBankSetId && extraBankUnitId) return { setId: extraBankSetId, unitId: extraBankUnitId };
        if (!extraBankUnitId) {
          const { data: firstUnit } = await supabase
            .from('textbook_units')
            .select('id')
            .eq('textbook_id', textbookId)
            .order('order_index', { ascending: true })
            .limit(1)
            .maybeSingle();
          if (firstUnit?.id) {
            extraBankUnitId = firstUnit.id;
          } else {
            const { data: newUnit } = await supabase
              .from('textbook_units')
              .insert({
                textbook_id: textbookId,
                unit_type: 'chapter',
                title: 'أسئلة وزارية وإثرائية',
                order_index: 99,
                status: 'published',
              })
              .select('id')
              .single();
            extraBankUnitId = newUnit?.id || null;
          }
        }
        if (!extraBankUnitId) return null;

        const { data: existingSet } = await supabase
          .from('problem_sets')
          .select('id')
          .eq('textbook_id', textbookId)
          .eq('title', 'بنك الأسئلة الوزارية والإثرائية')
          .maybeSingle();

        if (existingSet?.id) {
          extraBankSetId = existingSet.id;
          return { setId: extraBankSetId, unitId: extraBankUnitId };
        }

        const { data: createdSet } = await supabase
          .from('problem_sets')
          .insert({
            unit_id: extraBankUnitId,
            textbook_id: textbookId,
            title: 'بنك الأسئلة الوزارية والإثرائية',
            set_type: 'ministerial',
            description: 'مسائل وأسئلة إثرائية ووزارية مضافة تلقائياً عبر بوابة الاستيعاب البصري.',
            order_index: 99,
            status: 'published',
          })
          .select('id')
          .single();

        extraBankSetId = createdSet?.id || null;
        return extraBankSetId ? { setId: extraBankSetId, unitId: extraBankUnitId } : null;
      };

      let matchedCount = 0;
      let createdExtraExercises = 0;
      let verifiedCount = 0;
      let flaggedCount = 0;
      let pendingCount = 0;
      const results: any[] = [];

      for (const sol of extraction.solutions) {
        const match = matchSolutionToExercise(sol, candidates);
        let exerciseId = match.exercise?.id || null;

        if (exerciseId) {
          matchedCount++;
        } else {
          const bank = await ensureExtraBankProblemSet();
          if (bank) {
            const { data: newEx } = await supabase
              .from('exercises')
              .insert({
                problem_set_id: bank.setId,
                unit_id: bank.unitId,
                textbook_id: textbookId,
                exercise_code: sol.matchedNumber
                  ? sol.matchedSubPart
                    ? `${sol.matchedNumber} (${sol.matchedSubPart})`
                    : sol.matchedNumber
                  : `وزاري-${Date.now().toString().slice(-4)}`,
                sub_part: sol.matchedSubPart || null,
                source_page_number: sol.matchedPageNumber ?? sol.sourcePageNumber ?? pages[0].pageNumber,
                source_storage_key: sourceStorageKey,
                title: sol.matchedExerciseHint || 'سؤال وزاري / إثرائي',
                statement: sol.matchedExerciseHint || sol.methodTitleAr,
                difficulty: 'hard',
                is_ministerial: /وزار/i.test(sol.matchedExerciseHint || ''),
                tags: ['إثرائي', 'مستخرج تلقائياً'],
                order_index: candidates.length + createdExtraExercises + 1,
                status: 'draft',
              })
              .select('id')
              .single();

            if (newEx?.id) {
              exerciseId = newEx.id;
              createdExtraExercises++;
            }
          }
        }

        if (!exerciseId) continue;

        // Run Neuro-Symbolic CAS Verification Gate
        const casResult = await verifySolutionWithCas({
          domainProfile: ctx.domainProfile,
          steps: sol.steps.map((st, idx) => ({
            stepNo: st.stepNo || idx + 1,
            sympyExpr: st.sympyExpr || null,
          })),
          rootsChecks: sol.rootsChecks,
          polarChecks: sol.polarChecks,
          authHeader: req.headers.authorization,
        });

        if (casResult.overallStatus === 'verified') verifiedCount++;
        else if (casResult.overallStatus === 'flagged') flaggedCount++;
        else pendingCount++;

        const formattedSteps = sol.steps.map((st, idx) => ({
          step_number: st.stepNo || idx + 1,
          title: st.titleAr,
          body: st.contentMarkdown,
          ...(st.mathLatex ? { math_latex: st.mathLatex } : {}),
          ...(st.whyAr ? { why_explanation: st.whyAr } : {}),
          ...(st.sympyExpr ? { sympy_expr: st.sympyExpr } : {}),
          cas_checked: casResult.diagnostics.some(
            (d) => d.stepNo === (st.stepNo || idx + 1) && d.status === 'passed'
          ),
        }));

        const { data: savedSol, error: solErr } = await supabase
          .from('exercise_solutions')
          .insert({
            exercise_id: exerciseId,
            author_label: `بوابة مِعيار البصرية (${extraction.modelUsed})`,
            method_title: sol.methodTitleAr || 'الحل النموذجي',
            steps: formattedSteps,
            final_answer: sol.finalResultMarkdown || null,
            common_mistake: sol.commonMistakeAr || null,
            is_primary: true,
            is_verified: false, // Requires explicit admin click in Side-by-Side Audit Gate
            cas_checked: casResult.casChecked,
            verification_status: casResult.overallStatus,
            verification_log: casResult.diagnostics,
            source_storage_key: sourceStorageKey,
            source_page_number: sol.sourcePageNumber ?? pages[0].pageNumber,
            matched_exercise_hint: sol.matchedExerciseHint || null,
            match_confidence: match.confidence,
            status: 'draft',
          })
          .select('id')
          .single();

        if (!solErr && savedSol?.id) {
          results.push({
            solutionId: savedSol.id,
            exerciseId,
            matched: Boolean(match.exercise),
            matchConfidence: match.confidence,
            matchReason: match.reason,
            verificationStatus: casResult.overallStatus,
            casEngine: casResult.engine,
            methodTitleAr: sol.methodTitleAr,
            hint: sol.matchedExerciseHint,
          });
        }
      }

      await supabase
        .from('ingestion_jobs')
        .insert({
          mode: 'solutions',
          textbook_id: textbookId,
          unit_id: unitId,
          source_file_name: sourceFileName,
          source_storage_key: sourceStorageKey,
          page_start: Math.min(...pages.map((p) => p.pageNumber)),
          page_end: Math.max(...pages.map((p) => p.pageNumber)),
          status: 'completed',
          summary: {
            pagesProcessed: pages.length,
            solutionsExtracted: extraction.solutions.length,
            matchedCount,
            createdExtraExercises,
            verifiedCount,
            flaggedCount,
            pendingCount,
          },
          created_by: req.platformUser?.uid || null,
        })
        .then(() => undefined, () => undefined);

      return res.json({
        ok: true,
        modelUsed: extraction.modelUsed,
        summary: {
          solutionsExtracted: extraction.solutions.length,
          matchedCount,
          createdExtraExercises,
          verifiedCount,
          flaggedCount,
          pendingCount,
        },
        results,
      });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر تفكيك ومطابقة ملف الحلول.', 'ingest.solutions');
    }
  }
);

/**
 * GET /api/cortex/audit/queue
 * Lists all flagged / pending / text_review solutions and source_chunks for Side-by-Side Audit.
 */
cortexIngestionRouter.get(
  '/audit/queue',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
    const textbookFilter = String(req.query.textbookId || '').trim();

    try {
      let solQuery = supabase
        .from('exercise_solutions')
        .select('id, exercise_id, method_title, steps, final_answer, common_mistake, is_verified, cas_checked, verification_status, verification_log, source_storage_key, source_page_number, matched_exercise_hint, match_confidence, status, created_at')
        .neq('status', 'archived')
        .order('created_at', { ascending: false })
        .limit(80);

      let chunkQuery = supabase
        .from('source_chunks')
        .select('id, textbook_id, unit_id, source_storage_key, page_number, block_type, title, content_markdown, verification_status, verification_log, status, embedding_model, created_at')
        .neq('status', 'archived')
        .neq('title', INTERNAL_MEMORY_TITLE)
        .order('created_at', { ascending: false })
        .limit(80);

      if (statusFilter === 'flagged' || statusFilter === 'pending' || statusFilter === 'text_review' || statusFilter === 'verified') {
        solQuery = solQuery.eq('verification_status', statusFilter);
        chunkQuery = chunkQuery.eq('verification_status', statusFilter);
      } else {
        solQuery = solQuery.in('verification_status', ['flagged', 'pending', 'text_review']);
        chunkQuery = chunkQuery.in('verification_status', ['flagged', 'pending', 'text_review']);
      }

      if (textbookFilter && SAFE_ID_RE.test(textbookFilter)) {
        chunkQuery = chunkQuery.eq('textbook_id', textbookFilter);
      }

      const [solRes, chunkRes] = await Promise.all([solQuery, chunkQuery]);
      if (solRes.error) return sendIngestionError(res, solRes.error, 'تعذر تحميل قائمة تدقيق الحلول.', 'audit.solutions');
      if (chunkRes.error) return sendIngestionError(res, chunkRes.error, 'تعذر تحميل قائمة تدقيق المقاطع.', 'audit.chunks');

      // Hydrate textbook / exercise titles for solutions
      const solRows = (solRes.data || []) as any[];
      const exIds = Array.from(new Set(solRows.map((s) => s.exercise_id).filter(Boolean)));
      const exMap = new Map<string, any>();
      if (exIds.length > 0) {
        const { data: exData } = await supabase
          .from('exercises')
          .select('id, textbook_id, exercise_code, title, statement')
          .in('id', exIds);
        for (const e of (exData || []) as any[]) exMap.set(e.id, e);
      }

      const enrichedSolutions = solRows
        .map((s) => ({ ...s, exercise: exMap.get(s.exercise_id) || null }))
        .filter((s) => !textbookFilter || s.exercise?.textbook_id === textbookFilter);

      return res.json({
        solutions: enrichedSolutions,
        chunks: chunkRes.data || [],
        counts: {
          solutions: enrichedSolutions.length,
          chunks: (chunkRes.data || []).length,
        },
      });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر تحميل بوابة التدقيق والاعتماد.', 'audit.queue');
    }
  }
);

/**
 * POST /api/cortex/audit/solutions/:solutionId/reverify
 * Re-runs the Neuro-Symbolic CAS Verifier after admin edits.
 */
cortexIngestionRouter.post(
  '/audit/solutions/:solutionId/reverify',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const solutionId = String(req.params.solutionId || '').trim();
    if (!SAFE_ID_RE.test(solutionId)) {
      return res.status(400).json({ error: 'معرّف الحل غير صالح.' });
    }

    try {
      const { data: existing, error: fetchErr } = await supabase
        .from('exercise_solutions')
        .select('id, exercise_id, steps')
        .eq('id', solutionId)
        .maybeSingle();

      if (fetchErr || !existing) {
        return res.status(404).json({ error: 'الحل المطلوب غير موجود.' });
      }

      const incomingSteps = Array.isArray(req.body?.steps) ? req.body.steps : existing.steps || [];

      // Look up domain_profile
      let domainProfile: DomainProfile = 'stem_math';
      const { data: ex } = await supabase
        .from('exercises')
        .select('textbook_id')
        .eq('id', existing.exercise_id)
        .maybeSingle();
      if (ex?.textbook_id) {
        const ctx = await resolveTextbookContext(supabase, ex.textbook_id);
        if (ctx) domainProfile = ctx.domainProfile;
      }

      const casResult = await verifySolutionWithCas({
        domainProfile,
        steps: incomingSteps.map((st: any, idx: number) => ({
          stepNo: Number(st.step_number || st.stepNo || idx + 1),
          sympyExpr: st.sympy_expr || st.sympyExpr || null,
        })),
        rootsChecks: Array.isArray(req.body?.rootsChecks) ? req.body.rootsChecks : undefined,
        polarChecks: Array.isArray(req.body?.polarChecks) ? req.body.polarChecks : undefined,
        authHeader: req.headers.authorization,
      });

      const { error: updErr } = await supabase
        .from('exercise_solutions')
        .update({
          steps: incomingSteps,
          cas_checked: casResult.casChecked,
          verification_status: casResult.overallStatus,
          verification_log: casResult.diagnostics,
        })
        .eq('id', solutionId);

      if (updErr) return sendIngestionError(res, updErr, 'تعذر حفظ نتائج إعادة الفحص الرمزي.', 'reverify.update');

      return res.json({
        solutionId,
        ...casResult,
      });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر إعادة تشغيل الفحص الرمزي.', 'audit.reverify');
    }
  }
);

/**
 * POST /api/cortex/audit/solutions/:solutionId/approve
 * Saves admin edits, marks solution verified & published, and publishes parent exercise.
 */
cortexIngestionRouter.post(
  '/audit/solutions/:solutionId/approve',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const solutionId = String(req.params.solutionId || '').trim();
    if (!SAFE_ID_RE.test(solutionId)) {
      return res.status(400).json({ error: 'معرّف الحل غير صالح.' });
    }

    try {
      const updatePayload: Record<string, any> = {
        is_verified: true,
        verification_status: 'verified',
        status: 'published',
        approved_by: req.platformUser?.uid || null,
        approved_at: new Date().toISOString(),
      };
      if (typeof req.body?.methodTitle === 'string' && req.body.methodTitle.trim()) {
        updatePayload.method_title = req.body.methodTitle.trim();
      }
      if (Array.isArray(req.body?.steps)) {
        updatePayload.steps = req.body.steps;
      }
      if (typeof req.body?.finalAnswer === 'string') {
        updatePayload.final_answer = req.body.finalAnswer.trim() || null;
      }
      if (typeof req.body?.commonMistake === 'string') {
        updatePayload.common_mistake = req.body.commonMistake.trim() || null;
      }

      const { data: updated, error: updErr } = await supabase
        .from('exercise_solutions')
        .update(updatePayload)
        .eq('id', solutionId)
        .select('id, exercise_id, verification_status, status, is_verified')
        .single();

      if (updErr) return sendIngestionError(res, updErr, 'تعذر اعتماد الحل.', 'approve.solution');

      if (updated?.exercise_id) {
        await supabase
          .from('exercises')
          .update({ status: 'published' })
          .eq('id', updated.exercise_id);
      }

      return res.json({ ok: true, solution: updated });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر اعتماد ونشر الحل.', 'audit.approve.solution');
    }
  }
);

/**
 * POST /api/cortex/audit/chunks/:chunkId/approve
 * Saves edited Markdown+LaTeX chunk, generates 768-dim Gemini embedding, and publishes to pgvector RAG.
 */
cortexIngestionRouter.post(
  '/audit/chunks/:chunkId/approve',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const chunkId = String(req.params.chunkId || '').trim();
    if (!SAFE_ID_RE.test(chunkId)) {
      return res.status(400).json({ error: 'معرّف المقطع غير صالح.' });
    }

    try {
      const { data: existing, error: fetchErr } = await supabase
        .from('source_chunks')
        .select('id, title, content_markdown, metadata')
        .eq('id', chunkId)
        .maybeSingle();

      if (fetchErr || !existing) {
        return res.status(404).json({ error: 'المقطع المطلوب غير موجود.' });
      }
      if (isSystemMemoryRow(existing)) {
        return res.status(403).json({
          code: 'PROTECTED_SYSTEM_MEMORY',
          error: 'لا يمكن اعتماد أو نشر سجل الذاكرة الداخلية.',
        });
      }

      const nextTitle =
        typeof req.body?.title === 'string' ? req.body.title.trim() || null : existing.title;
      const nextContent =
        typeof req.body?.contentMarkdown === 'string' && req.body.contentMarkdown.trim()
          ? req.body.contentMarkdown.trim()
          : existing.content_markdown;

      let embedding: number[] | null = null;
      let embeddingWarning: string | null = null;
      try {
        embedding = await generateChunkEmbedding768(
          nextTitle ? `${nextTitle}\n${nextContent}` : nextContent
        );
      } catch (embErr: any) {
        embeddingWarning = embErr?.message || 'تم الاعتماد بدون توليد التضمين مؤقتاً.';
      }

      const updatePayload: Record<string, any> = {
        title: nextTitle,
        content_markdown: nextContent,
        verification_status: 'verified',
        status: 'published',
        approved_by: req.platformUser?.uid || null,
        approved_at: new Date().toISOString(),
      };
      if (embedding) {
        updatePayload.embedding = embedding;
        updatePayload.embedding_model = EMBEDDING_MODEL;
      }

      const { data: updated, error: updErr } = await supabase
        .from('source_chunks')
        .update(updatePayload)
        .eq('id', chunkId)
        .select('id, verification_status, status, embedding_model')
        .single();

      if (updErr) return sendIngestionError(res, updErr, 'تعذر اعتماد ونشر المقطع.', 'approve.chunk');

      return res.json({
        ok: true,
        chunk: updated,
        embeddingGenerated: Boolean(embedding),
        ...(embeddingWarning ? { warning: embeddingWarning } : {}),
      });
    } catch (err) {
      return sendIngestionError(res, err, 'تعذر اعتماد المقطع وتوليد التضمين.', 'audit.approve.chunk');
    }
  }
);

/**
 * DELETE /api/cortex/audit/:kind/:id
 * Soft-archives a solution or chunk from the audit queue.
 */
cortexIngestionRouter.delete(
  '/audit/:kind/:id',
  ...staffOnly,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const supabase = requireSupabase(res);
    if (!supabase) return;

    const kind = String(req.params.kind || '').trim();
    const id = String(req.params.id || '').trim();
    if ((kind !== 'solutions' && kind !== 'chunks') || !SAFE_ID_RE.test(id)) {
      return res.status(400).json({ error: 'طلب الأرشفة غير صالح.' });
    }

    const table = kind === 'solutions' ? 'exercise_solutions' : 'source_chunks';
    const { error } = await supabase.from(table).update({ status: 'archived' }).eq('id', id);
    if (error) return sendIngestionError(res, error, 'تعذر أرشفة العنصر.', 'audit.delete');
    return res.json({ ok: true, id, kind });
  }
);
