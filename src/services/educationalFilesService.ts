import { auth } from '../firebase/config';
import { getSupabaseClient } from '../lib/supabase/client';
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

const DEFAULT_CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB

const LOCAL_EXTENSION_LIMITS: Record<
  string,
  { category: EducationalFileCategory; maxBytes: number; canonicalMime: string }
> = {
  '.pdf': { category: 'pdf', maxBytes: 1024 * 1024 * 1024, canonicalMime: 'application/pdf' },
  '.docx': {
    category: 'docx',
    maxBytes: 100 * 1024 * 1024,
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.png': { category: 'image', maxBytes: 25 * 1024 * 1024, canonicalMime: 'image/png' },
  '.jpg': { category: 'image', maxBytes: 25 * 1024 * 1024, canonicalMime: 'image/jpeg' },
  '.jpeg': { category: 'image', maxBytes: 25 * 1024 * 1024, canonicalMime: 'image/jpeg' },
  '.webp': { category: 'image', maxBytes: 25 * 1024 * 1024, canonicalMime: 'image/webp' },
  '.gif': { category: 'image', maxBytes: 25 * 1024 * 1024, canonicalMime: 'image/gif' },
};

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

function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

export async function validateEducationalFileLocally(file: File): Promise<{
  extension: string;
  category: EducationalFileCategory;
  canonicalMime: string;
}> {
  if (!file || file.size <= 0) {
    throw new Error('الملف المحدد فارغ (0 بايت).');
  }

  const ext = getFileExtension(file.name);
  const rule = LOCAL_EXTENSION_LIMITS[ext];
  if (!rule) {
    throw new Error(
      `صيغة الملف "${file.name}" غير مدعومة. الصيغ المسموحة فقط: PDF و DOCX والصور (PNG, JPG, WEBP, GIF).`
    );
  }

  if (file.size > rule.maxBytes) {
    const maxLabel = rule.maxBytes >= 1024 * 1024 * 1024 ? '1 جيجابايت' : `${Math.round(rule.maxBytes / (1024 * 1024))} ميجابايت`;
    throw new Error(`حجم الملف "${file.name}" يتجاوز الحد الأقصى المسموح (${maxLabel}).`);
  }

  const headBuf = await file.slice(0, 1024).arrayBuffer();
  const bytes = new Uint8Array(headBuf);
  let magicValid = false;

  if (ext === '.pdf') {
    const limit = Math.min(bytes.length - 5, 1024);
    for (let i = 0; i <= limit; i++) {
      if (
        bytes[i] === 0x25 &&
        bytes[i + 1] === 0x50 &&
        bytes[i + 2] === 0x44 &&
        bytes[i + 3] === 0x46 &&
        bytes[i + 4] === 0x2d
      ) {
        magicValid = true;
        break;
      }
    }
  } else if (ext === '.docx') {
    magicValid = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  } else if (ext === '.png') {
    magicValid =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
  } else if (ext === '.jpg' || ext === '.jpeg') {
    magicValid = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  } else if (ext === '.webp') {
    if (bytes.length >= 12) {
      const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      magicValid = riff === 'RIFF' && webp === 'WEBP';
    }
  } else if (ext === '.gif') {
    if (bytes.length >= 6) {
      const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
      magicValid = sig === 'GIF87a' || sig === 'GIF89a';
    }
  }

  if (!magicValid) {
    throw new Error(`تعذر التحقق من سلامة ترويسة الملف "${file.name}" لصيغة ${ext.toUpperCase()}.`);
  }

  return {
    extension: ext,
    category: rule.category,
    canonicalMime: rule.canonicalMime,
  };
}

async function computeQuickClientSha256IfSmall(file: File): Promise<string | undefined> {
  // Compute client-side SHA-256 for files <= 80 MB to verify end-to-end transfer integrity
  if (
    typeof window === 'undefined' ||
    !window.crypto?.subtle ||
    file.size > 80 * 1024 * 1024
  ) {
    return undefined;
  }
  try {
    const buffer = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

function sendChunkWithXhr(params: {
  uploadId: string;
  chunk: Blob;
  offset: number;
  token: string;
  signal?: AbortSignal;
  onChunkProgress: (loadedInChunk: number) => void;
}): Promise<{ receivedBytes: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/educational-files/uploads/${encodeURIComponent(params.uploadId)}/chunk`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${params.token}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('x-chunk-offset', String(params.offset));
    xhr.timeout = 90_000;

    let settled = false;
    const cleanup = () => {
      if (params.signal) params.signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (!settled) {
        settled = true;
        xhr.abort();
        cleanup();
        reject(new DOMException('Upload cancelled', 'AbortError'));
      }
    };

    if (params.signal) {
      if (params.signal.aborted) {
        reject(new DOMException('Upload cancelled', 'AbortError'));
        return;
      }
      params.signal.addEventListener('abort', onAbort);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        params.onChunkProgress(Math.min(params.chunk.size, evt.loaded));
      }
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      let payload: any = {};
      try {
        payload = JSON.parse(xhr.responseText || '{}');
      } catch {
        payload = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ receivedBytes: Number(payload.receivedBytes || params.offset + params.chunk.size) });
      } else {
        const err: any = new Error(payload?.error || `فشل رفع الجزء (${xhr.status}).`);
        err.status = xhr.status;
        err.expectedOffset = payload?.expectedOffset;
        reject(err);
      }
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('انقطع الاتصال أثناء رفع جزء من الملف.'));
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('انتهت مهلة إرسال جزء الملف.'));
    };

    xhr.send(params.chunk);
  });
}

function putFileToPresignedR2WithXhr(params: {
  uploadUrl: string;
  file: File;
  requiredHeaders?: Record<string, string>;
  signal?: AbortSignal;
  onProgress: (loadedBytes: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', params.uploadUrl, true);
    if (params.requiredHeaders) {
      for (const [header, value] of Object.entries(params.requiredHeaders)) {
        if (header && value) {
          xhr.setRequestHeader(header, value);
        }
      }
    }
    xhr.timeout = 15 * 60 * 1000; // 15 minutes for very large PDFs

    let settled = false;
    const cleanup = () => {
      if (params.signal) params.signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (!settled) {
        settled = true;
        xhr.abort();
        cleanup();
        reject(new DOMException('Upload cancelled', 'AbortError'));
      }
    };

    if (params.signal) {
      if (params.signal.aborted) {
        reject(new DOMException('Upload cancelled', 'AbortError'));
        return;
      }
      params.signal.addEventListener('abort', onAbort);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        params.onProgress(Math.min(params.file.size, evt.loaded));
      }
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        const err: any = new Error(
          xhr.status === 403
            ? 'انتهت صلاحية رابط الرفع أو تم رفضه من Cloudflare R2 (403). يرجى إعادة المحاولة.'
            : `فشل الرفع المباشر إلى Cloudflare R2 (رمز الحالة: ${xhr.status}).`
        );
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const err: any = new Error(
        'تعذر الرفع المباشر إلى Cloudflare R2. يرجى التحقق من اتصال الإنترنت وإعدادات CORS في دلو R2 للسماح بطريقة PUT ونطاق الموقع الحالي وترويسة Content-Type.'
      );
      err.isR2CorsOrNetworkError = true;
      reject(err);
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('انتهت مهلة رفع الملف إلى Cloudflare R2. يرجى المحاولة مرة أخرى.'));
    };

    xhr.send(params.file);
  });
}

async function uploadViaChunkedFallback(params: {
  file: File;
  canonicalMime: string;
  metadata: EducationalFileUploadMetadata;
  expectedSha256?: string;
  token: string;
  lastTokenAt: number;
  options?: {
    onProgress?: (progress: EducationalFileUploadProgress) => void;
    signal?: AbortSignal;
  };
}): Promise<{ file: EducationalFileRecord; replaced: boolean }> {
  const { file, canonicalMime, metadata, expectedSha256, options } = params;
  const totalBytes = file.size;
  let token = params.token;
  let lastTokenAt = params.lastTokenAt;

  const initRes = await fetch('/api/educational-files/uploads/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || canonicalMime,
      totalBytes,
      ...metadata,
    }),
    signal: options?.signal,
  });

  const initData = await initRes.json().catch(() => ({}));
  if (!initRes.ok || !initData?.uploadId) {
    throw new Error(initData?.error || 'تعذر بدء جلسة الرفع الآمن.');
  }

  const uploadId = String(initData.uploadId);
  const chunkSize = Math.max(512 * 1024, Number(initData.chunkSize || DEFAULT_CHUNK_SIZE_BYTES));
  const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSize));
  const startedAt = Date.now();

  try {
    let offset = 0;
    let chunkIdx = 0;

    while (offset < totalBytes) {
      if (options?.signal?.aborted) {
        throw new DOMException('Upload cancelled', 'AbortError');
      }

      if (Date.now() - lastTokenAt > 25 * 60 * 1000) {
        token = await getActiveBearerToken(true);
        lastTokenAt = Date.now();
      }

      const end = Math.min(totalBytes, offset + chunkSize);
      const slice = file.slice(offset, end);
      chunkIdx += 1;

      let ok = false;
      let attempts = 0;
      let lastErr: any;

      while (!ok && attempts < 3) {
        attempts += 1;
        try {
          const chunkRes = await sendChunkWithXhr({
            uploadId,
            chunk: slice,
            offset,
            token,
            signal: options?.signal,
            onChunkProgress: (loadedInChunk) => {
              const current = Math.min(totalBytes, offset + loadedInChunk);
              const elapsed = Math.max(0.2, (Date.now() - startedAt) / 1000);
              const speed = current / elapsed;
              const eta = speed > 0 ? Math.max(0, (totalBytes - current) / speed) : null;
              const percent = Math.min(92, Math.max(3, Math.round((current / totalBytes) * 92)));

              options?.onProgress?.({
                phase: 'uploading',
                uploadedBytes: current,
                totalBytes,
                percent,
                speedBytesPerSec: speed,
                etaSeconds: eta,
                currentChunk: chunkIdx,
                totalChunks,
                fileName: file.name,
                stageLabel: `جاري رفع الجزء ${chunkIdx} من ${totalChunks}...`,
              });
            },
          });

          offset = Math.max(end, chunkRes.receivedBytes);
          ok = true;
        } catch (err: any) {
          if (err?.name === 'AbortError') throw err;
          lastErr = err;
          if (err?.status === 401 && attempts < 3) {
            token = await getActiveBearerToken(true);
            lastTokenAt = Date.now();
            continue;
          }
          if (err?.status === 409 && typeof err?.expectedOffset === 'number') {
            offset = err.expectedOffset;
            break;
          }
          if (attempts < 3) {
            await new Promise((r) => setTimeout(r, 700 * attempts));
          }
        }
      }

      if (!ok && offset < end) {
        throw lastErr || new Error('فشل رفع أحد أجزاء الملف.');
      }
    }

    options?.onProgress?.({
      phase: 'verifying_r2',
      uploadedBytes: totalBytes,
      totalBytes,
      percent: 95,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      currentChunk: totalChunks,
      totalChunks,
      fileName: file.name,
      stageLabel: 'جاري التحقق من السلامة (SHA-256) والحفظ في Cloudflare R2 و Supabase...',
    });

    const completeRes = await fetch(
      `/api/educational-files/uploads/${encodeURIComponent(uploadId)}/complete`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ expectedSha256 }),
        signal: options?.signal,
      }
    );

    const completeData = await completeRes.json().catch(() => ({}));
    if (!completeRes.ok || !completeData?.file) {
      throw new Error(completeData?.error || 'تعذر حفظ الملف في Cloudflare R2 و Supabase.');
    }

    options?.onProgress?.({
      phase: 'completed',
      uploadedBytes: totalBytes,
      totalBytes,
      percent: 100,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      currentChunk: totalChunks,
      totalChunks,
      fileName: file.name,
      stageLabel: 'تم الفحص والتخزين في R2 والتوثيق في Supabase بنجاح',
    });

    return {
      file: completeData.file as EducationalFileRecord,
      replaced: Boolean(completeData.replaced),
    };
  } catch (err) {
    await fetch(`/api/educational-files/uploads/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
    throw err;
  }
}

const DIRECT_UPLOAD_MAX_CLIENT_BYTES = 2.6 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة بيانات الملف محلياً للرفع المباشر.'));
    reader.readAsDataURL(file);
  });
}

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

  async uploadFileDirect(
    file: File,
    metadata: EducationalFileUploadMetadata,
    options?: {
      onProgress?: (progress: EducationalFileUploadProgress) => void;
      signal?: AbortSignal;
      token?: string;
      canonicalMime?: string;
    }
  ): Promise<{ file: EducationalFileRecord; replaced: boolean }> {
    const totalBytes = file.size;
    const token = options?.token || (await getActiveBearerToken());

    options?.onProgress?.({
      phase: 'uploading',
      uploadedBytes: Math.round(totalBytes * 0.15),
      totalBytes,
      percent: 18,
      speedBytesPerSec: 0,
      etaSeconds: null,
      currentChunk: 1,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: 'جاري الرفع المباشر عبر الخادم إلى Supabase Storage (بدون مشاكل CORS)...',
    });

    const contentBase64 = await fileToBase64(file);

    options?.onProgress?.({
      phase: 'uploading',
      uploadedBytes: Math.round(totalBytes * 0.55),
      totalBytes,
      percent: 58,
      speedBytesPerSec: 0,
      etaSeconds: null,
      currentChunk: 1,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: 'جاري حفظ الملف في التخزين السحابي الآمن (Supabase Storage)...',
    });

    const res = await fetch('/api/educational-files/upload-direct', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type || options?.canonicalMime || 'application/octet-stream',
        totalBytes,
        contentBase64,
        ...metadata,
      }),
      signal: options?.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.file) {
      throw new Error(data?.error || 'تعذر رفع الملف عبر المسار المباشر الآمن.');
    }

    options?.onProgress?.({
      phase: 'completed',
      uploadedBytes: totalBytes,
      totalBytes,
      percent: 100,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      currentChunk: 1,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: 'تم الحفظ في Supabase Storage وتوثيق البيانات بنجاح',
    });

    return {
      file: data.file as EducationalFileRecord,
      replaced: Boolean(data.replaced),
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
    const totalBytes = file.size;

    options?.onProgress?.({
      phase: 'validating',
      uploadedBytes: 0,
      totalBytes,
      percent: 0,
      speedBytesPerSec: 0,
      etaSeconds: null,
      currentChunk: 0,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: 'جاري فحص نوع الملف وحجمه وبنيته الأساسية...',
    });

    const validated = await validateEducationalFileLocally(file);
    const expectedSha256 = await computeQuickClientSha256IfSmall(file);

    let token = await getActiveBearerToken();
    const lastTokenAt = Date.now();

    if (metadata.storageProvider === 'supabase' && totalBytes <= DIRECT_UPLOAD_MAX_CLIENT_BYTES) {
      return this.uploadFileDirect(file, metadata, {
        onProgress: options?.onProgress,
        signal: options?.signal,
        token,
        canonicalMime: validated.canonicalMime,
      });
    }

    options?.onProgress?.({
      phase: 'initializing',
      uploadedBytes: 0,
      totalBytes,
      percent: 2,
      speedBytesPerSec: 0,
      etaSeconds: null,
      currentChunk: 0,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: metadata.replaceFileId
        ? 'جاري تهيئة رابط استبدال الملف الآمن...'
        : 'جاري تهيئة رابط الرفع السحابي الآمن...',
    });

    const requestPresign = async (extra?: { storageProvider?: 'supabase' }) =>
      fetch('/api/educational-files/presign-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || validated.canonicalMime,
          totalBytes,
          ...metadata,
          ...(extra?.storageProvider ? { storageProvider: extra.storageProvider } : {}),
        }),
        signal: options?.signal,
      });

    const presignRes = await requestPresign();

    if (presignRes.status === 404 || presignRes.status === 405 || presignRes.status === 501) {
      return uploadViaChunkedFallback({
        file,
        canonicalMime: validated.canonicalMime,
        metadata,
        expectedSha256,
        token,
        lastTokenAt,
        options,
      });
    }

    let presignData = await presignRes.json().catch(() => ({}));
    if (!presignRes.ok || !presignData?.uploadUrl || !presignData?.uploadToken) {
      if (totalBytes <= DIRECT_UPLOAD_MAX_CLIENT_BYTES) {
        return this.uploadFileDirect(file, metadata, {
          onProgress: options?.onProgress,
          signal: options?.signal,
          token,
          canonicalMime: validated.canonicalMime,
        });
      }
      throw new Error(presignData?.error || 'تعذر تهيئة رابط الرفع السحابي الآمن.');
    }

    const activeProviderLabel =
      presignData.storageProvider === 'supabase' ? 'Supabase Storage' : 'Cloudflare R2';

    const putToUrl = async (label: string) => {
      const startedAt = Date.now();
      await putFileToPresignedR2WithXhr({
        uploadUrl: String(presignData.uploadUrl),
        file,
        requiredHeaders: presignData.requiredHeaders || { 'Content-Type': validated.canonicalMime },
        signal: options?.signal,
        onProgress: (loadedBytes) => {
          const elapsed = Math.max(0.2, (Date.now() - startedAt) / 1000);
          const speed = loadedBytes / elapsed;
          const eta = speed > 0 ? Math.max(0, (totalBytes - loadedBytes) / speed) : null;
          const percent = Math.min(92, Math.max(3, Math.round((loadedBytes / totalBytes) * 92)));
          options?.onProgress?.({
            phase: 'uploading',
            uploadedBytes: loadedBytes,
            totalBytes,
            percent,
            speedBytesPerSec: speed,
            etaSeconds: eta,
            currentChunk: 1,
            totalChunks: 1,
            fileName: file.name,
            stageLabel: `جاري الرفع الآمن إلى ${label}...`,
          });
        },
      });
    };

    try {
      await putToUrl(activeProviderLabel);
    } catch (uploadErr: any) {
      if (uploadErr?.name === 'AbortError') throw uploadErr;

      if (presignData.storageProvider !== 'supabase') {
        if (totalBytes <= DIRECT_UPLOAD_MAX_CLIENT_BYTES) {
          return this.uploadFileDirect(file, metadata, {
            onProgress: options?.onProgress,
            signal: options?.signal,
            token,
            canonicalMime: validated.canonicalMime,
          });
        }
        const sbPresignRes = await requestPresign({ storageProvider: 'supabase' });
        const sbPresignData = await sbPresignRes.json().catch(() => ({}));
        if (sbPresignRes.ok && sbPresignData?.uploadUrl && sbPresignData?.uploadToken) {
          presignData = sbPresignData;
          await putToUrl('Supabase Storage (تحويل تلقائي)');
        } else {
          throw uploadErr;
        }
      } else if (totalBytes <= DIRECT_UPLOAD_MAX_CLIENT_BYTES) {
        return this.uploadFileDirect(file, metadata, {
          onProgress: options?.onProgress,
          signal: options?.signal,
          token,
          canonicalMime: validated.canonicalMime,
        });
      } else {
        throw uploadErr;
      }
    }

    const finalProviderLabel =
      presignData.storageProvider === 'supabase' ? 'Supabase Storage' : 'Cloudflare R2';

    options?.onProgress?.({
      phase: 'verifying_r2',
      uploadedBytes: totalBytes,
      totalBytes,
      percent: 95,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      currentChunk: 1,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: `جاري التحقق من الملف في ${finalProviderLabel} وتوثيقه في قاعدة البيانات...`,
    });

    if (Date.now() - lastTokenAt > 25 * 60 * 1000) {
      token = await getActiveBearerToken(true);
    }

    const sendConfirm = async (bearerToken: string) =>
      fetch('/api/educational-files/confirm-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({
          uploadToken: presignData.uploadToken,
          ...(expectedSha256 ? { checksumSha256: expectedSha256 } : {}),
        }),
        signal: options?.signal,
      });

    let confirmRes = await sendConfirm(token);
    if (confirmRes.status === 401) {
      token = await getActiveBearerToken(true);
      confirmRes = await sendConfirm(token);
    }

    const confirmData = await confirmRes.json().catch(() => ({}));
    if (!confirmRes.ok || !confirmData?.file) {
      throw new Error(confirmData?.error || `تعذر تأكيد حفظ الملف في ${finalProviderLabel} وقاعدة البيانات.`);
    }

    options?.onProgress?.({
      phase: 'completed',
      uploadedBytes: totalBytes,
      totalBytes,
      percent: 100,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      currentChunk: 1,
      totalChunks: 1,
      fileName: file.name,
      stageLabel: `تم الرفع والتخزين في ${finalProviderLabel} والتوثيق بنجاح`,
    });

    return {
      file: confirmData.file as EducationalFileRecord,
      replaced: Boolean(confirmData.replaced),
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
      throw new Error(data?.error || 'تعذر حذف الملف من Cloudflare R2 و Supabase.');
    }
  },
};
