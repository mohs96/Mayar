import { retrieveCurriculumSources, RetrievedSource } from '../../lib/curriculumRag';
import { SAFE_UUID_RE } from '../../lib/fileValidator';
import { getSupabaseAdminClient } from '../../lib/supabaseAdmin';
import { sanitizeTextForLlm } from './piiSanitizer';
import type {
  CurriculumContextInput,
  RagVerifiedSource,
  VerifiedCitation,
} from './types';

function normalizeArabic(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSearchKeywords(query: string): string[] {
  const stopWords = new Set([
    'ما', 'هو', 'هي', 'في', 'من', 'على', 'الى', 'عن', 'ان', 'او', 'ثم', 'كيف',
    'هل', 'هذا', 'هذه', 'اشرح', 'لي', 'لخص', 'استخرج', 'حل', 'سؤال', 'درس',
    'صفحه', 'كتاب', 'فصل', 'محاضره', 'قوانين', 'موضوع', 'منهج', 'السادس', 'العلمي',
  ]);
  return Array.from(
    new Set(
      normalizeArabic(query)
        .split(' ')
        .filter((w) => w.length >= 2 && !stopWords.has(w))
    )
  ).slice(0, 16);
}

function keywordOverlapScore(haystack: string, keywords: string[]): number {
  if (!haystack || keywords.length === 0) return 0;
  const norm = normalizeArabic(haystack);
  let score = 0;
  for (const kw of keywords) {
    if (norm.includes(kw)) score += 1;
  }
  return score;
}

function mapFirestoreSource(s: RetrievedSource): RagVerifiedSource {
  return {
    sourceId: s.sourceId,
    sourceType: s.sourceType,
    sourceTitle: s.title,
    chapterTitle: s.meta?.chapterTitle,
    lessonTitle: s.meta?.lessonTitle,
    pageNumber: s.printedPageNumber || s.pageNumber,
    printedPageNumber: s.printedPageNumber || s.pageNumber,
    pdfPageNumber: s.pdfPageNumber || s.pageNumber,
    excerpt: s.excerpt,
    verifiedOfficial: s.verifiedOfficial,
    score: s.score,
  };
}

/**
 * Unified RAG Retriever across Firestore curriculum (chapters, lessons, textbooks,
 * textbookPages, ministerialQuestions, questionBank) AND Supabase curriculum +
 * Cloudflare R2 educational_files metadata.
 */
export async function retrieveUnifiedCurriculumRag(
  queryText: string,
  ctx: CurriculumContextInput = {},
  options: { includeExamOnlyForStaff?: boolean; maxSources?: number } = {},
  deps?: {
    supabaseAdmin?: ReturnType<typeof getSupabaseAdminClient>;
    retrieveFirestore?: typeof retrieveCurriculumSources;
  }
): Promise<{
  sources: RagVerifiedSource[];
  resolvedContext: CurriculumContextInput;
  ministerialSamples: any[];
  degradedSources?: string[];
}> {
  const maxSources = options.maxSources ?? 10;
  const allowUnpublished = Boolean(ctx.allowUnpublishedForStaff);
  const degradedSources: string[] = [];
  const runFirestoreRag = deps?.retrieveFirestore || retrieveCurriculumSources;

  // 1. Query Firestore RAG engine
  const firestoreResult = await runFirestoreRag(queryText, {
    subjectId: ctx.subjectId,
    subjectName: ctx.subjectName || 'الرياضيات',
    chapterId: ctx.chapterId,
    chapterTitle: ctx.chapterTitle,
    unitId: ctx.unitId,
    unitTitle: ctx.unitTitle,
    lessonId: ctx.lessonId,
    lessonTitle: ctx.lessonTitle,
    textbookId: ctx.textbookId,
    textbookTitle: ctx.textbookTitle,
    editionId: ctx.editionId,
    pageNumber: ctx.pageNumber,
    printedPageNumber: ctx.printedPageNumber,
    pageText: ctx.pageText,
    allowUnpublishedForStaff: allowUnpublished,
  }).catch(() => ({
    sources: [] as RetrievedSource[],
    resolvedContext: { ...ctx },
    availableMinisterialQuestions: [] as any[],
  }));

  const unifiedSources: RagVerifiedSource[] = firestoreResult.sources.map(mapFirestoreSource);
  const seenIds = new Set(unifiedSources.map((s) => s.sourceId));
  const keywords = extractSearchKeywords(
    [queryText, ctx.chapterTitle || '', ctx.lessonTitle || '', ctx.pageText?.slice(0, 250) || ''].join(' ')
  );

  // 2. Query Supabase curriculum tables + R2 educational_files (feature-flag gated) if configured
  const sb =
    deps && 'supabaseAdmin' in deps ? deps.supabaseAdmin : getSupabaseAdminClient();
  const eduFilesEnabled =
    String(process.env.EDUCATIONAL_FILES_ENABLED || '').trim().toLowerCase() === 'true';
  if (sb) {
    try {
      let validEduFileId: string | undefined;
      let skipEduFilesForBadId = false;
      if (eduFilesEnabled && ctx.educationalFileId !== undefined && ctx.educationalFileId !== null && String(ctx.educationalFileId).trim() !== '') {
        const candidate = String(ctx.educationalFileId).trim();
        if (SAFE_UUID_RE.test(candidate)) {
          validEduFileId = candidate;
        } else {
          skipEduFilesForBadId = true;
          degradedSources.push('educational_files');
          console.warn('[AI Engine RAG] Skipping educational_files lookup: invalid UUID format.');
        }
      }

      const eduFilesPromise =
        !eduFilesEnabled || skipEduFilesForBadId
          ? Promise.resolve({ data: null as any[] | null, error: null as any })
          : (() => {
              let q = sb
                .from('educational_files')
                .select(
                  'id, title, description, subject_name, chapter_id, chapter_name, lesson_id, lecture_name, topic, source_type, source_name, original_filename, page_number, page_range, visibility'
                )
                .limit(40);
              if (!allowUnpublished) {
                q = q.eq('visibility', 'published');
              }
              if (validEduFileId) {
                q = q.eq('id', validEduFileId);
              } else if (ctx.chapterId) {
                q = q.eq('chapter_id', ctx.chapterId);
              }
              return q;
            })();

      const [eduFilesRes, sbLessonsRes, sbQuestionsRes] = await Promise.all([
        eduFilesPromise,
        (() => {
          let q = sb
            .from('lessons')
            .select('id, title, summary, content_markdown, formulas, worked_examples, chapter_id, status')
            .limit(35);
          if (!allowUnpublished) {
            q = q.eq('status', 'published');
          }
          if (ctx.lessonId) q = q.eq('id', ctx.lessonId);
          else if (ctx.chapterId) q = q.eq('chapter_id', ctx.chapterId);
          return q;
        })(),
        (() => {
          let q = sb
            .from('question_bank')
            .select('id, topic, difficulty, question_text, is_ministerial, source_year, source_round, chapter_id, lesson_id, exam_only, status')
            .limit(30);
          if (!allowUnpublished) {
            q = q.eq('status', 'published');
          }
          if (!options.includeExamOnlyForStaff) {
            q = q.eq('exam_only', false);
          }
          if (ctx.chapterId) q = q.eq('chapter_id', ctx.chapterId);
          return q;
        })(),
      ]);

      // 2a. Merge educational_files (Cloudflare R2 + Supabase provenance)
      if (eduFilesEnabled && eduFilesRes.error) {
        if (!degradedSources.includes('educational_files')) {
          degradedSources.push('educational_files');
        }
        const errCode = String(eduFilesRes.error?.code || 'UNKNOWN').slice(0, 40);
        console.warn(
          '[AI Engine RAG] educational_files degraded:',
          JSON.stringify({ code: errCode })
        );
      } else if (eduFilesEnabled && !eduFilesRes.error && Array.isArray(eduFilesRes.data)) {
        for (const f of eduFilesRes.data) {
          const sourceId = `edu_file_${f.id}`;
          if (seenIds.has(sourceId)) continue;
          const haystack = `${f.title || ''} ${f.description || ''} ${f.chapter_name || ''} ${f.lecture_name || ''} ${f.topic || ''} ${f.source_name || ''}`;
          const overlap = keywordOverlapScore(haystack, keywords);
          const exactFileMatch = Boolean(ctx.educationalFileId && f.id === ctx.educationalFileId);
          const pageMatch = Boolean(ctx.pageNumber && f.page_number === Number(ctx.pageNumber));
          if (exactFileMatch || pageMatch || overlap > 0 || (ctx.chapterTitle && normalizeArabic(haystack).includes(normalizeArabic(ctx.chapterTitle)))) {
            seenIds.add(sourceId);
            const parts = [
              f.source_name ? `المصدر: ${f.source_name}` : '',
              f.chapter_name ? `الفصل: ${f.chapter_name}` : '',
              f.lecture_name ? `المحاضرة: ${f.lecture_name}` : '',
              f.topic ? `الموضوع: ${f.topic}` : '',
              f.page_range ? `نطاق الصفحات: ${f.page_range}` : '',
              f.description || '',
            ].filter(Boolean);

            unifiedSources.push({
              sourceId,
              sourceType: 'educational_file',
              sourceTitle: `${f.title} — ${f.source_name || f.original_filename}`,
              chapterTitle: f.chapter_name || undefined,
              lectureName: f.lecture_name || undefined,
              topic: f.topic || undefined,
              fileName: f.original_filename || undefined,
              pageNumber: f.page_number ?? undefined,
              printedPageNumber: f.page_number ?? undefined,
              excerpt: parts.join(' | ').slice(0, 1100),
              verifiedOfficial: f.source_type === 'textbook' || f.source_type === 'ministerial',
              score: (exactFileMatch ? 140 : pageMatch ? 105 : 62) + overlap * 11,
            });
          }
        }
      }

      // 2b. Merge Supabase lessons
      if (!sbLessonsRes.error && Array.isArray(sbLessonsRes.data)) {
        for (const l of sbLessonsRes.data) {
          const sourceId = l.id;
          if (seenIds.has(sourceId)) continue;
          const formulaStr = Array.isArray(l.formulas)
            ? l.formulas.map((f: any) => `${f.title || ''}: ${f.latex || ''}`).join('\n')
            : '';
          const haystack = `${l.title || ''} ${l.summary || ''} ${l.content_markdown || ''} ${formulaStr}`;
          const overlap = keywordOverlapScore(haystack, keywords);
          if (overlap > 0 || (ctx.lessonId && l.id === ctx.lessonId) || (ctx.chapterId && l.chapter_id === ctx.chapterId)) {
            seenIds.add(sourceId);
            unifiedSources.push({
              sourceId,
              sourceType: 'lesson',
              sourceTitle: `الدرس المنهجي: ${l.title}`,
              lessonTitle: l.title,
              excerpt: [l.summary, l.content_markdown, formulaStr].filter(Boolean).join('\n').slice(0, 1400),
              verifiedOfficial: true,
              score: (ctx.lessonId === l.id ? 115 : 68) + overlap * 10,
            });
          }
        }
      }

      // 2c. Merge Supabase question_bank (never exam_only unless staff allowed)
      if (!sbQuestionsRes.error && Array.isArray(sbQuestionsRes.data)) {
        for (const q of sbQuestionsRes.data) {
          const sourceId = `sb_q_${q.id}`;
          if (seenIds.has(sourceId)) continue;
          const haystack = `${q.question_text || ''} ${q.topic || ''}`;
          const overlap = keywordOverlapScore(haystack, keywords);
          if (overlap > 0 || (ctx.chapterId && q.chapter_id === ctx.chapterId)) {
            seenIds.add(sourceId);
            unifiedSources.push({
              sourceId,
              sourceType: q.is_ministerial ? 'ministerial_question' : 'question_bank',
              sourceTitle: q.is_ministerial
                ? `سؤال وزاري (${q.source_year || ''} ${q.source_round || ''})`.trim()
                : `سؤال منهجي (${q.topic || 'تدريبي'})`,
              topic: q.topic || undefined,
              excerpt: String(q.question_text || '').slice(0, 700),
              verifiedOfficial: Boolean(q.is_ministerial),
              score: (q.is_ministerial ? 66 : 48) + overlap * 9,
            });
          }
        }
      }
    } catch (err: any) {
      if (eduFilesEnabled && !degradedSources.includes('educational_files')) {
        degradedSources.push('educational_files');
      }
      const errCode = String(err?.code || 'UPSTREAM_ERROR').slice(0, 40);
      console.warn('[AI Engine RAG] Supabase retrieval skipped:', JSON.stringify({ code: errCode }));
    }
  }

  // 3. If caller supplied active textbook page text directly and it wasn't already merged
  if (ctx.pageText && ctx.pageText.trim().length > 12) {
    const hasExactPage = unifiedSources.some(
      (s) =>
        s.sourceType === 'textbook_page' &&
        ctx.pageNumber &&
        (s.pageNumber === ctx.pageNumber || s.pdfPageNumber === ctx.pageNumber)
    );
    if (!hasExactPage) {
      unifiedSources.unshift({
        sourceId: `active_page_${ctx.pageNumber || 1}`,
        sourceType: 'textbook_page',
        sourceTitle: ctx.textbookTitle || 'النص المرفق من صفحة الكتاب المنهجي',
        chapterTitle: ctx.chapterTitle,
        lessonTitle: ctx.lessonTitle,
        pageNumber: ctx.printedPageNumber || ctx.pageNumber || 1,
        printedPageNumber: ctx.printedPageNumber || ctx.pageNumber || 1,
        pdfPageNumber: ctx.pageNumber || 1,
        excerpt: sanitizeTextForLlm(ctx.pageText.trim()).sanitized.slice(0, 2200),
        verifiedOfficial: true,
        score: 135,
      });
    }
  }

  unifiedSources.sort((a, b) => b.score - a.score);
  return {
    sources: unifiedSources.slice(0, maxSources),
    resolvedContext: {
      ...ctx,
      ...firestoreResult.resolvedContext,
    },
    ministerialSamples: firestoreResult.availableMinisterialQuestions,
    ...(degradedSources.length > 0 ? { degradedSources } : {}),
  };
}

export function formatRagSourcesBlock(sources: RagVerifiedSource[]): string {
  if (!sources || sources.length === 0) {
    return '[RAG_SOURCES]\nلا توجد مقاطع مسترجعة من قاعدة المنهج أو الملفات المرفوعة لهذا الاستعلام حالياً.';
  }

  const lines = sources.map((s, idx) => {
    const pageTag = s.pageNumber ? ` | رقم الصفحة: ${s.pageNumber}` : ' | رقم الصفحة: غير متوفر';
    const fileTag = s.fileName ? ` | اسم الملف: ${s.fileName}` : '';
    const chapterTag = s.chapterTitle ? ` | الفصل: ${s.chapterTitle}` : '';
    return `[SOURCE_${idx + 1}] sourceId="${s.sourceId}" | النوع: ${s.sourceType} | العنوان: ${s.sourceTitle}${chapterTag}${fileTag}${pageTag}\nالمحتوى المرجعي:\n${s.excerpt}`;
  });

  return `[RAG_SOURCES - مصادر المنهج العراقي الموثقة]\n${lines.join('\n\n---\n\n')}`;
}

/**
 * Verifies model-returned citations strictly against actual RAG sources so
 * the model CANNOT fabricate source names, sourceIds, or page numbers.
 */
export function verifyAndFilterCitations(
  rawCitations: Array<{ sourceId?: string; sourceTitle?: string; pageNumber?: number | null }> | undefined,
  retrievedSources: RagVerifiedSource[]
): VerifiedCitation[] {
  if (!retrievedSources || retrievedSources.length === 0) {
    return [];
  }

  const byId = new Map<string, RagVerifiedSource>();
  const byTitleNorm = new Map<string, RagVerifiedSource>();
  for (const s of retrievedSources) {
    byId.set(s.sourceId, s);
    byTitleNorm.set(normalizeArabic(s.sourceTitle), s);
  }

  const verifiedMap = new Map<string, VerifiedCitation>();

  for (const c of rawCitations || []) {
    const idMatch = c.sourceId ? byId.get(String(c.sourceId).trim()) : undefined;
    const titleMatch = c.sourceTitle ? byTitleNorm.get(normalizeArabic(c.sourceTitle)) : undefined;
    const matched = idMatch || titleMatch;
    if (!matched) continue;

    verifiedMap.set(matched.sourceId, {
      sourceId: matched.sourceId,
      sourceTitle: matched.sourceTitle,
      sourceType: matched.sourceType,
      // Always take authoritative pageNumber from DB metadata, never invented by LLM
      pageNumber: matched.pageNumber ?? matched.printedPageNumber ?? matched.pdfPageNumber,
      fileName: matched.fileName,
      verified: true,
    });
  }

  // If the model used sources but omitted structured citations array, attach top grounded sources
  if (verifiedMap.size === 0) {
    for (const s of retrievedSources.slice(0, 3)) {
      verifiedMap.set(s.sourceId, {
        sourceId: s.sourceId,
        sourceTitle: s.sourceTitle,
        sourceType: s.sourceType,
        pageNumber: s.pageNumber ?? s.printedPageNumber ?? s.pdfPageNumber,
        fileName: s.fileName,
        verified: true,
      });
    }
  }

  return Array.from(verifiedMap.values());
}

/**
 * Strips any fabricated page-number claims ("صفحة 99" / "ص 99") from text
 * if that page number does not exist in any retrieved RAG source or active context.
 */
export function stripHallucinatedPageNumbers(
  text: string,
  retrievedSources: RagVerifiedSource[],
  allowedPage?: number
): string {
  const validPages = new Set<number>();
  if (allowedPage && Number.isFinite(allowedPage)) validPages.add(Number(allowedPage));
  for (const s of retrievedSources) {
    if (s.pageNumber) validPages.add(Number(s.pageNumber));
    if (s.printedPageNumber) validPages.add(Number(s.printedPageNumber));
    if (s.pdfPageNumber) validPages.add(Number(s.pdfPageNumber));
  }

  return String(text || '').replace(
    /(?:الصفحة|صفحة|ص\.?)\s*[:#]?\s*(\d{1,4})/g,
    (fullMatch, numStr) => {
      const n = Number(numStr);
      if (validPages.has(n)) return fullMatch;
      return validPages.size > 0 ? '(ضمن المنهج المعتمد)' : '(بحسب المنهج المعتمد بدون رقم صفحة محدد)';
    }
  );
}
