import { adminDb } from './firebaseAdmin';
import { getSupabaseAdminClient } from './supabaseAdmin';
import { INTERNAL_MEMORY_TITLE, isSystemMemoryRow } from './learningMemory';

export interface EducationalContextInput {
  countryId?: string;
  countryName?: string;
  systemId?: string;
  systemName?: string;
  stageId?: string;
  stageName?: string;
  gradeId?: string;
  gradeName?: string;
  branchId?: string;
  branchName?: string;
  subjectId?: string;
  subjectName?: string;
  termId?: string;
  termName?: string;
  editionId?: string;
  editionTitle?: string;
  chapterId?: string;
  chapterTitle?: string;
  unitId?: string;
  unitTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  textbookId?: string;
  textbookTitle?: string;
  pageNumber?: number;
  printedPageNumber?: number;
  pageText?: string;
  allowUnpublishedForStaff?: boolean;
}

export interface RetrievedSource {
  sourceId: string;
  sourceType: 'textbook_page' | 'lesson' | 'learning_objective' | 'ministerial_question' | 'question_bank';
  title: string;
  textbookId?: string;
  editionId?: string;
  pageNumber?: number;
  pdfPageNumber?: number;
  printedPageNumber?: number;
  excerpt: string;
  verifiedOfficial: boolean;
  score: number;
  meta?: Record<string, any>;
}

export interface StudentLearningMemory {
  studentName: string;
  grade: string;
  branch: string;
  masteredTopics: Array<{ topic: string; accuracy: number }>;
  weakTopics: Array<{ topic: string; accuracy: number; attempts: number }>;
  recurringMistakes: Array<{
    id: string;
    topic: string;
    category: string;
    diagnosis: string;
    attemptCount: number;
  }>;
  mistakeCategorySummary: Record<string, number>;
  activeStudyPlanTitle?: string;
  activeStudyPlanFocus?: string[];
  recentTextbooks: Array<{ textbookId: string; lastReadPage: number; progressPercent: number }>;
}

function normalizeArabic(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractKeywords(queryText: string): string[] {
  const stopWords = new Set([
    'ما', 'هو', 'هي', 'في', 'من', 'على', 'الى', 'عن', 'ان', 'او', 'ثم', 'كيف',
    'لماذا', 'متى', 'اين', 'هل', 'هذا', 'هذه', 'اشرح', 'لي', 'اعطني', 'حل',
    'سؤال', 'درس', 'صفحه', 'كتاب', 'بسيطه', 'خطوه', 'بخطوه', 'ال', 'و', 'مع',
    'موضوع', 'غير', 'موجود', 'اطلاقا', 'وزاره', 'الوزاره', 'وزاري', 'الوزاري',
    'وزاريه', 'الوزاريه', 'فصل', 'وحده', 'منهج', 'عراق', 'العراق', 'ماده', 'الماده',
    'لا', 'فقط', 'توجد', 'يوجد', 'عام', 'شامل', 'اشرحلي', 'اريد', 'تجربه', 'علميه',
  ]);
  const tokens = normalizeArabic(queryText)
    .split(' ')
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  return Array.from(new Set(tokens)).slice(0, 18);
}

function scoreMatch(haystack: string, keywords: string[]): number {
  if (!haystack || keywords.length === 0) return 0;
  const norm = normalizeArabic(haystack);
  let hits = 0;
  for (const kw of keywords) {
    if (norm.includes(kw)) hits += 1;
  }
  return hits;
}

async function fetchPublishedSupabaseSources(
  queryText: string,
  ctx: EducationalContextInput
): Promise<RetrievedSource[]> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return [];
  const results: RetrievedSource[] = [];
  const keywords = extractKeywords([queryText, ctx.lessonTitle || '', ctx.chapterTitle || ''].join(' '));
  const unitFilterId = ctx.lessonId || ctx.unitId || ctx.chapterId || '';
  const textbookId = ctx.textbookId || '';

  try {
    let scopedUnitIds: string[] = [];
    if (unitFilterId) {
      const { data: allUnits } = await supabase
        .from('textbook_units')
        .select('id, parent_unit_id')
        .eq('status', 'published');
      const set = new Set<string>([unitFilterId]);
      let added = true;
      while (added) {
        added = false;
        for (const u of allUnits || []) {
          if (u.parent_unit_id && set.has(u.parent_unit_id) && !set.has(u.id)) {
            set.add(u.id);
            added = true;
          }
        }
      }
      scopedUnitIds = Array.from(set);
    }

    let chunksQ = supabase
      .from('source_chunks')
      .select('id, textbook_id, unit_id, page_number, block_type, title, content_markdown, metadata')
      .eq('status', 'published')
      .neq('title', INTERNAL_MEMORY_TITLE)
      .limit(24);
    if (scopedUnitIds.length > 0) chunksQ = chunksQ.in('unit_id', scopedUnitIds);
    else if (textbookId) chunksQ = chunksQ.eq('textbook_id', textbookId);

    let exQ = supabase
      .from('exercises')
      .select('id, textbook_id, unit_id, source_page_number, title, statement, is_ministerial, source_label, source_year, difficulty')
      .eq('status', 'published')
      .limit(20);
    if (scopedUnitIds.length > 0) exQ = exQ.in('unit_id', scopedUnitIds);
    else if (textbookId) exQ = exQ.eq('textbook_id', textbookId);

    const [{ data: chunks }, { data: exercises }] = await Promise.all([chunksQ, exQ]);

    for (const c of chunks || []) {
      if (isSystemMemoryRow(c)) continue;
      const isMistake = c.metadata?.kind === 'common_mistake';
      const kwScore = scoreMatch(`${c.title || ''} ${c.content_markdown || ''}`, keywords);
      if (kwScore > 0 || scopedUnitIds.length > 0) {
        results.push({
          sourceId: `sb_chunk_${c.id}`,
          sourceType: isMistake ? 'learning_objective' : 'textbook_page',
          title: isMistake ? `خطأ شائع: ${c.title || 'تنبيه'}` : String(c.title || 'شرح منهجي معتمد'),
          textbookId: c.textbook_id,
          pageNumber: c.page_number || undefined,
          excerpt: String(c.content_markdown || '').slice(0, 1200),
          verifiedOfficial: true,
          score: (isMistake ? 88 : 92) + kwScore * 12,
          meta: { source: 'supabase_published', blockType: c.block_type, isCommonMistake: isMistake },
        });
      }
    }

    const exList = exercises || [];
    const exIds = exList.map((e: any) => e.id);
    const solByEx = new Map<string, any>();
    if (exIds.length > 0) {
      const { data: sols } = await supabase
        .from('exercise_solutions')
        .select('exercise_id, final_answer, common_mistake, steps')
        .eq('status', 'published')
        .in('exercise_id', exIds);
      for (const s of sols || []) {
        if (!solByEx.has(s.exercise_id)) solByEx.set(s.exercise_id, s);
      }
    }

    for (const e of exList) {
      const kwScore = scoreMatch(`${e.title || ''} ${e.statement || ''}`, keywords);
      if (kwScore > 0 || scopedUnitIds.length > 0) {
        const sol = solByEx.get(e.id);
        const mistakeLine = sol?.common_mistake ? `\nخطأ شائع: ${sol.common_mistake}` : '';
        const answerLine = sol?.final_answer ? `\nالجواب النهائي: ${sol.final_answer}` : '';
        results.push({
          sourceId: `sb_ex_${e.id}`,
          sourceType: e.is_ministerial ? 'ministerial_question' : 'question_bank',
          title: e.is_ministerial
            ? `سؤال وزاري (${e.source_label || e.source_year || 'معتمد'})`
            : String(e.title || 'تمرين منهجي معتمد'),
          textbookId: e.textbook_id,
          pageNumber: e.source_page_number || undefined,
          excerpt: `${String(e.statement || '').slice(0, 700)}${answerLine}${mistakeLine}`.slice(0, 1200),
          verifiedOfficial: true,
          score: (e.is_ministerial ? 90 : 75) + kwScore * 11,
          meta: { source: 'supabase_published', difficulty: e.difficulty },
        });
      }
    }
  } catch (err) {
    console.warn('[curriculumRag] Supabase enrichment skipped:', err);
  }
  return results;
}

const KNOWN_MATH_CHAPTER_IDS = new Set([
  'ch-complex-numbers',
  'ch-conic-sections',
  'ch-differentiation',
  'ch-integration',
  'ch-differential-eq',
  'ch-solid-geometry',
]);

function subjectsConflict(requestedSubjectName: string | undefined, docSubjectName: string | undefined): boolean {
  if (!requestedSubjectName || !docSubjectName) return false;
  const req = normalizeArabic(requestedSubjectName).replace(/^ال/, '');
  const doc = normalizeArabic(docSubjectName).replace(/^ال/, '');
  if (!req || !doc) return false;
  if (req === doc || req.includes(doc) || doc.includes(req)) return false;
  return true;
}

function isPublishedOrAllowed(statusValue: unknown, allowUnpublished?: boolean): boolean {
  if (allowUnpublished) return true;
  if (!statusValue) return false;
  return statusValue === 'published';
}

export async function retrieveCurriculumSources(
  queryText: string,
  ctx: EducationalContextInput
): Promise<{
  sources: RetrievedSource[];
  resolvedContext: EducationalContextInput;
  availableMinisterialQuestions: any[];
}> {
  const resolvedContext: EducationalContextInput = { ...ctx };
  const supabaseSources = await fetchPublishedSupabaseSources(queryText, ctx);
  if (!adminDb) {
    return {
      sources: supabaseSources.sort((a, b) => b.score - a.score).slice(0, 10),
      resolvedContext,
      availableMinisterialQuestions: [],
    };
  }

  const allowUnpublished = Boolean(ctx.allowUnpublishedForStaff);

  const [chaptersMetaSnap, subjectsMetaSnap] = await Promise.all([
    adminDb.collection('chapters').limit(100).get().catch(() => null),
    adminDb.collection('subjects').limit(100).get().catch(() => null),
  ]);

  const subjectById = new Map<string, string>();
  if (subjectsMetaSnap && !subjectsMetaSnap.empty) {
    subjectsMetaSnap.docs.forEach((d) => {
      const s = d.data();
      subjectById.set(d.id, String(s.nameAr || s.name || s.title || ''));
    });
  }

  const chapterSubjectById = new Map<string, string>();
  if (chaptersMetaSnap && !chaptersMetaSnap.empty) {
    chaptersMetaSnap.docs.forEach((d) => {
      const ch = d.data();
      const chSubject =
        ch.subjectName ||
        ch.subject ||
        (ch.subjectId ? subjectById.get(ch.subjectId) : '') ||
        (KNOWN_MATH_CHAPTER_IDS.has(d.id) ? 'الرياضيات' : '');
      if (chSubject) chapterSubjectById.set(d.id, chSubject);
    });
  }

  const inferDocSubject = (docData: any): string => {
    if (docData.subjectName) return String(docData.subjectName);
    if (docData.subject) return String(docData.subject);
    if (docData.subjectId && subjectById.has(docData.subjectId)) return subjectById.get(docData.subjectId)!;
    if (docData.chapterId && chapterSubjectById.has(docData.chapterId)) return chapterSubjectById.get(docData.chapterId)!;
    if (docData.chapterId && KNOWN_MATH_CHAPTER_IDS.has(docData.chapterId)) return 'الرياضيات';
    return '';
  };

  // Query keywords come strictly from query + explicit lesson/chapter title (NOT generic subject name to prevent false hits)
  const keywords = extractKeywords(
    [
      queryText,
      ctx.lessonTitle || '',
      ctx.chapterTitle || '',
      ctx.pageText ? ctx.pageText.slice(0, 300) : '',
    ].join(' ')
  );

  const sources: RetrievedSource[] = [];

  // 1. Resolve textbook metadata + current/matching published pages with strict Edition & Status isolation
  let activeTextbookAllowed = true;
  if (ctx.textbookId || ctx.pageText || ctx.subjectId || ctx.editionId) {
    let tbTitle = ctx.textbookTitle || 'الكتاب المنهجي المعتمد';
    let tbEditionId = ctx.editionId;
    let tbMatchesContext = true;
    const targetTextbookIds: string[] = [];
    const textbookTitleMap = new Map<string, string>();

    if (ctx.textbookId) {
      const tbDoc = await adminDb.collection('textbooks').doc(ctx.textbookId).get().catch(() => null);
      if (tbDoc?.exists) {
        const tb = tbDoc.data()!;
        if (!isPublishedOrAllowed(tb.status, allowUnpublished)) {
          // Strict unpublished textbook block for students
          tbMatchesContext = false;
          activeTextbookAllowed = false;
        } else {
          const tbSubject = inferDocSubject(tb);
          if (subjectsConflict(ctx.subjectName, tbSubject)) {
            tbMatchesContext = false;
          } else if (ctx.editionId && tb.editionId && tb.editionId !== ctx.editionId) {
            tbMatchesContext = false;
          } else {
            tbTitle = tb.title || tbTitle;
            tbEditionId = tb.editionId || tbEditionId;
            resolvedContext.textbookTitle = tbTitle;
            if (tb.editionId && !resolvedContext.editionId) resolvedContext.editionId = tb.editionId;
            if (tb.edition && !resolvedContext.editionTitle) resolvedContext.editionTitle = tb.edition;
            if (!resolvedContext.gradeName && tb.grade) resolvedContext.gradeName = tb.grade;
            if (!resolvedContext.subjectName && tbSubject) resolvedContext.subjectName = tbSubject;
            targetTextbookIds.push(ctx.textbookId);
            textbookTitleMap.set(ctx.textbookId, tbTitle);
          }
        }
      } else {
        tbMatchesContext = false;
        activeTextbookAllowed = false;
      }
    } else if (ctx.subjectId || ctx.editionId) {
      // Discover matching published textbooks by subject/edition without mixing editions
      const tbQuery = allowUnpublished
        ? adminDb.collection('textbooks').limit(40)
        : adminDb.collection('textbooks').where('status', '==', 'published').limit(40);
      const tbSnap = await tbQuery.get().catch(() => null);
      if (tbSnap && !tbSnap.empty) {
        for (const d of tbSnap.docs) {
          const tb = d.data();
          if (!isPublishedOrAllowed(tb.status, allowUnpublished)) continue;
          if (ctx.editionId && tb.editionId !== ctx.editionId) continue;
          if (ctx.subjectId && tb.subjectId && tb.subjectId !== ctx.subjectId) continue;
          if (ctx.gradeId && tb.gradeId && tb.gradeId !== ctx.gradeId) continue;
          if (ctx.branchId && tb.branchId && tb.branchId !== ctx.branchId) continue;
          if (subjectsConflict(ctx.subjectName, inferDocSubject(tb))) continue;
          targetTextbookIds.push(d.id);
          textbookTitleMap.set(d.id, String(tb.title || 'كتاب منهجي معتمد'));
        }
      }
    }

    if (tbMatchesContext && targetTextbookIds.length > 0) {
      for (const tbId of targetTextbookIds.slice(0, 4)) {
        const currentTbTitle = textbookTitleMap.get(tbId) || tbTitle;
        const pagesSnap = await adminDb
          .collection('textbookPages')
          .where('textbookId', '==', tbId)
          .limit(350)
          .get()
          .catch(() => null);

        if (pagesSnap && !pagesSnap.empty) {
          for (const pDoc of pagesSnap.docs) {
            const p = pDoc.data();
            // Never surface unpublished or failed OCR pages to students
            if (!isPublishedOrAllowed(p.status, allowUnpublished)) continue;
            if (p.extractionStatus === 'failed' || p.extractionStatus === 'needs_ocr') continue;
            // Edition isolation guard
            if (tbEditionId && p.editionId && p.editionId !== tbEditionId) continue;
            if (ctx.termId && p.termId && p.termId !== ctx.termId) continue;

            const printedNum = Number(p.printedPageNumber || p.pageNumber || 0);
            const pdfNum = Number(p.pdfPageNumber || p.pageNumber || printedNum || 0);
            const targetPrinted = ctx.printedPageNumber ? Number(ctx.printedPageNumber) : undefined;
            const targetPdfOrGeneric = ctx.pageNumber ? Number(ctx.pageNumber) : undefined;

            const isExactPage = Boolean(
              (targetPrinted && printedNum === targetPrinted) ||
                (targetPdfOrGeneric && (pdfNum === targetPdfOrGeneric || printedNum === targetPdfOrGeneric))
            );
            const isNearPage = Boolean(
              targetPdfOrGeneric &&
                (Math.abs(printedNum - targetPdfOrGeneric) <= 2 || Math.abs(pdfNum - targetPdfOrGeneric) <= 2)
            );
            const textBody = String(p.extractedText || p.text || p.summary || p.title || p.heading || '');
            const kwScore = scoreMatch(`${p.title || ''} ${p.heading || ''} ${textBody}`, keywords);

            if (isExactPage || isNearPage || kwScore > 0 || (ctx.lessonId && p.lessonId === ctx.lessonId)) {
              sources.push({
                sourceId: pDoc.id,
                sourceType: 'textbook_page',
                title: `${currentTbTitle}${p.edition ? ` (${p.edition})` : ''}${p.title || p.heading ? ` - ${p.title || p.heading}` : ''}`,
                textbookId: tbId,
                editionId: p.editionId || tbEditionId,
                pageNumber: printedNum || pdfNum,
                pdfPageNumber: pdfNum || printedNum,
                printedPageNumber: printedNum || pdfNum,
                excerpt: textBody.slice(0, 1400) || `صفحة ${printedNum || pdfNum} من الكتاب المعتمد`,
                verifiedOfficial: true,
                score: (isExactPage ? 125 : isNearPage ? 85 : 55) + kwScore * 12,
                meta: {
                  textbookId: tbId,
                  editionId: p.editionId || tbEditionId,
                  chapterSourceId: p.chapterSourceId,
                  chapterOrder: p.chapterOrder,
                  pdfPageNumber: pdfNum,
                  printedPageNumber: printedNum,
                  lessonId: p.lessonId,
                  chapterId: p.chapterId,
                  termId: p.termId,
                },
              });
            }
          }
        }
      }
    }

    if (ctx.pageText && ctx.pageText.trim().length > 10 && tbMatchesContext && activeTextbookAllowed) {
      const alreadyHasExact = sources.some(
        (s) =>
          s.sourceType === 'textbook_page' &&
          (s.pageNumber === Number(ctx.printedPageNumber || ctx.pageNumber || 1) ||
            s.pdfPageNumber === Number(ctx.pageNumber || 1))
      );
      if (!alreadyHasExact) {
        sources.push({
          sourceId: `live_pdf_p_${ctx.pageNumber || 1}`,
          sourceType: 'textbook_page',
          title: tbTitle,
          textbookId: ctx.textbookId,
          editionId: tbEditionId,
          pageNumber: Number(ctx.printedPageNumber || ctx.pageNumber || 1),
          pdfPageNumber: Number(ctx.pageNumber || 1),
          printedPageNumber: Number(ctx.printedPageNumber || ctx.pageNumber || 1),
          excerpt: ctx.pageText.trim().slice(0, 1800),
          verifiedOfficial: true,
          score: 130,
          meta: { textbookId: ctx.textbookId, editionId: tbEditionId, fromActiveReader: true },
        });
      }
    }
  }

  // 2. Resolve Chapter / Unit / Lesson & Objectives (strictly published unless staff override)
  if (ctx.chapterId && !resolvedContext.chapterTitle) {
    const chDoc = await adminDb.collection('chapters').doc(ctx.chapterId).get().catch(() => null);
    if (chDoc?.exists && isPublishedOrAllowed(chDoc.data()?.status, allowUnpublished)) {
      resolvedContext.chapterTitle = chDoc.data()?.title;
    }
  }
  if (ctx.unitId && !resolvedContext.unitTitle) {
    const uDoc = await adminDb.collection('units').doc(ctx.unitId).get().catch(() => null);
    if (uDoc?.exists && isPublishedOrAllowed(uDoc.data()?.status, allowUnpublished)) {
      resolvedContext.unitTitle = uDoc.data()?.title;
    }
  }

  if (ctx.lessonId) {
    const lDoc = await adminDb.collection('lessons').doc(ctx.lessonId).get().catch(() => null);
    if (lDoc?.exists) {
      const l = lDoc.data()!;
      const docSubject = inferDocSubject(l);
      if (isPublishedOrAllowed(l.status, allowUnpublished) && !subjectsConflict(ctx.subjectName, docSubject)) {
        resolvedContext.lessonTitle = l.title || resolvedContext.lessonTitle;
        const sc = l.structuredContent || {};
        const snippetParts = [
          l.description || '',
          sc.coreConcept || '',
          sc.detailedExplanation ? String(sc.detailedExplanation).slice(0, 900) : '',
          l.content ? String(l.content).slice(0, 900) : '',
          Array.isArray(sc.formulas)
            ? sc.formulas.map((f: any) => `${f.title}: ${f.latex} (${f.meaning})`).join('\n')
            : '',
          Array.isArray(l.learningObjectives) && l.learningObjectives.length > 0
            ? `الأهداف التعليمية: ${l.learningObjectives.join(' | ')}`
            : '',
        ].filter(Boolean);

        sources.push({
          sourceId: lDoc.id,
          sourceType: 'lesson',
          title: `الدرس المنهجي: ${l.title}`,
          textbookId: l.textbookDocumentId,
          editionId: l.editionId,
          pageNumber: l.textbookPageStart || ctx.printedPageNumber || ctx.pageNumber,
          printedPageNumber: l.textbookPageStart,
          excerpt: snippetParts.join('\n').slice(0, 1800),
          verifiedOfficial: true,
          score: 110,
          meta: { chapterId: l.chapterId, unitId: l.unitId, textbookId: l.textbookDocumentId, textbookPageEnd: l.textbookPageEnd },
        });

        const objSnap = await adminDb
          .collection('learningObjectives')
          .where('lessonId', '==', ctx.lessonId)
          .limit(10)
          .get()
          .catch(() => null);
        if (objSnap && !objSnap.empty) {
          const objText = objSnap.docs.map((d) => `- ${d.data().title} (${d.data().bloomLevel || ''})`).join('\n');
          sources.push({
            sourceId: `objectives_${ctx.lessonId}`,
            sourceType: 'learning_objective',
            title: `الأهداف التعليمية المعتمدة للدرس: ${l.title}`,
            excerpt: objText,
            verifiedOfficial: true,
            score: 95,
          });
        }
      }
    }
  } else {
    const lessonsSnap = await adminDb.collection('lessons').limit(80).get().catch(() => null);
    if (lessonsSnap && !lessonsSnap.empty) {
      for (const lDoc of lessonsSnap.docs) {
        const l = lDoc.data();
        if (!isPublishedOrAllowed(l.status, allowUnpublished)) continue;
        if (ctx.chapterId && l.chapterId !== ctx.chapterId) continue;
        if (ctx.subjectId && l.subjectId && l.subjectId !== ctx.subjectId) continue;
        if (ctx.termId && l.termId && l.termId !== ctx.termId) continue;
        if (ctx.editionId && l.editionId && l.editionId !== ctx.editionId) continue;
        const docSubject = inferDocSubject(l);
        if (subjectsConflict(ctx.subjectName, docSubject)) continue;

        const body = `${l.title || ''} ${l.description || ''} ${l.structuredContent?.coreConcept || ''} ${l.content || ''}`;
        const kwScore = scoreMatch(body, keywords);
        if (kwScore > 0 || (ctx.chapterId && ctx.chapterId === l.chapterId)) {
          sources.push({
            sourceId: lDoc.id,
            sourceType: 'lesson',
            title: `الدرس: ${l.title}`,
            textbookId: l.textbookDocumentId,
            editionId: l.editionId,
            pageNumber: l.textbookPageStart,
            printedPageNumber: l.textbookPageStart,
            excerpt: `${l.description || ''}\n${l.structuredContent?.coreConcept || l.content || ''}`.slice(0, 1000),
            verifiedOfficial: true,
            score: 65 + kwScore * 12,
            meta: { textbookId: l.textbookDocumentId, chapterId: l.chapterId, editionId: l.editionId },
          });
        }
      }
    }
  }

  // 3. Verified Ministerial Questions & Published Question Bank
  const availableMinisterialQuestions: any[] = [];
  const [minSnap, qbSnap] = await Promise.all([
    adminDb.collection('ministerialQuestions').limit(60).get().catch(() => null),
    adminDb.collection('questionBank').where('status', '==', 'published').limit(60).get().catch(() => null),
  ]);

  if (minSnap && !minSnap.empty) {
    for (const d of minSnap.docs) {
      const q = d.data();
      if (!allowUnpublished && q.verificationStatus === 'rejected') continue;
      if (ctx.chapterId && q.chapterId && q.chapterId !== ctx.chapterId) continue;
      if (ctx.subjectId && q.subjectId && q.subjectId !== ctx.subjectId) continue;
      if (ctx.gradeId && q.gradeId && q.gradeId !== ctx.gradeId) continue;
      if (ctx.termId && q.termId && q.termId !== ctx.termId) continue;
      const docSubject = inferDocSubject(q);
      if (subjectsConflict(ctx.subjectName, docSubject)) continue;

      const item = { id: d.id, ...q, isMinisterialVerified: true };
      const kwScore = scoreMatch(`${q.questionText || ''} ${q.topic || ''} ${q.ministerialYear || q.year || ''}`, keywords);
      if (kwScore > 0 || (ctx.lessonId && q.lessonId === ctx.lessonId) || (ctx.chapterId && q.chapterId === ctx.chapterId)) {
        availableMinisterialQuestions.push(item);
        sources.push({
          sourceId: d.id,
          sourceType: 'ministerial_question',
          title: `سؤال وزاري موثق (${q.ministerialYear || q.year || 'وزاري'} ${q.round || ''})`.trim(),
          excerpt: `${q.questionText || ''}\nالموضوع: ${q.topic || ''}`.slice(0, 700),
          verifiedOfficial: true,
          score: 60 + kwScore * 10,
          meta: { year: q.ministerialYear || q.year, round: q.round },
        });
      }
    }
  }

  if (qbSnap && !qbSnap.empty) {
    for (const d of qbSnap.docs) {
      const q = d.data();
      if (q.examOnly === true) continue;
      if (ctx.chapterId && q.chapterId && q.chapterId !== ctx.chapterId) continue;
      if (ctx.subjectId && q.subjectId && q.subjectId !== ctx.subjectId) continue;
      if (ctx.gradeId && q.gradeId && q.gradeId !== ctx.gradeId) continue;
      if (ctx.termId && q.termId && q.termId !== ctx.termId) continue;
      const docSubject = inferDocSubject(q);
      if (subjectsConflict(ctx.subjectName, docSubject)) continue;

      const kwScore = scoreMatch(`${q.questionText || ''} ${q.topic || ''}`, keywords);
      const lessonMatch = Boolean(ctx.lessonId && q.lessonId === ctx.lessonId);
      const chapterOnlyMatch = Boolean(!ctx.lessonId && !ctx.lessonTitle && ctx.chapterId && q.chapterId === ctx.chapterId);

      if (kwScore > 0 || lessonMatch || chapterOnlyMatch) {
        if (q.isMinisterial) {
          availableMinisterialQuestions.push({ id: d.id, ...q, isMinisterialVerified: true });
        }
        sources.push({
          sourceId: d.id,
          sourceType: q.isMinisterial ? 'ministerial_question' : 'question_bank',
          title: q.isMinisterial
            ? `سؤال وزاري في بنك الأسئلة (${q.ministerialYear || q.sourceYear || q.ministerialDetails?.year || 'معتمد'})`
            : `سؤال من بنك الأسئلة (${q.topic || 'تدريبي'})`,
          excerpt: `${q.questionText || ''}`.slice(0, 650),
          verifiedOfficial: Boolean(q.isMinisterial),
          score: (q.isMinisterial ? 58 : 45) + kwScore * 9,
        });
      }
    }
  }

  // Sort by highest official relevance score first and cap to top 10 chunks (includes published Supabase curriculum)
  const mergedSources = [...supabaseSources, ...sources];
  mergedSources.sort((a, b) => b.score - a.score);
  return {
    sources: mergedSources.slice(0, 10),
    resolvedContext,
    availableMinisterialQuestions: availableMinisterialQuestions.slice(0, 10),
  };
}

export async function getStudentLearningMemory(studentId: string): Promise<StudentLearningMemory> {
  const empty: StudentLearningMemory = {
    studentName: 'الطالب',
    grade: 'السادس الإعدادي',
    branch: 'العلمي',
    masteredTopics: [],
    weakTopics: [],
    recurringMistakes: [],
    mistakeCategorySummary: {},
    recentTextbooks: [],
  };

  if (!adminDb || !studentId) return empty;

  const [studentDoc, masterySnap, attemptsSnap, mistakesSnap, planSnap, tbProgSnap] = await Promise.all([
    adminDb.collection('students').doc(studentId).get().catch(() => null),
    adminDb.collection('studentTopicMastery').where('studentId', '==', studentId).get().catch(() => null),
    adminDb.collection('questionAttempts').where('studentId', '==', studentId).limit(100).get().catch(() => null),
    adminDb.collection('studentMistakes').where('studentId', '==', studentId).get().catch(() => null),
    adminDb.collection('studyPlans').where('studentId', '==', studentId).limit(3).get().catch(() => null),
    adminDb.collection('studentTextbookProgress').where('studentId', '==', studentId).limit(5).get().catch(() => null),
  ]);

  const sData = studentDoc?.exists ? studentDoc.data()! : {};
  const masteredTopics: Array<{ topic: string; accuracy: number }> = [];
  const weakTopics: Array<{ topic: string; accuracy: number; attempts: number }> = [];

  if (masterySnap && !masterySnap.empty) {
    for (const d of masterySnap.docs) {
      const m = d.data();
      const acc = Number(m.accuracy ?? m.masteryScore ?? 0);
      const topic = String(m.topic || d.id);
      if (acc >= 75) {
        masteredTopics.push({ topic, accuracy: acc });
      } else {
        weakTopics.push({ topic, accuracy: acc, attempts: Number(m.attemptCount || 1) });
      }
    }
  } else if (attemptsSnap && !attemptsSnap.empty) {
    // Fallback aggregation from raw questionAttempts
    const agg: Record<string, { total: number; correct: number }> = {};
    for (const d of attemptsSnap.docs) {
      const a = d.data();
      const t = String(a.topic || a.chapterId || 'عام');
      if (!agg[t]) agg[t] = { total: 0, correct: 0 };
      agg[t].total += 1;
      if (a.isCorrect) agg[t].correct += 1;
    }
    for (const [topic, st] of Object.entries(agg)) {
      const acc = Math.round((st.correct / st.total) * 100);
      if (acc >= 75 && st.total >= 2) masteredTopics.push({ topic, accuracy: acc });
      else if (acc < 70) weakTopics.push({ topic, accuracy: acc, attempts: st.total });
    }
  }

  const categorySummary: Record<string, number> = {};
  const recurringMistakes: StudentLearningMemory['recurringMistakes'] = [];
  if (mistakesSnap && !mistakesSnap.empty) {
    for (const d of mistakesSnap.docs) {
      const mk = d.data();
      const cat = String(mk.mistakeCategory || mk.mistakeType || 'Conceptual');
      categorySummary[cat] = (categorySummary[cat] || 0) + 1;
      if (!mk.resolved) {
        recurringMistakes.push({
          id: d.id,
          topic: String(mk.topic || 'عام'),
          category: cat,
          diagnosis: String(mk.diagnosis || ''),
          attemptCount: Number(mk.attemptCount || 1),
        });
      }
    }
  }
  recurringMistakes.sort((a, b) => b.attemptCount - a.attemptCount);

  const activePlan = planSnap && !planSnap.empty ? planSnap.docs[0].data() : null;
  const recentTextbooks = tbProgSnap
    ? tbProgSnap.docs.map((d) => ({
        textbookId: String(d.data().textbookId || ''),
        lastReadPage: Number(d.data().lastReadPage || 1),
        progressPercent: Number(d.data().progressPercent || 0),
      }))
    : [];

  return {
    studentName: String(sData.fullName || 'الطالب'),
    grade: String(sData.grade || 'السادس الإعدادي'),
    branch: String(sData.branch || 'العلمي'),
    masteredTopics: masteredTopics.slice(0, 8),
    weakTopics: weakTopics.sort((a, b) => a.accuracy - b.accuracy).slice(0, 8),
    recurringMistakes: recurringMistakes.slice(0, 8),
    mistakeCategorySummary: categorySummary,
    activeStudyPlanTitle: activePlan?.title,
    activeStudyPlanFocus: Array.isArray(activePlan?.focusTopics) ? activePlan.focusTopics.slice(0, 5) : undefined,
    recentTextbooks,
  };
}
