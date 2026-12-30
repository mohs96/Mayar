import express from 'express';
import fs from 'node:fs/promises';
import { GoogleGenAI, Type } from '@google/genai';
import { adminDb } from '../lib/firebaseAdmin';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import {
  SUPABASE_STORAGE_BUCKET,
  resolveSupabaseObjectPath,
} from '../lib/supabaseStorage';
import { GeminiChainError, generateContentWithFallback } from '../lib/aiModels';
import { getSharedGeminiClient } from '../lib/geminiClient';
import {
  AiClientError,
  isAnyAiProviderConfigured,
  resolveAiProviderOrNull,
} from '../services/aiClient';
import { authenticateFirebaseUser, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import { cleanupCompletedUploadIfTransient, getCompletedUploadFile } from './uploads';

export const curriculumFoundationRouter = express.Router();
curriculumFoundationRouter.use(authenticateFirebaseUser);

function normalizeArabicTitle(text: string): string {
  return String(text || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getGeminiClient(): GoogleGenAI | undefined {
  if (resolveAiProviderOrNull() === 'groq') return undefined;
  return getSharedGeminiClient();
}

async function generateCurriculumJsonWithFallback(
  ai: GoogleGenAI | undefined,
  request: { contents: any; config?: any }
): Promise<{ text: string; modelUsed: string }> {
  const { response, modelUsed } = await generateContentWithFallback(
    ai,
    () => ({
      contents: request.contents,
      config: request.config,
    }),
    {
      timeoutMs: 75000,
      contextLabel: 'CurriculumFoundation:extract',
    }
  );
  return {
    text: response.text || '{}',
    modelUsed,
  };
}

function classifyFoundationAiError(err: any): {
  status: number;
  errorCode: string;
  statusDetail: string;
  error: string;
} {
  if (err instanceof SyntaxError) {
    return {
      status: 502,
      errorCode: 'INVALID_JSON_RESPONSE',
      statusDetail: 'JSON_PARSE_ERROR',
      error: 'أرجع نموذج التحليل صيغة JSON غير مكتملة. جرّب تحليل ملف أصغر أو استخدام استوديو المنهج والحلول.',
    };
  }
  const rawStatus = Number(err?.status || err?.code || err?.error?.code || 0);
  const rawMsg = String(err?.message || '').toLowerCase();

  if (rawMsg.includes('gemini_api_key') || rawMsg.includes('api key not valid') || rawStatus === 401) {
    return {
      status: 503,
      errorCode: 'GEMINI_AUTH_ERROR',
      statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'API_KEY_INVALID',
      error: 'مفتاح GEMINI_API_KEY غير مضبوط أو غير صالح على الخادم.',
    };
  }
  if (rawStatus === 429 || rawMsg.includes('quota') || rawMsg.includes('resource_exhausted')) {
    return {
      status: 429,
      errorCode: 'GEMINI_QUOTA_EXCEEDED',
      statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'QUOTA_EXCEEDED',
      error: 'تم تجاوز حصة طلبات Gemini مؤقتاً (429). يرجى الانتظار دقيقة ثم المحاولة مجدداً.',
    };
  }
  if (rawStatus === 404 || rawMsg.includes('not found') || rawMsg.includes('not_found')) {
    return {
      status: 502,
      errorCode: 'GEMINI_MODEL_NOT_FOUND',
      statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'MODEL_NOT_FOUND',
      error: 'نموذج Gemini المحدد غير متوفر حالياً (404).',
    };
  }
  if (rawStatus === 400 || rawMsg.includes('invalid argument') || rawMsg.includes('payload')) {
    return {
      status: 400,
      errorCode: 'GEMINI_BAD_PAYLOAD',
      statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'INVALID_ARGUMENT',
      error: 'رفضت خدمة Gemini حجم أو صيغة الملف المرسل (400). استخدم استوديو المنهج والحلول لتفكيك الصفحات تدريجياً.',
    };
  }
  if (rawStatus === 504 || rawMsg.includes('timeout') || rawMsg.includes('deadline')) {
    return {
      status: 504,
      errorCode: 'GEMINI_TIMEOUT',
      statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'TIMEOUT',
      error: 'انتهت مهلة استخراج الهيكل من PDF (504). استخدم استوديو المنهج والحلول لتحليل دفعات من صفحتين.',
    };
  }
  if (rawStatus === 503 || rawMsg.includes('unavailable') || rawMsg.includes('overloaded')) {
    return {
      status: 503,
      errorCode: 'GEMINI_UNAVAILABLE',
      statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'UNAVAILABLE',
      error: 'خدمة Gemini غير متاحة مؤقتاً (503). يرجى إعادة المحاولة بعد قليل.',
    };
  }
  return {
    status: 502,
    errorCode: 'PDF_STRUCTURE_EXTRACTION_FAILED',
    statusDetail: rawStatus ? `HTTP_${rawStatus}` : 'UPSTREAM_ERROR',
    error: `فشل استخراج هيكل المنهج من ملفات PDF حالياً (${rawStatus ? `HTTP ${rawStatus}` : 'خطأ في التحليل'}). جرّب استوديو المنهج والحلول.`,
  };
}

const staffViewerRoles = ['admin', 'super_admin', 'editor', 'supervisor', 'teacher'];
const batchAdminRoles = ['admin', 'super_admin', 'editor'];

// ---------------------------------------------------------------------------
// 1. GET /api/curriculum-foundation/completion-stats — Real Firestore Truth
// ---------------------------------------------------------------------------
curriculumFoundationRouter.get(
  '/completion-stats',
  requireRoles(staffViewerRoles),
  async (_req: AuthenticatedRequest, res) => {
    if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

    try {
      const [
        countriesSnap,
        systemsSnap,
        stagesSnap,
        gradesSnap,
        branchesSnap,
        subjectsSnap,
        termsSnap,
        editionsSnap,
        textbooksSnap,
        pagesSnap,
        chaptersSnap,
        unitsSnap,
        lessonsSnap,
        objectivesSnap,
        questionBankSnap,
        ministerialQuestionsSnap,
        ministerialPapersSnap,
      ] = await Promise.all([
        adminDb.collection('countries').get(),
        adminDb.collection('educationSystems').get(),
        adminDb.collection('educationalStages').get(),
        adminDb.collection('gradeLevels').get(),
        adminDb.collection('academicBranches').get(),
        adminDb.collection('subjects').get(),
        adminDb.collection('terms').get(),
        adminDb.collection('curriculumBookEditions').get(),
        adminDb.collection('textbooks').get(),
        adminDb.collection('textbookPages').get(),
        adminDb.collection('chapters').get(),
        adminDb.collection('units').get(),
        adminDb.collection('lessons').get(),
        adminDb.collection('learningObjectives').get(),
        adminDb.collection('questionBank').get(),
        adminDb.collection('ministerialQuestions').get(),
        adminDb.collection('ministerialPapers').get(),
      ]);

      const grades = gradesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const subjects = subjectsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const textbooks = textbooksSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const pages = pagesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const chapters = chaptersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const units = unitsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const lessons = lessonsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const objectives = objectivesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const questions = questionBankSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const minMetas = ministerialQuestionsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

      const indexedPagesList = pages.filter(
        (p) =>
          p.extractionStatus !== 'failed' &&
          p.extractionStatus !== 'needs_ocr' &&
          String(p.extractedText || '').trim().length > 0
      );
      const ocrPagesList = pages.filter((p) => p.extractionMethod === 'ocr' && p.extractionStatus !== 'failed');
      const needsOcrPagesList = pages.filter((p) => p.extractionStatus === 'needs_ocr');
      const failedPagesList = pages.filter((p) => p.extractionStatus === 'failed');

      const publishedBooks = textbooks.filter((b) => b.status === 'published');
      const draftBooks = textbooks.filter((b) => !b.status || b.status === 'draft');
      const reviewBooks = textbooks.filter((b) => b.status === 'review' || b.status === 'approved');

      const totalDeclaredPages = textbooks.reduce((acc, b) => acc + Number(b.totalPages || 0), 0);
      const publishedQuestions = questions.filter((q) => q.status === 'published');
      const ministerialBankQuestions = questions.filter((q) => q.isMinisterial === true);
      const verifiedMinMetas = minMetas.filter((m) => m.verificationStatus === 'verified');

      // Pages grouped by textbookId
      const pagesByBook = new Map<string, any[]>();
      for (const p of pages) {
        const list = pagesByBook.get(p.textbookId) || [];
        list.push(p);
        pagesByBook.set(p.textbookId, list);
      }

      const booksStatus = textbooks.map((b) => {
        const bPages = pagesByBook.get(b.id) || [];
        const indexedCount = bPages.filter(
          (p) =>
            p.extractionStatus !== 'failed' &&
            p.extractionStatus !== 'needs_ocr' &&
            String(p.extractedText || '').trim().length > 0
        ).length;
        const ocrCount = bPages.filter((p) => p.extractionMethod === 'ocr' && p.extractionStatus !== 'failed').length;
        const needsOcrCount = bPages.filter((p) => p.extractionStatus === 'needs_ocr').length;
        const failedCount = bPages.filter((p) => p.extractionStatus === 'failed').length;
        const declared = Number(b.totalPages || 0);
        const coveragePercent = declared > 0 ? Math.min(100, Math.round((indexedCount / declared) * 100)) : indexedCount > 0 ? 100 : 0;
        const missingPagesCount = declared > 0 ? Math.max(0, declared - indexedCount) : 0;

        return {
          id: b.id,
          title: b.title || b.id,
          subjectId: b.subjectId || '',
          subjectName: b.subject || '',
          gradeId: b.gradeId || '',
          gradeName: b.grade || '',
          branchId: b.branchId || '',
          edition: b.edition || '',
          editionId: b.editionId || '',
          status: b.status || 'draft',
          pdfUrl: b.pdfUrl || '',
          sourceMode: b.sourceMode || 'single_pdf',
          chapterSourcesCount: Array.isArray(b.chapterSources) ? b.chapterSources.length : 0,
          expectedChaptersCount: Number(b.expectedChaptersCount || 0),
          totalDeclaredPages: declared,
          storedPagesCount: bPages.length,
          indexedPagesCount: indexedCount,
          ocrPagesCount: ocrCount,
          needsOcrPagesCount: needsOcrCount,
          failedPagesCount: failedCount,
          coveragePercent,
          missingPagesCount,
          isComplete: declared > 0 && indexedCount >= declared && failedCount === 0 && needsOcrCount === 0,
        };
      });

      const booksMissingContent = booksStatus.filter(
        (b) => b.storedPagesCount === 0 || b.missingPagesCount > 0 || b.failedPagesCount > 0 || b.needsOcrPagesCount > 0
      );

      // Build truthful Subject & Grade Coverage from existing Firestore collections
      const subjectCoverage = subjects.map((s) => {
        const subChapters = chapters.filter((c) => c.subjectId === s.id);
        const subChapterIds = new Set(subChapters.map((c) => c.id));
        const subUnits = units.filter((u) => subChapterIds.has(u.chapterId));
        const subLessons = lessons.filter((l) => l.subjectId === s.id || subChapterIds.has(l.chapterId));
        const subBooks = booksStatus.filter((b) => b.subjectId === s.id);
        const subPublishedBooks = subBooks.filter((b) => b.status === 'published');
        const subIndexedPages = subBooks.reduce((acc, b) => acc + b.indexedPagesCount, 0);
        const subQuestions = questions.filter((q) => q.subjectId === s.id);
        const subMinisterial = ministerialBankQuestions.filter((q) => q.subjectId === s.id);

        const isReady = subPublishedBooks.length > 0 && subIndexedPages > 0 && subLessons.length > 0;
        const isPartial = subChapters.length > 0 || subBooks.length > 0 || subLessons.length > 0 || subQuestions.length > 0;

        return {
          subjectId: s.id,
          subjectName: s.nameAr || s.nameEn || s.id,
          gradeId: s.gradeId || '',
          branchId: s.branchId || '',
          chaptersCount: subChapters.length,
          unitsCount: subUnits.length,
          lessonsCount: subLessons.length,
          textbooksCount: subBooks.length,
          publishedBooksCount: subPublishedBooks.length,
          indexedPagesCount: subIndexedPages,
          questionBankCount: subQuestions.length,
          ministerialCount: subMinisterial.length,
          status: isReady ? 'complete' : isPartial ? 'partial' : 'missing',
        };
      });

      const gradeCoverage = grades.map((g) => {
        const gSubjects = subjectCoverage.filter((s) => s.gradeId === g.id);
        const gBooks = booksStatus.filter((b) => b.gradeId === g.id);
        const gChapters = chapters.filter((c) => c.gradeId === g.id);
        const gLessons = lessons.filter((l) => l.gradeId === g.id);
        const readySubjects = gSubjects.filter((s) => s.status === 'complete').length;

        return {
          gradeId: g.id,
          gradeName: g.nameAr || g.id,
          stageId: g.stageId || '',
          isMinisterialExamYear: Boolean(g.isMinisterialExamYear),
          subjectsCount: gSubjects.length,
          readySubjectsCount: readySubjects,
          booksCount: gBooks.length,
          indexedPagesCount: gBooks.reduce((acc, b) => acc + b.indexedPagesCount, 0),
          chaptersCount: gChapters.length,
          lessonsCount: gLessons.length,
          completionPercent: gSubjects.length > 0 ? Math.round((readySubjects / gSubjects.length) * 100) : 0,
        };
      });

      // Compute Real Gaps Inventory (strictly from live Firestore state)
      const realGaps: Array<{
        id: string;
        severity: 'critical' | 'warning' | 'info';
        category: string;
        title: string;
        detail: string;
        affectedCount: number;
      }> = [];

      if (countriesSnap.size === 0 || stagesSnap.size === 0 || gradesSnap.size === 0 || subjectsSnap.size === 0) {
        realGaps.push({
          id: 'gap-hierarchy-not-persisted',
          severity: 'critical',
          category: 'hierarchy',
          title: 'التسلسل الهرمي (الدول/المراحل/الصفوف/المواد) غير مخزّن في Firestore بعد',
          detail: `الأعداد الحالية في Firestore: دول=${countriesSnap.size}, مراحل=${stagesSnap.size}, صفوف=${gradesSnap.size}, مواد=${subjectsSnap.size}. الواجهات تعرض قوائم افتراضية حتى يتم اعتماد الترحيل.`,
          affectedCount: 1,
        });
      }

      if (textbooks.length === 0) {
        realGaps.push({
          id: 'gap-no-textbooks',
          severity: 'critical',
          category: 'textbooks',
          title: 'لا توجد كتب منهجية مرفوعة في قاعدة البيانات (0 كتاب)',
          detail: 'مجموعة textbooks ومجموعة textbookPages فارغتان تماماً في الإنتاج، مما يجعل RAG يعتمد فقط على الدروس القليلة المتوفرة دون نصوص كتب.',
          affectedCount: 0,
        });
      } else {
        const emptyBooks = booksStatus.filter((b) => b.storedPagesCount === 0);
        if (emptyBooks.length > 0) {
          realGaps.push({
            id: 'gap-books-without-pages',
            severity: 'critical',
            category: 'textbooks',
            title: 'كتب مسجلة بدون صفحات مستخرجة',
            detail: `يوجد ${emptyBooks.length} كتاب بدون أي صفحات مفهرسة في textbookPages.`,
            affectedCount: emptyBooks.length,
          });
        }
      }

      if (failedPagesList.length > 0 || needsOcrPagesList.length > 0) {
        realGaps.push({
          id: 'gap-ocr-failures',
          severity: 'warning',
          category: 'ocr',
          title: 'صفحات تتطلب إعادة معالجة OCR أو مراجعة يدوية',
          detail: `يوجد ${failedPagesList.length} صفحة بحالة failed و ${needsOcrPagesList.length} صفحة بحالة needs_ocr مستبعدة تلقائياً من RAG.`,
          affectedCount: failedPagesList.length + needsOcrPagesList.length,
        });
      }

      if (lessons.length < 10) {
        realGaps.push({
          id: 'gap-low-lesson-coverage',
          severity: 'warning',
          category: 'curriculum',
          title: 'تغطية الدروس في Firestore محدودة جداً',
          detail: `إجمالي الدروس المسجلة في Firestore هو ${lessons.length} درس فقط، والأهداف التعليمية ${objectives.length} هدف.`,
          affectedCount: lessons.length,
        });
      }

      const lessonsWithoutPages = lessons.filter((l) => !l.textbookPageStart && (!l.linkedTextbookPageIds || l.linkedTextbookPageIds.length === 0));
      if (lessonsWithoutPages.length > 0) {
        realGaps.push({
          id: 'gap-lessons-unlinked-pages',
          severity: 'info',
          category: 'linking',
          title: 'دروس غير مربوطة بأرقام صفحات الكتاب',
          detail: `يوجد ${lessonsWithoutPages.length} من أصل ${lessons.length} درس لم يُحدد لها textbookPageStart أو صفحات مرتبطة.`,
          affectedCount: lessonsWithoutPages.length,
        });
      }

      if (ministerialBankQuestions.length === 0 && minMetas.length > 0) {
        realGaps.push({
          id: 'gap-ministerial-link',
          severity: 'warning',
          category: 'ministerial',
          title: 'بيانات تعريف وزارية غير مربوطة بأسئلة منشورة كافية',
          detail: `يوجد ${minMetas.length} سجل في ministerialQuestions مقابل ${ministerialBankQuestions.length} سؤال في questionBank بوسم وزاري.`,
          affectedCount: minMetas.length,
        });
      }

      return res.json({
        generatedAt: new Date().toISOString(),
        sourceTruth: 'live_firestore_only',
        hierarchyCounts: {
          countries: countriesSnap.size,
          educationSystems: systemsSnap.size,
          educationalStages: stagesSnap.size,
          gradeLevels: gradesSnap.size,
          academicBranches: branchesSnap.size,
          subjects: subjectsSnap.size,
          terms: termsSnap.size,
          bookEditions: editionsSnap.size,
          chapters: chaptersSnap.size,
          units: unitsSnap.size,
          lessons: lessonsSnap.size,
          learningObjectives: objectivesSnap.size,
        },
        textbookStats: {
          totalBooks: textbooks.length,
          publishedBooks: publishedBooks.length,
          draftBooks: draftBooks.length,
          reviewBooks: reviewBooks.length,
          totalDeclaredPages,
          totalStoredPages: pages.length,
          indexedPages: indexedPagesList.length,
          ocrPages: ocrPagesList.length,
          needsOcrPages: needsOcrPagesList.length,
          failedPages: failedPagesList.length,
          totalQuestionBank: questions.length,
          publishedQuestionBank: publishedQuestions.length,
          totalMinisterialQuestions: minMetas.length,
          verifiedMinisterialQuestions: verifiedMinMetas.length,
          ministerialBankQuestions: ministerialBankQuestions.length,
          totalMinisterialPapers: ministerialPapersSnap.size,
        },
        booksStatus,
        booksMissingContent,
        gradeCoverage,
        subjectCoverage,
        realGaps,
      });
    } catch (error: any) {
      console.error('Error building curriculum completion stats:', error);
      return res.status(500).json({ error: 'تعذر احتساب إحصائيات اكتمال المناهج.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 2. GET /api/curriculum-foundation/import-templates — CSV & JSON Templates
// ---------------------------------------------------------------------------
curriculumFoundationRouter.get(
  '/import-templates',
  requireRoles(staffViewerRoles),
  (_req: AuthenticatedRequest, res) => {
    const templates = [
      {
        entityType: 'textbooks',
        title: 'قالب استيراد الكتب المنهجية والإصدارات (Textbooks & Editions)',
        description: 'يسجل الكتاب الرسمي ويربطه بالبلد والمرحلة والصف والفرع والمادة والطبعة مع فارق ترقيم الصفحات (pdfPageOffset).',
        requiredFields: ['title', 'countryId', 'stageId', 'gradeId', 'subjectId', 'edition', 'status'],
        csvHeader: 'id,title,countryId,systemId,stageId,gradeId,branchId,subjectId,editionId,edition,publicationYear,totalPages,pdfPageOffset,pdfUrl,status',
        csvSample: [
          'id,title,countryId,systemId,stageId,gradeId,branchId,subjectId,editionId,edition,publicationYear,totalPages,pdfPageOffset,pdfUrl,status',
          '"tb-iq-g12-sci-math-2024","كتاب الرياضيات - السادس العلمي","iq","iq-public","iq-stage-preparatory","iq-grade-12","iq-branch-scientific","iq-g12-sci-math","ed-iq-math-g12-2024","الطبعة السادسة المنقحة 2024",2024,256,-4,"","draft"',
        ].join('\n'),
        jsonSample: [
          {
            id: 'tb-iq-g12-sci-math-2024',
            title: 'كتاب الرياضيات - السادس العلمي',
            countryId: 'iq',
            systemId: 'iq-public',
            stageId: 'iq-stage-preparatory',
            gradeId: 'iq-grade-12',
            branchId: 'iq-branch-scientific',
            subjectId: 'iq-g12-sci-math',
            editionId: 'ed-iq-math-g12-2024',
            edition: 'الطبعة السادسة المنقحة 2024',
            publicationYear: 2024,
            totalPages: 256,
            pdfPageOffset: -4,
            pdfUrl: '',
            status: 'draft',
          },
        ],
      },
      {
        entityType: 'textbook_pages',
        title: 'قالب فهرسة صفحات الكتب (Textbook Pages — Dual PDF/Printed Numbering)',
        description: 'يفهرس نص كل صفحة مع الفصل الصريح بين رقم صفحة PDF ورقم الصفحة المطبوع وحالة الاستخراج (indexed/needs_ocr/failed).',
        requiredFields: ['textbookId', 'pdfPageNumber', 'printedPageNumber', 'extractedText'],
        csvHeader: 'textbookId,editionId,pdfPageNumber,printedPageNumber,subjectId,chapterId,unitId,lessonId,title,summary,extractionMethod,extractionStatus,extractedText,status',
        csvSample: [
          'textbookId,editionId,pdfPageNumber,printedPageNumber,subjectId,chapterId,unitId,lessonId,title,summary,extractionMethod,extractionStatus,extractedText,status',
          '"tb-iq-g12-sci-math-2024","ed-iq-math-g12-2024",15,11,"iq-g12-sci-math","ch-complex-numbers","","","الحاجة إلى توسيع مجموعة الأعداد الحقيقية","تعريف الوحدة التخيلية i وتبسيط قوى i","text","indexed","عند حل المعادلة x^2 + 1 = 0 نجد أن x^2 = -1 ومنها نعرف الوحدة التخيلية i = sqrt(-1)","draft"',
        ].join('\n'),
        jsonSample: [
          {
            textbookId: 'tb-iq-g12-sci-math-2024',
            editionId: 'ed-iq-math-g12-2024',
            pdfPageNumber: 15,
            printedPageNumber: 11,
            subjectId: 'iq-g12-sci-math',
            chapterId: 'ch-complex-numbers',
            lessonId: '',
            title: 'الحاجة إلى توسيع مجموعة الأعداد الحقيقية',
            summary: 'تعريف الوحدة التخيلية i وتبسيط قوى i',
            extractionMethod: 'text',
            extractionStatus: 'indexed',
            extractedText: 'عند حل المعادلة x^2 + 1 = 0 نجد أن x^2 = -1 ومنها نعرف الوحدة التخيلية i = sqrt(-1)',
            status: 'draft',
          },
        ],
      },
      {
        entityType: 'curriculum_lessons',
        title: 'قالب الفصول والوحدات والدروس (Chapters / Units / Lessons)',
        description: 'يستورد الدروس مرتبطة بالفصل والوحدة والمادة والكورس مع نطاق الصفحات والأهداف التعليمية.',
        requiredFields: ['id', 'title', 'chapterId', 'unitId', 'subjectId'],
        csvHeader: 'id,title,countryId,gradeId,branchId,subjectId,termId,chapterId,unitId,order,duration,textbookId,textbookPageStart,textbookPageEnd,learningObjectives,status',
        csvSample: [
          'id,title,countryId,gradeId,branchId,subjectId,termId,chapterId,unitId,order,duration,textbookId,textbookPageStart,textbookPageEnd,learningObjectives,status',
          '"lsn-iq-math-g12-1-1","الأعداد المركبة والصورة الجبرية","iq","iq-grade-12","iq-branch-scientific","iq-g12-sci-math","iq-g12-sci-math-term-1","ch-complex-numbers","unit-1",1,25,"tb-iq-g12-sci-math-2024",11,16,"فهم الوحدة التخيلية i|كتابة العدد المركب بالصورة a+bi","draft"',
        ].join('\n'),
        jsonSample: [
          {
            id: 'lsn-iq-math-g12-1-1',
            title: 'الأعداد المركبة والصورة الجبرية',
            countryId: 'iq',
            gradeId: 'iq-grade-12',
            branchId: 'iq-branch-scientific',
            subjectId: 'iq-g12-sci-math',
            termId: 'iq-g12-sci-math-term-1',
            chapterId: 'ch-complex-numbers',
            unitId: 'unit-1',
            order: 1,
            duration: 25,
            textbookId: 'tb-iq-g12-sci-math-2024',
            textbookPageStart: 11,
            textbookPageEnd: 16,
            learningObjectives: ['فهم الوحدة التخيلية i', 'كتابة العدد المركب بالصورة a+bi'],
            status: 'draft',
          },
        ],
      },
      {
        entityType: 'ministerial_questions',
        title: 'قالب استيراد الأسئلة الوزارية الرسمية (Ministerial Questions)',
        description: 'يربط السؤال الوزاري بسنته ودوره ودرجته وبالتسلسل الهرمي العراقي مع الحفاظ على حظر الإجابات عن الطالب قبل المحاولة.',
        requiredFields: ['year', 'round', 'questionText', 'correctAnswer', 'subjectId', 'gradeId'],
        csvHeader: 'year,round,marks,countryId,gradeId,branchId,subjectId,termId,chapterId,lessonId,questionType,difficulty,topic,questionText,options,correctAnswer,solution,verificationStatus,status',
        csvSample: [
          'year,round,marks,countryId,gradeId,branchId,subjectId,termId,chapterId,lessonId,questionType,difficulty,topic,questionText,options,correctAnswer,solution,verificationStatus,status',
          '2023,"first",10,"iq","iq-grade-12","iq-branch-scientific","iq-g12-sci-math","iq-g12-sci-math-term-1","ch-complex-numbers","","essay","medium","مبرهنة ديموافر","احسب باستخدام مبرهنة ديموافر (1 + i)^8","","16","نحول إلى الصيغة القطبية r=sqrt(2), theta=pi/4 ثم نطبق ديموافر ليكون الناتج 16","verified","draft"',
        ].join('\n'),
        jsonSample: [
          {
            year: 2023,
            round: 'first',
            marks: 10,
            countryId: 'iq',
            gradeId: 'iq-grade-12',
            branchId: 'iq-branch-scientific',
            subjectId: 'iq-g12-sci-math',
            termId: 'iq-g12-sci-math-term-1',
            chapterId: 'ch-complex-numbers',
            lessonId: '',
            questionType: 'essay',
            difficulty: 'medium',
            topic: 'مبرهنة ديموافر',
            questionText: 'احسب باستخدام مبرهنة ديموافر (1 + i)^8',
            options: [],
            correctAnswer: '16',
            solution: 'نحول إلى الصيغة القطبية r=sqrt(2), theta=pi/4 ثم نطبق ديموافر ليكون الناتج 16',
            verificationStatus: 'verified',
            status: 'draft',
          },
        ],
      },
      {
        entityType: 'subjects_hierarchy',
        title: 'قالب تأسيس المواد والكورسات (Subjects & Terms)',
        description: 'يضيف مادة دراسية مرتبطة بالبلد والنظام والمرحلة والصف والفرع مع الفصول الدراسية (الكورس الأول/الثاني).',
        requiredFields: ['id', 'nameAr', 'countryId', 'stageId', 'gradeId'],
        csvHeader: 'id,nameAr,nameEn,shortCode,countryId,systemId,stageId,gradeId,branchId,isMinisterialSubject,order,status',
        csvSample: [
          'id,nameAr,nameEn,shortCode,countryId,systemId,stageId,gradeId,branchId,isMinisterialSubject,order,status',
          '"iq-g12-sci-physics","الفيزياء (السادس العلمي)","Physics (6th Scientific)","PHY12","iq","iq-public","iq-stage-preparatory","iq-grade-12","iq-branch-scientific",true,2,"draft"',
        ].join('\n'),
        jsonSample: [
          {
            id: 'iq-g12-sci-physics',
            nameAr: 'الفيزياء (السادس العلمي)',
            nameEn: 'Physics (6th Scientific)',
            shortCode: 'PHY12',
            countryId: 'iq',
            systemId: 'iq-public',
            stageId: 'iq-stage-preparatory',
            gradeId: 'iq-grade-12',
            branchId: 'iq-branch-scientific',
            isMinisterialSubject: true,
            order: 2,
            status: 'draft',
          },
        ],
      },
    ];

    return res.json({ templates });
  }
);

// ---------------------------------------------------------------------------
// 3. POST /api/curriculum-foundation/import-batch — Dry-run + Sandbox + Rollback
// ---------------------------------------------------------------------------
const ENTITY_CONFIG: Record<
  string,
  {
    targetCollection: string;
    required: string[];
    getDedupKey: (row: any) => string;
  }
> = {
  textbooks: {
    targetCollection: 'textbooks',
    required: ['title', 'countryId', 'gradeId', 'subjectId'],
    getDedupKey: (r) =>
      `${String(r.countryId || 'iq').toLowerCase()}__${String(r.gradeId || '').toLowerCase()}__${String(r.subjectId || '').toLowerCase()}__${String(r.editionId || r.edition || '').trim().toLowerCase()}__${String(r.title || '').trim().toLowerCase()}`,
  },
  textbook_pages: {
    targetCollection: 'textbookPages',
    required: ['textbookId', 'extractedText'],
    getDedupKey: (r) => {
      const chPart = r.chapterSourceId
        ? `ch_${String(r.chapterSourceId)}`
        : r.chapterOrder
        ? `ch_${Number(r.chapterOrder)}`
        : '';
      const base = `${String(r.textbookId || '')}__${String(r.editionId || 'default')}`;
      return chPart
        ? `${base}__${chPart}__p${Number(r.pdfPageNumber || r.pageNumber || 1)}`
        : `${base}__p${Number(r.pdfPageNumber || r.pageNumber || 1)}`;
    },
  },
  curriculum_lessons: {
    targetCollection: 'lessons',
    required: ['title', 'chapterId', 'unitId', 'subjectId'],
    getDedupKey: (r) =>
      `${String(r.subjectId || '')}__${String(r.chapterId || '')}__${String(r.unitId || '')}__${String(r.title || '').trim().toLowerCase()}`,
  },
  ministerial_questions: {
    targetCollection: 'questionBank',
    required: ['questionText', 'correctAnswer', 'subjectId', 'gradeId'],
    getDedupKey: (r) =>
      `${Number(r.year || 0)}__${String(r.round || 'first')}__${String(r.subjectId || '')}__${String(r.questionText || '').trim().slice(0, 120)}`,
  },
  subjects_hierarchy: {
    targetCollection: 'subjects',
    required: ['nameAr', 'countryId', 'gradeId'],
    getDedupKey: (r) =>
      `${String(r.countryId || 'iq')}__${String(r.gradeId || '')}__${String(r.branchId || 'general')}__${String(r.nameAr || '').trim().toLowerCase()}`,
  },
};

curriculumFoundationRouter.post(
  '/import-batch',
  requireRoles(batchAdminRoles),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

    try {
      const { entityType, items, mode = 'dry_run', confirmProductionWrite = false } = req.body || {};
      const config = ENTITY_CONFIG[String(entityType || '')];
      if (!config) {
        return res.status(400).json({ error: 'نوع الكيان غير مدعوم للاستيراد.' });
      }
      if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
        return res.status(400).json({ error: 'يجب إرسال مصفوفة عناصر بين 1 و 500 صف.' });
      }
      if (!['dry_run', 'sandbox', 'commit'].includes(mode)) {
        return res.status(400).json({ error: 'وضع التنفيذ يجب أن يكون dry_run أو sandbox أو commit.' });
      }
      if (mode === 'commit' && confirmProductionWrite !== true) {
        return res.status(400).json({
          error: 'يتطلب الترحيل الإنتاجي (commit) تأكيداً صريحاً confirmProductionWrite: true بعد مراجعة dry_run.',
        });
      }

      const targetCollection =
        mode === 'sandbox' ? `sandbox_${config.targetCollection}` : config.targetCollection;

      // Load existing keys for duplicate checking
      const existingSnap = await adminDb.collection(targetCollection).limit(1000).get();
      const existingKeys = new Set<string>();
      existingSnap.docs.forEach((d) => {
        const data = d.data();
        existingKeys.add(data.dedupKey || config.getDedupKey(data));
      });

      const batchSeenKeys = new Set<string>();
      const validRows: Array<{ index: number; docId?: string; dedupKey: string; payload: any }> = [];
      const errors: Array<{ index: number; reasons: string[] }> = [];
      const duplicates: Array<{ index: number; dedupKey: string; reason: string }> = [];

      items.forEach((raw: any, index: number) => {
        const reasons: string[] = [];
        if (!raw || typeof raw !== 'object') {
          errors.push({ index, reasons: ['صف غير صالح'] });
          return;
        }
        for (const reqField of config.required) {
          const v = raw[reqField];
          if (v === undefined || v === null || String(v).trim() === '') {
            reasons.push(`الحقل الإلزامي مفقود: ${reqField}`);
          }
        }
        if (entityType === 'textbook_pages') {
          const pdfP = Number(raw.pdfPageNumber || raw.pageNumber || 0);
          const printP = Number(raw.printedPageNumber || raw.pageNumber || pdfP);
          if (!Number.isFinite(pdfP) || pdfP <= 0) reasons.push('pdfPageNumber يجب أن يكون > 0');
          if (!Number.isFinite(printP) || printP <= 0) reasons.push('printedPageNumber يجب أن يكون > 0');
        }
        if (reasons.length > 0) {
          errors.push({ index, reasons });
          return;
        }

        const dedupKey = config.getDedupKey(raw);
        if (existingKeys.has(dedupKey)) {
          duplicates.push({ index, dedupKey, reason: 'موجود مسبقاً في قاعدة البيانات' });
          return;
        }
        if (batchSeenKeys.has(dedupKey)) {
          duplicates.push({ index, dedupKey, reason: 'مكرر داخل نفس ملف الاستيراد' });
          return;
        }
        batchSeenKeys.add(dedupKey);

        const cleanRow = Object.fromEntries(
          Object.entries(raw).filter(([, v]) => v !== undefined)
        );
        if (entityType === 'textbook_pages') {
          cleanRow.pdfPageNumber = Number(cleanRow.pdfPageNumber || cleanRow.pageNumber || 1);
          cleanRow.printedPageNumber = Number(cleanRow.printedPageNumber || cleanRow.pageNumber || cleanRow.pdfPageNumber);
          cleanRow.pageNumber = cleanRow.printedPageNumber;
          cleanRow.extractionMethod = cleanRow.extractionMethod || 'text';
          cleanRow.extractionStatus = cleanRow.extractionStatus || 'indexed';
        }
        if (entityType === 'ministerial_questions') {
          cleanRow.isMinisterial = true;
        }
        cleanRow.dedupKey = dedupKey;
        cleanRow.status = cleanRow.status || 'draft';

        validRows.push({
          index,
          docId: cleanRow.id ? String(cleanRow.id) : undefined,
          dedupKey,
          payload: cleanRow,
        });
      });

      if (mode === 'dry_run') {
        return res.json({
          mode: 'dry_run',
          entityType,
          targetCollection,
          totalReceived: items.length,
          validCount: validRows.length,
          duplicateCount: duplicates.length,
          errorCount: errors.length,
          duplicates,
          errors,
          previewValid: validRows.slice(0, 10),
        });
      }

      // Sandbox or Confirmed Commit execution with Batch Manifest for Rollback
      const batchRef = adminDb.collection('curriculumImportBatches').doc();
      const nowIso = new Date().toISOString();
      const createdRefs: string[] = [];
      const chunkSize = 400;

      for (let i = 0; i < validRows.length; i += chunkSize) {
        const chunk = validRows.slice(i, i + chunkSize);
        const wb = adminDb.batch();
        for (const row of chunk) {
          const docRef = row.docId
            ? adminDb.collection(targetCollection).doc(row.docId)
            : adminDb.collection(targetCollection).doc();
          wb.set(docRef, {
            ...row.payload,
            id: docRef.id,
            importBatchId: batchRef.id,
            isSandbox: mode === 'sandbox',
            createdAt: row.payload.createdAt || nowIso,
            updatedAt: nowIso,
          });
          createdRefs.push(`${targetCollection}/${docRef.id}`);
        }
        await wb.commit();
      }

      const manifest = {
        id: batchRef.id,
        entityType: String(entityType),
        mode,
        targetCollection,
        createdBy: req.user.uid,
        createdByEmail: req.user.email || '',
        totalRows: items.length,
        insertedCount: createdRefs.length,
        skippedDuplicates: duplicates.length,
        errorCount: errors.length,
        status: 'committed',
        createdRefs,
        isSandbox: mode === 'sandbox',
        createdAt: nowIso,
      };
      await batchRef.set(manifest);

      return res.json({
        ...manifest,
        duplicates,
        errors,
      });
    } catch (error: any) {
      console.error('Import batch error:', error);
      return res.status(500).json({ error: 'فشل تنفيذ دفعة الاستيراد حالياً.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. POST /api/curriculum-foundation/rollback/:batchId — Atomic Rollback
// ---------------------------------------------------------------------------
curriculumFoundationRouter.post(
  '/rollback/:batchId',
  requireRoles(batchAdminRoles),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

    try {
      const batchRef = adminDb.collection('curriculumImportBatches').doc(req.params.batchId);
      const batchSnap = await batchRef.get();
      if (!batchSnap.exists) {
        return res.status(404).json({ error: 'دفعة الاستيراد غير موجودة.' });
      }

      const data = batchSnap.data()!;
      const refs: string[] = Array.isArray(data.createdRefs) ? data.createdRefs : [];
      let deletedCount = 0;

      for (let i = 0; i < refs.length; i += 400) {
        const chunk = refs.slice(i, i + 400);
        const wb = adminDb.batch();
        for (const pathStr of chunk) {
          const parts = pathStr.split('/');
          if (parts.length === 2) {
            wb.delete(adminDb.collection(parts[0]).doc(parts[1]));
            deletedCount++;
          }
        }
        await wb.commit();
      }

      await batchRef.update({
        status: 'rolled_back',
        rolledBackAt: new Date().toISOString(),
        rolledBackBy: req.user.uid,
      });

      return res.json({
        success: true,
        batchId: batchRef.id,
        deletedCount,
      });
    } catch (error: any) {
      console.error('Rollback batch error:', error);
      return res.status(500).json({ error: 'فشل التراجع عن الدفعة حالياً.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. POST /api/curriculum-foundation/extract-pdf-structure — Gemini AI PDF -> Chapters/Units/Lessons/ConceptRelations
// ---------------------------------------------------------------------------
curriculumFoundationRouter.post(
  '/extract-pdf-structure',
  requireRoles(batchAdminRoles),
  async (req: AuthenticatedRequest, res) => {
    try {
      const {
        files,
        subjectId = 'iq-g12-sci-math',
        subjectName = 'الرياضيات',
        gradeId = 'iq-grade-12',
        gradeLabel = 'السادس الإعدادي',
        branchLabel = 'الفرع العلمي',
      } = req.body || {};

      if (!Array.isArray(files) || files.length === 0 || files.length > 12) {
        return res.status(400).json({
          error: 'يجب إرسال ما بين 1 و 12 ملف PDF أو عينات نصوص مستخرجة للتحليل.',
        });
      }

      const validFiles = files.filter(
        (f: any) =>
          f &&
          typeof f.fileName === 'string' &&
          ((typeof f.fileId === 'string' && f.fileId.trim().length > 0) ||
            (typeof f.storageKey === 'string' && f.storageKey.trim().length > 0) ||
            (typeof f.uploadId === 'string' && f.uploadId.trim().length > 0) ||
            (typeof f.pdfBase64 === 'string' && f.pdfBase64.trim().length > 20) ||
            (Array.isArray(f.pagesSample) && f.pagesSample.length > 0))
      );

      if (validFiles.length === 0) {
        return res.status(400).json({
          errorCode: 'NO_VALID_PDF_INPUT',
          error: 'الملفات المرسلة لا تحتوي على بيانات PDF صالحة أو معرف ملف Supabase أو مقتطفات صفحات.',
        });
      }

      if (!isAnyAiProviderConfigured()) {
        return res.status(503).json({
          code: 'AI_KEY_MISSING',
          errorCode: 'AI_KEY_MISSING',
          statusDetail: 'MISSING_API_KEY',
          error: 'لا يوجد مفتاح مزوّد ذكاء اصطناعي مضبوط على الخادم (GROQ_API_KEY أو GEMINI_API_KEY).',
        });
      }

      const activeProvider = resolveAiProviderOrNull();
      const ai = getGeminiClient();
      const supabaseAdmin = getSupabaseAdminClient();
      const isServerless = Boolean(process.env.VERCEL);
      const uploadedGeminiFileNames: string[] = [];
      const uploadIdsToCleanup: string[] = [];

      // Build multimodal parts respecting serverless limits (inlineData <= 4MB on Vercel, Supabase Storage downloads supported)
      const parts: any[] = [];
      let cumulativeBase64Bytes = 0;
      let hasAttachedDocument = false;
      const MAX_INLINE_BYTES = isServerless ? 4 * 1024 * 1024 : 18 * 1024 * 1024;
      const MAX_STORAGE_INLINE_BYTES = 18 * 1024 * 1024;
      const textSummaries: string[] = [];

      for (let i = 0; i < validFiles.length; i++) {
        const f = validFiles[i];
        const fileId = typeof f.fileId === 'string' ? f.fileId.trim() : '';
        const storageKeyInput = typeof f.storageKey === 'string' ? f.storageKey.trim() : '';
        const uploadId = typeof f.uploadId === 'string' ? f.uploadId.trim() : '';
        const sampleSnippet = Array.isArray(f.pagesSample)
          ? f.pagesSample
              .slice(0, 30)
              .map(
                (p: any) =>
                  `[صفحة ${Number(p.pageNumber || 1)}]: ${String(p.text || '').slice(0, 700)}`
              )
              .join('\n')
          : '';

        if ((fileId || storageKeyInput) && supabaseAdmin) {
          let resolvedPath = '';
          if (storageKeyInput) {
            resolvedPath = resolveSupabaseObjectPath(storageKeyInput);
          } else if (fileId) {
            const { data: fileRec } = await supabaseAdmin
              .from('educational_files')
              .select('storage_key, r2_object_key, size_bytes')
              .eq('id', fileId)
              .maybeSingle();
            const rawKey = String(fileRec?.storage_key || fileRec?.r2_object_key || '').trim();
            if (rawKey) {
              resolvedPath = resolveSupabaseObjectPath(rawKey);
            }
          }

          if (resolvedPath) {
            const { data: downloadedBlob, error: dlErr } = await supabaseAdmin.storage
              .from(SUPABASE_STORAGE_BUCKET)
              .download(resolvedPath);
            if (!dlErr && downloadedBlob) {
              const arrayBuf = await downloadedBlob.arrayBuffer();
              if (arrayBuf.byteLength > 0 && arrayBuf.byteLength <= MAX_STORAGE_INLINE_BYTES) {
                if (cumulativeBase64Bytes + arrayBuf.byteLength <= MAX_STORAGE_INLINE_BYTES) {
                  cumulativeBase64Bytes += arrayBuf.byteLength;
                  const fileBuf = Buffer.from(arrayBuf);
                  const {
                    createScannedPdfError,
                    DocumentExtractionError,
                    extractDocumentText,
                    isDocxMimeOrName,
                    isLegacyDocMimeOrName,
                  } = await import('../lib/documentTextExtractor');
                  const { hasConfiguredVisionSupport } = await import('../services/aiClient');
                  const fName = String(f.fileName || resolvedPath);
                  const fMime = String(f.mimeType || '');
                  if (activeProvider === 'groq' || isDocxMimeOrName(fMime, fName) || isLegacyDocMimeOrName(fMime, fName)) {
                    try {
                      const docRes = await extractDocumentText({ buffer: fileBuf, mimeType: fMime, filename: fName });
                      if (!docRes.isEmptyText) {
                        parts.push({
                          text: `[محتوى نصي مستخرج من "${fName}" (${docRes.format.toUpperCase()})]\n${docRes.text}`,
                        });
                        hasAttachedDocument = true;
                      } else if (docRes.format === 'pdf' && hasConfiguredVisionSupport()) {
                        parts.push({ inlineData: { mimeType: 'application/pdf', data: fileBuf.toString('base64') } });
                        hasAttachedDocument = true;
                      } else if (docRes.format === 'pdf') {
                        const scannedErr = createScannedPdfError();
                        return res.status(scannedErr.status).json(scannedErr.toJSONPayload());
                      }
                    } catch (docErr: any) {
                      if (docErr instanceof DocumentExtractionError) {
                        return res.status(docErr.status).json(docErr.toJSONPayload());
                      }
                      throw docErr;
                    }
                  } else {
                    parts.push({
                      inlineData: {
                        mimeType: 'application/pdf',
                        data: fileBuf.toString('base64'),
                      },
                    });
                    hasAttachedDocument = true;
                  }
                }
              }
            } else if (dlErr) {
              console.warn(
                '[extract-pdf-structure] Supabase Storage download warning:',
                String(dlErr.message || dlErr).slice(0, 180)
              );
            }
          }
        } else if (uploadId && !isServerless) {
          // Local dev fallback only — serverless /tmp uploadId maps are unsupported on Vercel
          const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
          const uploadedRec = await getCompletedUploadFile(uploadId, req.user.uid, isAdmin);
          if (uploadedRec) {
            uploadIdsToCleanup.push(uploadId);
            if (activeProvider === 'groq' || !ai) {
              try {
                const fileBuf = await fs.readFile(uploadedRec.filePath);
                const {
                  createScannedPdfError,
                  DocumentExtractionError,
                  extractDocumentText,
                } = await import('../lib/documentTextExtractor');
                const { hasConfiguredVisionSupport } = await import('../services/aiClient');
                try {
                  const docRes = await extractDocumentText({
                    buffer: fileBuf,
                    filename: String(f.fileName || uploadedRec.fileName),
                  });
                  if (!docRes.isEmptyText) {
                    parts.push({
                      text: `[محتوى نصي مستخرج من "${uploadedRec.fileName}"]\n${docRes.text}`,
                    });
                    hasAttachedDocument = true;
                  } else if (docRes.format === 'pdf' && hasConfiguredVisionSupport()) {
                    parts.push({
                      inlineData: {
                        mimeType: 'application/pdf',
                        data: fileBuf.toString('base64'),
                      },
                    });
                    hasAttachedDocument = true;
                  } else if (docRes.format === 'pdf') {
                    const scannedErr = createScannedPdfError();
                    return res.status(scannedErr.status).json(scannedErr.toJSONPayload());
                  }
                } catch (docErr: any) {
                  if (docErr instanceof DocumentExtractionError) {
                    return res.status(docErr.status).json(docErr.toJSONPayload());
                  }
                  throw docErr;
                }
              } catch (readErr) {
                console.warn('Local PDF read warning in extract-pdf-structure:', readErr);
              }
            } else {
              try {
                let gemFile = await ai.files.upload({
                  file: uploadedRec.filePath,
                  config: {
                    mimeType: 'application/pdf',
                    displayName: String(f.fileName || uploadedRec.fileName).slice(0, 120),
                  },
                });
                let polls = 0;
                while (String(gemFile.state) === 'PROCESSING' && polls < 45) {
                  await new Promise((r) => setTimeout(r, 2000));
                  gemFile = await ai.files.get({ name: gemFile.name! });
                  polls++;
                }
                if (gemFile.name && gemFile.uri && String(gemFile.state) !== 'FAILED') {
                  uploadedGeminiFileNames.push(gemFile.name);
                  parts.push({
                    fileData: {
                      fileUri: gemFile.uri,
                      mimeType: 'application/pdf',
                    },
                  });
                  hasAttachedDocument = true;
                }
              } catch (gemUploadErr) {
                console.warn('Gemini Files API upload warning in extract-pdf-structure:', gemUploadErr);
              }
            }
          }
        } else {
          const rawB64 = typeof f.pdfBase64 === 'string'
            ? f.pdfBase64.replace(/^data:[^;]+;base64,/i, '').trim()
            : '';
          const estBytes = Math.floor((rawB64.length * 3) / 4);

          if (rawB64 && estBytes > 0 && cumulativeBase64Bytes + estBytes <= MAX_INLINE_BYTES) {
            cumulativeBase64Bytes += estBytes;
            const fileBuf = Buffer.from(rawB64, 'base64');
            const fName = String(f.fileName || 'document.pdf');
            const fMime = String(f.mimeType || 'application/pdf');
            const {
              createScannedPdfError,
              DocumentExtractionError,
              extractDocumentText,
              isDocxMimeOrName,
              isLegacyDocMimeOrName,
            } = await import('../lib/documentTextExtractor');
            const { hasConfiguredVisionSupport } = await import('../services/aiClient');
            if (activeProvider === 'groq' || isDocxMimeOrName(fMime, fName) || isLegacyDocMimeOrName(fMime, fName)) {
              try {
                const docRes = await extractDocumentText({ buffer: fileBuf, mimeType: fMime, filename: fName });
                if (!docRes.isEmptyText) {
                  parts.push({
                    text: `[محتوى نصي مستخرج من "${fName}" (${docRes.format.toUpperCase()})]\n${docRes.text}`,
                  });
                  hasAttachedDocument = true;
                } else if (docRes.format === 'pdf' && hasConfiguredVisionSupport()) {
                  parts.push({ inlineData: { mimeType: 'application/pdf', data: rawB64 } });
                  hasAttachedDocument = true;
                } else if (docRes.format === 'pdf') {
                  const scannedErr = createScannedPdfError();
                  return res.status(scannedErr.status).json(scannedErr.toJSONPayload());
                }
              } catch (docErr: any) {
                if (docErr instanceof DocumentExtractionError) {
                  return res.status(docErr.status).json(docErr.toJSONPayload());
                }
                throw docErr;
              }
            } else {
              parts.push({
                inlineData: {
                  mimeType: 'application/pdf',
                  data: rawB64,
                },
              });
              hasAttachedDocument = true;
            }
          } else if (rawB64 && estBytes > MAX_INLINE_BYTES && !sampleSnippet) {
            return res.status(413).json({
              errorCode: 'INLINE_PDF_TOO_LARGE',
              statusDetail: isServerless ? 'VERCEL_4MB_LIMIT' : 'INLINE_LIMIT',
              error:
                'حجم ملف PDF المرسل مباشرةً يتجاوز حد الطلب السحابي (4MB). ارفعه عبر Supabase Storage (حتى 50MB) أو استخدم استوديو المنهج والحلول.',
            });
          }
        }

        if (uploadId && isServerless && !hasAttachedDocument && !sampleSnippet) {
          return res.status(400).json({
            errorCode: 'SERVERLESS_UPLOAD_ID_UNSUPPORTED',
            statusDetail: 'TMP_UNSUPPORTED_ON_VERCEL',
            error:
              'معرف الرفع المؤقت (/tmp uploadId) غير مدعوم على خادم Vercel السحابي. يرجى الرفع عبر Supabase Storage أو استخدام استوديو المنهج والحلول.',
          });
        }

        textSummaries.push(
          `ملف ${i + 1}: "${f.fileName}" (عدد الصفحات: ${f.totalPages || 'غير محدد'})${
            sampleSnippet ? `\nمقتطفات الصفحات:\n${sampleSnippet}` : ''
          }`
        );
      }

      if (!hasAttachedDocument && !validFiles.some((f: any) => Array.isArray(f.pagesSample) && f.pagesSample.length > 0)) {
        return res.status(400).json({
          errorCode: 'EMPTY_PDF_CONTENT',
          statusDetail: 'NO_BYTES_OR_TEXT',
          error:
            'تعذر قراءة محتوى ملف PDF (تحقق من صلاحيات Supabase Storage أو أن الملف غير تالف). يمكنك المتابعة عبر استوديو المنهج والحلول.',
        });
      }

      const prompt = `أنت خبير مناهج عراقية متخصص في بناء الخرائط المعرفية وهيكلة الكتب المدرسية لمادة ${subjectName} (${gradeLabel} - ${branchLabel}).
مهمتك تحليل ملفات PDF المرفقة ومقتطفات صفحاتها لاستخراج الهيكل المنهجي الفعلي الموجود فيها فقط بدقة عالية دون اختراع فصول أو دروس غير مذكورة في الملفات.

المدخلات المرفقة:
${textSummaries.join('\n\n')}

المطلوب استخراج كائن JSON منظم يتضمن:
1. bookOverview: ملخص موجز لهيكل الكتاب كما يظهر في الملفات.
2. chapters: قائمة الفصول المكتشفة بالترتيب (order، title، description، printedPageStart، printedPageEnd، pdfFileName)، وتحت كل فصل:
   - units: قائمة الوحدات أو المحاور الرئيسية داخل الفصل (order، title، description، printedPageStart، printedPageEnd)، وتحت كل وحدة:
     - lessons: قائمة الدروس أو المواضيع التعليمية الفعلية (order، title، description، printedPageStart، printedPageEnd، learningObjectives، keyConcepts).
   ملاحظة مهمة: إذا احتوى الملف على فصل له دروس مباشرة دون تقسيم وحدات صريح، فأنشئ وحدة تمثيلية واضحة تجمع مواضيع الفصل أو استند إلى العناوين الرئيسية في الفهرس.
3. conceptRelations: قائمة العلاقات المفاهيمية والاعتمادية بين الوحدات والدروس المكتشفة (مثال: علاقة "prerequisite" متطلب سابق، "builds_on" يبني على، "applies_to" يطبّق في، "part_of" جزء من) لاستخدامها في رسم الخريطة الذهنية التفاعلية للمنهج. يجب أن تطابق sourceTitle و targetTitle أسماء الوحدات أو الدروس المستخرجة حرفياً.`;

      parts.push({ text: prompt });

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          bookOverview: { type: Type.STRING },
          chapters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                order: { type: Type.INTEGER },
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                printedPageStart: { type: Type.INTEGER },
                printedPageEnd: { type: Type.INTEGER },
                pdfFileName: { type: Type.STRING },
                units: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      order: { type: Type.INTEGER },
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      printedPageStart: { type: Type.INTEGER },
                      printedPageEnd: { type: Type.INTEGER },
                      lessons: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            order: { type: Type.INTEGER },
                            title: { type: Type.STRING },
                            description: { type: Type.STRING },
                            printedPageStart: { type: Type.INTEGER },
                            printedPageEnd: { type: Type.INTEGER },
                            learningObjectives: {
                              type: Type.ARRAY,
                              items: { type: Type.STRING },
                            },
                            keyConcepts: {
                              type: Type.ARRAY,
                              items: { type: Type.STRING },
                            },
                          },
                          required: ['order', 'title'],
                        },
                      },
                    },
                    required: ['order', 'title', 'lessons'],
                  },
                },
              },
              required: ['order', 'title', 'units'],
            },
          },
          conceptRelations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceTitle: { type: Type.STRING },
                sourceType: { type: Type.STRING },
                targetTitle: { type: Type.STRING },
                targetType: { type: Type.STRING },
                relationType: { type: Type.STRING },
                description: { type: Type.STRING },
              },
              required: ['sourceTitle', 'targetTitle', 'relationType'],
            },
          },
        },
        required: ['bookOverview', 'chapters', 'conceptRelations'],
      };

      let aiResult: { text: string; modelUsed: string };
      try {
        aiResult = await generateCurriculumJsonWithFallback(ai, {
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
      } finally {
        for (const gName of uploadedGeminiFileNames) {
          await ai.files.delete({ name: gName }).catch(() => {});
        }
        for (const uid of uploadIdsToCleanup) {
          await cleanupCompletedUploadIfTransient(uid);
        }
      }

      const parsed = JSON.parse(aiResult.text || '{}');
      const rawChapters = Array.isArray(parsed.chapters) ? parsed.chapters : [];
      const rawRelations = Array.isArray(parsed.conceptRelations) ? parsed.conceptRelations : [];

      // Cross-check discovered structure against existing live Firestore chapters/units/lessons (read-only)
      let existingChapters: any[] = [];
      let existingUnits: any[] = [];
      let existingLessons: any[] = [];
      if (adminDb) {
        const [chSnap, unSnap, lsSnap] = await Promise.all([
          adminDb.collection('chapters').get(),
          adminDb.collection('units').get(),
          adminDb.collection('lessons').get(),
        ]);
        existingChapters = chSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((c) => !c.subjectId || c.subjectId === subjectId);
        existingUnits = unSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        existingLessons = lsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      }

      let totalUnits = 0;
      let totalLessons = 0;
      let alreadyExistingCount = 0;

      const normalizedChapters = rawChapters.map((ch: any, chIdx: number) => {
        const chTitle = String(ch.title || `الفصل ${chIdx + 1}`).trim();
        const chNorm = normalizeArabicTitle(chTitle);
        const matchedChapter = existingChapters.find(
          (ec) =>
            normalizeArabicTitle(ec.title) === chNorm ||
            (Number(ch.order) > 0 &&
              Number(ec.order) === Number(ch.order) &&
              (!ec.subjectId || ec.subjectId === subjectId))
        );
        if (matchedChapter) alreadyExistingCount++;

        const units = (Array.isArray(ch.units) ? ch.units : []).map((u: any, uIdx: number) => {
          totalUnits++;
          const uTitle = String(u.title || `الوحدة ${uIdx + 1}`).trim();
          const uNorm = normalizeArabicTitle(uTitle);
          const matchedUnit = matchedChapter
            ? existingUnits.find(
                (eu) => eu.chapterId === matchedChapter.id && normalizeArabicTitle(eu.title) === uNorm
              )
            : undefined;
          if (matchedUnit) alreadyExistingCount++;

          const lessons = (Array.isArray(u.lessons) ? u.lessons : []).map(
            (l: any, lIdx: number) => {
              totalLessons++;
              const lTitle = String(l.title || `الدرس ${lIdx + 1}`).trim();
              const lNorm = normalizeArabicTitle(lTitle);
              const matchedLesson = matchedUnit
                ? existingLessons.find(
                    (el) =>
                      el.unitId === matchedUnit.id && normalizeArabicTitle(el.title) === lNorm
                  )
                : matchedChapter
                ? existingLessons.find(
                    (el) =>
                      el.chapterId === matchedChapter.id && normalizeArabicTitle(el.title) === lNorm
                  )
                : undefined;
              if (matchedLesson) alreadyExistingCount++;

              return {
                order: Number(l.order || lIdx + 1),
                title: lTitle,
                description: String(l.description || '').trim(),
                printedPageStart: Number(l.printedPageStart || 0) || undefined,
                printedPageEnd: Number(l.printedPageEnd || 0) || undefined,
                learningObjectives: Array.isArray(l.learningObjectives)
                  ? l.learningObjectives.map((o: any) => String(o).trim()).filter(Boolean)
                  : [],
                keyConcepts: Array.isArray(l.keyConcepts)
                  ? l.keyConcepts.map((k: any) => String(k).trim()).filter(Boolean)
                  : [],
                existsInFirestore: Boolean(matchedLesson),
                existingId: matchedLesson?.id,
              };
            }
          );

          return {
            order: Number(u.order || uIdx + 1),
            title: uTitle,
            description: String(u.description || '').trim(),
            printedPageStart: Number(u.printedPageStart || 0) || undefined,
            printedPageEnd: Number(u.printedPageEnd || 0) || undefined,
            existsInFirestore: Boolean(matchedUnit),
            existingId: matchedUnit?.id,
            lessons,
          };
        });

        return {
          order: Number(ch.order || chIdx + 1),
          title: chTitle,
          description: String(ch.description || '').trim(),
          printedPageStart: Number(ch.printedPageStart || 0) || undefined,
          printedPageEnd: Number(ch.printedPageEnd || 0) || undefined,
          pdfFileName: String(ch.pdfFileName || validFiles[0]?.fileName || '').trim(),
          existsInFirestore: Boolean(matchedChapter),
          existingId: matchedChapter?.id,
          units,
        };
      });

      const normalizedRelations = rawRelations
        .filter((r: any) => r && r.sourceTitle && r.targetTitle)
        .map((r: any, idx: number) => ({
          id: `rel-${idx + 1}`,
          sourceTitle: String(r.sourceTitle).trim(),
          sourceType: ['chapter', 'unit', 'lesson'].includes(r.sourceType)
            ? r.sourceType
            : 'lesson',
          targetTitle: String(r.targetTitle).trim(),
          targetType: ['chapter', 'unit', 'lesson'].includes(r.targetType)
            ? r.targetType
            : 'lesson',
          relationType: ['prerequisite', 'builds_on', 'applies_to', 'part_of'].includes(
            r.relationType
          )
            ? r.relationType
            : 'builds_on',
          description: String(r.description || '').trim(),
        }));

      return res.json({
        source: 'gemini_pdf_extraction',
        modelUsed: aiResult.modelUsed,
        subjectId,
        gradeId,
        bookOverview: String(parsed.bookOverview || '').trim(),
        chapters: normalizedChapters,
        conceptRelations: normalizedRelations,
        summary: {
          filesAnalyzed: validFiles.length,
          chaptersCount: normalizedChapters.length,
          unitsCount: totalUnits,
          lessonsCount: totalLessons,
          relationsCount: normalizedRelations.length,
          alreadyExistingCount,
        },
      });
    } catch (error: any) {
      if (error instanceof AiClientError) {
        if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
        return res.status(error.status).json({
          ...error.toJSONPayload(),
          errorCode: error.code,
          statusDetail: error.detail,
        });
      }
      if (error instanceof GeminiChainError) {
        console.error(
          `[extract-pdf-structure] ${error.code} (${error.status}):`,
          error.detail
        );
        return res.status(error.status).json({
          ...error.toJSONPayload(),
          errorCode: error.code,
          statusDetail: error.detail,
        });
      }
      const classified = classifyFoundationAiError(error);
      console.error(
        `[extract-pdf-structure] ${classified.errorCode} (${classified.statusDetail}):`,
        String(error?.message || '').slice(0, 240)
      );
      return res.status(classified.status).json({
        error: classified.error,
        errorCode: classified.errorCode,
        statusDetail: classified.statusDetail,
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 6. POST /api/curriculum-foundation/commit-extracted-structure — Guarded Deduplicated Save
// ---------------------------------------------------------------------------
curriculumFoundationRouter.post(
  '/commit-extracted-structure',
  requireRoles(batchAdminRoles),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) return res.status(503).json({ error: 'Database unavailable' });

    try {
      const {
        confirmWrite = false,
        status = 'draft',
        countryId = 'iq',
        systemId = 'iq-public',
        stageId = 'iq-stage-preparatory',
        gradeId = 'iq-grade-12',
        branchId = 'iq-branch-scientific',
        subjectId = 'iq-g12-sci-math',
        termId,
        chapters: inputChapters,
        conceptRelations = [],
      } = req.body || {};

      if (confirmWrite !== true) {
        return res.status(400).json({
          error: 'يتطلب التخزين في Firestore تأكيداً صريحاً (confirmWrite: true).',
        });
      }
      if (!Array.isArray(inputChapters) || inputChapters.length === 0) {
        return res.status(400).json({ error: 'قائمة الفصول المستخرجة فارغة.' });
      }
      if (!['draft', 'published'].includes(status)) {
        return res.status(400).json({ error: 'حالة النشر يجب أن تكون draft أو published.' });
      }

      // Read-only deduplication snapshot before any write
      const [chSnap, unSnap, lsSnap] = await Promise.all([
        adminDb.collection('chapters').get(),
        adminDb.collection('units').get(),
        adminDb.collection('lessons').get(),
      ]);

      const existingChapters = chSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const existingUnits = unSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      const existingLessons = lsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

      const batchRef = adminDb.collection('curriculumImportBatches').doc();
      const nowIso = new Date().toISOString();
      const createdRefs: string[] = [];
      const wb = adminDb.batch();

      let insertedChapters = 0;
      let skippedChapters = 0;
      let insertedUnits = 0;
      let skippedUnits = 0;
      let insertedLessons = 0;
      let skippedLessons = 0;
      let insertedObjectives = 0;

      for (let ci = 0; ci < inputChapters.length; ci++) {
        const ch = inputChapters[ci];
        const chTitle = String(ch?.title || '').trim();
        if (!chTitle) continue;
        const chNorm = normalizeArabicTitle(chTitle);

        let matchedChapter = existingChapters.find(
          (ec) =>
            (!ec.subjectId || ec.subjectId === subjectId) &&
            (ec.id === ch.existingId || normalizeArabicTitle(ec.title) === chNorm)
        );

        let chapterId: string;
        if (matchedChapter) {
          chapterId = matchedChapter.id;
          skippedChapters++;
        } else {
          const chRef = adminDb.collection('chapters').doc();
          chapterId = chRef.id;
          wb.set(chRef, {
            id: chapterId,
            countryId,
            systemId,
            stageId,
            gradeId,
            branchId,
            subjectId,
            ...(termId ? { termId } : {}),
            title: chTitle,
            description: String(ch.description || `فصل مستخرج من PDF`).slice(0, 950),
            order: Number(ch.order || ci + 1),
            status,
            importBatchId: batchRef.id,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          createdRefs.push(`chapters/${chapterId}`);
          existingChapters.push({ id: chapterId, subjectId, title: chTitle });
          insertedChapters++;
        }

        const unitsList = Array.isArray(ch.units) ? ch.units : [];
        for (let ui = 0; ui < unitsList.length; ui++) {
          const u = unitsList[ui];
          const uTitle = String(u?.title || '').trim();
          if (!uTitle) continue;
          const uNorm = normalizeArabicTitle(uTitle);

          const matchedUnit = existingUnits.find(
            (eu) =>
              eu.chapterId === chapterId &&
              (eu.id === u.existingId || normalizeArabicTitle(eu.title) === uNorm)
          );

          let unitId: string;
          if (matchedUnit) {
            unitId = matchedUnit.id;
            skippedUnits++;
          } else {
            const uRef = adminDb.collection('units').doc();
            unitId = uRef.id;
            wb.set(uRef, {
              id: unitId,
              chapterId,
              subjectId,
              gradeId,
              branchId,
              ...(termId ? { termId } : {}),
              title: uTitle,
              description: String(u.description || `وحدة تعليمية مستخرجة من PDF`).slice(0, 950),
              order: Number(u.order || ui + 1),
              status,
              importBatchId: batchRef.id,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            createdRefs.push(`units/${unitId}`);
            existingUnits.push({ id: unitId, chapterId, title: uTitle });
            insertedUnits++;
          }

          const lessonsList = Array.isArray(u.lessons) ? u.lessons : [];
          for (let li = 0; li < lessonsList.length; li++) {
            const l = lessonsList[li];
            const lTitle = String(l?.title || '').trim();
            if (!lTitle) continue;
            const lNorm = normalizeArabicTitle(lTitle);

            const matchedLesson = existingLessons.find(
              (el) =>
                el.unitId === unitId &&
                (el.id === l.existingId || normalizeArabicTitle(el.title) === lNorm)
            );

            if (matchedLesson) {
              skippedLessons++;
              continue;
            }

            const lRef = adminDb.collection('lessons').doc();
            const lessonId = lRef.id;
            const objectives = Array.isArray(l.learningObjectives)
              ? l.learningObjectives.map((o: any) => String(o).trim()).filter(Boolean)
              : [];
            const keyConcepts = Array.isArray(l.keyConcepts)
              ? l.keyConcepts.map((k: any) => String(k).trim()).filter(Boolean)
              : [];

            wb.set(lRef, {
              id: lessonId,
              chapterId,
              unitId,
              countryId,
              systemId,
              stageId,
              gradeId,
              branchId,
              subjectId,
              ...(termId ? { termId } : {}),
              title: lTitle,
              slug: `lesson-${chapterId.slice(-4)}-${ui + 1}-${li + 1}-${lessonId.slice(-4)}`,
              description: String(l.description || '').slice(0, 950),
              learningObjectives: objectives,
              keyConcepts,
              content: l.description ? `### ${lTitle}\n\n${l.description}` : `### ${lTitle}`,
              duration: 25,
              order: Number(l.order || li + 1),
              ...(Number(l.printedPageStart) > 0 ? { textbookPageStart: Number(l.printedPageStart) } : {}),
              ...(Number(l.printedPageEnd) > 0 ? { textbookPageEnd: Number(l.printedPageEnd) } : {}),
              status,
              importBatchId: batchRef.id,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            createdRefs.push(`lessons/${lessonId}`);
            existingLessons.push({ id: lessonId, unitId, chapterId, title: lTitle });
            insertedLessons++;

            for (let oi = 0; oi < objectives.length; oi++) {
              const objRef = adminDb.collection('learningObjectives').doc();
              wb.set(objRef, {
                id: objRef.id,
                lessonId,
                subjectId,
                chapterId,
                unitId,
                code: `LO-${ci + 1}-${ui + 1}-${li + 1}-${oi + 1}`,
                title: objectives[oi],
                importBatchId: batchRef.id,
                createdAt: nowIso,
              });
              createdRefs.push(`learningObjectives/${objRef.id}`);
              insertedObjectives++;
            }
          }
        }
      }

      if (createdRefs.length > 480) {
        return res.status(400).json({
          error: `تجاوز الهيكل المستخرج حد الدفعة الواحدة (480 عنصراً). يرجى تقسيم الملفات على دفعتين.`,
        });
      }

      if (createdRefs.length > 0) {
        await wb.commit();
      }

      const manifest = {
        id: batchRef.id,
        entityType: 'pdf_extracted_curriculum_structure',
        mode: 'commit',
        targetCollection: 'chapters,units,lessons',
        subjectId,
        gradeId,
        createdBy: req.user.uid,
        createdByEmail: req.user.email || '',
        insertedChapters,
        skippedChapters,
        insertedUnits,
        skippedUnits,
        insertedLessons,
        skippedLessons,
        insertedObjectives,
        relationsCount: Array.isArray(conceptRelations) ? conceptRelations.length : 0,
        status: 'committed',
        createdRefs,
        createdAt: nowIso,
      };
      await batchRef.set(manifest);

      return res.json(manifest);
    } catch (error: any) {
      console.error('Commit extracted structure error:', error);
      return res.status(500).json({
        error: 'فشل حفظ هيكل المنهج المستخرج في قاعدة البيانات.',
      });
    }
  }
);

