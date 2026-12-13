import { auth } from '../firebase/config';

export const MAX_LARGE_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB (1,073,741,824 bytes)
const DEFAULT_CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB

export type UploadPurpose = 'ai_extraction' | 'textbook_file' | 'curriculum_pdf';

export interface ChunkedUploadProgress {
  phase: 'initializing' | 'uploading' | 'finalizing' | 'completed';
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  currentChunk: number;
  totalChunks: number;
  fileName: string;
  stageLabel?: string;
}

export interface ChunkedUploadResult {
  uploadId: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  fileUrl: string;
}

export function formatFileSizeAr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 بايت';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${bytes} B`;
}

export function formatEtaAr(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 2) return 'ثوانٍ معدودة';
  if (seconds < 60) return `${Math.round(seconds)} ث`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return secs > 0 ? `${mins} د ${secs} ث` : `${mins} د`;
}

async function getBearerToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول أولاً لمتابعة رفع الملفات.');
  }
  return user.getIdToken(forceRefresh);
}

async function verifyLocalPdfHeader(file: File): Promise<void> {
  const headBuf = await file.slice(0, 1024).arrayBuffer();
  const bytes = new Uint8Array(headBuf);
  if (bytes.length < 5) {
    throw new Error(`الملف "${file.name}" فارغ أو غير صالح.`);
  }
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return;
    }
  }
  throw new Error(`الملف "${file.name}" ليس ملف PDF صالحاً (ترويسة %PDF- مفقودة).`);
}

function uploadChunkWithXhr(params: {
  uploadId: string;
  chunk: Blob;
  offset: number;
  token: string;
  signal?: AbortSignal;
  onChunkBytesProgress: (loadedBytesInChunk: number) => void;
}): Promise<{ receivedBytes: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/uploads/${encodeURIComponent(params.uploadId)}/chunk`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${params.token}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('x-chunk-offset', String(params.offset));
    xhr.timeout = 90_000;

    let settled = false;
    const cleanup = () => {
      if (params.signal) {
        params.signal.removeEventListener('abort', onAbort);
      }
    };
    const onAbort = () => {
      if (!settled) {
        settled = true;
        xhr.abort();
        cleanup();
        reject(new DOMException('Upload aborted by user', 'AbortError'));
      }
    };

    if (params.signal) {
      if (params.signal.aborted) {
        reject(new DOMException('Upload aborted by user', 'AbortError'));
        return;
      }
      params.signal.addEventListener('abort', onAbort);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        params.onChunkBytesProgress(Math.min(params.chunk.size, evt.loaded));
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
      reject(new Error('انقطع الاتصال أثناء رفع أحد أجزاء الملف.'));
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('انتهت مهلة إرسال الجزء. تحقق من سرعة الاتصال.'));
    };

    xhr.send(params.chunk);
  });
}

export const chunkedUploadService = {
  async uploadFile(
    file: File,
    options: {
      purpose?: UploadPurpose;
      onProgress?: (progress: ChunkedUploadProgress) => void;
      signal?: AbortSignal;
    } = {}
  ): Promise<ChunkedUploadResult> {
    if (!file || file.size <= 0) {
      throw new Error('الملف المحدد فارغ (0 بايت).');
    }
    if (file.size > MAX_LARGE_UPLOAD_BYTES) {
      throw new Error(
        `الملف "${file.name}" (${formatFileSizeAr(file.size)}) يتجاوز الحد الأقصى المسموح به (1 جيجابايت).`
      );
    }

    await verifyLocalPdfHeader(file);

    const purpose: UploadPurpose = options.purpose || 'ai_extraction';
    const totalBytes = file.size;
    const totalChunksEstimate = Math.max(1, Math.ceil(totalBytes / DEFAULT_CHUNK_SIZE_BYTES));

    options.onProgress?.({
      phase: 'initializing',
      uploadedBytes: 0,
      totalBytes,
      percent: 0,
      speedBytesPerSec: 0,
      etaSeconds: null,
      currentChunk: 0,
      totalChunks: totalChunksEstimate,
      fileName: file.name,
      stageLabel: 'جاري تهيئة جلسة الرفع الآمن...',
    });

    let token = await getBearerToken();
    let lastTokenAt = Date.now();

    const initRes = await fetch('/api/uploads/init', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        fileName: file.name,
        totalBytes,
        mimeType: file.type || 'application/pdf',
        purpose,
      }),
      signal: options.signal,
    });

    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData?.uploadId) {
      throw new Error(initData?.error || 'تعذر بدء جلسة رفع الملف.');
    }

    const uploadId = String(initData.uploadId);
    const chunkSize = Math.max(512 * 1024, Number(initData.chunkSize || DEFAULT_CHUNK_SIZE_BYTES));
    const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSize));
    const startedAt = Date.now();

    try {
      let offset = 0;
      let chunkIndex = 0;

      while (offset < totalBytes) {
        if (options.signal?.aborted) {
          throw new DOMException('Upload aborted by user', 'AbortError');
        }

        // Refresh Firebase ID token every 25 minutes during massive uploads
        if (Date.now() - lastTokenAt > 25 * 60 * 1000) {
          token = await getBearerToken(true);
          lastTokenAt = Date.now();
        }

        const end = Math.min(totalBytes, offset + chunkSize);
        const slice = file.slice(offset, end);
        chunkIndex += 1;

        let chunkUploaded = false;
        let attempts = 0;
        let lastErr: any;

        while (!chunkUploaded && attempts < 3) {
          attempts += 1;
          try {
            const res = await uploadChunkWithXhr({
              uploadId,
              chunk: slice,
              offset,
              token,
              signal: options.signal,
              onChunkBytesProgress: (loadedInChunk) => {
                const currentUploaded = Math.min(totalBytes, offset + loadedInChunk);
                const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
                const speed = currentUploaded / elapsedSec;
                const remaining = Math.max(0, totalBytes - currentUploaded);
                const eta = speed > 0 ? remaining / speed : null;
                const percent = Math.min(99, Math.round((currentUploaded / totalBytes) * 100));

                options.onProgress?.({
                  phase: 'uploading',
                  uploadedBytes: currentUploaded,
                  totalBytes,
                  percent,
                  speedBytesPerSec: speed,
                  etaSeconds: eta,
                  currentChunk: chunkIndex,
                  totalChunks,
                  fileName: file.name,
                  stageLabel: `جاري رفع الجزء ${chunkIndex} من ${totalChunks}`,
                });
              },
            });

            offset = Math.max(end, res.receivedBytes);
            chunkUploaded = true;
          } catch (err: any) {
            if (err?.name === 'AbortError') throw err;
            lastErr = err;
            if (err?.status === 401 && attempts < 3) {
              token = await getBearerToken(true);
              lastTokenAt = Date.now();
              continue;
            }
            if (err?.status === 409 && typeof err?.expectedOffset === 'number') {
              offset = err.expectedOffset;
              break;
            }
            if (attempts < 3) {
              await new Promise((r) => setTimeout(r, 800 * attempts));
            }
          }
        }

        if (!chunkUploaded && offset < end) {
          throw lastErr || new Error('فشل رفع أحد أجزاء الملف.');
        }

        const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
        const speed = offset / elapsedSec;
        const eta = speed > 0 ? Math.max(0, (totalBytes - offset) / speed) : null;
        options.onProgress?.({
          phase: 'uploading',
          uploadedBytes: offset,
          totalBytes,
          percent: Math.min(99, Math.round((offset / totalBytes) * 100)),
          speedBytesPerSec: speed,
          etaSeconds: eta,
          currentChunk: chunkIndex,
          totalChunks,
          fileName: file.name,
          stageLabel: `جاري رفع الجزء ${chunkIndex} من ${totalChunks}`,
        });
      }

      options.onProgress?.({
        phase: 'finalizing',
        uploadedBytes: totalBytes,
        totalBytes,
        percent: 99,
        speedBytesPerSec: 0,
        etaSeconds: 0,
        currentChunk: totalChunks,
        totalChunks,
        fileName: file.name,
        stageLabel: 'جاري تثبيت الملف والتحقق من بصمة التكامل SHA-256...',
      });

      const completeRes = await fetch(`/api/uploads/${encodeURIComponent(uploadId)}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: options.signal,
      });

      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok || !completeData?.uploadId) {
        throw new Error(completeData?.error || 'تعذر إتمام تثبيت الملف المرفوع.');
      }

      options.onProgress?.({
        phase: 'completed',
        uploadedBytes: totalBytes,
        totalBytes,
        percent: 100,
        speedBytesPerSec: 0,
        etaSeconds: 0,
        currentChunk: totalChunks,
        totalChunks,
        fileName: file.name,
        stageLabel: 'اكتمل رفع الملف بنجاح (100%)',
      });

      return completeData as ChunkedUploadResult;
    } catch (err) {
      // Best-effort cleanup on failure or cancel
      await fetch(`/api/uploads/${encodeURIComponent(uploadId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
      throw err;
    }
  },
};
