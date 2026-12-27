import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createPresignedR2DownloadUrl,
  createPresignedR2UploadUrl,
  deleteObjectFromR2,
  getR2BucketName,
  getR2ConfigurationStatus,
  headObjectInR2,
} from './r2Storage';
import {
  buildSupabaseObjectKey,
  createSignedSupabaseDownloadUrl,
  createSignedSupabaseUploadUrl,
  deleteObjectFromSupabaseStorage,
  getPreferredStorageMode,
  headObjectInSupabaseStorage,
  isSupabaseStoredFile,
  resolveSupabaseObjectPath,
  SUPABASE_BUCKET_DB_MARKER,
  SUPABASE_STORAGE_BUCKET,
  uploadBufferToSupabaseStorage,
} from './supabaseStorage';
import {
  buildR2ObjectKey,
  EducationalFileCategory,
  isValidR2ObjectKey,
} from './fileValidator';

export type ActiveStorageProvider = 'cloudflare_r2' | 'supabase' | 'none';
export type StorageProviderPreference = 'auto' | 'r2' | 'supabase';

export class StorageDriverError extends Error {
  readonly debugCode: string;
  readonly httpStatus: number;
  readonly arabicMessage: string;

  constructor(params: {
    arabicMessage: string;
    debugCode: string;
    httpStatus?: number;
    cause?: unknown;
  }) {
    super(params.arabicMessage);
    this.name = 'StorageDriverError';
    this.debugCode = params.debugCode;
    this.httpStatus = params.httpStatus ?? 500;
    this.arabicMessage = params.arabicMessage;
    if (params.cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = params.cause;
    }
  }
}

/**
 * Strips any secret-like strings and produces a compact, safe debug code
 * that never leaks credentials, tokens, or raw bucket keys.
 */
export function sanitizeStorageDebugCode(err: unknown, fallback = 'STORAGE_ERROR'): string {
  const obj = err as { code?: unknown; name?: unknown; message?: unknown } | null;
  const codeCandidate =
    typeof obj?.code === 'string' && obj.code.trim()
      ? obj.code.trim()
      : typeof obj?.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : '';

  const safeCode = codeCandidate.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48);
  if (safeCode && safeCode !== 'Error') {
    return safeCode;
  }

  const msg = typeof obj?.message === 'string' ? obj.message : '';
  if (/ERR_INVALID_URL|Invalid URL/i.test(msg)) return 'ERR_INVALID_URL';
  if (/R2_NOT_CONFIGURED/i.test(msg)) return 'R2_NOT_CONFIGURED';
  if (/AccessDenied|SignatureDoesNotMatch/i.test(msg)) return 'STORAGE_AUTH_FAILED';
  if (/NoSuchBucket|bucket.*not.*found/i.test(msg)) return 'BUCKET_NOT_FOUND';
  if (/timeout|ETIMEDOUT|ECONNRESET/i.test(msg)) return 'STORAGE_TIMEOUT';
  return fallback;
}

/**
 * Prefixes a raw storage object key cleanly with `sb://` or `r2://`.
 */
export function encodeStorageKey(provider: 'cloudflare_r2' | 'supabase', rawPath: string): string {
  const stripped = String(rawPath || '')
    .replace(/^(sb|r2):\/\//i, '')
    .replace(/^\/+/, '');
  return provider === 'supabase' ? `sb://${stripped}` : `r2://${stripped}`;
}

/**
 * Parses a stored key or legacy educational_files row without breaking
 * unprefixed historical records saved before key prefixing existed.
 */
export function parseStorageKey(input: {
  objectKey?: string | null;
  bucket?: string | null;
  storageProvider?: string | null;
}): {
  provider: 'cloudflare_r2' | 'supabase';
  rawKey: string;
  prefixedKey: string;
} {
  const raw = String(input.objectKey || '').trim();
  if (/^sb:\/\//i.test(raw)) {
    const clean = resolveSupabaseObjectPath(raw);
    return { provider: 'supabase', rawKey: clean, prefixedKey: `sb://${clean}` };
  }
  if (/^r2:\/\//i.test(raw)) {
    const clean = raw.replace(/^r2:\/\//i, '').replace(/^\/+/, '');
    return { provider: 'cloudflare_r2', rawKey: clean, prefixedKey: `r2://${clean}` };
  }

  const isLegacySupabase = isSupabaseStoredFile({
    r2_bucket: input.bucket,
    r2_object_key: raw,
    storage_provider: input.storageProvider,
  });

  if (isLegacySupabase) {
    const clean = resolveSupabaseObjectPath(raw);
    return { provider: 'supabase', rawKey: clean, prefixedKey: `sb://${clean}` };
  }

  return { provider: 'cloudflare_r2', rawKey: raw, prefixedKey: `r2://${raw}` };
}

/**
 * Resolves the active storage driver according to `STORAGE_PROVIDER`:
 * - `supabase` => always Supabase Storage (if client available)
 * - `r2` => Cloudflare R2 (fails loudly if R2 env vars are missing/invalid)
 * - `auto` (default) => prefers Cloudflare R2 when validly configured, otherwise
 *   falls back seamlessly to Supabase Storage so uploads never get blocked by R2/CORS.
 */
export function resolveActiveStorageProvider(
  supabaseAdmin: SupabaseClient | null
): {
  provider: ActiveStorageProvider;
  preferredMode: StorageProviderPreference;
  r2Configured: boolean;
  supabaseReady: boolean;
  missingR2Env: string[];
  fallbackActive: boolean;
} {
  const preferredMode = getPreferredStorageMode();
  const r2Status = getR2ConfigurationStatus();
  const supabaseReady = Boolean(supabaseAdmin);

  let provider: ActiveStorageProvider = 'none';
  let fallbackActive = false;

  if (preferredMode === 'supabase') {
    provider = supabaseReady ? 'supabase' : 'none';
  } else if (preferredMode === 'r2') {
    if (r2Status.configured) {
      provider = 'cloudflare_r2';
    } else if (supabaseReady) {
      // Explicit safety fallback only when caller didn't force strict failure
      provider = 'none';
    }
  } else {
    // auto mode
    if (r2Status.configured) {
      provider = 'cloudflare_r2';
    } else if (supabaseReady) {
      provider = 'supabase';
      fallbackActive = true;
    }
  }

  return {
    provider,
    preferredMode,
    r2Configured: r2Status.configured,
    supabaseReady,
    missingR2Env: r2Status.missingEnvNames,
    fallbackActive,
  };
}

export function getStorageDriverStatus(supabaseAdmin: SupabaseClient | null) {
  const resolved = resolveActiveStorageProvider(supabaseAdmin);
  const r2Status = getR2ConfigurationStatus();
  return {
    activeStorageProvider: resolved.provider,
    preferredStorageMode: resolved.preferredMode,
    r2Configured: resolved.r2Configured,
    r2EndpointValid: r2Status.endpointValid,
    supabaseStorageReady: resolved.supabaseReady,
    supabaseBucket: SUPABASE_STORAGE_BUCKET,
    missingR2Env: resolved.missingR2Env,
    fallbackActive: resolved.fallbackActive,
    signedUrlTtlSeconds: r2Status.signedUrlTtlSeconds,
  };
}

export function buildStorageObjectKey(params: {
  provider: 'cloudflare_r2' | 'supabase';
  category: EducationalFileCategory;
  subjectName: string;
  sanitizedFileName: string;
  prefixScheme?: boolean;
}): string {
  const rawKey =
    params.provider === 'supabase'
      ? buildSupabaseObjectKey({
          category: params.category,
          subjectName: params.subjectName,
          sanitizedFileName: params.sanitizedFileName,
        })
      : buildR2ObjectKey({
          category: params.category,
          subjectName: params.subjectName,
          sanitizedFileName: params.sanitizedFileName,
        });

  return params.prefixScheme ? encodeStorageKey(params.provider, rawKey) : rawKey;
}

export async function uploadBufferWithDriver(
  supabaseAdmin: SupabaseClient | null,
  params: {
    buffer: Buffer;
    mimeType: string;
    category: EducationalFileCategory;
    subjectName: string;
    sanitizedFileName: string;
    forceProvider?: 'supabase';
  }
): Promise<{
  provider: 'supabase';
  bucket: string;
  objectKey: string;
  prefixedKey: string;
  etag: string | null;
}> {
  if (!supabaseAdmin) {
    throw new StorageDriverError({
      arabicMessage:
        'خدمة التخزين السحابي (Supabase Storage) غير مهيأة على الخادم. يرجى التأكد من متغيرات SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY.',
      debugCode: 'SUPABASE_NOT_CONFIGURED',
      httpStatus: 503,
    });
  }

  const objectKey = buildSupabaseObjectKey({
    category: params.category,
    subjectName: params.subjectName,
    sanitizedFileName: params.sanitizedFileName,
  });

  try {
    const uploaded = await uploadBufferToSupabaseStorage(supabaseAdmin, {
      objectKey,
      buffer: params.buffer,
      mimeType: params.mimeType,
    });
    return {
      provider: 'supabase',
      bucket: uploaded.bucket || SUPABASE_BUCKET_DB_MARKER,
      objectKey: uploaded.objectKey,
      prefixedKey: encodeStorageKey('supabase', uploaded.objectKey),
      etag: uploaded.etag,
    };
  } catch (err) {
    throw new StorageDriverError({
      arabicMessage:
        'تعذر رفع الملف إلى مساحة التخزين السحابية في Supabase. يرجى المحاولة لاحقاً أو مراجعة صلاحيات المفتاح السري للخادم.',
      debugCode: sanitizeStorageDebugCode(err, 'SUPABASE_UPLOAD_FAILED'),
      httpStatus: 502,
      cause: err,
    });
  }
}

export async function createSignedUploadWithDriver(
  supabaseAdmin: SupabaseClient | null,
  params: {
    category: EducationalFileCategory;
    subjectName: string;
    sanitizedFileName: string;
    mimeType: string;
    contentLength: number;
    metadata?: Record<string, string>;
  }
): Promise<{
  provider: 'cloudflare_r2' | 'supabase';
  uploadUrl: string;
  bucket: string;
  objectKey: string;
  prefixedKey: string;
  expiresInSeconds: number;
  expiresAt: string;
  fallbackUsed: boolean;
}> {
  const status = resolveActiveStorageProvider(supabaseAdmin);

  if (status.provider === 'none') {
    if (status.preferredMode === 'r2' && !status.r2Configured) {
      throw new StorageDriverError({
        arabicMessage:
          'إعدادات Cloudflare R2 غير مكتملة أو تحتوي على رابط غير صالح. تحقق من R2_ACCOUNT_ID و R2_ENDPOINT أو غيّر STORAGE_PROVIDER إلى supabase.',
        debugCode: 'R2_NOT_CONFIGURED',
        httpStatus: 503,
      });
    }
    throw new StorageDriverError({
      arabicMessage:
        'لا توجد مساحة تخزين مهيأة حالياً على الخادم. يرجى تهيئة Supabase Storage أو Cloudflare R2.',
      debugCode: 'NO_STORAGE_PROVIDER',
      httpStatus: 503,
    });
  }

  let fallbackUsed = status.fallbackActive;

  if (status.provider === 'cloudflare_r2') {
    const r2Key = buildR2ObjectKey({
      category: params.category,
      subjectName: params.subjectName,
      sanitizedFileName: params.sanitizedFileName,
    });
    try {
      const signed = await createPresignedR2UploadUrl({
        objectKey: r2Key,
        mimeType: params.mimeType,
        contentLength: params.contentLength,
        metadata: params.metadata,
      });
      return {
        provider: 'cloudflare_r2',
        uploadUrl: signed.url,
        bucket: signed.bucket || getR2BucketName(),
        objectKey: signed.objectKey,
        prefixedKey: encodeStorageKey('cloudflare_r2', signed.objectKey),
        expiresInSeconds: signed.expiresInSeconds,
        expiresAt: signed.expiresAt,
        fallbackUsed: false,
      };
    } catch (r2Err) {
      // In auto mode, gracefully fall back to Supabase Storage if R2 presign throws (e.g., invalid endpoint/auth)
      if (status.preferredMode === 'auto' && supabaseAdmin) {
        fallbackUsed = true;
        console.warn(
          '[StorageDriver] R2 presign failed in auto mode; falling back to Supabase Storage:',
          sanitizeStorageDebugCode(r2Err)
        );
      } else {
        throw new StorageDriverError({
          arabicMessage:
            'تعذر إنشاء رابط الرفع المباشر إلى Cloudflare R2. تحقق من صحة R2_ACCOUNT_ID و R2_ENDPOINT وصلاحيات المفاتيح، أو استخدم STORAGE_PROVIDER=supabase.',
          debugCode: sanitizeStorageDebugCode(r2Err, 'R2_PRESIGN_FAILED'),
          httpStatus: 502,
          cause: r2Err,
        });
      }
    }
  }

  if (!supabaseAdmin) {
    throw new StorageDriverError({
      arabicMessage: 'تعذر استخدام التخزين الاحتياطي في Supabase لأن اتصال الخادم غير مهيأ.',
      debugCode: 'SUPABASE_NOT_CONFIGURED',
      httpStatus: 503,
    });
  }

  const sbKey = buildSupabaseObjectKey({
    category: params.category,
    subjectName: params.subjectName,
    sanitizedFileName: params.sanitizedFileName,
  });

  try {
    const signedSb = await createSignedSupabaseUploadUrl(supabaseAdmin, {
      objectKey: sbKey,
      mimeType: params.mimeType,
    });
    return {
      provider: 'supabase',
      uploadUrl: signedSb.signedUrl,
      bucket: SUPABASE_BUCKET_DB_MARKER,
      objectKey: signedSb.objectKey,
      prefixedKey: encodeStorageKey('supabase', signedSb.objectKey),
      expiresInSeconds: signedSb.expiresInSeconds,
      expiresAt: signedSb.expiresAt,
      fallbackUsed,
    };
  } catch (err) {
    throw new StorageDriverError({
      arabicMessage:
        'تعذر إنشاء رابط الرفع المؤقت في Supabase Storage. تأكد من صلاحية SUPABASE_SERVICE_ROLE_KEY ووجود الشبكة.',
      debugCode: sanitizeStorageDebugCode(err, 'SUPABASE_PRESIGN_FAILED'),
      httpStatus: 502,
      cause: err,
    });
  }
}

export async function createSignedDownloadWithDriver(
  supabaseAdmin: SupabaseClient | null,
  params: {
    objectKey: string;
    bucket?: string | null;
    storageProvider?: string | null;
    fileName: string;
    mimeType: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
  }
): Promise<{
  provider: 'cloudflare_r2' | 'supabase';
  url: string;
  expiresInSeconds: number;
  expiresAt: string;
}> {
  const parsed = parseStorageKey({
    objectKey: params.objectKey,
    bucket: params.bucket,
    storageProvider: params.storageProvider,
  });

  if (parsed.provider === 'supabase') {
    if (!supabaseAdmin) {
      throw new StorageDriverError({
        arabicMessage: 'خدمة Supabase Storage غير مهيأة لتوليد رابط القراءة المؤقت.',
        debugCode: 'SUPABASE_NOT_CONFIGURED',
        httpStatus: 503,
      });
    }
    try {
      const signed = await createSignedSupabaseDownloadUrl(supabaseAdmin, {
        objectKey: parsed.rawKey,
        fileName: params.fileName,
        disposition: params.disposition,
        expiresInSeconds: params.expiresInSeconds,
      });
      return { provider: 'supabase', ...signed };
    } catch (err) {
      throw new StorageDriverError({
        arabicMessage: 'تعذر توليد رابط المعاينة أو التحميل المؤقت للملف من Supabase Storage.',
        debugCode: sanitizeStorageDebugCode(err, 'SUPABASE_SIGNED_URL_FAILED'),
        httpStatus: 502,
        cause: err,
      });
    }
  }

  if (!isValidR2ObjectKey(parsed.rawKey)) {
    throw new StorageDriverError({
      arabicMessage: 'معرّف مسار الملف المخزن غير صالح.',
      debugCode: 'INVALID_OBJECT_KEY',
      httpStatus: 400,
    });
  }

  try {
    const signed = await createPresignedR2DownloadUrl({
      objectKey: parsed.rawKey,
      fileName: params.fileName,
      mimeType: params.mimeType,
      expectedBucket: params.bucket || undefined,
      disposition: params.disposition,
      expiresInSeconds: params.expiresInSeconds,
    });
    return { provider: 'cloudflare_r2', ...signed };
  } catch (err) {
    throw new StorageDriverError({
      arabicMessage: 'تعذر توليد رابط القراءة المؤقت للملف من Cloudflare R2.',
      debugCode: sanitizeStorageDebugCode(err, 'R2_SIGNED_URL_FAILED'),
      httpStatus: 502,
      cause: err,
    });
  }
}

export async function headObjectWithDriver(
  supabaseAdmin: SupabaseClient | null,
  params: { objectKey: string; bucket?: string | null; storageProvider?: string | null }
): Promise<{
  provider: 'cloudflare_r2' | 'supabase';
  exists: boolean;
  contentLength?: number;
  etag?: string | null;
}> {
  const parsed = parseStorageKey({
    objectKey: params.objectKey,
    bucket: params.bucket,
    storageProvider: params.storageProvider,
  });

  if (parsed.provider === 'supabase') {
    if (!supabaseAdmin) {
      throw new StorageDriverError({
        arabicMessage: 'خدمة Supabase Storage غير مهيأة للتحقق من وجود الملف.',
        debugCode: 'SUPABASE_NOT_CONFIGURED',
        httpStatus: 503,
      });
    }
    const res = await headObjectInSupabaseStorage(supabaseAdmin, parsed.rawKey);
    return { provider: 'supabase', ...res };
  }

  const res = await headObjectInR2(parsed.rawKey);
  return { provider: 'cloudflare_r2', ...res };
}

export async function deleteObjectWithDriver(
  supabaseAdmin: SupabaseClient | null,
  params: { objectKey: string; bucket?: string | null; storageProvider?: string | null }
): Promise<void> {
  if (!params.objectKey) return;
  const parsed = parseStorageKey({
    objectKey: params.objectKey,
    bucket: params.bucket,
    storageProvider: params.storageProvider,
  });

  if (parsed.provider === 'supabase') {
    if (!supabaseAdmin) return;
    await deleteObjectFromSupabaseStorage(supabaseAdmin, parsed.rawKey);
    return;
  }

  if (!isValidR2ObjectKey(parsed.rawKey)) return;
  await deleteObjectFromR2(parsed.rawKey);
}
