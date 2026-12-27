import { auth } from '../firebase/config';
import { getSupabaseClient } from '../lib/supabase/client';
import { uploadLocalFileToMiyar, validateLocalFile } from './unifiedUploadService';
import type {
  EducationalFileCategory,
  EducationalFileRecord,
  EducationalFilesSystemStatus,
  EducationalFileUploadMetadata,
  EducationalFileUploadProgress,
  EducationalFileVisibility,
  EducationalSignedUrlResponse,
  EducationalSourceType,
} from '../types/educationalFiles';

async function getActiveBearerToken(forceRefresh = false): Promise<string> {
  if (auth.currentUser) {
    return auth.currentUser.getIdToken(forceRefresh);
  }
  const sb = getSupabaseClient();
  if (sb) {
    const { data } = await sb.auth.getSession();
    if (data?.session?.access_token) {
      return data.session.access_token;
    }
  }
  throw new Error('يرجى تسجيل الدخول أولاً للوصول إلى نظام الملفات التعليمية.');
}

export const validateEducationalFileLocally = validateLocalFile;

export const educationalFilesService = {
  async getStatus(): Promise<EducationalFilesSystemStatus> {
    const token = await getActiveBearerToken();
    const res = await fetch('/api/educational-files/status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر فحص جاهزية نظام الملفات التعليمية.');
    }
    return data as EducationalFilesSystemStatus;
  },

  async listFiles(filters?: {
    subject?: string;
    chapterId?: string;
    lecture?: string;
    topic?: string;
    category?: EducationalFileCategory | 'all';
    sourceType?: EducationalSourceType | 'all';
    visibility?: EducationalFileVisibility | 'all';
    search?: string;
    limit?: number;
  }): Promise<{ files: EducationalFileRecord[]; total: number; schemaReady?: boolean; notice?: string }> {
    const token = await getActiveBearerToken();
    const params = new URLSearchParams();
    if (filters?.subject && filters.subject !== 'all') params.set('subject', filters.subject);
    if (filters?.chapterId && filters.chapterId !== 'all') params.set('chapterId', filters.chapterId);
    if (filters?.lecture && filters.lecture !== 'all') params.set('lecture', filters.lecture);
    if (filters?.topic && filters.topic !== 'all') params.set('topic', filters.topic);
    if (filters?.category && filters.category !== 'all') params.set('category', filters.category);
    if (filters?.sourceType && filters.sourceType !== 'all') params.set('sourceType', filters.sourceType);
    if (filters?.visibility && filters.visibility !== 'all') params.set('visibility', filters.visibility);
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    if (filters?.limit) params.set('limit', String(filters.limit));

    const qs = params.toString();
    const res = await fetch(`/api/educational-files${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر تحميل قائمة الملفات التعليمية.');
    }
    return {
      files: Array.isArray(data.files) ? data.files : [],
      total: Number(data.total || 0),
      schemaReady: typeof data.schemaReady === 'boolean' ? data.schemaReady : undefined,
      notice: typeof data.notice === 'string' ? data.notice : undefined,
    };
  },

  async uploadFile(
    file: File,
    metadata: EducationalFileUploadMetadata,
    options?: {
      onProgress?: (progress: EducationalFileUploadProgress) => void;
      signal?: AbortSignal;
    }
  ): Promise<{ file: EducationalFileRecord; replaced: boolean }> {
    const result = await uploadLocalFileToMiyar(file, metadata, options?.onProgress, {
      signal: options?.signal,
    });
    return {
      file: result.record,
      replaced: result.replaced,
    };
  },

  async getSignedUrl(
    fileId: string,
    mode: 'inline' | 'attachment' = 'inline'
  ): Promise<EducationalSignedUrlResponse> {
    const token = await getActiveBearerToken();
    const res = await fetch(`/api/educational-files/${encodeURIComponent(fileId)}/signed-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ mode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) {
      throw new Error(data?.error || 'تعذر توليد الرابط المؤقت الآمن.');
    }
    return data as EducationalSignedUrlResponse;
  },

  async updateFileMetadata(
    fileId: string,
    patch: Partial<EducationalFileUploadMetadata>
  ): Promise<EducationalFileRecord> {
    const token = await getActiveBearerToken();
    const res = await fetch(`/api/educational-files/${encodeURIComponent(fileId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.file) {
      throw new Error(data?.error || 'تعذر تحديث بيانات الملف.');
    }
    return data.file as EducationalFileRecord;
  },

  async deleteFile(fileId: string): Promise<void> {
    const token = await getActiveBearerToken();
    const res = await fetch(`/api/educational-files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر حذف الملف من مساحة التخزين وقاعدة البيانات.');
    }
  },
};
