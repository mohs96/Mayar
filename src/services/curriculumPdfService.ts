import { pdfjsLib, PDFJS_CMAP_URL } from '../lib/pdfjsSetup';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { multiChapterImportService, PdfIntegrityResult } from './multiChapterImportService';
import { ChunkedUploadProgress, chunkedUploadService } from './chunkedUploadService';
import type { ContentStatus } from '../types';

export interface DiscoveredLessonNode {
  order: number;
  title: string;
  description?: string;
  printedPageStart?: number;
  printedPageEnd?: number;
  learningObjectives?: string[];
  keyConcepts?: string[];
  existsInFirestore?: boolean;
  existingId?: string;
}

export interface DiscoveredUnitNode {
  order: number;
  title: string;
  description?: string;
  printedPageStart?: number;
  printedPageEnd?: number;
  existsInFirestore?: boolean;
  existingId?: string;
  lessons: DiscoveredLessonNode[];
}

export interface DiscoveredChapterNode {
  order: number;
  title: string;
  description?: string;
  printedPageStart?: number;
  printedPageEnd?: number;
  pdfFileName?: string;
  existsInFirestore?: boolean;
  existingId?: string;
  units: DiscoveredUnitNode[];
}

export interface ConceptRelationEdge {
  id: string;
  sourceTitle: string;
  sourceType: 'chapter' | 'unit' | 'lesson';
  targetTitle: string;
  targetType: 'chapter' | 'unit' | 'lesson';
  relationType: 'prerequisite' | 'builds_on' | 'applies_to' | 'part_of';
  description?: string;
}

export interface PdfCurriculumExtractionResult {
  source: string;
  modelUsed: string;
  subjectId: string;
  gradeId: string;
  bookOverview: string;
  chapters: DiscoveredChapterNode[];
  conceptRelations: ConceptRelationEdge[];
  summary: {
    filesAnalyzed: number;
    chaptersCount: number;
    unitsCount: number;
    lessonsCount: number;
    relationsCount: number;
    alreadyExistingCount: number;
  };
}

export interface CommitExtractedStructureResult {
  id: string;
  insertedChapters: number;
  skippedChapters: number;
  insertedUnits: number;
  skippedUnits: number;
  insertedLessons: number;
  skippedLessons: number;
  insertedObjectives: number;
  status: string;
}

export interface PreparedPdfUploadFile {
  file: File;
  integrity: PdfIntegrityResult;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

async function samplePdfPagesWithPdfJs(
  file: File,
  maxSamplePages: number = 24
): Promise<Array<{ pageNumber: number; text: string }>> {
  const objectUrl = URL.createObjectURL(file);
  const loadingTask = pdfjsLib.getDocument({
    url: objectUrl,
    disableAutoFetch: true,
    cMapUrl: PDFJS_CMAP_URL,
    cMapPacked: true,
    enableXfa: true,
  });
  const doc = await loadingTask.promise;

  try {
    const limit = Math.min(doc.numPages, maxSamplePages);
    const samples: Array<{ pageNumber: number; text: string }> = [];
    for (let i = 1; i <= limit; i++) {
      const pg = await doc.getPage(i);
      const tc = await pg.getTextContent();
      const txt = tc.items
        .map((it: any) => it.str || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (txt) {
        samples.push({ pageNumber: i, text: txt.slice(0, 800) });
      }
    }
    return samples;
  } finally {
    await doc.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
    URL.revokeObjectURL(objectUrl);
  }
}

export const curriculumPdfService = {
  /**
   * التحقق من سلامة ملفات PDF المختارة ومنع التكرار داخل نفس الدفعة
   */
  async validateSelectedPdfFiles(files: File[]): Promise<{
    validFiles: PreparedPdfUploadFile[];
    errors: string[];
  }> {
    const validFiles: PreparedPdfUploadFile[] = [];
    const errors: string[] = [];
    const seenHashes = new Map<string, number>();

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const integrity = await multiChapterImportService.verifyPdfIntegrity(f, {
        existingSlotHashes: seenHashes,
        currentChapterOrder: i + 1,
      });
      if (!integrity.isValid) {
        errors.push(integrity.errorMessage || `ملف غير صالح: ${f.name}`);
      } else {
        seenHashes.set(integrity.fileHashSha256, i + 1);
        validFiles.push({ file: f, integrity });
      }
    }

    return { validFiles, errors };
  },

  /**
   * إرسال ملفات PDF ومقتطفاتها إلى خادم Gemini AI لاستخراج هيكل الفصول والوحدات والدروس والعلاقات المفاهيمية
   */
  async extractStructureFromPdfs(params: {
    files: PreparedPdfUploadFile[];
    subjectId: string;
    subjectName: string;
    gradeId: string;
    gradeLabel: string;
    branchLabel: string;
    onUploadProgress?: (progress: ChunkedUploadProgress) => void;
    signal?: AbortSignal;
  }): Promise<PdfCurriculumExtractionResult> {
    const preparedPayload: Array<Record<string, any>> = [];
    const MAX_INLINE_BYTES = 3.5 * 1024 * 1024;
    for (const { file, integrity } of params.files) {
      const pagesSample = await samplePdfPagesWithPdfJs(file, 24).catch(() => []);
      if (file.size <= MAX_INLINE_BYTES) {
        const buffer = await file.arrayBuffer();
        preparedPayload.push({
          fileName: file.name,
          fileHashSha256: integrity.fileHashSha256,
          totalPages: integrity.numPages,
          pdfBase64: arrayBufferToBase64(buffer),
          pagesSample,
        });
      } else {
        const { uploadLocalFileToMiyar } = await import('./unifiedUploadService');
        const uploaded = await uploadLocalFileToMiyar(
          file,
          {
            title: file.name.replace(/\.pdf$/i, ''),
            subjectName: params.subjectName || 'الرياضيات',
            topic: 'تحليل هيكل المنهج',
            sourceType: 'textbook',
            sourceName: 'الكتاب الرسمي',
            visibility: 'staff_only',
          },
          {
            signal: params.signal,
            onProgress: (p) => {
              params.onUploadProgress?.({
                phase: p.phase === 'completed' ? 'completed' : 'uploading',
                percent: p.percent,
                uploadedBytes: p.uploadedBytes,
                totalBytes: p.totalBytes,
                speedBytesPerSec: p.speedBytesPerSec,
                etaSeconds: p.etaSeconds,
                currentChunk: 1,
                totalChunks: 1,
                stageLabel: p.stageLabel,
              } as ChunkedUploadProgress);
            },
          }
        );
        preparedPayload.push({
          fileName: file.name,
          fileHashSha256: integrity.fileHashSha256,
          totalPages: integrity.numPages,
          fileId: uploaded.fileId,
          storageKey: uploaded.objectKey,
          pagesSample,
        });
      }
    }

    const res = await fetch('/api/curriculum-foundation/extract-pdf-structure', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({
        files: preparedPayload,
        subjectId: params.subjectId,
        subjectName: params.subjectName,
        gradeId: params.gradeId,
        gradeLabel: params.gradeLabel,
        branchLabel: params.branchLabel,
      }),
      signal: params.signal,
    });

    const data = await parseJsonResponse(res);
    if (!res.ok) {
      const codeSuffix = data?.errorCode ? ` [${data.errorCode}]` : '';
      throw new Error((data?.error || 'تعذر استخراج هيكل المنهج من PDF عبر Gemini AI.') + codeSuffix);
    }
    return data as PdfCurriculumExtractionResult;
  },

  /**
   * حفظ الهيكل المستخرج في مجموعات chapters / units / lessons في Firestore مع منع التكرار
   */
  async commitExtractedStructure(params: {
    countryId: string;
    systemId: string;
    stageId: string;
    gradeId: string;
    branchId: string;
    subjectId: string;
    termId?: string;
    status: Extract<ContentStatus, 'draft' | 'published'>;
    chapters: DiscoveredChapterNode[];
    conceptRelations?: ConceptRelationEdge[];
  }): Promise<CommitExtractedStructureResult> {
    const res = await fetch('/api/curriculum-foundation/commit-extracted-structure', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({
        confirmWrite: true,
        ...params,
      }),
    });

    const data = await parseJsonResponse(res);
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر حفظ الهيكل المستخرج في Firestore.');
    }
    return data as CommitExtractedStructureResult;
  },
};
