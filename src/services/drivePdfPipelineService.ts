import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import {
  clearWorkspaceTokenOnly,
  ensureValidGoogleDriveToken,
} from './googleWorkspaceService';
import {
  ChunkedUploadProgress,
  MAX_LARGE_UPLOAD_BYTES,
  chunkedUploadService,
  formatFileSizeAr,
} from './chunkedUploadService';
import { DrivePdfExtraction, ExtractedMathEquation } from '../types';

export interface ProcessDrivePdfRequest {
  fileIds: string[];
  sourceType?: 'textbook' | 'ministerial' | 'solutions' | 'general_math';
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

export interface BatchPdfUploadProgress {
  stage: 'uploading' | 'analyzing';
  fileIndex: number;
  totalFiles: number;
  fileName: string;
  fileProgress: ChunkedUploadProgress | null;
  overallUploadedBytes: number;
  overallTotalBytes: number;
  overallPercent: number;
}

export interface ProcessDrivePdfResponse {
  processedCount: number;
  failedCount: number;
  totalEquations: number;
  totalQuestions: number;
  extraction: DrivePdfExtraction | null;
  equations: ExtractedMathEquation[];
  questions: Array<Record<string, any>>;
  errors: Array<{ fileId: string; error: string; code?: string }>;
}

export const drivePdfPipelineService = {
  async processDrivePdfs(params: ProcessDrivePdfRequest): Promise<ProcessDrivePdfResponse> {
    const googleToken = await ensureValidGoogleDriveToken({
      minRemainingSeconds: 60,
      interactiveRefresh: false,
      sampleFileId: params.fileIds?.[0],
    });

    const baseHeaders = await getAuthHeaders();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 240000);

    try {
      const res = await fetch('/api/drive-pdf/process', {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'X-Google-Access-Token': googleToken,
        },
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      const data = await parseJsonResponse(res).catch(() => ({}));
      if (!res.ok) {
        const isAuthOrScopeError =
          (res.status === 401 &&
            (data?.code === 'GOOGLE_TOKEN_EXPIRED' || data?.code === 'GOOGLE_AUTH_REQUIRED')) ||
          data?.code === 'GOOGLE_SCOPE_INSUFFICIENT';
        if (isAuthOrScopeError) {
          clearWorkspaceTokenOnly();
        }
        const err: any = new Error(data?.error || 'فشل معالجة ملف PDF من Google Drive على الخادم.');
        err.status = res.status;
        err.code = data?.code;
        err.requiresReauth = isAuthOrScopeError;
        throw err;
      }

      return data as ProcessDrivePdfResponse;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة معالجة الملف على الخادم. جرب معالجة ملف واحد في المرة.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  async uploadAndProcessPdfs(
    files: File[],
    options: Omit<ProcessDrivePdfRequest, 'fileIds'> & {
      onProgress?: (progress: BatchPdfUploadProgress) => void;
      signal?: AbortSignal;
    }
  ): Promise<ProcessDrivePdfResponse> {
    if (!files || files.length === 0) {
      throw new Error('يرجى اختيار ملف PDF واحد على الأقل.');
    }
    if (files.length > 3) {
      throw new Error('يمكن معالجة حتى 3 ملفات PDF مرفوعة مباشرة في المرة الواحدة.');
    }

    for (const file of files) {
      if (file.size <= 0) {
        throw new Error(`الملف "${file.name}" فارغ (0 بايت).`);
      }
      if (file.size > MAX_LARGE_UPLOAD_BYTES) {
        throw new Error(
          `الملف "${file.name}" (${formatFileSizeAr(file.size)}) يتجاوز الحد الأقصى المسموح به (1 جيجابايت).`
        );
      }
    }

    const { onProgress, signal, ...requestOptions } = options;
    const totalBatchBytes = files.reduce((sum, f) => sum + f.size, 0);
    let completedFilesBytes = 0;
    const uploadIds: string[] = [];

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      const uploaded = await chunkedUploadService.uploadFile(file, {
        purpose: 'ai_extraction',
        signal,
        onProgress: (fp) => {
          const overallUploadedBytes = Math.min(
            totalBatchBytes,
            completedFilesBytes + fp.uploadedBytes
          );
          const overallPercent = Math.min(
            100,
            Math.round((overallUploadedBytes / Math.max(1, totalBatchBytes)) * 100)
          );
          onProgress?.({
            stage: 'uploading',
            fileIndex: idx,
            totalFiles: files.length,
            fileName: file.name,
            fileProgress: fp,
            overallUploadedBytes,
            overallTotalBytes: totalBatchBytes,
            overallPercent,
          });
        },
      });
      completedFilesBytes += file.size;
      uploadIds.push(uploaded.uploadId);
    }

    onProgress?.({
      stage: 'analyzing',
      fileIndex: files.length - 1,
      totalFiles: files.length,
      fileName: files[files.length - 1].name,
      fileProgress: null,
      overallUploadedBytes: totalBatchBytes,
      overallTotalBytes: totalBatchBytes,
      overallPercent: 100,
    });

    const headers = await getAuthHeaders();
    const internalController = new AbortController();
    const timer = setTimeout(() => internalController.abort(), 360_000);
    const onExternalAbort = () => internalController.abort();
    signal?.addEventListener('abort', onExternalAbort);

    try {
      const res = await fetch('/api/drive-pdf/process-upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...requestOptions,
          uploadIds,
        }),
        signal: internalController.signal,
      });

      const data = await parseJsonResponse(res).catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'تعذر تحليل ملف PDF المرفوع عبر الذكاء الاصطناعي.');
      }
      return data as ProcessDrivePdfResponse;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        if (signal?.aborted) {
          throw new Error('تم إلغاء عملية الرفع والتحليل.');
        }
        throw new Error('استغرق تحليل الملف الضخم وقتاً أطول من المعتاد. جرب تقليل عدد الملفات أو المحاولة مجدداً.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  },

  async listExtractions(limit = 25): Promise<DrivePdfExtraction[]> {
    const res = await fetch(`/api/drive-pdf/extractions?limit=${limit}`, {
      headers: await getAuthHeaders(),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر تحميل سجل استخلاصات Google Drive.');
    }
    return Array.isArray(data?.extractions) ? data.extractions : [];
  },

  async getExtractionDetail(extractionId: string): Promise<{
    extraction: DrivePdfExtraction;
    equations: ExtractedMathEquation[];
    questions: Array<Record<string, any>>;
  }> {
    const res = await fetch(`/api/drive-pdf/extractions/${encodeURIComponent(extractionId)}`, {
      headers: await getAuthHeaders(),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر جلب تفاصيل السجل.');
    }
    return data;
  },

  async publishExtraction(
    extractionId: string,
    status: 'published' | 'draft' = 'published'
  ): Promise<{ success: boolean; status: string; updatedEquations: number; updatedQuestions: number }> {
    const res = await fetch(
      `/api/drive-pdf/extractions/${encodeURIComponent(extractionId)}/publish`,
      {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ status }),
      }
    );
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر تحديث حالة النشر.');
    }
    return data;
  },

  async deleteExtraction(extractionId: string): Promise<{ success: boolean; deletedCount: number }> {
    const res = await fetch(`/api/drive-pdf/extractions/${encodeURIComponent(extractionId)}`, {
      method: 'DELETE',
      headers: await getAuthHeaders(),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر حذف السجل.');
    }
    return data;
  },

  async listMathEquations(filters?: {
    chapterId?: string;
    lessonId?: string;
    extractionId?: string;
    includeUnpublished?: boolean;
  }): Promise<ExtractedMathEquation[]> {
    const sp = new URLSearchParams();
    if (filters?.chapterId) sp.set('chapterId', filters.chapterId);
    if (filters?.lessonId) sp.set('lessonId', filters.lessonId);
    if (filters?.extractionId) sp.set('extractionId', filters.extractionId);
    if (filters?.includeUnpublished) sp.set('includeUnpublished', 'true');

    const res = await fetch(`/api/drive-pdf/equations?${sp.toString()}`, {
      headers: await getAuthHeaders(),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر جلب المعادلات الرياضية.');
    }
    return Array.isArray(data?.equations) ? data.equations : [];
  },

  async generateExamFromMinisterial(params: {
    extractionId?: string;
    questionIds?: string[];
    chapterId?: string;
    topic?: string;
    count?: number;
    targetDifficulty?: 'mixed' | 'easy' | 'medium' | 'hard';
    questionType?: 'multiple_choice' | 'essay' | 'numerical';
    focusNote?: string;
    publishImmediately?: boolean;
  }): Promise<{
    success: boolean;
    generatedQuestions: Array<Record<string, any>>;
    sourceQuestionCount: number;
    modelUsed: string;
  }> {
    const res = await fetch('/api/drive-pdf/generate-exam-from-ministerial', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر توليد أسئلة اختبارية من الأسئلة الوزارية.');
    }
    return data;
  },
};
