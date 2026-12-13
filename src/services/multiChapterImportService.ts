import { pdfjsLib, PDFJS_CMAP_URL } from '../lib/pdfjsSetup';
import {
  ApprovedChapterBlueprint,
  AnalyzedChapterPageDraft,
  ChapterSlotInput,
  autoLinkPageToCurriculum,
  computeBlobSha256Hex,
  computeBufferSha256Hex,
  detectPrintedPageNumberFromText,
  estimateChapterOffset,
  extractHeadingAndFormulas,
  hasGarbledMathOrFontEncoding,
} from '../lib/textbookImportAnalyzer';
import {
  buildTextbookDedupKey,
  buildTextbookPageDedupKey,
  textbookService,
} from './textbookService';
import { storageService } from './storageService';
import { ChunkedUploadProgress, MAX_LARGE_UPLOAD_BYTES } from './chunkedUploadService';
import { aiLearningService } from './aiLearningService';
import { renderPdfPageToOptimizedImage } from '../lib/pdfPageRenderer';
import type {
  Chapter,
  ContentWorkflowStatus,
  Lesson,
  Textbook,
  TextbookChapterSource,
  TextbookPage,
  Unit,
} from '../types';

export type PdfInputSource =
  | File
  | {
      name: string;
      size?: number;
      type?: string;
      buffer: ArrayBuffer | Uint8Array;
    };

export interface PdfIntegrityResult {
  isValid: boolean;
  fileName: string;
  fileSize: number;
  fileHashSha256: string;
  hasPdfMagicHeader: boolean;
  numPages: number;
  isEncrypted: boolean;
  errorMessage?: string;
  warnings: string[];
}

export interface ExtractedChapterIndexResult {
  chapterSourceId: string;
  chapterOrder: number;
  fileHashSha256: string;
  totalPdfPages: number;
  suggestedOffset: number | null;
  pages: AnalyzedChapterPageDraft[];
}

export interface PreWriteDedupReport {
  checkedAt: string;
  existingTextbookMatch: {
    id: string;
    title: string;
    edition?: string;
    dedupKey?: string;
  } | null;
  targetBookDedupKey: string;
  totalCandidatePages: number;
  newPagesCount: number;
  existingPagesCount: number;
  duplicatePdfHashesInFirestore: Array<{
    chapterOrder: number;
    fileName: string;
    fileHashSha256: string;
    existingTextbookId: string;
    existingTextbookTitle: string;
  }>;
  collidingPageKeys: Array<{
    dedupKey: string;
    chapterOrder: number;
    pdfPageNumber: number;
    printedPageNumber: number;
    existingPageId: string;
  }>;
  canProceedSafely: boolean;
  summaryText: string;
}

export type DuplicateWritePolicy = 'skip' | 'update' | 'block';

export interface MultiChapterCommitResult {
  textbookId: string;
  createdNewBook: boolean;
  savedPagesCount: number;
  skippedDuplicatePagesCount: number;
  preWriteReport: PreWriteDedupReport;
}

async function inspectPdfInputMetadata(
  source: PdfInputSource
): Promise<{
  name: string;
  size: number;
  type: string;
  headBytes: Uint8Array;
  sha256: string;
  openPdfTask: () => { task: pdfjsLib.PDFDocumentLoadingTask; cleanupUrl: () => void };
}> {
  if (typeof File !== 'undefined' && source instanceof File) {
    const headAb = await source.slice(0, 1024).arrayBuffer();
    const sha256 = source.size > 0 ? await computeBlobSha256Hex(source) : '';
    return {
      name: source.name,
      size: source.size,
      type: source.type || '',
      headBytes: new Uint8Array(headAb),
      sha256,
      openPdfTask: () => {
        const objectUrl = URL.createObjectURL(source);
        const task = pdfjsLib.getDocument({
          url: objectUrl,
          disableAutoFetch: true,
          cMapUrl: PDFJS_CMAP_URL,
          cMapPacked: true,
          enableXfa: true,
        });
        return {
          task,
          cleanupUrl: () => URL.revokeObjectURL(objectUrl),
        };
      },
    };
  }

  const obj = source as Exclude<PdfInputSource, File>;
  const bytes =
    obj.buffer instanceof Uint8Array ? new Uint8Array(obj.buffer) : new Uint8Array(obj.buffer);
  const sha256 = bytes.byteLength > 0 ? await computeBufferSha256Hex(bytes) : '';
  return {
    name: obj.name,
    size: typeof obj.size === 'number' ? obj.size : bytes.byteLength,
    type: obj.type || '',
    headBytes: bytes.subarray(0, 1024),
    sha256,
    openPdfTask: () => ({
      task: pdfjsLib.getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: PDFJS_CMAP_URL,
        cMapPacked: true,
        enableXfa: true,
      }),
      cleanupUrl: () => {},
    }),
  };
}

function hasPdfMagicSignature(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 5) return false;
  // Scan first 1024 bytes per PDF spec (some generators prepend a BOM or whitespace)
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

export const multiChapterImportService = {
  /**
   * 1. التحقق الكامل من سلامة وتكامل ملف PDF قبل التحليل أو الحفظ:
   * - الحجم > 0 والحد الأقصى <= 1 جيجابايت والامتداد / MIME
   * - توقيع %PDF- الفعلي في البايتات الأولى
   * - حساب بصمة SHA-256 المتدفقة وكشف التكرار مع ملفات الفصول الأخرى
   * - فتح الهيكل الداخلي عبر PDF.js للتأكد من عدم التلف أو التشفير وقراءة عدد الصفحات الفعلي
   */
  async verifyPdfIntegrity(
    source: PdfInputSource,
    options?: {
      existingSlotHashes?: Map<string, number>;
      currentChapterOrder?: number;
    }
  ): Promise<PdfIntegrityResult> {
    const { name, size, type, headBytes, sha256, openPdfTask } = await inspectPdfInputMetadata(source);
    const warnings: string[] = [];

    if (!headBytes || headBytes.byteLength === 0 || size === 0) {
      return {
        isValid: false,
        fileName: name,
        fileSize: 0,
        fileHashSha256: '',
        hasPdfMagicHeader: false,
        numPages: 0,
        isEncrypted: false,
        errorMessage: `الملف (${name}) فارغ (0 بايت).`,
        warnings,
      };
    }

    if (size > MAX_LARGE_UPLOAD_BYTES) {
      return {
        isValid: false,
        fileName: name,
        fileSize: size,
        fileHashSha256: sha256,
        hasPdfMagicHeader: false,
        numPages: 0,
        isEncrypted: false,
        errorMessage: `الملف (${name}) يتجاوز الحد الأقصى المسموح به (1 جيجابايت).`,
        warnings,
      };
    }

    const lowerName = name.toLowerCase();
    if (!lowerName.endsWith('.pdf') && type && !type.includes('pdf')) {
      warnings.push(`نوع الملف (${type}) أو امتداده لا يطابق .pdf القياسي.`);
    }

    const hasMagic = hasPdfMagicSignature(headBytes);
    const fileHashSha256 = sha256;

    if (!hasMagic) {
      return {
        isValid: false,
        fileName: name,
        fileSize: size,
        fileHashSha256,
        hasPdfMagicHeader: false,
        numPages: 0,
        isEncrypted: false,
        errorMessage: `الملف (${name}) تالف أو ليس ملف PDF صالحاً (ترويسة %PDF- مفقودة).`,
        warnings,
      };
    }

    if (options?.existingSlotHashes && options.existingSlotHashes.has(fileHashSha256)) {
      const dupChapter = options.existingSlotHashes.get(fileHashSha256)!;
      if (dupChapter !== options.currentChapterOrder) {
        return {
          isValid: false,
          fileName: name,
          fileSize: size,
          fileHashSha256,
          hasPdfMagicHeader: true,
          numPages: 0,
          isEncrypted: false,
          errorMessage: `تكرار ملف: (${name}) مطابق تماماً ببصمة SHA-256 لملف الفصل ${dupChapter}.`,
          warnings,
        };
      }
    }

    const { task: docTask, cleanupUrl } = openPdfTask();
    try {
      const pdfDoc = await docTask.promise;
      const numPages = Number(pdfDoc.numPages || 0);
      await pdfDoc.cleanup().catch(() => {});
      await docTask.destroy().catch(() => {});

      if (numPages <= 0) {
        return {
          isValid: false,
          fileName: name,
          fileSize: size,
          fileHashSha256,
          hasPdfMagicHeader: true,
          numPages: 0,
          isEncrypted: false,
          errorMessage: `ملف PDF (${name}) لا يحتوي على أي صفحات قابلة للقراءة.`,
          warnings,
        };
      }

      return {
        isValid: true,
        fileName: name,
        fileSize: size,
        fileHashSha256,
        hasPdfMagicHeader: true,
        numPages,
        isEncrypted: false,
        warnings,
      };
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      const isEncrypted =
        err?.name === 'PasswordException' ||
        errMsg.toLowerCase().includes('password') ||
        errMsg.toLowerCase().includes('encrypted');
      return {
        isValid: false,
        fileName: name,
        fileSize: size,
        fileHashSha256,
        hasPdfMagicHeader: true,
        numPages: 0,
        isEncrypted,
        errorMessage: isEncrypted
          ? `ملف PDF (${name}) محمي بكلمة مرور أو مشفّر ولا يمكن استخراج نصوصه.`
          : `فشل التحقق البنيوي لملف PDF (${name}): ${errMsg || 'ملف تالف'}`,
        warnings,
      };
    } finally {
      cleanupUrl();
    }
  },

  /**
   * 2. استخراج بيانات فصل واحد وفهرسة كل صفحة بمعلوماتها المنهجية:
   * (printedPageNumber, chapterId, unitId, lessonId) مع تقدير إزاحة مستقلة لكل فصل
   */
  async extractAndIndexChapterPdf(params: {
    slotId: string;
    chapterOrder: number;
    chapterTitle: string;
    assignedChapterId?: string;
    chapterBlueprint?: ApprovedChapterBlueprint;
    pdfPageOffset?: number;
    source: PdfInputSource;
    maxPages?: number;
    enableOcrFallback?: boolean;
    chapters: Chapter[];
    units: Unit[];
    lessons: Lesson[];
    textbookTitle: string;
    onProgress?: (info: { currentPage: number; totalPages: number; message: string }) => void;
    ocrPageFn?: typeof aiLearningService.ocrTextbookPage;
  }): Promise<ExtractedChapterIndexResult> {
    const { name, sha256: fileHashSha256, openPdfTask } = await inspectPdfInputMetadata(params.source);
    const { task: loadingTask, cleanupUrl } = openPdfTask();
    let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;

    try {
      pdfDoc = await loadingTask.promise;
      const totalPdfPages = pdfDoc.numPages;
      const limit =
        params.maxPages && params.maxPages > 0
          ? Math.min(totalPdfPages, params.maxPages)
          : totalPdfPages;
      const chapterOffset = Number(params.pdfPageOffset) || 0;
      const enableOcr = params.enableOcrFallback !== false;
      const ocrRunner = params.ocrPageFn || aiLearningService.ocrTextbookPage.bind(aiLearningService);

    const drafts: AnalyzedChapterPageDraft[] = [];

    for (let pdfIdx = 1; pdfIdx <= limit; pdfIdx++) {
      params.onProgress?.({
        currentPage: pdfIdx,
        totalPages: limit,
        message: `الفصل ${params.chapterOrder} (${name}) — صفحة ${pdfIdx} من ${limit}`,
      });

      const page = await pdfDoc.getPage(pdfIdx);
      const textContent = await page.getTextContent();
      const rawText = textContent.items
        .map((item: any) => item.str || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      const garbled = hasGarbledMathOrFontEncoding(rawText);
      const hasUsablePdfText = rawText.replace(/\s+/g, '').length >= 20 && !garbled;

      let finalMethod: 'text' | 'ocr' | 'unreadable' = 'text';
      let finalText = rawText;
      let ocrHeading = '';
      let ocrSummary = '';
      let ocrDetectedPrinted: number | null = null;
      let ocrFormulas: string[] = [];
      let warningMessage = '';

      if (!hasUsablePdfText) {
        if (enableOcr && typeof document !== 'undefined') {
          params.onProgress?.({
            currentPage: pdfIdx,
            totalPages: limit,
            message: `الفصل ${params.chapterOrder} ص${pdfIdx}: ${
              garbled ? 'رموز مشفرة' : 'صفحة مصوّرة'
            } — تطبيق OCR...`,
          });

          try {
            const rendered = await renderPdfPageToOptimizedImage(page);
            const ocrRes = await ocrRunner({
              pageNumber: pdfIdx + chapterOffset > 0 ? pdfIdx + chapterOffset : pdfIdx,
              imageBase64: rendered.dataUrl,
              mimeType: rendered.mimeType,
              textbookTitle: `${params.textbookTitle} — ${params.chapterTitle}`,
            });
            if (ocrRes.isLegible && ocrRes.extractedText.trim()) {
              finalMethod = 'ocr';
              finalText = ocrRes.extractedText.trim();
              ocrHeading = ocrRes.heading || '';
              ocrSummary = ocrRes.summary || '';
              ocrDetectedPrinted =
                ocrRes.detectedPrintedPageNumber && ocrRes.detectedPrintedPageNumber > 0
                  ? ocrRes.detectedPrintedPageNumber
                  : null;
              ocrFormulas = ocrRes.extractedFormulas || [];
              warningMessage = ocrRes.warningMessage || '';
            } else {
              finalMethod = 'unreadable';
              finalText = '';
              warningMessage =
                ocrRes.warningMessage || 'صفحة مصوّرة أو فارغة غير مقروءة عبر OCR.';
            }
          } catch (ocrErr: any) {
            finalMethod = 'unreadable';
            finalText = '';
            warningMessage = ocrErr?.message || 'تعذر تنفيذ OCR على هذه الصفحة.';
          }
        } else {
          finalMethod = 'unreadable';
          warningMessage = garbled
            ? 'تم رصد رموز معادلات مشفّرة (OCR معطّل).'
            : 'صفحة مصوّرة بدون طبقة نصية (OCR معطّل).';
        }
      }

      const detectedRes = detectPrintedPageNumberFromText(finalText, pdfIdx);
      const detectedPrinted = ocrDetectedPrinted ?? detectedRes.detectedPrintedPageNumber;
      const computedByOffset = pdfIdx + chapterOffset > 0 ? pdfIdx + chapterOffset : pdfIdx;
      const printedPageNumber = detectedPrinted ?? computedByOffset;
      const printedPageNumberSource: 'detected' | 'offset' =
        detectedPrinted !== null ? 'detected' : 'offset';
      const offsetMismatch =
        detectedPrinted !== null && detectedPrinted !== computedByOffset;

      const struct = extractHeadingAndFormulas(
        finalText,
        `صفحة ${printedPageNumber} — ${params.chapterTitle}`
      );
      const mergedFormulas = Array.from(new Set([...ocrFormulas, ...struct.formulas])).slice(0, 12);
      const finalHeading = ocrHeading || struct.heading;
      const finalSummary =
        ocrSummary ||
        (finalHeading
          ? `${finalHeading}${struct.topics.length ? ` (${struct.topics.slice(0, 2).join('، ')})` : ''}`
          : '');

      const link = autoLinkPageToCurriculum({
        text: finalText,
        heading: finalHeading,
        printedPageNumber,
        assignedChapterId: params.assignedChapterId,
        chapterBlueprint: params.chapterBlueprint,
        chapters: params.chapters,
        units: params.units,
        lessons: params.lessons,
      });

      drafts.push({
        chapterSourceId: params.slotId,
        chapterOrder: params.chapterOrder,
        pdfPageNumber: pdfIdx,
        detectedPrintedPageNumber: detectedPrinted,
        printedPageNumber,
        printedPageNumberSource,
        offsetMismatch,
        method: finalMethod,
        extractedText: finalText,
        heading: finalHeading,
        summary: finalSummary,
        extractedFormulas: mergedFormulas,
        detectedTopics: struct.topics,
        hasGarbledMath: garbled && finalMethod !== 'ocr',
        chapterId: link.chapterId,
        unitId: link.unitId,
        lessonId: link.lessonId,
        linkConfidence: link.confidence,
        linkReason: link.reason,
        warningMessage,
        selectedForSave: finalMethod !== 'unreadable',
      });
    }

    const est = estimateChapterOffset(drafts);

    return {
      chapterSourceId: params.slotId,
      chapterOrder: params.chapterOrder,
      fileHashSha256,
      totalPdfPages,
      suggestedOffset: est.suggestedOffset,
      pages: drafts,
    };
    } finally {
      if (pdfDoc) {
        await pdfDoc.cleanup().catch(() => {});
      }
      await loadingTask.destroy().catch(() => {});
      cleanupUrl();
    }
  },

  /**
   * 3. آلية منع التكرار المسبقة (Pre-Write Deduplication Gate) قبل أي عملية كتابة في Firestore:
   * تفحص Read-Only:
   * - وجود كتاب مطابق بنفس dedupKey أو (المادة + الإصدار + العنوان)
   * - تطابق بصمة SHA-256 لأي ملف فصل مع فصول كتب محفوظة مسبقاً في Firestore
   * - تضارب مفاتيح الصفحات المطبوعة/PDF (`buildTextbookPageDedupKey`) في مجموعة textbookPages
   */
  async verifyPreWriteDeduplication(params: {
    targetTextbookId?: string;
    bookTitle: string;
    subjectId: string;
    gradeId: string;
    editionId?: string;
    edition?: string;
    slots: ChapterSlotInput[];
  }): Promise<PreWriteDedupReport> {
    const targetBookDedupKey = buildTextbookDedupKey({
      subjectId: params.subjectId,
      editionId: params.editionId,
      edition: params.edition,
      title: params.bookTitle,
    });

    const allBooks = await textbookService.getTextbooks({ includeUnpublished: true });
    const dupBook = await textbookService.findDuplicateTextbook({
      subjectId: params.subjectId,
      editionId: params.editionId,
      edition: params.edition,
      title: params.bookTitle,
      excludeId: params.targetTextbookId,
    });

    const matchedBook =
      (params.targetTextbookId
        ? allBooks.find((b) => b.id === params.targetTextbookId) || null
        : null) || dupBook;

    // Cross-check SHA-256 hashes of chapter PDFs against other books in Firestore
    const duplicatePdfHashesInFirestore: PreWriteDedupReport['duplicatePdfHashesInFirestore'] = [];
    for (const slot of params.slots) {
      if (!slot.fileHashSha256) continue;
      for (const tb of allBooks) {
        if (params.targetTextbookId && tb.id === params.targetTextbookId) continue;
        const matchedSource = (tb.chapterSources || []).find(
          (src) => src.fileHashSha256 && src.fileHashSha256 === slot.fileHashSha256
        );
        if (matchedSource) {
          duplicatePdfHashesInFirestore.push({
            chapterOrder: slot.chapterOrder,
            fileName: slot.fileName || slot.chapterTitle,
            fileHashSha256: slot.fileHashSha256,
            existingTextbookId: tb.id,
            existingTextbookTitle: tb.title,
          });
        }
      }
    }

    // Check candidate page dedup keys against existing pages in target/matched book
    const collidingPageKeys: PreWriteDedupReport['collidingPageKeys'] = [];
    let existingPagesByDedupKey = new Map<string, TextbookPage>();
    const checkTextbookId = params.targetTextbookId || dupBook?.id || '';
    if (checkTextbookId) {
      const existingPages = await textbookService.getTextbookPages(checkTextbookId, {
        includeUnpublished: true,
      });
      existingPagesByDedupKey = new Map(
        existingPages.map((ep) => [
          ep.dedupKey ||
            buildTextbookPageDedupKey({
              textbookId: checkTextbookId,
              editionId: ep.editionId,
              chapterSourceId: ep.chapterSourceId,
              chapterOrder: ep.chapterOrder,
              pdfPageNumber: ep.pdfPageNumber,
              pageNumber: ep.pageNumber,
            }),
          ep,
        ])
      );
    }

    let totalCandidatePages = 0;
    for (const slot of params.slots) {
      for (const p of slot.pages) {
        if (!p.selectedForSave && p.method !== 'unreadable') continue;
        totalCandidatePages++;
        if (checkTextbookId) {
          const candidateKey = buildTextbookPageDedupKey({
            textbookId: checkTextbookId,
            editionId: params.editionId,
            chapterSourceId: slot.id,
            chapterOrder: slot.chapterOrder,
            pdfPageNumber: p.pdfPageNumber,
            pageNumber: p.pdfPageNumber,
          });
          const hit = existingPagesByDedupKey.get(candidateKey);
          if (hit) {
            collidingPageKeys.push({
              dedupKey: candidateKey,
              chapterOrder: slot.chapterOrder,
              pdfPageNumber: p.pdfPageNumber,
              printedPageNumber: p.printedPageNumber,
              existingPageId: hit.id,
            });
          }
        }
      }
    }

    const existingPagesCount = collidingPageKeys.length;
    const newPagesCount = Math.max(0, totalCandidatePages - existingPagesCount);
    const hasBookCreationCollision = Boolean(!params.targetTextbookId && dupBook);
    const canProceedSafely =
      !hasBookCreationCollision && duplicatePdfHashesInFirestore.length === 0;

    let summaryText = `جاهز: ${newPagesCount} صفحة جديدة للكتابة`;
    if (hasBookCreationCollision && dupBook) {
      summaryText = `تعارض كتاب: يوجد كتاب مسجل مسبقاً (${dupBook.title}) بنفس المادة والإصدار — حدد وضع التحديث أو غيّر الإصدار قبل الحفظ.`;
    } else if (duplicatePdfHashesInFirestore.length > 0) {
      summaryText = `تعارض ملف: ${duplicatePdfHashesInFirestore.length} ملف فصل مطابق ببصمة SHA-256 لملفات مرفوعة مسبقاً في Firestore.`;
    } else if (existingPagesCount > 0) {
      summaryText = `تم رصد ${existingPagesCount} صفحة موجودة مسبقاً و${newPagesCount} صفحة جديدة (سيتم تطبيق سياسة منع التكرار المختارة).`;
    }

    return {
      checkedAt: new Date().toISOString(),
      existingTextbookMatch: matchedBook
        ? {
            id: matchedBook.id,
            title: matchedBook.title,
            edition: matchedBook.edition,
            dedupKey: matchedBook.dedupKey,
          }
        : null,
      targetBookDedupKey,
      totalCandidatePages,
      newPagesCount,
      existingPagesCount,
      duplicatePdfHashesInFirestore,
      collidingPageKeys,
      canProceedSafely,
      summaryText,
    };
  },

  /**
   * 4. التنفيذ المحمي للاستيراد بعد اجتياز فحص التكرار (Pre-Write Guard -> Write)
   */
  async commitMultiChapterImport(params: {
    targetTextbookId?: string;
    title: string;
    publisher: string;
    editionId?: string;
    editionNumber: string;
    publicationYear: number;
    hijriYear: string;
    language: string;
    expectedChaptersCount: number;
    countryId?: string;
    systemId?: string;
    stageId: string;
    gradeId: string;
    gradeLabel: string;
    branchId: string;
    subjectId: string;
    subjectLabel: string;
    status: ContentWorkflowStatus;
    duplicatePolicy?: DuplicateWritePolicy;
    slots: Array<ChapterSlotInput & { file?: File | null }>;
    onUploadProgress?: (info: {
      chapterOrder: number;
      fileIndex: number;
      totalFiles: number;
      progress: ChunkedUploadProgress;
    }) => void;
    signal?: AbortSignal;
  }): Promise<MultiChapterCommitResult> {
    const policy: DuplicateWritePolicy = params.duplicatePolicy || 'skip';
    const editionDisplay = `الطبعة ${params.editionNumber} — ${params.hijriYear}هـ / ${params.publicationYear}م`;

    // Strictly execute pre-write deduplication check BEFORE any Firestore mutation
    const preWriteReport = await this.verifyPreWriteDeduplication({
      targetTextbookId: params.targetTextbookId,
      bookTitle: params.title,
      subjectId: params.subjectId,
      gradeId: params.gradeId,
      editionId: params.editionId,
      edition: editionDisplay,
      slots: params.slots,
    });

    if (!preWriteReport.canProceedSafely && policy === 'block') {
      throw new Error(preWriteReport.summaryText);
    }
    if (!params.targetTextbookId && preWriteReport.existingTextbookMatch && policy === 'block') {
      throw new Error(preWriteReport.summaryText);
    }
    if (preWriteReport.duplicatePdfHashesInFirestore.length > 0) {
      throw new Error(preWriteReport.summaryText);
    }

    const sortedSlots = [...params.slots].sort((a, b) => a.chapterOrder - b.chapterOrder);
    let cumulativeTotalPages = 0;
    const chapterSources: TextbookChapterSource[] = sortedSlots.map((slot) => {
      const printedNums = slot.pages
        .map((p) => p.printedPageNumber)
        .filter((n) => Number.isFinite(n) && n > 0);
      const pStart = printedNums.length > 0 ? Math.min(...printedNums) : undefined;
      const pEnd = printedNums.length > 0 ? Math.max(...printedNums) : undefined;
      const indexedCnt = slot.pages.filter(
        (p) => p.selectedForSave && p.method !== 'unreadable' && p.extractedText.trim()
      ).length;
      const ocrCnt = slot.pages.filter((p) => p.method === 'ocr').length;
      const failedCnt = slot.pages.filter((p) => p.method === 'unreadable').length;
      cumulativeTotalPages += slot.totalPdfPages || slot.pages.length;

      return {
        id: slot.id,
        chapterOrder: slot.chapterOrder,
        chapterId: slot.chapterId || undefined,
        chapterTitle: slot.chapterTitle,
        pdfUrl: slot.pdfUrl || undefined,
        fileName: slot.fileName || undefined,
        fileSize: slot.fileSize || undefined,
        fileHashSha256: slot.fileHashSha256 || undefined,
        totalPdfPages: slot.totalPdfPages || slot.pages.length,
        pdfPageOffset: Number(slot.pdfPageOffset) || 0,
        printedPageStart: pStart,
        printedPageEnd: pEnd,
        indexedPagesCount: indexedCnt,
        ocrPagesCount: ocrCnt,
        failedPagesCount: failedCnt,
        extractionStatus:
          slot.pages.length === 0
            ? 'pending'
            : failedCnt > 0 && indexedCnt === 0
            ? 'failed'
            : failedCnt > 0
            ? 'partial'
            : 'indexed',
        lastValidatedAt: new Date().toISOString(),
      };
    });

    const bookPayload = {
      title: params.title.trim(),
      grade: params.gradeLabel,
      subject: params.subjectLabel,
      academicYear: `${params.publicationYear}-${Number(params.publicationYear) + 1}`,
      edition: editionDisplay,
      editionId: params.editionId || undefined,
      editionNumber: params.editionNumber,
      publicationYear: Number(params.publicationYear) || 2025,
      hijriYear: String(params.hijriYear || '1447'),
      publisher: params.publisher.trim(),
      language: params.language,
      sourceMode: 'multi_chapter_pdf' as const,
      expectedChaptersCount: params.expectedChaptersCount,
      chapterSources,
      countryId: params.countryId || 'iq',
      systemId: params.systemId || 'iq-public',
      stageId: params.stageId,
      gradeId: params.gradeId,
      branchId: params.branchId,
      subjectId: params.subjectId,
      totalPages: cumulativeTotalPages || 1,
      status: params.status,
      chapters: chapterSources.map((src) => ({
        chapterNumber: src.chapterOrder,
        title: src.chapterTitle,
        startPage: src.printedPageStart || 1,
        endPage: src.printedPageEnd || src.totalPdfPages || 1,
        chapterId: src.chapterId,
        chapterSourceId: src.id,
      })),
    };

    let textbookId = params.targetTextbookId || '';
    let createdNewBook = false;
    if (!textbookId) {
      textbookId = await textbookService.createTextbook(bookPayload);
      createdNewBook = true;
    } else {
      await textbookService.updateTextbook(textbookId, bookPayload);
    }

    // Upload chapter PDFs (supports up to 1 GB per file with live byte progress)
    const uploadQueue = sortedSlots.filter((s) => s.file && !s.pdfUrl);
    if (uploadQueue.length > 0) {
      const updatedSources = [...chapterSources];
      let anyUploaded = false;
      let fileCounter = 0;
      for (let i = 0; i < updatedSources.length; i++) {
        const slot = sortedSlots.find((s) => s.id === updatedSources[i].id);
        if (slot?.file && !updatedSources[i].pdfUrl) {
          const currentFileIdx = fileCounter++;
          try {
            const up = await storageService.uploadTextbookPdf(
              slot.file,
              `${textbookId}/chapter_${slot.chapterOrder}`,
              {
                signal: params.signal,
                onProgress: (progress) =>
                  params.onUploadProgress?.({
                    chapterOrder: slot.chapterOrder,
                    fileIndex: currentFileIdx,
                    totalFiles: uploadQueue.length,
                    progress,
                  }),
              }
            );
            updatedSources[i].pdfUrl = up.url;
            anyUploaded = true;
          } catch (upErr: any) {
            if (upErr?.name === 'AbortError') throw upErr;
            // Optional fallback if storage fails
          }
        }
      }
      if (anyUploaded) {
        await textbookService.updateTextbook(textbookId, { chapterSources: updatedSources });
      }
    }

    const collidingKeysSet = new Set(preWriteReport.collidingPageKeys.map((c) => c.dedupKey));
    let savedPagesCount = 0;
    let skippedDuplicatePagesCount = 0;

    for (const slot of sortedSlots) {
      for (const p of slot.pages) {
        if (!p.selectedForSave && p.method !== 'unreadable') continue;

        const pageDedupKey = buildTextbookPageDedupKey({
          textbookId,
          editionId: params.editionId,
          chapterSourceId: slot.id,
          chapterOrder: slot.chapterOrder,
          pdfPageNumber: p.pdfPageNumber,
          pageNumber: p.pdfPageNumber,
        });

        if (policy === 'skip' && collidingKeysSet.has(pageDedupKey)) {
          skippedDuplicatePagesCount++;
          continue;
        }

        const isFailed = p.method === 'unreadable' && !p.extractedText.trim();
        await textbookService.upsertTextbookPage({
          textbookId,
          editionId: params.editionId || undefined,
          chapterSourceId: slot.id,
          chapterOrder: slot.chapterOrder,
          pdfFileName: slot.fileName || undefined,
          pdfFileHashSha256: slot.fileHashSha256 || undefined,
          countryId: params.countryId || 'iq',
          systemId: params.systemId || 'iq-public',
          stageId: params.stageId,
          gradeId: params.gradeId,
          branchId: params.branchId,
          subjectId: params.subjectId,
          chapterId: p.chapterId || undefined,
          unitId: p.unitId || undefined,
          lessonId: p.lessonId || undefined,
          pdfPageNumber: p.pdfPageNumber,
          printedPageNumber: p.printedPageNumber,
          pageNumber: p.printedPageNumber,
          detectedPrintedPageNumber: p.detectedPrintedPageNumber ?? undefined,
          printedPageNumberSource: p.printedPageNumberSource,
          pdfPageOffsetApplied: slot.pdfPageOffset,
          title: p.heading || undefined,
          heading: p.heading || undefined,
          summary: p.summary || p.heading || undefined,
          extractedText: p.extractedText,
          extractedFormulas: p.extractedFormulas,
          hasGarbledMath: p.hasGarbledMath,
          topics: p.detectedTopics,
          extractionMethod: isFailed ? 'failed' : p.method === 'ocr' ? 'ocr' : 'text',
          extractionStatus: isFailed ? 'failed' : 'indexed',
          failureReason: isFailed ? p.warningMessage || 'تعذر قراءة الصفحة' : undefined,
          status: params.status,
        });
        savedPagesCount++;
      }
    }

    return {
      textbookId,
      createdNewBook,
      savedPagesCount,
      skippedDuplicatePagesCount,
      preWriteReport,
    };
  },
};
