import { auth } from '../firebase/config';
import { getSupabaseClient } from '../lib/supabase/client';
import type {
  EducationalFileCategory,
  EducationalFileRecord,
  EducationalFileUploadMetadata,
  EducationalFileUploadProgress,
} from '../types/educationalFiles';

export interface UnifiedUploadResult {
  fileId: string;
  objectKey: string;
  storageProvider: 'supabase' | 'cloudflare_r2';
  record: EducationalFileRecord;
  replaced: boolean;
}

export interface UnifiedUploadOptions {
  signal?: AbortSignal;
  onProgress?: (progress: EducationalFileUploadProgress) => void;
}

const EXTENSION_RULES: Record<
  string,
  { category: EducationalFileCategory; maxBytes: number; canonicalMime: string }
> = {
  '.pdf': { category: 'pdf', maxBytes: 50 * 1024 * 1024, canonicalMime: 'application/pdf' },
  '.docx': {
    category: 'docx',
    maxBytes: 15 * 1024 * 1024,
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.png': { category: 'image', maxBytes: 15 * 1024 * 1024, canonicalMime: 'image/png' },
  '.jpg': { category: 'image', maxBytes: 15 * 1024 * 1024, canonicalMime: 'image/jpeg' },
  '.jpeg': { category: 'image', maxBytes: 15 * 1024 * 1024, canonicalMime: 'image/jpeg' },
  '.webp': { category: 'image', maxBytes: 15 * 1024 * 1024, canonicalMime: 'image/webp' },
  '.gif': { category: 'image', maxBytes: 15 * 1024 * 1024, canonicalMime: 'image/gif' },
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
  throw new Error('يرجى تسجيل الدخول أولاً لرفع الملفات.');
}

function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

export async function validateLocalFile(file: File): Promise<{
  extension: string;
  category: EducationalFileCategory;
  canonicalMime: string;
}> {
  if (!file || file.size <= 0) {
    throw new Error('الملف المحدد فارغ (0 بايت).');
  }

  const ext = getFileExtension(file.name);
  const rule = EXTENSION_RULES[ext];
  if (!rule) {
    throw new Error(
      `صيغة الملف "${file.name}" غير مدعومة. الصيغ المسموحة فقط: PDF و DOCX والصور (PNG, JPG, WEBP, GIF).`
    );
  }

  if (file.size > rule.maxBytes) {
    const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
    throw new Error(`حجم الملف "${file.name}" يتجاوز الحد الأقصى المسموح (${maxMb} ميجابايت).`);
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
    magicValid =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04;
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

async function computeSha256(file: File): Promise<string | undefined> {
  if (
    typeof window === 'undefined' ||
    !window.crypto?.subtle ||
    file.size > 50 * 1024 * 1024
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

function putToSignedUrlWithXhr(params: {
  uploadUrl: string;
  file: File;
  mimeType: string;
  requiredHeaders?: Record<string, string>;
  signal?: AbortSignal;
  onProgress: (loadedBytes: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', params.uploadUrl, true);

    const headers: Record<string, string> = {
      'Content-Type': params.mimeType,
      'x-upsert': 'true',
      ...(params.requiredHeaders || {}),
    };
    for (const [key, value] of Object.entries(headers)) {
      if (key && value) {
        xhr.setRequestHeader(key, value);
      }
    }
    xhr.timeout = 10 * 60 * 1000;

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
        const detail =
          xhr.status === 403
            ? 'انتهت صلاحية رابط الرفع أو تم رفضه من التخزين السحابي (403).'
            : xhr.status === 413
              ? 'حجم الملف يتجاوز الحد المسموح به في مساحة التخزين (50 ميجابايت).'
              : `فشل الرفع المباشر إلى Supabase Storage (رمز الحالة: ${xhr.status}).`;
        const err: Error & { status?: number } = new Error(detail);
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          'تعذر الاتصال بمساحة التخزين السحابي (Supabase Storage) أثناء الرفع المباشر. تحقق من الاتصال بالإنترنت وأعد المحاولة.'
        )
      );
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('انتهت مهلة رفع الملف إلى Supabase Storage. يرجى المحاولة مرة أخرى.'));
    };

    xhr.send(params.file);
  });
}

/**
 * Canonical single upload pipeline for the entire Miyar platform:
 * Local PC -> POST /api/educational-files/presign-upload -> direct browser PUT to Supabase signedUrl -> POST /api/educational-files/confirm-upload
 * Supports 1KB to 50MB PDFs and 15MB images/DOCX identically on localhost and Vercel (zero 413 errors).
 */
export async function uploadLocalFileToMiyar(
  file: File,
  metadata: EducationalFileUploadMetadata,
  onProgress?: (progress: EducationalFileUploadProgress) => void,
  options?: { signal?: AbortSignal }
): Promise<UnifiedUploadResult> {
  const totalBytes = file.size;

  onProgress?.({
    phase: 'validating',
    uploadedBytes: 0,
    totalBytes,
    percent: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    currentChunk: 0,
    totalChunks: 1,
    fileName: file.name,
    stageLabel: 'جاري فحص نوع الملف وحجمه وترويسته الأمنية...',
  });

  const validated = await validateLocalFile(file);
  const expectedSha256 = await computeSha256(file);
  let token = await getActiveBearerToken();

  onProgress?.({
    phase: 'initializing',
    uploadedBytes: 0,
    totalBytes,
    percent: 5,
    speedBytesPerSec: 0,
    etaSeconds: null,
    currentChunk: 0,
    totalChunks: 1,
    fileName: file.name,
    stageLabel: metadata.replaceFileId
      ? 'جاري تجهيز رابط استبدال الملف في Supabase Storage...'
      : 'جاري تجهيز رابط الرفع المباشر في Supabase Storage...',
  });

  const presignCall = (bearer: string) =>
    fetch('/api/educational-files/presign-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type || validated.canonicalMime,
        totalBytes,
        ...metadata,
        storageProvider: 'supabase',
      }),
      signal: options?.signal,
    });

  let presignRes = await presignCall(token);
  if (presignRes.status === 401) {
    token = await getActiveBearerToken(true);
    presignRes = await presignCall(token);
  }

  const presignData = await presignRes.json().catch(() => ({}));
  if (!presignRes.ok || !presignData?.uploadUrl || !presignData?.uploadToken) {
    throw new Error(
      presignData?.error ||
        `تعذر تهيئة رابط الرفع المباشر إلى Supabase Storage (HTTP ${presignRes.status}).`
    );
  }

  const startedAt = Date.now();
  await putToSignedUrlWithXhr({
    uploadUrl: String(presignData.uploadUrl),
    file,
    mimeType: validated.canonicalMime,
    requiredHeaders: presignData.requiredHeaders || {
      'Content-Type': validated.canonicalMime,
      'x-upsert': 'true',
    },
    signal: options?.signal,
    onProgress: (loadedBytes) => {
      const elapsed = Math.max(0.2, (Date.now() - startedAt) / 1000);
      const speed = loadedBytes / elapsed;
      const eta = speed > 0 ? Math.max(0, (totalBytes - loadedBytes) / speed) : null;
      const percent = Math.min(92, Math.max(6, Math.round((loadedBytes / totalBytes) * 92)));
      onProgress?.({
        phase: 'uploading',
        uploadedBytes: loadedBytes,
        totalBytes,
        percent,
        speedBytesPerSec: speed,
        etaSeconds: eta,
        currentChunk: 1,
        totalChunks: 1,
        fileName: file.name,
        stageLabel: 'جاري الرفع المباشر إلى Supabase Storage...',
      });
    },
  });

  onProgress?.({
    phase: 'verifying_r2',
    uploadedBytes: totalBytes,
    totalBytes,
    percent: 95,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    currentChunk: 1,
    totalChunks: 1,
    fileName: file.name,
    stageLabel: 'جاري التحقق من وجود الملف وتوثيقه في قاعدة البيانات...',
  });

  const confirmCall = (bearer: string) =>
    fetch('/api/educational-files/confirm-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        uploadToken: presignData.uploadToken,
        objectKey: presignData.objectKey,
        ...(expectedSha256 ? { checksumSha256: expectedSha256 } : {}),
      }),
      signal: options?.signal,
    });

  let confirmRes = await confirmCall(token);
  if (confirmRes.status === 401) {
    token = await getActiveBearerToken(true);
    confirmRes = await confirmCall(token);
  }

  const confirmData = await confirmRes.json().catch(() => ({}));
  if (!confirmRes.ok || !confirmData?.file) {
    throw new Error(confirmData?.error || 'تعذر تأكيد حفظ الملف في قاعدة البيانات.');
  }

  const record = confirmData.file as EducationalFileRecord;
  const cleanObjectKey = String(presignData.objectKey || record.storage_key || '').replace(/^sb:\/\//i, '');

  onProgress?.({
    phase: 'completed',
    uploadedBytes: totalBytes,
    totalBytes,
    percent: 100,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    currentChunk: 1,
    totalChunks: 1,
    fileName: file.name,
    stageLabel: 'تم الرفع والتخزين في Supabase Storage والتوثيق بنجاح',
  });

  return {
    fileId: record.id,
    objectKey: cleanObjectKey,
    storageProvider: (presignData.storageProvider === 'cloudflare_r2' ? 'cloudflare_r2' : 'supabase'),
    record,
    replaced: Boolean(confirmData.replaced),
  };
}

/**
 * Student-scoped receipt upload using the exact same direct browser-to-Supabase PUT engine
 * (strictly confined server-side to `payment-receipts/<uid>/...`, max 10MB image/PDF).
 */
export async function uploadReceiptToSupabase(
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ objectKey: string; bucket: string }> {
  const validated = await validateLocalFile(file);
  if (validated.category === 'docx') {
    throw new Error('يرجى رفع صورة إيصال التحويل (JPG/PNG/WEBP) أو ملف PDF فقط.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('حجم صورة الوصل يجب أن لا يتجاوز 10 ميجابايت.');
  }

  const token = await getActiveBearerToken();
  onProgress?.(10);

  const presignRes = await fetch('/api/subscriptions/receipt-presign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || validated.canonicalMime,
      totalBytes: file.size,
    }),
  });

  const presignData = await presignRes.json().catch(() => ({}));
  if (!presignRes.ok || !presignData?.uploadUrl || !presignData?.objectKey) {
    throw new Error(presignData?.error || 'تعذر تجهيز رابط رفع صورة الوصل.');
  }

  await putToSignedUrlWithXhr({
    uploadUrl: String(presignData.uploadUrl),
    file,
    mimeType: validated.canonicalMime,
    onProgress: (loaded) => {
      const pct = Math.min(99, Math.max(15, Math.round((loaded / file.size) * 100)));
      onProgress?.(pct);
    },
  });

  onProgress?.(100);
  return {
    objectKey: String(presignData.objectKey).replace(/^sb:\/\//i, ''),
    bucket: String(presignData.bucket || 'educational-files'),
  };
}

