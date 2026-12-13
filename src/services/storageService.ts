import { ref, uploadBytes, uploadBytesResumable, getDownloadURL, uploadString } from 'firebase/storage';
import { firebaseConfig, storage } from '../firebase/config';
import {
  ChunkedUploadProgress,
  MAX_LARGE_UPLOAD_BYTES,
  chunkedUploadService,
  formatFileSizeAr,
} from './chunkedUploadService';

export interface UploadResult {
  url: string;
  storagePath: string;
}

export const storageService = {
  /**
   * Upload a student paper submission page
   */
  async uploadSubmissionPage(
    studentId: string, 
    submissionId: string, 
    pageIndex: number, 
    fileOrBase64: File | string
  ): Promise<UploadResult> {
    const timestamp = Date.now();
    const storagePath = `student-submissions/${studentId}/${submissionId}/page_${pageIndex}_${timestamp}.jpg`;
    
    try {
      const storageRef = ref(storage, storagePath);
      
      if (typeof fileOrBase64 === 'string') {
        // Base64 Data URL
        const snapshot = await uploadString(storageRef, fileOrBase64, 'data_url', {
          contentType: 'image/jpeg'
        });
        const url = await getDownloadURL(snapshot.ref);
        return { url, storagePath };
      } else {
        // File / Blob
        const snapshot = await uploadBytes(storageRef, fileOrBase64, {
          contentType: fileOrBase64.type || 'image/jpeg'
        });
        const url = await getDownloadURL(snapshot.ref);
        return { url, storagePath };
      }
    } catch (error: any) {
      console.warn('Firebase Storage upload direct failed, fallback to local storage format if necessary:', error);
      // If it's already a base64 string, return it as fallback data URL
      if (typeof fileOrBase64 === 'string') {
        return { url: fileOrBase64, storagePath };
      }
      
      // Convert File to base64 Data URL as reliable fallback
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(fileOrBase64);
      });
      return { url: dataUrl, storagePath };
    }
  },

  /**
   * Upload teacher feedback attachment or annotated solution
   */
  async uploadTeacherFeedback(submissionId: string, fileOrBase64: File | string): Promise<UploadResult> {
    const timestamp = Date.now();
    const storagePath = `teacher-feedback/${submissionId}/feedback_${timestamp}.jpg`;
    try {
      const storageRef = ref(storage, storagePath);
      if (typeof fileOrBase64 === 'string') {
        const snapshot = await uploadString(storageRef, fileOrBase64, 'data_url', { contentType: 'image/jpeg' });
        const url = await getDownloadURL(snapshot.ref);
        return { url, storagePath };
      } else {
        const snapshot = await uploadBytes(storageRef, fileOrBase64);
        const url = await getDownloadURL(snapshot.ref);
        return { url, storagePath };
      }
    } catch (err: any) {
      console.warn('Storage upload error for teacher feedback:', err);
      if (typeof fileOrBase64 === 'string') {
        return { url: fileOrBase64, storagePath };
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(fileOrBase64);
      });
      return { url: dataUrl, storagePath };
    }
  },

  /**
   * Upload an official curriculum textbook PDF (up to 1 GB) with byte-accurate progress tracking.
   * Uses Firebase Storage resumable upload when available and automatically falls back to server 1GB chunked streaming.
   */
  async uploadTextbookPdf(
    file: File,
    textbookSlugOrId: string,
    options?: {
      onProgress?: (progress: ChunkedUploadProgress) => void;
      signal?: AbortSignal;
    }
  ): Promise<UploadResult> {
    if (file.size > MAX_LARGE_UPLOAD_BYTES) {
      throw new Error(
        `حجم الكتاب (${formatFileSizeAr(file.size)}) يتجاوز الحد الأقصى المسموح به (1 جيجابايت).`
      );
    }

    const onProgress = options?.onProgress;
    const signal = options?.signal;

    if (firebaseConfig.storageBucket) {
      try {
        const timestamp = Date.now();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'textbook.pdf';
        const storagePath = `textbooks/${textbookSlugOrId}/${timestamp}_${safeName}`;
        const storageRef = ref(storage, storagePath);

        const url = await new Promise<string>((resolve, reject) => {
          const task = uploadBytesResumable(storageRef, file, {
            contentType: file.type || 'application/pdf',
          });
          const startedAt = Date.now();
          let lastActivityAt = startedAt;

          const stallChecker = setInterval(() => {
            if (Date.now() - lastActivityAt > 12_000) {
              clearInterval(stallChecker);
              task.cancel();
              reject(new Error('FIREBASE_STORAGE_STALL'));
            }
          }, 3000);

          const onAbort = () => {
            clearInterval(stallChecker);
            task.cancel();
            reject(new DOMException('Upload aborted by user', 'AbortError'));
          };

          if (signal) {
            if (signal.aborted) {
              onAbort();
              return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
          }

          task.on(
            'state_changed',
            (snapshot) => {
              lastActivityAt = Date.now();
              const total = Math.max(1, snapshot.totalBytes || file.size);
              const transferred = snapshot.bytesTransferred;
              const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
              const speed = transferred / elapsedSec;
              const eta = speed > 0 ? Math.max(0, (total - transferred) / speed) : null;
              onProgress?.({
                phase: transferred >= total ? 'finalizing' : 'uploading',
                uploadedBytes: transferred,
                totalBytes: total,
                percent: Math.min(99, Math.round((transferred / total) * 100)),
                speedBytesPerSec: speed,
                etaSeconds: eta,
                currentChunk: 1,
                totalChunks: 1,
                fileName: file.name,
                stageLabel: 'جاري رفع ملف الكتاب إلى التخزين السحابي...',
              });
            },
            (err) => {
              clearInterval(stallChecker);
              signal?.removeEventListener('abort', onAbort);
              reject(err);
            },
            async () => {
              clearInterval(stallChecker);
              signal?.removeEventListener('abort', onAbort);
              try {
                const downloadUrl = await getDownloadURL(task.snapshot.ref);
                onProgress?.({
                  phase: 'completed',
                  uploadedBytes: file.size,
                  totalBytes: file.size,
                  percent: 100,
                  speedBytesPerSec: 0,
                  etaSeconds: 0,
                  currentChunk: 1,
                  totalChunks: 1,
                  fileName: file.name,
                  stageLabel: 'اكتمل رفع ملف الكتاب بنجاح',
                });
                resolve(downloadUrl);
              } catch (urlErr) {
                reject(urlErr);
              }
            }
          );
        });

        return { url, storagePath };
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        console.warn('Firebase Storage textbook upload fallback to chunked server upload:', err?.message || err);
      }
    }

    const serverRes = await chunkedUploadService.uploadFile(file, {
      purpose: 'textbook_file',
      onProgress,
      signal,
    });
    return {
      url: serverRes.fileUrl,
      storagePath: serverRes.uploadId,
    };
  },
};
