import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildR2ObjectKey,
  EducationalFileCategory,
  isValidR2ObjectKey,
} from './fileValidator';

export const SUPABASE_STORAGE_BUCKET = 'educational-files';
/**
 * Stored in `r2_bucket` column so zero SQL migration is needed while matching
 * 0008_educational_files_r2_hardened.sql CHECK: ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$
 */
export const SUPABASE_BUCKET_DB_MARKER = 'supabase-storage';

export type StorageProviderMode = 'auto' | 'r2' | 'supabase';

export const SUPABASE_STORAGE_FILE_SIZE_LIMIT = 52428800; // 50 MB

export function getPreferredStorageMode(): StorageProviderMode {
  const raw = String(process.env.STORAGE_PROVIDER || 'supabase').trim().toLowerCase();
  if (raw === 'r2' || raw === 'cloudflare_r2') return 'r2';
  return 'supabase';
}

export function isSupabaseStoredFile(row: {
  r2_bucket?: string | null;
  r2_object_key?: string | null;
  storage_provider?: string | null;
}): boolean {
  const bucket = String(row.r2_bucket || '').trim().toLowerCase();
  const key = String(row.r2_object_key || '').trim();
  const provider = String(row.storage_provider || '').trim().toLowerCase();
  return (
    bucket === SUPABASE_BUCKET_DB_MARKER ||
    provider === 'supabase' ||
    key.startsWith('sb://') ||
    /^educational-files\/(pdf|docx|image)\/sb-[a-z0-9_-]*\//.test(key)
  );
}

export function resolveSupabaseObjectPath(objectKey: string): string {
  return String(objectKey || '').replace(/^sb:\/\//, '').replace(/^\/+/, '');
}

/**
 * Generates an object key prefixed with `sb-` inside the subject slug segment so it
 * satisfies 0008_educational_files_r2_hardened.sql CHECK constraint verbatim:
 * ^educational-files/(pdf|docx|image)/[a-z0-9_-]{1,32}/[0-9]{4}-(0[1-9]|1[0-2])/[0-9a-f-]{36}-[A-Za-z0-9._-]+\.(ext)$
 */
export function buildSupabaseObjectKey(params: {
  category: EducationalFileCategory;
  subjectName: string;
  sanitizedFileName: string;
}): string {
  const rawKey = buildR2ObjectKey({
    category: params.category,
    subjectName: params.subjectName,
    sanitizedFileName: params.sanitizedFileName,
  });
  const parts = rawKey.split('/');
  if (parts.length >= 5) {
    const cleanSlug = (parts[2] || 'general').replace(/^sb-/, '').slice(0, 29);
    parts[2] = `sb-${cleanSlug || 'general'}`;
    const candidate = parts.join('/');
    if (isValidR2ObjectKey(candidate)) {
      return candidate;
    }
  }
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const safeName = params.sanitizedFileName.replace(/[^A-Za-z0-9._-]/g, '_') || 'file.pdf';
  return `educational-files/${params.category}/sb-general/${ym}/${crypto.randomUUID()}-${safeName}`;
}

let bucketReadyUntilMs = 0;

export async function ensureSupabaseStorageBucket(
  supabaseAdmin: SupabaseClient
): Promise<void> {
  if (Date.now() < bucketReadyUntilMs) {
    return;
  }

  const { data: buckets, error: listErr } = await supabaseAdmin.storage.listBuckets();
  if (listErr) {
    throw new Error(`تعذر فحص مساحات تخزين Supabase Storage: ${listErr.message}`);
  }

  const exists = Array.isArray(buckets) && buckets.some((b) => b.name === SUPABASE_STORAGE_BUCKET);
  if (!exists) {
    const { error: createErr } = await supabaseAdmin.storage.createBucket(
      SUPABASE_STORAGE_BUCKET,
      {
        public: false,
        fileSizeLimit: SUPABASE_STORAGE_FILE_SIZE_LIMIT,
      }
    );
    if (createErr && !/already exists|duplicate/i.test(createErr.message)) {
      throw new Error(`تعذر إنشاء مساحة التخزين ${SUPABASE_STORAGE_BUCKET}: ${createErr.message}`);
    }
  }

  bucketReadyUntilMs = Date.now() + 10 * 60 * 1000;
}

export async function uploadBufferToSupabaseStorage(
  supabaseAdmin: SupabaseClient,
  params: {
    objectKey: string;
    buffer: Buffer;
    mimeType: string;
  }
): Promise<{ bucket: string; objectKey: string; path: string; etag: string }> {
  await ensureSupabaseStorageBucket(supabaseAdmin);
  const path = resolveSupabaseObjectPath(params.objectKey);

  const { error } = await supabaseAdmin.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .upload(path, params.buffer, {
      contentType: params.mimeType,
      upsert: true,
      cacheControl: '3600',
    });

  if (error) {
    throw new Error(`فشل رفع الملف إلى Supabase Storage: ${error.message}`);
  }

  const etag = crypto.createHash('md5').update(params.buffer).digest('hex');
  return {
    bucket: SUPABASE_BUCKET_DB_MARKER,
    objectKey: params.objectKey,
    path,
    etag,
  };
}

export async function createSignedSupabaseUploadUrl(
  supabaseAdmin: SupabaseClient,
  params: {
    objectKey: string;
    mimeType: string;
  }
): Promise<{
  signedUrl: string;
  token: string | null;
  objectKey: string;
  path: string;
  bucket: string;
  expiresInSeconds: number;
  expiresAt: string;
}> {
  await ensureSupabaseStorageBucket(supabaseAdmin);
  const cleanObjectKey = resolveSupabaseObjectPath(params.objectKey);

  const { data, error } = await supabaseAdmin.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .createSignedUploadUrl(cleanObjectKey, { upsert: true });

  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'تعذر إنشاء رابط الرفع المؤقت في Supabase Storage.');
  }

  const expiresInSeconds = 600;
  return {
    signedUrl: data.signedUrl,
    token: typeof (data as { token?: unknown }).token === 'string' ? (data as { token: string }).token : null,
    objectKey: cleanObjectKey,
    path: cleanObjectKey,
    bucket: SUPABASE_STORAGE_BUCKET,
    expiresInSeconds,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
  };
}

export async function headObjectInSupabaseStorage(
  supabaseAdmin: SupabaseClient,
  objectKey: string
): Promise<{ exists: boolean; contentLength?: number; etag?: string | null }> {
  await ensureSupabaseStorageBucket(supabaseAdmin);
  const path = resolveSupabaseObjectPath(objectKey);
  const lastSlash = path.lastIndexOf('/');
  const folder = lastSlash >= 0 ? path.slice(0, lastSlash) : '';
  const fileName = lastSlash >= 0 ? path.slice(lastSlash + 1) : path;

  const { data, error } = await supabaseAdmin.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .list(folder, { limit: 100, search: fileName });

  if (error) {
    throw new Error(`تعذر التحقق من وجود الملف في Supabase Storage: ${error.message}`);
  }

  const match = Array.isArray(data) ? data.find((item) => item.name === fileName) : undefined;
  if (!match) {
    return { exists: false };
  }

  const metaSize = Number((match.metadata as Record<string, any> | undefined)?.size);
  const etag =
    typeof (match.metadata as Record<string, any> | undefined)?.eTag === 'string'
      ? String((match.metadata as Record<string, any>).eTag).replace(/"/g, '')
      : typeof match.id === 'string'
        ? match.id
        : null;

  return {
    exists: true,
    contentLength: Number.isFinite(metaSize) && metaSize > 0 ? metaSize : undefined,
    etag,
  };
}

export async function createSignedSupabaseDownloadUrl(
  supabaseAdmin: SupabaseClient,
  params: {
    objectKey: string;
    fileName: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
  }
): Promise<{ url: string; expiresInSeconds: number; expiresAt: string }> {
  await ensureSupabaseStorageBucket(supabaseAdmin);
  const path = resolveSupabaseObjectPath(params.objectKey);
  const ttl = Math.min(900, Math.max(60, Number(params.expiresInSeconds || 300) || 300));

  const { data, error } = await supabaseAdmin.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .createSignedUrl(path, ttl, {
      download: params.disposition === 'attachment' ? params.fileName || true : false,
    });

  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'تعذر توليد رابط القراءة المؤقت من Supabase Storage.');
  }

  return {
    url: data.signedUrl,
    expiresInSeconds: ttl,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export async function deleteObjectFromSupabaseStorage(
  supabaseAdmin: SupabaseClient,
  objectKey: string
): Promise<void> {
  if (!objectKey) return;
  await ensureSupabaseStorageBucket(supabaseAdmin);
  const path = resolveSupabaseObjectPath(objectKey);
  const { error } = await supabaseAdmin.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .remove([path]);
  if (error) {
    throw new Error(`تعذر حذف الملف من Supabase Storage: ${error.message}`);
  }
}
